'use strict';
// Tunable numbers and colors for the whole app (one named object).
const CONFIG = {
  DEBOUNCE_MS: 300,
  NEW_UI_ACRYLIC: false, // V1.3.4-5: try Windows 11 acrylic behind the new UI window; OFF (looks sloppy until proven otherwise)
  LOCK_MAX_MS: 3 * 3600e3,
  DOT_MS: 1600,         // one trip of the animated dot
  LIVE_POLL_MS: 1000,   // run-log tail and lock check
  MAX_ROUNDS: 10,
  STARTUP_PROMPT: 'Read CLAUDE.md and Claude/Claude Home.md first. Then list every project under Projects with its CURRENT ROUND and its number of new pending changes, mention any PAUSED files and any Open lines in Handoffs addressed to Colin, and wait for my instructions. Follow the Token Efficiency Rules.',
  NOW_REFRESH_MS: 10000, // refresh of the elapsed time in the Right now panel
  TIMER_LIMITS: { yellowMs: 10 * 60000, redMs: 30 * 60000 }, // V1.2.43: Right now timer turns yellow, then red
  CONSOLE_MAX_LINES: 2000,
  REFRESH_POLL_MS: 5000, // backup check for vault changes if a watcher drops an event
  GIT_LIMITS: { aheadRed: 5, changedRed: 15 }, // V1.2.24: git tags turn red at or above these counts
  STOP_WAIT_MS: 60000, // V1.2.36: a graceful Stop that has not ended by then becomes a forced stop
  AGENT_LANES_MAX: 3, // V1.2.54: most assistant lanes (Subagents tab Deploy) running at once; same as Fan Out
  SUBAGENT_SLOTS: 4, // V1.2.60: Subagent slots shown in the Subagents tab (3 to 5)
  GT_AUTO_MAX_TASKS: 25, // V1.2.44: General tasks Auto run does at most this many tasks per run
  CAPS: { builderUsd: 15, pmUsd: 3 }, // per-step spending caps (defaults in run-round.mjs)
  // V1.3.6: remote access server (off by default; binds 127.0.0.1 only; Tailscale serve forwards to it)
  REMOTE: { PORT: 5190, TOKEN_HOURS: 168, RATE_MAX: 30, RATE_WINDOW_MS: 10000, BODY_MAX: 64 * 1024, SSE_PING_MS: 25000 },
  COLORS: {
    active: '#7DF9C8',
    agent: '#8C929B',
    colin: '#F5C542',
    projectByName: { 'Network Dashboard': '#FF6FA8', 'Clip N Farm': '#4CAF50' },
    projectCycle: ['#FF6FA8', '#A3E635', '#FF7F6B', '#6366F1'],
    edge: { handoff: '#8C929B', message: '#F59E0B', inbox: '#F5C542', plan: '#7DB3FF', build: '#5EEAD4' },
    // Handoff tag badges: color, text symbol, label and the one-letter marker on the graph.
    tag: {
      lesson: { color: '#4ADE80', icon: '✦', label: 'LESSON', letter: 'L' },
      change: { color: '#FB923C', icon: '⚒', label: 'CHANGE', letter: 'C' },
      finding: { color: '#60A5FA', icon: '⌕', label: 'FINDING', letter: 'F' },
      note: { color: '#C084FC', icon: '✎', label: 'NOTE', letter: 'N' },   // V1.2.56-5: purple, distinct from lesson green, change orange, finding blue
      other: { color: '#F59E0B', icon: '•', label: 'NOTE', letter: 'N' },
    },
    needs: { color: '#FF5A36', icon: '⚠', label: 'NEEDS YOUR OK' },
  },
  // V1.6.14-3: an agent's colour is its AI provider's: Claude orange, ChatGPT mint green, Gemini light blue.
  AGENT_COLORS: { claude: '#FF9A4D', chatgpt: '#74E8B8', gemini: '#8FD0FF' },
  GRAPH: { agentR: 26, colinR: 30, assistantR: 36, toolR: 20, projectR: 26, minZoom: 0.2, maxZoom: 3, fitPad: 90, ringMin: 240, ringPer: 42, curveMax: 40, fan: 22, avoidStep: 28, clearance: 14, tipGap: 1.2, badgeOff: 18 },
};

// 0 = green, 1 = amber, 2 = red (same rule as GhRow.level in the renderer).
function gitLevel(count, limit) { return !count ? 0 : count >= limit ? 2 : 1; }

function selfTest() {
  const f = [];
  const L = CONFIG.GIT_LIMITS;
  for (const [n, lim] of [[L.aheadRed, 'aheadRed'], [L.changedRed, 'changedRed']].map((x) => [x[1], x[0]])) {
    if (gitLevel(0, lim) !== 0 || gitLevel(1, lim) !== 1 || gitLevel(lim - 1, lim) !== (lim > 1 ? 1 : 0) || gitLevel(lim, lim) !== 2 || gitLevel(lim + 7, lim) !== 2) f.push('gitLevel wrong for ' + n);
  }
  if (!/^#[0-9A-Fa-f]{6}$/.test(CONFIG.COLORS.agent)) f.push('agent color invalid');
  if (!CONFIG.COLORS.projectCycle.length) f.push('projectCycle empty');
  return f;
}

module.exports = { CONFIG, gitLevel, selfTest };
