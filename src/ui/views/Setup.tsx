// V1.3.6: Setup view of the new UI. For now it holds the Remote access card (later rounds add the rest).
import { Glass } from '../components/Glass';
import { isRemote } from '../api';
import { RemotePanel } from '../remote/RemotePanel';
import { SetupChecks } from '../setup/SetupChecks';

export function Setup() {
  return (
    <div className="flex max-w-[760px] flex-col gap-4">
      <SetupChecks />
      {isRemote ? (
        <Glass className="p-6">
          <h2 className="text-[17px] font-semibold">Remote access</h2>
          <p className="mt-2 text-[13px] text-muted">Remote access can only be switched on, off or rotated from the dashboard on the PC.</p>
        </Glass>
      ) : <RemotePanel />}
    </div>
  );
}
