// V1.5.106-2: one line of chips that scrolls sideways; an arrow shows only when there is more that way.
import { useEffect, useRef, useState, type ReactNode } from 'react';

export function ChipScroller({ children }: { children: ReactNode }) {
  const track = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  const check = () => {
    const el = track.current;
    if (!el) return;
    const left = el.scrollLeft > 1, right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
  };
  useEffect(check); // chips can change on any render
  useEffect(() => {
    if (!track.current) return;
    const ro = new ResizeObserver(check);
    ro.observe(track.current);
    return () => ro.disconnect();
  }, []);
  const step = (dir: number) => track.current?.scrollBy({ left: dir * track.current.clientWidth * 0.7, behavior: 'smooth' });
  return (
    <div className="ov-chips">
      {more.left && <button type="button" className="ov-arrow" aria-label="Scroll projects left" onClick={() => step(-1)}>‹</button>}
      <div ref={track} className="ov-chiptrack" onScroll={check}>{children}</div>
      {more.right && <button type="button" className="ov-arrow" aria-label="Scroll projects right" onClick={() => step(1)}>›</button>}
    </div>
  );
}
