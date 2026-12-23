// `npm run ui:perf`: times frames on the Graph and Roles & Skills views (idle, dragging, resizing) in the real app. Read-only:
// a window opens for about 40 seconds. Needs `npm run ui:build` first (it loads dist-ui).
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const require = createRequire(import.meta.url);
const r = spawnSync(require('electron'), [path.join(import.meta.dirname, 'ui-perf-main.cjs')], { encoding: 'utf8', timeout: 200000 });
const lines = (r.stdout || '').split(/\r?\n/).filter((l) => l.startsWith('PERF ')).map((l) => l.slice(5));
console.log(lines.length ? lines.join('\n') : `no result (exit ${r.status}) ${(r.stderr || '').slice(-800)}`);
process.exit(lines.length ? 0 : 1);
