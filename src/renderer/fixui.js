'use strict';
// "Fix this issue" pop-up: Approve or Decline a handoff that needs Colin's OK. Text via textContent only.
const FixUI = (() => {
  const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k != null) e.append(k); return e; };
  let data = null, onDone = null, back = null;

  const pending = () => (data ? data.handoffs.filter((x) => x.status === 'open' && x.needsColin) : []);
  const same = (a, b) => a.date === b.date && a.from === b.from && a.to === b.to && a.type === b.type && a.text === b.text;
  function setData(d, done) { data = d; if (done) onDone = done; }

  function close() { if (back) { document.removeEventListener('keydown', onKey, true); back.remove(); back = null; } }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }

  // x: the handoff to show first (default: the first pending one).
  function open(x) {
    const list = pending();
    if (!list.length) return;
    close();
    let i = Math.max(0, x ? list.findIndex((y) => same(x, y)) : 0);
    back = h('div', 'backdrop');
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    document.addEventListener('keydown', onKey, true);
    document.body.append(back);
    draw(list, i);
  }

  function draw(list, i) {
    const x = list[i], colors = data.config.COLORS;
    const note = h('textarea', 'fixNote'); note.rows = 2; note.maxLength = 200; note.placeholder = 'Optional note for the Project Manager (max 200 characters)';
    const msg = h('div', 'fixMsg muted');
    const files = [...new Set([...String(x.text).matchAll(/`([^`]+)`/g)].map((m) => m[1]))];
    const tags = h('div', 'tagRow', Tags.badge(colors.needs, 'needsTag'), Tags.badge(x.tag === 'other' ? { ...(colors.tag.other), label: String(x.type).toUpperCase() } : colors.tag[x.tag]));
    const nav = list.length > 1 ? h('div', 'modalBtns fixNav', h('span', 'muted', `${i + 1} of ${list.length}`)) : null;
    if (nav) {
      const prev = h('button', null, 'Previous'), next = h('button', null, 'Next');
      prev.addEventListener('click', () => draw(list, (i + list.length - 1) % list.length));
      next.addEventListener('click', () => draw(list, (i + 1) % list.length));
      nav.append(prev, next);
    }
    const approve = h('button', 'resume', 'Approve'), decline = h('button', 'danger', 'Decline'), cancel = h('button', null, 'Cancel');
    const act = async (fn, word) => {
      approve.disabled = decline.disabled = true;
      const r = await fn(x, note.value);
      if (!r || !r.ok) { msg.textContent = (r && r.error) || 'Could not save.'; msg.classList.add('err'); approve.disabled = decline.disabled = false; return; }
      msg.classList.remove('err'); msg.textContent = word;
      if (onDone) onDone();
      const rest = list.filter((_, k) => k !== i);
      setTimeout(() => { if (!back) return; if (rest.length) draw(rest, Math.min(i, rest.length - 1)); else close(); }, 1200);
    };
    approve.addEventListener('click', () => act(window.api.approveHandoff, 'Approved. The Project Manager will apply it at the start of its next run.'));
    decline.addEventListener('click', () => act(window.api.declineHandoff, 'Declined. It was moved to Done.'));
    cancel.addEventListener('click', close);
    const box = h('div', 'modal fixModal', h('h3', null, 'Fix this issue'), tags, h('div', 'muted', `From ${x.from} to ${x.to}`), h('div', 'muted', 'What this is'), h('div', 'fixSummary', x.summary || x.text),
      h('div', 'muted', 'What happens if you approve'),
      h('div', null, 'If you approve, the Project Manager applies this at the start of its next run and moves it to Done.'),
      h('details', 'fixTech', h('summary', null, 'Technical details'), h('div', 'fixText', x.details || x.text),
        h('div', 'muted', 'Files this touches'), files.length ? h('ul', 'fixFiles', ...files.map((f) => h('li', null, f))) : h('div', null, 'None named.')),
      note, msg, ...(nav ? [nav] : []), h('div', 'modalBtns', cancel, decline, approve));
    back.replaceChildren(box);
    cancel.focus();
  }

  // Auto pop-up: show each NEEDS YOUR OK line once per session; wait while another modal is open.
  const seen = new Set();
  let waitT = null;
  const key = (x) => [x.date, x.from, x.to, x.type, x.text].join('|');
  function autoOpen() {
    if (waitT) { clearTimeout(waitT); waitT = null; }
    const fresh = pending().filter((x) => !seen.has(key(x)));
    if (!fresh.length) return;
    const settings = document.getElementById('settingsModal');
    if (back || document.querySelector('.backdrop') || (settings && !settings.hidden)) { waitT = setTimeout(autoOpen, 1500); return; }
    for (const x of fresh) seen.add(key(x));
    open(fresh[0]);
    if (window.RunAlert) RunAlert.ding();
  }

  return { setData, open, autoOpen, pendingCount: () => pending().length };
})();
