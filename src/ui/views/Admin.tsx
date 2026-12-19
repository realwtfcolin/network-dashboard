// V1.3.15: Admin tab with three sub-tabs: Console, History, Controls. Local window only for the file and run controls;
// the console follows the run events the window already receives (so it also works in the remote web app).
import { useState } from 'react';
import { Segmented } from '../components/Segmented';
import { Console } from '../admin/Console';
import { History } from '../admin/History';
import { Controls } from '../admin/Controls';
import { startConsoleStore } from '../admin/consoleStore';
import { jumpToReport } from '../admin/jump';
import '../admin/admin.css';

startConsoleStore();   // listen from the first load, so the console already holds what ran before it was opened

type Sub = 'Console' | 'History' | 'Controls';

export function Admin({ onOpenReport }: { onOpenReport: () => void }) {
  const [sub, setSub] = useState<Sub>('Console');
  return (
    <div className="ad-root">
      <div className="ad-tabs"><Segmented<Sub> ariaLabel="Admin section" value={sub} onChange={setSub} options={[{ value: 'Console', label: 'Console' }, { value: 'History', label: 'History' }, { value: 'Controls', label: 'Controls' }]} /></div>
      <div className="ad-body">
        {sub === 'Console' ? <Console /> : sub === 'History' ? <History openReport={(p, f, a) => { jumpToReport(p, f, a); onOpenReport(); }} /> : <Controls />}
      </div>
    </div>
  );
}
