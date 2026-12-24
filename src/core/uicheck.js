'use strict';
// V1.3.17: pure parts of the nightly UI check (plain Node, no Electron, no fs). Used by src/main-uicheck.js,
// Claude/Automation/ui-check.mjs and scripts/check.mjs. The check never changes anything: see READ_ONLY and skipReason.
const { CONFIG } = require('./config');
const R = require('./remote');

const VIEWS = ['Overview', 'Projects', 'Graph', 'Roles & Skills', 'Agents', 'Inbox', 'Admin', 'Settings'];   // V1.5.34: Reports -> Inbox
// The only invoke channels the hidden window may call. Anything else is refused and recorded.
const READ_ONLY = new Set(['vault:load', 'now:build', 'setup:check', 'setup:git', 'setup:projgit', 'obsidian:status', 'report:list', 'runlog:list',
  'runlog:detail', 'usage:model', 'usage:overview','overview:updates', 'reports:all', 'reports:read', 'brain:data',
  'admin:history', 'admin:state', 'fanout:plan', 'fanout:status', 'autoall:summary', 'agents:list', 'agents:board', 'providers:status', 'remote:status',
  'usage:tokens', 'vaultcheck:view', 'debugcard:list', 'queue:list',
  'blockers:list', 'handled:list', 'safecmd:status', 'app:status', 'queue:tasks', 'hive:status', 'live:status']);   // 2026-12-21: the five read-only channels the new views call on load   // 2026-12-20: read-only channels the views call (runlog:list was already allowed)
