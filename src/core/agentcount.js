'use strict';
// V1.6.12: how many agents each provider has (also the most that run at once) and the "Agents vs usage" table. Plain
// Node: the rules and maths are pure; only read(), readList() and file() touch the one small file the dashboard writes.
// V1.6.17: the file holds each provider's agent numbers ({ claude: [1, 3] }), so any one agent can be removed.
const fs = require('fs');
const path = require('path');

const AGENTS = {
  MAX: 5, ASK_ABOVE: 3, FILE: 'agent-count.json', LAST_WHY: 'At least one agent is always needed.',
  FIVE_PER_HOUR: 12, WEEK_PER_HOUR: 1.2,   // estimate: percent per agent-hour, until readings say otherwise
  STOP_AT: 90, COMFORTABLE_H: 3.5, HEAVY_H: 2,
  SAMPLE_MS: 60e3, COVER_MS: 150e3, KEEP_MS: 7 * 86400e3, INTERVAL_MAX_MS: 5 * 3600e3, MIN_AGENT_HOURS: 0.1,
};

const file = (automation) => path.join(automation, AGENTS.FILE);

/** One saved entry as sorted agent numbers. A plain number is the old control's: its 3 was the default, so it is now 1. */
function listOf(saved) {
  if (Array.isArray(saved)) return [...new Set(saved.filter((n) => Number.isInteger(n) && n >= 1 && n <= AGENTS.MAX))].sort((a, b) => a - b);
  const n = Math.floor(Number(saved));
  return Array.from({ length: n >= 1 && n !== 3 ? Math.min(n, AGENTS.MAX) : 1 }, (_, i) => i + 1);
}
/** The remembered agents of one provider; one agent when nothing (or nonsense) is saved. */
function readList(automation, provider = 'claude') {
  try { return listOf(JSON.parse(fs.readFileSync(file(automation), 'utf8'))[provider]); } catch { return [1]; }
}
/** How many of that provider's agents may run at once. */
const read = (automation, provider = 'claude') => readList(automation, provider).length;

/**
 * lists: { provider: [n] } of the connected providers. what: { add: true } or { remove: n }.
 * Returns { list } for that provider, or { error }.
 */
function change(lists, provider, what) {
  const list = lists[provider];
  if (!list) return { error: 'That provider is not connected.' };
  if (what && what.add === true) {
    if (list.length >= AGENTS.MAX) return { error: `A provider has at most ${AGENTS.MAX} agents.` };
    let n = 1;
    while (list.includes(n)) n++;
    return { list: [...list, n].sort((a, b) => a - b) };
  }
  if (!what || !list.includes(what.remove)) return { error: 'That agent is already removed.' };
  if (Object.values(lists).reduce((sum, l) => sum + l.length, 0) <= 1) return { error: AGENTS.LAST_WHY };
  return { list: list.filter((n) => n !== what.remove) };
}

// Agent-hours between two times from samples [{ t, n }], or null when the app was not watching the whole time.
function agentHours(samples, from, to) {
  const inside = samples.filter((s) => s.t >= from && s.t <= to);
  let at = from, sum = 0;
  for (const s of inside) {
    if (s.t - at > AGENTS.COVER_MS) return null;
    sum += s.n * (s.t - at); at = s.t;
  }
  if (!inside.length || to - at > AGENTS.COVER_MS) return null;
  return (sum + inside[inside.length - 1].n * (to - at)) / 3600e3;
}

