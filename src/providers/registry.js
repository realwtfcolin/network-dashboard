'use strict';
// Agent provider registry. Plain Node, no Electron.
// A provider is a plain object: { id, label, vendor, builtIn, models[], efforts[], capabilities{}, detect(), statusText() }.
// Today there is one working provider (Claude Code) and one seam (Codex). Everything that needs to know "which engine
// runs this" asks here, so adding an engine later means adding one file under src/providers/ and one register() call.
const claude = require('./claude').provider;
const codex = require('./codex').provider;

const providers = new Map();
const DEFAULT_ID = 'claude';

function register(p) {
  if (!p || typeof p.id !== 'string' || !/^[a-z][a-z0-9-]{1,20}$/.test(p.id)) throw new Error('Bad provider id.');
  if (typeof p.detect !== 'function' || typeof p.statusText !== 'function') throw new Error(`Provider ${p.id} needs detect() and statusText().`);
  providers.set(p.id, p);
  return p;
}
const get = (id) => providers.get(id) || null;
const list = () => Array.from(providers.values());
const isKnown = (id) => providers.has(id);

// settings: the "providers" object of settings.json, e.g. { codex: { enabled: true } }. Built-in providers are always on.
const isEnabled = (id, settings) => { const p = get(id); return !!p && (p.builtIn || !!(settings && settings[id] && settings[id].enabled === true)); };

// Status of every provider. Never throws: a provider whose detect() fails reads as not installed.
function statusAll(settings, env = process.env, platform = process.platform, has) {
  return list().map((p) => {
    let d;
    try { d = p.detect(env, platform, has, isEnabled(p.id, settings)); } catch { d = { id: p.id, installed: false, signedIn: false, state: 'not-installed' }; }
    let text = p.label + ': unknown', detail = '';
    try { text = p.statusText(d); detail = p.detailText ? p.detailText(d) : ''; } catch { /* keep the fallback text */ }
    const usable = !!(d.installed && isEnabled(p.id, settings) && (p.capabilities.task || p.capabilities.round));
    return { id: p.id, label: p.label, vendor: p.vendor, builtIn: !!p.builtIn, enabled: isEnabled(p.id, settings), installed: !!d.installed, signedIn: !!d.signedIn, state: d.state, usable, text, detail, capabilities: { ...p.capabilities }, models: p.models.slice(), efforts: p.efforts.slice() };
  });
}

// Which provider runs a piece of work. `want` may be a provider id from a role note or a task; anything that is not a
// usable provider falls back to Claude Code, so a missing or switched-off Codex can never block a run.
function resolve(want, kind, statuses) {
  const st = (statuses || []).find((s) => s.id === want);
  if (st && st.usable && st.capabilities[kind]) return st.id;
  return DEFAULT_ID;
}

// Provider that owns a model name ('' when unknown): used to label a role, never to start anything.
function providerOfModel(model) {
  const m = String(model || '').trim().toLowerCase();
  if (!m) return DEFAULT_ID;
  for (const p of list()) if (p.models.includes(m)) return p.id;
  if (/^(gpt|o\d|codex)/.test(m)) return 'codex';
  if (/^(claude|fable|mythos)/.test(m)) return 'claude';
  return '';
}

register(claude);
register(codex);

function selfTest() {
  const f = [];
  if (list().map((p) => p.id).join() !== 'claude,codex') f.push('expected providers claude and codex, got ' + list().map((p) => p.id).join());
  if (!isEnabled('claude', {}) || isEnabled('codex', {}) || isEnabled('codex', null) || !isEnabled('codex', { codex: { enabled: true } })) f.push('enabled rules');
  if (isEnabled('nope', { nope: { enabled: true } })) f.push('unknown provider enabled');
  const none = statusAll({}, { PATH: '' }, 'win32', () => false);
  const cx = none.find((s) => s.id === 'codex');
  if (!cx || cx.usable || cx.text !== 'Codex: not connected') f.push('codex status with nothing installed');
  // Even installed, signed in and switched on, Codex is not usable until it has a runner: work resolves to Claude.
  const all = statusAll({ codex: { enabled: true } }, { PATH: 'C:\\b', USERPROFILE: 'C:\\u' }, 'win32', () => true);
  if (all.find((s) => s.id === 'codex').usable) f.push('codex usable without a runner');
  if (resolve('codex', 'task', all) !== 'claude' || resolve('codex', 'task', none) !== 'claude' || resolve(undefined, 'round', none) !== 'claude' || resolve('nope', 'task', all) !== 'claude') f.push('resolve must fall back to claude');
  const fake = [{ id: 'codex', usable: true, capabilities: { task: true, round: false } }];
  if (resolve('codex', 'task', fake) !== 'codex' || resolve('codex', 'round', fake) !== 'claude') f.push('resolve with a usable provider');
  if (providerOfModel('Sonnet') !== 'claude' || providerOfModel('gpt-5-codex') !== 'codex' || providerOfModel('') !== 'claude' || providerOfModel('zzz') !== '') f.push('providerOfModel');
  try { register({ id: 'Bad Id', detect() {}, statusText() {} }); f.push('bad provider id accepted'); } catch {}
  try { register({ id: 'half' }); f.push('provider without detect accepted'); } catch {}
  const broken = { id: 'selftest-broken', label: 'B', vendor: 'x', models: [], efforts: [], capabilities: {}, detect() { throw new Error('boom'); }, statusText() { return 'B: ?'; } };
  register(broken);
  try { if (statusAll({}).find((s) => s.id === 'selftest-broken').installed) f.push('throwing provider reported installed'); } catch (e) { f.push('statusAll threw: ' + e.message); }
  providers.delete('selftest-broken');
  return f;
}

module.exports = { register, get, list, isKnown, isEnabled, statusAll, resolve, providerOfModel, DEFAULT_ID, selfTest };
