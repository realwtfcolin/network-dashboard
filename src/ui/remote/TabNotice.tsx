// V1.4.3-1: web-only in-tab finished-run notice. While the tab is hidden, a run end sets the tab title to
// "(1) Network Dashboard: <project> finished" (or "needs you"); it is put back when the tab is shown again.
// An optional short beep (Web Audio, no sound file, off by default; the choice is kept in localStorage) has a toggle in the header.
// Nothing happens in the Electron window.
import { useState } from 'react';
import { isRemote } from '../api';

const KEY = 'nd-web-beep';
const BASE = 'Network Dashboard';
let restore: string | null = null;
let wired = false;

function onShown() {
  if (document.hidden || restore === null) return;
  document.title = restore; restore = null;
}

/** Called when a run ends. `needs` = the result needs Colin. Does nothing outside the web page or while the tab is visible. */
export function tabNotice(project: string, needs: boolean) {
  if (!isRemote || typeof document === 'undefined') return;
  if (!wired) { wired = true; document.addEventListener('visibilitychange', onShown); window.addEventListener('focus', onShown); }
  if (!document.hidden) return;
  if (restore === null) restore = document.title || BASE;
  document.title = `(1) ${BASE}: ${project} ${needs ? 'needs you' : 'finished'}`;
}

export const beepOn = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

let ctx: AudioContext | null = null;
/** One short soft beep, only when the web toggle is on. */
export function beepIfOn() {
  if (!isRemote || !beepOn()) return;
  try {
    ctx = ctx || new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.type = 'sine'; o.frequency.value = 523.25;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.45);
  } catch { /* no audio available */ }
}

/** Header toggle for the beep (web only). Turning it on plays the beep once so the browser allows sound. */
export function BeepToggle() {
  const [on, setOn] = useState(beepOn());
  if (!isRemote) return null;
  const flip = () => {
    const next = !on;
    try { localStorage.setItem(KEY, next ? '1' : '0'); } catch { /* ignore */ }
    setOn(next);
    if (next) beepIfOn();
  };
  return (
    <button type="button" className="btn" role="switch" aria-checked={on} onClick={flip}
      title="Play a short beep when a run finishes while this tab is open (off by default)">
      Beep: {on ? 'on' : 'off'}
    </button>
  );
}
