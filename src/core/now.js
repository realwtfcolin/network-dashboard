'use strict';
// Builds the plain-English "Right now" lines from loaded vault data and the live run state. Pure, no Electron.

const Activity = require('./activity');

const STEP_WORDS = {
  'pm-plan': (p) => ({ text: `Project Manager is turning pending changes into a round for ${p.name}`, nodes: ['Project Manager', p.id] }),
  builder: (p, r) => ({ text: `Builder is building ${r} for ${p.name}`, nodes: ['Builder', p.id] }),
  'build-check': (p) => ({ text: `The script is checking the build for ${p.name}`, nodes: [p.id] }),
  task: (p, r) => ({ text: `${r} is working on a general task`, nodes: [r, p.id] }),
  'pm-review': (p, r) => ({ text: `Project Manager is reviewing ${r} for ${p.name}`, nodes: ['Project Manager', p.id] }),
};

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function fmtTime(hhmm) {
  const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return '';
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}
const fmtElapsed = (ms) => Activity.elapsed(ms); // V1.2.43: one shared formatter

// live: one { project, step, round, since } or an array of them, one per running project (strings and a number only).
function cleanLive(live) {
  if (!live || typeof live !== 'object') return null;
  const s = (v) => (typeof v === 'string' ? v.slice(0, 120) : '');
  return { project: s(live.project), step: s(live.step), round: s(live.round), since: Number.isFinite(live.since) ? live.since : 0 };
}
const cleanLives = (v) => (Array.isArray(v) ? v : v ? [v] : []).map(cleanLive).filter(Boolean);

// Open lessons from Project Manager to Vault Librarian (type and to are read from each parsed handoff line).
// Open lessons addressed to the Vault Librarian, from any role: Map(role -> count).
const lessonsByRole = (hs) => {
  const m = new Map();
  for (const x of hs || []) if (x.status === 'open' && x.to === 'Vault Librarian' && x.from !== 'Vault Librarian' && /lesson/i.test(String(x.type))) m.set(x.from, (m.get(x.from) || 0) + 1);
  return m;
};
const lessonsOpen = (hs) => [...lessonsByRole(hs).values()].reduce((a, b) => a + b, 0);
// 'none' (no Open lesson), 'waiting' (Open lesson, Vault Librarian not running), 'active' (Open lesson and a live run is the Vault Librarian's).
const lessonState = (hs, livesIn) => {
  if (!lessonsOpen(hs)) return 'none';
  return cleanLives(livesIn).some((l) => l.round === 'Vault Librarian' || l.step === 'Vault Librarian') ? 'active' : 'waiting';
};

