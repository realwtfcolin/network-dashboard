'use strict';
// V1.6.15-2: may a chosen Standby agent start this In queue card? Only what Run could start today. Pure: every fact comes
// from the gates the Run button already uses. Returns '' when Start is on, else the one line that says why it is off.
// Works in Node (selfTest) and the renderer.
(() => {
  /**
   * card: the queued card { key, project, round, queue }. first: the key of the first waiting card of its task queue.
   * gate: the startup gate. busy/count: agents at work / agents set. usage: the 90% stop's line, or ''.
   * run: what Run would do for the card's target { running, paused, pauseText, blocked, can, why, round }.
   */
  function startBlock({ card, first, gate, busy, count, usage, run }) {
    if (!card) return 'No job picked.';
    if (String(card.key).startsWith('env:')) return 'A hand-off starts on its own.';
    if (!gate || !gate.unlocked) return (gate && gate.line) || 'The startup check has not passed.';
    if (busy >= count) return `All ${count} agents are at work.`;
    if (usage) return usage;
    if (!run) return 'Run cannot start this.';
    if (run.running) return `A run for ${card.project} is already going.`;
    if (run.paused) return `${card.project} is paused${run.pauseText ? `: ${run.pauseText}` : ''}.`;
    if (run.blocked) return `Blocked: ${run.blocked}`;
    if (!run.can) return run.why || 'Run cannot start this.';
    if (card.round && card.round !== run.round) return `${run.round} runs first.`;
    if (!card.round && first !== card.key) return 'An earlier task in this queue runs first.';
    return '';
  }

  function selfTest() {
    const f = [];
    const round = { key: 'q:P:V1.0.0', project: 'P', round: 'V1.0.0' }, task = { key: 'q:General tasks:a', project: 'General tasks', round: '' };
    const ok = { card: round, gate: { unlocked: true }, busy: 1, count: 3, usage: '', run: { can: true, round: 'V1.0.0' } };
    const why = (over) => startBlock({ ...ok, ...over });
    if (why({})) f.push('the next round must start');
    if (!/V0\.9\.0 runs first/.test(why({ run: { can: true, round: 'V0.9.0' } }))) f.push('no skipping an earlier round');
    if (!why({ run: { can: true, round: 'V1.0.0', blocked: 'denied' } })) f.push('a blocked item');
    if (!why({ run: { can: true, round: 'V1.0.0', paused: true } }) || !why({ run: { can: true, round: 'V1.0.0', running: true } })) f.push('paused or running');
    if (why({ usage: '90%' }) !== '90%') f.push('the 90% stop');
    if (!why({ busy: 3 })) f.push('past the agent count');
    if (why({ gate: { unlocked: false, line: 'locked' } }) !== 'locked') f.push('startup gate');
    if (!why({ card: { key: 'env:1', project: '', round: '' } })) f.push('hand-offs');
    if (why({ card: task, first: task.key, run: { can: true } }) || !why({ card: task, first: 'q:General tasks:b', run: { can: true } })) f.push('only the first task of a queue');
    return f;
  }

  const A = { startBlock, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = A;
  else window.AgentStart = A;
})();
