// V1.3.6: Setup view of the new UI. For now it holds the Remote access card (later rounds add the rest).
import { Glass } from '../components/Glass';
import { isRemote } from '../api';
import { RemotePanel } from '../remote/RemotePanel';
import { DeviceHelp } from '../setup/DeviceHelp';
import { SetupChecks } from '../setup/SetupChecks';
import { SoundSetup } from '../soundUi';

export function Setup() {
  if (isRemote) {
    return (
      <div className="flex max-w-[760px] flex-col gap-4">
        <Glass className="p-6">
          <h2 className="text-[17px] font-semibold">Setup</h2>
          <p className="mt-2 text-[13px] text-muted">Setup and remote access can only be used on the PC.</p>
        </Glass>
      </div>
    );
  }
  return (
    <div className="flex max-w-[760px] flex-col gap-4">
      <SetupChecks />
      <SoundSetup />
      <RemotePanel />
      <DeviceHelp />
    </div>
  );
}
