// V1.5.77: UI side of src/core/queueowner.js (same wording). A round with no Builder item runs as its items' roles.
import type { QueueRow } from '../api';

export const handedOn = (r: QueueRow) => (r.builder ?? 1) === 0 && !!r.owners?.length;
export const handedLabel = (r: QueueRow) => 'Runs as ' + (r.owners || []).join(', ');
export const handedTip = (r: QueueRow) => `No Builder items: ${(r.otherIds || []).join(', ')} run as the ${(r.owners || []).join(', ')}.`;
/** Role chips for a row: the owners of its other-role items, and Builder when it has Builder items. */
export const chipsOf = (r: QueueRow): string[] => [...((r.builder ?? 0) > 0 ? ['Builder'] : []), ...(r.owners || [])];
