'use strict';
// V1.5.83: drag to reorder the Open queue. Pure text functions (src/main-queue.js does the file I/O).
//  reorder(text, order)       put the OPEN rounds of a TWEAKS.md in `order` (first = runs next) and renumber them to match: the version numbers the open rounds already
//                             have are handed out again in ascending order, so the round on top gets the lowest. Moves whole sections; heading, item ids ("V1.5.68-3"),
//                             references inside those sections and the CURRENT ROUND value follow. Done rounds, the Done section and every other line are never touched.
//  renumberRefs(text, map)    the same relabelling for a line list that names rounds (Handoffs.md Open, Tasks.md New, notes/Inbox.md New): only ids in `map`, with or without
//                             "-<item>", only above the first "## Done" / "## Processed".
//  moveToBottom(text, round, activeIds)  a round that is resolved re-joins the queue at the bottom of the active list (its number stays).
//  parkedOf(text, tags, openIds)         rounds with parked items and nothing open: the Parked section at the bottom of the queue (not draggable).
// A git tag hides nothing (Colin, 2026-12-21): only the item marks say what is open, the same rule as parking.mjs. `tags` is accepted and ignored.
const ID = /V\d+\.\d+\.\d+/;
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const semver = (id) => id.slice(1).split('.').map(Number);
const cmp = (a, b) => { const x = semver(a), y = semver(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };

/** { head: lines before the first "## " heading, secs: [{ id|'', lines }] } */
function split(text) {
  const lines = String(text || '').split('\n'), secs = [];
  let head = [], cur = null;
  for (const l of lines) {
    if (/^##\s/.test(l)) { const m = new RegExp('^##\\s+(' + ID.source + '):').exec(l); cur = { id: m ? m[1] : '', lines: [l] }; secs.push(cur); }
    else if (cur) cur.lines.push(l); else head.push(l);
  }
  return { head, secs };
}
const join = (p) => [...p.head, ...[].concat(...p.secs.map((s) => s.lines))].join('\n');

/** Replace round ids by `map` (old -> new) in one string, with or without the "-<item>" suffix, in one pass (a swap never collides). */
function relabel(s, map) {
  const ids = Object.keys(map);
  if (!ids.length) return s;
  const re = new RegExp('\\b(' + ids.map(esc).join('|') + ')(?!\\d)', 'g');
  return String(s).replace(re, (m) => map[m] || m);
}

function reorder(text, order) {
  const p = split(text), want = Array.isArray(order) ? order : [];
  if (new Set(want).size !== want.length || !want.length) return { ok: false, error: 'The order is empty or repeats a round.' };
  const idx = [];
  for (const id of want) { const i = p.secs.findIndex((s) => s.id === id); if (i < 0) return { ok: false, error: `${id} is not a round of this project.` }; idx.push(i); }
  const slots = [...idx].sort((a, b) => a - b);                       // where the open rounds sit now (file order)
  const labels = [...want].sort(cmp);                                  // the numbers they already have, ascending
  const map = {}; want.forEach((id, k) => { if (id !== labels[k]) map[id] = labels[k]; });
  const moved = want.map((id) => p.secs.find((s) => s.id === id));
  const out = p.secs.slice();
  slots.forEach((slot, k) => { out[slot] = { id: labels[k], lines: moved[k].lines.map((l) => relabel(l, map)) }; });
  let res = join({ head: p.head, secs: out });
  res = res.replace(/(\*\*CURRENT ROUND:\s*)(V\d+\.\d+\.\d+)/, (m, a, b) => a + (map[b] || b));
  return { ok: true, text: res, map, order: want.map((id) => map[id] || id), changed: res !== String(text || '') };
}

function renumberRefs(text, map) {
  const lines = String(text || '').split('\n');
  const stop = lines.findIndex((l) => /^##\s+(Done|Processed)\b/.test(l));
  const end = stop < 0 ? lines.length : stop;
  return lines.map((l, i) => (i < end ? relabel(l, map) : l)).join('\n');
}

function moveToBottom(text, round, activeIds) {
  const p = split(text), at = p.secs.findIndex((s) => s.id === round);
  if (at < 0) return String(text || '');
  const lastActive = Math.max(-1, ...p.secs.map((s, i) => (s.id !== round && (activeIds || []).includes(s.id) ? i : -1)));
  if (lastActive < at) return String(text || '');                       // already below every active round
  const sec = p.secs[at], rest = p.secs.filter((_, i) => i !== at), pos = rest.findIndex((s) => s === p.secs[lastActive]);
  rest.splice(pos + 1, 0, sec);
  return join({ head: p.head, secs: rest });
}

const PARKED = /\*\*needs Colin \(parked(?: \d{4}-\d{2}-\d{2})?\):\*\*/i;   // same mark as parking.mjs
const DONE = /\b(?:Done|Removed) (?:\([A-Za-z ]+\s+\d{4}-\d{2}-\d{2}|\d{4}-\d{2}-\d{2} \([A-Za-z ]+\))/;
// Item ids named in the "## Done" section ("V1.2.10-1..4" covers 1 to 4): done, whatever their own line says.
function doneIds(p) {
  const ids = new Set();
  for (const s of p.secs.filter((x) => /^##\s+Done\b/i.test(x.lines[0]))) for (const m of s.lines.join('\n').matchAll(/(V\d+\.\d+\.\d+)-(\d+)(?:\.\.(\d+))?/g)) for (let n = +m[2]; n <= +(m[3] || m[2]); n++) ids.add(m[1] + '-' + n);
  return ids;
}
const itemsOf = (s, done) => s.lines.filter((l) => { const m = new RegExp('^- \\*\\*(' + esc(s.id) + '-\\d+)\\*\\*').exec(l); return m && !DONE.test(l) && !done.has(m[1]); });
/** Ids of the rounds with at least one open item (not done, not removed, not parked). */
function openIdsOf(text) {
  const p = split(text), done = doneIds(p);
  return p.secs.filter((s) => s.id && itemsOf(s, done).some((l) => !PARKED.test(l))).map((s) => s.id);
}
function parkedOf(text, tags, openIds) {
  const p = split(text), done = doneIds(p), open = new Set(openIds || []), out = [];
  for (const s of p.secs) {
    if (!s.id || open.has(s.id)) continue;
    const items = itemsOf(s, done), n = items.filter((l) => PARKED.test(l)).length;
    if (n && n === items.length) out.push({ id: s.id, parked: n, reason: (/\*\*needs Colin \(parked [^)]*\):\*\*\s*(.*)$/.exec(items.find((l) => PARKED.test(l)) || '') || [, ''])[1].slice(0, 160) });
  }
  return out;
}

function selfTest() {
  const f = [];
  const T = ['---', 'title: t', '---', '', '**CURRENT ROUND: V1.5.69** (note about V1.5.57)', '', '## V1.5.43: Rename', '- **V1.5.43-1** (role: Builder). Do A.', '', '## V1.5.68: Brain', '- **V1.5.68-1** (role: Art Director). Sketch.', '- **V1.5.68-2** (role: Builder). Build from V1.5.68-1.', '', '## V1.5.69: Graph', '- **V1.5.69-1** (role: Art Director). Sketch. Needs V1.5.68 first.', '', '## V1.5.62 (DONE 2026-12-20, built in chat)', '- text about V1.5.68', '', '## V1.5.60: Parked', '- **V1.5.60-1** (role: Builder). One. **needs Colin (parked 2026-12-20):** blocked', '', '## Done', '- **V1.5.68-9** old note about V1.5.69', ''].join('\n');
  const r = reorder(T, ['V1.5.69', 'V1.5.43', 'V1.5.68']);
  if (!r.ok || r.map['V1.5.69'] !== 'V1.5.43' || r.map['V1.5.43'] !== 'V1.5.68' || r.map['V1.5.68'] !== 'V1.5.69') f.push('numbers handed out ascending in the new order: ' + JSON.stringify(r.map));
  const heads = r.text.split('\n').filter((l) => /^## V1\.5\.(43|68|69):/.test(l)).map((l) => l.replace(/^## (V[\d.]+): (\w+).*/, '$1$2'));
  if (heads.join() !== 'V1.5.43Graph,V1.5.68Rename,V1.5.69Brain') f.push('sections moved and relabelled: ' + heads.join());
  if (!/- \*\*V1\.5\.43-1\*\* \(role: Art Director\)\. Sketch\. Needs V1\.5\.69 first\./.test(r.text) || !/- \*\*V1\.5\.69-2\*\* \(role: Builder\)\. Build from V1\.5\.69-1\./.test(r.text)) f.push('item ids and references inside the moved sections follow (a swap does not collide)');
  if (!/\*\*CURRENT ROUND: V1\.5\.43\*\* \(note about V1\.5\.57\)/.test(r.text)) f.push('CURRENT ROUND follows its round; other numbers in that line stay');
  if (!/- text about V1\.5\.68\n/.test(r.text) || !/old note about V1\.5\.69/.test(r.text) || !/\*\*V1\.5\.68-9\*\*/.test(r.text)) f.push('Done rounds and the Done section are never touched');
  if (!/## V1\.5\.60: Parked\n- \*\*V1\.5\.60-1\*\*[^\n]*parked 2026-12-20/.test(r.text)) f.push('a parked round that is not in the order is left exactly where it is');
  if (reorder(T, ['V1.5.43', 'V1.5.68', 'V1.5.69']).changed || reorder(T, ['V1.5.43', 'V1.5.43']).ok || reorder(T, ['V9.9.9']).ok || reorder(T, []).ok) f.push('same order changes nothing; bad orders are refused');
  const hand = '## Open\n- 2026-12-20 | from Builder | to Art Director | change | In short: V1.5.68-1 belong to the Art Director; V1.5.69-1 next. Title: V1.5.68\n\n## Done\n- V1.5.68 done earlier\n';
  const h2 = renumberRefs(hand, r.map);
  if (!/V1\.5\.69-1 belong to the Art Director; V1\.5\.43-1 next\. Title: V1\.5\.69/.test(h2) || !/- V1\.5\.68 done earlier/.test(h2)) f.push('references in the open lines follow; the Done part is left alone: ' + h2);
  if (relabel('V1.5.680 and V1.5.68', { 'V1.5.68': 'V1.5.9' }) !== 'V1.5.680 and V1.5.9') f.push('a longer number is never changed');
  const mb = moveToBottom(T, 'V1.5.43', ['V1.5.43', 'V1.5.68', 'V1.5.69']);
  const idsOf = (x) => x.split('\n').map((l) => /^## (V\d+\.\d+\.\d+)/.exec(l)).filter(Boolean).map((m) => m[1]).join();
  if (idsOf(mb) !== 'V1.5.68,V1.5.69,V1.5.43,V1.5.62,V1.5.60') f.push('a resolved round re-joins at the bottom of the active list (below the last active round, above the rest): ' + idsOf(mb));
  if (openIdsOf(T, []).join() !== 'V1.5.43,V1.5.68,V1.5.69') f.push('openIdsOf: ' + openIdsOf(T, []).join());
  if (openIdsOf(T, ['v1.5.43']).join() !== 'V1.5.43,V1.5.68,V1.5.69') f.push('a git tag hides no round');
  if (openIdsOf(T.replace('## Done\n', '## Done\n- **V1.5.43-1** done.\n')).join() !== 'V1.5.68,V1.5.69') f.push('an item named in the Done section is done');
  const pk = parkedOf(T, [], ['V1.5.43', 'V1.5.68', 'V1.5.69']);
  if (pk.length !== 1 || pk[0].id !== 'V1.5.60' || !/blocked/.test(pk[0].reason)) f.push('the Parked section lists rounds with only parked items: ' + JSON.stringify(pk));
  const quoted = '## V9.2.1: q\n- **V9.2.1-1** (role: Builder). Pick up items that carry `needs Colin (parked`, or `**needs Colin (parked <date>):** why`.\n';
  if (openIdsOf(quoted).join() !== 'V9.2.1') f.push('quoting the parked mark does not park an item');
  // same heading rule as parking.mjs sections: only "## V1.x.y:" names a round
  const noColon = '## V1.5.5 (DONE 2026-12-20, built in chat)\n- **V1.5.5-1** (role: Builder). Old.\n';
  if (openIdsOf(noColon).length || parkedOf(noColon).length) f.push('a heading without "V1.x.y:" is not a round: ' + openIdsOf(noColon).join());
  return f;
}

module.exports = { DONE, reorder, renumberRefs, moveToBottom, parkedOf, openIdsOf, relabel, selfTest };
