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
// V1.2.22: kind 'parked' (run-round exit 3: an item was parked or the round is not finished) never says OK.
// info: { parked, left } from the run's "Parked: ..." and "Left: ..." console lines.
function buildBannerLines(kind, roundName, models, summary, info) {
  const sum = (Array.isArray(summary) ? summary : []).map(norm).filter((l) => l && typeof l.text === 'string');
  if (kind !== 'ok' && kind !== 'failed' && kind !== 'parked') return [];
  const failed = kind === 'failed', parked = kind === 'parked';
  const inf = info || {};
  const hasBad = sum.some((l) => l.tone === 'bad');
  const rows = failed && !hasBad ? [] : sum; // only a table that really shows a failure (the newest report may be an older run)
  const warn = !failed && (parked || sum.some((l) => l.tone === 'warn'));
  const tone = failed ? 'bad' : warn ? 'warn' : 'ok';
  const name = String(roundName || '').replace(/[^\x20-\x7e]/g, '').trim();
  const totals = (sum.find((l) => /Time: /.test(l.text)) || { text: '' }).text;
  const time = (totals.match(/Time: (\d+m \d+s|\d+s)/) || [, ''])[1];
  const cost = (totals.match(/Estimated cost: (\$[\d.,]+)/) || [, ''])[1];
  const extra = [time, cost].filter(Boolean).join(', ');
  const head = parked ? `Stopped: needs you${name ? ' (' + name + ')' : ''}${extra ? ` (${extra})` : ''}`
    : `Job finished: ${name ? name + ' ' : ''}${failed ? 'FAILED' : warn ? 'WARN' : 'OK'}${extra ? ` (${extra})` : ''}`;
  const out = [{ text: RULE, tone }, { text: head, tone }, { text: RULE, tone }];
  const know = [];
  if (parked) know.push(inf.parked ? `Parked (handed to the Debugger, see Tasks): ${String(inf.parked).slice(0, 80)}. Nothing was paused; the queue moved on.` : 'The round is not finished: see the report.');
  if (inf.left) know.push(`Left: ${String(inf.left).slice(0, 80)}.`);
  const bc = (totals.match(/Build check: (\w+)/) || [, ''])[1];
  if (bc) know.push(`Build ${bc === 'OK' ? 'passed' : 'did not pass'}.`);
  const ml = modelsLine(models); if (ml) know.push(`Models: ${ml.slice(0, 85)}`);
  if (cost) know.push(`Usage cost: ${cost}.`);
  const bad = rows.filter((l) => /\| (WARN|FAILED) {2}/.test(l.text)).length;
  const decide = rows.filter((l) => /\| NEEDS YOU {2}/.test(l.text)).length;
  if (decide) know.push(`${decide} step${decide > 1 ? 's need' : ' needs'} your decision.`);
  if (bad) know.push(`${bad} step${bad > 1 ? 's need' : ' needs'} a look: see the WARN and FAILED rows above.`);
  else if (failed) know.push(FAILED + '.');
  if (failed || warn) know.push('Anything marked "Colin deletes by hand" in the report is yours to do.');
  if (rows.length) out.push({ text: '' }, ...rows);
  if (know.length) out.push({ text: '' }, { text: 'Worth knowing', tone: 'muted' }, ...know.map((t) => ({ text: '  - ' + t })));
  return out;
}
function buildBanner(kind, roundName, models, _rand, summary, info) {
  return buildBannerLines(kind, roundName, models, summary, info).map((l) => l.text).join('\n');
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
  const pk = buildBannerLines('parked', 'V1.2.18', m, tbl, { parked: 'V1.2.18-1', left: '4 rounds, 9 items still pending' });
  if (pk[1].text !== 'Stopped: needs you (V1.2.18) (1m 2s, $0.50)' || /\bOK\b|Job finished/.test(pk[1].text) || pk[1].tone !== 'warn') f.push('parked head: ' + pk[1].text);
  const pt = pk.map((l) => l.text).join('\n');
  if (!pt.includes('Parked (handed to the Debugger, see Tasks): V1.2.18-1') || !pt.includes('Left: 4 rounds, 9 items still pending.')) f.push('parked know');
  if (!buildBanner('parked', 'R1', m, 0).includes('The round is not finished')) f.push('not finished');
  if (!buildBanner('ok', 'R1', m, 0, [], { left: '0 rounds, 0 items still pending' }).includes('Left: 0 rounds')) f.push('left on ok');
  if (buildBanner('stopped', 'R1', m, 0) !== '' || buildBanner('nothing', 'R1', m, 0) !== '') f.push('stopped/nothing must be empty');
  return f;
}
const X = { buildBanner, buildBannerLines, selfTest };
if (IS_NODE) module.exports = X; else window.Banner = X;
})();
