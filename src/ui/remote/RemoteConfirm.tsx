// V1.4.1: the confirm pop-up for changes made from a browser. The web transport (src/ui/transport.ts) asks it before it sends
// any change that the page has not already confirmed itself. Same Modal and buttons as the window's confirms; renders nothing
// in the Electron window. One plain sentence, a Confirm and a Cancel (44 px touch targets come from the Button on phones).
import { useEffect, useRef, useState } from 'react';
import { isRemote } from '../api';
import { setConfirmer } from '../transport';
import { Button } from '../components/Button';
import { Modal, originOf, type Origin } from '../components/Modal';

interface Ask { title: string; text: string; ok: string; done: (v: boolean) => void; from: Origin | null }

export function RemoteConfirm() {
  const [ask, setAsk] = useState<Ask | null>(null);
  const cur = useRef<Ask | null>(null);
  cur.current = ask;
  useEffect(() => {
    if (!isRemote) return undefined;
    setConfirmer((title, text, ok) => new Promise<boolean>((done) => {
      cur.current?.done(false);   // a new question replaces an unanswered one
      setAsk({ title, text, ok, done, from: originOf(document.activeElement) });
    }));
    return () => setConfirmer(null);
  }, []);
  if (!isRemote) return null;
  const close = (v: boolean) => { if (ask) ask.done(v); setAsk(null); };
  return (
    <Modal open={!!ask} onClose={() => close(false)} title={ask?.title} width={420} from={ask?.from}>
      <p className="g-confirm">{ask?.text}</p>
      <div className="flex justify-end gap-2">
        <Button autoFocus onClick={() => close(false)}>Cancel</Button>
        <Button variant="primary" onClick={() => close(true)}>{ask?.ok}</Button>
      </div>
    </Modal>
  );
}
