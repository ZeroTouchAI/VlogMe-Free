// Copies the video tools (mediabunny, and ffmpeg.wasm for clips a browser can't open) from node_modules into public/vendor so the site serves it
// from its own domain (keeps the Content-Security-Policy strict).
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const jobs = [
  ['node_modules/@ffmpeg/ffmpeg/dist/umd', 'public/vendor/ffmpeg'],
  ['node_modules/@ffmpeg/core/dist/umd', 'public/vendor/core'],
];

rmSync('public/vendor', { recursive: true, force: true });
for (const [from, to] of jobs) {
  mkdirSync(to, { recursive: true });
  cpSync(from, to, { recursive: true, filter: (src) => !src.endsWith('.map') });
}
cpSync('node_modules/mediabunny/dist/bundles/mediabunny.min.mjs', 'public/vendor/mediabunny.js');
cpSync('node_modules/mediabunny/LICENSE', 'public/vendor/mediabunny-LICENSE.txt');
// The caption font, in every alphabet it has (Arimo Bold: the same shapes as Liberation Sans).
mkdirSync('public/vendor/font/files', { recursive: true });
cpSync('node_modules/@fontsource/arimo/700.css', 'public/vendor/font/arimo.css');
cpSync('node_modules/@fontsource/arimo/LICENSE', 'public/vendor/font/LICENSE.txt');
cpSync('node_modules/@fontsource/arimo/files', 'public/vendor/font/files', { recursive: true, filter: (src) => !/\.\w+$/.test(src.split(/[\\/]/).pop()) || src.endsWith('-700-normal.woff2') });
console.log('ffmpeg.wasm and mediabunny copied to public/vendor');
