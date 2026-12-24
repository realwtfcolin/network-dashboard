// V1.3.6: Setup view of the new UI. For now it holds the Remote access card (later rounds add the rest).
import { Glass } from '../components/Glass';
import { isRemote } from '../api';
import { RemotePanel } from '../remote/RemotePanel';
import { DeviceHelp } from '../setup/DeviceHelp';
import { SetupChecks } from '../setup/SetupChecks';
import { MotionSetup, SoundSetup } from '../soundUi';

export function Setup() {
  if (isRemote) {
    return (
      <div className="flex max-w-[760px] flex-col gap-4">
        <Glass className="p-6">
          <h2 className="text-[17px] font-semibold">Settings</h2>
          <p className="mt-2 text-[13px] text-muted">Setup checks and remote access can only be used on the PC.</p>
        </Glass>
        <MotionSetup />
      </div>
    );
  }
  return (
    // V1.5.97: two columns on a wide window, so Remote access sits beside the startup checks; one column when narrow.
    <div className="grid max-w-[1400px] grid-cols-1 items-start gap-4 min-[1000px]:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-4">
        <SetupChecks />
        <SoundSetup />
        <MotionSetup />
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <RemotePanel />
        <DeviceHelp />
      </div>
    </div>
  );
}
