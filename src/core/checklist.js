'use strict';
// STATUS NOW checklist: phases of a run (real, from the log step) plus the round's own items (real when a Done note exists,
// otherwise a gentle estimate). Pure; loaded by the renderer as window.Checklist and by scripts/check.mjs.
(() => {
  const SIM_MS = 50000; // one estimated check about every 50 s (40 to 60 s)

  const ROUND_PHASES = ['Read pending changes', 'Plan the round', 'Build {round}', 'Check the build', 'Review the result', 'Write the report'];
  const DEPLOY_PHASES = ['Build the site', 'Send to Netlify', 'Record the deploy'];
  const TASK_PHASES = ['Read the task', 'Do the task', 'Record the result'];
  // Index of the active phase per live step; earlier phases are done.
  const ROUND_ACTIVE = { 'pm-plan': 1, builder: 2, 'build-check': 3, 'pm-review': 4 };

  const shorten = (t, max) => { const s = String(t || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim(); return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s; };

  // Items of a round section: "**R5z13-1. Title.**" lines when present, else top-level bullets.
  function parseItems(tweaksText, round) {
    const text = String(tweaksText || '');
    const r = String(round || (text.match(/\*\*CURRENT ROUND:\s*([^*]+?)\s*\*\*/) || [])[1] || '').trim();
    if (!r || /^(none|n\/a|na)$/i.test(r)) return [];
    const lines = text.split(/\r?\n/);
    const esc = r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const head = new RegExp('^##\\s+' + esc + '(?::|\\s|$)', 'i');
    let i = lines.findIndex((l) => head.test(l));
    if (i < 0) return [];
    const sec = [];
    for (i += 1; i < lines.length && !/^##\s/.test(lines[i]) && !/^---\s*$/.test(lines[i]); i++) sec.push(lines[i]);
    const ided = [], bullets = [];
    for (const l of sec) {
      let m;
      if ((m = l.match(/^\*\*([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*-\d+)\.\s*(.*?)\*\*/))) ided.push({ id: m[1], label: shorten(`${m[1]} ${m[2]}`, 60) });
      else if ((m = l.match(/^[-*]\s+(.+)$/))) {
        const bold = (m[1].match(/^\*\*(.+?)\*\*/) || [])[1] || m[1];
        bullets.push({ id: '', key: shorten(bold, 40).toLowerCase().replace(/[.:]+$/, ''), label: shorten(bold.replace(/[.:]+$/, ''), 60) });
      }
    }
    return ided.length ? ided : bullets;
  }

  // Text after the "## Done" heading (everything counts: older Done notes are further down).
  function doneText(tweaksText) {
    const t = String(tweaksText || '');
    const m = t.search(/^##\s+Done\b/m);
    return m < 0 ? '' : t.slice(m).toLowerCase();
  }

  function phaseTemplate(step, round, lastLine) {
    if (step === 'deploy') {
      const a = /netlify|website url|deploying|uploading/i.test(lastLine || '') ? 1 : 0;
      return { labels: DEPLOY_PHASES, active: a };
    }
    if (step === 'task') return { labels: TASK_PHASES, active: 1 };
    if (Object.prototype.hasOwnProperty.call(ROUND_ACTIVE, step)) return { labels: ROUND_PHASES.map((p) => p.replace('{round}', round || 'the round')), active: ROUND_ACTIVE[step] };
    // Unknown or missing step: show the round phases with the first one active, never crash.
    return { labels: ROUND_PHASES.map((p) => p.replace('{round}', round || 'the round')), active: 0 };
  }

  // run: { step, round, since, lastLine }. Returns { phases: [{ label, state: 'done'|'active'|'pending', items?: [{ label, state: 'done'|'est'|'active'|'pending' }] }] }.
  function buildChecklist(run, tweaksText, nowMs) {
    const r = run || {};
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    const tpl = phaseTemplate(r.step, r.round, r.lastLine);
    const phases = tpl.labels.map((label, i) => ({ label, state: i < tpl.active ? 'done' : i === tpl.active ? 'active' : 'pending' }));
    const buildIdx = r.step in ROUND_ACTIVE || !r.step ? 2 : -1;
    const ph = phases[buildIdx];
    const items = buildIdx >= 0 && ph && /^Build /.test(ph.label) && ph.state !== 'pending' ? parseItems(tweaksText, r.round) : [];
    if (items.length && ph) {
      const done = doneText(tweaksText);
      const real = items.map((it) => (it.id ? done.includes(it.id.toLowerCase()) : !!it.key && done.includes(it.key)));
      let res;
      if (ph.state === 'done') res = items.map((it) => ({ label: it.label, state: 'done' }));
      else {
        const unchecked = real.filter((x) => !x).length;
        const since = Number.isFinite(r.since) && r.since > 0 ? r.since : now;
        const sim = Math.max(0, Math.min(Math.floor((now - since) / SIM_MS), unchecked - 1)); // never the last one
        let simLeft = sim, activeSet = false;
        res = items.map((it, i) => {
          if (real[i]) return { label: it.label, state: 'done' };
          if (simLeft > 0) { simLeft--; return { label: it.label, state: 'est' }; }
          if (!activeSet) { activeSet = true; return { label: it.label, state: 'active' }; }
          return { label: it.label, state: 'pending' };
        });
      }
      ph.items = res;
    }
    return { phases, activeIdx: tpl.active };
  }

  // R5z15: agent-to-agent message rows. Colors follow the handoff tag colors in config.js.
  const MSG_COLOR = { lesson: '#4ADE80', change: '#FB923C', finding: '#60A5FA', other: '#F59E0B' };
  const MSG_MS = 4000; // animated arrow time
  const hkey = (h) => [h.date, h.from, h.to, h.type, String(h.text || '').slice(0, 40)].join('|');
  const tagOfType = (t) => (MSG_COLOR[String(t || '').toLowerCase()] ? String(t).toLowerCase() : 'other');

  // Hand-offs implied by a phase change in the log (real only). nextStep '' = run ended.
  function phaseEvents(prevStep, nextStep, round, lastLine) {
    const r = round || 'the round', ll = String(lastLine || '');
    if (prevStep === 'pm-plan' && nextStep === 'builder') {
      const fix = /fix round|failure report/i.test(ll);
      return [{ key: 'plan>build', from: 'Project Manager', to: 'Builder', tag: 'change', text: fix ? 'fix round' : 'plan for ' + r, after: 1 }];
    }
    if (prevStep === 'build-check' && nextStep === 'pm-review') {
      const res = /fail|error|stopped/i.test(ll) ? 'FAILED' : /\b(ok|pass|passed|success)\b/i.test(ll) ? 'OK' : 'checked';
      return [{ key: 'check>review', from: 'Builder', to: 'Project Manager', tag: 'finding', text: `round done, build ${res}`, after: 3 }];
    }
    if (prevStep === 'pm-review' && nextStep === '') return [{ key: 'review>colin', from: 'Project Manager', to: 'Colin', tag: 'finding', text: 'report ready', after: 4 }];
    return [];
  }

  // New Open lines become "<from> -> <to>: <type>" rows; Open lines that left Open become "<role> filed it". Unchanged file gives none.
  function messageRows(prevLines, nextLines, phaseEv, now) {
    const at = Number.isFinite(now) ? now : Date.now();
    const open = (l) => (Array.isArray(l) ? l : []).filter((h) => h && h.status === 'open');
    const po = new Set(open(prevLines).map(hkey)), no = new Set(open(nextLines).map(hkey));
    const rows = [];
    for (const h of open(nextLines)) if (!po.has(hkey(h))) rows.push({ key: 'h:' + hkey(h), from: h.from, to: h.to, tag: tagOfType(h.tag || h.type), text: String(h.tag || h.type || 'note'), at });
    for (const h of open(prevLines)) if (!no.has(hkey(h))) rows.push({ key: 'f:' + hkey(h), from: h.from, to: h.to, tag: tagOfType(h.tag || h.type), text: 'filed it', plain: `${h.to} filed it`, at });
    for (const e of Array.isArray(phaseEv) ? phaseEv : []) if (e && e.from && e.to) rows.push({ key: 'e:' + (e.key || e.from + e.to + e.text), from: e.from, to: e.to, tag: tagOfType(e.tag), text: String(e.text || ''), after: e.after, at });
    return rows;
  }

  // Row for a message: active (animated arrow) for 4 s, then done (dim, check).
  function msgRow(m, activeIdx, now) {
    const state = now - m.at < MSG_MS ? 'active' : 'done';
    const t = String(m.text || '');
    const label = m.plain || `${m.from} → ${m.to}: ${t.length > 60 ? t.slice(0, 59) + '…' : t}`;
    return { type: 'msg', label, state, key: 'm' + m.key, color: MSG_COLOR[m.tag] || MSG_COLOR.other, after: Number.isFinite(m.after) ? m.after : activeIdx, from: m.from, to: m.to };
  }

  // Flat rows to draw, at most `max` (default 8): finished phases collapse into one "+ N done" row unless expanded.
  // msgs (optional, from messageRows) are placed after their phase and count toward the max and the "+ N done" group.
  function visibleRows(list, expanded, max = 8, msgs, now) {
    const rows = [];
    const doneIdx = list.phases.map((p, i) => (p.state === 'done' ? i : -1)).filter((i) => i >= 0);
    const mrows = (msgs || []).map((m) => msgRow(m, list.activeIdx, now));
    const flat = (p, i) => { const out = [{ type: 'phase', label: p.label, state: p.state, key: 'p' + i }]; for (const [j, it] of (p.items || []).entries()) out.push({ type: 'item', label: it.label, state: it.state, key: `p${i}i${j}` }); for (const m of mrows) if (m.after === i) out.push(m); return out; };
    const all = [];
    list.phases.forEach((p, i) => all.push(...flat(p, i)));
    if (all.length <= max && !doneIdx.length) return all;
    if (!expanded && doneIdx.length > 1) {
      let placed = false;
      list.phases.forEach((p, i) => {
        if (p.state === 'done') { if (!placed) { rows.push({ type: 'more', label: `+ ${doneIdx.length} done`, state: 'done', key: 'more' }); placed = true; } }
        else rows.push(...flat(p, i));
      });
    } else rows.push(...all);
    if (rows.length <= max) return rows;
    // Still too long: keep a window around the active row.
    const a = Math.max(0, rows.findIndex((x) => x.state === 'active' || x.state === 'est'));
    const start = Math.min(Math.max(0, a - 2), rows.length - max);
    return rows.slice(start, start + max);
  }

  function selfTest() {
    const f = [];
    const tw = [
      '**CURRENT ROUND: R9**', '', '## R9: Sample', '', '**R9-1. First.**', '- x', '**R9-2. Second.**', '**R9-3. Third.**', '**R9-4. Fourth.**', '', '## Done', 'R9-1 built. done note', '## Done (older)',
    ].join('\n');
    const items = parseItems(tw, 'R9');
    if (items.length !== 4 || items[0].id !== 'R9-1') f.push('parseItems ids: ' + items.length);
    const bulletTw = '## R8: Y\n- **Alpha thing.** text\n- **Beta thing.** text\n\n## Done\nalpha thing built';
    if (parseItems(bulletTw, 'R8').length !== 2) f.push('parseItems bullets');
    if (parseItems(tw, 'none').length || parseItems('', 'R1').length) f.push('parseItems empty');
    const t0 = 1000000;
    const c = buildChecklist({ step: 'builder', round: 'R9', since: t0 }, tw, t0 + 1000);
    if (c.phases.map((p) => p.label).join('|') !== 'Read pending changes|Plan the round|Build R9|Check the build|Review the result|Write the report') f.push('phase order');
    if (c.phases[0].state !== 'done' || c.phases[2].state !== 'active' || c.phases[3].state !== 'pending') f.push('phase states');
    const it = c.phases[2].items;
    if (!it || it[0].state !== 'done') f.push('done note must flip item 1 to done');
    if (it[1].state !== 'active') f.push('first unchecked item must be active');
    const late = buildChecklist({ step: 'builder', round: 'R9', since: t0 }, tw, t0 + SIM_MS * 50).phases[2].items;
    if (late[late.length - 1].state === 'done' || late[late.length - 1].state === 'est') f.push('simulated pace checked the last item');
    if (late[1].state !== 'est' || late[2].state !== 'est') f.push('simulated checks missing');
    const after = buildChecklist({ step: 'build-check', round: 'R9', since: t0 }, tw, t0).phases[2];
    if (after.state !== 'done' || after.items.some((x) => x.state !== 'done')) f.push('items must all be done after the phase ends');
    const dep = buildChecklist({ step: 'deploy' }, '', t0);
    if (dep.phases[0].label !== 'Build the site' || dep.phases.length !== 3) f.push('deploy phases');
    if (buildChecklist({ step: 'task' }, '', t0).phases[0].label !== 'Read the task') f.push('task phases');
    const unk = buildChecklist({ step: 'zzz' }, null, t0);
    if (!unk.phases.length || unk.phases.filter((p) => p.state === 'active').length !== 1) f.push('unknown step fallback');
    const rows = visibleRows(c, false);
    if (rows.length > 8 || !rows.some((r) => r.type === 'more')) f.push('visibleRows collapse');
    if (visibleRows(c, true).some((r) => r.type === 'more')) f.push('visibleRows expand');
    // R5z15 messages
    const H = (o) => ({ date: '2026-12-16', from: 'Builder', to: 'Vault Librarian', type: 'lesson', tag: 'lesson', text: 'x', status: 'open', ...o });
    if (messageRows([H()], [H()], [], 5).length) f.push('unchanged handoffs must give no rows');
    const nm = messageRows([], [H()], [], 5);
    if (nm.length !== 1 || nm[0].from !== 'Builder' || nm[0].to !== 'Vault Librarian' || nm[0].text !== 'lesson') f.push('new Open line row');
    const fm = messageRows([H()], [H({ status: 'done' })], [], 5);
    if (fm.length !== 1 || fm[0].plain !== 'Vault Librarian filed it') f.push('filed it row');
    const pe = phaseEvents('pm-plan', 'builder', 'R9', '');
    if (pe[0].from !== 'Project Manager' || pe[0].to !== 'Builder' || pe[0].text !== 'plan for R9') f.push('plan hand-off');
    if (phaseEvents('pm-plan', 'builder', 'R9', 'fix round queued')[0].text !== 'fix round') f.push('fix round hand-off');
    const ce = phaseEvents('build-check', 'pm-review', 'R9', 'build OK');
    if (ce[0].from !== 'Builder' || ce[0].to !== 'Project Manager' || !/build OK/.test(ce[0].text)) f.push('review hand-off');
    if (phaseEvents('pm-review', '', 'R9', '')[0].to !== 'Colin') f.push('report hand-off');
    if (phaseEvents('builder', 'builder', 'R9', '').length || phaseEvents('', 'pm-plan', 'R9', '').length) f.push('no event without a phase change');
    const mm = messageRows([], [H()], [], t0)[0];
    const mr = visibleRows(c, true, 20, [mm], t0 + 1000).filter((r) => r.type === 'msg');
    if (mr.length !== 1 || mr[0].state !== 'active') f.push('message row active');
    if (visibleRows(c, true, 20, [mm], t0 + MSG_MS + 1).find((r) => r.type === 'msg').state !== 'done') f.push('message row settles');
    return f;
  }

  const T = { buildChecklist, visibleRows, parseItems, messageRows, phaseEvents, SIM_MS, MSG_MS, MSG_COLOR, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else window.Checklist = T;
})();
