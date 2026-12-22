'use strict';
// V1.5.103-2: Colin's Approve on the "Brain model for V1.5.68" card queues the 3D brain round with exactly the approved
// file and URL. Decline never comes here, so it adds nothing. Pure text in, text out (no download, no file access).

const HEAD = 'build the approved 3D brain';

const isBrainCard = (t) => /\|\s*from\s+Researcher\s*\|\s*to\s+Colin\s*\|/i.test(String(t)) && /Title:\s*Brain model for V1\.5\.68\b/i.test(String(t));

function nextVersion(text) {
  const all = [...String(text).matchAll(/^##\s+V(\d+)\.(\d+)\.(\d+)(?![\d.])/gm)].map((m) => [+m[1], +m[2], +m[3]]);
  if (!all.length) throw new Error('No version headings in TWEAKS.md; the brain round was not added.');
  all.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const [a, b, c] = all[all.length - 1];
  return `V${a}.${b}.${c + 1}`;
}

// The approved card, word for word, without the park marker (which would park the new items).
const quote = (card) => String(card).replace(/\s*needs Colin\.?/gi, '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();

function addRound(tweaksText, card, dateStr) {
  const src = String(tweaksText);
  if (new RegExp(`^##\\s+V[\\d.]+:\\s*${HEAD}`, 'm').test(src)) return src;   // already queued
  const q = quote(card);
  if (!/https?:\/\/\S+/.test(q) || !/\bCC(0|[- ]BY)\b/i.test(q)) throw new Error('The brain model card has no URL or no CC0 / CC-BY licence, so nothing was approved. Ask the Researcher to redo it.');
  const eol = /\r\n/.test(src) ? '\r\n' : '\n';
  const v = nextVersion(src), old = 'items V1.5.68-%n in `notes/History/Tweaks Rounds Archive 2026-12-21.md`';
  const ref = (n) => `As ${old.replace('%n', n)} (its shared rules apply).`;
  const items = [
    `Add the approved 3D brain model: use exactly the file and URL in this card, no other (Colin approved it ${dateStr}). Approved card: "${q}" Record the approval, author and licence here and in \`assets/CREDITS.md\`, then convert it into one compact \`.glb\`. A missing download or install permission is asked, never worked around. ${ref(2)}`,
    `Render the model with three.js, Wireframe and Neural styles, in new small modules under \`src/ui/brain/\`. ${ref(3)}`,
    `Keep the role and plugin nodes, selection, run-only pulses and reduced motion working. ${ref(4)}`,
    `Add the remembered Wireframe / Neural toggle and keep it smooth at 1000x700. ${ref(5)}`,
    `Add the selfTests (model size budget, credits, toggle, no extra dependency) and record the styles. ${ref(6)}`,
  ];
  const block = [`## ${v}: ${HEAD} (approved by Colin ${dateStr})`, '', ...items.map((t, i) => `- **${v}-${i + 1}** (role: Builder). ${t}`), '', ''].join(eol);
  const at = src.search(/^## Done\b/m);
  const out = at < 0 ? src.replace(/\s*$/, '') + eol + eol + block : src.slice(0, at) + block + src.slice(at);
  return out.replace(/(\*\*CURRENT ROUND:\s*)none(\s*\*\*)/i, `$1${v}$2`);
}

function selfTest() {
  const f = [];
  const C = '- 2026-12-22 | from Researcher | to Colin | finding | In short: a model. Title: Brain model for V1.5.68 Asking you to: approve. Details: Brain by A, CC-BY, brain.glb, https://example.org/brain.glb, 4 MB needs Colin';
  if (!isBrainCard(C) || isBrainCard(C.replace('Brain model for', 'Other')) || isBrainCard(C.replace('from Researcher', 'from Builder'))) f.push('card not told apart');
  for (const eol of ['\n', '\r\n']) {
    const T = ['**CURRENT ROUND: none**', '', '## V1.5.104: x', '', '## Done', ''].join(eol);
    const out = addRound(T, C, '2026-12-22');
    if (!out.includes('CURRENT ROUND: V1.5.105') || (out.match(/- \*\*V1\.5\.105-\d\*\* \(role: Builder\)\./g) || []).length !== 5) f.push('round not added');
    if (!out.includes('https://example.org/brain.glb') || !out.includes('CC-BY') || /needs Colin/.test(out)) f.push('approved file, URL or licence wrong');
    if (out.indexOf('## V1.5.105') > out.indexOf('## Done') || (eol === '\r\n' && /[^\r]\n/.test(out))) f.push('round placed or line endings wrong');
    if (addRound(out, C, '2026-12-23') !== out) f.push('round added twice');
    try { addRound(T, C.replace('https://example.org/brain.glb', ''), 'd'); f.push('card without URL accepted'); } catch {}
  }
  const E = require('./handoffsEdit');
  const H = ['## Open', C, '', '## Done', ''].join('\n');
  const ap = E.approveLine(H, C, '2026-12-22');
  if (ap.includes('to Project Manager') || !ap.split('## Done')[1].includes('APPROVED by Colin 2026-12-22.')) f.push('approved card not moved to Done');
  return f;
}

module.exports = { isBrainCard, addRound, selfTest };
