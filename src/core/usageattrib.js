'use strict';
// Names the project on Usage Log points that have none, from the run logs (pure; no file access). A point is given to a
// run only when the reading was taken while that run was going; everything else (chats) stays unnamed.

const MIN = 60e3;
const LINE = /^- (\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d) \| ([^|]*)\|[^|]*\| ([^|]*)\|[^|]*\|[^|]*\| (\d+) \|[^|]*\|[^|]*\|(.*)$/gm;

/** Runs in one `Run Log.md`. `project` '' = the vault's task log: the category comes from the role and the task text. */
function runsFrom(text, project) {
  return [...String(text || '').matchAll(LINE)].map((m) => {
    const [, y, mo, d, h, mi, id, role, mins, rest] = m;
    const start = new Date(+y, +mo - 1, +d, +h, +mi).getTime();
    const task = /Nightly Vault Check/i.test(rest) ? 'Vault check' : /^Debugger\b/i.test(role.trim()) ? 'Debugging tasks' : 'General tasks';
    // V1.5.131-1: only a real round or task id is shown ("Task" alone is not one).
    const ran = /^[VR]\d/.test(id.trim()) ? id.trim() : '';
    return { from: start - MIN, to: start + (+mins + 2) * MIN, project: project || task, vault: !project, id: ran };
  });
}

/** The round or task id of the run a token session started in (same project), else ''. */
function ranFor(session, runs) {
  const same = (r) => (session.project === 'General' ? r.vault : r.project === session.project);
  const run = runs.filter((r) => same(r) && session.start >= r.from && session.start <= r.to).sort((a, b) => b.from - a.from)[0];
  return run ? run.id : '';
}

/** Points with no project and no round label get the project of the run going at their time (the latest started one). */
function nameProjects(points, runs) {
  const sorted = [...runs].sort((a, b) => b.from - a.from);
  return points.map((p) => {
    if (p.project || p.label) return p;
    const run = sorted.find((r) => p.t >= r.from && p.t <= r.to);
    return run ? { ...p, project: run.project } : p;
  });
}

function selfTest() {
  const f = [];
  const line = (time, role, mins, text) => `- 2026-12-20 ${time} | Task | OK | ${role} | sonnet | low | ${mins} | $0.10 | n/a | ${text}`;
  const runs = [
    ...runsFrom([line('10:00', 'Debugger', 5, 'Fix'), line('11:00', 'Vault Librarian', 2, 'run the skill Nightly Vault Check')].join('\r\n'), ''),
    ...runsFrom('- 2026-12-20 12:00 | V1.0.0 | OK | Builder | sonnet | medium | 3 | $1.00 | 2 | done', 'App'),
  ];
  const at = (h, m, extra) => ({ t: new Date(2026, 11, 20, h, m).getTime(), label: '', project: '', ...extra });
  const got = nameProjects([at(10, 4), at(11, 1), at(12, 5), at(13, 0), at(10, 1, { project: 'Kept' })], runs).map((p) => p.project).join();
  if (got !== 'Debugging tasks,Vault check,App,,Kept') f.push('usageattrib: ' + got);
  const ran = [{ project: 'App', start: at(12, 1).t }, { project: 'General', start: at(10, 1).t }, { project: 'App', start: at(13, 0).t }]
    .map((s) => ranFor(s, runs)).join();
  if (ran !== 'V1.0.0,,') f.push('usageattrib ranFor: ' + ran);
  return f;
}

module.exports = { runsFrom, nameProjects, ranFor, selfTest };