/** True when the check may let this channel through (never a changing or NEVER-listed channel). */
const mayCall = (ch) => READ_ONLY.has(ch) && !R.changes(ch) && !/^(run(?!log:)|handoff|priority|deploy|publish|site|gh|open|vault:(choose|clean|save))/.test(ch);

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
  if (!/All 8 views opened and 3 buttons worked/.test(headline(VIEWS.map((v) => ({ view: v, ok: true, clicked: v === 'Graph' ? 3 : 0 })))))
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
    if (!/\.ov-dr-back,\s*\.modal-back\s*\{[^}]*var\(--modal-dim\)[^}]*blur\(var\(--modal-blur\)\)/.test(css)) f.push('V1.5.84-2: one shared backdrop rule for .ov-dr-back and .modal-back');
    // The CSS minifier keeps only the -webkit- form when both are written, and the app's engine ignores that form: no pop-up or glass panel blurred.
    const all = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(path.join(d, e.name)) : /\.css$/.test(e.name) ? [path.join(d, e.name)] : []));
    for (const p of all(ui)) if (/-webkit-backdrop-filter\s*:/.test(fs.readFileSync(p, 'utf8'))) f.push('write backdrop-filter only, no -webkit- copy: ' + path.basename(p));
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
    { // V1.5.79: a task on its own is ONE step named for the task (not "Build"), with no Check or Review
      const RS = require('./runsteps'), one = S.applyStep([], 'task', 'Vault Librarian', 1, RS.taskLabel);
      if (one.length !== 1 || one[0].id !== 'task' || one[0].label !== 'Vault check' || S.applyStep([], 'task', 'Debugger', 1, RS.taskLabel)[0].label !== 'Debugging' || S.applyStep([], 'task', 'Project Manager', 1, RS.taskLabel)[0].label !== 'Task · Project Manager') f.push('a task on its own is one step named for the task (Vault check, Debugging, Task · <Role>)');
    }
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
    if (/ChecksLine/.test(fs.readFileSync(path.join(ui, 'views', 'Projects.tsx'), 'utf8'))) f.push('Projects.tsx: the Checklist line was removed in V1.5.104');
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
    for (const m of require('./runcolor').selfTest()) f.push('runcolor: ' + m);   // V1.5.137-2
    for (const m of require('./runstate').selfTest()) f.push('runstate: ' + m);   // V1.5.138-1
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
    // V1.5.65 (Colin): cards size to their content; stretched equal rows left a big empty gap above the queue divider on short cards
    if (/\.pj-grid\s*\{[^}]*grid-auto-rows:\s*1fr/.test(css) || !/\.pj-grid\s*\{[^}]*align-items:\s*start/.test(css)) f.push('projects.css: .pj-grid must size cards to their content (align-items: start, no grid-auto-rows: 1fr)');
    if (/\.gh-(row|r1|r2|r3)\s*\{[^}]*flex-wrap:\s*wrap/.test(css) || /\.gh-r[123][^{]*\{[^}]*flex-wrap:\s*wrap/.test(css)) f.push('projects.css: the .gh-row rows must not wrap');
    if (!/\.gh-row\s*\{[^}]*margin-top:\s*auto/.test(css)) f.push('projects.css: .gh-row must be pinned to the card bottom (margin-top: auto)');
    // V1.5.74: Ctrl+Shift+R reloads the whole window from the built UI
    if (!/input\.shift[\s\S]{0,200}reloadIgnoringCache/.test(fs.readFileSync(path.join(__dirname, '..', 'main-window.js'), 'utf8'))) f.push('main-window: Ctrl+Shift+R must call reloadIgnoringCache');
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
  try { // V1.5.67: one handled/read state; every place that decides "needs you" reads it (rules and marks tested in core/handled.js)
    const fs = require('fs'), path = require('path'), ui = path.join(__dirname, '..', 'ui');
    const rd = (...p) => fs.readFileSync(path.join(ui, ...p), 'utf8');
    const att = rd('projects', 'attention.ts'), pj = rd('views', 'Projects.tsx'), ibx = rd('inbox', 'useInbox.ts'), view = rd('inbox', 'InboxView.tsx');
    if (!/core\/handled\.js/.test(att) || !/api\.handledMark/.test(att) || !/api\.handledList/.test(att)) f.push('attention.ts: marks must come from core/handled.js and be saved through handled:mark / handled:list');
    if (!/seen = useSeen\(\)[\s\S]*attentionOf\(list, seen\)/.test(pj) || !/\{attn && <i className=\{`pcard-dot/.test(pj)) f.push('Projects: the blinking dot must follow attentionOf (marked items never blink)');
    if (!/pcard-done \$\{mk\.how\}/.test(pj) || !/markLabel\(mk\)/.test(pj) || !/mk \? 'done' : rep\.kind/.test(pj)) f.push('Projects: a handled or read report must show a check mark (word and time in its tooltip) and a calm Open button');
    if (!/itemMarkKey/.test(ibx) || !/how !== 'handled'/.test(ibx)) f.push('useInbox: a handled item must leave the list');
    if (!/markKey\(itemMarkKey\(it\), how\)/.test(view) || !/mark\(keys, 'handled'\)/.test(view) || !/mark\(\[k\], 'read'\)/.test(view)) f.push('InboxView: open must mark read; Mark done must mark handled');
    const mb = fs.readFileSync(path.join(__dirname, '..', 'main-blockers.js'), 'utf8');
    if (!/addMark\(s, H\.keyOf\(b\.project, b\.file\), 'handled'/.test(mb) || mb.indexOf("addMark(s, H.keyOf") - mb.lastIndexOf('settings.update', mb.indexOf("addMark(s, H.keyOf")) > 600) f.push('main-blockers: the handled mark must be written with the action, after the plan succeeded');
    if (fs.existsSync(path.join(__dirname, '..', 'ui', 'overview', 'YourTurn.tsx')) && !/useMarks\(\)/.test(rd('overview', 'YourTurn.tsx'))) f.push('YourTurn: a handled report must leave Waiting on you');
  } catch (e) { f.push('handled state check failed: ' + e.message); }
  try { // V1.5.37: notices are cards at the bottom right, short toasts at the bottom center; nothing in the top bar
    const fs = require('fs'), path = require('path'), ui = path.join(__dirname, '..', 'ui');
    const rd = (...p) => fs.readFileSync(path.join(ui, ...p), 'utf8');
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(path.join(d, e.name))) : /\.(css|tsx?)$/.test(e.name) ? [path.join(d, e.name)] : []);
    for (const p of walk(ui)) if (!/slot\.tsx$/.test(p) && /app-notice|NoticeSlot|InSlot/.test(fs.readFileSync(p, 'utf8').replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, ''))) f.push('notices: ' + path.basename(p) + ' still uses the top-bar notice slot');
    const stack = (rd('notices', 'notices.css').match(/\.nt-stack\s*\{([^}]*)\}/) || [])[1] || '';
    if (!/position:\s*fixed/.test(stack) || !/right:/.test(stack) || !/bottom:/.test(stack)) f.push('notices.css: .nt-stack must be position: fixed with right and bottom');
    const nt = rd('notices', 'RunNotices.tsx'), app = rd('App.tsx');
    if (!/noticeSlot\(/.test(nt) || !/'nt-stack'/.test(rd('notices', 'column.ts'))) f.push('notices: RunNotices must render into the .nt-stack column');
    if (!/role=\{n\.kind === 'failed' \? 'alert' : 'status'\}/.test(nt)) f.push('notices: failures need role="alert", others role="status"');
    if (!/Live<\/span>\s*<div className="flex-1" \/>/.test(app)) f.push('App: the spacer between Live and the Claude chip is missing');
    if (!/noticeSlot\('stay'\)/.test(rd('components', 'Toast.tsx')) || !/noticeSlot\('temp'\)/.test(rd('components', 'Toast.tsx'))) f.push('Toast: toasts must sit in the shared notification column');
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
    if (!/export function selfTest/.test(m) || !/OwnerInbox\.ownerItems/.test(m) || !/fail \? 'Failed' : 'Report'/.test(m) || !/localStorage/.test(m) || !/try \{/.test(m)) f.push('inboxModel.ts: items from ownerItems and one Report per finished round (failed stays Failed), state in localStorage with try/catch, selfTest');
    if (!/All clear: nothing needs you\./.test(list) || !/Select all/.test(list)) f.push('InboxList: empty state or Select all missing');
    // V1.5.148: one suggested reply and the reply box took the place of Approve and Decline; a typed reply goes only through inboxReply, never approveHandoff
    const box = rd('inbox', 'AnswerBox.tsx');
    if (!/<ReplyBox /.test(pane) || !/<Thread /.test(pane) || /approveHandoff|declineHandoff/.test(pane) || !/Open full report in History/.test(pane)) f.push('ReadingPane: the reply box, the thread or the History link missing');
    if (!/api\.approveHandoff/.test(box) || !/api\.declineHandoff/.test(box) || !/api\.inboxReply\(/.test(box) || !/refusal\(what\)/.test(box) || !/ctrlKey/.test(box) || /approveHandoff/.test((/const send = [\s\S]*?\n  };/.exec(box) || ['approveHandoff'])[0])) f.push('AnswerBox: the suggested reply, the typed reply or its refusals missing');
    // V1.5.158: the reply is always there, and the action button does its step only from the confirm in its pop-up
    const stepSrc = rd('blockers', 'InstallButton.tsx').split('export function StepButton')[1] || '';
    if (/chat ask|Copy the sentence/i.test(box) || /&& <form/.test(box) || !/<StepButton /.test(box)) f.push('AnswerBox: every message needs its reply box, and its action button above it');
    if ((stepSrc.match(/api\.inboxAct\(/g) || []).length !== 1 || !/setOpen\(true\)/.test(stepSrc) || !/onClick=\{\(\) => void start\(\)\}/.test(stepSrc.split('<Modal')[1] || '') || /void start\(\)/.test(stepSrc.split('<Modal')[0]) || /inboxAct\(/.test(box + pane + view)) f.push('StepButton: one inboxAct call, only from the confirm');
    if (!/blockerForItem\(blockers, i\)/.test(view) || !/label: 'Undo'/.test(view)) f.push('InboxView: Delete warns only for a live blocker, and its toast has Undo');
    // V1.5.145: "Mark done" gave way to the list toolbar's four actions
    for (const k of ['Archive', 'Snooze', 'Delete']) if (!pane.includes(`icon('${k}'`)) f.push(`ReadingPane: the ${k} button is missing`);
    if (!/aria-label="Move to folder"/.test(pane) || !/onMoveMenu=\{folderMenu\}/.test(view)) f.push('ReadingPane: the Move to folder button is missing');   // V1.5.156: took the place of Mark read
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
    for (const m of require('./queueowner').selfTest()) f.push('queueowner: ' + m);   // V1.5.77
    { // V1.5.86-2: every disabled button of a Queue box carries a reason string and a visible pq-why line
      const tq = require('fs').readFileSync(require('path').join(__dirname, '..', 'ui', 'projects', 'TaskQueue.tsx'), 'utf8');
      for (const [nm, src] of [['QueueList', q], ['TaskQueue', tq]]) {
        if (!/pq-why/.test(src)) f.push(nm + ': no visible reason line (pq-why) for a disabled button');
        for (const m of src.matchAll(/<button[^>]*disabled=\{[^}]*\}[^>]*>/g)) if (!/title=\{[^}]*(why|Why)/.test(m[0])) f.push(nm + ': a disabled button has no reason in its title: ' + m[0].slice(0, 60));
      }
      if (!/aria-pressed|pick=\{/.test(require('fs').readFileSync(require('path').join(__dirname, '..', 'ui', 'projects', 'DebuggerCard.tsx'), 'utf8'))) f.push('DebuggerCard: no Queue box');
    }
    const qo = require('fs').readFileSync(require('path').join(__dirname, '..', 'ui', 'projects', 'queueOwner.ts'), 'utf8');
    if (!/Runs as /.test(qo) || !/handedTip/.test(q) || !/handedLabel/.test(q)) f.push('QueueList/queueOwner.ts: Runs-as label or tooltip missing');
  } catch (e) { f.push('round plan check failed: ' + e.message); }
  try { // V1.5.60-6: the shared blocker action row; Resolve always confirms first; a blocked round is not offered by Run or Auto
    const rd = (...p) => require('fs').readFileSync(require('path').join(__dirname, '..', 'ui', ...p), 'utf8');
    const row = rd('blockers', 'BlockerRow.tsx'), hook = rd('blockers', 'useBlockers.ts'), dock = rd('components', 'RunDock.tsx');
    for (const w of ['Resolve</', "'Send to Debugger'", 'Dismiss</', 'Details</']) if (!row.includes(w)) f.push(`BlockerRow: the ${w.replace(/[<'/]/g, '')} action is missing`);
    if (!/setPop\('resolve'\)/.test(row) || /onClick=\{\(\) => void resolve\(\)\}>Resolve/.test(row)) f.push('BlockerRow: Resolve must open the confirm pop-up, never act on click');
    if (!/blockersResolve\(b\.id, true\)/.test(row) || (row.match(/blockersResolve\(/g) || []).length !== 1) f.push('BlockerRow: one Resolve call, only from the confirm');
    if (/blockersResolve/.test(row.slice(row.indexOf('const debug'), row.indexOf('const copyFix')))) f.push('BlockerRow: Dismiss or Send to Debugger must never delete a file');
    if (!/rows\.find\(\(b\) => b\.project === project/.test(hook)) f.push('useBlockers: blockFor must follow src/core/blockers.js');
    if (!/blockFor\(blockers, target\.name/.test(dock) || !/\|\| blocked\}/.test(dock)) f.push('RunDock: a blocked round must not be offered by Run or Auto');
    if (!/<BlockerRow/.test(rd('views', 'Projects.tsx')) || !/<BlockerRow/.test(rd('projects', 'DebuggerCard.tsx')) || !/<BlockerRow/.test(rd('inbox', 'ReadingPane.tsx'))) f.push('BlockerRow: missing on a project card, the Debugger card or the Inbox item');
    if (!/Blocker actions/.test(rd('overview', 'Activity.tsx'))) f.push('Activity: the blocker action log is missing');
    // V1.5.76: Allow runs the one safe command: the matcher selfTest, one run call only after a successful Allow, and the refusal text on the card
    for (const m of require('./safecmd').selfTest()) f.push('safecmd: ' + m);
    if ((row.match(/safecmdRun\(/g) || []).length !== 1 || !/if \(perm && safeOk\) void startRun\(\)/.test(row)) f.push('BlockerRow: one safecmdRun call, only after Allow worked and only for an allowed command');
    if (!/Not an allowed command/.test(row) || /safecmdRun/.test(row.slice(row.indexOf('const debug'), row.indexOf('const copyFix')))) f.push('BlockerRow: "Not an allowed command" missing, or Decline / Debugger can run a command');
  } catch (e) { f.push('blocker row check failed: ' + e.message); }
  try { // V1.5.54-4: the Debugger card (same `open` rule as the Tasks count; a needs-Colin row never gets a Start that bypasses Colin)
    for (const m of require('./debugcard').selfTest()) f.push('debugcard: ' + m);
    const rd = (...p) => require('fs').readFileSync(require('path').join(__dirname, '..', 'ui', ...p), 'utf8');
    const card = rd('projects', 'DebuggerCard.tsx');
    const cur = rd('projects', 'CurrentTask.tsx');   // V1.5.87-1: the badge row is shared with the General tasks card
    if (!/Nothing to debug/.test(card) || !/n > 0 && <button/.test(cur) || !/'99\+'/.test(cur)) f.push('DebuggerCard: empty state or the badge (hidden at 0, 99+ cap) missing');
    if (!/Details/.test(card) || !/Start Debugger/.test(card) || !/Dismiss/.test(card) || !/Answer/.test(card) || !/!you && !isRemote && <button/.test(card)) f.push('DebuggerCard: Details, Start Debugger (not on needs-you rows), Answer or Dismiss missing');
    { // V1.5.58: the Nightly vault check and the Debugger are their own cards, built on one shared shell, never inside General tasks
      const pj = rd('views', 'Projects.tsx'), shell = rd('projects', 'CardShell.tsx'), vcl = rd('projects', 'VaultCheckLine.tsx');
      if (!/<DebuggerCard/.test(pj) || /p\.general && <DebuggerCard/.test(pj)) f.push('Projects: the Debugger must be its own card, not inside the General tasks card');
      if (!/<VaultCheckLine/.test(pj) || /p\.general && <VaultCheckLine/.test(pj)) f.push('Projects: the Nightly vault check must be its own card, not inside the General tasks card');
      if (!/pcard-hd/.test(shell) || !/pcard-ic/.test(shell) || !/pcard-st/.test(shell) || !/<dl>/.test(shell) || /pcard-bar/.test(shell + pj) || /GitRow|QueueList/.test(shell)) f.push('CardShell: needs the avatar, status line and stat rows, and no usage bars (V1.5.104), GitHub row or queue');
      if (!/<RunRing on=/.test(shell) || !/<RunRing on=/.test(pj) || !/showUsage=\{false\}/.test(vcl)) f.push('V1.5.104: every project and task card draws the shared RunRing; the Vault check card has no usage rows');
      if (!/<CardShell/.test(card) || !/<CardShell/.test(vcl)) f.push('The Debugger and Nightly vault check cards must use CardShell');
      // V1.5.64: the item list is not on the card face; the count badge opens it in the centered pop-up
      if (/slice\(0, 3\)/.test(card) || !/dbc-all/.test(card) || !/setAll\(true\)/.test(card) || !/Current task/.test(card) || !/Latest report/.test(card) || /Need you|Open tasks/.test(card)) f.push('Debugger card: Current task + Latest report on the face, the full list only in the pop-up (badge), no Need you or Open tasks row');
      if (/Run now<\/button>|className="vcl"/.test(vcl) || !/onSelect/.test(shell) || !/aria-pressed/.test(shell)) f.push('Task cards: no Run now button on the Nightly vault check; CardShell must be selectable like a project card');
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
      if (!/delete appEnv\.ELECTRON_RUN_AS_NODE/.test(src)) f.push('ui-check.mjs: the app must not inherit ELECTRON_RUN_AS_NODE from the nightly timer');
      if (!/N\.fresh\(found, existing\)/.test(src))f.push('ui-check.mjs: a finding already in Handoffs must not be added again');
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
      if (!/openItems\(text, round\)\.length\) return none/.test(rr) || !/find\(\(id\) => id !== skip\)/.test(rr)) f.push('round-repeat: a round with no Builder items gets no Builder pass, and the next open round (any role) follows');
      if (!/s\.round === round && s\.stamp \? \{ stamp: s\.stamp, attempt: \(s\.attempt \|\| 1\) \+ 1/.test(rr)) f.push('round-repeat: a repeat must reuse the last report with attempt + 1');
      const at = run.indexOf('skipPlan(fs.readFileSync(TWEAKS'), b = run.indexOf('await runClaude(`Builder: round');
      if (at < 0 || b < 0 || at > b || !/if \(sp\.skip\)[\s\S]{0,2000}?continue;/.test(run)) f.push('run-round: the handed-on skip must run before the Builder step');
      if (!/writeReportPair\(REPORTS, slot\.stamp/.test(run) || !/saveSlot\(SLOT_FILE/.test(run)) f.push('run-round: the report must be written to the reused slot (no new report on a repeat)');
    }
  } catch (e) { f.push('round repeat check failed: ' + e.message); }
  try { // V1.5.70: the run meter's maths (usual length, progress from finished stages, open-stage label, quiet run) and that the UI uses it
    for (const m of require('./runestimate').selfTest()) f.push('runestimate: ' + m);
    const rd = (...p) => require('fs').readFileSync(require('path').join(__dirname, '..', 'ui', ...p), 'utf8');
    const meter = rd('components', 'RunMeter.tsx'), prog = rd('runprogress.ts');
    if (!/quietOf/.test(meter) || !/No activity for/.test(meter) || !/taking longer than usual/.test(meter) || !/no estimate yet/.test(meter)) f.push('RunMeter: must show the open stage, "no estimate yet", "taking longer than usual" and "No activity for"');
    if (/PHASE_LABELS|Math\.max\(\.\.\.p\.seen/.test(meter + prog)) f.push('run meter: the label must come from the open stage, not the furthest step seen');
    if (/USUAL_FALLBACK_MIN/.test(prog)) f.push('runprogress: no guessed usual length (no estimate without history)');
  } catch (e) { f.push('run estimate check failed: ' + e.message); }
  try { // V1.5.83: drag to reorder the Open queue (renumbering, parked at the bottom), no Mark done / Remove from queue; the parser still counts Done (<Role> <date>)
    for (const m of require('./queueorder').selfTest()) f.push('queueorder: ' + m);
    const rd = (...p) => require('fs').readFileSync(require('path').join(__dirname, '..', ...p), 'utf8');
    const tl = rd('ui', 'projects', 'QueueTimeline.tsx'), list = rd('ui', 'projects', 'QueueList.tsx'), mq = rd('main-queue.js'), ch = rd('ipc', 'channels.js'), mbk = rd('main-blockers.js');
    if (!/onPointerDown=/.test(tl) || !/onPointerUp=/.test(tl) || /draggable=/.test(tl) || !/drop-before/.test(tl) || !/Undo/.test(tl) || !/qt-lock/.test(tl)) f.push('V1.5.84-1: QueueTimeline: pointer drag on the whole row, a drop line, Undo and the lock line (no HTML5 draggable)');
    if (!/Reorder and renumber/.test(tl) || !/<Modal/.test(tl) || !/qt-parked/.test(tl) || !/Alt\+Up|ArrowUp/.test(tl)) f.push('QueueTimeline: drag (and keyboard) reorder with a confirm, and the Parked section');
    if (!/locked/.test(tl) || !/p\.running/.test(mq) || !/queue:reorder/.test(ch) || !/QO\.reorder/.test(mq) || !/renumberRefs/.test(mq)) f.push('main-queue: queue:reorder registered, refused while the project runs, renumbers the references');
    for (const m of require('./queuedit').selfTest()) f.push('queuedit: ' + m);
    const tq = rd('ui', 'projects', 'TaskQueue.tsx');
    if (!/queueRemove/.test(tl) || !/queueTask\(/.test(tq) || !/queue:remove/.test(ch) || !/queue:task'/.test(mq)) f.push('V1.5.91: rounds and tasks can be removed from their queues, tasks can be moved (Colin, 2026-12-21)');
    if (!/moveToBottom/.test(mbk)) f.push('a re-queued round re-joins at the bottom of the active list');
    const park = require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', '..', 'Claude', 'Automation', 'parking.mjs'), 'utf8');
    if (!/DONE_LINE/.test(park) || !/!DONE_LINE\.test\(x\.line\)/.test(park)) f.push('parking.mjs: an item with "Done (<Role> <date>)" in its own line must count as done (else a finished round loops in the queue)');
  } catch (e) { f.push('queue order check failed: ' + e.message); }
  try { // V1.5.76: Refresh shows the latest build (reloads the window when dist-ui is newer, keeps the tab) and flags "Restart to update"
    for (const m of require('./appbuild').selfTest()) f.push('appbuild: ' + m);
    const rd = (...p) => require('fs').readFileSync(require('path').join(__dirname, '..', ...p), 'utf8');
    const ref = rd('ui', 'refresh.ts'), btn = rd('ui', 'components', 'RefreshButton.tsx'), ab = rd('ui', 'appbuild.ts'), nav = rd('ui', 'nav.ts'), app = rd('ui', 'App.tsx'), mw = rd('main-window.js'), as = rd('main-appstatus.js'), pre = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'preload.js'), 'utf8'), mj = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'main.js'), 'utf8');
    if (!/checkBuild/.test(ref) || !/reloadForNewBuild/.test(ref) || !/Loaded new build/.test(ref)) f.push('refresh.ts: Refresh must check for a newer build, say "Loaded new build" and reload the window');
    if (!/Restart to update/.test(btn) || !/useRestartNeeded/.test(btn)) f.push('RefreshButton: the "Restart to update" line is missing');
    if (!/loadedBuild/.test(ab) || !/saveViewForReload/.test(ab) || !/takeSavedView/.test(nav) || !/takeSavedView/.test(app)) f.push('the open tab must be kept through the reload (saveViewForReload / takeSavedView)');
    if (!/app:status/.test(as) || !/window:reload/.test(as) || !/reloadIgnoringCache/.test(as) || !/main-appstatus/.test(mj) || !/appStatus/.test(pre) || !/reloadWindow/.test(pre)) f.push('app:status and window:reload must be registered in main and exposed in preload');
    if (!/reloadIgnoringCache/.test(mw)) f.push('main-window.js: Ctrl+Shift+R must force a whole-window reload');
  } catch (e) { f.push('refresh build check failed: ' + e.message); }
  try { // V1.5.77: permission items always get Allow / Decline, Re-queue is gated, stale items clear, the Builder is told the commands its list allows
    const rd = (...p) => require('fs').readFileSync(require('path').join(__dirname, ...p), 'utf8');
    const auto = (n) => rd('..', '..', '..', '..', 'Claude', 'Automation', n);
    const rr = auto('run-round.mjs'), pc = auto('permit.cjs'), mb = rd('..', 'main-blockers.js'), bl = rd('blockers.js'), row = rd('..', 'ui', 'blockers', 'BlockerRow.tsx'), mt = rd('..', 'main-tasks.js');
    if (!/buildLine\(\)/.test(rr) || !/npm --prefix \$\{sub\} run build/.test(rr) || !/readAllowed\(HERE, PROJECT_NAME\)/.test(rr)) f.push('run-round.mjs: the Builder prompt must name the exact build and test commands its tool list allows (subfolder projects) and read the entries for this project');
    if (!/npm --prefix/.test(pc) || !/project/.test(pc)) f.push('permit.cjs: the --prefix subfolder forms and per-project entries');
    if (!/allow-\?list/.test(bl) || !/parkedRounds/.test(bl) || !/requeuedSigs/.test(bl) || !/disabledWhy/.test(bl)) f.push('blockers.js: allowlist items are permission items, stale rounds are dropped, a repeated Re-queue is gated');
    if (!/sweepStale/.test(mb) || !/requeuedSigs/.test(mb)) f.push('main-blockers.js: stale items are swept and a re-queue is remembered');
    if (!/disabledWhy/.test(row) || !/ents\.length/.test(row)) f.push('BlockerRow: Re-queue off with its reason, Allow lists every exact command');
    if (!/cleared\.has/.test(mt)) f.push('main-tasks.js: the Debugger card must not list items cleared in the Inbox');
  } catch (e) { f.push('permission rules check failed: ' + e.message); }
  try { // V1.5.94-1: the Open queue pop-up (parked rounds) offers "Allow and re-queue" with a confirm that lists the exact commands, only when requeueCheck gives entries
    const rd = (...p) => require('fs').readFileSync(require('path').join(__dirname, '..', ...p), 'utf8');
    const tl = rd('ui', 'projects', 'QueueTimeline.tsx'), bl = rd('core', 'blockers.js');
    if (!/Allow and re-queue/.test(tl) || !/parkedInfo\[askQ\]\?\.allow/.test(tl) || !/requeueRound\(name, id, parkedInfo\[id\]\?\.allow\)/.test(tl)) f.push('V1.5.94-1: QueueTimeline: "Allow and re-queue" with a confirm listing the exact commands');
    if (!/allow: why \? \[\] : missing/.test(bl)) f.push('V1.5.94-1: blockers.js requeueCheck must return the exact entries to allow, none when blocked');
  } catch (e) { f.push('V1.5.94-1 check failed: ' + e.message); }
  try { // V1.5.78: an action on an item that is already gone is a quiet success that drops it; the list re-reads itself; the two task cards have Colin's names
    const rd = (...p) => require('fs').readFileSync(require('path').join(__dirname, '..', ...p), 'utf8');
    const row = rd('ui', 'blockers', 'BlockerRow.tsx'), ub = rd('ui', 'blockers', 'useBlockers.ts'), mb = rd('main-blockers.js'), tr = rd('ui', 'projects', 'taskRole.ts'), vc = rd('ui', 'projects', 'VaultCheckLine.tsx'), dc = rd('ui', 'projects', 'DebuggerCard.tsx');
    if (!/r\.gone/.test(row) || !/plan\.gone/.test(mb)) f.push('BlockerRow and main-blockers: an action on a gone item is a quiet success (gone), not an error');
    if (!/onVaultChange/.test(ub) || !/reloadMarks/.test(row)) f.push('useBlockers must re-read on vault changes and Refresh; BlockerRow reloads the marks after an action');
    if (!/VAULT_CARD = 'Vault check'/.test(tr) || !/DEBUG_CARD = 'Debugging tasks'/.test(tr) || !/title="Vault check"/.test(vc) || !/title="Debugging tasks"/.test(dc)) f.push('the cards are named "Vault check" and "Debugging tasks"');
  } catch (e) { f.push('gone-item / rename check failed: ' + e.message); }
  try { // V1.5.79: one step definition per run type (runsteps.js) and the contract with the run scripts: they only print the steps the definition lists
    for (const m of require('./runsteps').selfTest()) f.push('runsteps: ' + m);
    const fs2 = require('fs'), path2 = require('path'), read = (...p) => fs2.readFileSync(path2.join(__dirname, ...p), 'utf8');
    const rt = read('..', '..', '..', '..', 'Claude', 'Automation', 'run-task.mjs'), rr = read('..', '..', '..', '..', 'Claude', 'Automation', 'run-round.mjs');
    const taskSteps = (rt.match(/runClaude\(`Task for /g) || []).length;
    if (taskSteps !== 1) f.push('run-task.mjs must print exactly one "> Task for <Role>:" step per run (the run bar shows one step for a task); found ' + taskSteps + ' runClaude calls named Task for');
    if (/Build check|Project Manager: review|Builder: round/.test(rt)) f.push('run-task.mjs prints a round step line (Build check, review, Builder): a task run must not');
    for (const need of ['Builder: round', 'Build check: ', 'Project Manager: review', 'Project Manager: plan from']) if (!rr.includes(need)) f.push('run-round.mjs no longer prints "' + need + '", which the run bar reads for a round');
    const st = read('..', 'ui', 'components', 'RunStepper.tsx'), mt = read('..', 'ui', 'components', 'RunMeter.tsx');
    if (!/showsAhead\(kind\)/.test(st) || !/typeOfRun\(p\.stages, p\.role, p\.task\)/.test(mt)) f.push('RunStepper must show the road ahead (Check, Review) only for a round: RunMeter passes the run type');
  } catch (e) { f.push('run steps check failed: ' + e.message); }
  try { // V1.5.80: a Debugging tasks / Vault check run lights only its own card; bugs are filed for the Debugger, never General tasks
    const rd = (...p) => require('fs').readFileSync(require('path').join(__dirname, '..', ...p), 'utf8');
    const pj = rd('ui', 'views', 'Projects.tsx'), HQ = require('./hqueue'), RS = require('./runsteps'), T = require('./tasks');
    if (!/rs\.has\(QSlots\.KEYS\.general\)/.test(pj) || !/rs\.has\(QSlots\.KEYS\.debug\)/.test(pj) || !/rs\.has\(QSlots\.KEYS\.vault\)/.test(pj) || /waiting > 0\)/.test(pj)) f.push('Projects: each task card lights only for its own run slot (V1.5.136-1), and no guessing by waiting count');
    const h = (o) => ({ status: 'open', tag: 'change', needsColin: false, date: '2026-12-21', ...o });
    if (HQ.roleFor(h({ from: 'Debugger', to: 'Project Manager', text: 'V0.5.0-1 failed and was parked; hop 2/2' })) !== 'Debugger' || HQ.roleFor(h({ from: 'Builder', to: 'Project Manager', text: 'The build failed with an error in x.ts' })) !== 'Debugger') f.push('hqueue.roleFor: a failure, bug or parked item is a Debugger task, never a General task');
    if (HQ.roleFor(h({ from: 'Builder', to: 'Art Director', text: 'Sketch the new list' })) !== 'Project Manager') f.push('hqueue.roleFor: ordinary changes still go to the Project Manager');
    if (RS.laneOfTask('Project Manager', 'Handle this open handoff from Debugger to Project Manager: V1.0.0-1 failed and was parked') !== 'debug') f.push('runsteps.typeOfRole: a failed-and-parked task counts as debugging whoever runs it');
  } catch (e) { f.push('task routing check failed: ' + e.message); }
  try { // V1.5.69: Graph in three areas (pure layout test in tidy.js) and the Graph wiring
    for (const m of require('./tidy').selfTest()) f.push('tidy: ' + m);
    const rd = (...p) => require('fs').readFileSync(require('path').join(__dirname, '..', ...p), 'utf8');
    const gm = rd('ui', 'graph', 'model.ts'), gs = rd('ui', 'graph', 'Stage.tsx');
    if (!/tidyAreas/.test(gm) || !/TASK_NODES/.test(gm) || !/taskNodeId/.test(gs) || !/g-area/.test(gs) || !/Tidy\.fitCam/.test(gs)) f.push('Graph: the Tasks and Projects areas, the task nodes and the shared fit must stay wired (model.ts, Stage.tsx)');
    if (!/Vault Librarian/.test(gm) || !/DEBUGGER_COLOR/.test(gm) || !/VAULT_COLOR/.test(gm)) f.push('Graph: Vault check and Debugging tasks nodes must use VAULT_COLOR and DEBUGGER_COLOR');
  } catch (e) { f.push('graph layout check failed: ' + e.message); }
  try { // V1.5.82: two notification levels from one helper: general fades (pauses on hover, closable), urgent stays until closed
    const rd = (...p) => require('fs').readFileSync(require('path').join(__dirname, '..', ...p), 'utf8');
    const toast = rd('ui', 'components', 'Toast.tsx'), rn = rd('ui', 'notices', 'RunNotices.tsx'), nm = rd('ui', 'notices', 'model.ts'), nf = rd('ui', 'notify.ts');
    if (!/severityOf/.test(toast) || !/toast urgent/.test(toast) || !/onMouseEnter/.test(toast) || !/Close this notification/.test(toast) || !/role="alert"/.test(toast)) f.push('Toast: info fades and waits on hover, urgent stays with a close button and its own look (severityOf)');
    if (!/onMouseEnter/.test(rn) || !/ageOpacity/.test(rn) || !/Close this notification/.test(rn) || !/Open the Inbox/.test(rn) || !/restart: true/.test(rn) || /kind: 'needs', line: RESTART_TEXT/.test(rn)) f.push('RunNotices: the fade waits on hover; the "UI was updated" note is a general (fading) notice');
    if (!/autoMs/.test(nm) || !/urgent/.test(nf) || !/levelOfKind/.test(nf)) f.push('notify.ts must define the two levels and the notice kinds');
    // the pure level rules (compiled from notify.ts source text so this check needs no TypeScript build)
    const body = nf.replace(/export type Level[^\n]*\n/, '').replace(/export const INFO_MS = (\d+);/, 'const INFO_MS = $1;').replace(/export const/g, 'const').replace(/: (string|number)\b/g, '').replace(/: Level/g, '').replace(/export function selfTest[\s\S]*$/, '').replace(/\): Level => /g, ') => ').replace(/\(kind: [^)]*\)/, '(kind)').replace(/\(level, infoMs = INFO_MS\)/, '(level, infoMs = INFO_MS)');
    const mod = new Function(body.replace(/\(level: Level, /g, '(level, ') + '\nreturn { severityOf, levelOfKind, fadeMs };')();
    if (mod.severityOf('Could not start X: no answer') !== 'urgent' || mod.severityOf('Loaded new build') !== 'info' || mod.levelOfKind('needs') !== 'urgent' || mod.levelOfKind('ok') !== 'urgent' || mod.fadeMs('urgent') !== 0 || mod.fadeMs('info') <= 0) f.push('notify.ts: levels (error = urgent and stays, general fades)');
  } catch (e) { f.push('notification levels check failed: ' + e.message); }
  try { // V1.5.81: every card on the Projects tab folds to its header (shared fold state, remembered), still selectable and still lights up
    const rd = (...p) => require('fs').readFileSync(require('path').join(__dirname, '..', ...p), 'utf8');
    const shell = rd('ui', 'projects', 'CardShell.tsx'), pj = rd('ui', 'views', 'Projects.tsx'), fold = rd('ui', 'projects', 'fold.tsx'), css = rd('ui', 'projects', 'projects.css');
    if (!/FoldButton/.test(shell) || !/pcard-body/.test(shell) || !/useFolded\(title\)/.test(shell)) f.push('CardShell: the task cards must fold (FoldButton, pcard-body)');
    if (!/<FoldButton name=\{p\.name\}/.test(pj) || !/pcard-body/.test(pj) || !/isFolded\(p\.name\)/.test(pj) || /Fold all|Unfold all|pj-sec-fold/.test(pj)) f.push('Projects: every project card folds, and there is no section Fold all / Unfold all (V1.5.85)');
    if (!/nd-pj-folded/.test(fold) || !/localStorage/.test(fold) || !/e\.stopPropagation\(\)/.test(fold) || !/aria-expanded/.test(fold)) f.push('fold.tsx: the fold state is remembered, the chevron never starts the card click, aria-expanded is set');
    if (!/\.pcard\.folded \.pcard-body\s*\{[^}]*grid-template-rows:\s*0fr/.test(css) || /\.pcard > \.(pq|gh-row)/.test(css)) f.push('projects.css: folded body collapses (0fr) and the queue rules target .pcard-in, not .pcard >');
    if (!/is-working/.test(pj) || /folded[^\n]{0,60}is-working/.test(pj)) f.push('a folded card must still light up while it runs');
  } catch (e) { f.push('fold check failed: ' + e.message); }
  try { // V1.5.84: Inbox folders, Deleted (restore), Delete forever only after the confirm and only for report files, logged
    for (const m of require('./inboxpurge').selfTest()) f.push('inboxpurge: ' + m);
    for (const m of require('./windowreport').selfTest()) f.push('windowreport: ' + m);
    const cp = require('child_process'), path = require('path'), fs2 = require('fs');
    const rd = (...p) => fs2.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
    // the pure organise rules and the notification levels are TypeScript with no imports: run their own self-tests with Node's type stripping (skipped, not failed, on a Node that cannot)
    for (const file of ['ui/inbox/inboxorg.ts', 'ui/notify.ts']) {
      try {
        const out = cp.execFileSync(process.execPath, ['--input-type=module', '-e', "const m = await import('file://' + process.argv[1].replace(/\\\\/g, '/')); console.log('RESULT ' + JSON.stringify(m.selfTest()))", path.join(__dirname, '..', file)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20000 });
        const m = /RESULT (.*)/.exec(out);
        if (m) for (const x of JSON.parse(m[1])) f.push(file + ': ' + x);
      } catch { /* this Node cannot run TypeScript directly: the build does not depend on it */ }
    }
    const view = rd('ui', 'inbox', 'InboxView.tsx'), list = rd('ui', 'inbox', 'InboxList.tsx'), mi = rd('main-inbox.js'), ch = rd('ipc', 'channels.js');
    if (!/New folder/.test(view) || !/onContextMenu/.test(view) || !/Move to/.test(view) || !/renameFolder/.test(view) || !/removeFolder/.test(view)) f.push('InboxView: right-click New folder, rename, delete folder, Move to');
    if (!/Are you sure\?/.test(view) || !/OK, delete forever/.test(view) || !/inboxPurge\(files, true\)/.test(view) || !/still need/.test(view)) f.push('InboxView: Delete forever asks "Are you sure?" first and only then calls the purge; deleting an item that still needs Colin warns first');
    if (/inboxPurge/.test(list) || /unlink|inboxPurge/.test(rd('ui', 'inbox', 'inboxModel.ts'))) f.push('only InboxView (after the confirm) may call the purge; the list and model never delete anything');
    if (!/confirmed !== true/.test(mi) || !/filesFor/.test(mi) || !/Deleted Log/.test(mi) || (mi.match(/unlinkSync/g) || []).length !== 1 || !/inbox:purge/.test(ch)) f.push('main-inbox.js: refuses without confirmed:true, deletes only through filesFor (report + raw twin), exactly one unlink, logs in Deleted Log');
  } catch (e) { f.push('inbox folders check failed: ' + e.message); }
  try { // V1.5.57-6: the Graph status box (statusModel.ts selfTest runs in the UI harness: five states, step of N, Idle, Needs you, same step as Roles & Skills)
    const rd = (...p) => require('fs').readFileSync(require('path').join(__dirname, '..', 'ui', ...p), 'utf8');
    const sm = rd('graph', 'statusModel.ts'), sb = rd('graph', 'StatusBox.tsx'), css = rd('graph', 'graph.css'), gv = rd('views', 'Graph.tsx'), dock = rd('components', 'RunDock.tsx');
    if (!/export function selfTest/.test(sm) || !/liveThink/.test(sm) || !/withAhead/.test(sm) || !/'idle' \| 'running' \| 'waiting' \| 'failed' \| 'done'/.test(sm)) f.push('statusModel.ts: five states, the V1.5.35 stage model (withAhead), liveThink (same source as Roles & Skills) and a selfTest');
    if (/setInterval\([^)]*api\./.test(sb) || !/runRule\(/.test(sb) || !/Needs you/.test(sb) || !/No round running/.test(sb) || !/role="img"/.test(sb) || !/goTo\('Inbox'\)/.test(sb)) f.push('StatusBox: no data polling; runRule for Run; Needs you opens the Inbox; Idle line; the bar has role="img"');
    const sbCss = css.slice(css.indexOf('V1.5.57-4'));
    if (!/\.g-now\.sb \{[^}]*max-width: calc\(100vw - 32px\)/.test(sbCss) || /\n\.sb-(?!dot)[\w-]* \{[^}]*[^-]width: \d+px/.test(sbCss) || !/prefers-reduced-motion: reduce\) \{ \.sb-spin/.test(sbCss) || /#FF9F43/i.test(sbCss)) f.push('graph.css: the status box may not clip (max-width, no fixed widths outside the size steps), stops spinning under Reduce motion and never uses the orange working border');
    if (!/roleRing\(/.test(gv) || !/hl=\{hl\}/.test(gv) || !/nd:dock-run/.test(dock)) f.push('Graph: the working role ring (roleRing, hl) and the box Run through the dock (nd:dock-run) must stay wired');
    // V1.5.126: "needs Colin" in the graph is what the Inbox lists (useNeeds; its rule stillNeeds is tested in inboxorg.ts), never Handoffs.md read again
    if (!/useNeeds\(data\)/.test(gv) || !/stillNeeds\(/.test(rd('inbox', 'useInbox.ts')) || /ownerItems/.test(sm + sb + gv) || /needsColin \?/.test(rd('graph', 'Detail.tsx'))) f.push('Graph: the status box, nodes and legend must take "needs Colin" from useNeeds (the Inbox list) only');
  } catch (e) { f.push('status box check failed: ' + e.message); }
  try { // V1.5.89-2: the queue model follows TWEAKS.md (a round added or finished changes the list) and every queue view re-reads through onVaultChange
    const { planRounds } = require('./roundplan');
    const base = '**CURRENT ROUND: R1**\n\n## Round plan\n\n| Round | What |\n|---|---|\n| R1 | First |\n';
    const ids = (t) => planRounds(t).map((r) => r.id).join();
    if (ids(base) !== 'R1') f.push('queue model: one planned round must list R1');
    if (ids(base + '| R2 | Second |\n') !== 'R1,R2') f.push('queue model: a round added to TWEAKS.md must appear in the list');
    if (ids(base + '| R2 | Second |\n\n## R1: First\n_(R1-1 moved to Done.)_\n') !== 'R2') f.push('queue model: a finished round must leave the list');
    const rd = (...p) => require('fs').readFileSync(require('path').join(__dirname, '..', 'ui', ...p), 'utf8');
    const live = rd('projects', 'queueLive.ts'), ql = rd('projects', 'QueueList.tsx'), qt = rd('projects', 'QueueTimeline.tsx');
    if (!/onVaultChange\(/.test(live) || !/onRunExitEvent\(/.test(live) || !/onRunLineEvent\(/.test(live)) f.push('queueLive.ts: the queue must re-read on vault changes and when a run starts or ends (onVaultChange, onRunLineEvent, onRunExitEvent)');
    if ((ql.match(/onQueueChange\(/g) || []).length < 2) f.push('QueueList.tsx: both the card list (useQueues) and the open Open-queue pop-up must register through onQueueChange');
    if (/api\.queueList|useState<QueueInfo|useState<QueueRow/.test(qt)) f.push('QueueTimeline.tsx: it must take its rows from QueueList, never keep its own copy of the queue');
  } catch (e) { f.push('queue live check failed: ' + e.message); }
  try { // V1.5.108-5: the 3D brain (model size budget and credits, the remembered style, run-only movement, nothing fetched at run time, no extra dependency)
    const fs3 = require('fs'), path = require('path'), root = path.join(__dirname, '..', '..'), brain = path.join(root, 'src', 'ui', 'brain');
    const rd = (n) => fs3.readFileSync(path.join(brain, n), 'utf8'), glb = path.join(root, 'assets', 'anatomical-human-brain.glb');
    if (fs3.statSync(glb).size > 3 * 1024 * 1024) f.push('brain model: over the 3 MB budget');
    const cr = fs3.readFileSync(path.join(root, 'assets', 'CREDITS.md'), 'utf8');
    if (!/anatomical-human-brain\.glb/.test(cr) || !/Author: Mint/.test(cr) || !/mint\.gg\/free-3d-models/.test(cr) || !/CC0 1\.0/.test(cr)) f.push('assets/CREDITS.md must name the brain model, its author, source and licence');
    const panel = rd('BrainPanel.tsx'), gl = rd('brainGL.ts'), eng = rd('engine.ts');
    if (!/readStyle\(\)/.test(panel) || !/saveStyle\(v\)/.test(panel)) f.push('BrainPanel: the Wireframe / Neural choice is read and saved');
    if (!/const moving = run && !reduce/.test(gl) || !/if \(!moving && key === this\.key\)/.test(gl) || !/pulseGroup\.visible = run/.test(gl)) f.push('brainGL.ts: movement and pulses only during a run, reduced motion respected');
    if (/\bfetch\(|XMLHttpRequest|GLTFLoader|FileLoader/.test(gl) || !/\.glb\?geometry'/.test(gl)) f.push('brainGL.ts: the model is packed in the bundle, never fetched (file:// and the CSP)');
    if (!/!this\.gl\.ok\) this\.drawLines/.test(eng)) f.push('engine.ts: without WebGL the simple outline must still show');
    const deps = require('../../package.json'), d3 = Object.keys({ ...deps.dependencies, ...deps.devDependencies }).filter((n) => /three|gltf|draco|meshopt|babylon|regl/i.test(n)).sort().join();
    if (d3 !== '@gltf-transform/cli,three') f.push('3D packages: only three and @gltf-transform/cli are allowed, found ' + d3);
    let out = '';
    try {
      const js = "const u = (n) => 'file://' + process.argv[1].replace(/\\\\/g, '/') + '/' + n; const fs = await import('node:fs'); const S = await import(u('brainStyle.ts')), G = await import(u('brainGeo.ts')), L = await import(u('glbGeometry.ts')); const g = L.readGlb(fs.readFileSync(process.argv[2])); console.log('RESULT ' + JSON.stringify([...S.selfTest(), ...G.checkModel(G.prepare(g.pos, g.idx))]))";
      out = require('child_process').execFileSync(process.execPath, ['--input-type=module', '-e', js, brain, glb], { encoding: 'utf8', windowsHide: true, timeout: 60000, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch { /* this Node cannot run TypeScript directly: the build does not depend on it */ }
    const m = /RESULT (.*)/.exec(out);
    if (m) for (const x of JSON.parse(m[1])) f.push('3D brain: ' + x);
  } catch (e) { f.push('3D brain check failed: ' + e.message); }
  return f;
}

module.exports = { VIEWS, READ_ONLY, mayCall, unsafeMarks, skipReason, headline, reportMd, selfTest };
