'use strict';
// V1.3.17: nightly UI check, Electron side. Started only by `electron . --ui-check --out=<json> --shots=<dir>` (see
// Claude/Automation/ui-check.mjs). A HIDDEN window loads dist-ui with the real vault; only read-only IPC channels are
// answered (src/core/uicheck.js mayCall); every other call is refused and recorded. It never touches lock, stop or
// pause files, never starts a run, and uses a throw-away userData folder so the real settings stay untouched.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const U = require('./core/uicheck');

const arg = (k) => { const a = process.argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : ''; };
const OUT = arg('out'), SHOTS = arg('shots');
// 2026-12-20: optional window size for the smoke test (scripts/ui-smoke.mjs): --size=1366x768; default is the nightly check's 1400x850.
const SIZE = (/^(\d{3,4})x(\d{3,4})$/.exec(arg('size')) || [0, '1400', '850']).slice(1, 3).map(Number);
const refused = [];

/** Install before any handler is registered: changing channels answer null and are recorded; `send` channels are dropped. */
function guard(ipcMain) {
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (ch, fn) => handle(ch, (e, ...a) => {
    if (U.mayCall(ch)) return fn(e, ...a);
    refused.push(ch);
    return null;
  });
  ipcMain.on = () => ipcMain;
  app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'nd-ui-check-')));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const q = (s) => JSON.stringify(s);

