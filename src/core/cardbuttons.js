'use strict';
// Card button cycle (R5z61). Pure. window.Cardbuttons in the renderer, required by Node for selfTest.
// States: idle, running, stopped, nothing. Each button: { id, label, icon, cls, disabled, tip }.
(() => {
  function cardButtons(state, pauseText) {
    const reason = String(pauseText || '').trim().slice(0, 200);
    const test = (disabled) => ({ id: 'test', label: 'Test run', icon: '◌', cls: 'testGo', disabled, tip: 'Test run: shows what would happen. Uses no usage and changes nothing.' });
    switch (state) {
      case 'running': return [{ id: 'stop', label: 'Stop', icon: '■', cls: 'danger', disabled: false, tip: 'Stop this run' }, test(false)];
      case 'stopped': return [{ id: 'resume', label: 'Resume', icon: '▶', cls: 'resume', disabled: false, tip: reason || 'Continue where it stopped' }, test(false)];
      case 'nothing': return [{ id: 'run', label: 'Run round', icon: '▶', cls: 'runGo', disabled: true, tip: 'Already built' }, test(true)];
      default: return [{ id: 'run', label: 'Run round', icon: '▶', cls: 'runGo', disabled: false, tip: 'Run one round' }, test(false)];
    }
  }

  function selfTest() {
    const f = [], ids = (s, t) => cardButtons(s, t).map((b) => b.id).join(',');
    if (ids('idle') !== 'run,test') f.push('idle');
    if (ids('running') !== 'stop,test') f.push('running');
    if (ids('stopped') !== 'resume,test') f.push('stopped');
    if (ids('nothing') !== 'run,test' || !cardButtons('nothing').every((b) => b.disabled)) f.push('nothing');
    if (cardButtons('stopped', 'out of usage')[0].tip !== 'out of usage') f.push('tooltip reason');
    if (cardButtons('stopped', '  ')[0].tip !== 'Continue where it stopped') f.push('tooltip fallback');
    for (const s of ['idle', 'running', 'stopped', 'nothing']) if (cardButtons(s).some((b) => /running/i.test(b.label))) f.push('Running button in ' + s);
    return f;
  }

  const C = { cardButtons, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = C;
  else window.Cardbuttons = C;
})();
