'use strict';
// V1.5.147: the one message model behind every Inbox item, so an item reads like an email: from, to, title, body (what happened,
// what is asked, details), attachments and a suggested reply. Pure text work, plain Node; src/main-inbox.js reads the files.
// The window imports this file and has no require(): never require at top level (the page goes blank).

const HEAD = /(?<![`"\w])(In short|Title|Asking you to(?: decide)?|Suggested decision|Suggested reply|Choices|Needs file|Open(?=:\s*https:)|What this is|Hand step):\s*/g;
const TAIL = /(?<![`"\w])(Suggested reply|Choices|Needs file|Open(?=:\s*https:)|Hand step):\s*/g;
const PARKED_TITLE = /^Parked item needs you/i;   // the marker title the scripts look for; Colin sees a written one instead
const IMAGE = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
const EXT = 'png|jpe?g|gif|webp|svg|pdf|html?|md|txt|csv|docx|xlsx';
const MAX_FILES = 12, MAX_IMAGE = 15 * 1024 * 1024;

/** One line -> its named parts. Text before the first label is `lead`; everything after `Details:` is `details`. */
function fieldsOf(text) {
  const t = String(text || '').replace(/\s*\[project: [^\]]*\]/gi, '').replace(/\s*\bneeds Colin\b\.?\s*$/i, '').trim();
  const at = t.search(/(?<![`"\w])Details:\s/);
  const out = { lead: '', details: '' };
  const cut = (s, re, rest) => {
    const marks = [...s.matchAll(re)];
    out[rest] = s.slice(0, marks.length ? marks[0].index : s.length).trim();
    marks.forEach((m, i) => {
      const key = m[1].replace(/ decide$/, '');
      if (!out[key]) out[key] = s.slice(m.index + m[0].length, marks[i + 1] ? marks[i + 1].index : s.length).trim();
    });
  };
  cut(at < 0 ? t : t.slice(0, at), HEAD, 'lead');
  if (at >= 0) cut(t.slice(at + 8), TAIL, 'details');
  return out;
}

const sentence = (s) => { const t = String(s || '').trim(); return !t ? '' : t[0].toUpperCase() + t.slice(1) + (/[.!?:)]$/.test(t) ? '' : '.'); };
const plain = (s) => String(s || '').replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, a, b) => b || a).replace(/\*\*|`/g, '').replace(/\s+/g, ' ').trim();
const clip = (s, n) => (s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '') + '…');

/** One long raw line -> markdown with real paragraphs, and a list for "(1) ... (2) ...". Text that already has lines stays as it is. */
function layOut(text) {
  let t = String(text || '').replace(/\r\n?/g, '\n').replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g, '').trim();
  // V1.5.152: a line cut off mid-code leaves one backtick over; it would show raw
  if (!t.includes('\n') && (t.split('`').length - 1) % 2) t = t.replace(/`(?=[^`]*$)/, '');
  if (t.includes('\n')) return t.includes('```') ? t : t.split('\n').map((l) => (l.length > 400 && !/^\s*(?:[-*#>|]|\d+\.)/.test(l) ? layOut(l) : l)).join('\n');
  if (!t) return t;
  const code = [];
  let s = t.replace(/`[^`]*`/g, (m) => `\u0001${code.push(m) - 1}\u0001`);
  const nums = [...s.matchAll(/(?:^|\s)\((\d+)\)\s+/g)].map((m) => +m[1]);
  if (nums.length > 1 && nums.every((n, i) => n === i + 1)) s = s.replace(/(^|\s+)\((\d+)\)\s+/g, (_m, _a, n) => `${n === '1' ? '\n\n' : '\n'}${n}. `).trim();
  const out = s.split('\n\n').map((block) => {
    if (block.includes('\n')) return block;
    const paras = [];
    let cur = '';
    for (const x of block.split(/(?<=[.!?])\s+(?=[A-Z\u0001"'([])/)) {
      if (cur && cur.length + x.length > 260) { paras.push(cur); cur = x; } else cur = cur ? `${cur} ${x}` : x;
    }
    return [...paras, cur].join('\n\n');
  }).join('\n\n');
  return out.replace(/\u0001(\d+)\u0001/g, (_m, i) => code[+i]);
}

/** A short written title: the line's own `Title:`, what is parked, or its first clause when that is short; never cut-off words of the line. */
function titleOf(f, o = {}) {
  const own = plain(f.Title).replace(/[.\s]+$/, '');
  if (own && !PARKED_TITLE.test(own)) return clip(own, 90);
  const said = `${f.lead} ${f['In short'] || ''}`;
  if (own || /\b(?:is|are) (?:still )?parked\b/i.test(said)) {
    const ids = [...new Set(said.match(/V\d+\.\d+\.\d+-\d+/g) || [])], n = ids.length + (said.match(/,\s*-\d+\b/g) || []).length;
    const rounds = new Set(ids.map((i) => i.replace(/-\d+$/, '')));
    if (n === 1) return `${ids[0]} is parked`;
    return n > 1 ? (rounds.size === 1 ? `${[...rounds][0]} has ${n} parked items` : `${n} items are parked`) : 'A task is parked';
  }
  const first = plain(said).split(/[.:;!?](?=\s|$)|,\s+(?:because|so|but|and)\b/)[0].trim();
  if (first.length >= 8 && first.length <= 70) return first[0].toUpperCase() + first.slice(1);
  return `${o.from || 'A role'} ${o.blocked ? 'is blocked' : 'needs a decision'}${o.project ? ` on ${o.project}` : ''}`;
}

function replyOf(f) {
  if (f['Suggested reply']) return { action: 'text', text: sentence(f['Suggested reply'].replace(/^"(.*)"\.?$/, '$1')) };
  const m = /^(Approve|Decline)\b[:.,\s-]*([\s\S]*)$/i.exec(f['Suggested decision'] || '');
  return m ? { action: m[1].toLowerCase(), text: `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()}. ${sentence(m[2])}`.trim() } : null;
}

/** A path as the window may ask for it: relative, no `..`, no hidden folder, a readable file type. '' = refused. */
function cleanPath(p) {
  const s = String(p || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!s || s.length > 300 || s.startsWith('/') || /[:*?"<>|\u0000-\u001f]/.test(s) || s.split('/').some((x) => !x || x.startsWith('.'))) return '';
  return new RegExp(`\\.(?:${EXT})$`, 'i').test(s) ? s : '';
}
const mimeOf = (p) => IMAGE[(/\.([a-z0-9]+)$/i.exec(String(p || '')) || [, ''])[1].toLowerCase()] || '';

/** The images and files a text names (embeds, paths in backticks, plain vault paths). Round Reports have their own link. */
function attachmentsIn(text) {
  const t = String(text || ''), found = [];
  for (const m of t.matchAll(/!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]|!\[[^\]]*\]\(([^)]+)\)/g)) found.push(m[1] || m[2]);
  for (const m of t.matchAll(/`([^`\n]+)`/g)) if (m[1].includes('/') || mimeOf(m[1])) found.push(m[1]);
  for (const m of t.replace(/`[^`\n]*`/g, ' ').matchAll(new RegExp(`(?<![\\w/.])(?:Projects|Claude|notes)/[^|<>"*?:\\n]*?\\.(?:${EXT})\\b`, 'gi'))) found.push(m[0]);
  const all = [...new Set(found.map(cleanPath).filter((p) => p && !/Round Report \d/.test(p)))].slice(0, MAX_FILES);
  return { images: all.filter((p) => mimeOf(p)), files: all.filter((p) => !mimeOf(p)) };
}

/** A Handoffs line. It has only a date, so `dayOnly` is set and no time is ever shown. */
function fromHandoff(x, o = {}) {
  const f = fieldsOf(x.text), toColin = /^colin$/i.test(String(x.to || '').trim());
  const ask = f['Asking you to'], step = f['Hand step'];
  const need = [sentence(ask) || (o.blocked ? 'Clear the blocker so work can go on.' : 'Approve or decline this.')];
  if (step && !/^see details\b/i.test(step)) need.push(`**How:** ${sentence(step)}`);
  if (!toColin && f.Choices) need.push(`**Choices:** ${f.Choices}`);
  return {
    from: x.from || 'Unknown', to: 'Colin', project: o.project || '', dayOnly: true,
    title: titleOf(f, { from: x.from, project: o.project, blocked: o.blocked }),
    happened: layOut(sentence([f.lead, f['In short']].filter(Boolean).join(' '))) || 'The sender wrote no summary.',
    need: need.join('\n\n'), details: layOut([f['What this is'], f.details].filter(Boolean).join(' ')),
    attachments: { ...attachmentsIn(x.text), report: o.report || null }, reply: replyOf(f),
  };
}

/** V1.5.149: what the full Round Report says, for its Report message. Missing lines are ''. */
function reportFacts(full) {
  const t = String(full || '').replace(/\r\n?/g, '\n');
  const line = (name) => (new RegExp(`^\\*\\*${name}[^*\\n]*:\\*\\*[ \\t]*(.+)$`, 'm').exec(t) || [, ''])[1].trim();
  const steps = (t.split(/^## Steps[ \t]*$/m)[1] || '').split(/^## /m)[0].split(/^### /m).slice(1).map((s) => {
    const [head, ...body] = s.split('\n');
    return { head: head.trim(), body: body.join('\n').trim() };
  });
  const isBuild = (s) => /^\w+: Builder\b/.test(s.head), built = steps.filter(isBuild);
  return {
    tag: (/^# (.*?)\s*Round Report /m.exec(t) || [, ''])[1],
    changed: clip((built.length ? built : steps).map((s) => s.body).filter(Boolean).join('\n\n'), 1200),
    checked: steps.filter((s) => !isBuild(s)).map((s) => s.head),
    left: line('Left'), parked: line('Parked'), cost: (/\$[\d.,]*\d/.exec(line('Estimated cost')) || [''])[0], minutes: line('Minutes'),
  };
}

/** The one Report message of a finished round; a failed run keeps its own title and suggested reply. */
function fromRound(r) {
  const x = r.facts || reportFacts(''), name = `${r.project}${x.tag || r.round ? ' ' + (x.tag || r.round) : ''}`;
  const result = r.fail ? 'FAILED' : /^STOPPED/i.test(r.result || '') ? 'Stopped' : /^OK/i.test(r.result || '') ? 'OK' : 'WARN';
  const body = [`**Result:** ${result}. ${sentence(r.text)}`];
  if (x.changed) body.push(`**What changed**\n\n${layOut(x.changed)}`);
  if (x.checked.length) body.push(`**What was checked**\n\n${x.checked.map((c) => `- ${c}`).join('\n')}`);
  if (x.left || x.parked) body.push(`**Left or parked:** ${[x.left, x.parked && `Parked: ${x.parked}`].filter(Boolean).map(sentence).join(' ')}`);
  const spent = [x.cost && `cost about ${x.cost}`, x.minutes && `time ${x.minutes} min`].filter(Boolean).join(', ');
  if (spent) body.push(sentence(spent));
  return {
    from: 'Builder', to: 'Colin', project: r.project, dayOnly: false, title: r.fail ? `${name} failed` : `${name}: ${result}`,
    happened: body.join('\n\n'), need: r.fail ? 'Look at why it failed, then fix it or queue the Debugger.' : '',
    details: '', attachments: { ...attachmentsIn(r.text), report: { project: r.project, file: r.file } },
    reply: r.fail ? { action: 'text', text: 'Ask the Debugger to find the cause and fix it.' } : null,
  };
}

/** A 5-hour usage report: nothing is asked. */
const fromUsage = (title, summary) => ({ from: 'Usage', to: 'Colin', project: '', dayOnly: false, title, happened: summary, need: '', details: '', attachments: { images: [], files: [], report: null }, reply: null });

/** V1.6.5: the one Report message of the latest debugging run (a run log entry); nothing is asked. */
function fromDebugRun(e) {
  const known = (v) => (v && v !== 'n/a' ? v : '');
  const result = String(e.result || '').trim(), kind = (/^(OK|WARN|FAILED|STOPPED|NEEDS YOU)/i.exec(result) || [''])[0].toUpperCase();
  const spent = [known(e.model), known(e.effort), known(e.minutes) && `${e.minutes} min`, known(e.cost)].filter(Boolean).join(' · ');
  const body = [`**When:** ${e.stamp}`, `**Result:** ${result}`, `**What it did:** ${layOut(e.summary)}`, spent];
  return { ...fromUsage(kind ? `Debugging run: ${kind}` : 'Debugging run', body.filter(Boolean).join('\n\n')), from: 'Debugger' };
}

/** "Wed, Dec 23, 2026 at 2:05 PM"; without the time when only the date is known. */
function whenText(t, dayOnly) {
  if (!t) return '';
  const d = new Date(t), day = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  return dayOnly ? day : `${day} at ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
}

function selfTest() {
  const f = [], bad = (ok, name, got) => { if (!ok) f.push(name + (got === undefined ? '' : ': ' + JSON.stringify(got))); };
  const H = (text, o) => ({ date: '2026-12-23', from: 'Debugger', to: 'Colin', type: 'change', text, ...o });
  const full = fromHandoff(H('In short: The brain needs a model. Title: Pick a brain model Asking you to: choose one of the two. Suggested decision: Approve - the first is smaller. Suggested reply: Use the small one. Choices: Small | Large Details: See `notes/mockup/Brain A.png` and Projects/The Hive/notes/plan.md. Hand step: open both and compare. needs Colin'), { project: 'The Hive' });
  bad(full.title === 'Pick a brain model' && full.happened === 'The brain needs a model.', 'title and body', full);
  bad(full.need === 'Choose one of the two.\n\n**How:** Open both and compare.' && !/Hand step|Choices|needs Colin/.test(full.details), 'need and details', full);
  bad(full.reply && full.reply.text === 'Use the small one.', 'the suggested reply', full.reply);
  bad(full.attachments.images.join() === 'notes/mockup/Brain A.png' && full.attachments.files.join() === 'Projects/The Hive/notes/plan.md', 'attachments', full.attachments);
  // older lines: the parked marker title, no title, no labels at all
  const parked = (s) => fromHandoff(H(`In short: ${s} is still parked after the Debugger's try (V1.5.9). Title: Parked item needs you (V1.5.9) Asking you to: decide what happens to it. Suggested decision: Decline - It failed. Details: x needs Colin`));
  bad(parked('V1.5.9-1').title === 'V1.5.9-1 is parked' && parked('V1.5.9-2, V1.5.9-4').title === 'V1.5.9 has 2 parked items' && parked('V1.5.9-1, -2, -3').title === 'V1.5.9 has 3 parked items' && parked('General task').title === 'A task is parked', 'parked titles', parked('V1.5.9-1, -2, -3').title);
  bad(parked('V1.5.9-1').reply.action === 'decline' && parked('V1.5.9-1').reply.text === 'Decline. It failed.', 'an older suggestion is the reply');
  const old = fromHandoff(H('The build failed and the Builder cannot fix it. needs Colin', { from: 'Builder' }), { blocked: true });
  bad(old.title === 'The build failed and the Builder cannot fix it' && old.need === 'Clear the blocker so work can go on.' && old.reply === null, 'a line without labels', old);
  bad(fromHandoff(H('word '.repeat(40), { from: 'Builder' }), { blocked: true, project: 'P' }).title === 'Builder is blocked on P', 'never the first words of a long line');
  bad(fieldsOf('Write `Title:` first. Title: Real').Title === 'Real', 'a quoted label is not a label');
  const long = layOut(`Do this: (1) run \`a (1) b\`; (2) check it. ${'More words here. '.repeat(3)}`);
  bad(/\n\n1\. run `a \(1\) b`;\n2\. check it/.test(long), 'numbered points become a list', long);
  bad(layOut('A sentence of text that is here. '.repeat(20)).split('\n\n').length > 1 && layOut('a\n- b') === 'a\n- b', 'paragraphs');
  for (const p of ['../a.png', 'C:/a.png', '/etc/a.png', '.git/a.png', 'a/.env', 'a/b.js', 'https://x.org/a.png', '', null]) bad(cleanPath(p) === '', 'must refuse ' + p);
  bad(cleanPath('notes\\a b.PNG') === 'notes/a b.PNG' && mimeOf('a.PNG') === 'image/png' && mimeOf('a.md') === '', 'cleanPath and mimeOf');
  bad(!attachmentsIn('`Projects/X/notes/Reports/Round Report 2026-12-20 0100.md` `npm run build`').files.length, 'a report and a command are not files');
  bad(layOut('Ran plain `npm test` and `c') === 'Ran plain `npm test` and c', 'a cut-off code mark is dropped', layOut('Ran plain `npm test` and `c'));
  bad(layOut(`- a\n${'A sentence of text that is here. '.repeat(20)}`).split('\n\n').length > 1, 'a long line among others gets paragraphs');
  const t = Date.parse('2026-12-23T14:05:00');
  bad(/^Wed, Dec 23, 2026 at 2:05\sPM$/.test(whenText(t, false)) && whenText(t, true) === 'Wed, Dec 23, 2026' && full.dayOnly, 'no made-up time for a date-only line', whenText(t, false));
  const r = fromRound({ project: 'Px', round: 'V1.2.3 R1', fail: true, text: 'build broke', file: 'Round Report 2026-12-20 0300.md' });
  bad(r.title === 'Px V1.2.3 R1 failed' && r.happened === '**Result:** FAILED. Build broke.' && r.attachments.report.file && fromUsage('a', 'b').reply === null, 'round and usage messages', r);
  const facts = reportFacts('# V1.2.3 R1 Round Report 2026-12-20 0300\n\n**Result:** WARN. x\n**Parked (with the Debugger):** V1.2.3-2.\n**Left:** 0 rounds.\n**Estimated cost:** $0.25 (estimate)\n**Minutes:** 4\n\n## Steps\n### OK: Builder V1.2.3\nAdded a button.\n### OK: Build check\nfine\n\n## Your turn\n- test\n');
  const w = fromRound({ project: 'Px', round: '', result: 'WARN. x', fail: false, text: 'one parked', file: 'f.md', facts });
  bad(w.title === 'Px V1.2.3 R1: WARN' && w.need === '' && /Added a button\./.test(w.happened) && /- OK: Build check/.test(w.happened) && /Parked: V1\.2\.3-2\./.test(w.happened) && /Cost about \$0\.25, time 4 min\./.test(w.happened) && !/test/.test(w.happened), 'the report of a finished round', w);
  const d = fromDebugRun({ stamp: '2026-12-23 14:05', result: 'OK. fine', summary: 'Fixed it.', model: 'Sonnet', effort: 'n/a', minutes: '4', cost: '$0.20' });
  bad(d.title === 'Debugging run: OK' && d.from === 'Debugger' && d.need === '' && d.reply === null && d.happened === '**When:** 2026-12-23 14:05\n\n**Result:** OK. fine\n\n**What it did:** Fixed it.\n\nSonnet · 4 min · $0.20', 'the debugging run message', d);
  return f;
}

module.exports = { fieldsOf, fromHandoff, fromRound, reportFacts, fromUsage, fromDebugRun,whenText, plain, cleanPath, mimeOf, MAX_FILES, MAX_IMAGE, selfTest };
