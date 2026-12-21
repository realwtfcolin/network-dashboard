'use strict';
// V1.3.17: pure parts of the nightly UI check (plain Node, no Electron, no fs). Used by src/main-uicheck.js,
// Claude/Automation/ui-check.mjs and scripts/check.mjs. The check never changes anything: see READ_ONLY and skipReason.
const { CONFIG } = require('./config');
const R = require('./remote');

const VIEWS = ['Overview', 'Projects', 'Graph', 'Roles & Skills', 'Inbox', 'Admin', 'Setup'];   // V1.5.34: Reports -> Inbox
// The only invoke channels the hidden window may call. Anything else is refused and recorded.
const READ_ONLY = new Set(['vault:load', 'now:build', 'setup:check', 'setup:git', 'setup:projgit', 'obsidian:status', 'report:list', 'runlog:list',
  'runlog:detail', 'usage:model', 'usage:overview','overview:updates', 'reports:all', 'reports:read', 'brain:data',
  'admin:history', 'admin:state', 'fanout:plan', 'fanout:status', 'autoall:summary', 'agents:list', 'providers:status', 'remote:status']);
/** True when the check may let this channel through (never a changing or NEVER-listed channel). */
const mayCall = (ch) => READ_ONLY.has(ch) && !R.changes(ch) && !/^(run|handoff|priority|deploy|publish|site|gh|open|vault:(choose|clean|save))/.test(ch);

// Controls that must never carry data-qa="safe" (checked at build time by scripts/check.mjs).
const UNSAFE_WORDS = /run round|dry run|run all|\bstop\b|resume|clear lock|approve|decline|\bfix\b|add project|rotate|remote access|delete|remove|\bsend\b|publish|deploy|commit|push|\brun\b/i;
/** Names of controls (as found in source) whose nearby text matches an unsafe word. */
function unsafeMarks(src) {
  const bad = [];
  const re = /data-qa=["']safe["']/g;
  let m;
  while ((m = re.exec(src))) {
    const start = Math.max(0, src.lastIndexOf('<', m.index)), chunk = src.slice(start, m.index + 200);
    const hit = UNSAFE_WORDS.exec(chunk.split(/<\/button>|<\/a>|<\/label>/)[0]);
    if (hit) bad.push(hit[0]);
  }
  return bad;
}

/** Why the check must not start, or '' when it may. entries: [{ name, mtimeMs }] of the Automation folder. */
function skipReason(entries, now = Date.now(), project = 'Network Dashboard') {
  // 2026-12-20 (Colin): a PAUSED-<project>.txt or STOP-<project>.txt only skips the check for the project it names (this check tests
  // the Network Dashboard), so another project's pause no longer blocks the nightly UI check or the smoke test. A fresh .lock-* file (any
  // active run) and an unnamed PAUSED.txt or STOP.txt (the whole dashboard) still skip. This function only reads names; it never touches them.
  const slug = String(project).replace(/\s+/g, '_').toLowerCase();
  for (const e of entries || []) {
    const n = String(e && e.name || '');
    if (n.startsWith('.lock-') && now - e.mtimeMs < CONFIG.LOCK_MAX_MS) return 'skipped: a run is in progress';
    const s = /^STOP(?:-(.+))?\.txt$/i.exec(n);
    if (s && (!s[1] || /^all$/i.test(s[1]) || s[1].toLowerCase() === slug)) return 'skipped: a Stop request exists';
    const p = /^PAUSED(?:-(.+?))?(?:\.txt)?$/i.exec(n);
    if (p && (!p[1] || /^all$/i.test(p[1]) || p[1].toLowerCase() === slug)) return 'skipped: a pause file exists';
  }
  return '';
}

const icon = (ok) => (ok ? 'pass' : 'FAIL');
/** Plain one-sentence summary. results: [{ view, ok, errors, clicked, failed }]; refused: channels the UI tried to change. */
function headline(results, refused = [], started = true) {
  if (!started) return 'The app could not start, so nothing was checked.';
  const bad = results.filter((r) => !r.ok), clicked = results.reduce((a, r) => a + (r.clicked || 0), 0);
  if (!bad.length && !refused.length) return `All ${results.length} views opened and ${clicked} buttons worked.`;
  const parts = bad.map((r) => `${r.view} ${r.errors && r.errors[0] ? r.errors[0].slice(0, 80) : 'failed'}`);
  if (refused.length) parts.push(`the UI tried to change something (${[...new Set(refused)].join(', ')})`);
  return `${parts.length} problem${parts.length > 1 ? 's' : ''}: ${parts.join('; ')}.`;
}

/** Markdown report. `shots` maps view -> relative image path. */
function reportMd({ when, results, refused = [], started = true, hub = 'Network Dashboard', shots = {} }) {
  const out = ['---', `title: UI Check ${when}`, 'tags: [report, qa]', `updated: ${when.slice(0, 10)}`, '---', '', `# UI Check ${when}`, '', `Part of [[${hub}]]`, '', headline(results, refused, started), ''];
  out.push('| View | Result | Controls clicked | Errors | Screenshot |', '| --- | --- | --- | --- | --- |');
  for (const r of results) {
    const err = (r.errors || []).map((e) => String(e).replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 140)).join('<br>') || '-';
    out.push(`| ${r.view} | ${icon(r.ok)} | ${r.clicked || 0}${r.failed && r.failed.length ? ' (failed: ' + r.failed.join(', ') + ')' : ''} | ${err} | ${shots[r.view] ? `![[${shots[r.view]}]]` : '-'} |`);
  }
  if (refused.length) out.push('', '## Tried to change something', '', ...[...new Set(refused)].map((c) => `- \`${c}\``));
  return out.join('\n') + '\n';
}

