'use strict';
// V1.5.116: is a project's published site answering? Reads the hub note for the address; one short HEAD request, cached a few minutes.
const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const pub = require('./core/publish');

const EVERY_MS = 3 * 60_000;
const TIMEOUT_MS = 5000;

/** The project's recorded https netlify.app address, or null. */
function siteUrl(dir, name) {
  let hub = '';
  try { hub = fs.readFileSync(path.join(dir, 'notes', name + '.md'), 'utf8'); } catch { /* no hub */ }
  const website = hub.split(/\r?\n/).filter((l) => /Website(?: URL)?:/i.test(l));
  return [pub.localLiveUrl(dir, hub), pub.hubLiveUrl(hub), pub.findLiveUrl(website)].find((u) => u && pub.isSafeLiveUrl(u)) || null;
}

function register(getVault) {
  const seen = new Map();   // url -> { at, live: Promise<boolean> }
  const answers = (url) => {
    const c = seen.get(url);
    // a few seconds of slack so the window's own timer (same period) gets a fresh answer
    if (c && Date.now() - c.at < EVERY_MS - 5000) return c.live;
    const live = fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(TIMEOUT_MS) }).then((r) => r.ok, () => false);
    seen.set(url, { at: Date.now(), live });
    return live;
  };
  ipcMain.handle('live:status', async (_e, name) => {
    if (typeof name !== 'string' || !name || /[\\/]|\.\./.test(name)) return { ok: false, url: null, live: false };
    const url = siteUrl(path.join(getVault(), 'Projects', name), name);
    return { ok: true, url, live: url ? await answers(url) : false };
  });
}

module.exports = { register, siteUrl };
