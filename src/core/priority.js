'use strict';
// Low / Medium / High per project. Each level maps to a model and effort per role from the table in the
// Model and Effort Guide (parsed by vault.js into priorityTable). The dashboard only reads that table.
const LEVELS = {
  auto: { label: 'Auto', gauge: 0, desc: 'Each step uses the level the task needs (Plan, Build and Review can differ).' },
  low: { label: 'Low', gauge: 1, desc: 'Every agent on its Low setting (cheapest).' },
  medium: { label: 'Medium', gauge: 2, desc: 'Every agent on its own default setting.' },
  high: { label: 'High', gauge: 3, desc: 'Every agent on its High setting (stronger model, more of your usage).' },
};
const MIGRATE = { light: 'low', normal: 'medium', heavy: 'high', allout: 'high' };
const MODELS = ['haiku', 'sonnet', 'opus'], EFFORTS = ['low', 'medium', 'high'];
const norm = (v) => String(v || '').trim().toLowerCase();
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const isLevel = (l) => Object.prototype.hasOwnProperty.call(LEVELS, l);
const migrate = (l) => (isLevel(l) ? l : Object.prototype.hasOwnProperty.call(MIGRATE, l) ? MIGRATE[l] : 'auto');

function shift(ladder, value, by) {
  const i = ladder.indexOf(norm(value));
  if (i < 0) return '';
  const j = Math.min(ladder.length - 1, Math.max(0, i + by));
  return j === i ? '' : ladder[j];
}

// Effective { model, effort } for a role at a level (table first, relative fallback), '' = unknown.
function effective(level, table, role) {
  const r = role || {};
  const cell = table && r.title && table[r.title] && table[r.title][level];
  if (cell && MODELS.includes(norm(cell.model)) && EFFORTS.includes(norm(cell.effort))) return { model: norm(cell.model), effort: norm(cell.effort) };
  const m = MODELS.includes(norm(r.model)) ? norm(r.model) : '', e = EFFORTS.includes(norm(r.effort)) ? norm(r.effort) : '';
  if (level === 'low') return { model: m, effort: shift(EFFORTS, e, -1) || e };
  if (level === 'high') return { model: shift(MODELS, m, +1) || m, effort: e };
  return { model: m, effort: e };
}

// '' where the value equals the role's own default (nothing to override).
function roleOverride(level, table, role) {
  const r = role || {}, eff = effective(level, table, r);
  return { model: eff.model && eff.model !== norm(r.model) ? eff.model : '', effort: eff.effort && eff.effort !== norm(r.effort) ? eff.effort : '' };
}

function overridesFor(level, table, pmRole, builderRole) {
  const lv = migrate(level), pm = roleOverride(lv, table, pmRole), b = roleOverride(lv, table, builderRole);
  return { pmModel: pm.model, pmEffort: pm.effort, builderModel: b.model, builderEffort: b.effort };
}

function describe(level, table, pmRole, builderRole) {
  const lv = migrate(level), L = LEVELS[lv].label;
  const fmt = (role) => { const e = effective(lv, table, role); return `${cap(e.model) || 'default'} ${e.effort || 'default'}`; };
  const pm = fmt(pmRole), b = fmt(builderRole);
  if (lv === 'auto') return 'Each step uses the level the task needs: Plan from the pending changes, Build from the round\'s recommended level, Review one step lighter.';
  return lv === 'medium' ? `Every agent on its own setting: Builder ${b}, Project Manager ${pm}.` : `Every agent on its ${L} setting: Builder ${b}, Project Manager ${pm}.`;
}

