/** Builds the app into dist/: the main process, its picture thread, the preload script and the window. */
import { copyFileSync, cpSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { build as esbuild, type BuildOptions } from 'esbuild';
import { build as vite } from 'vite';

const root = path.join(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const require_ = createRequire(import.meta.url);
rmSync(dist, { recursive: true, force: true });
mkdirSync(path.join(dist, 'wasm'), { recursive: true });

const node = { bundle: true, platform: 'node', target: 'node24', external: ['electron'], minify: true, logLevel: 'warning' } satisfies BuildOptions;
// Some libraries in the bundle still ask for require().
const banner = { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" };
await Promise.all([
  esbuild({ ...node, format: 'esm', banner, entryPoints: { main: path.join(root, 'src/main/main.ts'), 'picture-worker': path.join(root, 'src/main/picture-worker.ts'), runner: path.join(root, '../server/src/engines/image/runner.ts') }, outdir: dist }),
  esbuild({ ...node, format: 'cjs', entryPoints: [path.join(root, 'src/main/preload.ts')], outfile: path.join(dist, 'preload.cjs') }),
  vite({ configFile: false, root: path.join(root, 'src/window'), base: './', plugins: [react()], logLevel: 'warn', build: { outDir: path.join(dist, 'window'), emptyOutDir: true, target: 'chrome140', assetsInlineLimit: 0 } }),
]);

const from = (pkg: string, file: string) => path.join(path.dirname(require_.resolve(pkg)), file);
copyFileSync(from('@imagemagick/magick-wasm', 'x86/magick.wasm'), path.join(dist, 'wasm/magick.wasm'));
copyFileSync(from('vtracer-wasm', 'vtracer.wasm'), path.join(dist, 'wasm/vtracer.wasm'));
copyFileSync(from('@jsquash/oxipng', 'codec/pkg/squoosh_oxipng_bg.wasm'), path.join(dist, 'wasm/oxipng.wasm'));
// The Python programs and the pandoc filter of the document converters, as files their programs can read.
const documents = path.join(root, '../server/src/engines/document');
cpSync(path.join(documents, 'py'), path.join(dist, 'py'), { recursive: true, filter: (f) => !f.includes('__pycache__') });
copyFileSync(path.join(documents, 'strip-images.lua'), path.join(dist, 'py/strip-images.lua'));
console.log('Built', dist);
