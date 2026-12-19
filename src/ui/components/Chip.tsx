import type { ReactNode } from 'react';

interface ChipProps {
  children: ReactNode;
  /** Dot color (a project color); no dot when left out. */
  color?: string;
  onClick?: () => void;
  title?: string;
  className?: string;
}

export function Chip({ children, color, onClick, title, className = '' }: ChipProps) {
  const dot = color ? <i className="chip-dot" style={{ background: color, boxShadow: `0 0 8px ${color}` }} /> : null;
  if (onClick) {
    return (
      <button type="button" className={`chip chip-btn ${className}`} onClick={onClick} title={title}>
        {dot}{children}
      </button>
    );
  }
  return <span className={`chip ${className}`} title={title}>{dot}{children}</span>;
}
