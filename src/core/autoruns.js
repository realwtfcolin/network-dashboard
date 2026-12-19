'use strict';
// V1.3.18: which projects have an Auto run (Run until done) going that this dashboard started. Kept in the main
// process so every window, a reload and the remote link see the same state (sent in vault:load as `autoRuns`).
// A graceful stop of an Auto run turns Auto off at once (the step in progress still finishes); the run's exit clears it.
const on = new Set();

const add = (project) => { if (project) on.add(String(project)); };
const remove = (project) => on.delete(String(project));
const has = (project) => on.has(String(project));
const list = () => [...on];

function selfTest() {
  const f = [];
  add('A'); add('A'); add('');
  if (list().length !== 1 || !has('A')) f.push('add once, ignore empty');
  if (!remove('A') || has('A') || remove('A')) f.push('remove');
  return f;
}

module.exports = { add, remove, has, list, selfTest };
