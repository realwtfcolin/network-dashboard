'use strict';
// V1.0.21: nightly Vault Librarian pass. Pure scheduling logic (no Electron, no fs); the renderer keeps the settings.
// Works in Node and in the renderer (window.Nightly).
(function () {
  const PROMPT = 'run the skill Nightly Vault Check';
  const ROLE = 'Vault Librarian';
  const MAX_FIVE = 50;                       // skip when the 5-hour usage is above about this many percent
  const WINDOW_MIN = 180;                    // after the start time the check may still catch up this long
  const DEFAULTS = { enabled: true, startMin: 120 };   // 02:00
  const BASE_TOOLS = 'Read,Edit,Write,Grep,Glob';
  const NARROW_SHELL = 'Bash(node Claude/Automation/*)';

  const okMin = (n) => Number.isInteger(n) && n >= 0 && n <= 1439;
  // V1.2.3: one start time (minutes after midnight); old startHour settings migrate to it, endHour is dropped.
  function clean(s) {
    const o = s && typeof s === 'object' ? s : {};
    const m = okMin(o.startMin) ? o.startMin : Number.isInteger(o.startHour) && o.startHour >= 0 && o.startHour <= 23 ? o.startHour * 60 : DEFAULTS.startMin;
    return { enabled: o.enabled !== false, startMin: m };
  }
  const at = (ms, min) => { const d = new Date(ms); d.setHours(Math.floor(min / 60), min % 60, 0, 0); return d.getTime(); };
  // Start of the night that began most recently at or before `now` (yesterday's when it is before today's start).
  const lastStart = (now, s) => { const t = at(now, s.startMin); return t <= now ? t : t - 86400000; };
  const inWindow = (now, s) => now < lastStart(now, s) + WINDOW_MIN * 60000;
  const ranThisNight = (now, s, lastRun) => !!lastRun && lastRun >= lastStart(now, s);

  // -> { run, why }. fiveHour: latest 5-hour percent or null (no reading counts as fine).
  function dueNow({ now, settings, lastRun, running, fiveHour }) {
    const s = clean(settings);
    if (!s.enabled) return { run: false, why: 'off' };
    if (!inWindow(now, s)) return { run: false, why: 'outside the window' };
    if (ranThisNight(now, s, lastRun)) return { run: false, why: 'already ran tonight' };
    if (running) return { run: false, why: 'a round is running' };
    if (typeof fiveHour === 'number' && fiveHour > MAX_FIVE) return { run: false, why: 'usage is above ' + MAX_FIVE + '%' };
    return { run: true, why: 'due' };
  }
  // Next time the pass is expected (ms), or null when off.
  function nextRun(now, s0, lastRun) {
    const s = clean(s0);
    if (!s.enabled) return null;
    if (inWindow(now, s) && !ranThisNight(now, s, lastRun)) return now;
    const t = at(now, s.startMin);
    return t > now ? t : t + 86400000;
  }
  const fmt = (ms) => {
    if (!ms) return 'N/A';
    const d = new Date(ms), p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  // Tools for the General task runner: only the Vault Librarian gets the narrow shell.
  // V1.2.47: the Project Manager gets the same narrow shell (mirrors run-task.mjs toolsFor()).
  // V1.2.59: the Debugger gets the Project Manager's narrow shell plus `npm run build` in the project folder; nothing wider.
  const DEBUG_SHELL = 'Bash(npm run build)';
  const toolsFor = (role) => {
    const r = String(role || '').toLowerCase();
    if (r === 'debugger') return BASE_TOOLS + ',' + NARROW_SHELL + ',' + DEBUG_SHELL;
    return ['vault librarian', 'project manager'].includes(r) ? BASE_TOOLS + ',' + NARROW_SHELL : BASE_TOOLS;
  };

  // V1.2.62: delete-old.mjs (the only real delete) is for the Vault Librarian and Debugger only; the Project Manager is denied it (mirrors run-task.mjs denyFor()).
  const DELETE_OLD = 'Bash(node Claude/Automation/delete-old.mjs*)';
  const denyFor = (role) => (String(role || '').toLowerCase() === 'project manager' ? DELETE_OLD : '');

  // V1.2.23: pure state of the Run now button from the project list.
  const runNowView = (projects) => {
    const p = (projects || []).find((x) => x && x.running);
    return p ? { disabled: true, title: 'Disabled: a run is in progress in ' + (p.name || 'a project') } : { disabled: false, title: 'Queue the nightly check as a General task right now' };
  };

  function selfTest() {
    const f = [];
    if (!runNowView([{ name: 'A', running: true }]).disabled || runNowView([{ name: 'A', running: true }]).title.indexOf('in A') < 0) f.push('run now not disabled while running');
    if (runNowView([{ name: 'A', running: false }]).disabled || runNowView([]).disabled) f.push('run now not enabled after run');
    const day = (h, m = 0) => new Date(2026, 11, 17, h, m).getTime();
    const s = DEFAULTS;
    if (!inWindow(day(3), s) || inWindow(day(5), s) || inWindow(day(1, 59), s)) f.push('window edges');
    if (!dueNow({ now: day(3), settings: s, lastRun: null, running: false, fiveHour: 10 }).run) f.push('should run');
    if (dueNow({ now: day(3), settings: { ...s, enabled: false }, lastRun: null, running: false, fiveHour: 10 }).run) f.push('off must not run');
    if (dueNow({ now: day(12), settings: s, lastRun: null, running: false, fiveHour: 10 }).run) f.push('outside window ran');
    if (dueNow({ now: day(3, 30), settings: s, lastRun: day(2, 10), running: false, fiveHour: 10 }).run) f.push('ran twice in one night');
    if (!dueNow({ now: day(3), settings: s, lastRun: day(3) - 86400000, running: false, fiveHour: 10 }).run) f.push('yesterday blocked tonight');
    if (dueNow({ now: day(3), settings: s, lastRun: null, running: true, fiveHour: 10 }).run) f.push('ran during a round');
    if (dueNow({ now: day(3), settings: s, lastRun: null, running: false, fiveHour: 51 }).run) f.push('ran at high usage');
    if (!dueNow({ now: day(3), settings: s, lastRun: null, running: false, fiveHour: null }).run) f.push('no reading should run');
    if (nextRun(day(12), s, null) !== day(2) + 86400000) f.push('next after window');
    if (nextRun(day(1), s, null) !== day(2)) f.push('next before window');
    if (nextRun(day(3), s, day(2, 5)) !== day(2) + 86400000) f.push('next after tonight ran');
    if (nextRun(day(3), { enabled: false }, null) !== null) f.push('next when off');
    if (clean({ startHour: 7, endHour: 3 }).startMin !== 420) f.push('old startHour not migrated');
    if (clean({ startMin: 90 }).startMin !== 90 || clean({ startMin: 5000 }).startMin !== 120) f.push('start time not cleaned');
    if (!dueNow({ now: new Date(2026, 11, 17, 2, 45).getTime(), settings: { startMin: 150 }, lastRun: null, running: false, fiveHour: 10 }).run) f.push('custom start minute');
    if (dueNow({ now: new Date(2026, 11, 17, 2, 20).getTime(), settings: { startMin: 150 }, lastRun: null, running: false, fiveHour: 10 }).run) f.push('ran before start minute');
    if (toolsFor('Vault Librarian') !== BASE_TOOLS + ',' + NARROW_SHELL) f.push('librarian tools');
    if (toolsFor('Project Manager') !== BASE_TOOLS + ',' + NARROW_SHELL) f.push('project manager tools');
    for (const r of ['Builder', 'QA Reviewer', '', null, 'Vault Librarian2', 'Debugger2']) if (toolsFor(r) !== BASE_TOOLS) f.push('shell leaked to ' + r);
    const dt = toolsFor('Debugger');
    if (dt !== BASE_TOOLS + ',' + NARROW_SHELL + ',Bash(npm run build)') f.push('debugger tools');
    if (/git|push|deploy|rm |del |Bash\(\*\)|Bash\(node \*\)/i.test(dt)) f.push('debugger shell too wide');
    // V1.2.62: delete-old.mjs reaches only the Librarian and Debugger (through the narrow shell); the PM is denied; nothing else widens.
    if (denyFor('Project Manager') !== DELETE_OLD || denyFor('Vault Librarian') || denyFor('Debugger') || denyFor('Builder')) f.push('delete-old deny rule');
    for (const r of ['Vault Librarian', 'Debugger']) if (!/Bash\(node Claude\/Automation\/\*\)/.test(toolsFor(r))) f.push('delete-old not reachable for ' + r);
    for (const r of ['Builder', 'QA Reviewer', 'Project Manager']) if (/rm |del |Remove-Item/i.test(toolsFor(r))) f.push('delete path for ' + r);
    return f;
  }

  // V1.5.4: one fixed text per local day; the daily Vault check task (vaultcheck.js) and the nightly pass queue the same line, so a day never runs twice.
  const taskText = (date) => PROMPT + ' (daily Vault check ' + date + ') [vault-check ' + date + ']';
  const U = { taskText, PROMPT, ROLE, MAX_FIVE, WINDOW_MIN, DEFAULTS, clean, inWindow, lastStart, ranThisNight, dueNow, nextRun, fmt, toolsFor, denyFor, runNowView, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = U;
  else if (typeof window !== 'undefined') window.Nightly = U;
})();