// Section of a project's TWEAKS.md for a round: heading `## <round>:` or `## <round> ` (exact heading first).
function roundSection(text, round) {
  const r = String(round || '').trim();
  if (!r || /^none$/i.test(r) || typeof text !== 'string') return null;
  const lines = text.split(/\r?\n/), esc = r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('^##\\s+' + esc + '(?::|\\s|$)', 'i');
  const i = lines.findIndex((l) => re.test(l));
  if (i < 0) return null;
  let j = i + 1;
  while (j < lines.length && !/^##\s/.test(lines[j]) && !/^---\s*$/.test(lines[j])) j++;
  return lines.slice(i, j).join('\n');
}

function recommendedPriority(tweaksText, round) {
  const sec = roundSection(tweaksText, round);
  if (!sec) return null;
  const m = sec.match(/\*\*Recommended priority:\s*(low|medium|high)\s*\*\*\s*(?:\(([^)]*)\))?/i);
  return m ? { level: m[1].toLowerCase(), reason: (m[2] || '').trim() } : null;
}

// V1.5.46: model and effort written in the note after the priority word, e.g. "(Sonnet high)" or "(Debugger first, then Builder, Sonnet medium)".
// Pure. Returns { model, effort, warn }: '' where nothing usable; warn names an unsupported word (the note is then ignored for it).
function parseModelNote(reason) {
  const s = String(reason || '').toLowerCase(), out = { model: '', effort: '', warn: '' };
  if (!s.trim()) return out;
  const bad = [];
  for (const m of s.matchAll(/\b(opus|sonnet|haiku|fable|gpt|gemini)\s+(low|medium|high|max|xhigh|[a-z]+)\b/g)) {
    const mod = m[1], eff = m[2];
    if (!MODELS.includes(mod)) { bad.push(mod); continue; }
    if (!EFFORTS.includes(eff)) { bad.push(`${mod} ${eff}`); continue; }
    if (!out.model) { out.model = mod; out.effort = eff; }
  }
  if (!out.model && bad.length) out.warn = `unsupported model or effort in the priority note (${bad[0]}); ignored`;
  return out;
}
// The note's model and effort for a round when the run level is Auto; a manual level (low/medium/high) never uses it.
function noteFor(level, tweaksText, round) {
  if (migrate(level) !== 'auto') return { model: '', effort: '', warn: '' };
  const rec = recommendedPriority(tweaksText, round);
  return rec ? parseModelNote(rec.reason) : { model: '', effort: '', warn: '' };
}

function guessPriority(sectionText) {
  const s = String(sectionText || '');
  if (/\b(art|redesign|visual overhaul|rework|refactor)\b/i.test(s)) return { level: 'high', reason: 'guess' };
  const bullets = s.split('\n').filter((l) => /^\s*-\s+\S/.test(l)).length;
  if (bullets <= 3 && /\b(wording|layout|docs?)\b/i.test(s)) return { level: 'low', reason: 'guess' };
  return { level: 'medium', reason: 'guess' };
}

// Suggestion: written line first, else a guess from the round text, else from the pending change count.
// Always returns Low, Medium or High (never null).
function suggest(tweaksText, round, pending) {
  const sec = roundSection(tweaksText, round);
  if (sec) return recommendedPriority(tweaksText, round) || guessPriority(sec);
  const n = Number(pending) || 0;
  return { level: n >= 6 ? 'high' : n >= 3 ? 'medium' : 'low', reason: 'guess' };
}

// Auto (R5z18): the level of each step, mirroring run-round.mjs `stepLevel`.
// Plan: High for 6+ pending changes, Low for 1-2 with no current round, else Medium (null when there is nothing to plan).
// Build: the round's Recommended priority line, Medium when missing (null when no round yet).
// Review: Low for Low and Medium rounds, Medium for High rounds.
function autoPlan(tweaksText, round, pending) {
  const n = Number(pending) || 0, none = !round || /^(none|n\/?a)$/i.test(String(round).trim());
  const plan = n <= 0 ? null : n >= 6 ? 'high' : n <= 2 && none ? 'low' : 'medium';
  const rec = none ? null : recommendedPriority(tweaksText, round);
  const build = none ? null : rec ? rec.level : 'medium';
  const review = build ? (build === 'high' ? 'medium' : 'low') : null;
  return { plan, build, review };
}
function autoCaption(a) {
  const x = a || {}, parts = [];
  parts.push(x.build ? `Build on ${cap(x.build)}` : 'Build decided after planning');
  if (x.plan) parts.push(`Plan on ${cap(x.plan)}`);
  return 'Auto: ' + parts.join(', ');
}

