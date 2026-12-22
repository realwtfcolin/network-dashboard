// V1.5.101: the "Add a project" tile is as tall as the tallest project card beside it in the same grid (so the folded
// height when every card is folded). Only .pcard elements are measured; offsetHeight ignores hover and entry transforms.
import { useLayoutEffect, useState } from 'react';

/** `cards` changes whenever a project card is added or removed. Returns the ref for the tile. */
export function useTileHeight(cards: string) {
  const [tile, setTile] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const grid = tile?.parentElement;
    if (!tile || !grid) return;
    const els = Array.from(grid.querySelectorAll<HTMLElement>(':scope > .pcard'));
    const fit = () => {
      const h = Math.max(0, ...els.map((e) => e.offsetHeight));
      tile.style.height = tile.style.minHeight = h ? `${h}px` : '';   // no card, or the view is hidden: the CSS default
    };
    const ro = new ResizeObserver(fit);
    els.forEach((e) => ro.observe(e, { box: 'border-box' }));
    fit();
    return () => ro.disconnect();
  }, [tile, cards]);
  return setTile;
}
