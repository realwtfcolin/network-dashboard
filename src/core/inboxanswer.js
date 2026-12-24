'use strict';
// V1.5.107: what a `to Colin` line asks for (`Choices:`, `Needs file:`, `Open:`) and how his answer is written back. Pure, plain Node.
// The window imports this file and has no require(): never require at top level (the page goes blank).

const END = '(?=\\s*(?:Choices:|Needs file:|Open:|Details:|Hand step:|Title:|Asking you to|Suggested decision:|Suggested reply:|In short:|needs Colin|APPROVED by|Colin answered|$))';
const field = (t, label) => ((new RegExp(`\\b${label}:\\s*([\\s\\S]*?)${END}`).exec(t) || [, ''])[1]).trim();
// V1.5.158: a line that asks for one of these is never answered by Approve or a typed reply: it has its own button (actionIn) or is an ask in chat.
const CHAT =/\b(push|publish|deploy|delete|install|uninstall|allow(?:ed-tools|list| list)?|permissions?|commit|sign[ -]?in|web access|tool access)\b/i;
const SECRET_ASK = /\b(password|passphrase|api[ _-]?key|secret key|client secret|access token|auth token|bearer token|private key|credentials?)\b/i;
const SECRET_VALUE = /\b(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|xox[abp]-[\w-]{10,}|eyJ[\w-]{15,}\.[\w-]{10,})|\b(password|passphrase|api[ _-]?key|token|secret)\s*(?:is\b|[:=])\s*\S+/i;
const BAD_EXT = /^\.(exe|bat|cmd|com|ps1|psm1|sh|vbs|js|mjs|cjs|msi|scr|lnk|reg|jar|dll|env|pem|key|pfx|p12|kdbx)$/i;
const SAFE_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.pdf', '.md', '.txt', '.csv', '.json', '.glb', '.gltf', '.obj', '.fbx', '.blend', '.bbmodel', '.mp3', '.wav', '.ogg', '.mp4', '.zip', '.docx', '.xlsx'];
const MAX_FILE = 25 * 1024 * 1024;

const looksSecret = (s) => SECRET_VALUE.test(String(s || ''));

// ---- V1.5.148: replies from the Inbox: what one may never do, how its text is stored (data only), and the thread kept per message ----
const MAX_REPLY = 1000, MAX_THREADS = 40, MAX_REPLIES = 20, TASK_MAX = 2400;

/** Why this reply is not sent ('' = it may go). The same rule in the window and in the main process. "Yes, install it" goes as words:
 *  the task it makes says a reply is no approval (hqueue.REPLY_RULE), and nothing runs from it. */
