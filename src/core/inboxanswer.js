'use strict';
// V1.5.107: what a `to Colin` line asks for (`Choices:`, `Needs file:`, `Open:`) and how his answer is written back. Pure, plain Node.
// The window imports this file and has no require(): never require at top level (the page goes blank).

const END = '(?=\\s*(?:Choices:|Needs file:|Open:|Details:|Hand step:|Title:|Asking you to|Suggested decision:|Suggested reply:|In short:|needs Colin|APPROVED by|Colin answered|$))';
const field = (t, label) => ((new RegExp(`\\b${label}:\\s*([\\s\\S]*?)${END}`).exec(t) || [, ''])[1]).trim();
// A button never widens a tool list, installs, deletes, pushes or publishes: those stay an ask in chat.
const CHAT = /\b(push|publish|deploy|delete|install|uninstall|allow(?:ed-tools|list| list)?|permissions?|commit|sign[ -]?in|web access|tool access)\b/i;
const SECRET_ASK = /\b(password|passphrase|api[ _-]?key|secret key|client secret|access token|auth token|bearer token|private key|credentials?)\b/i;
const SECRET_VALUE = /\b(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|xox[abp]-[\w-]{10,}|eyJ[\w-]{15,}\.[\w-]{10,})|\b(password|passphrase|api[ _-]?key|token|secret)\s*(?:is\b|[:=])\s*\S+/i;
const BAD_EXT = /^\.(exe|bat|cmd|com|ps1|psm1|sh|vbs|js|mjs|cjs|msi|scr|lnk|reg|jar|dll|env|pem|key|pfx|p12|kdbx)$/i;
const SAFE_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.pdf', '.md', '.txt', '.csv', '.json', '.glb', '.gltf', '.obj', '.fbx', '.blend', '.bbmodel', '.mp3', '.wav', '.ogg', '.mp4', '.zip', '.docx', '.xlsx'];
const MAX_FILE = 25 * 1024 * 1024;

const looksSecret = (s) => SECRET_VALUE.test(String(s || ''));

