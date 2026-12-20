'use strict';
// V1.3.17: pure parts of the nightly UI check (plain Node, no Electron, no fs). Used by src/main-uicheck.js,
// Claude/Automation/ui-check.mjs and scripts/check.mjs. The check never changes anything: see READ_ONLY and skipReason.
const { CONFIG } = require('./config');
const R = require('./remote');

const VIEWS = ['Overview', 'Projects', 'Graph', 'Roles & Skills', 'Reports', 'Admin', 'Setup'];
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
function skipReason(entries, now = Date.now()) {
  for (const e of entries || []) {
    const n = String(e && e.name || '');
    if (n.startsWith('.lock-') && now - e.mtimeMs < CONFIG.LOCK_MAX_MS) return 'skipped: a run is in progress';
    if (/^STOP-.*\.txt$/i.test(n)) return 'skipped: a Stop request exists';
    if (/^PAUSED/i.test(n)) return 'skipped: a pause file exists';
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
  if (!/pause/.test(skipReason(ents('PAUSED-X.txt'), now))) f.push('pause file must skip');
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
  return f;
}

module.exports = { VIEWS, READ_ONLY, mayCall, unsafeMarks, skipReason, headline, reportMd, selfTest };
