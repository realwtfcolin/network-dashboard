'use strict';
// Talk to a project: slide-in panel. Always the Project Manager. Two actions: add a typed note to pending changes,
// or ask one read-only question.
const TalkUI = (() => {
  const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k != null) e.append(k); return e; };
  let getData = () => null, panel = null, pick, box, out, addAnswer, status, since = 0, lastQ = '', asking = false;
  const KEY = 'talkProject';

  const names = () => { const d = getData(); return d ? d.projects.map((p) => p.name) : []; };
  const say = (t, bad) => { status.textContent = t || ''; status.className = 'talkStatus' + (bad ? ' bad' : ''); };
  const ask = async (title, project, text, yes) => RunUI.confirmModal(title, [h('div', null, `Project: ${project}`), h('div', 'talkQuote', text.slice(0, 600)), h('div', 'muted', 'Talking to: Project Manager')], yes);

  function build() {
    pick = h('select'); pick.addEventListener('change', () => { try { localStorage.setItem(KEY, pick.value); } catch {} });
    box = h('textarea', 'talkBox'); box.placeholder = 'Type a change for this project'; box.rows = 6; box.maxLength = 2000;
    const bAdd = h('button', 'talkAdd', 'Add to pending changes'), bAsk = h('button', null, 'Ask now');
    bAdd.addEventListener('click', add); bAsk.addEventListener('click', askNow);
    status = h('div', 'talkStatus'); out = h('div', 'talkAnswer'); out.hidden = true;
    addAnswer = h('button', 'talkAdd', 'Add this to pending changes'); addAnswer.hidden = true;
    addAnswer.addEventListener('click', () => addText(lastQ));
    const close = h('button', 'talkClose', '✕'); close.title = 'Close'; close.addEventListener('click', hide);
    panel = h('aside', 'talkPanel', h('div', 'talkHead', h('h3', null, 'Talk to a project'), close),
      h('label', null, 'Project ', pick), h('div', 'talkWho', 'Talking to: Project Manager'),
      box, h('div', 'talkRow', bAdd, bAsk), status, out, addAnswer);
    panel.hidden = true; document.body.append(panel);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden && !document.querySelector('.backdrop')) hide(); });
  }
  function fill() {
    const ns = names(); let want = pick.value; try { want = want || localStorage.getItem(KEY) || ''; } catch {}
    pick.replaceChildren(...ns.map((n) => { const o = h('option', null, n); o.value = n; return o; }));
    pick.value = ns.includes(want) ? want : (ns[0] || '');
  }
  function show() { fill(); panel.hidden = false; box.focus(); }
  function hide() { panel.hidden = true; }

  async function addText(text) {
    const project = pick.value, t = String(text || '').trim();
    if (!t) { say('Type something first.', true); return; }
    if (!(await ask(`Add to ${project}'s pending changes?`, project, t, 'Add'))) return;
    const r = await window.api.talkAdd(project, t);
    if (!r.ok) { say('Not added: ' + r.error, true); return; }
    say('Added to pending changes.'); if (text === box.value) box.value = '';
    addAnswer.hidden = true;
    if (window.RunUI) RunUI.addLine('Note added to pending changes.', project);
  }
  const add = () => addText(box.value);

  async function askNow() {
    const project = pick.value, t = box.value.trim();
    if (asking) { say('One question at a time.', true); return; }
    if (!t) { say('Type a question first.', true); return; }
    if (!(await ask(`Ask ${project}'s Project Manager?`, project, t, 'Ask now'))) return;
    asking = true; since = Date.now(); lastQ = t; out.hidden = true; addAnswer.hidden = true; say('Project Manager is answering...');
    if (window.NowUI && NowUI.refresh) NowUI.refresh();
    const r = await window.api.talkAsk(project, t);
    asking = false; if (window.NowUI && NowUI.refresh) NowUI.refresh();
    if (!r.ok) { say('No answer: ' + r.error, true); return; }
    say(''); out.textContent = r.answer; out.hidden = false; addAnswer.hidden = false;
  }

  function init(dataFn) {
    getData = dataFn; build();
    document.getElementById('talkBtn').addEventListener('click', () => (panel.hidden ? show() : hide()));
  }
  return { init, asking: () => (asking ? { project: pick.value, since } : null) };
})();
