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
  $('needChip').addEventListener('click', () => { showTab('main'); FixUI.open(); });
  return { render, initSettings, showTab };
})();