async function start(vault) {
  const result = { started: false, results: [], refused, shots: {} };
  const finish = (code) => {
    try { if (OUT) fs.writeFileSync(OUT, JSON.stringify(result), 'utf8'); } catch {}
    app.exit(code);
  };
  const guardTimer = setTimeout(() => { result.fatal = 'timed out after 4 minutes'; finish(1); }, 240000);
  try {
    if (vault) {
      const A = require('./core/vault').paths(vault).AUTOMATION;
      const ents = fs.readdirSync(A).map((n) => { try { return { name: n, mtimeMs: fs.statSync(path.join(A, n)).mtimeMs }; } catch { return { name: n, mtimeMs: 0 }; } });
      const why = U.skipReason(ents);
      if (why) { result.skipped = why; clearTimeout(guardTimer); return finish(3); }
    }
    const index = path.join(__dirname, '..', 'dist-ui', 'index.html');
    if (!fs.existsSync(index)) { result.fatal = 'dist-ui is not built (run npm run ui:build)'; clearTimeout(guardTimer); return finish(1); }
    const win = new BrowserWindow({
      width: SIZE[0], height: SIZE[1], show: false, backgroundColor: '#14121c',
      webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, offscreen: true },   // V1.5.61: offscreen so the switch animations really run (a hidden window never painted them: views stayed at opacity 0)
    });
    const wc = win.webContents;
    let errors = [];
    wc.on('console-message', (e, level, message) => {
      const lvl = e && e.level !== undefined ? e.level : level, msg = e && e.message !== undefined ? e.message : message;
      if (lvl === 'error' || lvl === 3) errors.push(String(msg).split('\n')[0].slice(0, 200));
    });
    wc.on('render-process-gone', (_e, d) => errors.push('the page crashed: ' + (d && d.reason)));
    wc.on('did-fail-load', (_e, code, desc) => errors.push('page did not load: ' + desc + ' (' + code + ')'));
    await win.loadFile(index);
    await sleep(2500);
    const js = (code) => wc.executeJavaScript(code, true);
    result.started = !!(await js('!!document.querySelector("nav[aria-label=Main]")'));
    if (!result.started) { result.fatal = 'the window opened but the sidebar never appeared'; clearTimeout(guardTimer); return finish(1); }
    if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
    for (const view of U.VIEWS) {
      errors = [];
      const r = { view, ok: true, errors: [], clicked: 0, failed: [] };
      try {
        const found = await js(`(()=>{const b=document.querySelector('nav[aria-label=Main] button[aria-label^=${q(view)}]');if(!b)return false;b.click();return true;})()`);
        if (!found) { r.ok = false; r.errors.push('sidebar button not found'); }
        else {
          await sleep(1800);
          const probe = () => js(`(()=>{const m=document.querySelector('main section');return {mounted:!!m,boundary:!!document.querySelector('main [role=alert]'),text:m?m.innerText.trim().length:0,kids:m?m.querySelectorAll('*').length:0};})()`);
          const p = await probe();
          if (!p.mounted) { r.ok = false; r.errors.push('view did not mount'); }
          else if (p.boundary) { r.ok = false; r.errors.push('error card shown'); }
          else if (!p.text && p.kids < 5) { r.ok = false; r.errors.push('view is empty'); }
          if (r.ok) {
            const n = Math.min(40, await js('document.querySelectorAll("main [data-qa=safe]").length'));
            for (let i = 0; i < n; i++) {
              const label = await js(`(()=>{const e=document.querySelectorAll("main [data-qa=safe]")[${i}];if(!e)return null;const l=(e.getAttribute("aria-label")||e.innerText||e.placeholder||e.tagName).trim().slice(0,30);
                if(e.tagName==="INPUT"||e.tagName==="TEXTAREA"){const s=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),"value").set;s.call(e,"a");e.dispatchEvent(new Event("input",{bubbles:true}));s.call(e,"");e.dispatchEvent(new Event("input",{bubbles:true}));}else e.click();return l;})()`);
              if (label === null) continue;
              await sleep(350);
              const after = await probe();
              r.clicked++;
              if (!after.mounted || after.boundary) { r.failed.push(label); r.ok = false; r.errors.push(`"${label}" broke the view`); }
            }
          }
        }
      } catch (e) { r.ok = false; r.errors.push('check error: ' + String(e && e.message || e).slice(0, 160)); }
      for (const e of errors) { r.ok = false; r.errors.push(e); }
      // V1.5.61: the picture must show THIS view. A safe click can navigate away (a card link), so the heading is checked first and
      // the sidebar button pressed again when it differs; if it still differs the view is reported, never photographed as another one.
      if (SHOTS) {
        try {
          const head = () => js('(document.querySelector("main h1")||{}).innerText||""');
          // the previous view must have left (the switch animation waits for it): exactly one view section, then a short settle
          for (let i = 0; i < 20 && (await js('document.querySelectorAll("main section").length')) > 1; i++) await sleep(500);
          await sleep(400);
          r.dom = await js('(()=>{const m=document.querySelector("main section");const cs=m?getComputedStyle(m):null;return {sections:document.querySelectorAll("main section").length,opacity:cs?cs.opacity:null,text:m?m.innerText.trim().length:0,kids:m?m.querySelectorAll("*").length:0,h:m?m.getBoundingClientRect().height:0,alert:!!document.querySelector("main [role=alert]")};})()');
          if ((await head()) !== view) {
            await js(`(()=>{const b=document.querySelector('nav[aria-label=Main] button[aria-label^=${q(view)}]');if(b)b.click();})()`);
            await sleep(1800);
            if ((await head()) !== view) { r.ok = false; r.errors.push('the window showed "' + (await head()) + '" instead of this view'); }
          }
        } catch {}
        // V1.5.83: the start-up "Something is waiting for you" dialog covers the screen when anything needs Colin: press Later on it (a screen-only click) so the view itself is photographed
        try { await js("(()=>{const b=[...document.querySelectorAll('[role=dialog] button')].find((x)=>/^later$/i.test((x.textContent||'').trim()));if(b)b.click();})()"); await sleep(500); } catch {}
        try { const img = await wc.capturePage(); const f = view.replace(/[^A-Za-z]+/g, '-') + '.png'; fs.writeFileSync(path.join(SHOTS, f), img.toPNG()); result.shots[view] = f; } catch {}
        // V1.5.81: a second Projects shot with every card folded (the chevrons only change this window's own screen state), then unfold again
        if (view === 'Projects') { try { await js("document.querySelectorAll('.pcard-fold').forEach((b)=>b.click())"); await sleep(900); const img2 = await wc.capturePage(); fs.writeFileSync(path.join(SHOTS, 'Projects-folded.png'), img2.toPNG()); result.shots['Projects (folded)'] = 'Projects-folded.png'; await js("document.querySelectorAll('.pcard-fold').forEach((b)=>b.click())"); await sleep(500); } catch {} }
      }
      result.results.push(r);
    }
    if (refused.length) result.ok = false;
    clearTimeout(guardTimer);
    finish(result.results.every((r) => r.ok) && !refused.length ? 0 : 1);
  } catch (e) {
    result.fatal = String(e && e.message || e).slice(0, 300);
    clearTimeout(guardTimer);
    finish(1);
  }
}

module.exports = { guard, start };
