'use strict';
// V1.5.38-3: the short Round Report summary ("Needs you" first). No model, no fs: the UI imports it too.
// summarizeReport(rawText) -> { verdict, round, time, needs[], steps[], left, facts, details[] }
// summaryMarkdown(rawText, o) -> the summary note (under 40 lines) that run-round.mjs writes as "Round Report <id>.md";
// the unchanged full text goes to "Round Report <id> (raw).md" (rawNameOf). Old reports without a pair open as raw.
// (src/core/runsummary.js was already taken by the console run table, so this lives here.)

const MAX_LINES = 39;
const rawNameOf = (f) => String(f || '').replace(/(?: \(raw\))?\.md$/, '') + ' (raw).md';
const isRawName = (f) => / \(raw\)\.md$/.test(String(f || ''));
const summaryNameOf = (f) => String(f || '').replace(/ \(raw\)\.md$/, '.md');

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const plain = (s) => clean(s).replace(/\*\*/g, '').replace(/`/g, '');
const cap = (s, n) => (s.length > n ? s.slice(0, n - 3).trimEnd() + '...' : s);
const firstSentence = (s, n = 160) => { const t = clean(s); return cap((t.match(/^.*?[.!?](?=\s|$)/) || [t])[0], n); };
const ROUND_ID = /\bV\d+\.\d+\.\d+(?:-\d+)?\b/g;

/** What Colin has to do, from the text of one needs-you item. */
function actionOf(s) {
  const t = String(s || '');
  const cmd = (t.match(/`((?:npm(?:\.cmd)? run [\w:.-]+|node [^`]+|git [^`]+))`/) || t.match(/\b(npm(?:\.cmd)? run [\w:.-]+)/) || [])[1];
  if (cmd) return { action: `Run ${cmd}`, command: cmd };
  if (/screenshot/i.test(t)) return { action: 'Take the screenshots', command: '' };
  return { action: 'Decide', command: '' };
}

function parse(raw) {
  const text = String(raw || '').replace(/\r\n?/g, '\n');
  const fm = (text.match(/^---\n([\s\S]*?)\n---\n?/) || [, ''])[1];
  const lines = text.replace(/^---\n[\s\S]*?\n---\n?/, '').split('\n');
  const fields = {}, steps = [], details = [], stop = [];
  let section = 'top', cur = null, title = '', lead = '', project = '';
  for (const ln of lines) {
    const t = ln.trim();
    if (!t) { if (cur) cur.body.push(''); continue; }
    let m;
    if (!title && (m = /^#\s+(.+)$/.exec(t))) { title = m[1].trim(); continue; }
    if ((m = /^##\s+(.+)$/.exec(t))) {
      cur = null; const n = m[1].toLowerCase();
      section = /^steps?$/.test(n) ? 'steps' : /^stop note/.test(n) ? 'stop' : /^your turn/.test(n) ? 'turn' : 'other';
      if (section === 'other') details.push(t.replace(/^##\s+/, ''));
      continue;
    }
    if ((m = /^###\s+(OK|WARN(?:ING)?|FAIL(?:ED)?)\s*:\s*(.+)$/i.exec(t))) {
      const k = m[1].toUpperCase();
      cur = { status: k.startsWith('FAIL') ? 'FAIL' : k.startsWith('WARN') ? 'WARN' : 'OK', name: m[2].trim(), body: [] };
      steps.push(cur); continue;
    }
    if (/^###\s/.test(t)) { cur = null; details.push(t.replace(/^###\s+/, '')); continue; }   // a step it cannot parse
    if (cur) { cur.body.push(ln); continue; }
    if (section === 'turn') continue;   // the fixed "Your turn" checklist; it stays in the raw file
    if (section === 'stop') { stop.push(t.replace(/^[-*]\s+/, '')); continue; }
    if ((m = /^\*\*([^*]+?):\*\*\s*(.*)$/.exec(t))) {
      const k = m[1].toLowerCase();
      if (/^(result|left|models used|estimated cost|usage|usage reading|tokens|parked \(needs colin\))$/.test(k)) { fields[k] = m[2].trim(); continue; }
    }
    if (/^\*\*Automatic runs are paused/i.test(t)) { fields.paused = plain(t); continue; }
    if (section === 'top' && (m = /^Project:\s*\[\[([^\]|]+)/.exec(t))) { project = m[1]; continue; }
    if (section === 'top' && !lead && !/^\*\*/.test(t)) { lead = t; continue; }
    details.push(t);   // anything it cannot place: never dropped
  }
  return { fm, title, lead, project, fields, steps, details, stop };
}

function stepSentence(s) {
  const first = s.body.map((l) => l.trim()).find((l) => l && !/^(Mode|Learned|Skill|Delegate):/i.test(l)) || '';
  const segs = first.split(/\\n/).map(clean).filter(Boolean);
  const blocked = segs.map((x) => /^(\d+) blocked tool call/i.exec(x)).find(Boolean);
  let out = firstSentence(segs.filter((x) => !/^\d+ blocked tool call/i.test(x)).join(' ').replace(/^[-*]\s+/, ''), 150);
  if (blocked) out = `${out ? out + ' ' : ''}(${blocked[1]} blocked tool call${blocked[1] === '1' ? '' : 's'})`;
  return out || (s.status === 'OK' ? 'Done.' : 'See the raw report.');
}

function needsFrom(p) {
  const items = [], seen = new Set();
  const add = (what, why, from) => {
    const w = cap(plain(what).replace(/[:.]$/, ''), 90), k = w.toLowerCase();
    if (!w || seen.has(k)) return;
    seen.add(k);
    items.push({ what: w, why: firstSentence(plain(why), 180), ...actionOf(`${what} ${why}`), from });
  };
  const parked = p.fields['parked (needs colin)'];
  if (parked) for (const id of new Set(parked.match(ROUND_ID) || [])) add(`${id} is parked`, 'It needs a decision or a step only you can do.', 'Parked');
  const bullet = (b, from) => {
    const m = /^\*\*(.+?)\*\*\s*:?\s*(.*)$/.exec(b) || /^([^:]{3,70}):\s+(.*)$/.exec(b);
    if (m) add(m[1], m[2], from); else add(firstSentence(b, 80), b, from);
  };
  for (const s of p.steps) {
    let inList = false;
    s.body.forEach((ln, i) => {
      const t = ln.trim();
      if (!t) { inList = false; return; }
      const b = /^[-*]\s+(.*)$/.exec(t);
      if (inList && b) { bullet(b[1], s.name); return; }
      inList = false;
      const lead = /\b(?:not done|aren't done|are not done|isn't done|is not done|not finished|needs colin|left for you)\b[^:]*:\s*$/i.test(t);
      if (lead && !b && /^\s*[-*]\s+/.test(s.body[i + 1] || '')) { inList = true; return; }
      const nc = /needs Colin\**\s*(?:\([^)]*\))?\**\s*:\s*(.+)$/i.exec(t);
      if (nc) add(firstSentence(nc[1], 90), nc[1], s.name);
      else if (/^[-*]?\s*\**Not done\b[^:]*:\s*(.+)$/i.test(t)) { const r = /:\s*(.+)$/.exec(t)[1]; add(firstSentence(r, 90), r, s.name); }
    });
  }
  return items;
}

/** The structured summary of one raw Round Report. */
function summarizeReport(raw) {
  const p = parse(raw);
  const res = p.fields.result || '';
  const needs = needsFrom(p);
  const steps = p.steps.map((s) => ({ status: s.status, name: cap(plain(s.name), 70), sentence: stepSentence(s) }));
  const failed = /^(FAILED|ERROR)\b/i.test(res) || steps.some((s) => s.status === 'FAIL');
  const verdict = failed ? 'Failed' : needs.length || /^NEEDS YOU\b|needs you/i.test(res) ? 'Needs you'
    : steps.some((s) => s.status === 'WARN') || /^(WARN|STOPPED)\b/i.test(res) ? 'Done with notes' : 'Done';
  const tag = /^(V\d+\.\d+\.\d+(?:\s+R\d+)?)\s+Round Report/.exec(p.title);
  const bld = p.steps.map((s) => /^Build(?:er)?\s+(V\d+\.\d+\.\d+|R\w+)/i.exec(s.name)).find(Boolean);
  const cr = /CURRENT ROUND is now:?\s*(\S+?)\.?(?:\s|$)/.exec(res);
  const st = /Round Report (\d{4}-\d{2}-\d{2}) (\d{2})(\d{2})/.exec(p.title + ' ' + p.fm);
  const named = new Set();
  const all = [res, p.fields.left || '', ...p.steps.flatMap((s) => s.body)].join('\n').split(/(?<=[.!?])\s+|\n/);
  for (const sn of all) if (/CURRENT ROUND (?:is now|stays|left at)|still (?:pending|open)|\bleft at\b|not finished/i.test(sn)) for (const id of sn.match(ROUND_ID) || []) named.add(id);
  return {
    verdict, round: tag ? tag[1] : bld ? bld[1] : cr ? cr[1] : '', time: st ? `${st[1]} ${st[2]}:${st[3]}` : '',
    title: p.title, project: p.project, lead: p.lead, result: res, needs, steps,
    left: { line: plain(p.fields.left || ''), named: [...named] },
    facts: { models: plain(p.fields['models used'] || ''), cost: plain(p.fields['estimated cost'] || '').replace(/\s*\(.*\)\s*$/, ''), tokens: plain(p.fields.tokens || ''),
      usage: plain(p.fields.usage || ''), reading: plain(p.fields['usage reading'] || ''), paused: p.fields.paused || '' },
    details: [...p.stop.map((l) => 'Stop note: ' + l), ...p.details],
  };
}

/** V1.5.38-4: what needs Colin in a few words, for the run-end notice ("run ui:build, screenshots, 1 decision"); '' when nothing. */
function needsLine(raw) {
  const parts = [];
  let shots = 0, decide = 0;
  for (const n of summarizeReport(raw).needs) {
    if (n.command) { const c = 'run ' + n.command.replace(/^npm(?:\.cmd)? run /, ''); if (!parts.includes(c)) parts.push(c); }
    else if (n.action === 'Take the screenshots') shots++;
    else decide++;
  }
  if (shots) parts.push('screenshots');
  if (decide) parts.push(`${decide} decision${decide === 1 ? '' : 's'}`);
  return cap(parts.join(', '), 80);
}

/** The summary note text. o: { rawFile, project } (both optional). Always under 40 lines. */
function summaryMarkdown(raw, o = {}) {
  const s = summarizeReport(raw);
  const fmIn = (String(raw || '').replace(/\r\n?/g, '\n').match(/^---\n([\s\S]*?)\n---/) || [, ''])[1];
  const fm = ['---', ...fmIn.split('\n').filter((l) => l.trim() && !/^summary:/.test(l)), 'summary: true', '---'];
  const title = s.title || 'Round Report';
  const project = o.project || s.project;
  const rawStem = o.rawFile ? String(o.rawFile).replace(/\.md$/, '') : '';
  const render = (c) => {
    const L = [...fm, '', `# ${title}`, '', `**Verdict:** ${[s.verdict, s.round, s.time].filter(Boolean).join(' · ')}`];
    if (s.result) L.push(`**Result:** ${s.result}`);
    if (s.needs.length) {
      L.push('', '## Needs you');
      for (const n of s.needs.slice(0, c.needs)) L.push(`- **${n.what}**${n.why ? ': ' + n.why : ''} **Do:** ${n.action}.`);
      if (s.needs.length > c.needs) L.push(`- ${s.needs.length - c.needs} more: open the raw report.`);
    }
    if (s.steps.length) {
      L.push('', '## What was done');
      const keep = s.steps.length > c.steps ? s.steps.filter((x) => x.status !== 'OK').concat(s.steps.filter((x) => x.status === 'OK')).slice(0, c.steps) : s.steps;
      for (const x of s.steps) if (keep.includes(x)) L.push(`- ${x.status} · ${x.name}: ${x.sentence}`);
      if (keep.length < s.steps.length) L.push(`- ${s.steps.length - keep.length} more steps: see the raw report.`);
    }
    if (s.left.line || s.left.named.length) L.push('', '## What is left', `- ${s.left.line || 'Not stated.'}${s.left.named.length ? ` Named: ${s.left.named.join(', ')}.` : ''}`);
    const f = s.facts, facts = [f.models && `Models: ${f.models}`, f.cost && `Estimated cost: ${f.cost}`, f.tokens && `Tokens: ${f.tokens}`,
      (f.usage || f.reading) && `Usage: ${[f.usage, f.reading && 'Reading: ' + f.reading].filter(Boolean).join(' ')}`, f.paused].filter(Boolean).slice(0, c.facts);
    if (facts.length) L.push('', '> [!info]- Run facts', ...facts.map((x) => '> ' + x));
    if (s.details.length && c.details) {
      L.push('', '## Details');
      for (const d of s.details.slice(0, c.details)) L.push('- ' + cap(clean(d), 200));
      if (s.details.length > c.details) L.push(`- ${s.details.length - c.details} more lines: open the raw report.`);
    }
    L.push('', [project && `Project: [[${project}]]`, rawStem && `[[${rawStem}|Open the raw report]]`].filter(Boolean).join(' · '));
    return L;
  };
  const c = { needs: 99, steps: 99, details: 99, facts: 5 };
  let L = render(c);
  for (const [k, min] of [['details', 2], ['steps', 4], ['needs', 4], ['facts', 2], ['details', 0], ['steps', 2], ['needs', 2]]) {
    while (L.length > MAX_LINES && c[k] > min) { c[k] = Math.min(c[k], k === 'facts' ? 5 : 12) - 1; L = render(c); }
  }
  return L.join('\n') + '\n';
}

