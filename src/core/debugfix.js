'use strict';
// V1.2.59-3: "Fix with Debugger". A Round Report whose Result is NEEDS YOU, FAILED or that has WARN steps can be queued as
// one General task for the Debugger (skill Fix a Report). Pure parts work in Node and in the renderer (window.DebugFix);
// queueDebug() is Node only and writes Tasks.md through the guarded rewrite (tasknote.addTask).
(function () {
  const ROLE = 'Debugger';
  const REPORT_RE = /Round Report (\d{4}-\d{2}-\d{2} \d{4})/;

  // True when the report (full text or just its Result line) asks for a Debugger.
  function wantsDebug(text) {
    const t = String(text || '');
    if (/^###\s+(WARN|FAILED):/m.test(t)) return true;
    const result = ((t.match(/\*\*Result:\*\*\s*(.+)/) || [, t.split('\n')[0]])[1] || '').trim();
    if (/stopped by (colin|you)/i.test(result)) return false;
    return /^\s*(NEEDS YOU|FAILED|WARN)\b/i.test(result) || /\b(NEEDS YOU|FAILED)\b/.test(result);
  }
  // The task line text (Tasks.md); the role goes in the ` | role:` part.
  const taskText = (project, file) => `Fix a Report: run the skill Fix a Report on Projects/${project}/notes/Reports/${String(file).replace(/\.md$/, '')}.md (project ${project})`;
  // A handoff that points at a Round Report: { project, file } or null. projects: names of known projects.
  function reportRef(text, projects) {
    const t = String(text || ''), m = REPORT_RE.exec(t);
    if (!m) return null;
    const p = (projects || []).filter(Boolean).sort((a, b) => b.length - a.length).find((n) => t.includes(n));
    return p ? { project: p, file: `Round Report ${m[1]}.md` } : null;
  }

  // Node only: validates the project and report, then queues one task (no duplicate while open).
  function queueDebug(tasksFile, projectDir, project, file) {
    try {
      const fs = require('fs'), path = require('path');
      if (!require('./reports').isSafeReportName(file)) throw new Error('Bad report file name.');
      if (!fs.existsSync(path.join(projectDir, 'notes', 'Reports', file))) throw new Error('Report not found.');
      return require('./tasknote').addTask(tasksFile, taskText(project, file), ROLE);
    } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  }

  function selfTest() {
    const f = [];
    if (!wantsDebug('**Result:** NEEDS YOU: V1.2.57 parked')) f.push('needs you');
    if (!wantsDebug('**Result:** FAILED at Builder')) f.push('failed');
    if (!wantsDebug('**Result:** OK\n\n### WARN: Builder V1\n2 blocked tool call(s)')) f.push('warn step');
    if (wantsDebug('**Result:** OK\n\n### OK: Builder V1\ndone')) f.push('clean report');
    if (wantsDebug('**Result:** Stopped by you: after the Build step')) f.push('stopped by Colin');
    if (!wantsDebug('WARN') || wantsDebug('OK') || wantsDebug('')) f.push('result-only text');
    const t = taskText('Network Dashboard', 'Round Report 2026-12-18 1107.md');
    if (!/Fix a Report/.test(t) || !t.includes('Projects/Network Dashboard/notes/Reports/Round Report 2026-12-18 1107.md') || /\|/.test(t)) f.push('task text');
    const r = reportRef('Details: see [[notes/Reports/Round Report 2026-12-18 1107]] in Network Dashboard.', ['Network', 'Network Dashboard']);
    if (!r || r.project !== 'Network Dashboard' || r.file !== 'Round Report 2026-12-18 1107.md') f.push('report ref');
    if (reportRef('no report here', ['Network Dashboard']) || reportRef('Round Report 2026-12-18 1107', ['Other'])) f.push('report ref false hit');
    if (typeof module !== 'undefined' && module.exports) {
      const fs = require('fs'), os = require('os'), path = require('path');
      let dir;
      try {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nd-debugfix-'));
        fs.mkdirSync(path.join(dir, 'notes', 'Reports'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'notes', 'Reports', 'Round Report 2026-12-18 1107.md'), '**Result:** FAILED\n');
        const tasks = path.join(dir, 'Tasks.md');
        fs.writeFileSync(tasks, '# Tasks\n\n## New\n\n## Done\n');
        const a = queueDebug(tasks, dir, 'P', 'Round Report 2026-12-18 1107.md'), b = queueDebug(tasks, dir, 'P', 'Round Report 2026-12-18 1107.md');
        const txt = fs.readFileSync(tasks, 'utf8');
        if (!a.ok || !b.duplicate || (txt.match(/\| role: Debugger/g) || []).length !== 1) f.push('queue once for the Debugger');
        if (txt.indexOf('role: Debugger') > txt.indexOf('## Done')) f.push('queued under Done');
        if (queueDebug(tasks, dir, 'P', '../x.md').ok || queueDebug(tasks, dir, 'P', 'Round Report 2026-01-01 0000.md').ok) f.push('bad or missing report accepted');
      } catch (e) { f.push('threw ' + e.message); }
      finally { try { if (dir) fs.rmSync(dir, { recursive: true, force: true }); } catch {} }
    }
    return f;
  }

  const U = { ROLE, wantsDebug, taskText, reportRef, queueDebug, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = U;
  else if (typeof window !== 'undefined') window.DebugFix = U;
})();
