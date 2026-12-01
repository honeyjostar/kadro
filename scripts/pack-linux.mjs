// Сборка Kadro для Linux x64: папка программы, AppImage (любой дистрибутив, обновляется сам) и .deb (Ubuntu, Debian,
// Mint, Pop!_OS — ставится двойным щелчком, с настоящей песочницей Chromium).
// Нужны: dist/ (npm run build), zip Electron для linux-x64, tar.xz FFmpeg (BtbN, linux64-gpl-shared), dpkg-deb.
//   node scripts/pack-linux.mjs --electron <electron-linux-x64.zip> --ffmpeg <ffmpeg-linux64-gpl-shared.tar.xz>
//     [--appimagetool <appimagetool-x86_64.AppImage>] [--runtime <runtime-x86_64>] [--no-mt] [--app-only]
// Имена файлов без номера версии — ссылка releases/latest/download/Kadro-x86_64.AppImage ведёт на последний выпуск.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const has = (n) => process.argv.includes(`--${n}`);
const ELECTRON_ZIP = arg('electron');
const FFMPEG_TAR = arg('ffmpeg');
if (!ELECTRON_ZIP || !FFMPEG_TAR) { console.error('нужны --electron и --ffmpeg'); process.exit(1); }

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const OUT = path.join(ROOT, 'release');
const APP_DIR = path.join(OUT, 'linux-unpacked');
const RES = path.join(APP_DIR, 'resources');
const APPIMAGE = path.join(OUT, 'Kadro-x86_64.AppImage');
const DEB = path.join(OUT, 'Kadro-amd64.deb');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', ...opts });
const cp = (a, b) => fs.cpSync(a, b, { recursive: true, dereference: true });
const step = (s) => console.log(`\n▸ ${s}`);
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

// «Открыть с помощью → Kadro»: те же форматы, что и в установщике для Windows
const MIME = [
  'video/mp4', 'video/quicktime', 'video/x-m4v', 'video/x-matroska', 'video/webm', 'video/x-msvideo', 'video/x-ms-wmv',
  'video/x-flv', 'video/mp2t', 'video/mpeg', 'video/3gpp', 'video/x-ms-asf', 'application/mxf',
  'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp', 'image/heic', 'image/tiff',
  'audio/mpeg', 'audio/x-wav', 'audio/wav', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/opus', 'audio/flac', 'audio/x-ms-wma',
];
const desktopEntry = (exec) => [
  '[Desktop Entry]',
  'Type=Application',
  'Name=Kadro',
  'GenericName=Video Editor',
  'GenericName[ru]=Видеоредактор',
  'Comment=Free video editor with local AI: captions, shorts, beat sync, background removal',
  'Comment[ru]=Бесплатный видеоредактор с ИИ на компьютере: субтитры, нарезка шортсов, монтаж под бит, удаление фона',
  `Exec=${exec} %F`,
  'Icon=kadro',
  'Terminal=false',
  'StartupNotify=true',
  'StartupWMClass=Kadro',
  'Categories=AudioVideo;Video;AudioVideoEditing;',
  'Keywords=video;editor;montage;captions;subtitles;shorts;tiktok;reels;монтаж;видео;субтитры;шортсы;',
  `MimeType=${MIME.join(';')};`,
  '',
].join('\n');

/** Значок нужного размера из build/icon.png (1024×1024) — через FFmpeg из сборки. */
function icon(size, out, ffmpeg) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', path.join(ROOT, 'build/icon.png'), '-vf', `scale=${size}:${size}:flags=lanczos`, out]);
}

