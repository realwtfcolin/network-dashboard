'use strict';
// V1.2.15: display-only state of a "Run until done" run, read from its console lines. Never changes any run rule.
// Works in Node (selfTest) and the renderer (window.AutoLook).
(() => {
  const MAX_ROUNDS = 8;
  const MAX_FIVE = (typeof module !== 'undefined' && module.exports ? require('./usagelimit') : window.UsageLimit).MAX_FIVE, MAX_FAILS = 2;   // mirror MAX_LOOP / MAX_FIVE / MAX_FAILS in Claude/Automation/until-done.mjs
  const STOPS = ['The definition of "done" is met.', `${MAX_ROUNDS} rounds are run.`, `About ${MAX_FIVE}% of the 5-hour usage is used.`, `${MAX_FAILS} rounds fail in a row.`];
  const st = new Map(); // project -> { finished, waiting }
  const WAIT = /(waiting for you|needs your (ok|approval)|asking you|before (a |any |the )?(push|deploy|real delete|delete))/i;
  const DONE = /^Run until done: round (\d+) of at most/i;

  const start = (p) => { st.set(p, { finished: 0, waiting: false }); };
  const end = (p) => { st.delete(p); };
  const active = (p) => st.has(p);
  // Returns true when what is shown changed (the caller then repaints).
  function noteLine(p, line) {
    const s = st.get(p); if (!s) return false;
    const t = String(line || '').trim(), m = DONE.exec(t);
    if (m) { s.finished = Number(m[1]) || s.finished; s.waiting = false; return true; }
    if (WAIT.test(t) && !s.waiting) { s.waiting = true; return true; }
    return false;
  }
  // A new step started: the run is going again.
  function stepStarted(p) { const s = st.get(p); if (s && s.waiting) { s.waiting = false; return true; } return false; }
  // 'auto' | 'wait' | '' (normal single-round run or not running).
  const look = (p) => { const s = st.get(p); return !s ? '' : s.waiting ? 'wait' : 'auto'; };
  const tag = (p) => ({ auto: 'Auto', wait: 'Waiting for you' }[look(p)] || '');
  const round = (p) => { const s = st.get(p); return s ? Math.min(MAX_ROUNDS, s.finished + 1) : 0; };
  const progress = (p, mode) => { const s = st.get(p); return s ? `Round ${round(p)} of ${MAX_ROUNDS}${mode ? ' · ' + mode : ''}` : ''; };

  function selfTest() {
    const f = [];
    if (look('x') !== '' || tag('x') !== '') f.push('normal run must show no auto look');
    start('x');
    if (look('x') !== 'auto' || tag('x') !== 'Auto') f.push('auto look missing');
    if (progress('x', 'Builder') !== 'Round 1 of 8 · Builder') f.push('progress wrong: ' + progress('x', 'Builder'));
    noteLine('x', 'Run until done: round 2 of at most 8 finished; going on.');
    if (round('x') !== 3) f.push('round after 2 finished should be 3');
    if (!noteLine('x', 'Waiting for you: before push') || look('x') !== 'wait') f.push('waiting state missing');
    if (!stepStarted('x') || look('x') !== 'auto') f.push('waiting must clear on next step');
    if (look('y') !== '') f.push('other project must stay normal');
    end('x');
    if (look('x') !== '' || active('x')) f.push('ended run must return to normal');
    return f;
  }

  const T = { MAX_ROUNDS, STOPS, start, end, active, noteLine, stepStarted, look, tag, round, progress, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else window.AutoLook = T;
})();
