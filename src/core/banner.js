'use strict';
(function () {
// R5z52: console banner for a finished run. Pure. Lines are { text, tone, from, file } (see runsummary.js).
const IS_NODE = typeof module !== 'undefined' && module.exports;
const FAILED = 'Run stopped: see the report';

// models: [{ label, model, effort }] from the run's step lines (empty or missing = unknown). Used only when there is no table.
function modelsLine(models) {
  const list = (models || []).filter((m) => m && m.model);
  if (!list.length) return '';
  return list.map((m) => `${m.label}: ${m.model}${m.effort ? ', ' + m.effort : ''}`).join('  |  ');
}
const norm = (s) => (typeof s === 'string' ? { text: s } : s);

const RULE = '─'.repeat(48);
// V1.0.11: plain closing line between two rules, then the step rows, then a short "Worth knowing" list.
function buildBannerLines(kind, roundName, models, summary) {
  const sum = (Array.isArray(summary) ? summary : []).map(norm).filter((l) => l && typeof l.text === 'string');
  if (kind !== 'ok' && kind !== 'failed') return [];
  const failed = kind === 'failed';
  const hasBad = sum.some((l) => l.tone === 'bad');
  const rows = failed && !hasBad ? [] : sum; // only a table that really shows a failure (the newest report may be an older run)
  const warn = !failed && sum.some((l) => l.tone === 'warn');
  const tone = failed ? 'bad' : warn ? 'warn' : 'ok';
  const name = String(roundName || '').replace(/[^\x20-\x7e]/g, '').trim();
  const totals = (sum.find((l) => /Time: /.test(l.text)) || { text: '' }).text;
  const time = (totals.match(/Time: (\d+m \d+s|\d+s)/) || [, ''])[1];
  const cost = (totals.match(/Estimated cost: (\$[\d.,]+)/) || [, ''])[1];
  const extra = [time, cost].filter(Boolean).join(', ');
  const out = [{ text: RULE, tone }, { text: `Job finished: ${name ? name + ' ' : ''}${failed ? 'FAILED' : warn ? 'WARN' : 'OK'}${extra ? ` (${extra})` : ''}`, tone }, { text: RULE, tone }];
  const know = [];
  const bc = (totals.match(/Build check: (\w+)/) || [, ''])[1];
  if (bc) know.push(`Build ${bc === 'OK' ? 'passed' : 'did not pass'}.`);
  const ml = modelsLine(models); if (ml) know.push(`Models: ${ml.slice(0, 85)}`);
  if (cost) know.push(`Usage cost: ${cost}.`);
  const bad = rows.filter((l) => /\| (WARN|FAILED) {2}/.test(l.text)).length;
  if (bad) know.push(`${bad} step${bad > 1 ? 's need' : ' needs'} a look: see the WARN and FAILED rows above.`);
  else if (failed) know.push(FAILED + '.');
  if (failed || warn) know.push('Anything marked "Colin deletes by hand" in the report is yours to do.');
  if (rows.length) out.push({ text: '' }, ...rows);
  if (know.length) out.push({ text: '' }, { text: 'Worth knowing', tone: 'muted' }, ...know.map((t) => ({ text: '  - ' + t })));
  return out;
}
function buildBanner(kind, roundName, models, _rand, summary) {
  return buildBannerLines(kind, roundName, models, summary).map((l) => l.text).join('\n');
}

function selfTest() {
  const f = [];
  const m = [{ label: 'Builder', model: 'sonnet', effort: 'medium' }];
  const b = buildBanner('ok', 'R5z34', m);
  if (!b.includes('Job finished: R5z34 OK')) f.push('finish line missing');
  if (/#{3}/.test(b)) f.push('letter art left');
  if (!b.includes('Models: Builder: sonnet, medium') || !b.includes('Worth knowing')) f.push('worth knowing missing');
  const bl = buildBannerLines('ok', 'R5z34', m);
  if (bl[0].text !== RULE || bl[2].text !== RULE || bl[1].tone !== 'ok') f.push('rule or tone wrong');
  const tbl = [{ text: 'Step | Role' }, { text: 'Build | Builder | OK', tone: 'ok', from: 16 }, { text: 'Time: 1m 2s  |  Estimated cost: $0.50' }];
  const sb = buildBanner('ok', 'R1', m, 0, tbl);
  if (!sb.includes('Job finished: R1 OK (1m 2s, $0.50)') || !sb.includes('Usage cost: $0.50.')) f.push('table output wrong');
  const wl = buildBannerLines('ok', 'R1', m, [{ text: 'Plan | x | WARN  could not tag', tone: 'warn' }]);
  if (wl[1].tone !== 'warn' || !wl[1].text.includes('WARN')) f.push('warn banner');
  const fl = buildBannerLines('failed', 'R1', m, [{ text: 'Build | x | FAILED  boom', tone: 'bad' }]);
  if (fl[1].tone !== 'bad' || !fl[1].text.includes('FAILED') || !fl.some((l) => l.text.includes('FAILED  boom'))) f.push('failed table missing');
  if (buildBannerLines('failed', 'R1', m, [{ text: 'Build | OK', tone: 'ok' }]).some((l) => l.text === 'Build | OK')) f.push('failed must ignore an all-OK table');
  if (buildBanner('stopped', 'R1', m, 0) !== '' || buildBanner('nothing', 'R1', m, 0) !== '') f.push('stopped/nothing must be empty');
  return f;
}
const X = { buildBanner, buildBannerLines, selfTest };
if (IS_NODE) module.exports = X; else window.Banner = X;
})();
