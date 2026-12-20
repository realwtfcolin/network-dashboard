// V1.5.26: pure rules of the interaction sounds (no audio here, so it self-tests in plain Node). src/ui/sound.ts plays them.
// Sounds are short (< 120 ms), soft and low; every name below is the only way a component asks for a sound.
(function (root) {
  // f = start Hz, to = end Hz (glide), d = seconds, g = peak gain before the user volume, t = oscillator type, at = start offset of a 2nd note
  const SPEC = {
    hover:        { f: 420, to: 460, d: 0.035, g: 0.35, t: 'sine' },
    click:        { f: 330, to: 250, d: 0.06, g: 0.9, t: 'sine' },
    'toggle-on':  { f: 300, to: 420, d: 0.08, g: 0.8, t: 'sine' },
    'toggle-off': { f: 420, to: 290, d: 0.08, g: 0.8, t: 'sine' },
    open:         { f: 260, to: 380, d: 0.1, g: 0.8, t: 'sine' },
    close:        { f: 380, to: 250, d: 0.09, g: 0.8, t: 'sine' },
    success:      { f: 392, to: 523, d: 0.11, g: 0.9, t: 'sine' },
    attention:    { f: 349, to: 349, d: 0.11, g: 0.9, t: 'triangle', f2: 440, at: 0.05 },
    error:        { f: 220, to: 175, d: 0.11, g: 0.9, t: 'triangle' },
    'run-start':  { f: 294, to: 440, d: 0.11, g: 0.85, t: 'sine' },
    'run-end':    { f: 440, to: 330, d: 0.11, g: 0.85, t: 'sine', f2: 523, at: 0.05 },
  };
  const NAMES = Object.keys(SPEC);
  const ALWAYS = ['attention', 'run-end'];   // still played when the window is not focused
  const HOVER_GAP_MS = 400, HOVER_PER_SEC = 8;
  const SELECTOR = 'button, [role=button], [role=radio], a[href], select, summary, .nav-btn, .gnode';

  /** The sound an element asks for (`data-sound`), or null when it is silent (opted out, disabled or aria-disabled). */
  function soundFor(el, fallback) {
    if (!el || typeof el.getAttribute !== 'function') return null;
    const own = el.getAttribute('data-sound');
    if (own === 'none') return null;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return null;
    return own && SPEC[own] ? own : fallback;
  }

  /** Hover throttle: once per element per 400 ms, 8 per second overall. `blocked` = pointer held, touch or key repeat. */
  function hoverGate() {
    const last = new Map(); let stamps = [];
    return function allow(key, now, blocked) {
      if (blocked) return false;
      if (last.has(key) && now - last.get(key) < HOVER_GAP_MS) return false;
      stamps = stamps.filter((s) => now - s < 1000);
      if (stamps.length >= HOVER_PER_SEC) return false;
      last.set(key, now); stamps.push(now);
      return true;
    };
  }

  /** Gain to play a sound at (0 = silent). s = { on, volume 0..1, hover, hoverVolume 0..1 }. */
  function gainFor(name, s, focused) {
    const sp = SPEC[name];
    if (!sp || !s || !s.on) return 0;
    if (!focused && ALWAYS.indexOf(name) < 0) return 0;
    if (name === 'hover') return s.hover ? sp.g * clamp(s.volume) * clamp(s.hoverVolume) : 0;
    return sp.g * clamp(s.volume);
  }
  const clamp = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

  function selfTest() {
    const bad = [];
    const eq = (a, b, m) => { if (a !== b) bad.push(`${m}: got ${a}, want ${b}`); };
    for (const n of NAMES) if (!(SPEC[n].d < 0.12 && (SPEC[n].at || 0) + 0.06 < 0.12 + 0.001)) bad.push(`${n} too long`);
    eq(NAMES.length, 11, 'sound count');
    const el = (a, d) => ({ disabled: !!d, getAttribute: (k) => (a[k] === undefined ? null : a[k]) });
    eq(soundFor(el({}), 'click'), 'click', 'default');
    eq(soundFor(el({ 'data-sound': 'none' }), 'click'), null, 'opt out');
    eq(soundFor(el({ 'data-sound': 'open' }), 'click'), 'open', 'pick other');
    eq(soundFor(el({}, true), 'click'), null, 'disabled');
    eq(soundFor(el({ 'aria-disabled': 'true' }), 'click'), null, 'aria-disabled');
    const g = hoverGate();
    eq(g('a', 0, false), true, 'first hover'); eq(g('a', 100, false), false, 'same element within 400');
    eq(g('a', 500, false), true, 'same element after 400'); eq(g('b', 510, true), false, 'held pointer');
    const g2 = hoverGate(); let n = 0;
    for (let i = 0; i < 12; i++) if (g2('e' + i, i * 10, false)) n++;
    eq(n, 8, 'max 8 per second'); eq(g2('z', 1200, false), true, 'allowed again later');
    const s = { on: true, volume: 0.3, hover: true, hoverVolume: 0.5 };
    eq(gainFor('click', { ...s, on: false }, true), 0, 'muted');
    eq(gainFor('hover', { ...s, hover: false }, true), 0, 'hover switch off');
    eq(gainFor('click', s, false), 0, 'unfocused silent'); eq(gainFor('attention', s, false) > 0, true, 'attention unfocused');
    eq(gainFor('run-end', s, false) > 0, true, 'run-end unfocused');
    eq(gainFor('click', { ...s, volume: 0 }, true), 0, 'volume 0'); eq(gainFor('hover', s, true) < gainFor('click', s, true), true, 'hover lower');
    return bad;
  }

  const api = { SPEC, NAMES, SELECTOR, soundFor, hoverGate, gainFor, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SoundRules = api;
})(typeof window !== 'undefined' ? window : globalThis);