function buildNow(data, liveIn, nowMs = Date.now()) {
  const out = [], lives = cleanLives(liveIn);
  const projects = data.projects || [];
  const running = projects.filter((p) => p.running || lives.some((l) => l.project === p.name));
  // 1. Runs in progress: one line per running project.
  for (const p of running) {
    const live = lives.find((l) => l.project === p.name);
    const mine = live && STEP_WORDS[live.step];
    const round = (mine && live.round) || p.currentRound || 'the round';
    if (mine) {
      const w = STEP_WORDS[live.step](p, round);
      out.push({ kind: 'run', text: `${w.text}${live.since ? ` (${fmtElapsed(nowMs - live.since)})` : ''}.`, nodes: w.nodes, project: p.name, version: p.gitVer ? p.gitVer.version : '', dirty: !!(p.gitVer && p.gitVer.dirty), step: live.step, since: live.since, main: Activity.stepMain(live.step, round, p.name), round: /^(?:R|V\d)/i.test(round) ? round : '', roundTitle: round === p.currentRound ? (p.roundTitle || '') : '', roundNum: round === p.currentRound ? (p.roundNum || '') : '' });
    } else out.push({ kind: 'run', text: `${p.name} is running a round.`, nodes: [p.id], project: p.name, step: live ? live.step : '', since: live ? live.since : 0, main: Activity.stepMain(live ? live.step : '', live ? live.round : '', p.name) });
  }
  if (running.length >= 3) out.push({ kind: 'run', text: `Heavy load: ${running.length} runs at once will use your usage very fast.`, nodes: [] });
  // 2. Idle: last report of each project.
  if (!running.length) {
    out.push({ kind: 'idle', text: 'Nothing is running.', nodes: [] });
    for (const p of projects) {
      const r = p.lastReportInfo;
      if (!r) continue;
      const word = (r.result.match(/^[A-Za-z]+/) || ['ended'])[0];
      const at = fmtTime(r.time);
      out.push({ kind: 'report', text: `${p.name}${r.round ? ' ' + r.round : ''} ${word === 'OK' ? 'finished OK' : 'ended: ' + word}${at ? ' at ' + at : ''}${r.cost ? `, cost about ${r.cost}` : ''}.`, nodes: [p.id], when: at });
    }
  }
  // 3. Paused projects.
  for (const p of projects) {
    if (!p.paused) continue;
    const why = String(p.pauseText || '').trim().split('\n')[0].slice(0, 160) || 'no reason given';
    if (/^Stopped by Colin/.test(why)) out.push({ kind: 'paused', text: `${p.name} was stopped by you.`, nodes: [p.id] });
    else out.push({ kind: 'paused', text: `${p.name} is paused: ${why}`, nodes: [p.id] });
  }
  // 4. Waiting on Colin.
  const open = (data.handoffs || []).filter((x) => x.status === 'open' && !/^\s*(DONE|APPROVED)\b/.test(String(x.text || '')));   // V1.2.56-1: finished lines are not open
  const needs = open.filter((x) => x.needsColin).length;
  if (needs) out.push({ kind: 'wait', text: `${needs} ${needs === 1 ? 'handoff needs' : 'handoffs need'} your OK.`, nodes: ['Colin'] });
  // Things waiting for a role (approved changes, pending changes) are shown as bubbles on the graph (waiting.js), not as status lines.
  for (const p of projects) if (p.general && p.waiting > 0) out.push({ kind: 'wait', text: `${plural(p.waiting, 'general task is', 'general tasks are')} waiting.`, nodes: [p.id] });
  // Open lessons: "waiting" is history (nothing is talking); "active" only while the Vault Librarian is really running.
  const lessonN = lessonsOpen(data.handoffs), vlState = lessonState(data.handoffs, lives);
  if (vlState === 'active') out.push({ kind: 'run', text: 'Vault Librarian is filing lessons', nodes: [...lessonsByRole(data.handoffs).keys(), 'Vault Librarian'] });
  else if (vlState === 'waiting') out.push({ kind: 'lesson', text: `Lesson waiting for the Vault Librarian (${lessonN})`, nodes: [...lessonsByRole(data.handoffs).keys(), 'Vault Librarian'], when: '' });
  if (data.lessonFiledAt && nowMs - data.lessonFiledAt < 10000) out.push({ kind: 'wait', text: 'Vault Librarian filed a lesson', nodes: ['Vault Librarian'] });
  // 5. Each open handoff.
  for (const x of open) {
    const type = String(x.type).toLowerCase();
    const wait = x.needsColin ? ', waiting for your OK' : '';
    const text = x.from === x.to
      ? (type === 'lesson' ? `${x.from} left a lesson for itself${wait}.` : `${x.from} left a ${type} for itself${wait}.`)
      : `${x.from} is telling ${x.to}: ${type}${wait}.`;
    out.push({ kind: 'handoff', text, nodes: [x.from, x.to], when: typeof x.date === 'string' ? x.date : '', brief: Activity.briefHandoff(x), full: x.text || text });
  }
  return out;
}

// Status = happening or waiting this moment; history = what already happened.
function splitNow(lines) {
  const status = [], history = [];
  for (const l of lines || []) {
    if (l.kind === 'report' || l.kind === 'handoff' || l.kind === 'lesson') history.push({ ...l, when: l.when || '' });
    else status.push(l);
  }
  return { status, history };
}

