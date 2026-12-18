'use strict';
// V1.2.3-4: queue a General task for any role in Claude/Agents (role dropdown) and list the waiting tasks with their role.
// Uses the existing task:add IPC (window.api.taskAdd). All text via textContent.
const GtAdd = (() => {
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  let lastRole = 'Project Manager';

  function build(data, onAdded) {
    const gt = data.projects.find((p) => p.general);
    const roles = (data.agents || []).map((a) => a.title || a.name || a.id).filter(Boolean);
    const box = el('div', 'gtAdd');
    const list = el('div', 'gtQueue');
    for (const t of ((gt && gt.tasks) || []).slice(0, 5)) {
      const row = el('div', 'cardRow2');
      const chip = el('span', 'chip', t.role); chip.title = 'Role that will run this task';
      const txt = el('span', 'muted', t.text.length > 48 ? t.text.slice(0, 47).trimEnd() + '…' : t.text); txt.title = t.text;
      row.append(chip, txt); list.append(row);
    }
    const input = el('input'); input.type = 'text'; input.placeholder = 'New task…'; input.maxLength = 300;
    const sel = el('select'); sel.title = 'Role for this task';
    for (const r of roles) { const o = el('option', null, r); o.value = r; if (r === lastRole) o.selected = true; sel.append(o); }
    sel.addEventListener('change', () => { lastRole = sel.value; });
    const add = el('button', null, 'Add task'); add.type = 'button';
    const go = async () => {
      const text = input.value.trim();
      if (!text || !window.api || !window.api.taskAdd) return;
      add.disabled = true;
      const r = await window.api.taskAdd(text, sel.value || undefined);
      add.disabled = false;
      if (r && r.ok) { input.value = ''; if (onAdded) onAdded(); } else add.title = (r && r.error) || 'Could not add the task';
    };
    add.addEventListener('click', (e) => { e.stopPropagation(); go(); });
    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') go(); });
    for (const n of [input, sel]) n.addEventListener('click', (e) => e.stopPropagation());
    const form = el('div', 'cardRow2'); form.append(input, sel, add);
    box.append(list, form);
    return box;
  }
  return { build };
})();
window.GtAdd = GtAdd;
