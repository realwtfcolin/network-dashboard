'use strict';
// V1.5.77: who owns each queued round. Pure: rows in, rows out (no file reads).
// A row gets `builder` (open Builder items) and `owners` (roles of the open non-Builder items, de-duplicated, with their ids in `otherIds`).
function withOwners(rows, builderOf, othersOf) {
  return rows.map((r) => {
    const others = othersOf(r.id) || [];
    const owners = [...new Set(others.map((o) => o.role).filter(Boolean))];
    return { ...r, builder: builderOf(r.id), owners, otherIds: others.map((o) => o.id) };
  });
}
const handedOn = (r) => (r.builder || 0) === 0 && (r.owners || []).length > 0;
const handedLabel = (r) => 'Runs as ' + r.owners.join(', ');
const handedTip = (r) => `No Builder items: ${r.otherIds.join(', ')} run as the ${r.owners.join(', ')}.`;
function selfTest() {
  const f = [];
  const rows = withOwners([{ id: 'V9.1.1' }, { id: 'V9.1.2' }, { id: 'V9.1.3' }],
    (id) => (id === 'V9.1.1' ? 0 : 1), (id) => (id === 'V9.1.1' ? [{ id: 'V9.1.1-1', role: 'Art Director' }] : id === 'V9.1.2' ? [{ id: 'V9.1.2-2', role: 'Art Director' }] : []));
  if (rows[0].builder !== 0 || rows[0].owners.join() !== 'Art Director') f.push('owners of a handed-on round');
  if (!handedOn(rows[0]) || handedLabel(rows[0]) !== 'Runs as Art Director') f.push('handed label');
  if (handedTip(rows[0]) !== 'No Builder items: V9.1.1-1 run as the Art Director.') f.push('tooltip');
  if (handedOn(rows[1]) || handedOn(rows[2])) f.push('mixed or builder-only round is a Builder round');
  return f;
}
module.exports = { withOwners, handedOn, handedLabel, handedTip, selfTest };
