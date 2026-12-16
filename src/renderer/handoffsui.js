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
    const rep = name === 'reports';
    $('paneMain').hidden = rep; $('paneReports').hidden = !rep;
    $('tabMain').classList.toggle('on', !rep); $('tabReports').classList.toggle('on', rep);
  }

  function render(data) {
    const needs = data.handoffs.filter((x) => x.status === 'open' && x.needsColin);
    const chip = $('needChip');
    chip.hidden = !needs.length;
    chip.textContent = `${needs.length} need your OK`;
    chip.style.background = data.config.COLORS.needs.color;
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
  $('needChip').addEventListener('click', () => { showTab('main'); FixUI.open(); });
  return { render, initSettings, showTab };
})();
