'use strict';
// Obsidian connection detection (plain Node, no Electron). Read only.
const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

// obsidian.json: { vaults: { id: { path, ts, open? } } } -> { known, open }
function parseObsidianConfig(jsonText, vaultPath) {
  try {
    const vaults = (JSON.parse(jsonText) || {}).vaults || {};
    const want = norm(vaultPath);
    let known = false, open = false;
    for (const v of Object.values(vaults)) {
      if (v && norm(v.path) === want) { known = true; if (v.open === true) open = true; }
    }
    return { known, open };
  } catch { return { known: false, open: false }; }
}

// tasklist /FO CSV /NH output -> true when an obsidian.exe row exists
function parseTasklist(csvText) {
  return String(csvText || '').split(/\r?\n/).some((l) => /^"obsidian\.exe"/i.test(l.trim()));
}

function stateOf(running, cfg) {
  if (!running) return 'closed';
  return cfg.known && cfg.open ? 'connected' : 'not-open';
}

function selfTest() {
  const f = [];
  const open = JSON.stringify({ vaults: { a: { path: 'C:\\Users\\x\\Colin\'s Dome\\', ts: 1, open: true } } });
  const closed = JSON.stringify({ vaults: { a: { path: 'C:/Users/x/Colin\'s Dome', ts: 1 } } });
  const vp = 'c:\\users\\x\\colin\'s dome';
  let r = parseObsidianConfig(open, vp);
  if (!(r.known && r.open)) f.push('known and open vault not detected');
  r = parseObsidianConfig(closed, vp);
  if (!(r.known && !r.open)) f.push('known but closed vault wrong');
  r = parseObsidianConfig(open, 'D:/other');
  if (r.known || r.open) f.push('unknown vault should not be known');
  r = parseObsidianConfig('{bad', vp);
  if (r.known || r.open) f.push('malformed JSON should give false');
  if (parseTasklist('')) f.push('empty tasklist should be false');
  if (parseTasklist('INFO: No tasks are running which match the specified criteria.')) f.push('INFO line should be false');
  if (!parseTasklist('"Obsidian.exe","1234","Console","1","90,000 K"\r\n')) f.push('Obsidian.exe row not detected');
  if (stateOf(true, { known: true, open: true }) !== 'connected') f.push('state connected');
  if (stateOf(true, { known: false, open: false }) !== 'not-open') f.push('state not-open');
  if (stateOf(false, { known: true, open: true }) !== 'closed') f.push('state closed');
  return f;
}

module.exports = { parseObsidianConfig, parseTasklist, stateOf, selfTest };
