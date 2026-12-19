'use strict';
(function () {
// V1.2.51: one wording for how a run ended, shared by alert.js (report Result line) and runui.js (exit code),
// so the console, the report and the dashboard always agree. Exit codes from run-round.mjs / parking.mjs:
// 0 OK, 3 Stopped: needs you (parked or unfinished), 4 Stopped by you, anything else failed. Pure.
const WORD = { ok: 'OK', needs: 'needs you: see Owner Inbox', stopped: 'Stopped by you', failed: 'failed' };

function fromCode(code, error) {
  if (error) return 'failed';
  if (code === 0) return 'ok';
  if (code === 3) return 'needs';
  if (code === 4) return 'stopped';
  return 'failed';
}
// The report's **Result:** text: "OK. ...", "NEEDS YOU. Stopped: needs you ...", "Stopped by you. ...", "FAILED. ...".
function fromResult(result) {
  const s = String(result || '').trim();
  if (/^ok\b/i.test(s)) return 'ok';
  if (/^(needs you|stopped: needs you)/i.test(s) || /^(ended|stopped|finished)?[^a-z]*(\(|: ?)needs you/i.test(s) || /^run until done (stopped|ask): needs you/i.test(s)) return 'needs';
  if (/^stopped by you/i.test(s)) return 'stopped';
  return 'failed';
}
const word = (kind) => WORD[kind] || WORD.failed;
const exitLine = (code, error) => `Exit code ${code} (${fromCode(code, error) === 'ok' ? 'OK' : word(fromCode(code, error)).replace(/^S/, 's')})`;
const finishLine = (name, kind) => `Run finished: ${name} (${word(kind)})`;

function selfTest() {
  const f = [];
  const eq = (a, b, m) => { if (a !== b) f.push(`${m}: got "${a}", want "${b}"`); };
  eq(exitLine(0), 'Exit code 0 (OK)', 'exit 0');
  eq(exitLine(1), 'Exit code 1 (failed)', 'exit 1');
  eq(exitLine(3), 'Exit code 3 (needs you: see Owner Inbox)', 'exit 3');
  eq(exitLine(4), 'Exit code 4 (stopped by you)', 'exit 4');
  eq(fromCode(0, 'boom'), 'failed', 'error wins');
  eq(finishLine('X', fromResult('OK. Finished 1 round(s).')), 'Run finished: X (OK)', 'report OK');
  eq(finishLine('X', fromResult('NEEDS YOU. Stopped: needs you. Finished with 2 items parked.')), 'Run finished: X (needs you: see Owner Inbox)', 'report needs you');
  for (const t of ['Needs you. x', 'NEEDS YOU: V1.2.62 parked', 'Stopped: needs you', 'Run until done stopped: needs you']) eq(fromResult(t), 'needs', 'needs variant ' + t);
  eq(fromResult('NEEDS YOU. Stopped: needs you. 6 items parked (V1.2.62-1 to -6), build OK.'), 'needs', 'V1.2.62 replay');
  eq(fromResult('FAILED. build failed'), 'failed', 'real error');
  eq(finishLine('X', fromResult('Stopped by you. x')), 'Run finished: X (Stopped by you)', 'report stopped');
  eq(finishLine('X', fromResult('FAILED. x')), 'Run finished: X (failed)', 'report failed');
  eq(fromResult(''), 'failed', 'no report');
  for (const c of [0, 1, 3, 4]) {
    const viaReport = fromResult({ 0: 'OK. x', 1: 'FAILED. x', 3: 'NEEDS YOU. x', 4: 'Stopped by you. x' }[c]);
    eq(viaReport, fromCode(c), `report and exit ${c} agree`);
  }
  return f;
}

const E = { fromCode, fromResult, word, exitLine, finishLine, selfTest };
if (typeof module !== 'undefined' && module.exports) module.exports = E;
else window.ExitWord = E;
})();