async function fetchVerified(base, manifest, file) {
  const e = manifest.find((x) => x.file === file);
  if (!e) throw new Error(`нет ${file} в ${base}`);
  const r = await fetch(`${base}/${e.file}`);
  if (!r.ok) throw new Error(`${e.file}: HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (sha256(buf) !== e.sha256) throw new Error(`${e.file}: SHA-256 не совпал`);
  return buf;
}

/** Папка программы: Electron, код, нативные модули, FFmpeg, модели, лицензии. */
async function buildApp() {
  fs.rmSync(APP_DIR, { recursive: true, force: true });
  fs.mkdirSync(APP_DIR, { recursive: true });

  step('Electron');
  run('unzip', ['-q', ELECTRON_ZIP, '-d', APP_DIR]);
  fs.renameSync(path.join(APP_DIR, 'electron'), path.join(APP_DIR, 'kadro'));
  fs.rmSync(path.join(RES, 'default_app.asar'), { force: true });
  const loc = path.join(APP_DIR, 'locales');
  for (const f of fs.readdirSync(loc)) if (!['en-US.pak', 'ru.pak'].includes(f)) fs.rmSync(path.join(loc, f));

  step('Код приложения');
  const app = path.join(RES, 'app');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({
    name: pkg.name, productName: pkg.productName, version: pkg.version, description: pkg.description,
    license: pkg.license, author: pkg.author, main: pkg.main, desktopName: 'kadro.desktop',
  }, null, 2));
  for (const d of ['main', 'preload', 'worker', 'renderer']) cp(path.join(ROOT, 'dist', d), path.join(app, 'dist', d));
  for (const f of fs.readdirSync(path.join(app, 'dist'), { recursive: true })) if (String(f).endsWith('.map')) fs.rmSync(path.join(app, 'dist', String(f)));

  step('Нативные модули для Linux');
  const nm = path.join(app, 'node_modules');
  cp(path.join(ROOT, 'node_modules/sherpa-onnx-node'), path.join(nm, 'sherpa-onnx-node'));
  const sherpaVer = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules/sherpa-onnx-node/package.json'), 'utf8')).version;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kadro-pack-'));
  run('npm', ['pack', `sherpa-onnx-linux-x64@${sherpaVer}`, '--silent'], { cwd: tmp });
  const tgz = fs.readdirSync(tmp).find((f) => f.endsWith('.tgz'));
  run('tar', ['xzf', tgz], { cwd: tmp });
  cp(path.join(tmp, 'package'), path.join(nm, 'sherpa-onnx-linux-x64'));
  fs.rmSync(tmp, { recursive: true, force: true });
  const ort = path.join(ROOT, 'node_modules/onnxruntime-node');
  const ortOut = path.join(nm, 'onnxruntime-node');
  for (const f of ['package.json', 'LICENSE', 'README.md', 'dist']) if (fs.existsSync(path.join(ort, f))) cp(path.join(ort, f), path.join(ortOut, f));
  // только процессорная сборка: CUDA и TensorRT (сотни мегабайт) Kadro не использует
  const ortBin = path.join(ort, 'bin/napi-v6/linux/x64');
  fs.mkdirSync(path.join(ortOut, 'bin/napi-v6/linux/x64'), { recursive: true });
  for (const f of ['onnxruntime_binding.node', 'libonnxruntime.so.1']) fs.copyFileSync(path.join(ortBin, f), path.join(ortOut, 'bin/napi-v6/linux/x64', f));
  cp(path.join(ROOT, 'node_modules/onnxruntime-common'), path.join(nm, 'onnxruntime-common'));

  step('FFmpeg');
  const ffTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kadro-ff-'));
  run('tar', ['xJf', FFMPEG_TAR, '-C', ffTmp]);
  const ffRoot = path.join(ffTmp, fs.readdirSync(ffTmp)[0]);
  // сборка BtbN ищет библиотеки в $ORIGIN/../lib — кладём их в resources/lib (только имена с версией, без ссылок)
  fs.mkdirSync(path.join(RES, 'bin'), { recursive: true });
  fs.mkdirSync(path.join(RES, 'lib'), { recursive: true });
  for (const f of ['ffmpeg', 'ffprobe']) { fs.copyFileSync(path.join(ffRoot, 'bin', f), path.join(RES, 'bin', f)); fs.chmodSync(path.join(RES, 'bin', f), 0o755); }
  for (const f of fs.readdirSync(path.join(ffRoot, 'lib'))) {
    if (/^lib\w+\.so\.\d+$/.test(f)) fs.copyFileSync(path.join(ffRoot, 'lib', f), path.join(RES, 'lib', f));
  }
  fs.copyFileSync(path.join(ffRoot, 'LICENSE.txt'), path.join(RES, 'bin', 'FFMPEG-LICENSE.txt'));
  fs.rmSync(ffTmp, { recursive: true, force: true });
  execFileSync(path.join(RES, 'bin', 'ffmpeg'), ['-hide_banner', '-version'], { stdio: 'ignore' }); // запускается с нашими библиотеками

  step('Модели');
  cp(path.join(ROOT, 'resources/models'), path.join(RES, 'models'));
  cp(path.join(ROOT, 'resources/demo'), path.join(RES, 'demo'));
  if (fs.existsSync(path.join(ROOT, 'resources/templates'))) cp(path.join(ROOT, 'resources/templates'), path.join(RES, 'templates'));
  fs.copyFileSync(path.join(ROOT, 'resources/icon.png'), path.join(RES, 'icon.png'));
  cp(path.join(ROOT, 'resources/icons'), path.join(RES, 'icons'));

  if (!has('no-mt')) {
    step('Модели перевода (русский ⇄ английский)');
    const base = 'https://github.com/honeyjostar/kadro/releases/download/translate-models';
    const manifest = await (await fetch(`${base}/manifest.json`)).json();
    for (const pair of ['ru-en', 'en-ru']) {
      const dir = path.join(RES, 'models', 'mt', pair);
      fs.mkdirSync(dir, { recursive: true });
      for (const f of ['encoder.onnx', 'decoder.onnx', 'decoder_with_past.onnx', 'tokenizer.json', 'config.json']) {
        const buf = await fetchVerified(base, manifest, `${pair}.${f}`);
        fs.writeFileSync(path.join(dir, f), buf);
        console.log(`  ${pair}/${f} ${(buf.length / 1e6).toFixed(1)} МБ`);
      }
    }
  }

  step('Лицензии');
  cp(path.join(ROOT, 'docs/licenses'), path.join(APP_DIR, 'licenses'));
  fs.writeFileSync(path.join(APP_DIR, 'NOTICE.txt'), [
    `Kadro ${pkg.version} — free video editor. License: GNU GPL v3 or later.`,
    '',
    'Includes:',
    '- Electron (MIT) — LICENSE, LICENSES.chromium.html',
    '- FFmpeg (GPL) — resources/bin/FFMPEG-LICENSE.txt, built by BtbN/FFmpeg-Builds; libraries in resources/lib',
    '- ONNX Runtime (MIT)',
    '- sherpa-onnx (Apache-2.0)',
    '- Silero VAD (MIT)',
    '- RobustVideoMatting (GPL-3.0)',
    '- YuNet face detection (OpenCV Zoo; MIT)',
    '- Real-ESRGAN realesr-general-x4v3 (BSD-3-Clause), converted to ONNX',
    '- Depth Anything V2 Small (Apache-2.0; ONNX by fabio-sim), downloaded on first use',
    '- CLIP ViT-B/32 — what is in the frame for Auto Video (OpenAI, MIT; ONNX by Xenova), downloaded on first Auto Video; prompts in resources/models/clip_prompts.json',
    '- deepghs/anime_face_detection v1.4 n (MIT) — anime character close-ups for Auto Video, downloaded with CLIP',
    '- Beat This! (CPJKU, ISMIR 2024; MIT) — beats and downbeats, ONNX by ashudesai/songbird-models, downloaded on first Auto Video with music; mel filterbank in resources/models/beat_this_mel_fb.bin (musetric/beat-this-onnx, MIT)',
    '- RNNoise / arnndn-models (BSD-3-Clause)',
    '- gl-transitions — 123 shader transitions (MIT; InvertedPageCurl — BSD-3-Clause, Hewlett-Packard; StereoViewer — BSD-2-Clause, Theodore K Schundler); see licenses/gl-transitions.md',
    '- Speech recognition models, downloaded on first use: NVIDIA Parakeet TDT v3 (CC-BY-4.0), GigaAM v2 (MIT)',
    '- OPUS-MT ru-en and en-ru translation models (Helsinki-NLP; CC-BY-4.0), ONNX by Xenova; resources/models/mt',
    '- Fontsource fonts: Onest, Unbounded, Montserrat, Rubik, Russo One, Oswald, Comfortaa, Lobster, Caveat, PT Serif, Press Start 2P (SIL OFL 1.1)',
    '',
  ].join('\n'));
  if (fs.existsSync(path.join(ROOT, 'LICENSE'))) fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(APP_DIR, 'KADRO-LICENSE.txt'));
  fs.chmodSync(path.join(APP_DIR, 'kadro'), 0o755);
}

/**
 * AppImage: один файл, запускается на любом дистрибутиве. Песочница Chromium внутри AppImage работает через
 * пространства имён пользователя; где они закрыты (Ubuntu 24.04+ и AppArmor, старые Debian) — запускаем без неё,
 * иначе Electron просто не стартует.
 */
function buildAppImage(ffmpeg) {
  step('AppImage');
  const tool = arg('appimagetool');
  if (!tool) { console.log('  пропускаю: нет --appimagetool'); return; }
  const dir = path.join(OUT, 'Kadro.AppDir');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  cp(APP_DIR, path.join(dir, 'app'));
  fs.writeFileSync(path.join(dir, 'AppRun'), [
    '#!/bin/sh',
    'HERE="$(dirname "$(readlink -f "$0")")"',
    'SANDBOX=""',
    'if [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null)" = "1" ] \\',
    '  || [ "$(cat /proc/sys/kernel/unprivileged_userns_clone 2>/dev/null)" = "0" ] \\',
    '  || [ "$(cat /proc/sys/user/max_user_namespaces 2>/dev/null)" = "0" ]; then',
    '  SANDBOX="--no-sandbox"',
    'fi',
    'exec "$HERE/app/kadro" $SANDBOX "$@"',
    '',
  ].join('\n'), { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'kadro.desktop'), desktopEntry('kadro'));
  icon(512, path.join(dir, 'kadro.png'), ffmpeg);
  fs.copyFileSync(path.join(dir, 'kadro.png'), path.join(dir, '.DirIcon'));
  for (const s of [64, 128, 256, 512]) icon(s, path.join(dir, `usr/share/icons/hicolor/${s}x${s}/apps/kadro.png`), ffmpeg);
  fs.rmSync(APPIMAGE, { force: true });
  const runtime = arg('runtime');
  run(tool, ['--appimage-extract-and-run', '--no-appstream', '--comp', 'zstd', ...(runtime ? ['--runtime-file', runtime] : []), dir, APPIMAGE],
    { env: { ...process.env, ARCH: 'x86_64', VERSION: pkg.version } });
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`  ${path.basename(APPIMAGE)} ${(fs.statSync(APPIMAGE).size / 1e6).toFixed(0)} МБ`);
}

/** .deb: программа в /opt/Kadro, ярлык в меню, значки, «Открыть с помощью», песочница Chromium через setuid-помощника. */
function buildDeb(ffmpeg) {
  step('.deb');
  const root = path.join(OUT, 'deb-root');
  fs.rmSync(root, { recursive: true, force: true });
  cp(APP_DIR, path.join(root, 'opt/Kadro'));
  fs.mkdirSync(path.join(root, 'usr/bin'), { recursive: true });
  fs.symlinkSync('/opt/Kadro/kadro', path.join(root, 'usr/bin/kadro'));
  fs.mkdirSync(path.join(root, 'usr/share/applications'), { recursive: true });
  fs.writeFileSync(path.join(root, 'usr/share/applications/kadro.desktop'), desktopEntry('/opt/Kadro/kadro'));
  for (const s of [48, 64, 128, 256, 512]) icon(s, path.join(root, `usr/share/icons/hicolor/${s}x${s}/apps/kadro.png`), ffmpeg);
  const size = Number(execFileSync('du', ['-sk', root]).toString().split('\t')[0]);
  const ctl = path.join(root, 'DEBIAN');
  fs.mkdirSync(ctl, { recursive: true });
  fs.writeFileSync(path.join(ctl, 'control'), [
    'Package: kadro',
    `Version: ${pkg.version}`,
    'Architecture: amd64',
    'Maintainer: Kadro <https://github.com/honeyjostar/kadro/issues>',
    `Installed-Size: ${size}`,
    'Depends: libgtk-3-0t64 | libgtk-3-0, libnss3, libasound2t64 | libasound2, libgbm1, libxss1, libxtst6, libatspi2.0-0t64 | libatspi2.0-0, libsecret-1-0, xdg-utils',
    'Section: video',
    'Priority: optional',
    `Homepage: ${pkg.homepage}`,
    'Description: Free video editor with local AI',
    ' Kadro edits video on your computer: captions in one click, shorts from long videos,',
    ' cuts on the beat, background removal, voice-over, 120+ transitions. No account,',
    ' no watermark, AI runs locally.',
    '',
  ].join('\n'));
  // песочница Chromium: помощник chrome-sandbox должен принадлежать root и иметь setuid (как у Chrome и VS Code)
  fs.writeFileSync(path.join(ctl, 'postinst'), [
    '#!/bin/sh',
    'set -e',
    'chown root:root /opt/Kadro/chrome-sandbox || true',
    'chmod 4755 /opt/Kadro/chrome-sandbox || true',
    'if command -v update-desktop-database >/dev/null 2>&1; then update-desktop-database -q /usr/share/applications || true; fi',
    'if command -v gtk-update-icon-cache >/dev/null 2>&1; then gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true; fi',
    'exit 0',
    '',
  ].join('\n'), { mode: 0o755 });
  fs.writeFileSync(path.join(ctl, 'postrm'), [
    '#!/bin/sh',
    'set -e',
    'if command -v update-desktop-database >/dev/null 2>&1; then update-desktop-database -q /usr/share/applications || true; fi',
    'exit 0',
    '',
  ].join('\n'), { mode: 0o755 });
  fs.rmSync(DEB, { force: true });
  run('dpkg-deb', ['--root-owner-group', '-Zxz', '--build', root, DEB]);
  fs.rmSync(root, { recursive: true, force: true });
  console.log(`  ${path.basename(DEB)} ${(fs.statSync(DEB).size / 1e6).toFixed(0)} МБ`);
}

await buildApp();
if (!has('app-only')) {
  const ffmpeg = path.join(RES, 'bin', 'ffmpeg');
  buildAppImage(ffmpeg);
  buildDeb(ffmpeg);
}
console.log('\nГотово:', APP_DIR);
