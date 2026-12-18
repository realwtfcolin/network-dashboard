'use strict';
// V1.0.17: finished runs in the History section (own accent color). Click opens the centered pop-up; with over 50 runs a "See full list" button.
const HistRuns = (() => {
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  let projects = [], all = [], more = 0, loading = false, pending = false;

  async function load() {
    if (loading) { pending = true; return; }
    loading = true;
    try {
      const rows = [];
      for (const p of projects) {
        const r = await window.api.runLogList(p.name);
        if (!r || !r.ok) continue;
        // V1.0.32-5: round number = order the rounds first ran (by time), not their place in TWEAKS.md. General tasks show "Task".
        const asc = r.all.slice().sort((a, b) => (a.stamp < b.stamp ? -1 : a.stamp > b.stamp ? 1 : 0));
        const order = [];
        for (const e of asc) if (Roundid.isRoundId(e.version) && !order.includes(e.version)) order.push(e.version);
        for (const e of r.all) rows.push({ ...e, project: p.name, roundNum: p.general ? 'Task' : Roundid.isRoundId(e.version) ? 'Round: ' + (order.indexOf(e.version) + 1) : 'Round: N/A' });
      }
      rows.sort((a, b) => (a.stamp < b.stamp ? 1 : a.stamp > b.stamp ? -1 : 0));
      // V1.0.32-4: per-run usage estimate from the learned model (hidden when there is none).
      try { const u = await window.api.usageEstCosts(rows.map((e) => e.cost)); if (u && u.ok) rows.forEach((e, i) => { e.usage = u.list[i] || ''; }); } catch {}
      all = rows; more = Math.max(0, rows.length - 50);
    } catch {}
    loading = false;
    const box = document.getElementById('runHistSlot');
    if (box) fill(box);
    if (pending) { pending = false; load(); }
  }

  const bits = (e) => [e.role, e.model, e.effort].filter((x) => x && x !== 'n/a').join(' · ') || 'n/a';
  function row(e) {
    const r = h('div', 'runEntry ' + String(e.result).toLowerCase());
    r.tabIndex = 0; r.setAttribute('role', 'button');
    r.append(h('div', 'runTop', `${e.roundNum || 'Round: N/A'}  ·  ${e.result}  ·  ${e.stamp}${projects.length > 1 ? '  ·  ' + e.project : ''}`));
    r.append(h('div', 'runMeta', `${bits(e)}  |  ${e.minutes === 'n/a' ? 'n/a' : e.minutes + ' min'}  |  ${e.cost}  |  ${e.usage ? e.usage + '  |  ' : ''}files ${e.files}`));
    r.append(h('div', 'runSum', e.summary));
    const go = () => openDetail(e, r);
    r.addEventListener('click', go);
    r.addEventListener('keydown', (k) => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); go(); } });
    return r;
  }

  async function openDetail(e, opener) {
    const nodes = [h('div', 'runTop', `${e.roundNum || 'Round: N/A'}  ·  ${e.result}  ·  ${e.stamp}`), h('div', 'runMeta', `${bits(e)}  |  ${e.cost}  |  files ${e.files}`), h('div', 'cmText', e.summary)];
    let d = null;
    try { d = await window.api.runLogDetail(e.project, e.file); } catch {}
    if (d && d.ok) {
      if (d.lines.length) { nodes.push(h('h4', 'runH', 'Steps')); nodes.push(h('pre', 'runPre', d.lines.filter((l) => !/^Report:/.test(l.text)).map((l) => l.text).join('\n'))); }
      nodes.push(h('h4', 'runH', 'Worth knowing'));
      if (d.worth.length) { const ul = h('ul', 'runUl'); for (const w of d.worth) ul.append(h('li', null, w)); nodes.push(ul); } else nodes.push(h('div', 'runMeta', 'Nothing flagged.'));
      nodes.push(h('div', 'runMeta', `Runs next: ${d.next}`));
    }
    if (e.file) {
      const a = h('button', 'nowmore', 'Open the Round Report');
      a.addEventListener('click', () => { if (window.ReportsUI) ReportsUI.show(e.project); window.api.openReport(e.project, e.file); });
      nodes.push(a);
      if (window.DebugFix && DebugFix.wantsDebug(e.result) && window.RunUI && RunUI.fixWithDebugger) {
        const dbg = h('button', 'nowmore', 'Fix with Debugger');
        dbg.title = 'Queue a General task for the Debugger to fix this report (costs usage)';
        dbg.addEventListener('click', () => RunUI.fixWithDebugger(e.project, e.file));
        nodes.push(dbg);
      }
    }
    CardModal.openContent(nodes, opener, false);
  }

  function fill(box) {
    box.replaceChildren();
    if (!all.length) { box.append(h('div', 'nowline idle hist', 'No finished runs yet.')); return; }
    for (const e of all.slice(0, 50)) box.append(row(e));
    if (more > 0) {
      const b = h('button', 'nowmore', 'See full list');
      b.addEventListener('click', () => { const wrap = h('div', 'runAll'); for (const e of all) wrap.append(row(e)); CardModal.openContent([h('h3', null, 'All runs'), wrap], b, true); });
      box.append(b);
    }
  }

  function build(parent) {
    parent.append(h('h3', 'nowhead hist', 'FINISHED RUNS'));
    const box = h('div', 'runHist'); box.id = 'runHistSlot';
    parent.append(box);
    fill(box);
  }
  // V1.0.32-2: General tasks (and the nightly pass, which runs as a General task) are included.
  function setData(d) { projects = (d.projects || []).filter((p) => p.general || p.name !== 'Central Information Network'); load(); }
  return { build, setData };
})();
