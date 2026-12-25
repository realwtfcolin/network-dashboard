// V1.6.0-2, V1.6.8-1: one box, a segment per account. Claude shows the same readings (and stale or missing wording) as the Overview.
import { useMemo } from 'react';
import { useUsageCtx } from '../usage/UsageProvider';
import { UsageStatus } from '../usage/UsageStatus';
import { buildView, fmtDur } from '../usage/model';

export function AccountStrip() {
  const { res, error, now } = useUsageCtx();
  const minute = Math.floor(now / 60e3);
  const view = useMemo(() => (res ? buildView(res, Date.now(), null) : null), [res, minute]); // eslint-disable-line react-hooks/exhaustive-deps
  const row = (name: string, w: NonNullable<typeof view>['five'] | undefined) => (
    <p className="ag-limit">
      <span>{name}</span>
      <b>{view?.last && w?.current ? `${Math.round(w.current.total)}%` : '—'}</b>
      <span>{w?.reset != null ? `resets in ${fmtDur(w.reset - now)}` : ''}</span>
    </p>
  );
  return (
    <div className="glass ag-accounts">
      <div className="ag-account ag-claude">
        <h3>Claude</h3>
        {row('5-hour', view?.five)}
        {row('Weekly', view?.week)}
        <UsageStatus res={res} error={error} now={now} est={!!view?.last && view.last.est && !view.last.live} />
      </div>
      {['ChatGPT', 'Gemini'].map((n) => (
        <div key={n} className="ag-account"><h3>{n}</h3><p className="ag-muted">Not connected</p></div>
      ))}
    </div>
  );
}
