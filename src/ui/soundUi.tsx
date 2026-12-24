// V1.5.26: the sound switches. SoundMute = quick mute in the top bar; SoundSetup = Setup card (switches, volumes, play all).
import { useState } from 'react';
import { ChevronLeft, ChevronRight, Volume2, VolumeX } from 'lucide-react';
import { Glass } from './components/Glass';
import { playAll, setSoundSettings, useSoundSettings } from './sound';
import { useMotionPrefs } from './motionPrefs';

export function SoundMute() {
  const s = useSoundSettings();
  const tip = `Sounds: ${s.on ? 'on' : 'off'}`;
  return (
    <button type="button" className="nav-btn" style={{ width: 34, height: 34, WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      data-tip={tip} title={tip} aria-label={tip} aria-pressed={s.on} data-sound="none"
      onClick={() => setSoundSettings({ on: !s.on })}>
      <span className="relative z-[1]">{s.on ? <Volume2 size={17} strokeWidth={1.7} /> : <VolumeX size={17} strokeWidth={1.7} />}</span>
    </button>
  );
}

function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <button type="button" className="btn" role="switch" aria-checked={on} data-sound="none" onClick={() => onChange(!on)}>
      {label}: {on ? 'on' : 'off'}
    </button>
  );
}

// V1.5.97: volume in steps of 10 (0 to 100): drag the slider, or press the arrow on either side. A value saved between steps moves to the next step.
function VolumeControl({ text, name, value, onChange }: { text: string; name: string; value: number; onChange: (v: number) => void }) {
  const pct = Math.round(value * 100);
  const set = (p: number) => onChange(Math.min(100, Math.max(0, p)) / 100);
  const arrow = (label: string, icon: React.ReactNode, to: number, off: boolean) => (
    <button type="button" className="btn" style={{ padding: 6, lineHeight: 0 }} aria-label={label} title={label} disabled={off} onClick={() => set(to)}>{icon}</button>
  );
  return (
    <div className="flex items-center gap-2 text-[13px]">
      <span>{text}</span>
      {arrow(`Lower ${name} by 10%`, <ChevronLeft size={14} />, Math.ceil(pct / 10) * 10 - 10, pct <= 0)}
      <input type="range" min={0} max={100} step={10} value={pct} aria-label={name} onChange={(e) => set(Number(e.target.value))} />
      {arrow(`Raise ${name} by 10%`, <ChevronRight size={14} />, Math.floor(pct / 10) * 10 + 10, pct >= 100)}
      <span className="w-9 text-muted">{pct}%</span>
    </div>
  );
}

// V1.6.3-1: the Reduce motion switch (was a sidebar button); same saved value, so the earlier choice is kept.
export function MotionSetup() {
  const { reduce, setReduce } = useMotionPrefs();
  return (
    <Glass className="p-6">
      <h2 className="text-[17px] font-semibold">Motion</h2>
      <div className="mt-3 flex flex-wrap items-center gap-3"><Switch on={reduce} label="Reduce motion" onChange={setReduce} /></div>
    </Glass>
  );
}

export function SoundSetup() {
  const s = useSoundSettings();
  const [now, setNow] = useState<string | null>(null);
  return (
    <Glass className="p-6">
      <h2 className="text-[17px] font-semibold">Sounds</h2>
      <p className="mt-2 text-[13px] text-muted">Soft sounds for clicks, hovers, pop-ups and finished runs. Reduce motion does not mute them.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Switch on={s.on} label="Sounds" onChange={(on) => setSoundSettings({ on })} />
        <VolumeControl text="Volume" name="sound volume" value={s.volume} onChange={(volume) => setSoundSettings({ volume })} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Switch on={s.hover} label="Hover sounds" onChange={(hover) => setSoundSettings({ hover })} />
        <VolumeControl text="Hover volume" name="hover sound volume" value={s.hoverVolume} onChange={(hoverVolume) => setSoundSettings({ hoverVolume })} />
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button type="button" className="btn" data-sound="none" disabled={now !== null} onClick={() => playAll(setNow)}>Play all sounds</button>
        <span className="text-[13px] text-muted" aria-live="polite">{now ?? ''}</span>
      </div>
    </Glass>
  );
}
