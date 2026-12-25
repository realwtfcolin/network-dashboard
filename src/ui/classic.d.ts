// V1.3.3: the classic scripts get a default export from the `nd-classic-esm` plugin in vite.config.ts.
// core.ts casts each one to its typed interface.
declare module '*/core/runestimate.js' { const m: unknown; export default m; }
declare module '*/core/physics.js' { const m: unknown; export default m; }
declare module '*/core/density.js' { const m: unknown; export default m; }
declare module '*/core/load.js' { const m: unknown; export default m; }
declare module '*/core/layout.js' { const m: unknown; export default m; }
declare module '*/core/tidy.js' { const m: unknown; export default m; }
declare module '*/core/gate.js' { const m: unknown; export default m; }
declare module '*/core/handled.js' { const m: unknown; export default m; }   // V1.5.67: cast in projects/attention.ts
declare module '*/core/config.js' {
  const m: { CONFIG: { AGENT_COLORS: Record<string, string>; COLORS: { agent: string } } };
  export default m;
}
declare module '*/core/agentstart.js' {   // V1.6.15-2
  const m: {
    startBlock(facts: {
      card: { key: string; project: string; round: string }; first?: string; gate: { unlocked: boolean; line: string }; busy: number; count: number; usage: string;
      run: { running: boolean; paused: boolean; pauseText: string; blocked: string; can: boolean; why: string; round: string } | null;
    }): string;
  };
  export default m;
}
declare module '*/core/livelevel.js' {
  const m: {
    liveLevel(selected: string, running: boolean, effort?: string): 'low' | 'medium' | 'high' | null;
    liveTip(selected: string, level: string | null, step?: string, round?: string): string;
    liveText(level: string | null, step?: string, round?: string): string;
    boltsOf(level?: string | null): number;
    stepRole(step?: string, round?: string): string;
  };
  export default m;
}
declare module '*/core/runsteps.js' {
  const m: { typeOfRole(role: string, text?: string): 'vault' | 'debug' | 'task'; taskLabel(role: string, text?: string): string; typeOfRun(stages: { id: string }[], role?: string, text?: string): 'round' | 'vault' | 'debug' | 'task'; showsAhead(type: string): boolean; cardOfRun(o: { role?: string; text?: string; queue?: string; picked?: string }): 'general' | 'debug' | 'vault' };
  export default m;
}
declare module '*/core/stages.js' {
  interface Stage { id: string; label: string; startedAt: number; endedAt?: number; status: 'running' | 'done' | 'failed' | 'skipped' }
  const m: {
    applyStep(stages: Stage[], step: string, round: string | undefined, now: number, labelOf?: (role: string) => string): Stage[];
    endStages(stages: Stage[], now: number, failed?: boolean): Stage[];
    stageFill(stage: Stage, now: number, usualMs: number): number;
    stageMs(stage: Stage, now: number): number | null;
  };
  export default m;
}
declare module '*/core/usagelog.js' { const m: unknown; export default m; }
declare module '*/art/avatars.js' { const m: unknown; export default m; }
declare module '*/core/ownerinbox.js' { const m: unknown; export default m; }
declare module '*/core/inboxanswer.js' { const m: unknown; export default m; }
declare module '*/core/replyrun.js' { const m: unknown; export default m; }
declare module '*/core/inboxmessage.js'{ const m: unknown; export default m; }
declare module '*/core/soundrules.js' { const m: unknown; export default m; }
declare module '*/core/gtauto.js' { const m: unknown; export default m; }
declare module '*/core/qslots.js' { const m: unknown; export default m; }
declare module '*/core/noticecolumn.js' { const m: unknown; export default m; }
declare module '*/core/runcolor.js' { const m: unknown; export default m; }
declare module '*/core/sitemenu.js' { const m: unknown; export default m; }
declare module '*/core/runstate.js' { const m: unknown; export default m; }
declare module '*/core/colinnotice.js' { const m: unknown; export default m; }
