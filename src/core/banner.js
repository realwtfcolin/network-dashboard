'use strict';
(function () {
// R5z52: console banner for a finished run. Pure. Lines are { text, tone, from, file } (see runsummary.js).
const IS_NODE = typeof module !== 'undefined' && module.exports;
const { ART } = IS_NODE ? require('./bannerart') : window.BannerArt;
const FAILED = 'Run stopped: see the report';

// models: [{ label, model, effort }] from the run's step lines (empty or missing = unknown). Used only when there is no table.
function modelsLine(models) {
  const list = (models || []).filter((m) => m && m.model);
  if (!list.length) return '';
  return list.map((m) => `${m.label}: ${m.model}${m.effort ? ', ' + m.effort : ''}`).join('  |  ');
}
const norm = (s) => (typeof s === 'string' ? { text: s } : s);

function buildBannerLines(kind, roundName, models, summary) {
  const sum = (Array.isArray(summary) ? summary : []).map(norm).filter((l) => l && typeof l.text === 'string');
  if (kind === 'failed') {
    const out = [{ text: FAILED, tone: 'bad' }];
    if (sum.some((l) => l.tone === 'bad')) out.push({ text: '' }, ...sum); // only a table that really shows a failure (the newest report may be an older run)
    return out;
  }
  if (kind !== 'ok') return [];
  const name = String(roundName || '').replace(/[^\x20-\x7e]/g, '').trim();
  const out = ART.map((text) => ({ text }));
  out.push({ text: '' }, { text: name ? `Round ${name} complete` : 'Round complete' });
  if (sum.length) out.push({ text: '' }, ...sum);
  else { const ml = modelsLine(models); if (ml) out.push({ text: '' }, { text: ml.slice(0, 99), tone: 'muted' }); }
  return out;
}
function buildBanner(kind, roundName, models, _rand, summary) {
  return buildBannerLines(kind, roundName, models, summary).map((l) => l.text).join('\n');
}

function selfTest() {
  const f = [];
  const m = [{ label: 'Builder', model: 'sonnet', effort: 'medium' }];
  const b = buildBanner('ok', 'R5z34', m);
  if (!/Round R5z34 complete/.test(b)) f.push('round line missing');
  for (const l of b.split('\n')) { if (l.length >= 60) f.push(`line too wide (${l.length})`); if (/[^\x20-\x7e]/.test(l)) f.push('non-ASCII'); }
  if (!b.includes('Builder: sonnet, medium')) f.push('models line missing without a table');
  if (/\*|=\+|\[\]|\|/.test(ART.join('\n'))) f.push('old art left');
  const tbl = [{ text: 'Step | Role' }, { text: 'Build | Builder | OK', tone: 'ok', from: 16 }];
  const sb = buildBanner('ok', 'R1', m, 0, tbl);
  if (!sb.includes('Round R1 complete') || !sb.endsWith('OK') || sb.includes('Builder: sonnet')) f.push('table output wrong');
  if (buildBanner('ok', 'R1', m, 0, []) !== buildBanner('ok', 'R1', m)) f.push('empty summary changes output');
  if (buildBanner('failed', 'R1', m, 0) !== FAILED) f.push('failed text');
  const fl = buildBannerLines('failed', 'R1', m, [{ text: 'Build | FAILED', tone: 'bad' }]);
  if (fl.length !== 3 || fl[2].tone !== 'bad') f.push('failed table missing');
  if (buildBannerLines('failed', 'R1', m, [{ text: 'Build | OK', tone: 'ok' }]).length !== 1) f.push('failed must ignore an all-OK table');
  if (buildBanner('stopped', 'R1', m, 0) !== '' || buildBanner('nothing', 'R1', m, 0) !== '') f.push('stopped/nothing must be empty');
  return f;
}
const X = { buildBanner, buildBannerLines, selfTest };
if (IS_NODE) module.exports = X; else window.Banner = X;
})();
