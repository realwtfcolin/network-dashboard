'use strict';
// V1.5.138-1: THE running state. Cards, run bar, sidebar, graph, Roles & Skills, Overview and status box all read it, so none
// has its own rule. Keys are run keys: a project name, or a task queue's slot key (core/qslots.js).
// Works in Node (selfTest) and the renderer.
(() => {
  const GT = 'General tasks';
  const KEYS = { general: GT, debug: 'General tasks debug', vault: 'General tasks vault' };
  const ROLES = { [GT]: '', [KEYS.debug]: 'Debugger', [KEYS.vault]: 'Vault Librarian' };
  const NODES = { 't:Vault check': KEYS.vault, 't:Debugging tasks': KEYS.debug };   // ui/graph/model.ts TASK_NODES
  const isTask =(key) => Object.prototype.hasOwnProperty.call(ROLES, key);

  /**
   * input: projects (vault:load), mine (runs this window started), autoRuns (main process), taskAuto ({ role: loop } of the task cards),
   * autoOn / autoOff (run bar, until the next reload). Returns { running: keys, has(key), auto(key), node(project) }.
   */
  function runState(input) {
    const all = input.projects || [], mine = new Set(input.mine || []), running = [];
    const add = (k) => { if (k && !running.includes(k)) running.push(k); };
    for (const p of all) if (!p.general && (p.running || mine.has(p.name))) add(p.name);
    const gt = all.find((p) => p.general);
    if (gt) {
      // An app older than the task slots sends no `slots`: only its one `running` flag is known.
      const slots = gt.slots || { general: gt.running }, lanes = gt.laneQueues || [];
      for (const q of Object.keys(KEYS)) if (slots[q] || lanes.includes(q) || mine.has(KEYS[q])) add(KEYS[q]);
    }
    for (const n of mine) add(n);
    const has = (key) => running.includes(key);
    const auto = (key) => {
      if (!has(key) || (input.autoOff && input.autoOff.has(key))) return false;
      return (isTask(key) && !!(input.taskAuto || {})[ROLES[key]]) || (input.autoRuns || []).includes(key) || !!(input.autoOn && input.autoOn.has(key));
    };
    /** A graph node: a project node, the General tasks node, or a task node (Vault check, Debugging tasks: no project). */
    const node = (n) => !!n && has(NODES[n.id] || (n.project && n.project.name));
    return { running, has, auto, node };
  }

  function selfTest() {
    const f = [];
    const gt = (slots, laneQueues) => ({ name: GT, general: true, running: !!(slots && slots.general), slots: { general: false, debug: false, vault: false, ...slots }, laneQueues: laneQueues || [] });
    const P = (running) => ({ name: 'P', running });
    const check = (label, input, want, autos = []) => {
      const s = runState(input);
      if (s.running.join() !== want.join()) f.push(`${label}: running ${s.running.join()} (want ${want.join()})`);
      for (const k of ['P', ...Object.values(KEYS)]) {
        if (s.has(k) !== want.includes(k)) f.push(`${label}: has(${k})`);
        if (s.auto(k) !== autos.includes(k)) f.push(`${label}: auto(${k})`);
      }
      for (const [id, k] of [['p:P', 'P'], ['p:General tasks', KEYS.general], ...Object.entries(NODES)])
        if (s.node({ id, project: NODES[id] ? null : { name: k } }) !== want.includes(k)) f.push(`${label}: graph node ${id}`);
    };
    const kinds = [['project', 'P', ''], ['general', KEYS.general, 'general'], ['debug', KEYS.debug, 'debug'], ['vault', KEYS.vault, 'vault']];
    for (const [kind, key, q] of kinds) {
      const locked = [P(!q), gt(q ? { [q]: true } : {})], quiet = [P(false), gt()];
      check(`${kind}, manual, before the lock is read`, { projects: quiet, mine: new Set([key]) }, [key]);
      check(`${kind}, manual`, { projects: locked, mine: new Set([key]) }, [key]);
      check(`${kind}, started by schedule / Start Debugger / queue`, { projects: locked }, [key]);
      check(`${kind}, Auto`, { projects: locked, autoRuns: q ? [] : [key], taskAuto: q ? { [ROLES[key]]: true } : {} }, [key], [key]);
      check(`${kind}, Auto just switched on`, { projects: locked, autoOn: new Set([key]) }, [key], [key]);
      check(`${kind}, Auto just switched off`, { projects: locked, autoRuns: [key], autoOff: new Set([key]) }, [key]);
      check(`${kind}, app reopened mid-run`, { projects: locked, autoRuns: q ? [] : [key] }, [key], q ? [] : [key]);
      check(`${kind}, ended`, { projects: quiet, autoRuns: [key], taskAuto: { [ROLES[key] || '']: true } }, []);
      if (q) check(`${kind}, own lane`, { projects: [P(false), gt({}, [q])] }, [key]);
    }
    check('two at once: project and Debugging', { projects: [P(true), gt({ debug: true })] }, ['P', KEYS.debug]);
    check('two at once: General and Debugging, one on Auto', { projects: [P(false), gt({ general: true, debug: true })], taskAuto: { Debugger: true } }, [KEYS.general, KEYS.debug], [KEYS.debug]);
    check('an app older than the slots', { projects: [P(false), { name: GT, general: true, running: true }] }, [KEYS.general]);

    // Every surface reads this state (no rule of its own).
    if (typeof require === 'function') {
      const fs = require('fs'), path = require('path'), ui = (...p) => fs.readFileSync(path.join(__dirname, '..', 'ui', ...p), 'utf8');
      const surfaces = { cards: ['views', 'Projects.tsx'], 'run bar': ['components', 'RunDock.tsx'], graph: ['views', 'Graph.tsx'], 'graph pulse': ['graph', 'Stage.tsx'], 'graph detail': ['graph', 'Detail.tsx'], 'Roles & Skills': ['views', 'Roles.tsx'], 'status box': ['graph', 'StatusBox.tsx'], Overview: ['views', 'Overview.tsx'], 'sidebar color': ['projects', 'runColor.ts'] };
      for (const [name, file] of Object.entries(surfaces)) if (!/useRunState|\bRunState\b|runStateOf/.test(ui(...file))) f.push(`${name} (${file.join('/')}) does not read the shared running state`);
      if (!/useRunColor/.test(ui('App.tsx'))) f.push('sidebar: App.tsx does not read the shared run color');
      if (!/useRestartNeeded/.test(ui('App.tsx'))) f.push('App.tsx: the "Restart to update" banner is missing');
      if (!/!mainChanged/.test(ui('refresh.ts'))) f.push('refresh.ts must not only reload the UI when the app itself changed');
    }
    return f;
  }

  const R = { runState, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = R;
  else window.RunState = R;
})();
