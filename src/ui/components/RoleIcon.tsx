// One shared role icon: the real avatar (src/renderer/art/avatars.js) for a known role, else the given fallback text
// (two-letter initials). Used wherever a role or sender bubble is drawn, so a role never shows only initials.
import { useLayoutEffect, useRef } from 'react';
import { Avatars } from '../core';

interface Props { role: string; size: number; fallback: string; className?: string; title?: string }

export function RoleIcon({ role, size, fallback, className, title }: Props) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    try {
      if (!Avatars) throw new Error('no avatars');
      const svg = Avatars.get(role, size);
      if (svg.getAttribute('data-avatar') === 'unknown') throw new Error('unknown role');
      svg.setAttribute('aria-hidden', 'true');
      el.replaceChildren(svg);
    } catch { el.textContent = fallback; }
  }, [role, size, fallback]);
  return <span ref={ref} className={className} title={title} style={{ display: 'grid', placeItems: 'center' }} />;
}
