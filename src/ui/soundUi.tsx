// V1.5.26: the sound switches. SoundMute = quick mute in the top bar; SoundSetup = Setup card (switches, volumes, play all).
import { useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { Glass } from './components/Glass';
import { playAll, setSoundSettings, useSoundSettings } from './sound';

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

export function SoundSetup() {
  const s = useSoundSettings();
  const [now, setNow] = useState<string | null>(null);
  const pct = (v: number) => Math.round(v * 100);
  return (
    <Glass className="p-6">
      <h2 className="text-[17px] font-semibold">Sounds</h2>
      <p className="mt-2 text-[13px] text-muted">Soft sounds for clicks, hovers, pop-ups and finished runs. Reduce motion does not mute them.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Switch on={s.on} label="Sounds" onChange={(on) => setSoundSettings({ on })} />
        <label className="flex items-center gap-2 text-[13px]">Volume
          <input type="range" min={0} max={100} value={pct(s.volume)} aria-label="Sound volume" onChange={(e) => setSoundSettings({ volume: Number(e.target.value) / 100 })} />
          <span className="w-9 text-muted">{pct(s.volume)}%</span>
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Switch on={s.hover} label="Hover sounds" onChange={(hover) => setSoundSettings({ hover })} />
        <label className="flex items-center gap-2 text-[13px]">Hover volume
          <input type="range" min={0} max={100} value={pct(s.hoverVolume)} aria-label="Hover sound volume" onChange={(e) => setSoundSettings({ hoverVolume: Number(e.target.value) / 100 })} />
          <span className="w-9 text-muted">{pct(s.hoverVolume)}%</span>
        </label>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button type="button" className="btn" data-sound="none" disabled={now !== null} onClick={() => playAll(setNow)}>Play all sounds</button>
        <span className="text-[13px] text-muted" aria-live="polite">{now ?? ''}</span>
      </div>
    </Glass>
  );
}
