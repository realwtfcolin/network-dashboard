// V1.5.161-1: the items of the site picture's right-click menu (pure; used by ui/projects/LiveSiteTile.tsx).
const BUSY_NOTE = 'A run, deploy or site job is going for this project';

// `toggle` marks the one item that starts the offline / online confirm.
function siteMenuItems({ siteState, busy, remote, remoteNote }) {
  const offline = siteState === 'offline';
  const reason = remote ? remoteNote || 'Only on the PC' : busy ? BUSY_NOTE : '';
  const items = [{ head: true, label: offline ? 'Offline' : 'Online' }, { toggle: true, label: offline ? 'Put online' : 'Take offline', disabled: !!reason }];
  if (reason) items.push({ head: true, label: reason });
  return items;
}

function selfTest() {
  const f = [];
  const of = (o) => siteMenuItems(o).map((i) => `${i.head ? '#' : ''}${i.label}${i.disabled ? ' (off)' : ''}`).join(' | ');
  const check = (what, got, want) => { if (got !== want) f.push(`${what}: ${got}`); };
  check('online', of({ siteState: 'live' }), '#Online | Take offline');
  check('offline', of({ siteState: 'offline' }), '#Offline | Put online');
  check('busy', of({ siteState: 'live', busy: true }), `#Online | Take offline (off) | #${BUSY_NOTE}`);
  check('web view', of({ siteState: 'offline', remote: true, remoteNote: 'PC only' }), '#Offline | Put online (off) | #PC only');
  return f;
}

module.exports = { siteMenuItems, selfTest };