function refusal(text) {
  const t = String(text || '').trim();
  if (!t) return 'Type a reply first.';
  if (looksSecret(t)) return 'That looks like a password, key or token. It was not saved.';
  if (t.length > MAX_REPLY) return `A reply can be at most ${MAX_REPLY} characters.`;  return '';
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '|': '&#124;', '[': '&#91;', ']': '&#93;', '*': '&#42;', '`': '&#96;', '#': '&#35;' };
/** Reply text as plain data: one line, markup escaped, and none of the words or markers the scripts read on a line. */
function dataText(s) {
  return String(s || '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' / ')
    .replace(/[&<>|[\]*`#]/g, (c) => ESC[c])
    .replace(/\b(In short|Title|Asking you to(?: decide)?|Suggested decision|Suggested reply|Choices|Needs file|Open|Details|Hand step|role):/gi, '$1&#58;')
    .replace(/\b(needs|approved by|declined by) (?=Colin)/gi, '$1&#32;').replace(/\b(Colin) (?=answered)/gi, '$1&#32;').replace(/\b(hop) (?=\d)/gi, '$1&#32;');
}
/** Cut stored text without leaving half an escaped sign. */
const cut = (s, n) => (s.length <= n ? s : s.slice(0, n).replace(/&[^;\s]{0,6}$/, '').trimEnd() + '…');

const FIX = /\b(bugs?|fix(?:es|ed|ing)?|broken|errors?|exceptions?|crash(?:es|ed)?|regression|fails?|failed)\b/i;
/** Who gets a reply to a report: the Debugger for bugs and fixes, else its writer, else the Project Manager. */
function replyRole(sender, roles, text) {
  const known = (r) => (roles || []).find((x) => x.toLowerCase() === String(r || '').toLowerCase());
  return (FIX.test(String(text || '')) && known('Debugger')) || known(sender) || 'Project Manager';
}
/** The task for a reply to a report. The reply and the message are quoted data; `[reply id]` finds the answer again. */
function taskText(target, text, id) {
  const q = (s, n) => cut(dataText(s).replace(/"/g, "'"), n);
  return `Act on Colin's reply to the report "${q(target.subject, 160)}"${target.project ? ` (${q(target.project, 60)})` : ''}: "${q(text, 1300)}". The report said: "${q(target.happened, 450)}". ${require('./hqueue').REPLY_RULE} [reply ${id}]`;
}

const str = (v, n) => String(v == null ? '' : v).slice(0, n);
/** What is kept of the message a thread belongs to: plain text, and file names that pass the same check as attachments. */
function cleanTarget(raw) {
  const x = raw || {}, { cleanPath } = require('./inboxmessage');
  if (typeof x.key !== 'string' || !/^[hrw]\|/.test(x.key) || x.key.length > 8000) throw new Error('Unknown message.');
  const names = (l) => (Array.isArray(l) ? l : []).slice(0, 12).map(cleanPath).filter(Boolean);
  const r = x.report && /^Round Report [\w .()-]+\.md$/.test(String(x.report.file)) ? { project: str(x.report.project, 80), file: str(x.report.file, 120) } : null;
  return { key: x.key, subject: str(x.subject, 200), sender: str(x.sender, 80), project: str(x.project, 80), time: Number(x.time) || 0,
    happened: str(x.happened, 2000), need: str(x.need, 1000), details: str(x.details, 3000), images: names(x.images), files: names(x.files), report: r };
}
const cleanThreads = (list) => (Array.isArray(list) ? list : []).filter((t) => t && typeof t.key === 'string' && Array.isArray(t.replies) && t.replies.length).slice(-MAX_THREADS);
/** Add one reply to its message's thread (a new thread when there is none yet); the newest thread is last. */
function addReply(list, target, reply) {
  const all = cleanThreads(list), old = all.find((t) => t.key === target.key);
  const r = { id: reply.id, at: reply.at, text: str(reply.text, MAX_REPLY), to: reply.to, answer: null };
  return [...all.filter((t) => t !== old), { ...(old || target), replies: [...(old ? old.replies : []), r].slice(-MAX_REPLIES) }].slice(-MAX_THREADS);
}
/** Follow each open reply in Tasks.md: not there yet = Sent, under New = Waiting (`seen`), under Done = Answered, with the role's words. */
function resolveThreads(list, tasksText) {
  const lines = String(tasksText || '').split(/\r?\n/), done = lines.findIndex((l) => /^## Done\b/.test(l));
  let changed = false;
  const step = (r) => {
    if (r.answer) return r;
    const at = lines.map((l, i) => (l.includes(`[reply ${r.id}]`) ? i : -1)).filter((i) => i >= 0);
    const end = done < 0 ? undefined : at.find((i) => i > done);
    if (end !== undefined) {
      const said = ((/\|\s*role:\s*[^|]*\|\s*(.*)$/.exec(lines[end]) || [, ''])[1]).trim();
      return { ...r, seen: true, note: '', answer: { date: (/^-\s*(\d{4}-\d{2}-\d{2})/.exec(lines[end]) || [, ''])[1], ok: /^OK\b/.test(said),
        text: /^handoff closed/.test(said) ? 'The message was closed before its task ran, so there is no written answer.' : str(said.replace(/^(?:OK|FAILED)\.\s*/, ''), 1000) || 'Done. No answer was written.' } };
    }
    if (!at.length) return r.seen ? { ...r, note: '', answer: { date: '', ok: false, text: 'The task left the queue without a written answer. If it ran, its result is in the Task Log.' } } : r;
    const note = str((/\*\*needs Colin \(parked[^)]*\):\*\*\s*(.*)$/i.exec(lines[at[0]]) || [, ''])[1], 200);
    return r.seen && (r.note || '') === note ? r : { ...r, seen: true, note };
  };
  const out = cleanThreads(list).map((t) => ({ ...t, replies: t.replies.map((r) => { const n = step(r); if (n !== r) changed = true; return n; }) }));
  return { list: out, changed };
}

function parseNeeds(text) {
  const t = String(text || '');
  const ask = ((/Asking you to(?: decide)?:\s*([\s\S]*?)(?=\s*(?:Choices:|Needs file:|Open:|Suggested decision:|Suggested reply:|Title:|Details:|Hand step:|In short:|needs Colin|$))/i.exec(t) || [, ''])[1]).trim();
  const choices = field(t, 'Choices').split('|').map((c) => c.trim().replace(/[.;]+$/, '')).filter((c) => c && c.length <= 80).slice(0, 6);
  const what = field(t, 'Needs file').replace(/[.;]+$/, '');
  const url = ((/\bOpen:\s*(https:\/\/[^\s"'<>`|]+)/.exec(t) || [, ''])[1]).replace(/[.,;)\]]+$/, '');
  const exts = [...new Set((what.match(/\.[a-z0-9]{1,7}\b/gi) || []).map((e) => e.toLowerCase()))].filter((e) => !BAD_EXT.test(e));
  const secret = SECRET_ASK.test(`${ask} ${what} ${choices.join(' ')}`);
  const a = asked(ask), own = CHAT.test(a.t) || CHAT.test(asked(choices.join('. ')).t) || a.kinds.some((k) => k !== 'run') || a.cmds.some((c) => !!wordKind(c));
  return {
    ask, choices: secret ? [] : choices, file: !secret && what ? { what, exts: exts.length ? exts : SAFE_EXTS } : null,
    url: /^https:\/\/[^/?#]*@/.test(url) ? '' : url, secret, own,
  };
}

// ---- V1.5.158: the one exact step a message asks for, behind its action button. Only the main process calls actionIn, on the live line. ----
const VERB = '(?:allow|permit|permission|grant|install|uninstall|download|delet|remov|push|publish|deploy|commit|run|use|execut|sign in|access)';
const NOT = new RegExp(`\\b(?:not|never|no|don't|doesn't|skip(?:ping)?|without|avoid|instead of|rather than|hold off(?: on)?|postpone|cancel|stop|leave out)\\b\\s+(?:(?!(?:and|but|or|then)\\b)[\\w']+\\s+){0,3}?${VERB}\\w*(?:,\\s*${VERB}\\w*(?=\\s*(?:,|or\\b|nor\\b))|,?\\s*(?:or|nor|and)\\s+(?:to\\s+)?${VERB}\\w*)*`, 'gi');
const LEAD = '(?:^|[.,;:!?(]|\\b(?:and|or|then|please|also|now|just|yes|(?:to|approve|allow|permit|confirm|ok|okay)(?:\\s+(?:the|a|this|one))?|(?:can|may|could|should|let)\\s+(?:the\\s+)?\\w+)\\s)\\s*';
const NOUN = '(?!\\s+(?:button|page|screen|label|icon|dialog|menu|row|card|text)\\b)';
const STEP = { allow: 'allow|permit|grant|permission', install: 'install(?:ing|ation)?|download(?:ing)?', delete: 'delet(?:e|ing|ion)', push: '(?:force[- ])?push(?:ing)?',publish: 'publish(?:ing)?' };
const says = (t, words) => new RegExp(`${LEAD}(?:${words})\\b${NOUN}`, 'i').test(t);
const isPath = (c) => /^(?:Projects|Claude)[\\/]/.test(c);
/** What kind of step a command is, by its words only ('' = none of these). */
const wordKind = (c) => (/^git\s+push\b/i.test(c) ? 'push' : /^(?:rm|del|rmdir|rd|erase|remove-item)\b|move-to-delete/i.test(c) ? 'delete' : /\b(?:un)?install\b|^npm i\b|^download\b/i.test(c) ? 'install' : /\bpublish\b|\bnetlify/i.test(c) ? 'publish' : '');
/** The ask without its commands (`cmds`) and without anything it says NOT to do, and the kinds of step it really asks for. */
function asked(ask) {
  const cmds = [];
  const t = String(ask || '').replace(/’/g, "'").replace(/`([^`]+)`/g, (_m, c) => `CMD${cmds.push(c.trim()) - 1}`).replace(/\byes or no\b/gi, 'yes').replace(NOT, ' ');
  const kinds = Object.keys(STEP).filter((k) => says(t, STEP[k]));
  const direct = [...t.matchAll(/\b(delet(?:e|ing)|remov(?:e|ing)|mov(?:e|ing))[\s:]+(?:(?:the|this|one|old|unused|stale|empty|file|folder|report|note|copy)[\s:]+){0,4}CMD(\d+)\b/gi)]
    .filter((m) => isPath(cmds[+m[2]]) && (!/^mov/i.test(m[1]) || /_to_delete/.test(ask))).map((m) => +m[2]);   // the path itself goes, not "the mark in `path`"
  if (direct.length && !kinds.includes('delete')) kinds.push('delete');
  if (new RegExp(`${LEAD}(?:run|use|execute)[\\s:]+(?:(?:this|the|command|once)[\\s:]+){0,3}CMD\\d`, 'i').test(t)) kinds.push('run');
  return { t, cmds, kinds, direct };
}
const NO_WILD = 'A wildcard is never used: one exact name only.', NO_CHAIN = 'A chained command is refused: one button does one command.', NO_FORCE = 'A force push is never done from here.';
/** One path for move-to-delete.mjs, or why not. The script itself also refuses code folders, .git and node_modules. */
function trashPath(raw) {
  const p = String(raw).trim().replace(/\\/g, '/').replace(/\/$/, '');
  if (/[*?]/.test(p)) return { why: NO_WILD };
  if (!/^(?:Projects|Claude)\/[^/]+\/./.test(p) || p.length > 250 || /[:"<>|\u0000-\u001f]/.test(p) || p.split('/').some((x) => !x || x.startsWith('.') || x !== x.trim())) return { why: 'Only one file or folder inside Projects/ or Claude/ can be moved to _to_delete.' };
  return { kind: 'delete', path: p, show: `node Claude/Automation/move-to-delete.mjs "${p}"` };
}
/** One command in backticks -> { kind, show, ... } when it is an exact step the ask covers, { why } when it is one but refused, {} otherwise. */
function exactStep(c, kinds, permit) {
  const cmd = c.replace(/^Bash\((.*)\)$/, '$1').trim(), can = (k) => kinds.includes(k) || kinds.includes('allow') || kinds.includes('run'), kind = wordKind(cmd);
  const found = require('./installcmd').parse(cmd);
  if (found.ok) return can('install') ? { kind: 'install', show: found.show, found } : {};
  if (!kind && !kinds.includes('allow')) return {};
  if (!kind && !/^(?:Bash\(|\w[\w.-]*\s)/.test(c)) return {};   // a bare name, not a command
  if (/&&|\|\||[;|<>\r\n]|\$\(|\s&\s/.test(cmd)) return { why: NO_CHAIN };
  if (/[*?]/.test(cmd)) return { why: NO_WILD };
  if (kind === 'push') {
    const m = /^git push(?: origin(?: (\w[\w./-]{0,80}))?)?$/.exec(cmd);
    if (!m) return { why: /\s(?:-\w*f\w*|--force\S*|\+\S+)/.test(cmd) ? NO_FORCE : 'Only a plain `git push` of the current branch can be done from here.' };
    return can('push') ? { kind, branch: m[1] || '', show: cmd } : {};
  }
  if (kind === 'publish') {
    const m = /^publish (\w[\w .-]{0,60})$/.exec(cmd);
    if (!m && !/^(?:npx )?netlify(?:-cli)? deploy --prod(?: --dir=dist)?$/.test(cmd)) return { why: `\`${cmd.slice(0, 80)}\` is not the dashboard's own Publish.` };
    return can('publish') ? { kind, name: m ? m[1] : '', show: cmd } : {};
  }
  if (kinds.includes('allow') && permit.check(`Bash(${cmd})`).ok) return permit.declined(`Bash(${cmd})`) ? { why: 'You declined this one before.' } : { kind: 'allow', entry: `Bash(${cmd})`, show: cmd };
  if (kind === 'delete') {
    const m = /^node Claude\/Automation\/move-to-delete\.mjs (?:"([^"]+)"|(\S+))$/.exec(cmd);
    return m ? trashPath(m[1] || m[2]) : { why: 'Nothing is deleted from here: a file can only be moved to _to_delete.' };
  }
  if (kind === 'install') return { why: `\`${cmd.slice(0, 80)}\` is not one of the exact install commands.` };
  return { why: 'Only one exact `npm run <script>`, `npm test` or `node Claude/Automation/<file>.mjs` can be allowed from here.' };
}
/** null = the message asks for no such step; { ok: false, kind, why } = it does, but there is nothing exact to press; { ok: true, kind, show, ... } = the step. */
function actionIn(text, permit) {
  const n = parseNeeds(text), a = asked(n.ask), kinds = a.kinds;
  if (n.secret || !kinds.length) return null;
  const kind = kinds.find((k) => k !== 'allow' && k !== 'run') || (kinds.includes('allow') ? 'allow' : a.cmds.map(wordKind).find(Boolean) || '');
  if (!kind) return null;   // "run `npm run x`" is a check, not one of these steps
  const no = (why) => ({ ok: false, kind, why }), many = 'It names more than one step, and one button does one exact step.';
  if (kinds.includes('push') && /\bforc(?:e|ed|ing)\b/i.test(n.ask)) return no(NO_FORCE);
  const steps = a.cmds.map((c, i) => (isPath(c) ? (a.direct.includes(i) ? trashPath(c) : {}) : exactStep(c, kinds, permit))), bad = steps.find((s) => s.why);
  if (bad) return no(bad.why);
  if (kinds.includes('delete') && a.cmds.filter(isPath).length > 1) return no(many);
  let hits = steps.filter((s) => s.kind);
  if (!hits.length && kinds.includes('install')) hits = require('./installcmd').findIn(text).map((found) => ({ kind: 'install', show: found.show, found }));
  hits = [...new Map(hits.map((s) => [s.show, s])).values()];
  if (!hits.length) return no(kind === 'delete' ? 'It does not name the one file to move.' : 'It names no exact command.');
  return hits.length > 1 ? no(many) : { ok: true, ...hits[0] };
}
/** The one project a line is about: named in its title or ask, else the only one named at all ('' = unclear). */
function projectOf(text, names) {
  const f = require('./inboxmessage').fieldsOf(text);
  const inside = (s) => names.filter((n) => s.includes(n) && !names.some((o) => o !== n && o.includes(n) && s.includes(o)));
  const near = inside(`${f.Title || ''} ${f['Asking you to'] || ''}`), all = inside(String(text));
  return near.length === 1 ? near[0] : !near.length && all.length === 1 ? all[0] : '';
}
/** An Inbox item's key holds its whole line (ownerinbox.keyOf). */
function lineOfKey(key) {
  const m = /^h\|([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\|([\s\S]+)$/.exec(String(key || ''));
  return m ? { date: m[1], from: m[2], to: m[3], type: m[4], text: m[5] } : null;
}
/** Is this vault line still that message: waiting for Colin, or answered by him and not yet closed (answerLine wrote it)? */
function sameLine(x, h) {
  if (x.status !== 'open' || x.date !== h.date) return false;
  if (x.needsColin && x.from === h.from && x.to === h.to && x.type === h.type && x.text === h.text) return true;
  return /^colin$/i.test(x.from) && x.text.startsWith(h.text.replace(/\s*needs Colin\.?/gi, '').replace(/\|(\s*\|)+/g, '|').trimEnd() + ' Colin answered ');
}

/** The one parked round item a line is about ('' when none): two lines about it are one card. */
const parkedKey = (text) => (/parked/i.test(String(text || '')) ? (/V\d+\.\d+\.\d+-\d+/.exec(String(text)) || [''])[0] : '');

/** A safe file name (no folders, no executable or key files). '' = refused. */
function safeName(name, exts) {
  const base = String(name || '').split(/[\\/]/).pop().replace(/[^\w .()-]+/g, '-').replace(/^[.\s-]+/, '').slice(-80);
  const ext = (/\.[a-z0-9]{1,7}$/i.exec(base) || [''])[0].toLowerCase();
  return ext && !BAD_EXT.test(ext) && exts.includes(ext) ? base : '';
}

/** Write the answer on the line and hand it to the role that asked (`roles` = the known ones; an unknown sender's line goes to the Project
 *  Manager); other open needs-Colin lines about the same item close. Returns { text, line }: the new file and the new line. */
function answerLine(fileText, line, dateStr, answer, roles) {
  if (looksSecret(answer)) throw new Error('That looks like a password, key or token. It was not saved.');
  const a = dataText(str(answer, MAX_REPLY)).replace(/\.+$/, '');
  if (!a) throw new Error('Type an answer first.');
  const back = (from) => (/^colin$/i.test(from) || (roles && !roles.some((r) => r.toLowerCase() === from.toLowerCase())) ? 'Project Manager' : from);
  const parts = String(fileText).split(/(\r\n|\n)/);
  let open = false, done = '';
  for (let i = 0; i < parts.length; i += 2) {
    const h = /^##\s+(.+?)\s*$/.exec(parts[i]);
    if (h) { open = h[1] === 'Open'; continue; }
    if (!open || done || parts[i].trim() !== String(line).trim()) continue;
    parts[i] = parts[i].replace(/^(-\s*[^|]*\|\s*)from\s+([^|]+?)\s*\|\s*to\s+[^|]+?\s*\|\s*[^|]+?\s*\|/, (_m, head, from) => `${head}from Colin | to ${back(from)} | change |`)
      .replace(/\s*needs Colin\.?/gi, '').replace(/\|(\s*\|)+/g, '|').replace(/\s+$/, '') + ` Colin answered ${dateStr}: ${a}.`;
    done = parts[i];
  }
  if (!done) throw new Error('That line is no longer under Open. Reload and try again.');
  const out = parts.join(''), key = parkedKey(line);
  if (!key) return { text: out, line: done };
  const { closeLines } = require('./handoffsEdit');
  const same = new RegExp(key.replace(/\./g, '\\.') + '(?!\\d)');
  return { text: closeLines(out, (l) => /\|\s*to\s+Colin\s*\|/i.test(l) && /parked/i.test(l) && same.test(l), dateStr, 'answered on the other line for this item').text, line: done };
}
const answerText = (...a) => answerLine(...a).text;
/** An answered line -> who gets it and the id of its task (the same key hqueue.taskFor writes as `[reply key]`). */
function replyOfLine(line) {
  const m = /^-\s*\S+\s*\|\s*from\s+(.+?)\s*\|\s*to\s+(.+?)\s*\|\s*[^|]+?\s*\|\s*(.*)$/.exec(String(line).trim());
  if (!m) throw new Error('The answered line could not be read.');
  return { to: m[2], id: require('./hqueue').keyOf({ from: m[1], to: m[2], text: m[3] }) };
}

function selfTest() {
  const f = [];
  const n = parseNeeds('x Title: t Asking you to: pick a look. Choices: Dark | Light Needs file: a sketch, .png .exe Open: https://example.org/a. Details: y needs Colin');
  if (n.choices.join() !== 'Dark,Light' || n.ask !== 'pick a look.' || n.url !== 'https://example.org/a' || !n.file || n.file.exts.join() !== '.png') f.push('parseNeeds fields: ' + JSON.stringify(n));
  const c = parseNeeds('Asking you to: allow web access. Choices: Yes | No');
  if (!c.own || c.choices.length !== 2) f.push('a permission ask keeps its reply, and Approve never answers it');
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
  // V1.5.158-1: only an empty, too long or secret reply is refused; every other one is sent as words
  for (const t of ['password: hunter2', 'token is abc', 'use sk-abcdefghijklmnopqrst', 'ghp_abcdefghijklmnopqrstuvwx', '', ' \n ', 'x'.repeat(MAX_REPLY + 1)]) if (!refusal(t)) f.push('must refuse the reply: ' + t.slice(0, 40));
  for (const t of ['Yes, install it', 'Push it now', 'ok, allow `npm run x`', 'Agreed, do not install it yet.', 'Do not push this', 'The delete button is broken, please fix it', 'Yes']) if (refusal(t)) f.push('must accept the reply: ' + t);
  // V1.5.158-2: the action button: one exact step, never from negated wording, a wildcard, a chain or a force push
  const permit = { check: (e) => ({ ok: /^Bash\((?:npm run [\w:-]+|npm test|node Claude\/Automation\/[\w-]+\.mjs)\)$/.test(e) }), declined: (e) => e === 'Bash(npm run lint)' };
  const act = (ask, details = 'x') => actionIn(`In short: a. Title: b Asking you to: ${ask} Suggested decision: Approve - c. Details: ${details} needs Colin`, permit);
  const STAGE = 'In short: Stageshow makes marketing demos, not better app screens. Title: Stageshow skill: skip it for now Asking you to: agree not to install it yet. Suggested decision: Approve - Waiting loses nothing. Suggested reply: Agreed, do not install it yet. Details: The skill is real and free. (3) Installing would add developer packages. needs Colin';
  if (actionIn(STAGE, permit) !== null || parseNeeds(STAGE).own || refusal(require('./inboxmessage').fromHandoff({ from: 'Researcher', to: 'Colin', text: STAGE }).reply.text)) f.push('the Stageshow line: a reply, a working suggested reply and no action button');
  for (const [ask, kind, show] of [['allow `npm run ui:build`.', 'allow', 'npm run ui:build'], ['say yes to installing `axe-core` with `npm install axe-core@4.14.1`.', 'install', 'npm install --ignore-scripts axe-core@4.14.1'],
    ['delete the old file `Projects/Px/notes/old plan.md`.', 'delete', 'node Claude/Automation/move-to-delete.mjs "Projects/Px/notes/old plan.md"'], ['approve the push: `git push origin main`.', 'push', 'git push origin main'],
    ['decide whether to publish it: `publish Clip N Farm`.', 'publish', 'publish Clip N Farm'], ['run `npm install a@1.0.0`, do not push it.', 'install', 'npm install --ignore-scripts a@1.0.0']]) {
    const r = act(ask);
    if (!r || !r.ok || r.kind !== kind || r.show !== show) f.push(`action button for "${ask}": ${JSON.stringify(r)}`);
  }
  if (!(act('approve the install.', 'It is `npm install a@1.0.0`.') || {}).ok) f.push('an install command may stand in the details');
  for (const ask of ['agree not to install `npm install a@1.0.0`.', 'confirm we do not push or publish yet.', 'skip the install.', 'pick a look.', 'say what the delete button says.', 'run `npm run ui:build` and look.', 'paste your API key to allow `npm run x`.']) if (act(ask) !== null) f.push(`no action asked: "${ask}" ${JSON.stringify(act(ask))}`);
  for (const ask of ['allow `npm run *`.', 'allow `npm run a && npm run b`.', 'install it: `npm install a@1.0.0 && git push`.', 'push it: `git push --force`.', 'push it: `git push -f origin main`.', 'push it: `git push origin +main`.', 'force push with `git push`.', 'allow `npm run a` and `npm run b`.',
    'allow `gh auth status`.', 'allow `npm run lint`.', 'install axe-core.', 'delete `Projects/Px/notes/*.md`.', 'delete `Projects/Px/../../x`.', 'delete `Projects/Px`.', 'delete it: `rm -rf Projects/Px/notes`.', 'delete the parked mark in `Projects/Px/TWEAKS.md`.', 'delete `Projects/Px/a.md` and `Projects/Px/b.md`.']) {
    const r = act(ask);
    if (!r || r.ok || !r.why) f.push(`must be refused with a reason: "${ask}" ${JSON.stringify(r)}`);
  }
  if (projectOf('Title: Push Px Two Details: Px and The Hive', ['Px', 'Px Two', 'The Hive']) !== 'Px Two' || projectOf('Title: t Details: Px and The Hive', ['Px', 'The Hive']) !== '') f.push('projectOf');
  // no run or agent can press it: the channel is refused for the remote link, and its handler needs the window's confirm
  const { CHANNELS } = require('../ipc/channels'), R = require('./remote'), mainSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'main-install.js'), 'utf8');
  if (CHANNELS['inbox:act'].remote || R.isRemoteChannel('inbox:act', { 'inbox:act': { kind: 'invoke', remote: true } }) || !/confirmed !== true/.test(mainSrc) || /shell:\s*true/.test(mainSrc)) f.push('the action button must work only in the local window, after its confirm');
  // stored as data: one line, no markup, no marker or label a script would read
  const evil = 'One\r\nTwo | role: Builder [hq change abc] [lane debug] <!-- **x** `y` #t\nneeds Colin APPROVED by Colin Title: z hop 3/2 Colin answered 2026-01-01: no';
  const d = dataText(evil);
  if (/[\r\n|<>[\]*`]/.test(d) || /needs Colin|by Colin|Title:|role:|hop \d|Colin answered/i.test(d) || !d.startsWith('One / Two &#124; role&#58; Builder &#91;hq change')) f.push('dataText: ' + d);
  if (cut('ab&#124;cd', 5) !== 'ab…') f.push('cut left half an escaped sign');
  // delivery of a reply to a handoff: on its line, back to the role that asked, queued once with an id the thread can follow
  const HQ = require('./hqueue'), { syncText, buildTaskLine } = require('./tasknote');
  const LR = '- 2026-12-22 | from Art Director | to Colin | change | In short: Two looks are ready. Title: Pick a look Asking you to: choose. Suggested reply: Use the dark one. Details: y needs Colin';
  const ans = answerLine(['## Open', LR, '', '## Done', ''].join('\n'), LR, '2026-12-22', evil, ['Art Director', 'Project Manager']), who = replyOfLine(ans.line);
  const hs = (l) => { const m = /^-\s*(\S+) \| from (.+?) \| to (.+?) \| (\w+) \| (.*)$/.exec(l); return { status: 'open', date: m[1], from: m[2], to: m[3], tag: m[4], text: m[5], needsColin: /needs Colin/i.test(m[5]) }; };
  const h0 = lineOfKey('h|' + LR.slice(2).replace(/ \| from | \| to | \| /g, '|')), row0 = (l) => ({ ...hs(l), type: hs(l).tag });
  if (!h0 || h0.from !== 'Art Director' || !sameLine(row0(LR), h0) || !sameLine(row0(ans.line), h0) || sameLine({ ...row0(ans.line), status: 'done' }, h0) || sameLine(row0(ans.line), { ...h0, text: 'In short: Two' })) f.push('sameLine: the message is found again before and after his reply, never once it is closed');
  if (ans.text.split('\n').length !== 5 || who.to !== 'Art Director' || !/ Colin answered 2026-12-22: One \/ Two /.test(ans.line)) f.push('the reply is not one line back to its sender: ' + ans.line);
  const T0 = '## New\n\n## Done\n', q = syncText(T0, [hs(ans.line)], {}), row = q.text.split('\n').find((l) => l.includes(`[reply ${who.id}]`)) || '';
  if (q.added !== 1 || !/\| role: Art Director$/.test(row) || !row.includes(`[hq change ${who.id}]`) || !row.includes(HQ.REPLY_RULE) || !row.includes('Pick a look')) f.push('a handoff reply must queue its sender once: ' + row);
  if (syncText(q.text, [hs(ans.line)], {}).added) f.push('a handoff reply was queued twice');
  if (replyOfLine(answerLine('## Open\n' + LR, LR, '2026-12-22', 'x', ['Project Manager']).line).to !== 'Project Manager') f.push('an unknown sender goes to the Project Manager');
  const PL = '- 2026-12-22 | from Debugger | to Colin | change | In short: V1.2.3-1 parked; hop 2/2. Title: Parked item needs you (V1.2.3) Details: z needs Colin';
  const pt = (a) => HQ.taskFor(hs(answerLine('## Open\n' + PL, PL, '2026-12-22', a).line)), p1 = pt('Try the other file. ' + 'more words '.repeat(80)), p2 = pt('Skip it');
  if (p1.key === p2.key || p1.role !== 'Debugger' || !/round V1\.2\.3 has parked items V1\.2\.3-1 \(hop 2\/2/.test(p1.text) || !buildTaskLine(p1.text, p1.role).includes(`[reply ${p1.key}] [hq change ${p1.key}]`)) f.push('an answered parked line: a new task per reply, its markers kept: ' + p1.text);
  // delivery of a reply to a report: one task for its writer (bugs and fixes: the Debugger), the message quoted
  const roles = ['Builder', 'Debugger', 'Project Manager'];
  if (replyRole('Builder', roles, 'Nice, make it bigger') !== 'Builder' || replyRole('Builder', roles, 'This is broken') !== 'Debugger' || replyRole('Usage', roles, 'Why so much?') !== 'Project Manager') f.push('replyRole');
  const target = cleanTarget({ key: 'r|Px|a.md', subject: 'Px "V1" failed', sender: 'Builder', project: 'Px', time: 5, happened: 'It broke | here', images: ['a.png', '../b.png'], files: 'x', report: { project: 'Px', file: '../x.md' } });
  if (target.images.join() !== 'a.png' || target.files.length || target.report) f.push('cleanTarget');
  for (const k of [undefined, '', 'x|1', 5]) try { cleanTarget({ key: k }); f.push('unknown message key accepted'); } catch { /* expected */ }
  const big = buildTaskLine(taskText({ ...target, happened: 'y|'.repeat(900) }, '|'.repeat(MAX_REPLY), 'abc1'), 'Builder', TASK_MAX);
  if (!/\[reply abc1\] \[lane general\] \| role: Builder$/.test(big) || !buildTaskLine(taskText(target, 'Make it bigger', 'abc1'), 'Builder', TASK_MAX).includes(`"Make it bigger". The report said: "It broke &#124; here"`)) f.push('report task text: ' + big.slice(-200));
  // the thread: Sent, Waiting (also parked), Answered; a second reply joins it
  const th = addReply([], target, { id: 'abc1', at: 1, text: 'Make it bigger', to: 'Builder' }), at = (t, l = th) => resolveThreads(l, t).list[0].replies[0];
  const LT = '- x [reply abc1] [lane general] | role: Builder', wait = resolveThreads(th, `## New\n${LT}\n\n## Done\n`);
  if (at(T0).seen || at(T0).answer || !wait.changed || !wait.list[0].replies[0].seen || wait.list[0].replies[0].answer || resolveThreads(wait.list, `## New\n${LT}\n\n## Done\n`).changed) f.push('thread: Sent, then Waiting');
  if (at(`## New\n${LT} **needs Colin (parked 2026-12-22):** no file\n`).note !== 'no file') f.push('thread: a parked task says why');
  const an = at(`## New\n\n## Done\n- 2026-12-23 ${LT.slice(2)} | OK. It is 20 px now.\n`).answer;
  if (!an || an.text !== 'It is 20 px now.' || an.date !== '2026-12-23' || !an.ok) f.push('thread: Answered with the role\'s words: ' + JSON.stringify(an));
  if (!at(T0, wait.list).answer || !/closed before/.test(at(`## Done\n${LT} | handoff closed\n`).answer.text)) f.push('thread: a task that left the queue');
  const two = addReply(th, target, { id: 'abc2', at: 2, text: 'And bolder', to: 'Builder' });
  if (two.length !== 1 || two[0].replies.length !== 2 || cleanThreads([null, {}, { key: 'a', replies: [] }]).length) f.push('thread: a second reply joins it');
  return f;
}

module.exports = { parseNeeds, actionIn, projectOf, lineOfKey, sameLine, parkedKey, safeName, answerText, answerLine, replyOfLine, looksSecret, refusal, dataText, replyRole, taskText, cleanTarget, cleanThreads, addReply, resolveThreads, MAX_FILE, MAX_REPLY, TASK_MAX, selfTest };
