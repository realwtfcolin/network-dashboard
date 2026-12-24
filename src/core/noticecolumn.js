'use strict';
// V1.5.160: the one bottom-right notification column. Which group a card is in (stays until closed, or goes by itself),
// when the divider shows, and when a run's end needs a short toast because no card says it. Works in Node and the renderer.
(() => {
  /** life in ms: 0 = stays until closed. */
  const groupOf = (life) => (life > 0 ? 'temp' : 'stay');
  /** The divider shows only while both groups have a card. */
  const hasDivider = (stay, temp) => stay > 0 && temp > 0;

  /** The toast for a run's end, or '' when a card already says it. A dry run and a failure to start never have a card of their own. */
  function exitToast(r, carded) {
    const name = String(r.project || 'Run');
    if (r.error) return `${name}: failed to run`;
    if (carded && !r.dryRun) return '';
    if (r.code === 0) return `${name}: finished OK`;
    if (r.code === 4 || r.stopped) return `${name}: stopped`;
    if (r.code === 3) return `${name}: finished with items left`;   // parked items: not an alert (Colin, 2026-12-21)
    return `${name}: ended (exit ${String(r.code)})`;
  }

  function selfTest() {
    const f = [];
    const col = (lives) => {
      const n = (g) => lives.filter((l) => groupOf(l) === g).length;
      return `${n('stay')}/${n('temp')}/${hasDivider(n('stay'), n('temp'))}`;
    };
    if (col([0, 0]) !== '2/0/false') f.push('staying only: no divider');
    if (col([5000]) !== '0/1/false') f.push('temporary only: no divider');
    if (col([20000, 0]) !== '1/1/true') f.push('both: divider');
    if (col([]) !== '0/0/false') f.push('none: no divider');
    if (exitToast({ project: 'A', code: 0 }, true) !== '') f.push('a finished round: card only');
    if (exitToast({ project: 'A', code: 1 }, true) !== '') f.push('a failed round: card only');
    if (exitToast({ project: 'A', code: 0, dryRun: true }, false) !== 'A: finished OK') f.push('a dry run: toast only');
    if (exitToast({ project: 'A', error: 'spawn' }, false) !== 'A: failed to run') f.push('a failure to start: toast only');
    for (const r of [{ code: 0 }, { code: 3 }, { code: 4 }, { code: 1 }, { stopped: true }]) if (!exitToast(r, false)) f.push('an ending without a card is never silent: ' + JSON.stringify(r));
    return f;
  }

  const N = { groupOf, hasDivider, exitToast, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = N;
  else window.NoticeColumn = N;
})();
