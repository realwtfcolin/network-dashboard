// V1.5.26: the one sound layer of the new UI. Web Audio synthesis only (no audio element, no file). Every component asks for a
// sound by name here (see SoundRules.NAMES) and never plays its own audio. One shared AudioContext, created only after the
// first user gesture. The same sound never overlaps itself (the previous one gets a 10 ms fade). Rules: src/core/soundrules.js.
import { useSyncExternalStore } from 'react';
import { SoundRules, type SoundSettings } from './core';

const KEY = 'nd-sound';
const DEFAULTS: SoundSettings = { on: true, volume: 0.3, hover: true, hoverVolume: 0.5 };
let cur: SoundSettings | null = null;
const subs = new Set<() => void>();

function load(): SoundSettings {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (r && typeof r === 'object') return { ...DEFAULTS, ...r };
  } catch { /* none saved */ }
  return { ...DEFAULTS };
}
export const getSoundSettings = (): SoundSettings => (cur ||= load());
export function setSoundSettings(patch: Partial<SoundSettings>) {
  cur = { ...getSoundSettings(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* ignore */ }
  subs.forEach((f) => f());
}
export const useSoundSettings = (): SoundSettings =>
  useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, getSoundSettings);

let ctx: AudioContext | null = null;
let gestured = false;
const active = new Map<string, GainNode>();

/** Play a named sound. Silent before the first gesture, when muted, or when the rules say so. Never throws. */
export function play(name: string, opts?: { force?: boolean }) {
  try {
    const sp = SoundRules.SPEC[name];
    if (!sp || !gestured) return;
    const s = getSoundSettings();
    const g = opts?.force ? SoundRules.gainFor(name, s, true) : SoundRules.gainFor(name, s, document.hasFocus());
    if (g <= 0) return;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx ||= new AC();
    if (ctx.state === 'suspended') void ctx.resume();
    const c = ctx, t = c.currentTime;
    const prev = active.get(name);
    if (prev) { prev.gain.cancelScheduledValues(t); prev.gain.setValueAtTime(prev.gain.value, t); prev.gain.linearRampToValueAtTime(0, t + 0.01); }
    const out = c.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(Math.max(g * 0.5, 0.0002), t + 0.008);
    out.gain.exponentialRampToValueAtTime(0.0001, t + sp.d);
    out.connect(c.destination);
    active.set(name, out);
    const note = (f0: number, f1: number, at: number) => {
      const o = c.createOscillator();
      o.type = sp.t; o.frequency.setValueAtTime(f0, t + at); o.frequency.exponentialRampToValueAtTime(f1, t + at + sp.d * 0.8);
      o.connect(out); o.start(t + at); o.stop(t + at + sp.d + 0.02);
      o.onended = () => { o.disconnect(); if (active.get(name) === out) { active.delete(name); out.disconnect(); } };
    };
    note(sp.f, sp.to, 0);
    if (sp.f2) note(sp.f2, sp.f2, sp.at || 0.05);
  } catch { /* no audio available */ }
}

const gate = SoundRules.hoverGate();
let held = false, repeating = false, installed = false;

/** One delegated listener set for the whole window (called once from main.tsx). */
export function installSound() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const mark = () => { gestured = true; };
  const o = { capture: true } as const;
  document.addEventListener('pointerdown', () => { mark(); held = true; }, o);
  document.addEventListener('pointerup', () => { held = false; }, o);
  document.addEventListener('pointercancel', () => { held = false; }, o);
  document.addEventListener('keydown', (e) => { mark(); repeating = e.repeat; }, o);
  document.addEventListener('keyup', () => { repeating = false; }, o);
  document.addEventListener('touchstart', mark, { capture: true, passive: true });
  const target = (e: Event) => (e.target instanceof Element ? e.target.closest(SoundRules.SELECTOR) : null);
  document.addEventListener('pointerenter', (e) => {
    const el = target(e);
    const name = el && SoundRules.soundFor(el, 'hover');
    if (!el || !name) return;
    if (!gate(el, performance.now(), held || (e as PointerEvent).pointerType === 'touch' || repeating)) return;
    play('hover');
  }, o);
  document.addEventListener('click', (e) => {
    if (repeating) return;
    const el = target(e);
    const name = el && SoundRules.soundFor(el, 'click');
    if (name) play(name);
  }, o);
}

/** Plays every sound in turn (Setup "Play all sounds"); `onName` shows which one is playing. */
export function playAll(onName: (n: string | null) => void) {
  gestured = true;
  SoundRules.NAMES.forEach((n, i) => setTimeout(() => { onName(n); play(n, { force: true }); }, i * 650));
  setTimeout(() => onName(null), SoundRules.NAMES.length * 650);
}
