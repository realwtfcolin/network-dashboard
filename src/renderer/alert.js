'use strict';
// Run-finished sound: follows p.running from the vault data, so it also works for runs started elsewhere.
const RunAlert = (() => {
  let prev = null; // Map project -> running on previous load
  const dry = new Set();
  let opts = { sound: true, volume: 60 };
  let ctx = null;

  function tone(freq, start, dur, vol) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = freq;
    const peak = 0.14 * vol, t = ctx.currentTime + start;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + 0.08); // slow soft attack, no sharp ding
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ctx.destination);
    o.start(t); o.stop(t + dur + 0.05);
  }
  function play(ok, force) {
    if (!force && !opts.sound) return;
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === 'suspended') ctx.resume();
      const vol = Math.max(0, Math.min(100, opts.volume)) / 100;
      if (ok) { tone(392, 0, 0.7, vol); tone(523.25, 0.22, 0.9, vol); } // soft low two-note chime
      else { tone(247, 0, 0.6, vol); tone(185, 0.3, 0.8, vol); } // softer, lower
    } catch (e) { /* no audio available */ }
  }

  function markDry(project, isDry) { if (isDry) dry.add(project); else dry.delete(project); }

  function update(data) {
    if (data.alert) opts = { sound: data.alert.sound !== false, volume: Number.isFinite(data.alert.volume) ? data.alert.volume : 60 };
    const now = new Map(data.projects.map((p) => [p.name, !!p.running]));
    if (prev) {
      for (const p of data.projects) {
        if (!prev.get(p.name) || p.running) continue;
        if (dry.delete(p.name)) continue;
        const res = (p.lastReportInfo && p.lastReportInfo.result) || '';
        // General tasks have no Round Report: a pause means it failed. V1.2.51: NEEDS YOU / Stopped by you are not "failed".
        const kind = p.general ? (p.paused ? 'failed' : 'ok') : ExitWord.fromResult(res);
        play(kind === 'ok' || kind === 'needs'); // V1.2.64: needs-you is not an error: normal finish sound
        if (window.RunUI) RunUI.addLine(ExitWord.finishLine(p.name, kind));
        window.api.flash();
      }
    }
    prev = now;
  }

  function initSettings() {
    const cb = document.getElementById('alertOn'), vol = document.getElementById('alertVol'), t = document.getElementById('alertTest');
    const save = () => { opts = { sound: cb.checked, volume: Number(vol.value) }; window.api.saveAlert(opts); };
    cb.addEventListener('change', save);
    vol.addEventListener('change', save);
    vol.addEventListener('input', () => { opts.volume = Number(vol.value); });
    t.addEventListener('click', () => { opts = { sound: cb.checked, volume: Number(vol.value) }; play(true, true); setTimeout(() => play(false, true), 900); });
    document.getElementById('settingsBtn').addEventListener('click', () => { cb.checked = opts.sound; vol.value = opts.volume; });
  }
  initSettings();
  function ding() { play(true); }
  return { update, markDry, ding };
})();
