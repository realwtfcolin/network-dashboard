'use strict';
// Handoff envelope: the one message shape agents use to pass work to each other, whatever engine they run on
// (Claude Code today, Codex later). Plain Node, no Electron, no file access: this module only builds, checks and
// renders envelopes. Nothing sends one yet; see notes/Codex Integration Plan.md for the mailbox that will.
//
// {
//   v: 1,
//   id: 'env-20261218-101500-ab12cd',       // unique, sortable
//   createdAt: '2026-12-18T16:15:00.000Z',
//   kind: 'task' | 'result' | 'question' | 'answer' | 'status',
//   from: { provider: 'claude', role: 'Project Manager' },
//   to:   { provider: 'codex',  role: 'Builder' },
//   replyTo: null | '<id of the envelope this answers>',
//   subject: 'one line',
//   body: 'plain text instructions or findings',
//   context: { project: 'Network Dashboard' | null, round: 'V1.2.51' | null, files: ['src/x.js'], links: ['[[Handoffs]]'] },
//   limits: { sandbox: 'read-only' | 'workspace-write', maxBudgetUsd: 5, timeoutMin: 45, noCommit: true, noPush: true, noDelete: true },
//   result: null | { ok: true, summary: '...', filesModified: [], costUsd: 0.4 }      // only on kind 'result'
// }
const KINDS = ['task', 'result', 'question', 'answer', 'status'];
const SANDBOXES = ['read-only', 'workspace-write'];
const MAX = { subject: 200, body: 20000, files: 50, links: 20 };
const one = (s, max) => String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const text = (s, max) => String(s == null ? '' : s).replace(/\r\n/g, '\n').trim().slice(0, max);
const party = (p) => ({ provider: one(p && p.provider, 20).toLowerCase() || 'claude', role: one(p && p.role, 80) });
const pad = (n, w = 2) => String(n).padStart(w, '0');

function newId(now = new Date(), rand = Math.random) {
  const d = now;
  return `env-${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}-${Math.floor(rand() * 0xffffff).toString(16).padStart(6, '0')}`;
}

// Builds a clean envelope from loose input (everything is trimmed, capped and defaulted to the safe value).
function create(input, now = new Date(), rand = Math.random) {
  const x = input || {}, c = x.context || {}, l = x.limits || {};
  const env = {
    v: 1,
    id: newId(now, rand),
    createdAt: now.toISOString(),
    kind: KINDS.includes(x.kind) ? x.kind : 'task',
    from: party(x.from),
    to: party(x.to),
    replyTo: x.replyTo ? one(x.replyTo, 60) : null,
    subject: one(x.subject, MAX.subject),
    body: text(x.body, MAX.body),
    context: {
      project: c.project ? one(c.project, 80) : null,
      round: c.round ? one(c.round, 40) : null,
      files: (Array.isArray(c.files) ? c.files : []).map((f) => one(f, 260)).filter(Boolean).slice(0, MAX.files),
      links: (Array.isArray(c.links) ? c.links : []).map((f) => one(f, 200)).filter(Boolean).slice(0, MAX.links),
    },
    limits: {
      sandbox: SANDBOXES.includes(l.sandbox) ? l.sandbox : 'read-only',
      maxBudgetUsd: Number.isFinite(Number(l.maxBudgetUsd)) && Number(l.maxBudgetUsd) > 0 ? Math.min(50, Number(l.maxBudgetUsd)) : 5,
      timeoutMin: Number.isInteger(l.timeoutMin) && l.timeoutMin > 0 ? Math.min(180, l.timeoutMin) : 45,
      noCommit: l.noCommit !== false, noPush: true, noDelete: true,   // pushing and deleting can never be switched on by an envelope
    },
    result: null,
  };
  if (env.kind === 'result') {
    const r = x.result || {};
    env.result = { ok: !!r.ok, summary: text(r.summary, 2000), filesModified: (Array.isArray(r.filesModified) ? r.filesModified : []).map((f) => one(f, 260)).filter(Boolean).slice(0, MAX.files), costUsd: Number.isFinite(Number(r.costUsd)) ? Number(r.costUsd) : null };
  }
  return env;
}

// Returns a list of problems ([] = valid). Used before an envelope is stored or handed to a provider.
function validate(env, knownProviders) {
  const p = [];
  if (!env || typeof env !== 'object') return ['not an object'];
  if (env.v !== 1) p.push('unknown version');
  if (!/^env-\d{8}-\d{6}-[0-9a-f]{6}$/.test(String(env.id || ''))) p.push('bad id');
  if (!KINDS.includes(env.kind)) p.push('bad kind');
  for (const side of ['from', 'to']) {
    const s = env[side];
    if (!s || !s.role) p.push(`${side}.role missing`);
    if (!s || !s.provider) p.push(`${side}.provider missing`);
    else if (Array.isArray(knownProviders) && !knownProviders.includes(s.provider)) p.push(`${side}.provider "${s.provider}" is not a registered provider`);
  }
  if (!env.subject) p.push('subject missing');
  if ((env.kind === 'task' || env.kind === 'question') && !env.body) p.push('body missing');
  if ((env.kind === 'result' || env.kind === 'answer') && !env.replyTo) p.push('replyTo missing');
  if (env.kind === 'result' && !env.result) p.push('result missing');
  if (!env.limits || !SANDBOXES.includes(env.limits.sandbox)) p.push('bad sandbox');
  if (env.limits && (env.limits.noPush !== true || env.limits.noDelete !== true)) p.push('push and delete must stay off');
  return p;
}

