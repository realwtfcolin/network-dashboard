// Frame-time probe (Electron side), started by scripts/ui-perf.mjs. Uses the app's own read-only --ui-check mode (read-only IPC,
// throw-away userData) in a VISIBLE window, so the GPU composites as in daily use. It never starts a run.
const path = require('path');
const root = path.join(__dirname, '..');
const { app, BrowserWindow, screen } = require('electron');
process.argv.push('--ui-check');
const U = require(path.join(root, 'src', 'main-uicheck'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (k, v) => process.stdout.write(`PERF ${k} ${JSON.stringify(v)}\n`);
U.start = async () => {
  const win = new BrowserWindow({ width: 1400, height: 850, show: true, backgroundColor: '#14121c',
    webPreferences: { preload: path.join(root, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
  const wc = win.webContents, js = (c) => wc.executeJavaScript(c, true);
  try {
    say('display', { hz: screen.getPrimaryDisplay().displayFrequency, scale: screen.getPrimaryDisplay().scaleFactor });
    await win.loadFile(path.join(root, 'dist-ui', 'index.html'));
    await sleep(3000);
    await js("(()=>{const b=[...document.querySelectorAll('[role=dialog] button')].find(x=>/^later$/i.test(x.textContent.trim()));if(b)b.click()})()");
    wc.debugger.attach();
    await wc.debugger.sendCommand('Performance.enable');
    const metrics = async () => Object.fromEntries((await wc.debugger.sendCommand('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    // fps and frame times (ms), then main-thread milliseconds spent per second and layouts per second
    const measure = async (label, act) => {
      // one counting loop at a time: each measure has its own generation, so an older loop stops itself
      await js('window.__f=[];window.__g=(window.__g||0)+1;(()=>{const g=window.__g;let l=performance.now();const t=n=>{if(g!==window.__g)return;window.__f.push(n-l);l=n;requestAnimationFrame(t)};requestAnimationFrame(t)})()');
      const a = await metrics(), t0 = Date.now();
      await act();
      const s = (Date.now() - t0) / 1000, b = await metrics();
      const f = (await js('window.__g++;window.__f.slice(1)')).sort((x, y) => x - y);
      const d = (k) => Math.round(((b[k] - a[k]) * 1000) / s);
      say(label, { fps: +(f.length / s).toFixed(1), p50: +f[f.length >> 1].toFixed(1), p95: +f[Math.floor(f.length * 0.95)].toFixed(1), worst: Math.round(f[f.length - 1]),
        task: d('TaskDuration'), script: d('ScriptDuration'), layout: d('LayoutDuration'), style: d('RecalcStyleDuration'), layouts: Math.round((b.LayoutCount - a.LayoutCount) / s) });
    };
    const drag = async (x, y) => {
      wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      for (let i = 0; i < 360; i++) { wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x + 140 * Math.sin(i / 25)), y: Math.round(y + 90 * Math.sin(i / 17)), button: 'left', modifiers: ['leftButtonDown'] }); await sleep(8); }
      wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
    };
    const resize = async () => { for (let i = 0; i < 180; i++) { win.setSize(1250 + Math.round(150 * Math.sin(i / 15)), 800 + Math.round(60 * Math.sin(i / 11))); await sleep(16); } win.setSize(1400, 850); };
    for (const view of ['Graph', 'Roles']) {
      await js(`document.querySelector('nav[aria-label=Main] button[aria-label^="${view}"]').click()`);
      await sleep(3500);
      win.focus();
      say(view + ' info', await js("({glass:document.querySelectorAll('.glass').length,animations:document.getAnimations().filter(a=>a.playState==='running').map(a=>a.animationName||a.transitionProperty),running:!!document.querySelector('.is-running,.gnode.working'),reduce:document.body.classList.contains('reduce')})"));
      await measure(view + ' idle', () => sleep(3000));
      const sel = view === 'Graph' ? '.g-stage' : '.br-3d canvas:not(.br-gl)';
      const pt = await js(`(()=>{const e=document.querySelector('${sel}'),r=e.getBoundingClientRect();for(const fy of [.6,.5,.7,.4,.8])for(const fx of [.5,.4,.6,.3,.7]){const x=r.left+r.width*fx,y=r.top+r.height*fy;if(document.elementFromPoint(x,y)===e)return{x:Math.round(x),y:Math.round(y)}}return null})()`);
      if (pt) await measure(view + ' drag background', () => drag(pt.x, pt.y));
      if (view === 'Graph') {
        const n = await js("(()=>{for(const e of document.querySelectorAll('.gnode')){const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;const h=document.elementFromPoint(x,y);if(h&&e.contains(h))return{x:Math.round(x),y:Math.round(y)}}return null})()");
        if (n) await measure(view + ' drag node', () => drag(n.x, n.y));
      }
      // where the script time goes while resizing: the functions with the most own time (ms per second)
      await wc.debugger.sendCommand('Profiler.enable'); await wc.debugger.sendCommand('Profiler.start');
      await measure(view + ' resize', resize);
      const { profile } = await wc.debugger.sendCommand('Profiler.stop'), self = {};
      const byId = new Map(profile.nodes.map((n) => [n.id, n.callFrame]));
      profile.samples.forEach((id, i) => { const c = byId.get(id), k = `${c.functionName || '(anon)'}:${c.lineNumber}:${c.columnNumber}`; self[k] = (self[k] || 0) + (profile.timeDeltas[i] || 0); });
      const secs = (profile.endTime - profile.startTime) / 1e6;
      say(view + ' resize top', Object.entries(self).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k}=${Math.round(v / 1000 / secs)}`));
      // A canvas cleared and not redrawn before paint flickers. This observer is newer than the app's, so it runs after it.
      if (view === 'Roles') {
        await js("(()=>{const c=document.querySelector('.br-3d canvas:not(.br-gl)');window.__b={seen:0,blank:0};window.__ro=new ResizeObserver(()=>{const d=c.getContext('2d').getImageData(c.width>>1,c.height>>1,1,1).data;window.__b.seen++;if(!d[3])window.__b.blank++});window.__ro.observe(c.parentElement)})()");
        await sleep(300);
        await resize();
        say(view + ' resize blank frames', await js('window.__ro.disconnect();window.__b'));
      }
    }
  } catch (e) { say('error', String((e && e.stack) || e)); }
  app.exit(0);
};
require(path.join(root, 'main.js'));
