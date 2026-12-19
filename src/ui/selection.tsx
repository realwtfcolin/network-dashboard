// V1.3.8: the selected project, shared by the Graph and Projects views so the run dock acts on the same target in both.
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

interface Selection { selected: string | null; setSelected: (name: string | null) => void }
const Ctx = createContext<Selection>({ selected: null, setSelected: () => {} });

export function SelectionProvider({ children }: { children: ReactNode }) {
  const [selected, setSelected] = useState<string | null>(null);
  const v = useMemo(() => ({ selected, setSelected }), [selected]);
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}

export const useSelection = () => useContext(Ctx);
