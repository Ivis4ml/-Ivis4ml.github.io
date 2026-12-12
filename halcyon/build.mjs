// Bundles src/ into a single self-contained index.html (JS + fonts inlined) that runs from file://.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';

const fonts = [
  ['Courier Prime', 400, 'normal', '@fontsource/courier-prime/files/courier-prime-latin-400-normal.woff2'],
  ['Courier Prime', 400, 'italic', '@fontsource/courier-prime/files/courier-prime-latin-400-italic.woff2'],
  ['Courier Prime', 700, 'normal', '@fontsource/courier-prime/files/courier-prime-latin-700-normal.woff2'],
  ['Cutive Mono', 400, 'normal', '@fontsource/cutive-mono/files/cutive-mono-latin-400-normal.woff2'],
  ['Special Elite', 400, 'normal', '@fontsource/special-elite/files/special-elite-latin-400-normal.woff2'],
  ['Cormorant Garamond', 500, 'normal', '@fontsource/cormorant-garamond/files/cormorant-garamond-latin-500-normal.woff2'],
  ['Cormorant Garamond', 500, 'italic', '@fontsource/cormorant-garamond/files/cormorant-garamond-latin-500-italic.woff2'],
  ['Cormorant Garamond', 600, 'normal', '@fontsource/cormorant-garamond/files/cormorant-garamond-latin-600-normal.woff2'],
  ['Cormorant Garamond', 600, 'italic', '@fontsource/cormorant-garamond/files/cormorant-garamond-latin-600-italic.woff2'],
];
const css = fonts.map(([fam, w, st, p]) => {
  const b64 = readFileSync(new URL('./node_modules/' + p, import.meta.url)).toString('base64');
  return `@font-face{font-family:"${fam}";font-style:${st};font-weight:${w};font-display:block;src:url(data:font/woff2;base64,${b64}) format("woff2");}`;
}).join('\n');

const res = await build({
  entryPoints: ['src/main.js'], bundle: true, format: 'iife', minify: true, target: 'es2020',
  write: false, legalComments: 'none', logLevel: 'warning',
});
const js = res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const tpl = readFileSync(new URL('./index.src.html', import.meta.url), 'utf8');
const out = tpl.split('/*FONTS*/').join(css).split('/*BUNDLE*/').join(js);
writeFileSync(new URL('./index.html', import.meta.url), out);
console.log(`index.html: ${(out.length / 1024).toFixed(0)} KiB (js ${(js.length / 1024).toFixed(0)} KiB, fonts ${(css.length / 1024).toFixed(0)} KiB)`);