function selfTest() {
  const f = [];
  const P = (o) => ({ id: 'p:' + o.name, running: false, paused: false, inboxNew: 0, currentRound: 'none', lastReportInfo: null, ...o });
  const nd = P({ name: 'Network Dashboard', currentRound: 'R4a', lastReportInfo: { result: 'OK. Finished 1 round(s).', cost: '$0.48', round: 'R4', time: '01:43' } });
  const cf = P({ name: 'Clip N Farm', inboxNew: 4, paused: true, pauseText: 'Budget hit\nmore' });
  const handoffs = [
    { status: 'open', from: 'Project Manager', to: 'Colin', type: 'change', needsColin: true },
    { status: 'open', from: 'Vault Librarian', to: 'Project Manager', type: 'lesson', needsColin: false },
    { status: 'done', from: 'A', to: 'B', type: 'finding', needsColin: false },
  ];
  const has = (list, re, label) => { if (!list.some((l) => re.test(l.text))) f.push('missing line: ' + label); };
  let l = buildNow({ projects: [nd, cf], handoffs }, null);
  has(l, /^Nothing is running\.$/, 'idle');
  has(l, /^Network Dashboard R4 finished OK at 1:43 AM, cost about \$0\.48\.$/, 'last report');
  has(l, /^Clip N Farm is paused: Budget hit$/, 'paused');
  has(buildNow({ projects: [P({ name: 'Clip N Farm', paused: true, pauseText: 'Stopped by Colin at 2026-01-02 03:04. x' })], handoffs: [] }, null), /^Clip N Farm was stopped by you\.$/, 'paused');
  has(l, /^1 handoff needs your OK\.$/, 'needs count');
  if (l.some((x) => /new pending change/.test(x.text))) f.push('pending changes must be a bubble, not a status line');
  has(l, /^Project Manager is telling Colin: change, waiting for your OK\.$/, 'needs handoff');
  has(l, /^Vault Librarian is telling Project Manager: lesson\.$/, 'plain handoff');
  if (l.some((x) => /A is telling B/.test(x.text))) f.push('done handoff listed');
  l = buildNow({ projects: [], handoffs: [{ status: 'open', from: 'Builder', to: 'Builder', type: 'lesson', needsColin: true }, { status: 'open', from: 'QA Reviewer', to: 'QA Reviewer', type: 'finding', needsColin: false }] }, null);
  has(l, /^Builder left a lesson for itself, waiting for your OK\.$/, 'self lesson');
  has(l, /^QA Reviewer left a finding for itself\.$/, 'self finding');
  l = buildNow({ projects: [], handoffs: [{ status: 'open', from: 'Project Manager', to: 'Project Manager', type: 'change', needsColin: false, text: 'x. APPROVED by Colin 2026-12-16.' }] }, null);
  if (l.some((x) => /waiting for the Project Manager/.test(x.text))) f.push('approved change must be a bubble, not a status line');
  const run = (step) => buildNow({ projects: [{ ...nd, running: true }], handoffs: [] }, { project: 'Network Dashboard', step, round: 'R4a', since: 0 + 1000 }, 66000);
  const want = { 'pm-plan': /^Project Manager is turning pending changes into a round for Network Dashboard \(1m 05s\)\.$/, builder: /^Builder is building R4a for Network Dashboard/, 'build-check': /^The script is checking the build for Network Dashboard/, 'pm-review': /^Project Manager is reviewing R4a for Network Dashboard/ };
  for (const [s, re] of Object.entries(want)) { l = run(s); if (!re.test((l[0] || {}).text || '')) f.push('step wording: ' + s); if (l.some((x) => x.kind === 'idle')) f.push('idle shown while running'); }
  l = buildNow({ projects: [{ ...nd, running: true }], handoffs: [] }, null);
  if (!/is running a round/.test(l[0].text)) f.push('lock without step');
  if (cleanLive({ project: 5, since: 'x' }).project !== '') f.push('cleanLive accepted non-string');
  let sp = splitNow(buildNow({ projects: [nd, cf], handoffs }, null));
  if (!sp.status.some((x) => x.text === 'Nothing is running.')) f.push('split: idle not in status');
  if (sp.status.some((x) => x.kind === 'report' || x.kind === 'handoff')) f.push('split: history in status');
  if (!sp.history.some((x) => /finished OK/.test(x.text))) f.push('split: report not in history');
  sp = splitNow(buildNow({ projects: [{ ...nd, running: true }], handoffs: [] }, null));
  if (!sp.status.some((x) => x.kind === 'run') || sp.history.some((x) => x.kind === 'run')) f.push('split: run line placement');
  // Two projects running at once: one status line each, each with its own step.
  l = buildNow({ projects: [{ ...nd, running: true }, { ...cf, running: true }], handoffs: [] }, [{ project: 'Network Dashboard', step: 'builder', round: 'R5s', since: 1000 }, { project: cf.name, step: 'pm-review', round: 'R2', since: 1000 }], 66000);
  const runs = l.filter((x) => x.kind === 'run');
  if (runs.length !== 2) f.push('two running: expected 2 run lines, got ' + runs.length);
  else if (!/Builder is building R5s for Network Dashboard/.test(runs[0].text) || !new RegExp('Project Manager is reviewing R2 for ' + cf.name).test(runs[1].text)) f.push('two running: wording');
  l = buildNow({ projects: [1, 2, 3].map((i) => ({ ...nd, name: 'P' + i, id: 'p:P' + i, running: true })), handoffs: [] }, null);
  if (!l.some((x) => /^Heavy load: 3 runs at once/.test(x.text))) f.push('three running: heavy load line');
  if (buildNow({ projects: [{ ...nd, running: true }, { ...cf, running: true }], handoffs: [] }, null).some((x) => /Heavy load/.test(x.text))) f.push('two running: no heavy line');
  // General tasks: its own status line, and a waiting line.
  const gt = P({ name: 'General tasks', general: true, waiting: 2, running: true });
  l = buildNow({ projects: [gt], handoffs: [] }, { project: 'General tasks', step: 'task', round: 'Vault Librarian', since: 1000 }, 66000);
  has(l, /^Vault Librarian is working on a general task \(1m 05s\)\.$/, 'general task running');
  has(buildNow({ projects: [{ ...gt, running: false }], handoffs: [] }, null), /^2 general tasks are waiting\.$/, 'general waiting');
  // Lessons from Project Manager to Vault Librarian: Open counts, Done does not; "filed" line lasts 10 s.
  const les = (status) => ({ status, from: 'Project Manager', to: 'Vault Librarian', type: 'lesson', needsColin: false });
  has(buildNow({ projects: [], handoffs: [les('open'), les('open')] }, null), /^Lesson waiting for the Vault Librarian \(2\)$/, 'lesson waiting');
  has(buildNow({ projects: [], handoffs: [{ ...les('open'), from: 'Builder' }] }, null), /^Lesson waiting for the Vault Librarian \(1\)$/, 'builder lesson waiting');
  if (buildNow({ projects: [], handoffs: [les('done')] }, null).some((x) => /Lesson waiting/.test(x.text))) f.push('done lesson counted as waiting');
  // Waiting is history (not STATUS NOW) and not active; a Vault Librarian run makes it active.
  const wl = buildNow({ projects: [], handoffs: [les('open')] }, null), spl = splitNow(wl);
  if (spl.status.some((x) => /Lesson waiting/.test(x.text)) || !spl.history.some((x) => /Lesson waiting/.test(x.text))) f.push('waiting lesson must be history only');
  if (spl.status.some((x) => /filing lessons/.test(x.text))) f.push('waiting lesson shown as active');
  if (lessonState([les('open')], null) !== 'waiting') f.push('lessonState waiting');
  const vlRun = { project: 'General tasks', step: 'task', round: 'Vault Librarian', since: 1000 };
  if (lessonState([les('open')], vlRun) !== 'active') f.push('lessonState active');
  if (lessonState([les('done')], vlRun) !== 'none') f.push('lessonState none');
  if (lessonState([les('open')], { project: 'X', step: 'builder', round: 'R1', since: 0 }) !== 'waiting') f.push('other run is not the librarian');
  const al = splitNow(buildNow({ projects: [{ ...gt, running: true }], handoffs: [les('open')] }, vlRun, 5000));
  if (!al.status.some((x) => /^Vault Librarian is filing lessons$/.test(x.text)) || al.history.some((x) => /Lesson waiting/.test(x.text))) f.push('active lesson: status line only');
  if (lessonsOpen([les('open'), les('done')]) !== 1) f.push('lessonsOpen count');
  has(buildNow({ projects: [], handoffs: [], lessonFiledAt: 1000 }, null, 5000), /^Vault Librarian filed a lesson$/, 'lesson filed');
  if (buildNow({ projects: [], handoffs: [], lessonFiledAt: 1000 }, null, 12000).some((x) => /filed a lesson/.test(x.text))) f.push('filed line did not expire');
  // Live fields for the status lines, and a brief handoff line (full text kept for the tooltip).
  l = buildNow({ projects: [{ ...nd, running: true }], handoffs: [] }, { project: 'Network Dashboard', step: 'builder', round: 'R5z8', since: 1000 }, 66000);
  if (l[0].main !== 'Builder is working on R5z8' || l[0].step !== 'builder' || l[0].project !== 'Network Dashboard') f.push('run line live fields');
  l = buildNow({ projects: [], handoffs: [{ status: 'open', from: 'Builder', to: 'Project Manager', type: 'change', summary: 'Short words.', text: 'In short: Short words. Details: ' + 'x'.repeat(200) }] }, null);
  const hb = l.find((x) => x.kind === 'handoff');
  if (!hb || hb.brief !== 'Builder -> Project Manager: Short words.' || hb.full.length < 200) f.push('handoff brief/full');
  return f;
}

module.exports = { buildNow, splitNow, cleanLive, lessonsOpen, lessonState, selfTest };
