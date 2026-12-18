'use strict';
// GitHub status row on a project card (read-only; data comes from main via p.gh). Text via textContent only.
window.GhRow = (() => {
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // V1.2.7: "Open in Claude Code" (visible terminal in the project folder, prompt loaded from notes/Claude Code Prompt.md).
  // V1.2.14: two icon buttons (Open in Claude Code, Run until done) after a thin divider. Returns an array of elements.
  function ccIcons(p) {
    const icon = (d, label) => { const b = mk('button', 'ghIcon'); b.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; b.title = label; b.setAttribute('aria-label', label); return b; };
    const div = mk('span', 'ghDivider');
    // V1.2.18: the message holder is only a pill while it has text; empty it was the stray oval next to the </> icon.
    const msg = mk('span', ''); msg.hidden = true;
    const show = (t) => { msg.textContent = t || ''; msg.className = t ? 'chip warn' : ''; msg.hidden = !t; };
    const b = icon('<path d="M8 7l-5 5 5 5"/><path d="M16 7l5 5-5 5"/><path d="M14 5l-4 14"/>', 'Open in Claude Code');
    b.addEventListener('click', async (e) => {
      e.stopPropagation(); b.disabled = true; show('');
      try { const r = await window.api.openProjectClaude(p.dir); if (!r || !r.ok) show((r && r.error) || 'Could not open'); } catch { show('Could not open'); }
      b.disabled = false;
    });
    const out = [div, b];   // V1.2.16: Auto run moved next to the Run button (runui.js)
    out.push(msg);
    return out;
  }

  // V1.2.24: 0 green, 1 amber, 2 red at or above the limit (limits come from CONFIG.GIT_LIMITS via app.js).
  const level = (k, key, dflt) => { const lim = (window.GIT_LIMITS && window.GIT_LIMITS[key]) || dflt; return !k ? 0 : k >= lim ? 2 : 1; };

  function build(p) {
    const row = mk('div', 'cardRow2 ghRow');
    const gh = p.gh;
    if (!gh || !gh.hasRemote) { row.append(mk('span', 'chip', 'No GitHub remote yet (see Git Manage)')); const w0 = mk('div', 'ghWrap'); const c0 = mk('div', 'cardRow2 ghCtl'); c0.append(...ccIcons(p).slice(1)); w0.append(row, c0); return w0; }
    const n = gh.ahead || 0;
    const st = mk('span', 'chip');
    const setSt = (k) => {
      st.textContent = k + ' commit' + (k === 1 ? '' : 's') + ' not on GitHub';
      const lv = level(k, 'aheadRed', 5);
      st.className = 'chip' + (lv === 2 ? ' redChip' : lv ? ' warn' : ' pushedBadge okChip');
      st.title = lv === 2 ? k + ' commits are only on this computer: use Push' : '';
      if (!k) st.prepend(mk('span', 'pushTick', '✓ '));
    };
    setSt(n);
    row.append(st);
    const gv = p.gitVer || {};
    const unc = mk('span', 'chip');
    const setUnc = (k) => { p.gitVer = Object.assign(p.gitVer || {}, { changed: k, dirty: k > 0 }); unc.textContent = k + ' uncommitted file' + (k === 1 ? '' : 's'); const lv = level(k, 'changedRed', 15); unc.className = 'chip' + (lv === 2 ? ' redChip' : lv ? ' warn' : ' okChip'); unc.title = lv === 2 ? k + ' files are uncommitted: use Commit' : ''; };
    setUnc(gv.changed || 0);
    row.append(unc);
    const ctl = mk('div', 'cardRow2 ghCtl');
    const icon = (d) => { const b = mk('button', 'ghIcon'); b.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; return b; };
    if (gh.repoUrl) {
      const a = icon('<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>');
      a.title = 'Open on GitHub'; a.setAttribute('aria-label', 'Open on GitHub');
      a.addEventListener('click', (e) => { e.stopPropagation(); window.api.openRepo(gh.repoUrl); });
      ctl.append(a);
    }
    const rf = icon('<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/>');
    rf.title = 'Refresh git status'; rf.setAttribute('aria-label', 'Refresh git status');
    rf.addEventListener('click', async (e) => {
      e.stopPropagation(); rf.disabled = true; rf.classList.add('spin');
      const r = await window.api.ghRefresh(p.dir);
      if (r && r.ok && r.gh) {
        p.gh = r.gh;
        setSt(r.gh.ahead || 0);
        syncPush();
      }
      const c = await window.api.ghChanged(p.dir);
      if (c && c.ok) { setUnc(c.changed); syncCommit(); }
      rf.disabled = false; rf.classList.remove('spin');
    });
    ctl.append(rf);
    const ps = icon('<path d="M12 19V5"/><path d="M5 12l7-7 7 7"/>');
    ps.setAttribute('aria-label', 'Push to GitHub');
    const busy = () => !!(window.RunUI && window.RunUI.isRunning && window.RunUI.isRunning(p.name));
    function syncPush() {
      const k = (p.gh && p.gh.ahead) || 0;
      ps.disabled = !k || busy();
      ps.title = busy() ? 'A round is running' : !k ? 'Nothing to push' : 'Push ' + k + ' commit' + (k === 1 ? '' : 's') + ' to GitHub';
    }
    syncPush();
    ps.addEventListener('click', async (e) => {
      e.stopPropagation();
      const k = (p.gh && p.gh.ahead) || 0;
      if (!k || busy()) return;
      if (!window.confirm('Push ' + k + ' commit' + (k === 1 ? '' : 's') + ' to GitHub?')) return;
      ps.disabled = true;
      const r = await window.api.ghPush(p.dir);
      if (r && r.gh) { p.gh = r.gh; setSt(r.gh.ahead || 0); }
      window.alert(r && r.ok ? (r.message || 'Pushed.') : 'Push failed: ' + ((r && (r.error || r.message)) || 'unknown error'));
      syncPush();
    });
    ctl.append(ps);
    const cm = icon('<circle cx="12" cy="12" r="3.5"/><path d="M3 12h5.5"/><path d="M15.5 12H21"/>');
    cm.setAttribute('aria-label', 'Commit changes');
    function syncCommit() {
      const k = (p.gitVer && p.gitVer.changed) || 0;
      cm.disabled = !k || busy();
      cm.title = busy() ? 'A round is running. Wait for the run to finish' : !k ? 'Nothing to commit' : 'Commit ' + k + ' file' + (k === 1 ? '' : 's') + ' (local only, not pushed)';
    }
    syncCommit();
    cm.addEventListener('click', (e) => {
      e.stopPropagation();
      const k = (p.gitVer && p.gitVer.changed) || 0;
      if (!k || busy()) return;
      const back = mk('div', 'modalBack');
      back.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;z-index:9999';
      const box = mk('div', 'modalBox');
      box.style.cssText = 'background:#14161c;border:1px solid var(--gold-light);border-radius:8px;padding:16px;min-width:360px;max-width:520px;display:flex;flex-direction:column;gap:10px';
      const inp = mk('input'); inp.type = 'text'; inp.maxLength = 120; inp.style.width = '100%';
      inp.value = (p.name + ' ' + ((p.gitVer && p.gitVer.version) || 'N/A') + ': update');
      const msg = mk('div', null, '');
      const ok = mk('button', 'btn', 'Commit'), no = mk('button', 'btn', 'Cancel');
      const btns = mk('div', 'cardRow2'); btns.append(ok, no);
      box.append(mk('div', null, 'Commit ' + k + ' file' + (k === 1 ? '' : 's') + ' in ' + p.name + '? (local only, nothing is pushed)'), inp, msg, btns);
      back.append(box); document.body.append(back);
      inp.focus(); inp.select();
      const close = () => back.remove();
      no.addEventListener('click', close);
      ok.addEventListener('click', async () => {
        ok.disabled = true; msg.textContent = 'Committing...';
        const r = await window.api.ghCommit(p.dir, inp.value);
        if (r && r.gh) { p.gh = r.gh; setSt(r.gh.ahead || 0); syncPush(); }
        const c = await window.api.ghChanged(p.dir);
        if (c && c.ok) setUnc(c.changed);
        syncCommit();
        if (r && r.ok) { close(); window.alert(r.message || 'Committed.'); }
        else { msg.style.whiteSpace = 'pre-wrap'; msg.textContent = (r && (r.error || r.message)) || 'Commit failed.'; ok.disabled = false; }
      });
    });
    ctl.append(cm);
    let gitBusy = false, wasBusy = busy();
    const autoRefresh = async () => {
      if (gitBusy || !row.isConnected) return;
      gitBusy = true;
      try { const c = await window.api.ghChanged(p.dir); if (c && c.ok) { setUnc(c.changed); syncCommit(); } } catch {}
      gitBusy = false;
    };
    const tick = () => {
      if (!row.isConnected) { clearInterval(t1); clearInterval(t2); window.removeEventListener('focus', autoRefresh); return; }
      const b = busy(); syncPush(); syncCommit();
      if (wasBusy && !b) autoRefresh();
      wasBusy = b;
    };
    const t1 = setInterval(autoRefresh, 30000), t2 = setInterval(tick, 3000);
    window.addEventListener('focus', autoRefresh);
    const wrap = mk('div', 'ghWrap');
    ctl.append(...ccIcons(p));
    wrap.append(row, ctl);
    return wrap;
  }
  return { build };
})();
