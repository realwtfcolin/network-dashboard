'use strict';
// V1.5.67-2: the one handled / read state. A mark per item key (a report is `project|file`, so a newer report for the same
// project has a new key and flags again) with how it was cleared and when. Stored in the settings file by src/main-handled.js
// and read by every place that decides "needs you" (project cards, sidebar badge, Overview, Inbox). Pure: no file is touched here.
const CAP = 500;
const HOW = ['read', 'handled'];

const keyOf = (project, file) => `${String(project || '')}|${String(file || '')}`;
const clean = (m) => (m && typeof m.key === 'string' && m.key && HOW.includes(m.how) && m.at !== null && m.at !== '' && Number.isFinite(Number(m.at))
  ? { key: m.key, how: m.how, at: Number(m.at), ...(m.text ? { text: String(m.text).slice(0, 200) } : {}) } : null);

/** Valid marks only, newest last, at most CAP. Garbage in a hand-edited settings file is dropped. */
function normalize(list) { return (Array.isArray(list) ? list : []).map(clean).filter(Boolean).slice(-CAP); }

/** Add or update one mark. Handled beats read: a later read never downgrades a handled mark. */
function mark(list, key, how, at, text) {
  const cur = normalize(list), k = String(key || '');
  if (!k || !HOW.includes(how)) return cur;
  const old = cur.find((m) => m.key === k);
  if (old && old.how === 'handled' && how === 'read') return cur;
  return cur.filter((m) => m.key !== k).concat([clean({ key: k, how, at: at == null ? Date.now() : at, text })]).slice(-CAP);
}

/** The mark of one key, or null. */
const lookup = (list, key) => normalize(list).find((m) => m.key === key) || null;

/** True when the item is marked read or handled (so it no longer needs Colin). */
const isCleared = (list, key) => !!lookup(list, key);

/** "Handled 14:05" / "Read Dec 20" for a mark (same-day: time only). */
function label(m, now) {
  if (!m) return '';
  if (!m.at) return m.how === 'handled' ? 'Handled' : 'Read';   // an old mark with no time
  const d = new Date(m.at), n = new Date(now == null ? Date.now() : now), word = m.how === 'handled' ? 'Handled' : 'Read';
  const same = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  const t = same ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `${word} ${t}`;
}

/** Items that still need Colin: `items` is [{ key }]; marked ones are dropped. */
const stillOpen = (items, list) => { const gone = new Set(normalize(list).map((m) => m.key)); return (items || []).filter((i) => i && !gone.has(i.key)); };

/** Returns failures (same convention as the other core selfTests). */
function selfTest() {
  const f = [];
  const k1 = keyOf('Net', 'Round Report 2026-12-20 0100.md'), k2 = keyOf('Net', 'Round Report 2026-12-20 0200.md');
  let l = mark([], k1, 'handled', 1000);
  if (!isCleared(l, k1) || lookup(l, k1).how !== 'handled') f.push('a handled item is not cleared');
  if (isCleared(l, k2)) f.push('a newer report for the same project must flag again');
  if (stillOpen([{ key: k1 }, { key: k2 }], l).map((i) => i.key).join() !== k2) f.push('stillOpen must keep only the newer item');
  if (mark(l, k1, 'read', 2000).find((m) => m.key === k1).how !== 'handled') f.push('read must not downgrade handled');
  const r = mark([], k1, 'read', 1000);
  if (mark(r, k1, 'handled', 2000).find((m) => m.key === k1).how !== 'handled') f.push('handled must replace read');
  if (mark(r, k1, 'handled', 2000).length !== 1) f.push('one mark per key');
  if (JSON.stringify(normalize(JSON.parse(JSON.stringify(l)))) !== JSON.stringify(l)) f.push('the state must survive a save and reload');
  if (normalize([{ key: '', how: 'read', at: 1 }, { key: 'x', how: 'weird', at: 1 }, { key: 'y', how: 'read', at: 'no' }, null, 'z']).length) f.push('garbage marks must be dropped');
  if (mark([], '', 'read', 1).length || mark([], 'a', 'other', 1).length) f.push('empty key or unknown how must not mark');
  let big = []; for (let i = 0; i < CAP + 20; i++) big = mark(big, 'k' + i, 'read', i);
  if (big.length !== CAP || big[big.length - 1].key !== 'k' + (CAP + 19)) f.push('the list must keep the newest ' + CAP);
  const day = new Date(2026, 11, 20, 14, 5).getTime(), later = new Date(2026, 11, 22, 9, 0).getTime();
  if (label({ key: 'a', how: 'handled', at: day }, day) !== 'Handled 14:05') f.push('same-day label shows the time');
  if (label({ key: 'a', how: 'read', at: day }, later) !== 'Read Dec 20') f.push('older label shows the date');
  if (label(mark([], 'a', 'read', day)[0], day) === label(mark([], 'a', 'handled', day)[0], day)) f.push('read and handled must show different words');
  if (label(null) !== '') f.push('no mark, no label');
  if (label({ key: 'a', how: 'read', at: 0 }) !== 'Read') f.push('an old mark with no time shows the word only');
  return f;
}

module.exports = { keyOf, normalize, mark, lookup, isCleared, label, stillOpen, selfTest, HOW, CAP };
