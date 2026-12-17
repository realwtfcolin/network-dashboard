'use strict';
// V1.0.21: "Scheduled tasks" box in the left list: nightly Vault Librarian pass (toggle, window, Run now, last and next run).
// Settings live in localStorage; the pure rules are in ../core/nightly.js. All text via textContent.
const NightlyUI = (() => {
  const KEY = 'nightly.v1';
  let data = null, timer = null, wrap = null;
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const save = (o) => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch {} };
  const settings = () => Nightly.clean(load());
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
    const r = await RunUI.runNightly(Nightly.PROMPT, Nightly.ROLE);
    if (r && r.ok) { save({ ...load(), lastRun: Date.now() }); }
    else if (manual) { RunUI.openConsole(); RunUI.addLine('Nightly check not started: ' + ((r && r.error) || 'unknown'), 'General tasks'); }
    fill();
  }

  function tick() {
    if (!data) return;
    const st = load();
    const d = Nightly.dueNow({ now: Date.now(), settings: settings(), lastRun: st.lastRun, running: anyRunning(), fiveHour: five() });
    if (d.run) start(false);
  }

  function hourSel(value, onChange) {
    const s = el('select');
    for (let i = 0; i < 24; i++) { const o = el('option', null, String(i).padStart(2, '0') + ':00'); o.value = String(i); if (i === value) o.selected = true; s.append(o); }
    s.addEventListener('change', () => onChange(Number(s.value)));
    return s;
  }

  function fill() {
    if (!wrap) return;
    const s = settings(), st = load();
    wrap.replaceChildren();
    const toggle = el('input'); toggle.type = 'checkbox'; toggle.checked = s.enabled;
    toggle.addEventListener('change', () => { save({ ...load(), enabled: toggle.checked }); fill(); refreshNow(); });
    const lab = el('label', 'name'); lab.append(toggle, document.createTextNode('Nightly Vault check'));
    lab.title = 'Vault Librarian, once per night';
    const row1 = el('div', 'cardRow1', null, lab);
    const win = el('label', 'chip'); win.append(document.createTextNode('Window '),
      hourSel(s.startHour, (v) => { save({ ...load(), startHour: v }); fill(); refreshNow(); }), document.createTextNode(' to '),
      hourSel(s.endHour, (v) => { save({ ...load(), endHour: v }); fill(); refreshNow(); }));
    const run = el('button', null, 'Run now'); run.type = 'button';
    run.title = 'Queue the nightly check as a General task right now';
    run.disabled = anyRunning();
    run.addEventListener('click', (e) => { e.stopPropagation(); start(true); });
    const lastC = el('span', 'chip', 'Last: ' + Nightly.fmt(st.lastRun));
    const nextC = el('span', 'chip', 'Next: ' + (s.enabled ? Nightly.fmt(Nightly.nextRun(Date.now(), s, st.lastRun)) : 'off'));
    nextC.title = 'Runs once per night in the window; skipped while a round runs or 5-hour usage is above ' + Nightly.MAX_FIVE + '%.';
    const head = el('div', 'cardHead');
    head.append(row1, el('div', 'cardRow2', null, win, run), el('div', 'cardRow2', null, lastC, nextC));
    wrap.append(head);
  }
  const refreshNow = () => { document.querySelectorAll('[data-nightly]').forEach((e) => { e.textContent = summary(); }); };

  function build() {
    wrap = el('div', 'card general schedBox');
    fill();
    const box = el('div');
    box.append(el('h3', 'schedHead', 'Scheduled tasks'), wrap);
    return box;
  }
  function setData(d) { data = d; if (!timer) timer = setInterval(tick, 60000); setTimeout(tick, 3000); }

  return { build, summary, setData };
})();
window.NightlyUI = NightlyUI;
