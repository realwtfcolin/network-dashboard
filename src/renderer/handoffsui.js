'use strict';
// Right-panel tabs (Overview / Reports) and the Settings dialog. Vault text goes in via textContent only.
const HandoffsUI = (() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, cls, ...kids) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids) if (k != null) e.append(k);
    return e;
  };

  function showTab(name) {
    const rep = name === 'reports', his = name === 'history', ag = name === 'agents', main = !rep && !his && !ag;
    $('paneMain').hidden = !main; $('paneReports').hidden = !rep; $('paneHistory').hidden = !his;
    $('tabMain').classList.toggle('on', main); $('tabReports').classList.toggle('on', rep); $('tabHistory').classList.toggle('on', his);
    // Subagents tab (agentsui.js). Guarded so the other tabs keep working if that pane is ever missing.
    if ($('paneAgents')) $('paneAgents').hidden = !ag;
    if ($('tabAgents')) $('tabAgents').classList.toggle('on', ag);
    if (window.AgentsUI) AgentsUI.shown(ag);
  }
  if (window.KindIcons) { const g = $('settingsBtn'); g.innerHTML = KindIcons.svg('gear', 18); }

  let lastCount = 0;
  function render(data) {
    const n = OwnerInbox.ownerItems(data.handoffs).count;
    const chip = $('needChip');
    chip.hidden = false;
    chip.classList.toggle('empty', !n);
    $('needCount').textContent = String(n);
    $('needCount').hidden = !n;
    chip.title = 'Owner Inbox';
    chip.setAttribute('aria-label', n ? `Owner Inbox, ${n} waiting on you` : 'Owner Inbox');
    if (n > lastCount) { chip.classList.remove('pulse'); void chip.offsetWidth; chip.classList.add('pulse'); }
    lastCount = n;
  }

  function initSettings(getVault, onChoose) {
    const close = () => { $('settingsModal').hidden = true; };
    $('settingsBtn').addEventListener('click', () => { $('settingsVault').textContent = getVault() || '-'; $('settingsModal').hidden = false; $('settingsClose').focus(); });
    $('settingsClose').addEventListener('click', close);
    $('settingsModal').addEventListener('click', (e) => { if (e.target === $('settingsModal')) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('settingsModal').hidden) close(); });
    $('settingsChoose').addEventListener('click', async () => { if (await onChoose()) close(); });
  }

  $('tabMain').addEventListener('click', () => showTab('main'));
  $('tabReports').addEventListener('click', () => ReportsUI.show());
  $('tabHistory').addEventListener('click', () => showTab('history'));
  if ($('tabAgents')) $('tabAgents').addEventListener('click', () => showTab('agents'));
  $('needChip').addEventListener('click', () => { showTab('main'); FixUI.open(); });
  return { render, initSettings, showTab };
})();