function selfTest() {
  const f = [];
  const eq = (a, b, why) => { if (JSON.stringify(a) !== JSON.stringify(b)) f.push(`${why}: ${JSON.stringify(a)}`); };
  const PM = { title: 'Project Manager', model: 'Sonnet', effort: 'medium' }, B = { title: 'Builder', model: 'Sonnet', effort: 'medium' };
  const T = {
    'Project Manager': { low: { model: 'sonnet', effort: 'low' }, medium: { model: 'sonnet', effort: 'medium' }, high: { model: 'opus', effort: 'medium' } },
    Builder: { low: { model: 'sonnet', effort: 'low' }, medium: { model: 'sonnet', effort: 'medium' }, high: { model: 'opus', effort: 'high' } },
  };
  eq(overridesFor('low', T, PM, B), { pmModel: '', pmEffort: 'low', builderModel: '', builderEffort: 'low' }, 'low');
  eq(overridesFor('medium', T, PM, B), { pmModel: '', pmEffort: '', builderModel: '', builderEffort: '' }, 'medium');
  eq(overridesFor('high', T, PM, B), { pmModel: 'opus', pmEffort: '', builderModel: 'opus', builderEffort: 'high' }, 'high');
  // missing table: relative fallback
  eq(overridesFor('low', {}, PM, B), { pmModel: '', pmEffort: 'low', builderModel: '', builderEffort: 'low' }, 'no table low');
  eq(overridesFor('high', null, PM, B), { pmModel: 'opus', pmEffort: '', builderModel: 'opus', builderEffort: '' }, 'no table high');
  eq(overridesFor('medium', null, PM, B), { pmModel: '', pmEffort: '', builderModel: '', builderEffort: '' }, 'no table medium');
  // malformed cell (unknown model) falls back to the relative rule
  eq(overridesFor('high', { Builder: { high: { model: 'weird', effort: 'x' } } }, PM, B).builderModel, 'opus', 'malformed cell');
  eq(overridesFor('high', T, null, { title: 'Builder', model: 'weird', effort: 'x' }), { pmModel: '', pmEffort: '', builderModel: 'opus', builderEffort: 'high' }, 'missing role / unknown defaults');
  eq(describe('high', T, PM, B), 'Every agent on its High setting: Builder Opus high, Project Manager Opus medium.', 'describe high');
  eq(describe('low', T, PM, B), 'Every agent on its Low setting: Builder Sonnet low, Project Manager Sonnet low.', 'describe low');
  // migration of old saved levels
  eq(['light', 'normal', 'heavy', 'allout', 'junk', undefined, 'auto'].map(migrate), ['low', 'medium', 'high', 'high', 'auto', 'auto', 'auto'], 'migrate');
  eq(overridesFor('auto', T, PM, B), { pmModel: '', pmEffort: '', builderModel: '', builderEffort: '' }, 'auto has no overrides');
  // Auto rules (mirror run-round.mjs)
  const AT = '## R1: A\n**Recommended priority: High** (big)\n## R2: B\n- x\n## R3: C\n**Recommended priority: Low**\n';
  eq(autoPlan(AT, 'R1', 3), { plan: 'medium', build: 'high', review: 'medium' }, 'auto high round');
  eq(autoPlan(AT, 'R2', 0), { plan: null, build: 'medium', review: 'low' }, 'auto missing line');
  eq(autoPlan(AT, 'R3', 1), { plan: 'medium', build: 'low', review: 'low' }, 'auto low round, open round plans on medium');
  eq(autoPlan(AT, 'none', 2), { plan: 'low', build: null, review: null }, 'auto plan low');
  eq(autoPlan(AT, 'none', 7).plan, 'high', 'auto plan high');
  eq(autoPlan(AT, '', 4).plan, 'medium', 'auto plan medium');
  eq(autoCaption(autoPlan(AT, 'R1', 3)), 'Auto: Build on High, Plan on Medium', 'auto caption');
  eq(autoCaption(autoPlan(AT, 'none', 2)), 'Auto: Build decided after planning, Plan on Low', 'auto caption no round');
  const TW = '## R5w: Thing\n\n**Recommended priority: High** (big)\n- a\n\n## R5x: Other\n- x\n- y\nOnly wording here.\n\n## R5y-fix: Z\n**Recommended priority: low**\n';
  eq(recommendedPriority(TW, 'R5w'), { level: 'high', reason: 'big' }, 'rec');
  eq(recommendedPriority(TW, 'R5y-fix'), { level: 'low', reason: '' }, 'rec lowercase');
  eq(recommendedPriority(TW, 'R5x'), null, 'rec none');
  eq(recommendedPriority(TW, 'none'), null, 'rec round none');
  eq(guessPriority('## R9\n- a\n- b\nwording only').level, 'low', 'guess low');
  eq(guessPriority('## R9\nA visual overhaul').level, 'high', 'guess high');
  eq(guessPriority('## R9\n- a\n- b\n- c\n- d\nlogic').level, 'medium', 'guess medium');
  eq(suggest(TW, 'R5x'), { level: 'low', reason: 'guess' }, 'suggest guess');
  eq(suggest(TW, 'R5w').level, 'high', 'suggest rec');
  eq(suggest(TW, 'R7', 0), { level: 'low', reason: 'guess' }, 'suggest missing, 0 pending');
  eq(suggest(TW, 'none', 4).level, 'medium', 'suggest none, 4 pending');
  eq(suggest('', '', 9).level, 'high', 'suggest empty, 9 pending');
  eq(suggest(null, null, undefined).level, 'low', 'suggest nothing');
  for (const [t, r, n] of [[TW, 'R5w', 0], [TW, 'R5x', 1], [TW, 'zzz', 5], ['', null, 7], [undefined, 'none', 'x']]) if (!['low', 'medium', 'high'].includes(suggest(t, r, n).level)) f.push('suggest not a level');
  // V1.5.46 model and effort note
  eq(parseModelNote('Sonnet high'), { model: 'sonnet', effort: 'high', warn: '' }, 'note sonnet high');
  eq(parseModelNote('Debugger first, then Builder, Opus medium'), { model: 'opus', effort: 'medium', warn: '' }, 'note opus medium');
  eq(parseModelNote('big'), { model: '', effort: '', warn: '' }, 'note none');
  eq(parseModelNote('').model, '', 'note empty');
  eq(parseModelNote('Sonnet turbo').warn !== '' && parseModelNote('Sonnet turbo').model === '', true, 'note bad word');
  const NT = '## R1: A\n**Recommended priority: Medium** (Sonnet high)\n';
  eq(noteFor('auto', NT, 'R1'), { model: 'sonnet', effort: 'high', warn: '' }, 'auto uses note');
  eq(noteFor('high', NT, 'R1').model, '', 'manual wins over note');
  eq(noteFor('auto', NT, 'R9').model, '', 'no round, no note');
  if (Object.keys(LEVELS).length !== 4 || !isLevel('high') || !isLevel('auto') || isLevel('toString') || isLevel('allout')) f.push('levels');
  return f;
}

module.exports = { LEVELS, effective, overridesFor, describe, isLevel, migrate, recommendedPriority, parseModelNote, noteFor, guessPriority, suggest, autoPlan, autoCaption, selfTest };
