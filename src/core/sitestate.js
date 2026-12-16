'use strict';
// Take a published site offline / put it online: state note and offline page. Plain Node, no Electron.
const fs = require('fs');
const path = require('path');

const NOTE = path.join('notes', 'Site State.md');
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// 'offline' or 'live' from the note text; missing or unreadable means 'live'.
function parseSiteState(text) {
  const m = String(text || '').match(/^\s*(?:state\s*:\s*)?\**\s*(offline|live)\b/im);
  return m ? m[1].toLowerCase() : 'live';
}

function buildSiteStateNote(state, dateStr) {
  const s = state === 'offline' ? 'offline' : 'live';
  return `---\ntitle: Site State\ntags: [site-state]\nupdated: ${dateStr}\n---\n\nState: ${s}\nDate: ${dateStr}\n\nWritten by the Network Dashboard. "offline" means the offline page was deployed; the real site is not erased.\n`;
}

function offlinePageHtml(projectName) {
  const n = esc(projectName);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${n} is offline</title></head><body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#14121c;color:#eee"><main style="text-align:center"><h1>${n}</h1><p>This site is temporarily offline. Please check back later.</p></main></body></html>\n`;
}

const buttonLabel = (state) => (state === 'offline' ? 'Put online' : 'Take offline');

function readSiteState(projectDir) {
  try { return parseSiteState(fs.readFileSync(path.join(projectDir, NOTE), 'utf8')); } catch { return 'live'; }
}
function writeSiteState(projectDir, state) {
  const d = new Date(), p2 = (n) => String(n).padStart(2, '0');
  fs.mkdirSync(path.join(projectDir, 'notes'), { recursive: true });
  fs.writeFileSync(path.join(projectDir, NOTE), buildSiteStateNote(state, `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`));
}

function selfTest() {
  const f = [];
  if (parseSiteState('') !== 'live' || parseSiteState(null) !== 'live' || parseSiteState('garbage') !== 'live') f.push('default not live');
  if (parseSiteState(buildSiteStateNote('offline', '2026-12-16')) !== 'offline') f.push('offline not read back');
  if (parseSiteState(buildSiteStateNote('live', '2026-12-16')) !== 'live') f.push('live not read back');
  if (offlinePageHtml('<b>"x"</b>').includes('<b>')) f.push('name not escaped');
  if (buttonLabel('live') !== 'Take offline' || buttonLabel('offline') !== 'Put online') f.push('button label wrong');
  return f;
}

module.exports = { parseSiteState, buildSiteStateNote, offlinePageHtml, buttonLabel, readSiteState, writeSiteState, selfTest };