function parseNeeds(text) {
  const t = String(text || '');
  const ask = ((/Asking you to(?: decide)?:\s*([\s\S]*?)(?=\s*(?:Choices:|Needs file:|Open:|Suggested decision:|Suggested reply:|Title:|Details:|Hand step:|In short:|needs Colin|$))/i.exec(t) || [, ''])[1]).trim();
  const choices = field(t, 'Choices').split('|').map((c) => c.trim().replace(/[.;]+$/, '')).filter((c) => c && c.length <= 80).slice(0, 6);
  const what = field(t, 'Needs file').replace(/[.;]+$/, '');
  const url = ((/\bOpen:\s*(https:\/\/[^\s"'<>`|]+)/.exec(t) || [, ''])[1]).replace(/[.,;)\]]+$/, '');
  const exts = [...new Set((what.match(/\.[a-z0-9]{1,7}\b/gi) || []).map((e) => e.toLowerCase()))].filter((e) => !BAD_EXT.test(e));
  const secret = SECRET_ASK.test(`${ask} ${what} ${choices.join(' ')}`);
  const chat = !secret && CHAT.test(`${ask} ${choices.join(' ')}`);
  const closed = secret || chat;
  return {
    ask, choices: closed ? [] : choices, file: !closed && what ? { what, exts: exts.length ? exts : SAFE_EXTS } : null,
    url: /^https:\/\/[^/?#]*@/.test(url) ? '' : url, secret, chat,
  };
}

/** The one parked round item a line is about ('' when none): two lines about it are one card. */
const parkedKey = (text) => (/parked/i.test(String(text || '')) ? (/V\d+\.\d+\.\d+-\d+/.exec(String(text)) || [''])[0] : '');

/** A safe file name (no folders, no executable or key files). '' = refused. */
function safeName(name, exts) {
  const base = String(name || '').split(/[\\/]/).pop().replace(/[^\w .()-]+/g, '-').replace(/^[.\s-]+/, '').slice(-80);
  const ext = (/\.[a-z0-9]{1,7}$/i.exec(base) || [''])[0].toLowerCase();
  return ext && !BAD_EXT.test(ext) && exts.includes(ext) ? base : '';
}

/** Write the answer on the line and hand it to the role that asked; other open needs-Colin lines about the same item close. */
function answerText(fileText, line, dateStr, answer) {
  const a = String(answer || '').replace(/[\r\n|]+/g, ' ').replace(/\s+/g, ' ').replace(/needs Colin/gi, '').trim().slice(0, 300).replace(/\.+$/, '');
  if (!a) throw new Error('Type an answer first.');
  if (looksSecret(a)) throw new Error('That looks like a password, key or token. It was not saved.');
  const parts = String(fileText).split(/(\r\n|\n)/);
  let open = false, done = false;
  for (let i = 0; i < parts.length; i += 2) {
    const h = /^##\s+(.+?)\s*$/.exec(parts[i]);
    if (h) { open = h[1] === 'Open'; continue; }
    if (!open || done || parts[i].trim() !== String(line).trim()) continue;
    parts[i] = parts[i].replace(/^(-\s*[^|]*\|\s*)from\s+([^|]+?)\s*\|\s*to\s+[^|]+?\s*\|\s*[^|]+?\s*\|/, (_m, head, from) => `${head}from Colin | to ${/^colin$/i.test(from) ? 'Project Manager' : from} | change |`)
      .replace(/\s*needs Colin\.?/gi, '').replace(/\|(\s*\|)+/g, '|').replace(/\s+$/, '') + ` Colin answered ${dateStr}: ${a}.`;
    done = true;
  }
  if (!done) throw new Error('That line is no longer under Open. Reload and try again.');
  const out = parts.join(''), key = parkedKey(line);
  if (!key) return out;
  const { closeLines } = require('./handoffsEdit');
  const same = new RegExp(key.replace(/\./g, '\\.') + '(?!\\d)');
  return closeLines(out, (l) => /\|\s*to\s+Colin\s*\|/i.test(l) && /parked/i.test(l) && same.test(l), dateStr, 'answered on the other line for this item').text;
}

function selfTest() {
  const f = [];
  const n = parseNeeds('x Title: t Asking you to: pick a look. Choices: Dark | Light Needs file: a sketch, .png .exe Open: https://example.org/a. Details: y needs Colin');
  if (n.choices.join() !== 'Dark,Light' || n.ask !== 'pick a look.' || n.url !== 'https://example.org/a' || !n.file || n.file.exts.join() !== '.png') f.push('parseNeeds fields: ' + JSON.stringify(n));
  const c = parseNeeds('Asking you to: allow web access. Choices: Yes | No');
  if (!c.chat || c.choices.length) f.push('a permission ask must stay in chat');
  if (!parseNeeds('Asking you to: paste your API key. Choices: ok').secret) f.push('a key must never be asked for here');
  if (parseNeeds('Open: http://x.org').url || parseNeeds('Open: https://u:p@x.org/').url) f.push('only plain https links');
  if (safeName('../../a.png', ['.png']) !== 'a.png' || safeName('a.exe', ['.exe']) || safeName('.env', ['.env'])) f.push('safeName');
  const L = '- 2026-12-22 | from Debugger | to Colin | change | V1.2.3-1 is parked. Choices: A | B needs Colin', L2 = '- 2026-12-21 | from Builder | to Colin | finding | V1.2.3-1 is parked again. needs Colin';
  for (const eol of ['\n', '\r\n']) {
    const t = answerText(['## Open', L, L2, '', '## Done', ''].join(eol), L, '2026-12-22', 'A');
    const [o, d] = t.split('## Done');
    if (!o.includes('| from Colin | to Debugger | change |') || !o.includes('Colin answered 2026-12-22: A.') || /needs Colin/.test(o) || o.includes('again') || !d.includes('again') || (eol === '\r\n' && /[^\r]\n/.test(t))) f.push('answerText');
  }
  try { answerText('## Open\n' + L, L, 'd', 'password: hunter2'); f.push('a secret answer was saved'); } catch { /* expected */ }
  return f;
}

module.exports = { parseNeeds, parkedKey, safeName, answerText, looksSecret, MAX_FILE, selfTest };