// The 0437 report (Network Dashboard, 2026-12-20), shortened where lines were long.
const FIXTURE = ['---', 'title: Round Report 2026-12-20 0437', 'tags: [network-dashboard, history]', 'updated: 2026-12-20', '---', '',
  '# Round Report 2026-12-20 0437', '', 'V1.5.25 ran, but items are still open and need a decision from you (see the Owner Inbox).', '', 'Project: [[Network Dashboard]]', '',
  '**Result:** NEEDS YOU. Stopped: needs you. The round is not finished. Finished 1 round(s). CURRENT ROUND is now: V1.5.25.',
  '**Left:** 2 rounds, 7 items still pending.',
  '**Models used:** Plan: Project Manager sonnet, medium (Auto Medium); Build V1.5.25: Builder sonnet, medium (Auto Medium); Review V1.5.25: Project Manager sonnet, low (Auto Low)',
  '**Estimated cost:** $1.99 (client-side estimate; your usage page is the real number)', '**Usage:** last real reading 0% (5-hour), 25h 23m old.',
  '**Usage reading:** estimated (no fresh real reading).', '**Tokens:** 2,060,070 total (input 70, output 44,754, cache read 1,807,767, cache write 207,479)', '',
  '## Steps', '### OK: PM plan', 'I created no new rounds. All six requests in the one pending note were already planned in `TWEAKS.md`.',
  '- Request 1 (overlap of the progress bar and run bar, High) is merged into **V1.5.20**.', '- CURRENT ROUND stays **V1.5.25**, because it was not "none".', '',
  'Mode: Project Manager', 'Learned: nothing new', 'Skill: none fit (everything was already planned)', '',
  '### WARN: Builder V1.5.25', "1 blocked tool call(s): node -e \"const T=require('./src/core/tidy.js')\"\\nV1.5.25-2 to -5 are built and `npm run build` passes (162 files). Three things aren't done:",
  '- **Curved hand-off lines:** the edges are straight SVG `line`s, so curving them means rewriting `Stage.tsx` to use paths.',
  "- **`npm run ui:build`:** I didn't run it (TypeScript isn't type-checked here).",
  "- **Graph screenshots:** I didn't take any. You asked for them at 1280 and 1920 px, idle and mid-run.", '',
  '- **Layout:** `assistantLayout()` in `src/core/tidy.js` now puts the Assistant in the centre with roles on fixed hexagon rings.',
  '- **TWEAKS.md:** I added a Done entry. CURRENT ROUND stays at V1.5.25 because V1.5.25-1 (the Art Director\'s layout sketch) is still open.', '',
  'Mode: Builder', 'Learned: nothing new', 'Skill: Run a Round', '', '### OK: Build check V1.5.25', 'build passed', '', '### OK: UI build V1.5.25', 'dist-ui rebuilt', '',
  '### OK: Checkpoint tag', 'v1.5.25', '', '### OK: PM review V1.5.25', 'PASS', 'V1.5.25-2 to -5 are in Done with a note, and the script\'s build check passed.',
  "I didn't plan a fix round for any of these: the curves are a missing feature, not a code bug, and the other two are `needs Colin` items.", '',
  '### OK: Delegated to Art Director: Deliver the V1.5.25-1 layout sketch', 'I made the V1.5.25-1 layout sketch.', 'Mode: Art Director · Learned: nothing new · Skill: none fit (a one-off sketch).', '',
  '## Your turn', '- Test the build, then add comments to [[Projects/Network Dashboard/notes/Inbox|Pending changes]] under New.', '- Note the usage percent here: ', ''].join('\n');

