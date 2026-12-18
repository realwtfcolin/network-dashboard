'use strict';
// Rewrites one Open line of Agents/Handoffs.md (Approve / Decline). Plain Node; keeps line endings and every other byte.

const cleanNote = (n) => String(n || '').replace(/[|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);

// Splits into [{ text, eol }] so the file can be joined back byte for byte.
function split(fileText) {
  const parts = String(fileText).split(/(\r\n|\n)/), out = [];
  for (let i = 0; i < parts.length; i += 2) out.push({ text: parts[i], eol: parts[i + 1] || '' });
  return out;
}
const join = (rows) => rows.map((r) => r.text + r.eol).join('');
const headingOf = (t) => { const m = t.match(/^##\s+(.+?)\s*$/); return m ? m[1] : null; };

// V1.2.49-3: every Open line identical to `line` (the date is ignored) is returned, so a grouped row closes all its duplicates.
const sameKey = (t) => String(t).trim().replace(/^-\s*[^|]*\|/, '').trim();
function find(rows, line, name) {
  let inSec = false;
  const hits = [];
  rows.forEach((r, i) => {
    const hd = headingOf(r.text);
    if (hd !== null) inSec = hd === name;
    else if (inSec && (r.text.trim() === String(line).trim() || sameKey(r.text) === sameKey(line))) hits.push(i);
  });
  if (!hits.length) throw new Error('That handoff line was not found under Open. It may have changed; reload and try again.');
  return hits;
}

function approveLine(fileText, line, dateStr, note) {
  const rows = split(fileText), hits = find(rows, line, 'Open');
  if (!hits.every((i) => /needs Colin/i.test(rows[i].text))) throw new Error('That line is not waiting for Colin: it has no "needs Colin" marker, so there is nothing to approve.');
  const n = cleanNote(note);
  for (const i of hits) rows[i].text = rows[i].text.replace(/\|\s*to\s+[^|]+?\s*\|/, '| to Project Manager |').replace(/needs Colin\.?/i, `APPROVED by Colin ${dateStr}.`) + (n ? ` Colin says: ${n}` : '');
  return join(rows);
}

function declineLine(fileText, line, dateStr, note) {
  const rows = split(fileText), hits = find(rows, line, 'Open');
  if (!hits.every((i) => /needs Colin/i.test(rows[i].text))) throw new Error('That line is not waiting for Colin.');
  const n = cleanNote(note);
  const eol = rows[hits[0]].eol || (/\r\n/.test(fileText) ? '\r\n' : '\n');
  const newTexts = hits.map((i) => rows[i].text.replace(/\s*needs Colin\.?/i, '').replace(/\s+$/, '') + ` Declined by Colin ${dateStr}.` + (n ? ` Colin says: ${n}` : ''));
  for (const i of [...hits].reverse()) rows.splice(i, 1);
  let doneAt = -1;
  rows.forEach((r, k) => { if (headingOf(r.text) === 'Done') doneAt = k; });
  if (doneAt < 0) throw new Error('No Done section in Handoffs.md.');
  // insert after the last non-blank line of the Done section
  let end = rows.length;
  for (let k = doneAt + 1; k < rows.length; k++) if (headingOf(rows[k].text) !== null) { end = k; break; }
  let at = doneAt + 1;
  for (let k = doneAt + 1; k < end; k++) if (rows[k].text.trim()) at = k + 1;
  if (at > 0 && !rows[at - 1].eol) rows[at - 1].eol = eol;
  const atEnd = at >= rows.length;
  rows.splice(at, 0, ...newTexts.map((t) => ({ text: t, eol })));
  if (atEnd) rows[rows.length - 1].eol = '';
  return join(rows);
}

function selfTest() {
  try { check(); return []; } catch (e) { return [String(e && e.message || e)]; }
}

function check() {
  const L1 = '- 2026-12-16 | from Project Manager | to Colin | change | Fix `a/b.mjs` now. needs Colin';
  const L2 = '- 2026-12-16 | from Builder | to Builder | lesson | Keep it small.';
  const D = '- 2026-12-15 | from A | to B | finding | Old.';
  for (const eol of ['\n', '\r\n']) {
    const txt = ['# H', '## Open', L1, L2, '', '## Done', D, ''].join(eol);
    const a = approveLine(txt, L1, '2026-12-17', 'go | ahead');
    if (!a.includes('| to Project Manager |') || !a.includes('APPROVED by Colin 2026-12-17.') || !a.includes(' Colin says: go ahead') || /needs Colin/.test(a)) throw new Error('approve output wrong');
    if (a.split(eol).length !== txt.split(eol).length) throw new Error('approve changed line count');
    if (!a.includes(L2 + eol + eol + '## Done')) throw new Error('approve touched other lines');
    const d = declineLine(txt, L1, '2026-12-17', '');
    if (!d.includes('Declined by Colin 2026-12-17.') || /needs Colin/.test(d)) throw new Error('decline output wrong');
    const open = d.split('## Done')[0];
    if (open.includes('to Colin')) throw new Error('decline left line in Open');
    if (!d.endsWith(eol) || d.includes('\n\n\n')) throw new Error('decline spacing wrong');
    if (eol === '\r\n' && /[^\r]\n/.test(d)) throw new Error('decline broke CRLF');
    if (!d.split('## Done')[1].includes(D)) throw new Error('decline lost Done line');
    try { approveLine(txt, '- not there', '2026-12-17'); throw new Error('missing line accepted'); } catch (e) { if (e.message === 'missing line accepted') throw e; }
    // V1.2.49-3: identical lines (even with another date) all close together
    const L1b = L1.replace('2026-12-16', '2026-12-14'), dup = txt.replace(L2, L1b + eol + L1);
    const da = approveLine(dup, L1, '2026-12-17');
    if (/needs Colin/.test(da) || da.split('APPROVED by Colin').length !== 4) throw new Error('duplicates not all approved');
    const dd = declineLine(dup, L1, '2026-12-17');
    if (/needs Colin/.test(dd) || dd.split('Declined by Colin').length !== 4 || dd.split('## Done')[0].includes('to Colin')) throw new Error('duplicates not all declined');
    if (dd.split(eol).length !== dup.split(eol).length) throw new Error('decline duplicates changed line count');
  }
  const LP = '- 2026-12-17 | from Builder | to Project Manager | change | Do it. needs Colin';
  const ap = approveLine(['## Open', LP, '', '## Done', ''].join('\n'), LP, '2026-12-17');
  if (!ap.includes('| to Project Manager |') || !ap.includes('APPROVED by Colin 2026-12-17.') || /needs Colin/.test(ap)) throw new Error('PM needs-Colin line not approved');
  if (cleanNote('a|b\nc'.padEnd(300, 'x')).length > 200) throw new Error('note not limited');
  // A Project Manager to Vault Librarian lesson: type and to are read from the line, Open and Done are told apart.
  const LL = '- 2026-12-16 | from Project Manager | to Vault Librarian | lesson | File this.';
  const m = LL.match(/^-\s*(\S+)\s*\|\s*from\s+(.+?)\s*\|\s*to\s+(.+?)\s*\|\s*([^|]+?)\s*\|/);
  if (!m || m[2] !== 'Project Manager' || m[3] !== 'Vault Librarian' || m[4] !== 'lesson') throw new Error('lesson line fields not read');
  const lt = ['# H', '## Open', LL, '', '## Done', ''].join('\n');
  if (!lt.split('## Done')[0].includes(LL) || lt.split('## Done')[1].includes(LL)) throw new Error('lesson Open/Done split wrong');
  if (!lt.replace(LL + '\n', '').split('## Done')[0].includes('## Open') || lt.replace(LL + '\n', '').split('## Done')[0].includes(LL)) throw new Error('lesson leaves Open');
}

module.exports = { approveLine, declineLine, cleanNote, selfTest };
