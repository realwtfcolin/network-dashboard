// V1.5.111-4: the dashboard's own time picker (24-hour): hours and minutes to scroll or type, Save and Cancel. It opens in the
// shared Modal (a portal on the page, so the card never clips it; Escape and a click outside cancel). Enter saves.
import { useEffect, useRef, useState } from 'react';
import { Modal } from '../components/Modal';
import { Button } from '../components/Button';

const pad = (n: number) => String(n).padStart(2, '0');

function Column({ label, max, value, onChange, focus }: { label: string; max: number; value: number; onChange: (n: number) => void; focus?: boolean }) {
  const [typed, setTyped] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  useEffect(() => {   // keep the chosen value in the middle of the list (only the list scrolls)
    const box = list.current, item = box?.children[value] as HTMLElement | undefined;
    if (box && item) box.scrollTop = item.offsetTop - (box.clientHeight - item.offsetHeight) / 2;
  }, [value]);
  useEffect(() => { if (focus) input.current?.select(); }, [focus]);
  const step = (by: number) => { setTyped(null); onChange((value + by + max + 1) % (max + 1)); };
  return (
    <div className="tp-col">
      <input ref={input} className="tp-in" inputMode="numeric" maxLength={2} aria-label={label} value={typed ?? pad(value)}
        onFocus={(e) => e.target.select()} onBlur={() => setTyped(null)}
        onChange={(e) => { const t = e.target.value.replace(/\D/g, '').slice(0, 2); setTyped(t); if (t && Number(t) <= max) onChange(Number(t)); }}
        onKeyDown={(e) => { if (e.key === 'ArrowUp') { e.preventDefault(); step(1); } if (e.key === 'ArrowDown') { e.preventDefault(); step(-1); } }} />
      <div ref={list} className="tp-list" role="listbox" aria-label={label}>
        {Array.from({ length: max + 1 }, (_, i) => (
          <button type="button" key={i} role="option" tabIndex={-1} aria-selected={i === value} className={i === value ? 'on' : ''} onClick={() => { setTyped(null); onChange(i); }}>{pad(i)}</button>
        ))}
      </div>
    </div>
  );
}

export function TimePicker({ open, startMin, onSave, onClose }: { open: boolean; startMin: number; onSave: (m: number) => void; onClose: () => void }) {
  const [m, setM] = useState(startMin);
  useEffect(() => { if (open) setM(startMin); }, [open]);   // eslint-disable-line react-hooks/exhaustive-deps
  const save = () => { if (m !== startMin) onSave(m); onClose(); };
  return (
    <Modal open={open} onClose={onClose} title="Start time of the Vault check" width={300}>
      <div className="tp" onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); save(); } }}>
        <Column label="Hours" max={23} value={Math.floor(m / 60)} focus={open} onChange={(h) => setM((x) => h * 60 + (x % 60))} />
        <span className="tp-sep" aria-hidden="true">:</span>
        <Column label="Minutes" max={59} value={m % 60} onChange={(n) => setM((x) => x - (x % 60) + n)} />
      </div>
      <div className="tp-foot"><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></div>
    </Modal>
  );
}
