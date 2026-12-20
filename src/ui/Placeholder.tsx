// V1.3.0 (R7a): placeholder card for each view until later rounds fill it in.
// The Overview one also shows the glass components so the look can be checked.
import { useState } from 'react';
import { Glass } from './components/Glass';
import { Chip } from './components/Chip';
import { Button } from './components/Button';
import { Segmented } from './components/Segmented';
import { Badge } from './components/Badge';
import { Toast } from './components/Toast';
import { Modal } from './components/Modal';
import { projectColor } from './tokens';

const NEXT: Record<string, string> = {
  Overview: 'R7c and R7d', Projects: 'R7d', Graph: 'R7b', Inbox: 'V1.5.34', Setup: 'R7e',
};
type Level = 'Low' | 'Medium' | 'High';

function Preview() {
  const [level, setLevel] = useState<Level>('Medium');
  const [toast, setToast] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const cf = projectColor('Clip N Farm');
  const nd = projectColor('Network Dashboard');
  return (
    <div className="mt-5 flex flex-wrap items-center gap-3">
      <Chip color={cf.base}>Clip N Farm</Chip>
      <Chip color={nd.base} onClick={() => setToast('Network Dashboard chip')}>Network Dashboard<Badge count={3} title="3 waiting" /></Chip>
      <Segmented<Level>
        ariaLabel="Priority"
        value={level}
        onChange={setLevel}
        options={[{ value: 'Low', label: 'Low' }, { value: 'Medium', label: 'Medium' }, { value: 'High', label: 'High' }]}
      />
      <Button onClick={() => setToast('Saved')}>Show a toast</Button>
      <Button variant="primary" onClick={() => setOpen(true)}>Open a pop-up</Button>
      <Toast message={toast} onDone={() => setToast(null)} />
      <Modal open={open} onClose={() => setOpen(false)} title="Glass pop-up">
        <p className="text-[13px] text-muted">Esc or a click outside closes this.</p>
        <div className="flex justify-end gap-2">
          <Button onClick={() => setOpen(false)}>Close</Button>
        </div>
      </Modal>
    </div>
  );
}

export function Placeholder({ view }: { view: string }) {
  return (
    <Glass lift className="max-w-[720px] p-6">
      <h2 className="text-[17px] font-semibold">{view}</h2>
      <p className="mt-2 text-[13px] text-muted">
        This is the new {view} view. It is filled in by round {NEXT[view] ?? 'later'}; the old dashboard is still the default.
      </p>
      {view === 'Overview' && <Preview />}
    </Glass>
  );
}