/** points: Usage Log points; samples: sorted agent counts. Returns { five, week, readings } per agent-hour. */
function learnRate(points, samples) {
  const real = (points || []).filter((p) => p.hasTime && !p.est).sort((a, b) => a.t - b.t);
  let five = 0, week = 0, hours = 0;
  const used = new Set();
  for (let i = 1; i < real.length; i++) {
    const a = real[i - 1], b = real[i];
    if (b.t <= a.t || b.t - a.t > AGENTS.INTERVAL_MAX_MS || b.fiveHour < a.fiveHour || b.weekly < a.weekly) continue;   // too far apart, or a window reset
    const h = agentHours(samples || [], a.t, b.t);
    if (h == null || h < AGENTS.MIN_AGENT_HOURS) continue;
    five += b.fiveHour - a.fiveHour; week += b.weekly - a.weekly; hours += h; used.add(a).add(b);
  }
  const learned = five > 0;
  return { five: learned ? five / hours : AGENTS.FIVE_PER_HOUR, week: learned && week > 0 ? week / hours : AGENTS.WEEK_PER_HOUR, readings: learned ? used.size : 0 };
}

const verdict = (hours) => (hours >= AGENTS.COMFORTABLE_H ? 'Comfortable' : hours >= AGENTS.HEAVY_H ? 'Heavy' : 'Too many');

/** The table: rows for 1 to 5 agents, the recommended count (most that are Comfortable) and what it rests on. */
function matrix(rate) {
  const rows = [];
  for (let n = 1; n <= AGENTS.MAX; n++) {
    const five = n * rate.five, hours = AGENTS.STOP_AT / five;
    rows.push({ n, five, hours, week: n * rate.week, verdict: verdict(hours) });
  }
  const good = rows.filter((r) => r.verdict === 'Comfortable');
  return { rows, recommended: good.length ? good[good.length - 1].n : 1, readings: rate.readings };
}

function selfTest() {
  const f = [];
  const saved = [undefined, 0, 3, 2, 9, [], [3, 1, 3, 9]].map((x) => listOf(x).join('')).join('|');
  if (saved !== '1|1|1|12|12345||13') f.push('saved agents ' + saved);
  if (read(path.join(__dirname, 'no-such-folder')) !== 1) f.push('missing file gives one agent');
  if (change({ claude: [1] }, 'claude', { remove: 1 }).error !== AGENTS.LAST_WHY) f.push('the last agent stays');
  if (change({ claude: [1], gemini: [1] }, 'claude', { remove: 1 }).list?.length !== 0) f.push('a provider may be empty while another has one');
  if (change({ claude: [1, 3] }, 'claude', { add: true }).list?.join() !== '1,2,3') f.push('add takes the lowest free number');
  if (change({ claude: [1, 3] }, 'claude', { remove: 3 }).list?.join() !== '1') f.push('remove that one agent');
  if (!change({ claude: [1, 2, 3, 4, 5] }, 'claude', { add: true }).error || !change({ claude: [1] }, 'chatgpt', { add: true }).error) f.push('at most 5, connected only');
  const m = matrix(learnRate([], []));
  if (m.rows.length !== 5 || m.recommended !== 2 || m.readings !== 0) f.push('estimate table ' + m.recommended);
  if (m.rows.map((r) => r.verdict).join() !== 'Comfortable,Comfortable,Heavy,Too many,Too many') f.push('verdicts');
  const t0 = 1e9, samples = Array.from({ length: 61 }, (_, i) => ({ t: t0 + i * 60e3, n: 2 }));
  const p = (min, fiveHour, weekly) => ({ t: t0 + min * 60e3, hasTime: true, fiveHour, weekly });
  const r = learnRate([p(0, 10, 1), p(60, 30, 3)], samples);
  if (Math.abs(r.five - 10) > 1e-9 || Math.abs(r.week - 1) > 1e-9 || r.readings !== 2) f.push('learned rate ' + JSON.stringify(r));
  if (learnRate([p(0, 10, 1), p(60, 30, 3)], samples.slice(0, 20)).readings !== 0) f.push('uncovered time must not count');
  if (learnRate([p(0, 90, 1), p(60, 5, 3)], samples).readings !== 0) f.push('a window reset must not count');
  return f;
}

module.exports = { AGENTS, listOf, change, file, readList, read, agentHours, learnRate, matrix, selfTest };