function selfTest() {
  const f = [];
  const now = 1e12, ents = (n, age = 0) => [{ name: n, mtimeMs: now - age }];
  if (!/run is in progress/.test(skipReason(ents('.lock-X'), now))) f.push('fresh lock must skip');
  if (skipReason(ents('.lock-X', CONFIG.LOCK_MAX_MS + 1), now)) f.push('stale lock must not skip');
  if (!/Stop/.test(skipReason(ents('STOP-Network_Dashboard.txt'), now))) f.push('stop file must skip');
  if (!/pause/.test(skipReason(ents('PAUSED-Network_Dashboard.txt'), now))) f.push('this project\'s pause file must skip');
  if (!/pause/.test(skipReason(ents('PAUSED.txt'), now))) f.push('an unnamed pause file (whole dashboard) must skip');
  if (skipReason(ents('PAUSED-The_Hive.txt'), now) || skipReason(ents('PAUSED-File_and_Folder_Visualizer.txt'), now)) f.push('another project\'s pause file must not skip');
  if (skipReason(ents('STOP-The_Hive.txt'), now)) f.push('another project\'s stop file must not skip');
  if (!/Stop/.test(skipReason(ents('STOP-Clip_N_Farm.txt', 0).concat(ents('STOP-Network_Dashboard.txt')), now))) f.push('this project\'s stop file must skip even after another project\'s');
  if (skipReason(ents('run-log.txt'), now)) f.push('plain file must not skip');
  for (const c of ['run:start', 'run:stop', 'handoff:approve', 'priority:set', 'remote:rotate', 'open:folder', 'setup:fix', 'vault:cleanReports', 'task:add', 'gh:push', 'settings:layout'])
    if (mayCall(c)) f.push('changing channel allowed: ' + c);
  for (const c of ['vault:load', 'admin:history', 'reports:all']) if (!mayCall(c)) f.push('read channel refused: ' + c);
  for (const c of READ_ONLY) if (R.changes(c)) f.push('READ_ONLY holds a changing channel: ' + c);
  if (unsafeMarks('<button data-qa="safe" onClick={x}>Zoom in</button>').length) f.push('safe control flagged');
  if (!unsafeMarks('<button data-qa="safe" onClick={x}>Run round</button>').length) f.push('Run round not flagged');
  if (!unsafeMarks('<button data-qa="safe" aria-label="Stop">x</button>').length) f.push('Stop label not flagged');
  if (!/All 7 views opened and 3 buttons worked/.test(headline(VIEWS.map((v) => ({ view: v, ok: true, clicked: v === 'Graph' ? 3 : 0 })))))
    f.push('headline all good');
  if (!/^1 problem: Graph /.test(headline([{ view: 'Graph', ok: false, errors: ['boom'] }]))) f.push('headline problem');
  if (!/tried to change/.test(headline([], ['run:start']))) f.push('headline refused');
  if (!/\| Graph \| FAIL \|/.test(reportMd({ when: '2026-12-19 02:10', results: [{ view: 'Graph', ok: false, errors: ['a|b'] }] }))) f.push('report row');
  try { // V1.5.14: every pop-up backdrop blurs the page behind it
    const fs = require('fs'), path = require('path'), ui = path.join(__dirname, '..', 'ui');
    const css = fs.readFileSync(path.join(ui, 'styles.css'), 'utf8');
    const blur = css.match(/--modal-blur:\s*(\d+)px/);
    if (!blur || +blur[1] < 12) f.push('--modal-blur must be at least 12px');
    if (!/\.modal-back\s*\{[^}]*blur\(var\(--modal-blur\)\)/.test(css)) f.push('.modal-back must use --modal-blur');
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.css$/.test(e.name) ? [path.join(d, e.name)] : []));
    for (const p of walk(ui)) for (const m of fs.readFileSync(p, 'utf8').matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const body = m[2], sel = m[1].trim().split('\n').pop();
      if (/position:\s*fixed/.test(body) && /inset:\s*0/.test(body) && !/pointer-events:\s*none/.test(body) && !/blur\(var\(--modal-blur\)\)/.test(body)) f.push('full-screen fixed layer without modal blur: ' + sel);
    }
  } catch (e) { f.push('modal blur check failed: ' + e.message); }
  try { // V1.5.16-7: no glow on borders, palette text passes AA, the live level maps to the right option
    const fs = require('fs'), path = require('path'), ui = path.join(__dirname, '..', 'ui');
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.css$/.test(e.name) ? [path.join(d, e.name)] : []));
    for (const p of walk(ui)) {
      // V1.5.41: the one shared .is-working rule in styles.css may hold the orange box-shadow; everywhere else stays shadow-free.
      const css = fs.readFileSync(p, 'utf8').replace(/(^|\n)\.is-working\s*\{[^}]*\}/g, ''), name = path.basename(p);
      if (/glow|--dg\b|text-shadow|drop-shadow|var\(--g\)/.test(css)) f.push('glow left in ' + name);
      for (const m of css.matchAll(/box-shadow:\s*([^;}]+)/g)) {
        for (const part of m[1].split(/,(?![^()]*\))/)) {
          const nums = part.replace(/rgba?\([^)]*\)/g, ' ').match(/-?\d*\.?\d+px|\b0\b/g) || [];
          const blur = parseFloat(nums[2] || '0'), black = /rgba\(\s*0\s*,\s*0\s*,\s*0/.test(part) || !/rgba?\(|#|var\(/.test(part);
          if (blur > 0 && !black) f.push('colored box-shadow with blur in ' + name + ': ' + part.trim().slice(0, 40));
        }
      }
    }
    const shared = fs.readFileSync(path.join(ui, 'styles.css'), 'utf8'); // V1.5.41-3: the working look is one token plus one class used in three places
    if (!/--working:\s*#/.test(shared) || !/(^|\n)\.is-working\s*\{[^}]*box-shadow/.test(shared)) f.push('--working token or the shared .is-working rule is missing in styles.css');
    for (const [rel, what] of [['components/ClaudeChip.tsx', 'the top-bar chip'], ['views/Projects.tsx', 'the project card'], ['graph/GraphNode.tsx', 'the graph node']]) {
      if (!/is-working/.test(fs.readFileSync(path.join(ui, rel), 'utf8'))) f.push('.is-working is not used by ' + what);
    }
    const tok = fs.readFileSync(path.join(ui, 'tokens.ts'), 'utf8');
    if (/glow/.test(tok)) f.push('tokens.ts still has glow');
    const lum = (h) => { const n = parseInt(h.slice(1), 16), c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const base = /const BASE[^{]*\{([^}]*)\}/.exec(tok), txt = /const TEXT[^{]*\{([^}]*)\}/.exec(tok);
    const bases = Object.fromEntries([...(base ? base[1] : '').matchAll(/(\w+):\s*'(#[0-9A-Fa-f]{6})'/g)].map((m) => [m[1], m[2]]));
    const texts = Object.fromEntries([...(txt ? txt[1] : '').matchAll(/(\w+):\s*'(#[0-9A-Fa-f]{6})'/g)].map((m) => [m[1], m[2]]));
    if (Object.keys(bases).length !== 8) f.push('palette not read from tokens.ts');
    for (const [k, h] of Object.entries(bases)) for (const bg of ['#07090D', '#0E1117', '#141821']) if (ratio(texts[k] || h, bg) < 4.5) f.push(`contrast below AA: ${k} on ${bg}`);
    const L = require('./livelevel.js');
    if (L.liveLevel('auto', true, 'low') !== 'low' || L.liveLevel('auto', true, 'medium') !== 'medium' || L.liveLevel('auto', true, 'high') !== 'high') f.push('live level must map low, medium, high');
    if (L.liveLevel('auto', false, 'high') !== null || L.liveLevel('high', false, 'low') !== null) f.push('live level must be null when idle');
    if (L.liveLevel('auto', true, '') !== null) f.push('live level must be null when Auto has no effort yet');
    if (L.liveLevel('low', true, 'high') !== 'low') f.push('a manual level marks the chosen one');
    if (L.liveTip('auto', 'medium', 'builder') !== 'Auto is using Medium for the Builder step') f.push('live tooltip text');
    if (L.liveText('medium', 'builder') !== 'Builder, Medium' || L.liveText(null, 'builder') !== '') f.push('live meter text');
    if (L.boltsOf('low') !== 1 || L.boltsOf('medium') !== 2 || L.boltsOf('high') !== 3 || L.boltsOf('x') !== 0 || L.boltsOf() !== 0) f.push('boltsOf must give 1, 2, 3 and 0 for unknown');
    const fs2 = require('fs'), path2 = require('path');
    for (const d of ['components', 'graph', 'notices']) for (const n of fs2.readdirSync(path2.join(__dirname, '..', 'ui', d))) {
      if (!/\.tsx$/.test(n)) continue;
      const src = fs2.readFileSync(path2.join(__dirname, '..', 'ui', d, n), 'utf8');
      if (/>\s*\{[^}]*effort\}\s*</.test(src) || />\s*\{LV_LABEL\[[^}]*\}\s*</.test(src.replace(/<p[^>]*>[\s\S]*?<\/p>|<li[^>]*>[\s\S]*?<\/li>/g, ''))) f.push('effort shown as a word in ' + d + '/' + n);
    }
  } catch (e) { f.push('V1.5.16 look check failed: ' + e.message); }
  try { // V1.5.35-5: the run stepper stage model and its look
    const S = require('./stages.js'), fs = require('fs'), path = require('path'), ui = path.join(__dirname, '..', 'ui', 'components');
    let st = [];
    for (const [i, step] of ['pm-plan', 'builder', 'build-check', 'pm-review'].entries()) st = S.applyStep(st, step, 'R1', 1000 * (i + 1));
    if (st.map((s) => s.status).join() !== 'done,done,done,running') f.push('stage order: done, done, done, running');
    if (!st.slice(0, 3).every((s) => s.endedAt)) f.push('a finished stage needs an end time');
    if (S.stageMs(st[0], 99999) !== 1000) f.push('a done stage shows its real duration');
    if (S.endStages(st, 9000, true)[3].status !== 'failed') f.push('a failed run marks the running stage failed');
    if (S.applyStep(st, 'task', 'Debugger', 5000).pop().label !== 'Delegated to Debugger') f.push('a delegated task adds a node');
    if (st.some((s) => s.id === 'ui') || !S.applyStep(st, 'ui-build', '', 5000).some((s) => s.id === 'ui')) f.push('the UI build node appears only when the step exists');
    if (S.applyStep([], 'task', 'Builder', 1)[0].id !== 'build') f.push('a task on its own is the Build stage');
    if (S.stageFill({ id: 'build', label: 'Build', startedAt: 0, status: 'running' }, 5e9, 6e5) > 0.96) f.push('a running stage never shows full');
    if (/rm-phases/.test(fs.readFileSync(path.join(ui, 'RunMeter.tsx'), 'utf8').replace(/\/\/.*$/gm, ''))) f.push('RunMeter must not render .rm-phases');
    const css = fs.readFileSync(path.join(ui, 'runstepper.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    if (!/var\(--bw\)/.test(css) || /glow|box-shadow/i.test(css)) f.push('runstepper.css uses --bw and has no glow');
  } catch (e) { f.push('V1.5.35 stepper check failed: ' + e.message); }
  try { // V1.5.33-5: bold borders by token: --bw >= 2px, --bw-strong >= 3px, --line alpha >= .18, no raw 1px / 1.5px borders
    const fs = require('fs'), path = require('path'), ui = path.join(__dirname, '..', 'ui');
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.css$/.test(e.name) ? [path.join(d, e.name)] : []));
    const st = fs.readFileSync(path.join(ui, 'styles.css'), 'utf8');
    const px = (n) => { const m = new RegExp('--' + n + ':\\s*([\\d.]+)px').exec(st); return m ? parseFloat(m[1]) : 0; };
    if (px('bw') < 2) f.push('--bw must be at least 2px');
    if (px('bw-strong') < 3) f.push('--bw-strong must be at least 3px');
    const ln = /--line:\s*rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*([\d.]+)\s*\)/.exec(st);
    if (!ln || parseFloat(ln[1]) < 0.18) f.push('--line alpha must be at least .18');
    for (const p of walk(ui)) {
      css: for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
        for (const m of line.matchAll(/(?:border(?!-radius)[a-z-]*|outline):[^;}]*\b1(?:\.5)?px\b/g)) {
          if (/var\(--bw-hair\)/.test(m[0])) continue;
          f.push('raw 1px border in ' + path.basename(p) + ': ' + m[0].slice(0, 40)); break css;
        }
      }
    }
  } catch (e) { f.push('V1.5.33 border check failed: ' + e.message); }
  try { // V1.5.18-3: no clickable control rule sets cursor: default unless it is disabled
    const fs = require('fs'), path = require('path'), ui = path.join(__dirname, '..', 'ui');
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.css$/.test(e.name) ? [path.join(d, e.name)] : []));
    for (const p of walk(ui)) for (const m of fs.readFileSync(p, 'utf8').matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const sel = m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim();
      if (/cursor:\s*default/.test(m[2]) && /(^|[\s,>+~])(button|a\[href\]|\[role=["']?button["']?\])/.test(sel) && !/:disabled|aria-disabled/.test(sel)) f.push('clickable rule with cursor: default in ' + path.basename(p) + ': ' + sel.slice(0, 40));
    }
  } catch (e) { f.push('cursor check failed: ' + e.message); }
  try { // V1.5.19-5: the Overview inbox shows decisions only (no update rows, no "Waiting on you")
    const fs = require('fs'), path = require('path'), ui = path.join(__dirname, '..', 'ui');
    const model = fs.readFileSync(path.join(ui, 'overview', 'model.ts'), 'utf8');
    if (!/export type RowKind = 'decision';/.test(model) || /updateRows/.test(model)) f.push('inbox rows must be decision-only');
    for (const rel of ['overview/Inbox.tsx', 'views/Overview.tsx', 'overview/Activity.tsx']) {
      const src = fs.readFileSync(path.join(ui, rel), 'utf8');
      if (/Waiting on you|>\s*Updates|label:\s*'Updates|YourTurn|UpdateBody|clearUpdate/.test(src)) f.push('removed inbox text or plumbing left in ' + rel);
    }
    const inbox = fs.readFileSync(path.join(ui, 'overview', 'Inbox.tsx'), 'utf8');
    if (/localStorage/.test(inbox)) f.push('Inbox must not write localStorage');
    // V1.5.28-5: decisions only; no Earlier folder or approved / declined history in the Overview inbox.
    if (/\bEarlier\b|\bhandled\b|groupInbox/.test(inbox)) f.push('Inbox.tsx: Earlier or handled history rendering is back');
    if (!/<ChecksLine\b/.test(fs.readFileSync(path.join(ui, 'views', 'Projects.tsx'), 'utf8'))) f.push('Projects.tsx: the quiet Checklist (needs checks) line is missing');
    if (!/api\.approveHandoff/.test(inbox) || !/api\.declineHandoff/.test(inbox) || !/api\.openReport/.test(inbox) || !/Nothing needs you right now\./.test(inbox)) f.push('decision actions or empty state missing');
  } catch (e) { f.push('inbox check failed: ' + e.message); }
  try { // V1.5.55: Overview = greeting, Inbox and Activity in one row, then the usage row (charts right of the graph); Inbox reading pane default 1.5x; split saved in try/catch; stacked under 900px
    const fs = require('fs'), path = require('path'), ui = path.join(__dirname, '..', 'ui');
    const ov = fs.readFileSync(path.join(ui, 'views', 'Overview.tsx'), 'utf8');
    const ucss = fs.readFileSync(path.join(ui, 'usage', 'usage.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const ocss = fs.readFileSync(path.join(ui, 'overview', 'overview.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    if (!/\.ov-root\s*\{[^}]*flex-direction:\s*column/.test(ocss)) f.push('Overview root must be a column of rows');
    if (/useSplit|ov-left|ov-side/.test(ov)) f.push('Overview must not use the two-half split any more');
    const gi = ov.indexOf('<Greeting'), ti = ov.indexOf('className="ov-top"'), ui2 = ov.indexOf('className="ov-usage"');
    if (!(gi > 0 && gi < ti && ti < ui2)) f.push('Greeting must come first, then the Inbox and Activity row, then the usage row');
    if (!/className="ov-top"[^]*<Inbox [^]*<Activity\b/.test(ov.slice(ti, ui2))) f.push('Inbox and Activity must sit side by side in the ov-top row');
    if (!/<LiveChart[^]*className="ov-right"[^]*<RoundBars[^]*<TokenCard/.test(ov.slice(ui2))) f.push('Usage per round and Tokens used must sit right of Usage over time');
    if (!/@media \(max-width: 900px\)[\s\S]*\.ov-top\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*;/.test(ocss)) f.push('Overview must stack (Inbox, Activity, charts) under 900px');
    // V1.5.42: Overview boxes are separate grid/flex items (no absolute positioning); no fixed gap between Plan usage and Usage over time
    if (/\.ov-(top|usage|inbox|activity|gauges|right)\b[^{]*\{[^}]*position:\s*absolute/.test(ocss + ucss)) f.push('Overview boxes must not use absolute positioning');
    const sty = fs.readFileSync(path.join(ui, 'styles.css'), 'utf8'), us = (sty.match(/\.ov-ustatus\s*\{[^}]*\}/) || [''])[0];
    if (/\b(height|min-height|margin-bottom|padding-bottom):\s*\d/.test(us) || /margin:\s*0\s+0\s+[1-9]/.test(us)) f.push('Plan usage line must not reserve a fixed gap above Usage over time');
    const ib = fs.readFileSync(path.join(ui, 'inbox', 'InboxView.tsx'), 'utf8'), ibc = fs.readFileSync(path.join(ui, 'inbox', 'inbox.css'), 'utf8');
    const def = +(ib.match(/useSplit\('nd\.inbox\.split',\s*([\d.]+)/) || [])[1];
    if (!(def >= 0.62 && def <= 0.66)) f.push('Inbox reading pane default must be 1.5 times the old share (0.426 -> about 0.64)');
    if (!/minmax\(240px,\s*var\(--ib-l/.test(ibc)) f.push('Inbox list column must keep a 240px minimum');
    const sp = fs.readFileSync(path.join(ui, 'components', 'useSplit.ts'), 'utf8');
    if (!/try \{[^}]*localStorage\.getItem[\s\S]*?catch/.test(sp) || !/try \{[^}]*localStorage\.setItem[\s\S]*?catch/.test(sp)) f.push('useSplit must read and write localStorage in try/catch');
  } catch (e) { f.push('Overview layout check failed: ' + e.message); }
  try { // V1.5.20: the run meter sits in the dock column, --dock-gap above the dock; never a fixed numeric bottom
    const fs = require('fs'), path = require('path'), comp = path.join(__dirname, '..', 'ui', 'components');
    const rm = fs.readFileSync(path.join(comp, 'runmeter.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of rm.matchAll(/([^{}]*\.run-meter[^{}]*)\{([^}]*)\}/g))
      if (/position:\s*absolute/.test(m[2]) && /(^|[;\s])bottom:\s*-?\d/.test(m[2])) f.push('.run-meter has position: absolute with a numeric bottom: ' + m[1].trim().slice(0, 40));
    if (!/\.run-meter\s*\{[^}]*--dock-gap/.test(rm)) f.push('.run-meter must use --dock-gap');
    const st = fs.readFileSync(path.join(comp, 'dockstack.css'), 'utf8');
    if (!/--dock-gap:\s*(\d+)px/.test(st) || +st.match(/--dock-gap:\s*(\d+)px/)[1] < 20) f.push('--dock-gap must be at least 20px');
    if (!/\.g-dockstack\s*\{[^}]*flex-direction:\s*column[^}]*gap:\s*var\(--dock-gap\)/.test(st)) f.push('.g-dockstack must be a column with gap: var(--dock-gap)');
    const dock = fs.readFileSync(path.join(comp, 'RunDock.tsx'), 'utf8');
    if (!/className="g-dockstack"[\s\S]*<RunMeter[\s\S]*className=\{`glass g-dock/.test(dock)) f.push('RunDock must put the meter above the dock in .g-dockstack');
    if (/g-dock-caption/.test(dock)) f.push('the Auto run caption must not sit in the dock');
  } catch (e) { f.push('dock column check failed: ' + e.message); }
  try { // V1.5.21: Connect GitHub: filters, no --push, a disabled row keeps Open in Claude Code enabled
    for (const m of require('./gitconnect').selfTest()) f.push('gitconnect: ' + m);
    for (const m of require('./ghcli').selfTest()) f.push('ghcli: ' + m);   // V1.5.56
    const fs = require('fs'), path = require('path'), pj = path.join(__dirname, '..', 'ui', 'projects');
    const cg = fs.readFileSync(path.join(pj, 'ConnectGithub.tsx'), 'utf8');   // V1.5.56: nothing runs without the confirm step
    if ((cg.match(/confirmed: true/g) || []).length !== 1 || !/Create repository\?/.test(cg)) f.push('ConnectGithub: gh create must only be sent from the confirm pop-up');
    if (/--force/.test(cg) || /--force/.test(fs.readFileSync(path.join(__dirname, '..', 'main-gitconnect.js'), 'utf8'))) f.push('--force must never appear');
    const row = fs.readFileSync(path.join(pj, 'GitRow.tsx'), 'utf8'), at = row.indexOf('Not connected to GitHub');
    const tail = at < 0 ? '' : row.slice(at, row.indexOf('<ConnectGithub', at));
    if (!tail) f.push('GitRow: "Not connected to GitHub" chip missing');
    else {
      const dis = (tail.match(/, true, why\)/g) || []).length;
      if (dis !== 4) f.push('GitRow: the four GitHub buttons must be disabled with the tooltip (found ' + dis + ')');
      if (!/icon\('Open in Claude Code',[^\n]*\)\}/.test(tail) || /Open in Claude Code[^\n]*true/.test(tail)) f.push('GitRow: Open in Claude Code must stay enabled');
    }
    if (!/Connect GitHub/.test(row) || !/Create repository/.test(row)) f.push('GitRow: Connect GitHub / Create repository buttons missing');
    // V1.5.32: one uniform GitHub block (three rows in both states), equal-height cards
    if (!/why = 'Connect GitHub first'/.test(row)) f.push('GitRow: the disabled tooltip must be "Connect GitHub first"');
    // V1.5.52: General tasks and folder-less cards render no GitHub element; a project with no remote keeps Connect GitHub
    if (!/if \(isRemote \|\| !dir \|\| p\.general\) return null;/.test(row)) f.push('GitRow: General tasks / cards without a folder must return null');
    if (/Not applicable/.test(row) || /\bna\b/.test(row)) f.push('GitRow: the dead "Not applicable" branch must be gone');
    const body = row.slice(row.indexOf('<div className="gh-row"'), row.indexOf('<ConnectGithub')), parts = body.split(') : (');
    for (const cls of ['gh-r1', 'gh-r2', 'gh-r3']) if ((body.match(new RegExp('className="' + cls + '[ "]', 'g')) || []).length !== 2) f.push('GitRow: ' + cls + ' must appear once in the connected and once in the not-connected state');
    if (parts.length < 2 || !/'Not connected to GitHub'/.test(body) || !/'No commits on GitHub'/.test(body)) f.push('GitRow: the not-connected chips need the exact texts "Not connected to GitHub" and "No commits on GitHub"');
    if (!/<X size=\{12\} aria-label="No"/.test(row) || !/<Check size=\{12\} aria-label="Yes"/.test(row)) f.push('GitRow: chips need the X and Check icons with aria-labels');
    const css = fs.readFileSync(path.join(pj, 'projects.css'), 'utf8');
    if (!/\.pj-grid\s*\{[^}]*grid-auto-rows:\s*1fr/.test(css)) f.push('projects.css: .pj-grid must use grid-auto-rows: 1fr');
    if (/\.gh-(row|r1|r2|r3)\s*\{[^}]*flex-wrap:\s*wrap/.test(css) || /\.gh-r[123][^{]*\{[^}]*flex-wrap:\s*wrap/.test(css)) f.push('projects.css: the .gh-row rows must not wrap');
    if (!/\.gh-row\s*\{[^}]*margin-top:\s*auto/.test(css)) f.push('projects.css: .gh-row must be pinned to the card bottom (margin-top: auto)');
    const mg = fs.readFileSync(path.join(__dirname, '..', 'main-gitconnect.js'), 'utf8');
    if (/--push|shell:\s*true/.test(mg)) f.push('main-gitconnect must never push or use a shell');
  } catch (e) { f.push('connect github check failed: ' + e.message); }
  try { // V1.5.22: Add a project interview: filters, message, and prompt only ever reaches openClaudeArgs (no shell)
    for (const m of require('./interview').selfTest()) f.push('interview: ' + m);
    const fs = require('fs'), path = require('path');
    const ms = fs.readFileSync(path.join(__dirname, '..', 'main-setup.js'), 'utf8');
    if (!/interview\.cleanName/.test(ms) || !/openClaudeArgs\(getVault\(\), interview\.firstMessage/.test(ms)) f.push('main-setup: setup:openClaude must build the interview message through interview.js and openClaudeArgs');
    const pr = fs.readFileSync(path.join(__dirname, '..', 'ui', 'views', 'Projects.tsx'), 'utf8');
    if (!/Start the interview/.test(pr) || !/Copy the request/.test(pr)) f.push('Projects: Start the interview / Copy the request buttons missing');
  } catch (e) { f.push('interview check failed: ' + e.message); }
  try { // V1.5.23: every card with a report has Open; needs-you reports light the sidebar; opening marks them seen (attention.ts selfTest runs in the UI harness)
    const fs = require('fs'), path = require('path'), ui = path.join(__dirname, '..', 'ui');
    const rd = (...p) => fs.readFileSync(path.join(ui, ...p), 'utf8');
    const att = rd('projects', 'attention.ts'), pj = rd('views', 'Projects.tsx'), app = rd('App.tsx');
    if (!/export function attentionOf/.test(att) || !/export function selfTest/.test(att) || !/'9\+'/.test(att)) f.push('attention.ts: attentionOf, selfTest or the 9+ cap missing');
    if (!/kind !== 'needs' && r\.kind !== 'fail'/.test(att)) f.push('attention.ts: only needs and fail may count');
    // V1.5.34: Open goes to the Inbox for a needs-you or failed report, else to the summary in Admin > History
    if (!/className=\{`pcard-open/.test(pj) || !/>Open<\/button>/.test(pj) || !/markSeen\(project, file\)[\s\S]*goTo\('Inbox'\)[\s\S]*jumpToReport\(project, file, false\); goTo\('Admin'\)/.test(pj)) f.push('Projects: the Open button must mark seen, then open the Inbox or History');
    if (!/badge=\{badgeFor\(v\)\}/.test(app) || !/n: inbox\.unread/.test(app) || !/badgeText\(n\)/.test(app)) f.push('App: sidebar badges on Projects and Inbox missing');
    if (!/file: info\.name/.test(rd('projects', 'model.ts'))) f.push('model.ts: reportOf must carry the report file name');
    if (!/readReport[\s\S]{0,400}name: n,/.test(fs.readFileSync(path.join(__dirname, 'vault.js'), 'utf8'))) f.push('vault.js: lastReportInfo must carry the report file name');
  } catch (e) { f.push('report attention check failed: ' + e.message); }
  try { // V1.5.37: notices are cards at the bottom right, short toasts at the bottom center; nothing in the top bar
    const fs = require('fs'), path = require('path'), ui = path.join(__dirname, '..', 'ui');
    const rd = (...p) => fs.readFileSync(path.join(ui, ...p), 'utf8');
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(path.join(d, e.name))) : /\.(css|tsx?)$/.test(e.name) ? [path.join(d, e.name)] : []);
    for (const p of walk(ui)) if (!/slot\.tsx$/.test(p) && /app-notice|NoticeSlot|InSlot/.test(fs.readFileSync(p, 'utf8').replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, ''))) f.push('notices: ' + path.basename(p) + ' still uses the top-bar notice slot');
    const stack = (rd('notices', 'notices.css').match(/\.nt-stack\s*\{([^}]*)\}/) || [])[1] || '';
    if (!/position:\s*fixed/.test(stack) || !/right:/.test(stack) || !/bottom:/.test(stack)) f.push('notices.css: .nt-stack must be position: fixed with right and bottom');
    const nt = rd('notices', 'RunNotices.tsx'), app = rd('App.tsx');
    if (!/className="nt-stack"/.test(nt)) f.push('notices: RunNotices must render the .nt-stack card stack');
    if (!/role=\{n\.kind === 'failed' \? 'alert' : 'status'\}/.test(nt)) f.push('notices: failures need role="alert", others role="status"');
    if (!/Live<\/span>\s*<div className="flex-1" \/>/.test(app)) f.push('App: the spacer between Live and the Claude chip is missing');
    if (!/\.toast\s*\{[^}]*position:\s*fixed[^}]*bottom:/.test(rd('styles.css'))) f.push('styles.css: .toast must be fixed at the bottom');
    if (!/export function selfTest/.test(rd('notices', 'model.ts')) || !/HISTORY = 20/.test(rd('notices', 'model.ts'))) f.push('notices/model.ts: selfTest or the 20-item history cap missing');
  } catch (e) { f.push('notice slot check failed: ' + e.message); }
  try { // V1.5.34: the sidebar Reports tab is now the owner Inbox; reports live in Admin > History (inboxModel.ts selfTest runs in the UI harness)
    const fs = require('fs'), path = require('path'), ui = path.join(__dirname, '..', 'ui');
    const rd = (...p) => fs.readFileSync(path.join(ui, ...p), 'utf8');
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []);
    for (const p of walk(ui)) {
      const s = fs.readFileSync(p, 'utf8');
      if (/goTo\(\s*'Reports'\s*\)/.test(s)) f.push('goTo(\'Reports\') still in ' + path.basename(p));
      if (/view:\s*'Reports'/.test(s) || /setView\(\s*'Reports'\s*\)/.test(s)) f.push('a Reports sidebar entry or route is still in ' + path.basename(p));
    }
    const app = rd('App.tsx'), m = rd('inbox', 'inboxModel.ts'), list = rd('inbox', 'InboxList.tsx'), pane = rd('inbox', 'ReadingPane.tsx'), view = rd('inbox', 'InboxView.tsx');
    if (!/\{ view: 'Inbox', Icon: Inbox \}/.test(app) || !/import \{[^}]*\bInbox\b[^}]*\} from 'lucide-react'/.test(app) || !/<InboxView \/>/.test(app)) f.push('App: the Inbox entry with the lucide Inbox icon is missing');
    if (!/n: inbox\.unread/.test(app)) f.push('App: the Inbox badge must be the unread count');
    if (!/export function selfTest/.test(m) || !/OwnerInbox\.ownerItems/.test(m) || !/r\.kind !== 'needs' && r\.kind !== 'fail'/.test(m) || !/localStorage/.test(m) || !/try \{/.test(m)) f.push('inboxModel.ts: items from ownerItems and failed or needs-you rounds only, state in localStorage with try/catch, selfTest');
    if (!/All clear: nothing needs you\./.test(list) || !/Select all/.test(list)) f.push('InboxList: empty state or Select all missing');
    if (!/api\.approveHandoff/.test(pane) || !/api\.declineHandoff/.test(pane) || !/Open full report in History/.test(pane) || !/Mark done/.test(pane)) f.push('ReadingPane: Approve, Decline, Mark done or the History link missing');
    for (const k of ["'j'", "'k'", "'Enter'", "'e'", "'s'", "'u'", "'/'", "'?'"]) if (!view.includes('e.key === ' + k)) f.push('InboxView: key ' + k + ' missing');
    for (const p of [m, list, pane, view, rd('inbox', 'useInbox.ts')]) if (p.split('\n').length > 400) f.push('an inbox module is over 400 lines');
    if (/new Audio|AudioContext/.test(list + pane + view)) f.push('inbox: components must use sound.ts names, never their own audio');
    if (!/Round reports/.test(rd('admin', 'History.tsx')) || !/<Reports \/>/.test(rd('admin', 'History.tsx'))) f.push('History: the Round reports part is missing');
    if (!/setRaw/.test(rd('reports', 'ReportReader.tsx'))) f.push('ReportReader: the Raw toggle is missing');
    // V1.5.38-5: the summary report ("Needs you" first) and its raw pair; the reader's Raw toggle shows the raw half; the notice names what needs him
    for (const m of require('./reportsummary').selfTest()) f.push('reportsummary: ' + m);
    if (!/setRawText\(r\.raw/.test(rd('reports', 'ReportReader.tsx'))) f.push('ReportReader: Raw must show the "(raw)" half');
    if (!/Needs you: \$\{rep\.needs\}/.test(rd('notices', 'RunNotices.tsx'))) f.push('RunNotices: a needs-you finish must name what needs him');
    if (!/export const onJump/.test(rd('admin', 'jump.ts'))) f.push('jump.ts: onJump missing');
    if (!/inbox: true/.test(rd('notices', 'RunNotices.tsx'))) f.push('RunNotices: a new Inbox item must fire one notice');
  } catch (e) { f.push('inbox tab check failed: ' + e.message); }
  try { // V1.5.44-3: Round-plan-only queue, and an explicit "No rounds yet" line
    for (const m of require('./roundplan').selfTest()) f.push('roundplan: ' + m);
    const q = require('fs').readFileSync(require('path').join(__dirname, '..', 'ui', 'projects', 'QueueList.tsx'), 'utf8');
    if (!/No rounds yet/.test(q)) f.push('QueueList: the "No rounds yet" line is missing');
  } catch (e) { f.push('round plan check failed: ' + e.message); }
  try { // V1.5.54-4: the Debugger card (same `open` rule as the Tasks count; a needs-Colin row never gets a Start that bypasses Colin)
    for (const m of require('./debugcard').selfTest()) f.push('debugcard: ' + m);
    const rd = (...p) => require('fs').readFileSync(require('path').join(__dirname, '..', 'ui', ...p), 'utf8');
    const card = rd('projects', 'DebuggerCard.tsx');
    if (!/Nothing to debug/.test(card) || !/n > 0 && <span/.test(card) || !/'99\+'/.test(card)) f.push('DebuggerCard: empty state or the badge (hidden at 0, 99+ cap) missing');
    if (!/Details/.test(card) || !/Start Debugger/.test(card) || !/Dismiss/.test(card) || !/Answer/.test(card) || !/!you && !isRemote && <button/.test(card)) f.push('DebuggerCard: Details, Start Debugger (not on needs-you rows), Answer or Dismiss missing');
    { // V1.5.58: the Nightly vault check and the Debugger are their own cards, built on one shared shell, never inside General tasks
      const pj = rd('views', 'Projects.tsx'), shell = rd('projects', 'CardShell.tsx'), vcl = rd('projects', 'VaultCheckLine.tsx');
      if (!/<DebuggerCard/.test(pj) || /p\.general && <DebuggerCard/.test(pj)) f.push('Projects: the Debugger must be its own card, not inside the General tasks card');
      if (!/<VaultCheckLine/.test(pj) || /p\.general && <VaultCheckLine/.test(pj)) f.push('Projects: the Nightly vault check must be its own card, not inside the General tasks card');
      if (!/pcard-hd/.test(shell) || !/pcard-ic/.test(shell) || !/pcard-st/.test(shell) || !/<dl>/.test(shell) || !/pcard-bar five/.test(shell) || /GitRow|QueueList/.test(shell)) f.push('CardShell: needs the avatar, status line, stat rows and both usage bars, and no GitHub row or queue');
      if (!/<CardShell/.test(card) || !/<CardShell/.test(vcl)) f.push('The Debugger and Nightly vault check cards must use CardShell');
      if (!/slice\(0, 3\)/.test(card) || !/and \{n - 3\} more/.test(card) || !/dbc-all/.test(card)) f.push('Debugger card: first three rows, then `and N more` opening the full list in a pop-up');
      // V1.5.58: task-card accents live in the tokens and the shared shell, never as one-off styling on a card
      const tok = rd('tokens.ts'), css = rd('styles.css');
      if (!/VAULT_COLOR/.test(tok) || !/DEBUGGER_COLOR/.test(tok) || !/--accent-vault:/.test(css) || !/--accent-debugger:/.test(css) || !/--accent-vault-hover:/.test(css) || !/--accent-debugger-hover:/.test(css)) f.push('accent tokens for the Nightly vault check and the Debugger must exist (tokens.ts and styles.css)');
      if (!/accent = NEUTRAL_COLOR/.test(shell) || !/accent=\{VAULT_COLOR\}/.test(vcl) || !/accent=\{DEBUGGER_COLOR\}/.test(card)) f.push('CardShell takes an accent (neutral by default); the vault card is violet and the Debugger card aqua');
      if (/style=\{\{[^}]*(#[0-9a-f]{3,6}|rgb)/i.test(vcl + card)) f.push('the task cards must not set colours inline');
      const tk = require('fs').readFileSync(require('path').join(__dirname, 'tasks.js'), 'utf8'), md = rd('projects', 'model.ts');
      if (!/ownWaiting/.test(tk) || !/p\.ownWaiting \?\? p\.waiting/.test(md)) f.push('General tasks must count only its own tasks (ownWaiting), not the Debugger or vault check tasks');
    }
    if (!/debugcard:start/.test(require('fs').readFileSync(require('path').join(__dirname, '..', 'main-tasks.js'), 'utf8')) || !/queued/.test(require('fs').readFileSync(require('path').join(__dirname, '..', 'main-tasks.js'), 'utf8'))) f.push('main-tasks: debugcard:start must never queue a second task for the same row');
  } catch (e) { f.push('debugger card check failed: ' + e.message); }
  try { // V1.5.61: one shared Refresh (button, F5, Ctrl+R) that only reads and reloads data in place
    const fs3 = require('fs'), p3 = require('path'), ui = (...x) => fs3.readFileSync(p3.join(__dirname, '..', 'ui', ...x), 'utf8');
    const rf = ui('refresh.ts'), btn = ui('components', 'RefreshButton.tsx'), app = ui('App.tsx'), live = ui('graph', 'useLive.ts');
    if (!/export function refreshAll/.test(rf) || !/runRefreshers/.test(rf) || /location\.reload|window\.location/.test(rf + btn)) f.push('Refresh: one refreshAll() that re-runs the loaders; it must never reload the window');
    if (!/<RefreshButton/.test(app) || !/disabled=\{busy\}/.test(btn) || !/F5/.test(btn) || !/aria-label="Refresh"/.test(btn)) f.push('Refresh: the top bar needs the Refresh button (disabled while it runs, F5 and Ctrl+R)');
    if (!/export function runRefreshers/.test(live) || !/offR = onRefresh\(now \|\| f\)/.test(live)) f.push('Refresh: onVaultChange must register every vault listener with the refresh list');
    const win = fs3.readFileSync(p3.join(__dirname, '..', 'main-window.js'), 'utf8');
    if (!/window:refreshKey/.test(win) || !/F5/.test(win)) f.push('main-window: F5 and Ctrl+R must send window:refreshKey instead of reloading');
  } catch (e) { f.push('refresh check failed: ' + e.message); }
  try { // V1.5.59-5: the nightly pass runs three steps in order, skips on a run, Stop or pause file, and never edits, commits or deletes
    for (const m of require('./nightlypass').selfTest()) f.push('nightlypass: ' + m);
    const fs = require('fs'), path = require('path'), file = path.join(__dirname, '..', '..', '..', '..', 'Claude', 'Automation', 'ui-check.mjs');
    if (fs.existsSync(file)) {
      const src = fs.readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, '');
      const a = src.indexOf('skipReason('), b = src.indexOf('N.SIZES'), c = src.indexOf('scripts/check.mjs'), d = src.indexOf('N.handoffLine');
      if (!(a > 0 && a < b && b < c && c < d)) f.push('ui-check.mjs: skip check, then QA sizes, then the Debugger build check, then the handoff lines');
      if (!/N\.fresh\(found, existing\)/.test(src)) f.push('ui-check.mjs: a finding already in Handoffs must not be added again');
      if (/\bgit\b|\bcommit\b|\.push\(\s*['"]|\bdeploy\b|unlinkSync|rmSync|rmdirSync/.test(src) || /writeFileSync\((?!rep\b|path\.join\(reports, 'ui-check', 'last\.json'\))/.test(src)) f.push('ui-check.mjs: no commit, push, delete or write outside the report and handoff lines');
      if (/\.lock-|STOP-|PAUSED/.test(src)) f.push('ui-check.mjs: must never touch lock, stop or pause files');
    }
    if (/Bash|git|push/i.test(require('./nightly').toolsFor('QA Reviewer'))) f.push('QA Reviewer must get no shell');
  } catch (e) { f.push('nightly pass check failed: ' + e.message); }
  // V1.5.45-2: round 29 replay. A round with only handed-on items is skipped (CURRENT ROUND moves on), no new report on a repeat.
  try {
    const fs = require('fs'), path = require('path'), auto = path.join(__dirname, '..', '..', '..', '..', 'Claude', 'Automation');
    if (fs.existsSync(path.join(auto, 'run-round.mjs'))) {
      const rr = fs.readFileSync(path.join(auto, 'round-repeat.mjs'), 'utf8'), run = fs.readFileSync(path.join(auto, 'run-round.mjs'), 'utf8');
      if (!/openItems\(text, round\)\.length\) return none/.test(rr) || !/id !== skip && openItems\(text, id\)\.length/.test(rr)) f.push('round-repeat: a round with no Builder items must be skipped and the next round must have Builder work');
      if (!/s\.round === round && s\.stamp \? \{ stamp: s\.stamp, attempt: \(s\.attempt \|\| 1\) \+ 1/.test(rr)) f.push('round-repeat: a repeat must reuse the last report with attempt + 1');
      const at = run.indexOf('skipPlan(fs.readFileSync(TWEAKS'), b = run.indexOf('await runClaude(`Builder: round');
      if (at < 0 || b < 0 || at > b || !/if \(sp\.skip\)[\s\S]{0,2000}?continue;/.test(run)) f.push('run-round: the handed-on skip must run before the Builder step');
      if (!/writeReportPair\(REPORTS, slot\.stamp/.test(run) || !/saveSlot\(SLOT_FILE/.test(run)) f.push('run-round: the report must be written to the reused slot (no new report on a repeat)');
    }
  } catch (e) { f.push('round repeat check failed: ' + e.message); }
  return f;
}

module.exports = { VIEWS, READ_ONLY, mayCall, unsafeMarks, skipReason, headline, reportMd, selfTest };
