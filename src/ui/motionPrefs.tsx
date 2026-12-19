// Global Reduce motion flag (V1.3.0). Also honours prefers-reduced-motion through Motion's "user" mode
// and the CSS media query in styles.css; `body.reduce` turns CSS animations down.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { MotionConfig } from 'motion/react';

const KEY = 'nd.reduceMotion';
interface MotionPrefs { reduce: boolean; setReduce: (v: boolean) => void }
const Ctx = createContext<MotionPrefs>({ reduce: false, setReduce: () => {} });

export function MotionPrefsProvider({ children }: { children: ReactNode }) {
  const [reduce, setReduce] = useState<boolean>(() => {
    try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
  });
  useEffect(() => {
    document.body.classList.toggle('reduce', reduce);
    try { localStorage.setItem(KEY, reduce ? '1' : '0'); } catch { /* storage off: keep in memory */ }
  }, [reduce]);
  return (
    <Ctx.Provider value={{ reduce, setReduce }}>
      <MotionConfig reducedMotion={reduce ? 'always' : 'user'}>{children}</MotionConfig>
    </Ctx.Provider>
  );
}

export const useMotionPrefs = () => useContext(Ctx);
