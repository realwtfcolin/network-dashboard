// V1.3.3: a view must never take the app down. Wraps one view; on a render error (or, for views that
// need the shared core modules, when one of them did not load) it shows a small glass card with a
// Reload button instead of a blank screen, so the sidebar keeps working.
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { missingCore } from './core';

function shortReason(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return msg.length > 140 ? `${msg.slice(0, 137)}...` : msg || 'unknown error';
}

export function ViewErrorCard({ reason }: { reason: string }) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <div className="glass flex max-w-[460px] flex-col gap-3 p-5" role="alert">
        <div className="text-[14px] font-semibold">This view could not load: {reason}</div>
        <div className="text-[12px] opacity-60">The other views still work from the sidebar.</div>
        <div><button type="button" className="btn" onClick={() => window.location.reload()}>Reload</button></div>
      </div>
    </div>
  );
}

type Props = { name: string; needsCore?: boolean; children: ReactNode };
type State = { error: unknown };

export class ViewBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error ?? new Error('unknown error') };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(`[${this.props.name}] view crashed:`, error, info.componentStack);
  }

  render() {
    if (this.props.needsCore && missingCore.length) {
      return <ViewErrorCard reason={`core module${missingCore.length > 1 ? 's' : ''} missing: ${missingCore.join(', ')}`} />;
    }
    if (this.state.error) {
      const extra = missingCore.length ? ` (core missing: ${missingCore.join(', ')})` : '';
      return <ViewErrorCard reason={shortReason(this.state.error) + extra} />;
    }
    return this.props.children;
  }
}
