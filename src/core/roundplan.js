'use strict';
// V1.5.44-2: queue fallback for a project whose TWEAKS.md has a `## Round plan` table and no `## V1.x.y` sections.
// Read-only: returns [{ id, open }] in table order (R1, R2, ...). Nothing is written.
function planRounds(text) {
  const t = String(text || '');
  if (/^##\s+V\d+\.\d+\.\d+/m.test(t)) return [];
  const at = t.search(/^#{1,3}\s+Round plan\b/im);
  if (at < 0) return [];
  const rows = [];
  for (const line of t.slice(at).split(/\r?\n/).slice(1)) {
    if (/^#{1,3}\s/.test(line)) break;
    const m = /^\|\s*\**(R\d+)\**\s*\|/i.exec(line);
    if (m && !rows.some((r) => r.id === m[1].toUpperCase())) rows.push({ id: m[1].toUpperCase(), open: 1 });
  }
  return rows;
}

function selfTest() {
  const f = [];
  const sample = '**CURRENT ROUND: R1**\n\n## Round plan\n\n| Round | What |\n|---|---|\n| R1 | First |\n| R2 | Second |\n\n## Notes\n| R9 | no |\n';
  const r = planRounds(sample);
  if (r.length !== 2 || r[0].id !== 'R1' || r[1].id !== 'R2') f.push('a Round-plan-only TWEAKS must list R1 then R2');
  if (planRounds('## V1.2.3: x\n- a').length) f.push('a file with V1.x.y sections must keep the normal reader');
  if (planRounds('# nothing here').length) f.push('a project with no rounds must give an empty list');
  return f;
}

module.exports = { planRounds, selfTest };
