'use strict';
// V1.0.21: "Scheduled tasks" box in the left list: nightly Vault Librarian pass (toggle, window, Run now, last and next run).
// Settings live in localStorage; the pure rules are in ../core/nightly.js. All text via textContent.
const NightlyUI = (() => {
  const KEY = 'nightly.v1';
  let data = null, timer = null, wrap = null;
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const save = (o) => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch {} };
  // V1.5.98: the start time lives in the app settings (same value as the new UI's Vault check card); localStorage keeps the rest.
  let startMin = null;
  const settings = () => Nightly.clean({ ...load(), ...(startMin == null ? {} : { startMin }) });
  async function syncTime() {
    try {
      const r = await window.api.vaultCheckView();
      if (!r || !r.ok) return;
      if (r.storedStartMin == null) { if (Number.isInteger(load().startMin)) await window.api.vaultCheckSetTime(settings().startMin); return; }
      if (r.storedStartMin !== startMin) { startMin = r.storedStartMin; fill(); refreshNow(); }
    } catch { /* keep the local time */ }
  }
  const el = (tag, cls, text, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; for (const k of kids) e.append(k); return e; };
  const anyRunning = () => !!(data && data.projects.some((p) => p.running));
  const five = () => (data && data.usage && typeof data.usage.fiveHour === 'number' ? data.usage.fiveHour : null);

  function summary() {
    const st = load(), s = settings();
    if (!s.enabled) return 'Nightly Vault check: off. Last run: ' + Nightly.fmt(st.lastRun);
    return 'Nightly Vault check: last ' + Nightly.fmt(st.lastRun) + ', next ' + Nightly.fmt(Nightly.nextRun(Date.now(), s, st.lastRun));
  }

  async function start(manual) {
    if (typeof RunUI === 'undefined') return;
    const r = await RunUI.runNightly(Nightly.taskText(new Date().toLocaleDateString('sv-SE')), Nightly.ROLE);
    if (r && r.ok) { save({ ...load(), lastRun: Date.now() }); active = true; seen = false; startedAt = Date.now(); }
    else if (manual) { RunUI.openConsole(); RunUI.addLine('Nightly check not started: ' + ((r && r.error) || 'unknown'), 'General tasks'); }
    fill();
  }

  async function tick() {
    if (!data) return;
    await syncTime();
    const st = load();
    const d = Nightly.dueNow({ now: Date.now(), settings: settings(), lastRun: st.lastRun, running: anyRunning(), fiveHour: five() });
    if (d.run) start(false);
  }

  // V1.2.3: one start time (hour and minute) in the card, no popup.
  function timeInput(startMin, onChange) {
    const t = el('input'); t.type = 'time'; t.step = 60; t.title = 'When the nightly check starts';
    t.value = String(Math.floor(startMin / 60)).padStart(2, '0') + ':' + String(startMin % 60).padStart(2, '0');
    t.addEventListener('click', (e) => e.stopPropagation());
    t.addEventListener('change', () => { const m = /^(\d\d):(\d\d)$/.exec(t.value); if (m) onChange(Number(m[1]) * 60 + Number(m[2])); });
    return t;
  }

  // V1.2.23: re-evaluate Run now on every data update, not only when the card is redrawn.
  let runBtn = null;
  function applyRun() {
    if (!runBtn) return;
    const v = Nightly.runNowView(data ? data.projects : []);
    runBtn.disabled = v.disabled; runBtn.title = v.title;
  }

  // V1.2.45: round indicator (same statusIco look as the other cards) + running glow, in violet.
  let ind = null, active = false, seen = false, startedAt = 0;
  const gt = () => (data ? data.projects.find((p) => p.general) : null);
  function applyState() {
    const g = gt(), busy = !!(g && (g.running || (typeof RunUI !== 'undefined' && RunUI.isRunning(g.name))));
    if (active) { if (busy) seen = true; else if (seen || Date.now() - startedAt > 60000) { active = false; seen = false; } }
    const on = active && busy, off = !on && (!settings().enabled || !!(g && g.paused));
    if (wrap) wrap.classList.toggle('running-glow', on);
    if (!ind) return;
    const word = on ? 'Running' : off ? 'Off: ' + (g && g.paused ? 'General tasks are paused' : 'the nightly check is switched off') : 'Idle: waiting for the next nightly run';
    ind.className = 'statusIco ' + (on ? 'on' : 'off');
    ind.title = word; ind.setAttribute('aria-label', word);
    ind.innerHTML = on
      ? '<svg viewBox="0 0 16 16" width="14" height="14"><circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-dasharray="26 9"/></svg>'
      : off ? '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M4 2.5h3v11H4zm5 0h3v11H9z" fill="currentColor"/></svg>'
      : '<svg viewBox="0 0 16 16" width="14" height="14"><circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  }

  function fill() {
    if (!wrap) return;
    const s = settings(), st = load();
    wrap.replaceChildren();
    const toggle = el('input', 'roundCk'); toggle.type = 'checkbox'; toggle.checked = s.enabled;
    toggle.addEventListener('change', () => { save({ ...load(), enabled: toggle.checked }); fill(); refreshNow(); });
    const ring = el('span', 'roundCkBox');
    ring.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.5"/><path d="M5.8 10.4l3 3 5.4-6.2"/></svg>';
    const lab = el('label', 'name roundCkLab'); lab.append(toggle, ring, document.createTextNode('Nightly Vault check'));
    lab.title = 'Vault Librarian, once per night';
    const row1 = el('div', 'cardRow1', null, lab);
    ind = el('span', 'statusIco'); ind.setAttribute('role', 'img'); row1.append(ind);
    applyState();
    const win = el('label', 'chip'); win.append(document.createTextNode('Starts at '),
      timeInput(s.startMin, (v) => { const o = { ...load(), startMin: v }; delete o.startHour; delete o.endHour; save(o); startMin = v; void window.api.vaultCheckSetTime(v); fill(); refreshNow(); }));
    const run = el('button', null, 'Run now'); run.type = 'button';
    runBtn = run; applyRun();
    run.addEventListener('click', (e) => { e.stopPropagation(); start(true); });
    const lastC = el('span', 'chip', 'Last: ' + Nightly.fmt(st.lastRun));
    const nextC = el('span', 'chip', 'Next: ' + (s.enabled ? Nightly.fmt(Nightly.nextRun(Date.now(), s, st.lastRun)) : 'off'));
    nextC.title = 'Runs once per night from the start time (it may catch up for ' + Nightly.WINDOW_MIN / 60 + ' hours); skipped while a round runs or 5-hour usage is above ' + Nightly.MAX_FIVE + '%.';
    const head = el('div', 'cardHead');
    head.append(row1, el('div', 'cardRow2', null, win, run), el('div', 'cardRow2', null, lastC, nextC));
    wrap.append(head);
  }
  const refreshNow = () => { document.querySelectorAll('[data-nightly]').forEach((e) => { e.textContent = summary(); }); };

  function build() {
    wrap = el('div', 'card general nightly schedBox');
    fill();
    const box = el('div', 'schedWrap');   // V1.2.60-1: the wrapper (heading + card) is hidden in the Projects tab
    box.append(el('h3', 'schedHead', 'Scheduled tasks'), wrap);
    return box;
  }
  function setData(d) { data = d; applyRun(); applyState(); if (!timer) timer = setInterval(tick, 60000); setTimeout(tick, 3000); }

  return { build, summary, setData };
})();
window.NightlyUI = NightlyUI;
