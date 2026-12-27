// Собираем локальный HTML и плагины для 1.2 из исходников переходов редактора.
import fs from 'node:fs';
import path from 'node:path';
import { buildSync } from 'esbuild';
import { ArrowDownUp, Check, CircleHelp, Download, FolderOpen, Pause, Play, RefreshCw, Repeat2, RotateCcw, SplitSquareHorizontal, X } from 'lucide-react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { KADRO_KIT } from '../src/shared/gl/transitionKit';

const folder = 'release/Kadro Transitions';
const read = (file: string) => fs.readFileSync(file, 'utf8');
const icons = { ArrowDownUp, Check, CircleHelp, Download, FolderOpen, Pause, Play, RefreshCw, Repeat2, RotateCcw, SplitSquareHorizontal, X };
const symbols = Object.fromEntries(Object.entries(icons).map(([name, icon]) => [
  name, renderToStaticMarkup(createElement(icon, { size: 17, strokeWidth: 1.75, 'aria-hidden': true })),
]));
const demo = ['sunset', 'city', 'synth', 'mountains'].map(s =>
  'data:video/mp4;base64,' + fs.readFileSync(`resources/demo/${s}.mp4`).toString('base64'));
const defs = KADRO_KIT.map(({ name, glsl }, i) => ({
  file: `kadro-0${i + 1}-${name.replace(/^Kadro/, '').toLowerCase()}.glsl`,
  src: glsl,
}));
const js = buildSync({
  entryPoints: ['scripts/transition-lab/lab.js'], bundle: true, format: 'iife', write: false,
  charset: 'utf8', minify: true, target: 'chrome103',
  define: { 'globalThis.kadro': 'undefined', 'process.env.KADRO_LANG': '"ru"' },
}).outputFiles[0].text;

const notice = ['Kadro (GPL-3.0-or-later) · https://github.com/honeyjostar/kadro · Lucide icons',
  read('node_modules/lucide-react/LICENSE'), read('LICENSE')].join('\n');
const html = read('scripts/transition-lab/lab.html')
  .replace('@@LOGO', () => read('site/assets/logo.svg'))
  .replace(/@@ICON:(\w+)/g, (_, key) => {
    if (!symbols[key]) throw Error(key);
    return symbols[key];
  })
  .replace('@@DATA', () => JSON.stringify({ demo, defs, symbols }).replaceAll('<', '\\u003c'))
  .replace('@@SCRIPT', () => js.replace(/<\/script/gi, '<\\/script'))
  .replace('</body>', () => '<template id="licences">' + notice.replaceAll('&', '&amp;').replaceAll('<', '&lt;') + '</template></body>');

fs.mkdirSync(path.join(folder, 'transitions'), { recursive: true });
for (const { file, src } of defs) fs.writeFileSync(path.join(folder, 'transitions', file), src);
fs.writeFileSync(path.join(folder, 'Primerka.html'), html);
console.log(path.resolve(folder, 'Primerka.html'));
