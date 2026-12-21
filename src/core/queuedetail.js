'use strict';
// V1.5.12-6: the detail of one queued round for the Open queue timeline. Pure and read-only on the TWEAKS.md text.
// The open-round rule itself stays in parking.mjs (pendingRounds); this only reads the round's own section.
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const plain = (s) => String(s || '').replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, a, b) => b || a).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*|`|__/g, '').replace(/\s+/g, ' ').trim();
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '').replace(/[\s.,;:]+$/, '') + '…' : s);
const PARKED = /\*\*needs Colin \(parked(?: \d{4}-\d{2}-\d{2})?\):\*\*/i;   // same mark as parking.mjs
const NEEDS = /(?:\*\*|\u2014 |- )needs Colin\b(?! \(parked)/i;   // the bold or dash marker, never the words inside an instruction

// Lines of the "## <id>: ..." section (without the heading).
function sectionLines(text, id) {
  const lines = String(text || '').split(/\r?\n/), head = new RegExp('^##\\s+' + esc(id) + '\\s*:');
  const start = lines.findIndex((l) => head.test(l));
  if (start < 0) return [];
  const out = [];
  for (let i = start + 1; i < lines.length && !/^##\s/.test(lines[i]); i++) out.push(lines[i]);
  return out;
}

// { summary, priority, parked, needsColin, total } for one round. `open` is the open item count from parking.mjs.
function detailOf(text, id) {
  const lines = sectionLines(text, id);
  const itemRe = new RegExp('^- \\*\\*' + esc(id) + '-\\d+\\*\\*');
  const items = lines.filter((l) => itemRe.test(l));
  const pm = /\*\*Recommended priority:\s*(Low|Medium|High)\b/i.exec(lines.join('\n'));
  const priority = pm ? pm[1][0].toUpperCase() + pm[1].slice(1).toLowerCase() : '';
  const parked = items.some((l) => PARKED.test(l));
  const needsColin = items.some((l) => !PARKED.test(l) && NEEDS.test(l));
  // Summary: the first sentence of a plain intro paragraph, else the first item titles.
  let summary = '';
  for (const l of lines) {
    const t = l.trim();
    if (!t || /^(\*\*|-|<!--|>|#|\|)/.test(t) || /^Colin,/i.test(t)) continue;
    const s = /^(.+?[.!?])(\s|$)/.exec(plain(t));
    summary = (s ? s[1] : plain(t)).trim();
    break;
  }
  if (!summary) {
    const titles = items.slice(0, 2).map((l) => {
      const body = plain(l.replace(itemRe, '').replace(/\(role:[^)]*\)\.?/i, ''));
      return (/^(.+?)(?:[:.]\s|$)/.exec(body) || [, body])[1].trim();
    }).filter(Boolean);
    summary = titles.join('; ');
  }
  return { summary: clip(summary, 140), priority, parked, needsColin, total: items.length };
}

// Status of a row: parked and needs-Colin win; then the CURRENT ROUND is Queued; the first other open round is Next; the rest Later.
function statusOf({ parked, needsColin, isCurrent, isFirstOther }) {
  if (parked) return 'parked';
  if (needsColin) return 'needs-colin';
  if (isCurrent) return 'queued';
  return isFirstOther ? 'next' : 'later';
}

function selfTest() {
  const f = [];
  const T = ['**CURRENT ROUND: V9.0.2**', '', '## V9.0.1: First', '', '**Recommended priority: high** (Sonnet)', '', 'Colin, 2026-12-20 (queued).', '',
    '- **V9.0.1-1** (role: Builder). Do a thing: more words here. Park as `needs Colin` if stuck.',
    '- **V9.0.1-2** (role: Builder). Second item. **needs Colin (parked 2026-12-20):** why.', '',
    '## V9.0.2: Second', '', 'This round makes things better. It has more.', '', '- **V9.0.2-1** (role: Builder). Thing **needs Colin** decide.', ''].join('\n');
  const a = detailOf(T, 'V9.0.1'), b = detailOf(T, 'V9.0.2');
  if (a.priority !== 'High') f.push('priority parse ' + a.priority);
  if (!a.parked || a.needsColin || a.total !== 2) f.push('parked/needs/total ' + JSON.stringify(a));
  if (a.summary !== 'Do a thing; Second item') f.push('item-title summary ' + a.summary);
  if (b.priority !== '' || !b.needsColin || b.parked) f.push('second round flags ' + JSON.stringify(b));
  if (b.summary !== 'This round makes things better.') f.push('intro summary ' + b.summary);
  if (statusOf({ parked: true, needsColin: true }) !== 'parked') f.push('parked wins');
  if (statusOf({ needsColin: true, isCurrent: true }) !== 'needs-colin') f.push('needs wins over queued');
  if (statusOf({ isCurrent: true }) !== 'queued') f.push('queued');
  if (statusOf({ isFirstOther: true }) !== 'next' || statusOf({}) !== 'later') f.push('next/later');
  if (clip('x'.repeat(200), 140).length > 140) f.push('clip');
  return f;
}

module.exports = { detailOf, statusOf, selfTest };