// The prompt text the receiving agent gets (same wording for every provider).
function toPrompt(env) {
  const L = env.limits, c = env.context, lines = [];
  lines.push(`${env.kind === 'task' ? 'Task' : env.kind[0].toUpperCase() + env.kind.slice(1)}: ${env.subject}`);
  lines.push(`From: ${env.from.role} (${env.from.provider}). You are working as the ${env.to.role}.`);
  if (c.project) lines.push(`Project: ${c.project}${c.round ? `, round ${c.round}` : ''}.`);
  if (c.files.length) lines.push('Files: ' + c.files.join(', '));
  if (c.links.length) lines.push('See: ' + c.links.join(', '));
  lines.push('', env.body, '');
  lines.push(`Rules: ${L.sandbox === 'read-only' ? 'read only, change no files' : 'you may edit files in the working folder'}. ${L.noCommit ? 'Do not commit. ' : ''}Do not push or delete anything. Do not ask questions.`);
  lines.push(`Reply in at most 5 lines: what you did or found, and the files you changed. (Envelope ${env.id})`);
  return lines.join('\n');
}

// One line for Claude/Agents/Handoffs.md, in the format every role already reads: "- date | from X | to Y | type | text".
function toHandoffLine(env, type = 'change') {
  const d = String(env.createdAt || '').slice(0, 10);
  const who = (s) => (s.provider && s.provider !== 'claude' ? `${s.role} (${s.provider})` : s.role).replace(/\|/g, '/');
  return `- ${d} | from ${who(env.from)} | to ${who(env.to)} | ${one(type, 20).replace(/\|/g, '/')} | ${one(env.subject, MAX.subject).replace(/\|/g, '/')} [${env.id}]`;
}

function selfTest() {
  const f = [];
  const now = new Date('2026-12-18T16:15:00Z');
  const e = create({ from: { provider: 'claude', role: 'Project Manager' }, to: { provider: 'Codex', role: 'Builder' }, subject: 'Review\nthe  runner', body: 'Read src/core/runner.js and list bugs.', context: { project: 'Network Dashboard', files: ['src/core/runner.js', ''] }, limits: { sandbox: 'danger-full-access', noPush: false, noDelete: false, maxBudgetUsd: 999 } }, now, () => 0.5);
  if (e.id !== 'env-20261218-161500-7fffff') f.push('id ' + e.id);
  if (e.subject !== 'Review the runner' || e.to.provider !== 'codex' || e.context.files.length !== 1) f.push('create did not clean the input');
  if (e.limits.sandbox !== 'read-only' || e.limits.noPush !== true || e.limits.noDelete !== true || e.limits.maxBudgetUsd !== 50 || e.limits.noCommit !== true) f.push('limits must default to the safe value');
  if (validate(e, ['claude', 'codex']).length) f.push('valid envelope rejected: ' + validate(e, ['claude', 'codex']).join(', '));
  if (!validate(e, ['claude']).some((x) => /not a registered provider/.test(x))) f.push('unknown provider accepted');
  if (!validate({ ...e, limits: { ...e.limits, noPush: false } }).length) f.push('push switched on was accepted');
  if (!validate(create({ kind: 'result', from: e.to, to: e.from, subject: 'done' }, now)).includes('replyTo missing')) f.push('result without replyTo accepted');
  const r = create({ kind: 'result', replyTo: e.id, from: e.to, to: e.from, subject: 'done', result: { ok: true, summary: 'Found 2 bugs.', costUsd: '0.4' } }, now);
  if (validate(r).length || r.result.costUsd !== 0.4) f.push('result envelope');
  if (validate(null).length !== 1 || !validate({}).length) f.push('garbage accepted');
  const p = toPrompt(e);
  if (!/^Task: Review the runner/.test(p) || !/working as the Builder/.test(p) || !/read only/.test(p) || !p.includes(e.id)) f.push('prompt text');
  const h = toHandoffLine(e);
  if (h !== '- 2026-12-18 | from Project Manager | to Builder (codex) | change | Review the runner [env-20261218-161500-7fffff]') f.push('handoff line: ' + h);
  // The line must parse with the same pattern src/core/vault.js uses for Handoffs.md.
  if (!/^-\s*(\d{4}-\d{2}-\d{2})\s*\|\s*from\s+(.+?)\s*\|\s*to\s+(.+?)\s*\|\s*([^|]+?)\s*\|\s*(.*)$/.test(h)) f.push('handoff line does not match the vault format');
  if (create({ subject: 'a|b', from: { role: 'A|B' }, to: { role: 'C' } }, now).subject !== 'a|b' || /\|.*\|.*\|.*\|.*\|/.test(toHandoffLine(create({ subject: 'a|b', from: { role: 'A' }, to: { role: 'C' } }, now)).replace(/^- \S+ \| from A \| to C \| change \| /, ''))) f.push('bar in subject breaks the handoff line');
  return f;
}

module.exports = { create, validate, toPrompt, toHandoffLine, newId, KINDS, SANDBOXES, selfTest };
