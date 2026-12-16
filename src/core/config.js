'use strict';
// Tunable numbers and colors for the whole app (one named object).
const CONFIG = {
  DEBOUNCE_MS: 300,
  LOCK_MAX_MS: 3 * 3600e3,
  DOT_MS: 1600,         // one trip of the animated dot
  LIVE_POLL_MS: 1000,   // run-log tail and lock check
  MAX_ROUNDS: 10,
  STARTUP_PROMPT: 'Read CLAUDE.md and Projects/Central Information Network/Claude Home.md first. Then list every project under Projects with its CURRENT ROUND and its number of new pending changes, mention any PAUSED files and any Open lines in Handoffs addressed to Colin, and wait for my instructions. Follow the Token Efficiency Rules.',
  NOW_REFRESH_MS: 10000, // refresh of the elapsed time in the Right now panel
  CONSOLE_MAX_LINES: 2000,
  REFRESH_POLL_MS: 5000, // backup check for vault changes if a watcher drops an event
  CAPS: { builderUsd: 15, pmUsd: 3 }, // per-step spending caps (defaults in run-round.mjs)
  COLORS: {
    active: '#7DF9C8',
    agent: '#A855F7',
    colin: '#F5C542',
    projectByName: { 'Network Dashboard': '#FF6FA8', 'Clip N Farm': '#4CAF50' },
    projectCycle: ['#FF6FA8', '#A3E635', '#FF7F6B', '#6366F1'],
    edge: { handoff: '#9C8AC8', message: '#F59E0B', inbox: '#F5C542', plan: '#7DB3FF', build: '#5EEAD4' },
    // Handoff tag badges: color, text symbol, label and the one-letter marker on the graph.
    tag: {
      lesson: { color: '#4ADE80', icon: '✦', label: 'LESSON', letter: 'L' },
      change: { color: '#FB923C', icon: '⚒', label: 'CHANGE', letter: 'C' },
      finding: { color: '#60A5FA', icon: '⌕', label: 'FINDING', letter: 'F' },
      other: { color: '#F59E0B', icon: '•', label: 'NOTE', letter: 'N' },
    },
    needs: { color: '#FF5A36', icon: '⚠', label: 'NEEDS YOUR OK' },
  },
  GRAPH: { agentR: 26, colinR: 30, projectR: 26, minZoom: 0.2, maxZoom: 3, fitPad: 90, ringMin: 240, ringPer: 42, curveMax: 40, fan: 22, avoidStep: 28, clearance: 14, tipGap: 1.2, badgeOff: 18 },
};

function selfTest() {
  const f = [];
  if (!/^#[0-9A-Fa-f]{6}$/.test(CONFIG.COLORS.agent)) f.push('agent color invalid');
  if (!CONFIG.COLORS.projectCycle.length) f.push('projectCycle empty');
  return f;
}

module.exports = { CONFIG, selfTest };
