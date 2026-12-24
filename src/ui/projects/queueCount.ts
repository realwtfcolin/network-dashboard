// V1.5.153-1: the Projects button's "queued" number, from the same lists the queues show: queue:list (every project's open
// rounds; parked-only ones are not in it) and queue:tasks (General, Debugging, Vault check; parked and finished rows skipped).
import { useEffect, useState } from 'react';
import { api } from '../api';
import { onQueueChange } from './queueLive';

export interface QueueCount { n: number; text: string; note: string }

export function useQueueCount(): QueueCount {
  const [c, setC] = useState({ rounds: 0, tasks: 0 });
  useEffect(() => {
    let live = true;
    const load = () => {
      void Promise.all([api.queueList(), api.queueTasks()]).then(([r, t]) => {
        if (!live) return;
        setC((old) => ({
          rounds: r && r.ok ? Object.values(r.items).reduce((s, q) => s + (q.total || 0), 0) : old.rounds,
          tasks: t && t.ok ? [...t.general, ...t.debug, ...t.vault].filter((x) => x.state === 'waiting').length : old.tasks,
        }));
      }).catch(() => { /* keep the last count */ });
    };
    load();
    const off = onQueueChange(load);
    return () => { live = false; off(); };
  }, []);
  const n = c.rounds + c.tasks, s = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`;
  return { n, text: n > 99 ? '99+' : String(n), note: `${n} queued: ${s(c.rounds, 'round')}, ${s(c.tasks, 'task')}` };
}
