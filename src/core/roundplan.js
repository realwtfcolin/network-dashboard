'use strict';
// V1.5.44-2: queue fallback for a project whose TWEAKS.md has a `## Round plan` table and no `## V1.x.y` sections.
// Read-only: returns [{ id, open }] in table order (R1, R2, ...). Nothing is written.
function planRounds(text) {
  const t = String(text || '');
  if (/^##\s+V\d+\.\d+\.\d+/m.test(t) || usedVRounds(t)) return [];
  const at = t.search(/^#{1,3}\s+Round plan\b/im);
  if (at < 0) return [];
  const rows = [];
  for (const line of t.slice(at).split(/\r?\n/).slice(1)) {
    if (/^#{1,3}\s/.test(line)) break;
    const m = /^\|\s*\**(R\d+)\**\s*\|/i.exec(line);
    if (m && !rows.some((r) => r.id === m[1].toUpperCase())) rows.push({ id: m[1].toUpperCase(), open: openOf(t, m[1].toUpperCase()) });
  }
  return rows.filter((r) => r.open > 0);
}

// V1.5.146-1: once every finished V section is archived none is left, but the old table must stay dead.
function usedVRounds(t) {
  if (/^\*\*CURRENT ROUND:\s*none\b/im.test(t)) return true;
  const at = t.search(/^##\s+Done\b/im);
  return at >= 0 && /^\s*[-*]?\s*(?:\[x\]\s*)?\*\*V\d+\.\d+\.\d+-\d+/im.test(t.slice(at));
}

// Open item count of round `id`. A round whose `## Rn` section exists but holds no open item (a stub like
// "_(R1-1 moved to Done.)_", items marked Done, or ids in the live `## Done`) is finished: it is not queued.
// A round with no section at all keeps 1 (planned, not written yet).
function openOf(t, id) {
  const head = new RegExp('^##\\s+' + id + '\\b[^\\n]*\\n', 'im').exec(t);
  if (!head) return 1;
  const rest = t.slice(head.index + head[0].length), end = rest.search(/^##\s/m);
  const sec = end < 0 ? rest : rest.slice(0, end);
  const done = new Set();
  const dm = /^##\s+Done\b[^\n]*\n([\s\S]*)$/im.exec(t);
  if (dm) for (const x of dm[1].matchAll(/\*\*(R\d+-\d+)\b/g)) done.add(x[1].toUpperCase());
  let n = 0;
  for (const line of sec.split(/\r?\n/)) {
    const m = /^\*\*(R\d+-\d+)\b/i.exec(line);
    if (m && !done.has(m[1].toUpperCase()) && !/\bDone: see Done|\(DONE[,)]|\bDone\.? \(see Done\)/i.test(line)) n++;
  }
  return n;
}

function selfTest() {
  const f = [];
  const sample = '**CURRENT ROUND: R1**\n\n## Round plan\n\n| Round | What |\n|---|---|\n| R1 | First |\n| R2 | Second |\n\n## Notes\n| R9 | no |\n';
  const r = planRounds(sample);
  if (r.length !== 2 || r[0].id !== 'R1' || r[1].id !== 'R2') f.push('a Round-plan-only TWEAKS must list R1 then R2');
  const fin = planRounds('## Round plan\n| R1 | A |\n| R2 | B |\n| R3 | C |\n\n## R1: A\n_(R1-1 moved to Done.)_\n\n## R2: B\n**R2-1. x.** Done: see Done.\n\n## R3: C\n**R3-1. y.** Pending. Done when: ok.\n\n## Done\n- **R9-1** x\n');
  if (fin.length !== 1 || fin[0].id !== 'R3') f.push('a round with an empty stub or only done items must not be queued');
  if (planRounds('## V1.2.3: x\n- a').length) f.push('a file with V1.x.y sections must keep the normal reader');
  const table = '## Round plan\n| R1 | A |\n| R2 | B |\n';
  if (planRounds(table + '\n## Done\n- **V1.2.3-1** x\n').length) f.push('V ids under Done must turn the Round-plan fallback off');
  if (planRounds('**CURRENT ROUND: none**\n\n' + table).length) f.push('CURRENT ROUND: none must turn the Round-plan fallback off');
  if (planRounds('# nothing here').length) f.push('a project with no rounds must give an empty list');
  return f;
}

module.exports = { planRounds, selfTest };
