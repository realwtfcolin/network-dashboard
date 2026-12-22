// V1.5.108: three.js ships no types and no extra package may be added, so it is untyped here (used only in brainGL.ts).
declare module 'three';
// The model's shape as base64, packed into the bundle by the `nd-glb-geometry` plugin in vite.config.ts.
declare module '*.glb?geometry' { export const pos: string; export const idx: string; }
