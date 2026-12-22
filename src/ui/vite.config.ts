// V1.3.0 (R7a): Vite config for the new UI. Run from the project root:
// `npm run ui:dev` (dev server on 5173) or `npm run ui:build` (writes dist-ui/ at the project root).
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readGlb } from './brain/glbGeometry';

const uiRoot = fileURLToPath(new URL('.', import.meta.url));
const outDir = fileURLToPath(new URL('../../dist-ui', import.meta.url));

// Strict CSP only in the built app (the dev server needs inline scripts for hot reload).
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'";
const cspOnBuild = (): Plugin => ({
  name: 'nd-csp',
  apply: 'build',
  transformIndexHtml: (html) => html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
});

// V1.3.3: the shared classic scripts (src/core/*.js, src/renderer/art/*.js) end with
// `if (typeof module !== 'undefined' && module.exports) module.exports = X; else window.X = X;`.
// The dev server ran the window branch, the build did not, so window.X was undefined in dist-ui.
// Give each one a local `module` and a default export so dev and build behave the same
// (the files themselves stay unchanged; Node still require()s them as before).
const CLASSIC = /[\\/]src[\\/](core|renderer[\\/]art)[\\/][^\\/]+\.js$/;
const classicAsEsm = (): Plugin => ({
  name: 'nd-classic-esm',
  enforce: 'pre',
  transform(code, id) {
    if (!CLASSIC.test(id.split('?')[0])) return null;
    return { code: `const module = { exports: {} }; ${code}\nexport default module.exports;\n`, map: null };
  },
});

// V1.5.108: `import ... from 'x.glb?geometry'` packs a model's shape into the bundle as plain data. The built app runs from file://
// under the strict CSP above, so nothing is fetched at run time (and the textures, which would need blob: images, stay out).
const glbGeometry = (): Plugin => ({
  name: 'nd-glb-geometry',
  enforce: 'pre',
  load(id) {
    if (!id.endsWith('.glb?geometry')) return null;
    const file = id.slice(0, -'?geometry'.length);
    this.addWatchFile(file);
    const g = readGlb(readFileSync(file)), b64 = (a: Float32Array | Uint32Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
    return { code: `export const pos = "${b64(g.pos)}";\nexport const idx = "${b64(g.idx)}";\n`, map: null };
  },
});

export default defineConfig({
  root: uiRoot,
  base: './',
  plugins: [glbGeometry(), classicAsEsm(), react(), tailwindcss(), cspOnBuild()],
  server: { port: 5173, strictPort: true },
  build: { outDir, emptyOutDir: true, target: 'chrome120' },
});
