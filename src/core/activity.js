'use strict';
// Plain-words helpers for the Right now panel: step wording, honest rotating phrases, brief one-line text.
// Loaded by the renderer as window.Activity and by scripts/check.mjs (and now.js) for the selfTest.
(() => {
  const REAL_MS = 15000, ROTATE_MS = 5000;
  const PHRASES = {
    'pm-plan': ['Reading the pending changes', 'Choosing what to build', 'Writing the round plan'],
    builder: ['Reading the project files', 'Making the changes', 'Checking its work', 'Updating the tweak list'],
    'build-check': ['Running the checks'],
    'pm-review': ['Comparing the result to the plan', 'Looking for gaps'],
    deploy: ['Building the site', 'Sending it to Netlify'],
    task: ['Reading the task', 'Working in the vault'],
    answering: ['Reading the hub note', 'Reading the pending changes', 'Writing the answer'],
  };
  const stepPhrases = (step) => (PHRASES[step] ? PHRASES[step].slice() : ['Working']);

  function stepMain(step, round, project) {
    const r = round || 'the round';
    switch (step) {
      case 'pm-plan': return 'Project Manager is planning';
      case 'builder': return `Builder is working on ${r}`;
      case 'build-check': return 'Checking the build';
      case 'pm-review': return 'Project Manager is reviewing';
      case 'deploy': return `Publishing ${project || 'the project'}`;
      case 'task': return `${r} is working on a general task`;
      default: return `${project || 'A project'} is running a round`;
    }
  }

  function elapsed(ms) {
    const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    if (s < 60) return `${s} s`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m} min ${s % 60} s`;
    return `${Math.floor(m / 60)} h ${m % 60} min`;
  }

  // A real log line from the last 15 s is shown as it is; otherwise a generic phrase rotates every 5 s.
  function activity(step, lastLine, lastAt, nowMs) {
    const line = String(lastLine || '').trim();
    if (line && Number.isFinite(lastAt) && nowMs - lastAt >= 0 && nowMs - lastAt < REAL_MS) return { text: shorten(line, 90), real: true };
    const list = stepPhrases(step);
    return { text: list[Math.floor(nowMs / ROTATE_MS) % list.length], real: false };
  }

  function shorten(text, max) {
    const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    return s.length > max ? s.slice(0, Math.max(1, max - 1)).trimEnd() + '…' : s;
  }

  // One short line for a handoff: "<from> -> <to>: <In short part or first sentence>", about 70 characters.
  function briefHandoff(x, max = 70) {
    const body = x && (x.summary || x.text) ? x.summary || x.text : '';
    return shorten(`${x.from} -> ${x.to}${body ? ': ' + body : ''}`, max);
  }

  function selfTest() {
    const f = [];
    for (const s of ['pm-plan', 'builder', 'build-check', 'pm-review', 'deploy', 'task', 'whatever', '', undefined]) {
      const p = stepPhrases(s);
      if (!p.length || p.some((t) => !t)) f.push('stepPhrases empty for ' + s);
    }
    if (stepPhrases('nope').join() !== 'Working') f.push('stepPhrases fallback');
    const now = 100000;
    if (!activity('builder', 'wrote x', now - 14000, now).real) f.push('recent line must be real');
    if (activity('builder', 'wrote x', now - 15000, now).real) f.push('15 s old line must rotate');
    if (activity('builder', '', now, now).real) f.push('no line must rotate');
    const a = activity('builder', '', 0, 0).text, b = activity('builder', '', 0, ROTATE_MS).text;
    if (a === b) f.push('phrase did not rotate');
    if (activity('x', '', 0, 0).text !== 'Working') f.push('unknown step phrase');
    if (stepMain('builder', 'R5z8') !== 'Builder is working on R5z8') f.push('stepMain builder');
    if (elapsed(80000) !== '1 min 20 s') f.push('elapsed ' + elapsed(80000));
    if (shorten('a'.repeat(100), 70).length !== 70 || !shorten('a'.repeat(100), 70).endsWith('…')) f.push('shorten');
    if (briefHandoff({ from: 'A', to: 'B', summary: 'Short.' }) !== 'A -> B: Short.') f.push('briefHandoff');
    if (briefHandoff({ from: 'A', to: 'B', text: 'x'.repeat(200) }).length > 70) f.push('briefHandoff length');
    return f;
  }

  const T = { stepPhrases, stepMain, elapsed, activity, shorten, briefHandoff, REAL_MS, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else window.Activity = T;
})();
