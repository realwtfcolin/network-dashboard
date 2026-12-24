// V1.3.6: in the remote web app, a missing or wrong token (401) shows a plain message instead of a blank page,
// and a small calm note says which actions stay on the PC. In the Electron window this renders its children only.
import { useEffect, useState, type ReactNode } from 'react';
import { isRemote, onUnauthorized, type SignOutReason } from '../api';

export function RemoteGate({ children }: { children: ReactNode }) {
  const [out, setOut] = useState<SignOutReason | false>(false);
  const [note, setNote] = useState(true);
  useEffect(() => (isRemote ? onUnauthorized((why) => setOut(why)) : undefined), []);
  if (out) {
    return (
      <div className="grid h-full place-items-center p-6">
        <div className="glass max-w-[460px] p-6 text-center">
          <h1 className="text-[17px] font-semibold">Signed out</h1>
          <p className="mt-2 text-[14px] text-muted">
            {out === 'expired' ? 'This link has expired. Make a new one in Settings on the PC.'
              : out === 'idle' ? 'You were signed out after 12 hours without use. Open the link from the dashboard on your PC again.'
                : 'You signed out. Open the link from the dashboard on your PC again.'}
          </p>
        </div>
      </div>
    );
  }
  return (
    <>
      {children}
      {isRemote && note && (
        <button type="button" className="chip" onClick={() => setNote(false)} title="Hide this note"
          style={{ position: 'fixed', left: '50%', top: 'calc(10px + env(safe-area-inset-top))', transform: 'translateX(-50%)', zIndex: 50, maxWidth: 'calc(100vw - 24px)', whiteSpace: 'normal' }}>
          Remote view: opening files and folders, full screen and Claude Code stay on the PC.
        </button>
      )}
    </>
  );
}
