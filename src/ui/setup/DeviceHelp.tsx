// V1.4.3-3: plain "Use the dashboard from another device" help card on the PC Setup tab. The two lists mirror the
// remote allowlist in src/ipc/channels.js (`remote: true`) and the NEVER list in src/core/remote.js.
import { Glass } from '../components/Glass';

const CAN = ['View everything', 'Run or stop rounds', 'Approve or decline', 'Suggest a change', 'Stop Fan Out workers', 'Clear a notice'];
const PC_ONLY = ['Open folders and apps', 'Deploy, publish and git', 'Settings', 'Setup fixes', 'Start Fan Out', 'Turn remote access on or off'];

export function DeviceHelp() {
  return (
    <Glass className="p-6">
      <h2 className="text-[17px] font-semibold">Use the dashboard from another device</h2>
      <ol className="mt-2 list-decimal pl-5 text-[13px] text-muted">
        <li>Install Tailscale on this PC and on the other device, and sign in to the same account on both.</li>
        <li>Switch remote access on here.</li>
        <li>Open the link, or scan the QR code, on the other device.</li>
        <li>Switch remote access off when you are done.</li>
      </ol>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <div>
          <h3 className="text-[13px] font-semibold">You can do from a browser</h3>
          <ul className="mt-1 list-disc pl-5 text-[13px] text-muted">{CAN.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
        <div>
          <h3 className="text-[13px] font-semibold">Only on the PC</h3>
          <ul className="mt-1 list-disc pl-5 text-[13px] text-muted">{PC_ONLY.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      </div>
    </Glass>
  );
}