function selfTest() {
  const f = [];
  const s = summarizeReport(FIXTURE);
  if (s.verdict !== 'Needs you') f.push('0437 verdict: ' + s.verdict);
  if (s.round !== 'V1.5.25' || s.time !== '2026-12-20 04:37') f.push('round and time: ' + s.round + ' ' + s.time);
  const w = s.needs.map((n) => n.what).join(' | ');
  if (s.needs.length !== 3 || !/Curved hand-off lines/.test(w) || !/npm run ui:build/.test(w) || !/Graph screenshots/.test(w)) f.push('the Builder\'s three not-done items: ' + w);
  const ui = s.needs.find((n) => /ui:build/.test(n.what));
  if (!ui || ui.action !== 'Run npm run ui:build' || ui.command !== 'npm run ui:build') f.push('ui:build action: ' + JSON.stringify(ui));
  if ((s.needs.find((n) => /screenshots/.test(n.what)) || {}).action !== 'Take the screenshots') f.push('screenshots action');
  if (!s.left.named.includes('V1.5.25') || !s.left.named.includes('V1.5.25-1') || !/2 rounds/.test(s.left.line)) f.push('Left must list named rounds: ' + JSON.stringify(s.left));
  if (s.steps.slice(0, 4).map((x) => x.status).join() !== 'OK,WARN,OK,OK') f.push('step order: ' + s.steps.map((x) => x.status).join());
  if (!/1 blocked tool call\)$/.test(s.steps[1].sentence) || !/^V1\.5\.25-2 to -5 are built/.test(s.steps[1].sentence)) f.push('builder sentence: ' + s.steps[1].sentence);
  if (s.facts.cost !== '$1.99' || !/2,060,070/.test(s.facts.tokens) || !/Builder sonnet/.test(s.facts.models)) f.push('run facts: ' + JSON.stringify(s.facts));
  const md = summaryMarkdown(FIXTURE, { rawFile: 'Round Report 2026-12-20 0437 (raw).md' }), lines = md.trimEnd().split('\n');
  if (lines.length >= 40) f.push('summary must be under 40 lines: ' + lines.length);
  if (md.indexOf('## Needs you') < 0 || md.indexOf('## Needs you') > md.indexOf('## What was done')) f.push('Needs you must come first');
  if (!/\[\[Round Report 2026-12-20 0437 \(raw\)\|Open the raw report\]\]/.test(md) || !/Project: \[\[Network Dashboard\]\]/.test(md)) f.push('summary must link the raw file and the hub');
  if (!/^summary: true$/m.test(md) || !/^\*\*Result:\*\* NEEDS YOU/m.test(md) || !/> \[!info\]- Run facts/.test(md)) f.push('summary frontmatter, Result line or collapsed Run facts');
  const clean2 = summaryMarkdown('# Round Report 2026-12-21 0100\n\n**Result:** OK. Finished 1 round(s).\n\n## Steps\n### OK: Builder V1.5.40\nAll built.\n### OK: Build check V1.5.40\nbuild passed\n');
  if (/## Needs you/.test(clean2) || !/\*\*Verdict:\*\* Done · V1\.5\.40/.test(clean2)) f.push('a clean report has no Needs you section and verdict Done');
  const odd = summarizeReport('**Result:** OK.\n## Steps\n### Something odd happened\nstray text\n### OK: Builder R1\nfine\n');
  if (!odd.details.includes('Something odd happened') || !odd.details.includes('stray text') || odd.steps.length !== 1) f.push('an unparseable step must go under Details: ' + JSON.stringify(odd.details));
  if (summarizeReport('**Result:** FAILED: build broke\n## Steps\n### FAILED: Build check V1\nboom\n').verdict !== 'Failed') f.push('failed verdict');
  if (summarizeReport('**Result:** OK.\n## Steps\n### WARN: Builder V1\nslow\n').verdict !== 'Done with notes') f.push('notes verdict');
  const nc = summarizeReport('**Result:** OK.\n## Steps\n### OK: Builder V1\n-3 **needs Colin (parked 2026-12-20)**: run `npm run ui:build` and check the look.\n');
  if (nc.needs.length !== 1 || nc.needs[0].command !== 'npm run ui:build') f.push('needs Colin: sentence: ' + JSON.stringify(nc.needs));
  const pk = summarizeReport('**Result:** NEEDS YOU.\n**Parked (needs Colin):** V1.5.9-2, V1.5.9-3. See the Owner Inbox.\n');
  if (pk.needs.length !== 2 || pk.needs[0].what !== 'V1.5.9-2 is parked') f.push('parked line: ' + JSON.stringify(pk.needs));
  if (rawNameOf('Round Report 2026-12-20 0437.md') !== 'Round Report 2026-12-20 0437 (raw).md' || summaryNameOf('Round Report 2026-12-20 0437 (raw).md') !== 'Round Report 2026-12-20 0437.md'
    || !isRawName('Round Report 2026-12-20 0437 (raw).md') || isRawName('Round Report 2026-12-20 0437.md') || rawNameOf(rawNameOf('a.md')) !== 'a (raw).md') f.push('raw and summary names must pair');
  let big = '# Round Report 2026-12-22 0100\n**Result:** FAILED.\n## Steps\n';
  for (let i = 0; i < 30; i++) big += `### ${i % 3 ? 'OK' : 'WARN'}: Step ${i}\nNot done: needs Colin: run \`npm run x${i}\` now.\n### Odd ${i}\n`;
  if (summaryMarkdown(big).trimEnd().split('\n').length >= 40) f.push('a long report summary must still be under 40 lines');
  if (needsLine(FIXTURE) !== 'run ui:build, screenshots, 1 decision' || needsLine('**Result:** OK.\n## Steps\n### OK: Builder V1\nAll built.\n') !== '') f.push('needsLine: ' + needsLine(FIXTURE));
  return f;
}

module.exports = { summarizeReport, summaryMarkdown, needsLine, rawNameOf, summaryNameOf, isRawName, actionOf, selfTest };
