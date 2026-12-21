'use strict';
// V1.5.84: "Delete forever" in the Inbox. The ONLY thing in the Inbox that removes a file from disk, and only after Colin clicked OK in the window's "Are you sure?" pop-up.
// What can be deleted: a project's Round Report ("Round Report <date> <time>.md") and its "(raw)" twin, inside that project's notes/Reports folder, nothing else.
// Pure planning here; src/main-inbox.js deletes and logs. A handoff item (a line in Handoffs.md) has no file: it is only hidden forever in the window.
const path = require('path');
const NAME = /^Round Report \d{4}-\d{2}-\d{2} \d{4}( \(raw\))?\.md$/;

/** The base name a report item stands for ("... 2038.md" for both the summary and its raw twin), or '' when the name is not a report. */
function baseOf(file) {
  const n = String(file || '');
  if (/[\\/]|\.\./.test(n) || !NAME.test(n)) return '';
  return n.replace(/ \(raw\)\.md$/, '.md');
}
/** The files one report item may delete: [{ file, full }] (not checked for existence). Empty when the name or folder is not allowed. */
function filesFor(projectDir, file) {
  const base = baseOf(file);
  if (!base || !projectDir) return [];
  const dir = path.resolve(projectDir, 'notes', 'Reports');
  return [base, base.replace(/\.md$/, ' (raw).md')].map((n) => ({ file: n, full: path.resolve(dir, n) })).filter((x) => path.dirname(x.full) === dir);
}
const logLine = (date, project, file, bytes) => `- ${date} | Inbox Delete forever (Colin confirmed) | ${project} | ${file} | ${bytes} bytes`;

function selfTest() {
  const f = [], d = path.resolve('/tmp/proj');
  const a = filesFor(d, 'Round Report 2026-12-20 2038.md');
  if (a.length !== 2 || a[0].file !== 'Round Report 2026-12-20 2038.md' || a[1].file !== 'Round Report 2026-12-20 2038 (raw).md' || !a.every((x) => path.dirname(x.full) === path.join(d, 'notes', 'Reports'))) f.push('a report and its raw twin, inside notes/Reports: ' + JSON.stringify(a));
  if (filesFor(d, 'Round Report 2026-12-20 2038 (raw).md').length !== 2) f.push('the raw name gives the same pair');
  for (const bad of ['../x.md', 'a/b.md', 'TWEAKS.md', 'Round Report.md', 'Round Report 2026-12-20 2038.txt', 'Round Report 2026-12-20 2038.md\\..\\x', '', null, 'Home.md', 'notes/Reports/Round Report 2026-12-20 2038.md']) if (filesFor(d, bad).length) f.push('must refuse ' + JSON.stringify(bad));
  if (filesFor('', 'Round Report 2026-12-20 2038.md').length) f.push('no project folder, nothing');
  if (!/Colin confirmed/.test(logLine('2026-12-21', 'P', 'x.md', 5))) f.push('the log line says Colin confirmed');
  return f;
}

module.exports = { baseOf, filesFor, logLine, selfTest };
