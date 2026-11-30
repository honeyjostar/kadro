// Проверка собранного Kadro для Linux перед выпуском: программа запускается, окно открывается, свой FFmpeg
// работает с библиотеками из resources/lib, модели на месте. Запуск: xvfb-run -a node scripts/smoke-linux.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'release', 'linux-unpacked');
const RES = path.join(APP, 'resources');
const fail = (m) => { console.error(`✗ ${m}`); process.exit(1); };

for (const f of ['kadro', 'chrome-sandbox', 'resources/bin/ffmpeg', 'resources/bin/ffprobe', 'resources/models/silero_vad.onnx',
  'resources/app/dist/main/main.js', 'resources/app/node_modules/sherpa-onnx-linux-x64/sherpa-onnx.node',
  'resources/app/node_modules/onnxruntime-node/bin/napi-v6/linux/x64/onnxruntime_binding.node']) {
  if (!fs.existsSync(path.join(APP, f))) fail(`нет ${f}`);
}
const ver = execFileSync(path.join(RES, 'bin', 'ffmpeg'), ['-hide_banner', '-version']).toString().split('\n')[0];
console.log(`✓ ${ver}`);

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kadro-smoke-'));
const t0 = Date.now();
const app = await _electron.launch({
  executablePath: path.join(APP, 'kadro'),
  // в CI нет setuid-помощника песочницы (его ставит .deb) — проверяем саму программу
  args: ['--no-sandbox'],
  env: { ...process.env, KADRO_DATA: data, KADRO_NO_STATS: '1' },
  timeout: 60_000,
});
try {
  const win = await app.firstWindow();
  await win.waitForLoadState('domcontentloaded');
  await win.waitForFunction(() => document.title === 'Kadro' && !!document.querySelector('#root > *'), null, { timeout: 30_000 });
  console.log(`✓ окно за ${Date.now() - t0} мс`);
  const info = await app.evaluate(({ app: a }) => ({ packaged: a.isPackaged, version: a.getVersion(), name: a.getName() }));
  if (!info.packaged || info.name !== 'Kadro') fail(`не та программа: ${JSON.stringify(info)}`);
  console.log(`✓ Kadro ${info.version}`);
  const log = fs.readFileSync(path.join(data, 'kadro.log'), 'utf8');
  if (!log.includes(path.join(RES, 'bin', 'ffmpeg'))) fail(`Kadro взял чужой FFmpeg:\n${log.slice(0, 2000)}`);
  console.log('✓ свой FFmpeg');
} finally {
  await app.close();
}
console.log('Kadro для Linux запускается.');
