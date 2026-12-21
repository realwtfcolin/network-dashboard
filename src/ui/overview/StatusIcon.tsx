// V1.3.5: pass/fail status icon (the mockup's `sbadge()`): an icon in a small glass circle, words only in the tooltip
// and aria-label. Reduced motion shows the finished icon with no drawing (CSS: .reduce).
import type { ReactNode } from 'react';
import type { StatusKind } from './model';

const MARK: Record<StatusKind, ReactNode> = {
  pass: <path className="mk" d="M6 10.5l2.8 2.8L14 7.5" />,
  note: <><path className="mk" d="M6 10.5l2.8 2.8L14 7.5" /><circle className="dt" cx="16" cy="4" r="2" /></>,
  needs: <path d="M10 6v5.2M10 14.2v.1" />,
  fail: <path className="mk" d="M7 7l6 6M13 7l-6 6" />,
};

export function StatusIcon({ kind, label, reduce }: { kind: StatusKind; label: string; reduce: boolean }) {
  return (
    <span className={`stico ${kind}${reduce ? ' reduce' : ''}`} title={label} aria-label={label} role="img">
      <svg viewBox="0 0 20 20"><circle className="ring" cx="10" cy="10" r="8.5" />{MARK[kind]}</svg>
    </span>
  );
}
