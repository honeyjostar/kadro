import type { HwInfo } from '../shared/hw';
// Главный процесс Kadro: окно, доступ к файлам, импорт, экспорт, ИИ-задачи.
import { needsLightCopy, weakPc, type LightCopyPref } from '../shared/lightCopy';
import './lang'; // язык — раньше всего остального
import { tx, uiLang } from '../shared/i18n';
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, net, protocol, shell, utilityProcess, type UtilityProcess } from 'electron';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { AiJob, AiResponse, DemoFiles, ExportReq, HomeInfo, LibFolder, ModelInfo, RecentProject, ThemePref, VoiceInfo } from '../shared/ipc';
import { countDeep, forgetLibMeta, libMeta, listDir, searchDir } from './library';
import { cacheInfo, cleanTempOnStart, clearCache, knownProjectPaths } from './cache';
import { activatePack, ensurePluginDirs, installFiles, installFromCatalog, listPlugins, loadCatalog, refreshPack, removePlugin, removeWorkshopTemplate, watchPlugins } from './plugins';
import { FONT_EXT, installFonts, listUserFonts, loadableFace, removeUserFonts, systemFontDirs, systemFonts, userFontsDir } from './fonts';
import { packProject, packageExtras, relinkProject } from './pack';
import { referenceTemplate } from './refEdit';
import { normPath } from '../shared/cache';
import { copyName, safeFileName } from '../shared/projects';
import { scrubLog, type BugInfo } from '../shared/bugReport';
import { onsetEnvelope } from '../shared/audioSync';

import { cancelDownload, check as checkUpdate, clearUpdated, download as downloadUpdate, initUpdater, install as installUpdate, setAutoCheck, updateState } from './updater';
import * as m3d from './model3d';
import { highlights, readExtra, writeExtra } from './highlights';
import { applyShortcutIcons, applyWindowIcon, CustomStyles, ensureCustomFiles, iconPng, makeCustomIcon } from './appearance';
import { KadroTray } from './tray';
import { normalizeAppearance, type Appearance } from '../shared/appearance';
import type { AspectKey, ExportFormat, MediaAsset, Project, VideoCodec } from '../shared/types';
import { codecExt } from '../shared/types';
import { decodeSubtitleBytes } from '../shared/subtitles';
import { isKadroUrl } from '../shared/links';
import { afterExport, type StarAnswer } from '../shared/star';
import { introAccent, introPlan } from '../shared/intro';
import { labStats } from '../shared/colorMatch';
import { duckNow, setDuck, type DuckSettings } from '../shared/duck';
import type { CoachState } from '../shared/coach';
import { LOGO_EXTS } from '../shared/logo';
import { beginActivity, startSysmon, stopSysmon } from './sysmon';
import { addGifs, GIF_EXT, gifsDir, inGifs, listGifs, removeGif } from './gifs';
import { statDay, statDue, statUrl } from '../shared/stats';
import { enterCode, newRefCode, type RefResult, type Rewards } from '../shared/rewards';
import { SPEECH_STEP } from '../shared/autoEdit';
import { SFX_IDS, setSfxFiles } from '../shared/sfx';
import { refreshNext, savedNext } from './next';
import type { NextInfo } from '../shared/next';
import { AI_MIRROR, ASR_MODELS, asrModelReady, TTS_VOICES, ttsVoiceReady, type AsrModelId, type TtsVoiceId } from './ai/models';
import { denoise } from './ai/denoise';
import { masterAudio } from './ai/audioMaster';
import { processVoice } from './ai/voice';
import { stabilize } from './ai/stab';
import { freezeFrame, retime } from './retime';
import { beautify } from './ai/beauty';
import { listVersions, readVersion, snapshot } from './versions';
import { cleanAbout, SURVEY_COUNTER } from '../shared/survey';
import { netFetch } from './ai/download';
import { fastEnhance } from './ai/enhance';
import { enhanceTarget } from '../shared/enhance';
import { ffmpegToBuffer, runFfmpeg, setBackgroundThreads } from './ffrun';
import { initScreenRec } from './screenrec';
import { importLutFile, listLutFiles, lutsDir } from './luts';
import { BUILTIN_TEMPLATES, DEMO_SCENES, isTemplate, type Template } from '../shared/templates';
import { projectDuration } from '../shared/timeline';
import { bundledFile, cacheDir, dataDir, ffmpegPath, ffprobePath, modelsDir, sherpaDmlDir } from './bins';
import { asrBenchKey, decideAsrDevice, DML_FALLBACK, gpuKey, type AsrBench, type AsrDevice, type AsrDeviceInfo, type AsrDevicePref } from '../shared/asrDevice';
import { exportProject, exportSpeechAudio, glFrames } from './exporter';
import { DRIVER_PAGES, hardwareBasic, hardwareInfo } from './hardware';
import { MEDIA_EXT, analyze, coverIfReady, makeCover, makePeaks, makeProxy, makeThumbs, probe, setLightCopyRule } from './media';
import { Queue } from '../shared/queue';
import { importBudget, type EditingProfile } from '../shared/performance';

void net;
const isDev = !app.isPackaged;
const LOG = () => path.join(dataDir(), 'kadro.log');
function log(...a: unknown[]): void {
  const line = `[${new Date().toISOString()}] ${a.map((x) => (x instanceof Error ? x.stack : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}\n`;
  try { fs.appendFileSync(LOG(), line); } catch { /* нет доступа к логу — не критично */ }
  if (isDev) process.stdout.write(line);
}

// В тестах — отдельная папка данных, чтобы не трогать настоящие проекты
if (process.env.KADRO_DATA) app.setPath('userData', process.env.KADRO_DATA);

protocol.registerSchemesAsPrivileged([{
  scheme: 'kmedia',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true, bypassCSP: true },
}]);

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/webm',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg',
  '.opus': 'audio/ogg', '.flac': 'audio/flac', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp', '.avif': 'image/avif',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2',
};

/** Отдаёт локальный файл плееру с поддержкой Range (без неё не работает перемотка видео). */
function serveFile(req: Request): Response {
  const url = new URL(req.url);
  const file = decodeURIComponent(url.pathname.replace(/^\//, ''));
  let stat: fs.Stats;
  try { stat = fs.statSync(file); } catch { return new Response('not found', { status: 404 }); }
  const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' };
  const range = req.headers.get('range');
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = m && m[1] ? Number(m[1]) : 0;
    let end = m && m[2] ? Number(m[2]) : stat.size - 1;
    if (m && !m[1] && m[2]) { start = Math.max(0, stat.size - Number(m[2])); end = stat.size - 1; }
    end = Math.min(end, stat.size - 1);
    if (start > end || start >= stat.size) return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${stat.size}` } });
    const stream = Readable.toWeb(fs.createReadStream(file, { start, end })) as unknown as ReadableStream;
    return new Response(stream, { status: 206, headers: { ...base, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${stat.size}` } });
  }
  const stream = Readable.toWeb(fs.createReadStream(file)) as unknown as ReadableStream;
  return new Response(stream, { status: 200, headers: { ...base, 'Content-Length': String(stat.size) } });
}

let win: BrowserWindow | null = null;

/** Файлы, с которыми Kadro запустили («Открыть с помощью», двойной щелчок по .kadro, перетаскивание на ярлык). */
function filesFromArgv(argv: string[]): string[] {
  if (process.env.KADRO_OPEN_FILES) return process.env.KADRO_OPEN_FILES.split('|'); // автотесты
  const ok = new Set(['kadro', ...MEDIA_EXT]);
  return argv.slice(1).filter((a) => {
    if (!a || a.startsWith('-')) return false;
    try { return fs.statSync(a).isFile() && ok.has(path.extname(a).slice(1).toLowerCase()); } catch { return false; }
  });
}
let pendingOpen: string[] = filesFromArgv(process.argv);
const customStyles = new CustomStyles(() => win, (st) => win?.webContents.send('appearance:custom', st));

/** Цвета рамки окна под тему: фон и значки свернуть/закрыть (Windows рисует их поверх нашей верхней панели). */
function chromeColors(): { bg: string; symbol: string } {
  return nativeTheme.shouldUseDarkColors ? { bg: '#15131a', symbol: '#d9d3e3' } : { bg: '#eeedf2', symbol: '#2a2633' };
}
function applyTheme(pref: ThemePref): void {
  nativeTheme.themeSource = pref;
  // окно не всегда узнаёт о смене через prefers-color-scheme — сообщаем явно
  win?.webContents.send('theme:changed', { pref, dark: nativeTheme.shouldUseDarkColors });
  const c = chromeColors();
  if (win && !win.isDestroyed()) {
    win.setBackgroundColor(c.bg);
    if (process.platform !== 'darwin') { try { win.setTitleBarOverlay({ color: c.bg, symbolColor: c.symbol, height: 40 }); } catch { /* старая система */ } }
  }
}

function createWindow(): void {
  const colors = chromeColors();
  win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1100,
    minHeight: 680,
    backgroundColor: colors.bg,
    title: 'Kadro',
    show: false,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    // кнопки «свернуть / развернуть / закрыть» рисует сам Electron поверх нашей шапки — в Windows и в Linux
    titleBarOverlay: process.platform !== 'darwin' ? { color: colors.bg, symbolColor: colors.symbol, height: 40 } : false,
    icon: iconPng(appearance()),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });
  win.setMenu(null);
  // закрыли окно во время экспорта — оно прячется, экспорт доделывается в фоне (значок у часов)
  win.on('close', (e) => { if (tray.onClose()) e.preventDefault(); });
  win.once('ready-to-show', () => { if (!process.env.KADRO_HIDDEN) win?.show(); });
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') win?.webContents.toggleDevTools();
  });
  // окно упало (нехватка памяти, сбой видеодрайвера) — перезагружаем: черновик сохраняется автоматически
  let lastReload = 0;
  win.webContents.on('render-process-gone', (_e, d) => {
    log('renderer gone', d);
    if (d.reason === 'clean-exit' || !win || win.isDestroyed()) return;
    if (Date.now() - lastReload < 10_000) return; // не уходим в бесконечный перезапуск
    lastReload = Date.now();
    win.webContents.reload();
  });
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 2) log('renderer:', message); });
  // размер интерфейса и своё оформление — после каждой загрузки страницы
  win.webContents.on('did-finish-load', () => {
    win?.webContents.setZoomFactor(appearance().uiScale);
    customStyles.reattach();
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

// ---------- ИИ-процесс ----------
type Lane = 'speech' | 'vision';
const workers = new Map<Lane, UtilityProcess>();
/** Задачи в работе; w — процесс, которому отдана задача (процесс речи может смениться, пока старый ещё закрывается). */
const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; lane: Lane; w: UtilityProcess }>();

/** ИИ-процесс: «speech» — речь и паузы (sherpa-onnx), «vision» — удаление фона (onnxruntime). */
function aiWorker(lane: Lane): UtilityProcess {
  const existing = workers.get(lane);
  if (existing) return existing;
  const engine = lane === 'speech' ? speechEngineNext : 'cpu';
  const w = utilityProcess.fork(path.join(__dirname, '..', 'worker', 'aiWorker.js'), [], {
    serviceName: lane === 'speech' ? 'Kadro Speech' : 'Kadro Vision',
    env: {
      ...process.env,
      KADRO_ASR_ENGINE: engine,
      KADRO_SHERPA_DML: sherpaDmlDir() ?? '',
      KADRO_RESOURCES: app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', '..', 'resources'),
      KADRO_DATA: dataDir(),
      KADRO_MODELS: modelsDir(),
      KADRO_FFMPEG: ffmpegPath(),
      KADRO_FFPROBE: ffprobePath(),
    },
    stdio: 'pipe',
  });
  workers.set(lane, w);
  if (lane === 'speech') speechEngine.set(w, engine);
  w.stdout?.on('data', (d) => log(`ai ${lane}:`, d.toString().trim()));
  w.stderr?.on('data', (d) => {
    const t = d.toString();
    log(`ai ${lane} err:`, t.trim());
    const at = lane === 'speech' ? t.search(DML_FALLBACK) : -1;
    if (at >= 0) asrGpuFellBack(t.slice(at, at + 300).replace(/\s+/g, ' ')); // с причиной — для «Сообщить об ошибке»
  });
  w.on('message', (m: { id?: string; type: string; p?: number; stage?: string; result?: unknown; message?: string; bench?: Omit<AsrBench, 'at'>; engine?: 'dml' | 'cpu' }) => {
    if (m.type === 'ready' && lane === 'speech' && m.engine) { speechEngine.set(w, m.engine); log('ai speech engine', m.engine); }
    if (!m.id) return;
    if (m.type === 'asrBench' && m.bench) asrBenchDone(m.id, m.bench);
    else if (m.type === 'asrGpuError') asrGpuFellBack(m.message ?? 'DirectML');
    else if (m.type === 'progress') { lastProgress.set(m.id, Date.now()); win?.webContents.send('ai:progress', m.id, m.p, m.stage); }
    else if (m.type === 'done') { pending.get(m.id)?.resolve(m.result); pending.delete(m.id); }
    else if (m.type === 'error') { pending.get(m.id)?.reject(new Error(m.message)); pending.delete(m.id); }
  });
  w.on('exit', (code) => {
    log(`ai ${lane} exit`, code);
    if (workers.get(lane) === w) workers.delete(lane);
    for (const [id, p] of pending) {
      if (p.w !== w) continue; // задачи нового процесса этой же полосы не трогаем
      p.reject(Object.assign(new Error(tx('ИИ-процесс неожиданно завершился. Попробуй ещё раз.')), { crashed: true, code }));
      pending.delete(id);
    }
  });
  return w;
}

function workerCall<T>(id: string, msg: Record<string, unknown>): Promise<T> {
  // onnxruntime-node (фон, слежение, перевод) — в процессе «vision», sherpa-onnx — в «speech»
  const lane: Lane = ['removeBg', 'reframe', 'translate', 'mtDownload', 'faces', 'trackBox', 'enhance', 'depth', 'blocks', 'segPrepare', 'segFrame', 'segPoint', 'objectCut'].includes(String(msg.kind)) ? 'vision' : 'speech';
  return new Promise<T>((resolve, reject) => {
    const w = aiWorker(lane);
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, lane, w });
    w.postMessage({ id, ...msg });
  });
}

const aiAborts = new Map<string, AbortController>();

// ---------- распознавание речи: видеокарта или процессор ----------
// Процесс речи запускается с обычной сборкой sherpa-onnx или со сборкой с DirectML (у них разные onnxruntime.dll,
// в одном процессе — только одна). Сборка меняется перезапуском процесса, когда он свободен.
const speechEngine = new WeakMap<UtilityProcess, 'dml' | 'cpu'>();
let speechEngineNext: 'dml' | 'cpu' = 'cpu';
/** Идущее распознавание на видеокарте (или сравнение): куда записать, если DirectML не включился. */
let asrGpuJob: { id: string; model: AsrModelId; gpus: string; fell?: string; until?: number } | null = null;
let asrLast: AsrDeviceInfo['last'];
/** Когда задача последний раз сообщала о ходе работы — видеокарта, зависшая без ответа, видна по тишине. */
const lastProgress = new Map<string, number>();
const GPU_HANG_MS = Number(process.env.KADRO_TEST_GPU_HANG_MS) || 120_000;
const asrTestDml = () => !!process.env.KADRO_TEST_ASR_DML;

/** Можно ли на видеокарте: Windows, сборка с DirectML на месте, видеокарта определилась. */
async function asrGpuAvailable(): Promise<{ ok: boolean; why?: AsrDeviceInfo['why']; gpus: { name: string; driver?: string }[] }> {
  const hw = await hardwareBasic().catch(() => null);
  const gpus = hw?.gpus ?? [];
  if (!asrTestDml()) {
    if (process.platform !== 'win32') return { ok: false, why: 'os', gpus };
    if (!sherpaDmlDir()) return { ok: false, why: 'build', gpus };
  }
  if (!gpus.length) return { ok: false, why: 'gpu', gpus };
  return { ok: true, gpus };
}

function asrBenchDone(id: string, b: Omit<AsrBench, 'at'>): void {
  if (!asrGpuJob || asrGpuJob.id !== id) return;
  const s = readSettings();
  const key = `${asrGpuJob.model}|${asrGpuJob.gpus}`;
  writeSettings({ ...s, asrBench: { ...s.asrBench, [key]: { ...b, at: Date.now() } } });
  log('asr bench', key, JSON.stringify(b));
}

/** DirectML не включился (sherpa-onnx ушёл на процессор) или видеокарта уронила процесс: «Авто» больше её не берёт. */
function asrGpuFellBack(why: string): void {
  const j = asrGpuJob;
  if (!j || (j.until && Date.now() > j.until)) return;
  j.fell = why;
  const s = readSettings();
  writeSettings({ ...s, asrGpuFailed: { ...s.asrGpuFailed, [j.gpus]: why.slice(0, 300) } });
  log('asr gpu failed', why);
}

/** Сбой видеокарты для этих видеокарт. «crash 0» — не сбой: так 0.9.3 по ошибке записывал закрытие старого процесса речи. */
function gpuFailure(s: Settings, gk: string): string | undefined {
  const f = s.asrGpuFailed?.[gk];
  return f && f !== 'crash 0' ? f : undefined;
}

async function asrDeviceInfo(): Promise<AsrDeviceInfo> {
  const s = readSettings();
  const av = await asrGpuAvailable();
  const gk = gpuKey(av.gpus);
  const bench: AsrDeviceInfo['bench'] = {};
  for (const m of Object.keys(ASR_MODELS) as AsrModelId[]) { const b = s.asrBench?.[`${m}|${gk}`]; if (b) bench[m] = b; }
  return { pref: s.asrDevice ?? 'auto', available: av.ok, why: av.why, gpu: av.gpus.map((g) => g.name).join(', ') || undefined, bench, failed: gpuFailure(s, gk), last: asrLast };
}

/** Модель на видеокарте занимает её память: процесс речи, простоявший без дела 3 минуты, закрывается (следующая задача запустит новый). */
let gpuIdleTimer: ReturnType<typeof setTimeout> | null = null;
function releaseGpuLater(): void {
  if (gpuIdleTimer) clearTimeout(gpuIdleTimer);
  gpuIdleTimer = setTimeout(() => {
    gpuIdleTimer = null;
    const w = workers.get('speech');
    if (!w || speechEngine.get(w) !== 'dml') return;
    if ([...pending.values()].some((p) => p.lane === 'speech')) { releaseGpuLater(); return; }
    workers.delete('speech');
    w.kill();
    log('ai speech: idle on GPU — stopped to free video memory');
  }, 180_000);
}

/** Распознать речь: решить, где (видеокарта, процессор или сначала сравнить), подготовить процесс речи. */
async function transcribeOn(id: string, wav: string, model: AsrModelId): Promise<{ cues: { start: number; end: number; text: string }[]; text: string; device: AsrDevice }> {
  type R = { cues: { start: number; end: number; text: string }[]; text: string; device: AsrDevice; speechSec: number; decodeSec: number };
  const s = readSettings();
  const av = await asrGpuAvailable();
  const gk = gpuKey(av.gpus);
  let device = decideAsrDevice(s.asrDevice ?? 'auto', { available: av.ok, failed: !!gpuFailure(s, gk), bench: s.asrBench?.[asrBenchKey(model, av.gpus)] });
  const want = device === 'cpu' ? 'cpu' : 'dml';
  const cur = workers.get('speech');
  const busy = [...pending.values()].some((p) => p.lane === 'speech');
  if (cur && speechEngine.get(cur) !== want) {
    // свободен — перезапустить с нужной сборкой; занят (озвучка, скачивание) — на этот раз на процессоре
    if (!busy) { workers.delete('speech'); cur.kill(); } else device = 'cpu';
  }
  speechEngineNext = want;
  let hung = false;
  const run = async (dev: AsrDevice | 'bench'): Promise<R> => {
    asrGpuJob = dev === 'cpu' ? null : { id, model, gpus: gk };
    lastProgress.set(id, Date.now());
    // видеокарта зависла (драйвер не отвечает) — остановить процесс речи; дальше — как при падении
    const watch = dev === 'cpu' ? null : setInterval(() => {
      if (Date.now() - (lastProgress.get(id) ?? Date.now()) < GPU_HANG_MS) return;
      hung = true;
      log('asr gpu hang — restarting speech worker');
      const w = workers.get('speech');
      if (w) w.kill();
    }, 5000);
    try {
      const r = await workerCall<R>(id, { kind: 'transcribe', wav, model, device: dev });
      if (asrGpuJob?.fell) r.device = 'cpu';
      return r;
    } finally {
      if (watch) clearInterval(watch);
      lastProgress.delete(id);
      // сообщение sherpa-onnx в журнале может прийти чуть позже ответа
      if (asrGpuJob?.id === id) asrGpuJob.until = Date.now() + 3000;
    }
  };
  let r: R;
  try {
    r = await run(device);
  } catch (e) {
    if (device === 'cpu' || !(e as { crashed?: boolean }).crashed) throw e;
    // видеокарта уронила процесс речи — запомнить и распознать на процессоре
    asrGpuJob = { id, model, gpus: gk };
    asrGpuFellBack(hung ? 'hang' : `crash ${(e as { code?: number }).code ?? ''}`.trim());
    asrGpuJob = null;
    speechEngineNext = 'cpu';
    r = await run('cpu');
  }
  asrLast = { device: r.device, model, speechSec: r.speechSec, decodeSec: r.decodeSec };
  if (r.device === 'gpu') releaseGpuLater();
  log('asr', model, r.device, `${r.speechSec.toFixed(1)}s speech in ${r.decodeSec.toFixed(2)}s`);
  return r;
}

/** Как называть ИИ-задачу в «Нагрузке ПК». */
function activityLabel(kind: AiJob['kind']): string {
  const names: Partial<Record<AiJob['kind'], string>> = {
    audioMaster: 'Audio Master',
    highlights: tx('Разбор видео'), beats: tx('Поиск ритма'), captions: tx('Субтитры'), tts: tx('Озвучка'), translate: tx('Перевод'),
    reframe: tx('Кадрирование'), faces: tx('Поиск лиц'), objectCut: tx('Выделение объекта'), segFrame: tx('Выделение объекта'), segPoint: tx('Выделение объекта'), segPrepare: tx('Выделение объекта'), refEdit: tx('Повтор монтажа'), reach: tx('Проверка охватов'),
  };
  return names[kind] ?? tx('ИИ: {0}', kind);
}

async function runAi(job: AiJob): Promise<AiResponse> {
  const id = job.jobId;
  const send = (p: number, stage?: string) => win?.webContents.send('ai:progress', id, p, stage);
  try {
    if (job.kind === 'download') {
      await workerCall(id, { kind: 'download', model: job.model });
      return { ok: true, output: { kind: 'download' } };
    }
    if (job.kind === 'captions') {
      if (!asrModelReady(job.model)) return { ok: false, error: tx('Модель распознавания не скачана') };
      const ac = new AbortController();
      aiAborts.set(id, ac);
      send(0.01, tx('Собираю звук'));
      const wav = path.join(cacheDir('tmp'), `speech_${Date.now()}.wav`);
      await exportSpeechAudio({ project: job.project, includeMusic: job.includeMusic }, wav, ac.signal);
      try {
        const r = await transcribeOn(id, wav, job.model);
        return { ok: true, output: { kind: 'captions', cues: r.cues, text: r.text, device: r.device } };
      } finally {
        fs.rmSync(wav, { force: true });
      }
    }
    if (job.kind === 'silence') {
      const r = await workerCall<{ ranges: [number, number][] }>(id, { kind: 'silence', path: job.path, in: job.in, out: job.out });
      return { ok: true, output: { kind: 'silence', ranges: r.ranges } };
    }
    if (job.kind === 'audioMaster') {
      const ac = new AbortController();
      aiAborts.set(id, ac);
      const clips = await masterAudio(job.clips, send, ac.signal);
      return { ok: true, output: { kind: 'audioMaster', clips } };
    }
    if (job.kind === 'denoise') {
      const ac = new AbortController();
      aiAborts.set(id, ac);
      const out = path.join(cacheDir('ai'), `voice_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.flac`);
      await denoise(job.path, job.in, job.out - job.in, out, (p) => send(p, tx('Чищу голос')), ac.signal);
      return { ok: true, output: { kind: 'denoise', path: out, range: [job.in, job.out] } };
    }
    if (job.kind === 'removeBg') {
      const out = path.join(cacheDir('ai'), `nobg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.webm`);
      await workerCall(id, { kind: 'removeBg', path: job.path, in: job.in, out: job.out, width: job.width, height: job.height, fps: job.fps, outPath: out });
      const off = job.offset ?? 0; // источник — стабилизированная копия: её время 0 = off в исходнике
      return { ok: true, output: { kind: 'removeBg', path: out, range: [job.in + off, job.out + off] } };
    }
    if (job.kind === 'voice') {
      const ac = new AbortController();
      aiAborts.set(id, ac);
      const out = path.join(cacheDir('ai'), `fx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.flac`);
      await processVoice(job.path, job.in, job.out - job.in, job.effect, job.denoise, out, (p) => send(p, tx('Меняю голос')), ac.signal, job.pitch ?? 0, job.mix ?? 1);
      return { ok: true, output: { kind: 'voice', path: out, range: [job.in, job.out] } };
    }
    if (job.kind === 'stab') {
      const ac = new AbortController();
      aiAborts.set(id, ac);
      const out = path.join(cacheDir(job.preview ? 'tmp' : 'ai'), `stab_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.mp4`);
      await stabilize(job.path, job.in, job.out - job.in, job.strength, out, (p) => send(p, tx('Стабилизирую')), ac.signal, job.mode);
      return { ok: true, output: { kind: 'stab', path: out, range: [job.in + (job.offset ?? 0), job.out + (job.offset ?? 0)] } };
    }
    if (job.kind === 'modelImport') {
      await workerCall(id, { kind: 'install', what: job.what, model: job.id, file: job.file });
      return { ok: true, output: { kind: 'download' } };
    }
    if (job.kind === 'ttsDownload') {
      await workerCall(id, { kind: 'ttsDownload', voice: job.voice });
      return { ok: true, output: { kind: 'download' } };
    }
    if (job.kind === 'tts') {
      if (!ttsVoiceReady(job.voice)) return { ok: false, error: tx('Голос не скачан') };
      const out = path.join(cacheDir('tts'), `tts_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.wav`);
      const r = await workerCall<{ duration: number }>(id, { kind: 'tts', text: job.text, voice: job.voice, speed: job.speed, outPath: out });
      return { ok: true, output: { kind: 'tts', path: out, duration: r.duration } };
    }
    if (job.kind === 'translate') {
      const { mtPairs, mtReady } = await import('./ai/mtModels');
      const { routeFor } = await import('../shared/translate');
      const info = await mtPairs();
      const route = routeFor(job.from, job.to, new Set(info.pairs));
      if (!route) return { ok: false, error: tx('Для этих языков нет модели перевода') };
      if (!route.length) return { ok: true, output: { kind: 'translate', texts: job.texts } };
      const missing = route.filter((p) => !mtReady(p));
      if (missing.length) await workerCall(`${id}`, { kind: 'mtDownload', pairs: missing });
      const r = await workerCall<{ texts: string[] }>(id, { kind: 'translate', texts: job.texts, route });
      return { ok: true, output: { kind: 'translate', texts: r.texts } };
    }
    if (job.kind === 'beats') {
      // нейросеть ритма — скачиваем один раз (в собранной программе); не вышло — ритм как раньше
      if (app.isPackaged || process.env.KADRO_CLIP_DOWNLOAD === '1') {
        const { beatNetReady, downloadBeatNet } = await import('./ai/beatNet');
        if (!beatNetReady()) await downloadBeatNet((p) => send(p * 0.5, tx('Скачиваю нейросеть ритма — один раз'))).catch((e) => log('beatnet download', e instanceof Error ? e.message : e));
      }
      const r = await workerCall<{ beats: number[]; bpm: number; shape?: import('../shared/beats').MusicShape }>(id, { kind: 'beats', path: job.path });
      return { ok: true, output: { kind: 'beats', beats: r.beats, bpm: r.bpm, shape: r.shape } };
    }
    if (job.kind === 'refEdit') {
      const ac = new AbortController();
      aiAborts.set(id, ac);
      const r = await referenceTemplate(job.path, (p, stage) => send(p, stage), ac.signal);
      return { ok: true, output: { kind: 'refEdit', ...r } };
    }
    if (job.kind === 'reach') {
      const ac = new AbortController();
      aiAborts.set(id, ac);
      const { reachScan } = await import('./reach');
      const report = await reachScan(job.path, job.platform, (p, stage) => send(p, stage), ac.signal);
      return { ok: true, output: { kind: 'reach', report } };
    }
    if (job.kind === 'vision') {
      const ac = new AbortController();
      aiAborts.set(id, ac);
      const { searchFrames } = await import('./ai/vision');
      const found = await searchFrames(job.path, job.duration, job.query, !!job.light, ac.signal, send);
      return { ok: true, output: { kind: 'vision', ...found } };
    }
    if (job.kind === 'highlights') {
      const ac = new AbortController();
      aiAborts.set(id, ac);
      let hl = await highlights(job.path, job.duration, (p) => send(job.smart ? p * 0.7 : p, tx('Смотрю видео')), ac.signal, job.light, job.bridge);
      // авто-ролик: ещё и смысл кадров (модель CLIP) — титры, логотипы и чёрный экран не попадут в ролик
      if (job.smart) {
        const { withMeaning } = await import('./ai/clip');
        hl = await withMeaning(job.path, job.duration, hl, { light: job.light, signal: ac.signal, onProgress: (p, label) => send(0.7 + 0.3 * p, label), log, width: job.width, height: job.height });
      }
      // громкость (уровень RMS) на тех же шагах — для игр, где моменты ищутся по звуку, а не по речи
      let loud: number[] | undefined;
      let speech: number[] | undefined;
      if (job.loud || job.speech) {
        try {
          const rate = 4000;
          const cachedSpeech = job.speech && !job.loud ? readExtra<number[]>(job.path, 'speech') : null;
          if (cachedSpeech?.length) return { ok: true, output: { kind: 'highlights', hl, speech: cachedSpeech } };
          const buf = await ffmpegToBuffer(['-hide_banner', '-v', 'error', '-i', job.path, '-vn', '-ac', '1', '-ar', String(rate), '-f', 's16le', 'pipe:1'], ac.signal, true);
          const pcm = new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 2));
          const rms = (per: number) => {
            const out: number[] = [];
            for (let i = 0; i < pcm.length; i += per) {
              let s = 0;
              const e = Math.min(pcm.length, i + per);
              for (let k = i; k < e; k++) s += pcm[k] * pcm[k];
              out.push(Math.round((Math.sqrt(s / Math.max(1, e - i)) / 32768) * 1e4) / 1e4);
            }
            return out;
          };
          if (job.loud) loud = rms(Math.max(1, Math.round(hl.step * rate)));
          if (job.speech) {
            speech = rms(Math.round(SPEECH_STEP * rate));
            writeExtra(job.path, 'speech', speech);
          }
        } catch (err) { if (ac.signal.aborted) throw err; log('loudness failed', job.path, err); }
      }
      return { ok: true, output: { kind: 'highlights', hl, loud, speech } };
    }
    if (job.kind === 'faces') {
      const r = await workerCall<{ frames: import('../shared/blur').DetFrame[] }>(id, { kind: 'faces', path: job.path, in: job.in, out: job.out, width: job.width, height: job.height, image: job.image });
      return { ok: true, output: { kind: 'faces', frames: r.frames } };
    }
    if (job.kind === 'segPrepare') {
      await workerCall(id, { kind: 'segPrepare' });
      return { ok: true, output: { kind: 'download' } };
    }
    if (job.kind === 'segFrame') {
      const { segReady } = await import('./ai/segment');
      if (!segReady()) return { ok: false, error: 'SEG_MODEL' };
      await workerCall(id, { kind: 'segFrame', key: id, path: job.path, t: job.t });
      return { ok: true, output: { kind: 'segFrame', key: id } };
    }
    if (job.kind === 'segPoint') {
      const r = await workerCall<{ mask: Uint8Array; score: number; levels: number; present: boolean } | null>(id, { kind: 'segPoint', key: job.key, points: job.points, level: job.level ?? null });
      if (!r) return { ok: false, error: 'SEG_FRAME' };
      return { ok: true, output: { kind: 'segPoint', mask: new Uint8Array(r.mask), score: r.score, levels: r.levels, present: r.present } };
    }
    if (job.kind === 'objectCut') {
      const out = path.join(cacheDir('ai'), `obj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.webm`);
      const r = await workerCall<{ found: number }>(id, { kind: 'objectCut', path: job.path, in: job.in, out: job.out, at: job.at, points: job.points, level: job.level ?? null, width: job.width, height: job.height, fps: job.fps, outPath: out });
      const off = job.offset ?? 0;
      return { ok: true, output: { kind: 'objectCut', path: out, range: [job.in + off, job.out + off], found: r.found } };
    }
    if (job.kind === 'trackBox') {
      const r = await workerCall<{ boxes: import('../shared/types').BlurBox[] }>(id, { kind: 'trackBox', path: job.path, in: job.in, out: job.out, at: job.at, box: job.box, width: job.width, height: job.height });
      return { ok: true, output: { kind: 'trackBox', boxes: r.boxes } };
    }
    if (job.kind === 'reframe') {
      const r = await workerCall<{ points: { t: number; x: number; y: number; found: boolean }[] }>(id, { kind: 'reframe', path: job.path, in: job.in, out: job.out, width: job.width, height: job.height });
      return { ok: true, output: { kind: 'reframe', points: r.points } };
    }
    if (job.kind === 'retime') {
      const ac = new AbortController();
      aiAborts.set(id, ac);
      const r = await retime(job, (p) => send(p, job.timelapse ? tx('Собираю таймлапс') : job.smooth ? tx('Дорисовываю кадры') : job.reverse ? tx('Переворачиваю') : tx('Меняю скорость')), ac.signal);
      return { ok: true, output: { kind: 'retime', path: r.path, duration: r.duration } };
    }
    if (job.kind === 'depth') {
      const out = path.join(cacheDir('ai'), `depth_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.png`);
      const r = await workerCall<{ path: string; w: number; h: number }>(id, { kind: 'depth', path: job.path, width: job.width, height: job.height, at: job.at ?? 0, outPath: out });
      return { ok: true, output: { kind: 'depth', path: r.path, w: r.w, h: r.h } };
    }
    if (job.kind === 'enhance') {
      const tgt = enhanceTarget(job.width, job.height);
      const out = path.join(cacheDir('ai'), `enhance_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.mp4`);
      const range: [number, number] = [job.in + job.offset, job.out + job.offset];
      if (job.mode === 'fast') {
        const ac = new AbortController();
        aiAborts.set(id, ac);
        await fastEnhance(job.path, job.in, job.out - job.in, job.width, job.height, tgt, out, (p) => send(p, tx('Улучшаю качество')), ac.signal);
        return { ok: true, output: { kind: 'enhance', path: out, range, size: [tgt.w, tgt.h] } };
      }
      const r = await workerCall<{ device: 'gpu' | 'cpu' }>(id, { kind: 'enhance', path: job.path, in: job.in, out: job.out, width: job.width, height: job.height, fps: job.fps, tw: tgt.w, th: tgt.h, outPath: out });
      return { ok: true, output: { kind: 'enhance', path: out, range, size: [tgt.w, tgt.h], device: r.device } };
    }
    if (job.kind === 'blocks') {
      const out = path.join(cacheDir('ai'), `blocks_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.mp4`);
      await workerCall(id, { kind: 'blocks', path: job.path, in: job.in, out: job.out, width: job.width, height: job.height, fps: job.fps, size: job.size, depth: job.depth, outPath: out });
      return { ok: true, output: { kind: 'blocks', path: out, range: [job.in + job.offset, job.out + job.offset] } };
    }
    if (job.kind === 'beauty') {
      const ac = new AbortController();
      aiAborts.set(id, ac);
      const out = path.join(cacheDir('ai'), `beauty_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.mp4`);
      await beautify(job.path, job.in, job.out - job.in, { smooth: job.smooth, bright: job.bright, width: job.width, height: job.height }, out, (p) => send(p, tx('Ретушь')), ac.signal);
      return { ok: true, output: { kind: 'beauty', path: out, range: [job.in + job.offset, job.out + job.offset] } };
    }
    if (job.kind === 'freeze') {
      const out = await freezeFrame(job.path, job.t, job.fps, job.alpha);
      return { ok: true, output: { kind: 'freeze', path: out } };
    }
    return { ok: false, error: tx('Неизвестная задача') };
  } catch (e) {
    log('ai job failed', job.kind, e);
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  } finally {
    aiAborts.delete(id);
  }
}

// ---------- импорт ----------
async function importMedia(paths: string[]) {
  const assets: MediaAsset[] = [];
  const errors: { path: string; message: string }[] = [];
  for (const p of paths) {
    try {
      const { asset, plan } = await analyze(p);
      assets.push(asset);
      void postImport(asset, plan);
    } catch (e) {
      errors.push({ path: p, message: e instanceof Error ? e.message : String(e) });
    }
  }
  return { assets, errors };
}

/** Фоновая обработка файлов — по несколько сразу, а не все разом (см. Queue). */
const cpuThreads = os.cpus().length;
const bgQueue = new Queue(1);
let editingProfile: EditingProfile = 'balanced';

/** После импорта: прокси (если нужен), миниатюры и волна — в фоне, в очереди, с обновлениями в интерфейс. */
function postImport(asset: MediaAsset, plan: 'none' | 'audio' | 'video'): Promise<void> {
  return bgQueue.run(() => postImportNow(asset, plan));
}
async function postImportNow(asset: MediaAsset, plan: 'none' | 'audio' | 'video'): Promise<void> {
  const upd = (patch: Partial<MediaAsset>) => win?.webContents.send('asset:update', asset.id, patch);
  let a = asset;
  if (plan !== 'none') {
    try {
      const pp = await makeProxy(asset, plan);
      a = { ...a, previewPath: pp, proxy: 'ready' };
      upd({ previewPath: pp, proxy: 'ready' });
    } catch (e) {
      log('proxy failed', asset.path, e);
      upd({ proxy: 'error' });
    }
  }
  if (a.kind !== 'audio') {
    try { upd({ thumbs: await makeThumbs(a) }); } catch (e) { log('thumbs failed', e); }
  }
  if (a.hasAudio) {
    try { upd({ peaks: await makePeaks(a) }); } catch (e) { log('peaks failed', e); }
  }
}

/** Проверка файлов открытого проекта: пропавшие помечаем, потерянный кэш (прокси, миниатюры, ИИ) пересобираем в фоне. */
async function refreshProject(project: Project): Promise<Project> {
  const later: (() => void)[] = [];
  for (const a of project.assets) {
    if (a.adjust) { a.missing = false; continue; } // корректирующий слой — без файла
    a.missing = !fs.existsSync(a.path);
    if (a.missing) continue;
    const previewOk = !!a.previewPath && fs.existsSync(a.previewPath);
    const thumbsOk = a.kind === 'audio' || (!!a.thumbs?.length && a.thumbs.every((t) => fs.existsSync(t)));
    if (previewOk && thumbsOk) continue;
    try {
      const { asset, plan } = await analyze(a.path);
      const p = previewOk ? 'none' : plan;
      if (!previewOk) { a.previewPath = a.path; a.proxy = p === 'none' ? 'none' : 'pending'; }
      later.push(() => void postImport({ ...asset, id: a.id, previewPath: a.previewPath }, p));
    } catch (e) {
      log('refresh failed', a.path, e);
    }
  }
  for (const t of project.tracks) for (const c of t.clips) {
    if (c.type !== 'media') continue;
    if (c.chroma?.paint && !fs.existsSync(c.chroma.paint.path)) delete c.chroma.paint; // карта кисти пропала — без неё
    for (const k of ['removeBg', 'denoise', 'stab', 'voice', 'blocks', 'object'] as const) {
      const r = c[k];
      // файл обработки пропал — «не готово» (включённая обработка пересоберётся), остальные поля как были
      if (r && r.status === 'ready' && (!r.path || !fs.existsSync(r.path))) Object.assign(r, { status: 'none', path: undefined });
    }
  }
  // обновления уйдут в окно, когда оно уже подхватит проект
  if (later.length) setTimeout(() => later.forEach((f) => f()), 400);
  return project;
}

// ---------- проекты ----------
const settingsFile = () => path.join(dataDir(), 'settings.json');
interface Settings { lang?: 'ru' | 'en'; welcome?: 'pending' | 'done'; about?: unknown; format?: AspectKey; asrDevice?: AsrDevicePref; asrBench?: Record<string, AsrBench>; asrGpuFailed?: Record<string, string>; lastProject?: string | null; recent?: string[]; showHome?: boolean; theme?: ThemePref; library?: string[]; appearance?: Partial<Appearance>; exportsDone?: number; star?: StarAnswer; nextHidden?: string; intro?: boolean; introAsked?: boolean; lightCopy?: LightCopyPref; duck?: Partial<DuckSettings>; coach?: CoachState; /** анонимная статистика (согласие) */ stats?: boolean; statsSent?: Record<string, string>; /** «Набор создателя» и код приглашения */ rewards?: Rewards; /** раздел «Гифки»: подключённые папки */ gifFolders?: string[]; /** монтаж с телефона: свой Telegram-бот */ tg?: import('./tgbot').TgConf }
const appearance = (): Appearance => normalizeAppearance(readSettings().appearance);
/** Событие анонимной статистики — только с согласия и не чаще раза в день (см. shared/stats). */
async function track(ev: string): Promise<void> {
  const st = readSettings();
  if (!st.stats || process.env.KADRO_NO_STATS || !statDue(st.statsSent, ev)) return;
  const url = statUrl(ev);
  if (!url) return;
  writeSettings({ ...readSettings(), statsSent: { ...(readSettings().statsSent ?? {}), [ev]: statDay() } });
  try { await netFetch()(url, {}); } catch (e) { log('stats', ev, e); }
}

function readSettings(): Settings {
  try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; }
}
function writeSettings(s: Settings): void {
  try { fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2)); } catch { /* не критично */ }
}
/** Запомнить проект в списке недавних (сверху — последний). */
function rememberProject(file: string): void {
  const s = readSettings();
  const recent = [file, ...(s.recent ?? []).filter((x) => path.resolve(x) !== path.resolve(file))].slice(0, MAX_PROJECTS);
  writeSettings({ ...s, lastProject: file, recent });
}
const MAX_PROJECTS = 60;
/** Обложка готова — главный экран перечитает список (несколько обложек подряд — одно обновление). */
let coverTimer: ReturnType<typeof setTimeout> | null = null;
const coversPending = new Set<string>(); // обложки, которые уже делаются или не получились — второй раз не запускаем
function coverReady(): void {
  if (coverTimer) return;
  coverTimer = setTimeout(() => { coverTimer = null; win?.webContents.send('home:covers'); }, 400);
}
/** Заменить путь проекта в списке (переименовали файл). */
function replaceRecent(from: string, to: string | null): void {
  const s = readSettings();
  const same = (x: string) => path.resolve(x) === path.resolve(from);
  const recent = (s.recent ?? []).flatMap((x) => (same(x) ? (to ? [to] : []) : [x]));
  writeSettings({ ...s, recent, lastProject: s.lastProject && same(s.lastProject) ? to : s.lastProject });
}
function recentProjects(): RecentProject[] {
  const out: RecentProject[] = [];
  for (const file of readSettings().recent ?? []) {
    try {
      const st = fs.statSync(file);
      const p = JSON.parse(fs.readFileSync(file, 'utf8')) as Project;
      if (!p?.tracks) continue;
      const media = p.tracks.flatMap((t) => t.clips).filter((c) => c.type === 'media');
      const thumbOf = (id: string) => p.assets.find((a) => a.id === id)?.thumbs?.find((t) => fs.existsSync(t));
      // обложка — кадр первого клипа основной дорожки (крупный, делается в фоне); пока её нет — миниатюра
      const mainT = p.tracks.find((t) => t.kind === 'main');
      const firstClip = [...(mainT?.clips ?? []), ...media].find((c) => c.type === 'media' && p.assets.some((a) => a.id === c.assetId && a.kind !== 'audio' && !a.derived));
      let thumb: string | undefined;
      if (firstClip?.type === 'media') {
        const a = p.assets.find((x) => x.id === firstClip.assetId)!;
        const at = firstClip.in + Math.min(1, (firstClip.out - firstClip.in) / 3);
        thumb = coverIfReady(a, at);
        const ck = `${a.path}|${at}`;
        if (!thumb && !coversPending.has(ck) && fs.existsSync(a.path)) {
          coversPending.add(ck);
          void bgQueue.run(() => makeCover(a, at)).then((f) => { if (fs.existsSync(f)) coverReady(); }, (e) => log('cover failed', e));
        }
      }
      thumb ??= media.map((c) => (c.type === 'media' ? thumbOf(c.assetId) : undefined)).find(Boolean);
      const draft = path.resolve(path.dirname(file)) === path.resolve(dataDir(), 'drafts');
      out.push({ path: file, name: p.name || path.basename(file, '.kadro'), mtime: st.mtimeMs, clips: media.length, duration: projectDuration(p), aspect: p.settings?.aspect ?? '', thumb, size: st.size, draft });
    } catch { /* файл пропал или не читается — не показываем */ }
    if (out.length >= MAX_PROJECTS) break;
  }
  return out;
}
function demoFiles(): DemoFiles {
  const has = (dir: string, name: string) => { const f = bundledFile(dir, name); return fs.existsSync(f) ? f : null; };
  const scenes: Record<string, string> = {};
  for (const s of DEMO_SCENES) { const f = has('demo', `${s}.mp4`); if (f) scenes[s] = f; }
  const previews: Record<string, string> = {};
  for (const t of BUILTIN_TEMPLATES) { const f = has('templates', `${t.id}.mp4`); if (f) previews[t.id] = f; }
  // ролик главного экрана — с надписями на языке интерфейса (нет такого — русский): вертикальный и горизонтальный
  const reel = (name: string) => (uiLang() !== 'ru' && has('demo', `${name}.${uiLang()}.mp4`)) || has('demo', `${name}.mp4`);
  const sfx: Record<string, string> = {};
  for (const id of SFX_IDS) { const f = has('demo', `sfx-${id}.m4a`); if (f) sfx[id] = f; }
  setSfxFiles(sfx);
  const memes: Record<string, string> = {};
  for (const id of ['drama', 'tbc', 'drop', 'tension']) { const f = has('demo', `meme-${id}.m4a`); if (f) memes[id] = f; }
  return { scenes, beat: has('demo', 'beat.m4a'), reel: reel('reel'), reelWide: reel('reel-wide'), previews, sfx, memes, bgBase: has('demo', 'bg-base.png'), outro: has('demo', 'outro-mascot.png'), logoSpin: has('demo', 'kadro-spin.webm') };
}
async function readProjectFile(file: string): Promise<Project> {
  const p = JSON.parse(fs.readFileSync(file, 'utf8')) as Project;
  if (!p?.tracks || !p.assets) throw new Error('not a project');
  const relinked = relinkProject(p, file); // проект перенесли вместе с файлами — находим их рядом
  const project = await refreshProject(p);
  // собранный в папку проект: шрифты и плагины из неё — ставим, если их нет
  void packageExtras(file).then((x) => {
    x.relinked = relinked;
    if (x.fonts.length) win?.webContents.send('fonts:changed', listUserFonts());
    if (x.fonts.length || x.plugins.length || relinked) setTimeout(() => win?.webContents.send('project:extras', x), 300);
  }).catch((e) => log('package extras', e));
  return project;
}
const autosaveFile = () => path.join(dataDir(), 'autosave.kadro');

// ---------- библиотека папок ----------
const folderCounts = new Map<string, number>();
function libFolders(): LibFolder[] {
  return (readSettings().library ?? []).map((p) => {
    const exists = fs.existsSync(p);
    if (exists && !folderCounts.has(p)) folderCounts.set(p, countDeep(p));
    return { path: p, name: path.basename(p) || p, exists, count: folderCounts.get(p) ?? 0 };
  });
}
function libAdd(paths: string[]): void {
  const s = readSettings();
  const list = s.library ?? [];
  for (const raw of paths) {
    const p = path.resolve(raw);
    try { if (!fs.statSync(p).isDirectory()) continue; } catch { continue; }
    if (list.some((x) => path.resolve(x).toLowerCase() === p.toLowerCase())) continue;
    list.push(p);
    folderCounts.delete(p);
  }
  writeSettings({ ...s, library: list });
}
/** Путь внутри одной из папок библиотеки (в другие места окно не заглядывает). */
function inLibrary(p: string): boolean {
  const r = path.resolve(p).toLowerCase();
  return (readSettings().library ?? []).some((root) => {
    const base = path.resolve(root).toLowerCase();
    return r === base || r.startsWith(base + path.sep);
  });
}

function writeProject(file: string, project: Project): void {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(project, null, 1));
  fs.renameSync(tmp, file);
}

let exportAbort: AbortController | null = null;

/** Значок для области у часов: .ico на Windows (в нём все размеры), иначе PNG. */
function trayIcon(): string {
  const a = appearance();
  if (process.platform === 'win32') {
    if (a.icon === 'custom' && a.iconFile && fs.existsSync(a.iconFile)) return a.iconFile;
    const ico = bundledFile('icons', `kadro-${a.icon === 'custom' ? 'black' : a.icon}.ico`);
    if (fs.existsSync(ico)) return ico;
  }
  return iconPng(a);
}
const tray = new KadroTray({ win: () => win, icon: trayIcon, cancelExport: () => exportAbort?.abort(), log, quitMs: Number(process.env.KADRO_BG_QUIT_MS) || undefined });
(globalThis as unknown as { __kadroTray: KadroTray }).__kadroTray = tray; // автотесты

function registerIpc(): void {
  initScreenRec(() => win, log);
  ipcMain.handle('app:info', async () => ({
    version: app.getVersion(), platform: process.platform, dataDir: dataDir(),
  }));
  ipcMain.handle('hw:info', (_e, force?: boolean) => hardwareInfo(!!force));
  // автотесты на слабой машине: «Режим для слабого ПК» сам не включается (если «железо» не задано тестом)
  ipcMain.handle('hw:basic', () => (process.env.KADRO_NO_LOWEND && !process.env.KADRO_TEST_HW ? null : hardwareBasic()));
  ipcMain.on('hw:editing-load', (_e, profile: EditingProfile, busy: boolean) => {
    if (!['eco', 'balanced', 'full'].includes(profile) || typeof busy !== 'boolean') return;
    editingProfile = profile;
    const { background, perJob } = importBudget(profile, cpuThreads, busy);
    setBackgroundThreads(perJob);
    bgQueue.setLimit(background);
  });
  ipcMain.handle('hw:driverPage', async (_e, vendor: string) => {
    const url = DRIVER_PAGES[vendor as keyof typeof DRIVER_PAGES];
    if (!url) return false;
    if (!process.env.KADRO_NO_OPEN) await shell.openExternal(url);
    return true;
  });
  // переезд из CapCut: выбрать папку проекта CapCut (или draft_content.json) и прочитать его
  ipcMain.handle('capcut:pick', async () => {
    let target = process.env.KADRO_TEST_CAPCUT ?? null; // автотесты: без системного окна
    if (!target) {
      const base = process.platform === 'win32'
        ? path.join(process.env.LOCALAPPDATA ?? app.getPath('appData'), 'CapCut', 'User Data', 'Projects', 'com.lveditor.draft')
        : path.join(app.getPath('home'), 'Movies', 'CapCut', 'User Data', 'Projects', 'com.lveditor.draft');
      const r = await dialog.showOpenDialog(win!, {
        title: tx('Папка проекта CapCut'), defaultPath: fs.existsSync(base) ? base : app.getPath('home'),
        properties: ['openDirectory'],
      });
      if (r.canceled || !r.filePaths[0]) return null;
      target = r.filePaths[0];
    }
    const file = /draft_content\.json$/i.test(target) ? target : path.join(target, 'draft_content.json');
    const dir = path.dirname(file);
    if (!fs.existsSync(file)) return { error: tx('В этой папке нет проекта CapCut (draft_content.json). Выбери папку проекта внутри «com.lveditor.draft».') };
    let name = path.basename(dir);
    try { const meta = JSON.parse(fs.readFileSync(path.join(dir, 'draft_meta_info.json'), 'utf8')) as { draft_name?: string }; if (meta.draft_name) name = meta.draft_name; } catch { /* без названия */ }
    try { return { text: fs.readFileSync(file, 'utf8'), dir, name }; } catch (e) { return { error: String((e as Error).message || e) }; }
  });
  ipcMain.handle('media:probeVideo', async (_e, file: string) => {
    if (typeof file !== 'string') return null;
    try {
      const pr = await probe(file);
      if (!pr.video) return null;
      const sd = pr.video.side_data_list?.find((x) => typeof x.rotation === 'number');
      const rot = Math.abs(((Math.round(sd?.rotation ?? Number(pr.video.tags?.rotate ?? 0)) % 180) + 180) % 180) === 90;
      return { duration: pr.duration, width: (rot ? pr.video.height : pr.video.width) ?? 0, height: (rot ? pr.video.width : pr.video.height) ?? 0 };
    } catch { return null; }
  });
  ipcMain.handle('dialog:media', async () => {
    if (process.env.KADRO_TEST_PICK) return process.env.KADRO_TEST_PICK.split('|'); // автотесты: без системного окна
    const r = await dialog.showOpenDialog(win!, {
      title: tx('Добавить файлы'),
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: tx('Видео, фото и звук'), extensions: MEDIA_EXT },
        { name: tx('Все файлы'), extensions: ['*'] },
      ],
    });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle('media:import', (_e, paths: string[]) => importMedia(paths));
  // «Набор создателя»: открыт ли, мой код приглашения, ввод кода друга или ответного кода, открытие за концовку
  const rewards = (): Rewards => {
    const st = readSettings();
    const r: Rewards = st.rewards && typeof st.rewards.code === 'string' ? { ...st.rewards, by: st.rewards.by ?? [], invited: st.rewards.invited ?? [] } : { by: [], code: newRefCode(), invited: [] };
    if (!st.rewards) writeSettings({ ...st, rewards: r });
    return r;
  };
  ipcMain.handle('rewards:get', () => rewards());
  ipcMain.handle('rewards:code', (_e, code: string): RefResult => {
    const res = enterCode(rewards(), String(code ?? ''));
    if (res.ok) { writeSettings({ ...readSettings(), rewards: res.rewards }); void track(res.reply ? 'ref/code' : 'ref/reply'); }
    return res;
  });
  ipcMain.handle('rewards:outro', () => {
    const r = rewards();
    if (!r.by.includes('outro')) writeSettings({ ...readSettings(), rewards: { ...r, by: [...r.by, 'outro'] } });
    void track('outro/on');
    return rewards();
  });
  // анонимная статистика: согласие и события (раз в день каждое)
  ipcMain.handle('stats:get', () => !!readSettings().stats);
  ipcMain.handle('stats:set', (_e, on: boolean) => { writeSettings({ ...readSettings(), stats: !!on }); if (on) { void track('active'); void track(`ver/${app.getVersion()}`); } });
  ipcMain.on('stats:track', (_e, ev: string) => { void track(ev); });
  ipcMain.handle('survey:hit', async (_e, url: string) => {
    // только счётчик Kadro на GoatCounter — никаких других адресов
    if (!SURVEY_COUNTER || !url.startsWith(`https://${SURVEY_COUNTER}.goatcounter.com/count?`)) return;
    try { await netFetch()(url, {}); } catch (e) { log('survey hit failed', e); }
  });
  ipcMain.handle('version:snapshot', (_e, project: Project) => { try { return snapshot(project); } catch (e) { log('snapshot failed', e); return false; } });
  ipcMain.handle('version:list', (_e, p: { createdAt: number }) => listVersions(p));
  ipcMain.handle('version:read', (_e, file: string) => readVersion(file));
  ipcMain.handle('project:save', async (_e, project: Project, file?: string | null) => {
    let target = file ?? null;
    if (!target) {
      const r = await dialog.showSaveDialog(win!, {
        title: tx('Сохранить проект'), defaultPath: path.join(app.getPath('documents'), `${project.name || tx('Проект')}.kadro`),
        filters: [{ name: tx('Проект Kadro'), extensions: ['kadro'] }],
      });
      if (r.canceled || !r.filePath) return null;
      target = r.filePath;
    }
    writeProject(target, project);
    rememberProject(target);
    return target;
  });
  ipcMain.handle('project:open', async () => {
    // проект или видео, фото, звук: видео сразу попадут в проект
    let files: string[];
    if (process.env.KADRO_TEST_OPEN) files = process.env.KADRO_TEST_OPEN.split('|'); // автотесты: без системного окна
    else {
      const r = await dialog.showOpenDialog(win!, {
        title: tx('Открыть проект или видео'),
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: tx('Проекты Kadro, видео, фото и звук'), extensions: ['kadro', ...MEDIA_EXT] },
          { name: tx('Проект Kadro'), extensions: ['kadro'] },
          { name: tx('Видео, фото и звук'), extensions: MEDIA_EXT },
          { name: tx('Все файлы'), extensions: ['*'] },
        ],
      });
      if (r.canceled || !r.filePaths.length) return null;
      files = r.filePaths;
    }
    const kadro = files.find((f) => f.toLowerCase().endsWith('.kadro'));
    if (!kadro) return { media: files };
    let project: Project;
    try {
      project = await readProjectFile(kadro);
    } catch {
      dialog.showErrorBox('Kadro', tx('Этот файл не похож на проект Kadro или повреждён.'));
      return null;
    }
    rememberProject(kadro);
    return { project, path: kadro };
  });
  ipcMain.handle('app:pendingFiles', () => { const f = pendingOpen; pendingOpen = []; return f; });
  // кэш: размер и очистка. refs — пути, на которые ссылается открытый проект (и его история правок)
  ipcMain.handle('cache:info', () => cacheInfo());
  ipcMain.handle('cache:clear', (_e, what: 'preview' | 'derived', refs: string[]) => {
    const keep = new Set(refs.map(normPath));
    if (what === 'derived') for (const p of knownProjectPaths(readSettings().recent ?? [])) keep.add(p);
    const r = clearCache(what, keep);
    if (what === 'preview') forgetLibMeta();
    return { ...r, info: cacheInfo() };
  });
  ipcMain.handle('project:openPath', async (_e, file: string) => {
    if (!fs.existsSync(file)) return { error: tx('Файла проекта больше нет на этом месте — его переместили или удалили.') };
    try {
      const project = await readProjectFile(file);
      rememberProject(file);
      return { project, path: file };
    } catch {
      return { error: tx('Этот файл не похож на проект Kadro или повреждён.') };
    }
  });
  // перед заменой несохранённого проекта (новый, демо, шаблон) — копия в «Черновики», чтобы ничего не потерять
  // шортсы из длинного видео: каждый — свой проект в «Документы\Kadro\Шортсы\<видео>», все — в «Моих проектах»
  ipcMain.handle('project:saveShorts', async (_e, projects: Project[], folder: string) => {
    const safe = (v: string, d: string) => (v || d).replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || d;
    const root = process.env.KADRO_TEST_SHORTS ?? path.join(app.getPath('documents'), 'Kadro', tx('Шортсы'));
    const dir = path.join(root, safe(folder, tx('Видео')));
    fs.mkdirSync(dir, { recursive: true });
    const files = projects.map((p, i) => {
      let file = path.join(dir, `${safe(p.name, tx('Шортс {0}', i + 1))}.kadro`);
      for (let k = 2; fs.existsSync(file); k++) file = path.join(dir, `${safe(p.name, tx('Шортс {0}', i + 1))} (${k}).kadro`);
      writeProject(file, p);
      return file;
    });
    // первый шортс — первым в списке
    for (const f of [...files].reverse()) rememberProject(f);
    return files;
  });
  ipcMain.handle('project:stash', async (_e, project: Project) => {
    const dir = path.join(dataDir(), 'drafts');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '-');
    const safe = (project.name || tx('Проект')).replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || tx('Проект');
    const base = path.join(dir, `${safe} ${stamp}`);
    let file = base + '.kadro';
    for (let i = 2; fs.existsSync(file); i++) file = base + ' (' + i + ').kadro';
    writeProject(file, project);
    rememberProject(file);
    // храним 20 последних черновиков
    const all = fs.readdirSync(dir).filter((f) => f.endsWith('.kadro')).map((f) => path.join(dir, f))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    for (const old of all.slice(20)) { try { fs.rmSync(old); } catch { /* занят — не страшно */ } }
    return file;
  });
  ipcMain.handle('lib:folders', () => libFolders());
  ipcMain.handle('lib:add', async (_e, paths: string[] | null) => {
    let list = paths;
    if (!list) {
      if (process.env.KADRO_TEST_FOLDER) list = process.env.KADRO_TEST_FOLDER.split('|'); // автотесты: без системного окна
      else {
        const r = await dialog.showOpenDialog(win!, { title: tx('Добавить папку в библиотеку'), properties: ['openDirectory', 'multiSelections'] });
        if (r.canceled) return libFolders();
        list = r.filePaths;
      }
    }
    libAdd(list);
    return libFolders();
  });
  // раздел «Гифки»: свои гифки (копии в папке Kadro) и подключённые папки
  const gifFolders = () => readSettings().gifFolders ?? [];
  ipcMain.handle('gifs:list', () => listGifs(gifFolders()));
  ipcMain.handle('gifs:add', async (_e, paths: string[] | null) => {
    let list = paths;
    if (!list) {
      if (process.env.KADRO_TEST_GIFS) list = process.env.KADRO_TEST_GIFS.split('|');
      else {
        const r = await dialog.showOpenDialog(win!, { title: tx('Загрузить гифки'), properties: ['openFile', 'multiSelections'], filters: [{ name: tx('Гифки и короткие ролики'), extensions: GIF_EXT.map((e) => e.slice(1)) }] });
        if (r.canceled) return 0;
        list = r.filePaths;
      }
    }
    return addGifs(list);
  });
  ipcMain.handle('gifs:addFolder', async (_e, dir: string | null) => {
    let d = dir;
    if (!d) {
      if (process.env.KADRO_TEST_GIF_FOLDER) d = process.env.KADRO_TEST_GIF_FOLDER;
      else {
        const r = await dialog.showOpenDialog(win!, { title: tx('Подключить папку с гифками'), properties: ['openDirectory'] });
        if (r.canceled || !r.filePaths[0]) return listGifs(gifFolders());
        d = r.filePaths[0];
      }
    }
    const st = readSettings();
    const list = st.gifFolders ?? [];
    if (!list.includes(d) && path.resolve(d) !== path.resolve(gifsDir())) writeSettings({ ...st, gifFolders: [...list, d] });
    return listGifs(gifFolders());
  });
  ipcMain.handle('gifs:removeFolder', (_e, d: string) => {
    const st = readSettings();
    writeSettings({ ...st, gifFolders: (st.gifFolders ?? []).filter((x) => x !== d) });
    return listGifs(gifFolders());
  });
  ipcMain.handle('gifs:remove', (_e, p: string) => removeGif(String(p)));
  ipcMain.handle('gifs:meta', (_e, file: string) => (inGifs(file, gifFolders()) ? libMeta(file) : { missing: true }));
  ipcMain.handle('gifs:open', () => shell.openPath(gifsDir()));
  ipcMain.handle('lib:remove', (_e, p: string) => {
    const s = readSettings();
    writeSettings({ ...s, library: (s.library ?? []).filter((x) => x !== p) });
    return libFolders();
  });
  ipcMain.handle('lib:list', (_e, dir: string) => (inLibrary(dir) ? listDir(dir) : { dir, dirs: [], files: [], error: tx('Эта папка не в библиотеке') }));
  ipcMain.handle('lib:search', (_e, root: string, q: string) => (inLibrary(root) ? searchDir(root, q) : []));
  ipcMain.handle('lib:meta', (_e, file: string) => (inLibrary(file) ? libMeta(file) : { missing: true }));
  ipcMain.handle('fs:dirs', (_e, paths: string[]) => paths.map((p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } }));
  // экран проектов: переименовать (файл и название внутри), копия, удалить в корзину
  ipcMain.handle('projects:rename', (_e, file: string, name: string) => {
    try {
      const p = JSON.parse(fs.readFileSync(file, 'utf8')) as Project;
      const clean = name.trim().slice(0, 120) || tx('Проект');
      const target = path.join(path.dirname(file), `${safeFileName(clean)}.kadro`);
      if (path.resolve(target) !== path.resolve(file) && fs.existsSync(target)) {
        // Windows: «Проект» и «проект» — один и тот же файл, переименование только регистра разрешаем
        if (target.toLowerCase() !== file.toLowerCase()) return { error: tx('Проект «{0}» уже есть в этой папке', safeFileName(clean)) };
      }
      writeProject(file, { ...p, name: clean });
      if (path.resolve(target) !== path.resolve(file)) fs.renameSync(file, target);
      replaceRecent(file, target);
      return { path: target };
    } catch (e) {
      return { error: tx('Не получилось переименовать: {0}', e instanceof Error ? e.message : String(e)) };
    }
  });
  ipcMain.handle('projects:duplicate', (_e, file: string) => {
    try {
      const p = JSON.parse(fs.readFileSync(file, 'utf8')) as Project;
      const dir = path.dirname(file);
      const name = copyName(p.name || path.basename(file, '.kadro'), (n) => fs.existsSync(path.join(dir, `${safeFileName(n)}.kadro`)));
      const target = path.join(dir, `${safeFileName(name)}.kadro`);
      writeProject(target, { ...p, name });
      rememberProject(target);
      return { path: target };
    } catch (e) {
      return { error: tx('Не получилось сделать копию: {0}', e instanceof Error ? e.message : String(e)) };
    }
  });
  ipcMain.handle('projects:trash', async (_e, file: string) => {
    try {
      // автотесты: «корзина» — обычная папка
      if (process.env.KADRO_TEST_TRASH) fs.renameSync(file, path.join(process.env.KADRO_TEST_TRASH, path.basename(file)));
      else await shell.trashItem(file);
      replaceRecent(file, null);
      return { ok: true as const };
    } catch (e) {
      return { error: tx('Не получилось переместить в корзину: {0}', e instanceof Error ? e.message : String(e)) };
    }
  });
  ipcMain.on('project:forget', (_e, file: string) => {
    const s = readSettings();
    writeSettings({ ...s, recent: (s.recent ?? []).filter((x) => x !== file) });
  });
  ipcMain.handle('home:info', async (): Promise<HomeInfo> => ({
    show: readSettings().showHome !== false,
    autoOpen: !process.env.KADRO_SKIP_HOME && readSettings().showHome !== false,
    demo: demoFiles(),
    recent: recentProjects(),
    next: visibleNext(savedNext()),
  }));
  // «Скоро в Kadro»: скрытый анонс не показываем, пока не выйдет следующий
  const visibleNext = (n: NextInfo | null) => (n && readSettings().nextHidden !== n.id ? n : null);
  ipcMain.on('home:hideNext', (_e, id: string) => writeSettings({ ...readSettings(), nextHidden: String(id) }));
  setTimeout(() => void refreshNext((n) => win?.webContents.send('home:next', visibleNext(n)), log), process.env.KADRO_NEXT_URL ? 500 : 6000);
  ipcMain.on('home:show', (_e, show: boolean) => writeSettings({ ...readSettings(), showHome: !!show }));
  ipcMain.handle('project:last', async () => {
    try {
      if (fs.existsSync(autosaveFile())) {
        const j = JSON.parse(fs.readFileSync(autosaveFile(), 'utf8')) as { project: Project; path: string | null };
        if (j?.project?.tracks) j.project = await refreshProject(j.project);
        return j;
      }
    } catch (e) { log('autosave read failed', e); }
    return null;
  });
  ipcMain.on('project:autosave', (_e, project: Project, file: string | null) => {
    try { fs.writeFileSync(autosaveFile(), JSON.stringify({ project, path: file })); } catch (e) { log('autosave failed', e); }
  });
  // окно закрывается — последние правки записываем сразу, окно ждёт ответа
  ipcMain.on('project:autosaveNow', (e, project: Project, file: string | null) => {
    try { fs.writeFileSync(autosaveFile(), JSON.stringify({ project, path: file })); } catch (err) { log('autosave failed', err); }
    e.returnValue = true;
  });
  setSfxFiles(demoFiles().sfx); // звуки на стыках — для экспорта, даже если главный экран не открывали
  ipcMain.handle('dialog:exportPath', async (_e, name: string, format?: ExportFormat, codec?: VideoCodec) => {
    const ext = format === 'gif' || format === 'mp3' ? format : format === 'sticker' ? 'webm' : codecExt(codec);
    // автотесты: без системного окна (расширение — по формату)
    if (process.env.KADRO_TEST_EXPORT) return process.env.KADRO_TEST_EXPORT.replace(/\.\w+$/, `.${ext}`);
    const r = await dialog.showSaveDialog(win!, {
      title: ext === 'mp3' ? tx('Куда сохранить звук') : ext === 'gif' ? tx('Куда сохранить GIF') : ext === 'webm' && format === 'sticker' ? tx('Куда сохранить стикер') : tx('Куда сохранить видео'),
      defaultPath: path.join(app.getPath(ext === 'mp3' ? 'music' : 'videos'), `${name || 'Kadro'}.${ext}`),
      filters: [{ name: ext === 'mp3' ? tx('Звук MP3') : ext === 'gif' ? tx('Анимация GIF') : ext === 'webm' && format === 'sticker' ? tx('Стикер Telegram (WebM)') : ext === 'mov' ? tx('Видео ProRes (MOV)') : ext === 'webm' ? tx('Видео WebM') : tx('Видео MP4'), extensions: [ext] }],
    });
    return r.canceled ? null : r.filePath ?? null;
  });
  ipcMain.handle('export:start', async (_e, req: ExportReq) => {
    exportAbort?.abort();
    const ctl = new AbortController();
    exportAbort = ctl;
    log('export start', req.opts);
    tray.exportStart();
    let r: Awaited<ReturnType<typeof exportProject>>;
    const done = beginActivity(tx('Экспорт'));
    try {
      r = await exportProject(req, (p) => { win?.webContents.send('export:progress', p); tray.progress(p); }, ctl.signal);
    } catch (e) {
      r = { ok: false, error: e instanceof Error ? e.message : String(e) };
    } finally { done(); }
    log('export result', r);
    if (r.ok) void track(`export/${req.opts.format === 'mp4' ? req.opts.codec ?? 'h264' : req.opts.format}`);
    // новый экспорт мог начаться поверх (старый отменён) — значок показывает только текущий
    if (exportAbort === ctl) { exportAbort = null; tray.exportEnd(r, ctl.signal.aborted); }
    // просьба о звезде на GitHub — после удачного экспорта (первого и ещё раз после 10-го)
    if (r.ok && !req.opts.alpha) {
      const st = readSettings();
      const { state, ask } = afterExport({ exports: st.exportsDone, star: st.star });
      writeSettings({ ...readSettings(), exportsDone: state.exports, star: state.star });
      if (ask) return { ...r, askStar: true };
    }
    return r;
  });
  ipcMain.on('export:cancel', () => exportAbort?.abort());
  // кадры шейдеров для экспорта: окно рисует их по одному, здесь они ложатся в папку задания
  ipcMain.handle('export:glBegin', () => glFrames.begin());
  ipcMain.handle('export:glFrame', (_e, token: string, seg: number, k: number, png: Uint8Array) => glFrames.write(token, seg, k, png));
  ipcMain.on('export:glDrop', (_e, token: string) => glFrames.drop(token));
  ipcMain.handle('ai:models', async (): Promise<ModelInfo[]> =>
    Object.values(ASR_MODELS).map((m) => ({ id: m.id, label: m.label, note: m.note, sizeMb: m.sizeMb, ready: asrModelReady(m.id) })));
  ipcMain.handle('ai:voices', async (): Promise<VoiceInfo[]> =>
    Object.values(TTS_VOICES).map((v) => ({ id: v.id, label: v.label, sizeMb: v.sizeMb, ready: ttsVoiceReady(v.id), lang: v.lang, gender: v.gender, hq: !!v.hq, pack: v.pack })));
  ipcMain.handle('ai:run', async (_e, job: AiJob) => {
    const done = beginActivity(activityLabel(job.kind));
    try { return await runAi(job); } finally { done(); }
  });
  // монтаж с телефона: свой Telegram-бот
  ipcMain.handle('tg:get', async () => (await import('./tgbot')).tgState());
  ipcMain.handle('tg:set', async (_e, patch: { token?: string | null; on?: boolean }) => (await import('./tgbot')).tgSet(patch ?? {}));
  ipcMain.handle('tg:unpair', async () => (await import('./tgbot')).tgUnpair());
  ipcMain.handle('tg:result', async (_e, id: string, r: import('../shared/tgbot').TgResult) => { await (await import('./tgbot')).tgResult(String(id), r ?? {}); });
  ipcMain.handle('tg:openBot', async () => {
    const bot = readSettings().tg?.bot;
    if (!bot || !/^\w{3,64}$/.test(bot)) return false;
    if (!process.env.KADRO_NO_OPEN) await shell.openExternal(`https://t.me/${bot}`);
    else log('open url', `https://t.me/${bot}`);
    return true;
  });
  // «Нагрузка ПК»: замеры идут, только пока виджет открыт
  ipcMain.on('sysmon:start', () => { startSysmon((x) => win?.webContents.send('sysmon:sample', x)); });
  ipcMain.on('sysmon:stop', () => stopSysmon());
  // модели вручную: архив, скачанный в браузере (если Kadro сам скачать не смог)
  // готовые субтитры: выбрать .srt/.vtt, прочитать (с определением кодировки), сохранить .srt
  ipcMain.handle('subs:pick', async () => {
    if (process.env.KADRO_TEST_SUBS) return process.env.KADRO_TEST_SUBS; // автотесты: без системного окна
    const r = await dialog.showOpenDialog(win!, { title: tx('Файл субтитров'), properties: ['openFile'], filters: [{ name: tx('Субтитры (.srt, .vtt)'), extensions: ['srt', 'vtt'] }, { name: tx('Все файлы'), extensions: ['*'] }] });
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  });
  ipcMain.handle('subs:read', async (_e, file: string) => {
    if (typeof file !== 'string' || !/\.(srt|vtt)$/i.test(file)) return { error: tx('Нужен файл .srt или .vtt') };
    try {
      const st = fs.statSync(file);
      if (st.size > 20 * 1024 * 1024) return { error: tx('Файл слишком большой для субтитров') };
      return { text: decodeSubtitleBytes(fs.readFileSync(file)), name: path.basename(file) };
    } catch (err) { return { error: String((err as Error).message || err) }; }
  });
  ipcMain.handle('subs:save', async (_e, name: string, text: string) => {
    let target = process.env.KADRO_TEST_SUBS_SAVE ?? null; // автотесты: без системного окна
    if (!target) {
      const r = await dialog.showSaveDialog(win!, { title: tx('Сохранить субтитры'), defaultPath: path.join(app.getPath('documents'), `${name || 'Kadro'}.srt`), filters: [{ name: tx('Субтитры SRT'), extensions: ['srt'] }] });
      if (r.canceled || !r.filePath) return null;
      target = r.filePath;
    }
    fs.writeFileSync(target, text, 'utf8');
    return target;
  });
  ipcMain.handle('ai:pickArchive', async () => {
    if (process.env.KADRO_TEST_ARCHIVE) return process.env.KADRO_TEST_ARCHIVE; // автотесты: без системного окна
    const r = await dialog.showOpenDialog(win!, { title: tx('Архив модели'), properties: ['openFile'], filters: [{ name: tx('Архив модели (.tar, .tar.bz2)'), extensions: ['tar', 'bz2'] }] });
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  });
  ipcMain.handle('ai:modelUrls', async (_e, what: 'asr' | 'tts', id: string) => {
    const m = await import('./ai/models');
    if (what === 'asr' && id in m.ASR_MODELS) return m.asrManualUrls(id as AsrModelId);
    if (what === 'tts' && id in m.TTS_VOICES) return m.ttsManualUrls(id as TtsVoiceId);
    return [];
  });
  ipcMain.handle('ai:openModelUrl', async (_e, url: string) => {
    const ok = typeof url === 'string' && (url.startsWith(`${AI_MIRROR}/`) || /^https:\/\/github\.com\/k2-fsa\/sherpa-onnx\/releases\/download\/(asr|tts)-models\/[\w.-]+\.tar\.bz2$/.test(url));
    if (ok && !process.env.KADRO_NO_OPEN) await shell.openExternal(url);
    return ok;
  });
  ipcMain.handle('ai:deleteModel', async (_e, what: 'asr' | 'tts', id: string) => {
    const m = await import('./ai/models');
    const dir = what === 'asr' && id in m.ASR_MODELS ? path.join(modelsDir(), m.ASR_MODELS[id as AsrModelId].dir)
      : what === 'tts' && id in m.TTS_VOICES ? m.ttsVoiceDir(id as TtsVoiceId) : '';
    if (!dir || !dir.startsWith(modelsDir())) return false;
    fs.rmSync(dir, { recursive: true, force: true });
    return true;
  });
  // перевод субтитров: какие направления есть и какие уже скачаны
  ipcMain.handle('mt:info', async () => (await import('./ai/mtModels')).mtPairs());
  ipcMain.handle('lut:pick', async () => {
    let src = process.env.KADRO_TEST_LUT; // автотесты: без системного окна
    if (!src) {
      const r = await dialog.showOpenDialog(win!, { title: tx('Загрузить LUT'), properties: ['openFile'], filters: [{ name: 'LUT (.cube)', extensions: ['cube'] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      src = r.filePaths[0];
    }
    try { return importLutFile(src); } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
  });
  ipcMain.handle('lut:list', () => listLutFiles());
  // «Цвет как у другого клипа»: средний цвет и разброс (Lab) по нескольким маленьким кадрам файла
  ipcMain.handle('color:stats', async (_e, file: string, times: number[]) => {
    const frames: Buffer[] = [];
    for (const t of times.slice(0, 6)) {
      const buf = await new Promise<Buffer | null>((resolve) => {
        execFile(ffmpegPath(), ['-hide_banner', '-v', 'error', '-ss', String(Math.max(0, t)), '-i', file, '-frames:v', '1', '-vf', 'scale=96:54:flags=area',
          '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer', maxBuffer: 1 << 20, windowsHide: true }, (err, out) => resolve(err ? null : out as Buffer));
      });
      if (buf?.length) frames.push(buf);
    }
    if (!frames.length) return null;
    return labStats(new Uint8Array(Buffer.concat(frames)));
  });
  // свой LUT, сделанный Kadro (подбор цвета), — в папку LUT, как загруженные
  ipcMain.handle('lut:save', (_e, name: string, text: string) => {
    const hash = crypto.createHash('sha1').update(text).digest('hex').slice(0, 10);
    const base = String(name).replace(/[^\p{L}\p{N} ._-]+/gu, '_').slice(0, 60) || 'match';
    const dst = path.join(lutsDir(), `${base}_${hash}.cube`);
    if (!fs.existsSync(dst)) fs.writeFileSync(dst, text);
    return { path: dst, name };
  });
  const tplDir = () => { const d = path.join(dataDir(), 'templates'); fs.mkdirSync(d, { recursive: true }); return d; };
  const tplFile = (id: string) => path.join(tplDir(), `${id.replace(/[^a-z0-9_-]/gi, '_')}.json`);
  ipcMain.handle('tpl:list', () => fs.readdirSync(tplDir()).filter((f) => f.endsWith('.json')).flatMap((f) => {
    try { const t = JSON.parse(fs.readFileSync(path.join(tplDir(), f), 'utf8')); return isTemplate(t) ? [{ ...t, custom: true }] : []; } catch { return []; }
  }));
  ipcMain.handle('tpl:save', (_e, t: Template) => { if (!isTemplate(t)) return false; fs.writeFileSync(tplFile(t.id), JSON.stringify(t)); return true; });
  // свой шаблон — в файл, чтобы прислать в Мастерскую (без своей музыки и обложки: только монтаж)
  ipcMain.handle('tpl:export', async (_e, id: string): Promise<string | null> => {
    let t: Template;
    try { t = JSON.parse(fs.readFileSync(tplFile(id), 'utf8')) as Template; } catch { return null; }
    if (!isTemplate(t)) return null;
    const { music: _m, thumb: _t, custom: _c, ...clean } = t;
    const out = { ...clean, author: '', license: 'MIT', tags: [] as string[] };
    const name = `${String(t.name).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'template'}.kadro-template.json`;
    const target = process.env.KADRO_TEST_EXPORT_TPL ?? (await dialog.showSaveDialog(win!, {
      title: tx('Шаблон для Мастерской'), defaultPath: path.join(app.getPath('desktop'), name), filters: [{ name: tx('Шаблон Kadro'), extensions: ['json'] }],
    })).filePath;
    if (!target) return null;
    fs.writeFileSync(target, `${JSON.stringify(out, null, 2)}\n`);
    shell.showItemInFolder(target);
    return target;
  });
  ipcMain.handle('tpl:delete', (_e, id: string) => {
    fs.rmSync(tplFile(id), { force: true });
    fs.rmSync(tplFile(id).replace(/\.json$/, '.m4a'), { force: true }); // музыка шаблона «по ролику»
  });
  // 3D: выбор файла модели и сборка кадров в видео с прозрачностью
  ipcMain.handle('dialog:model', async () => {
    if (process.env.KADRO_TEST_MODEL) return process.env.KADRO_TEST_MODEL; // автотесты: без системного окна
    const r = await dialog.showOpenDialog(win!, {
      title: tx('Открыть 3D-модель'),
      properties: ['openFile'],
      filters: [{ name: tx('3D-модели'), extensions: ['glb', 'gltf', 'obj', 'stl', 'fbx'] }, { name: tx('Все файлы'), extensions: ['*'] }],
    });
    return r.canceled ? null : r.filePaths[0] ?? null;
  });
  ipcMain.handle('dialog:logo', async () => {
    if (process.env.KADRO_TEST_LOGO) return process.env.KADRO_TEST_LOGO; // автотесты: без системного окна
    const r = await dialog.showOpenDialog(win!, {
      title: tx('Логотип на видео'),
      properties: ['openFile'],
      filters: [{ name: tx('Картинка PNG, JPG или WebP'), extensions: [...LOGO_EXTS] }],
    });
    return r.canceled ? null : r.filePaths[0] ?? null;
  });
  // кадр из плеера — в PNG (картинку рисует окно, сюда приходят готовые байты)
  ipcMain.handle('frame:save', async (_e, name: string, png: Uint8Array) => {
    const safe = String(name || 'Kadro').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Kadro';
    let file: string | null = null;
    if (process.env.KADRO_TEST_FRAME) file = path.join(process.env.KADRO_TEST_FRAME, `${safe}.png`); // автотесты: без системного окна
    else {
      const r = await dialog.showSaveDialog(win!, {
        title: tx('Сохранить кадр'), defaultPath: path.join(app.getPath('pictures'), `${safe}.png`),
        filters: [{ name: tx('Картинка PNG'), extensions: ['png'] }],
      });
      file = r.canceled ? null : r.filePath ?? null;
    }
    if (!file) return null;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(png));
    return file;
  });
  ipcMain.handle('dialog:music', async () => {
    if (process.env.KADRO_TEST_MUSIC) return process.env.KADRO_TEST_MUSIC; // автотесты: без системного окна
    const r = await dialog.showOpenDialog(win!, {
      title: tx('Музыка для ролика'),
      properties: ['openFile'],
      filters: [{ name: tx('Музыка'), extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'flac', 'wma', 'mp4', 'webm', 'mkv', 'mov'] }, { name: tx('Все файлы'), extensions: ['*'] }],
    });
    return r.canceled ? null : r.filePaths[0] ?? null;
  });
  ipcMain.handle('m3d:begin', (_e, w: number, h: number, fps: number) => m3d.begin(w, h, fps));
  ipcMain.handle('m3d:frame', (_e, id: string, data: ArrayBuffer) => m3d.frame(id, data));
  ipcMain.handle('m3d:end', (_e, id: string) => m3d.end(id));
  ipcMain.on('m3d:cancel', (_e, id: string) => m3d.cancel(id));
  ipcMain.handle('group:path', (_e, ext: string) =>
    path.join(cacheDir('groups'), `group_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext === 'webm' ? 'webm' : 'mp4'}`));
  ipcMain.handle('lut:read', (_e, p: string) => { if (!/\.cube$/i.test(p)) return null; try { return fs.readFileSync(p, 'utf8'); } catch { return null; } });
  // синхронизация камер по звуку: огибающая «начал звуков» файла (первые 20 минут, 8 кГц), с памятью на время работы
  const envCache = new Map<string, Float32Array>();
  // громкость речи с шагом 0,1 с (тот же кэш, что у авто-ролика) — подкаст: камера на говорящего
  ipcMain.handle('audio:levels', async (_e, src: string) => {
    if (typeof src !== 'string') return null;
    const hit = readExtra<number[]>(src, 'speech');
    if (hit?.length) return hit;
    try {
      const rate = 4000;
      const buf = await ffmpegToBuffer(['-hide_banner', '-v', 'error', '-i', src, '-vn', '-ac', '1', '-ar', String(rate), '-f', 's16le', 'pipe:1'], undefined, true);
      const pcm = new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 2));
      const per = Math.round(SPEECH_STEP * rate);
      const out: number[] = [];
      for (let i = 0; i < pcm.length; i += per) {
        let sum = 0;
        const e = Math.min(pcm.length, i + per);
        for (let k = i; k < e; k++) sum += pcm[k] * pcm[k];
        out.push(Math.round((Math.sqrt(sum / Math.max(1, e - i)) / 32768) * 1e4) / 1e4);
      }
      writeExtra(src, 'speech', out);
      return out;
    } catch (err) {
      log('audio levels failed', src, err);
      return null;
    }
  });
  ipcMain.handle('audio:envelope', async (_e, src: string) => {
    let st: fs.Stats;
    try { st = fs.statSync(src); } catch { return null; }
    const key = `${src}|${st.size}|${st.mtimeMs}`;
    const hit = envCache.get(key);
    if (hit) return hit;
    try {
      const buf = await ffmpegToBuffer(['-hide_banner', '-v', 'error', '-t', '1200', '-i', src, '-vn', '-ac', '1', '-ar', '8000', '-f', 'f32le', 'pipe:1'], undefined, true);
      const pcm = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
      const env = onsetEnvelope(pcm, 8000);
      if (envCache.size > 20) envCache.clear();
      envCache.set(key, env);
      return env;
    } catch (err) {
      log('audio envelope failed', src, err);
      return null;
    }
  });
  // обложка: кадры исходников в нужные моменты (JPEG до maxW по ширине), один раз на файл и момент
  ipcMain.handle('frames:grab', async (_e, items: { path: string; t: number }[], maxW: number) => {
    const dir = cacheDir('covers');
    fs.mkdirSync(dir, { recursive: true });
    const out: (string | null)[] = [];
    for (const it of items.slice(0, 60)) {
      try {
        const st = fs.statSync(it.path);
        const key = crypto.createHash('sha1').update(`${it.path}|${st.size}|${st.mtimeMs}|${it.t.toFixed(3)}|${maxW}`).digest('hex').slice(0, 16);
        const f = path.join(dir, `f_${key}.jpg`);
        if (!fs.existsSync(f)) {
          await runFfmpeg(['-hide_banner', '-y', '-ss', String(Math.max(0, it.t)), '-i', it.path, '-frames:v', '1',
            '-vf', `scale='min(${Math.round(maxW)},iw)':-2`, '-q:v', '3', '-update', '1', f]);
        }
        out.push(fs.existsSync(f) ? f : null);
      } catch (err) {
        log('frame grab failed', it.path, err);
        out.push(null);
      }
    }
    return out;
  });
  // «Извлечь звук»: дорожка звука файла — отдельным файлом без потерь (один раз на файл)
  ipcMain.handle('audio:extract', async (_e, src: string) => {
    const st = fs.statSync(src);
    const key = crypto.createHash('sha1').update(`${src}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 16);
    const dir = path.join(cacheDir('audio'), key);
    fs.mkdirSync(dir, { recursive: true });
    const out = path.join(dir, tx('{0} — звук.flac', path.basename(src, path.extname(src))));
    if (fs.existsSync(out) && fs.statSync(out).size > 0) return out;
    const tmp = path.join(dir, 'tmp.flac');
    await runFfmpeg(['-hide_banner', '-y', '-i', src, '-map', '0:a:0', '-vn', '-c:a', 'flac', tmp]);
    fs.renameSync(tmp, out);
    return out;
  });
  ipcMain.handle('rec:save', async (_e, data: ArrayBuffer) => {
    const dir = cacheDir('recordings');
    const stem = `voice_${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}_${Math.random().toString(36).slice(2, 6)}`;
    const raw = path.join(dir, `${stem}.webm`);
    const out = path.join(dir, `${stem}.flac`);
    fs.writeFileSync(raw, Buffer.from(data));
    try {
      await runFfmpeg(['-hide_banner', '-y', '-i', raw, '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'flac', out]);
    } finally {
      fs.rmSync(raw, { force: true });
    }
    return out;
  });
  ipcMain.on('ai:cancel', (_e, jobId: string) => {
    aiAborts.get(jobId)?.abort();
    for (const w of workers.values()) w.postMessage({ cancel: jobId });
  });
  ipcMain.on('shell:show', (_e, p: string) => { if (process.env.KADRO_NO_OPEN) log('show in folder', p); else shell.showItemInFolder(p); });
  ipcMain.on('win:title', (_e, t: string) => win?.setTitle(t));
  // язык интерфейса: окно спрашивает его до загрузки; смена — перезапуск всей программы
  ipcMain.on('lang:get', (e) => { e.returnValue = uiLang(); });
  // приветствие при первом запуске (выбор языка): показать ли, и «больше не показывать»
  ipcMain.on('app:welcome', (e) => { e.returnValue = readSettings().welcome === 'pending'; });
  // ответы «О тебе» из установщика — только понятные значения
  ipcMain.on('app:about', (e) => { e.returnValue = cleanAbout(readSettings().about); });
  ipcMain.handle('app:welcomeDone', () => { writeSettings({ ...readSettings(), welcome: 'done' }); return true; });
  // ответы «О тебе» из приветствия — и в настройки: установщик увидит их и не спросит второй раз
  ipcMain.on('app:saveAbout', (_e, a: unknown) => { const c = cleanAbout(a); if (c) writeSettings({ ...readSettings(), about: c }); });
  // основной формат роликов: новые проекты сразу в нём
  ipcMain.on('prefs:format', (e) => { e.returnValue = readSettings().format ?? null; });
  ipcMain.handle('asr:deviceInfo', () => asrDeviceInfo());
  ipcMain.handle('asr:setDevice', (_e, d: AsrDevicePref) => {
    if (['auto', 'gpu', 'cpu'].includes(d)) writeSettings({ ...readSettings(), asrDevice: d });
    return asrDeviceInfo();
  });
  /** «Сравнить заново»: забыть замеры и сбой видеокарты — «Авто» сравнит при следующем распознавании. */
  ipcMain.handle('asr:reset', async () => {
    const s = readSettings();
    const gk = gpuKey((await asrGpuAvailable()).gpus);
    const asrBench = Object.fromEntries(Object.entries(s.asrBench ?? {}).filter(([k]) => !k.endsWith(`|${gk}`)));
    const asrGpuFailed = Object.fromEntries(Object.entries(s.asrGpuFailed ?? {}).filter(([k]) => k !== gk));
    writeSettings({ ...s, asrBench, asrGpuFailed });
    return asrDeviceInfo();
  });
  ipcMain.on('prefs:setFormat', (_e, a: AspectKey) => { if (['9:16', '16:9', '1:1', '4:5', '3:4', '4:3', '21:9'].includes(a)) writeSettings({ ...readSettings(), format: a }); });
  ipcMain.handle('lang:set', (_e, l: 'ru' | 'en') => {
    if (l !== 'ru' && l !== 'en') return false;
    writeSettings({ ...readSettings(), lang: l });
    log('language', l);
    if (!process.env.KADRO_NO_RELAUNCH) { app.relaunch(); app.quit(); }
    return true;
  });
  ipcMain.on('theme:get', (e) => { e.returnValue = { pref: readSettings().theme ?? 'dark', dark: nativeTheme.shouldUseDarkColors }; });
  ipcMain.on('theme:set', (_e, pref: ThemePref) => {
    if (!['dark', 'light', 'system'].includes(pref)) return;
    writeSettings({ ...readSettings(), theme: pref });
    applyTheme(pref);
  });
  ipcMain.on('app:log', (_e, ...a: unknown[]) => log('renderer error:', ...a));
  // «Сообщить об ошибке»: версия, система и хвост журнала (без личных путей)
  ipcMain.handle('bug:info', async (): Promise<BugInfo> => {
    let tail = '';
    try {
      const st = fs.statSync(LOG());
      const fd = fs.openSync(LOG(), 'r');
      const len = Math.min(st.size, 64 * 1024);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, st.size - len);
      fs.closeSync(fd);
      tail = buf.toString('utf8').split('\n').slice(-120).join('\n');
    } catch { /* журнала ещё нет */ }
    const gpu = app.getGPUFeatureStatus();
    return {
      version: app.getVersion(), os: tx('{0} {1} ({2}), {3} ГБ памяти, {4} ядер', os.type(), os.release(), os.arch(), Math.round(os.totalmem() / 2 ** 30), os.cpus().length),
      electron: process.versions.electron, gpu: `${gpu.webgl}${gpu.gpu_compositing ? tx(', композитинг {0}', gpu.gpu_compositing) : ''}`,
      hw: await hardwareInfo().then((h) => [h.cpu, ...h.gpus.map((g) => `${g.name}${g.driver ? ` (${g.driver})` : ''}`), h.encoders.map((e) => (e.ok ? e.id : `${e.id}: ${e.code}${e.need ? ` ≥${e.need}` : ''}`)).join(', ')].join('; ')).catch(() => ''),
      log: scrubLog(tail, os.homedir()),
    };
  });
  // внешние ссылки — только на страницы Kadro на GitHub и канал Kadro в Telegram
  ipcMain.on('app:starDone', () => writeSettings({ ...readSettings(), star: 'done' }));
  // заставка при запуске: включена ли, значок (того цвета, что выбран), цвет акцента и тема — preload рисует её сразу
  // KADRO_WEAK_PC и KADRO_INTRO_MS — для автотестов: «слабый компьютер» и растянутая заставка
  const pcInfo = () => (process.env.KADRO_WEAK_PC ? { cores: 2, memGb: 4 } : { cores: os.cpus().length, memGb: os.totalmem() / 2 ** 30 });
  ipcMain.on('intro:get', (e) => {
    const s = readSettings();
    const plan = introPlan(s, pcInfo(), process.env.KADRO_NO_INTRO === '1' || !!process.env.KADRO_HIDDEN);
    let icon = '';
    if (plan.show) { try { icon = `data:image/png;base64,${fs.readFileSync(iconPng(appearance())).toString('base64')}`; } catch { /* без значка */ } }
    const dark = nativeTheme.shouldUseDarkColors;
    e.returnValue = { show: plan.show && !!icon, offer: plan.offer, on: s.intro !== false, icon, dark, accent: introAccent(appearance().accent, dark), ms: Number(process.env.KADRO_INTRO_MS) || undefined };
  });
  ipcMain.on('intro:set', (_e, on: boolean) => writeSettings({ ...readSettings(), intro: on === true, introAsked: true }));
  ipcMain.on('intro:asked', () => writeSettings({ ...readSettings(), introAsked: true }));
  // музыка тише под голос — во всех проектах (плеер и экспорт)
  setDuck(readSettings().duck);
  ipcMain.on('duck:get', (e) => { e.returnValue = duckNow(); });
  // лёгкие копии для 2K/4K: настройка и правило для импорта
  const lightPref = (): LightCopyPref => readSettings().lightCopy ?? 'auto';
  setLightCopyRule(async (w, h, fps, src) => {
    // маленькому видео и при «Нет» железо не нужно; иначе — ждём сведения о компьютере (обычно уже готовы)
    if (lightPref() === 'off' || Math.min(w, h) < 1000) return false;
    const hw = await hardwareBasic().catch(() => null);
    return needsLightCopy(lightPref(), w, h, fps, hw, src, editingProfile === 'eco');
  });
  ipcMain.on('lightCopy:get', (e) => { e.returnValue = lightPref(); });
  ipcMain.handle('lightCopy:set', (_e, v: LightCopyPref) => { if (['auto', 'on', 'off'].includes(v)) writeSettings({ ...readSettings(), lightCopy: v }); return lightPref(); });
  // обучение «Первый ролик за 3 шага»
  // KADRO_NO_COACH — автотесты: обучение не предлагается (полоса над таймлайном сдвигала бы раскладку)
  ipcMain.on('coach:get', (e) => { e.returnValue = process.env.KADRO_NO_COACH ? 'off' : readSettings().coach ?? null; });
  ipcMain.on('coach:set', (_e, c: CoachState) => { if (['active', 'done', 'off'].includes(c)) writeSettings({ ...readSettings(), coach: c }); });
  ipcMain.handle('duck:set', (_e, patch: Partial<DuckSettings>) => {
    setDuck({ ...duckNow(), ...patch });
    writeSettings({ ...readSettings(), duck: duckNow() });
    return duckNow();
  });
  ipcMain.handle('app:openUrl', async (_e, url: string) => {
    if (!isKadroUrl(url)) return false;
    log('open url', url.slice(0, 120));
    if (!process.env.KADRO_NO_OPEN) await shell.openExternal(url);
    return true;
  });
  ipcMain.handle('app:openLogs', async () => {
    if (!process.env.KADRO_NO_OPEN) shell.showItemInFolder(LOG());
    return LOG();
  });
  // ---------- оформление ----------
  ipcMain.on('appearance:get', (e) => { e.returnValue = appearance(); });
  ipcMain.handle('appearance:set', (_e, patch: Partial<Appearance>) => {
    const before = appearance();
    const next = normalizeAppearance({ ...before, ...patch });
    writeSettings({ ...readSettings(), appearance: next });
    let shortcuts = 0;
    if (next.icon !== before.icon || next.iconFile !== before.iconFile) {
      applyWindowIcon(win, next);
      tray.refreshIcon();
      try { shortcuts = applyShortcutIcons(next); } catch (e) { log('shortcut icons', e); }
    }
    if (next.uiScale !== before.uiScale) win?.webContents.setZoomFactor(next.uiScale);
    if (next.custom !== before.custom) customStyles.setEnabled(next.custom);
    win?.webContents.send('appearance:changed', next);
    return { appearance: next, shortcuts, windows: process.platform === 'win32' };
  });
  ipcMain.handle('appearance:pickIcon', async () => {
    let file = process.env.KADRO_TEST_ICON; // автотесты: без системного окна
    if (!file) {
      const r = await dialog.showOpenDialog(win!, {
        title: tx('Свой значок Kadro'),
        properties: ['openFile'],
        filters: [{ name: tx('Картинки'), extensions: ['png', 'jpg', 'jpeg', 'ico', 'webp', 'bmp'] }],
      });
      if (r.canceled || !r.filePaths[0]) return { ok: false };
      file = r.filePaths[0];
    }
    try {
      const iconFile = makeCustomIcon(file);
      const next = normalizeAppearance({ ...appearance(), icon: 'custom', iconFile });
      writeSettings({ ...readSettings(), appearance: next });
      applyWindowIcon(win, next);
      tray.refreshIcon();
      let shortcuts = 0;
      try { shortcuts = applyShortcutIcons(next); } catch (e) { log('shortcut icons', e); }
      win?.webContents.send('appearance:changed', next);
      return { ok: true, appearance: next, shortcuts, windows: process.platform === 'win32' };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
  ipcMain.handle('custom:open', async () => {
    const dir = ensureCustomFiles();
    if (!process.env.KADRO_NO_OPEN) await shell.openPath(dir);
    return dir;
  });
  ipcMain.on('app:docs', (_e, page: 'customize' | 'guide' | 'plugins') => {
    const doc = page === 'customize' ? 'CUSTOMIZE' : page === 'plugins' ? 'PLUGINS' : 'GUIDE';
    // руководство по-английски — README.en.md; остальные инструкции пока только по-русски
    const url = uiLang() === 'en' && page === 'guide' ? 'https://github.com/honeyjostar/kadro/blob/master/README.en.md' : `https://github.com/honeyjostar/kadro/blob/master/docs/${doc}.md`;
    if (!process.env.KADRO_NO_OPEN) void shell.openExternal(url);
  });
  // плагины-шейдеры: список файлов и папка
  ipcMain.handle('plugins:list', () => { try { ensurePluginDirs(); } catch { /* папка данных только для чтения */ } return listPlugins(); });
  ipcMain.handle('plugins:open', async () => {
    const dir = ensurePluginDirs();
    if (!process.env.KADRO_NO_OPEN) await shell.openPath(dir);
    return dir;
  });
  // каталог плагинов на GitHub и установка
  ipcMain.handle('plugins:catalog', () => loadCatalog());
  ipcMain.handle('plugins:install', (_e, ids: string[]) => installFromCatalog(Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : []));
  ipcMain.handle('packs:activate', (_e, code: unknown) => activatePack(typeof code === 'string' ? code.slice(0, 120) : ''));
  ipcMain.handle('packs:refresh', (_e, id: unknown) => refreshPack(typeof id === 'string' ? id.slice(0, 40) : ''));
  ipcMain.handle('plugins:installFiles', (_e, paths: string[]) => installFiles(Array.isArray(paths) ? paths.filter((x) => typeof x === 'string') : []));
  ipcMain.handle('plugins:pickFiles', async () => {
    let paths: string[];
    if (process.env.KADRO_TEST_PICK) paths = process.env.KADRO_TEST_PICK.split('|');
    else {
      const r = await dialog.showOpenDialog(win!, { title: tx('Установить плагин'), properties: ['openFile', 'multiSelections'], filters: [{ name: tx('Шейдеры GLSL'), extensions: ['glsl', 'frag'] }] });
      if (r.canceled) return { ok: true, installed: [], errors: [] };
      paths = r.filePaths;
    }
    return installFiles(paths);
  });
  ipcMain.handle('plugins:remove', (_e, file: string) => removePlugin(String(file)));
  ipcMain.handle('workshop:removeTemplate', (_e, file: string) => removeWorkshopTemplate(String(file)));
  // шрифты: свои (папка fonts) и системные
  const strs = (a: unknown) => (Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : []);
  const fontsChanged = () => win?.webContents.send('fonts:changed', listUserFonts());
  // карта кисти хромакея: PNG по содержимому (файлы не меняются — отмена правок работает)
  ipcMain.handle('chroma:savePaint', (_e, png: Uint8Array) => {
    const b = Buffer.from(png);
    if (b.length < 8 || b.readUInt32BE(0) !== 0x89504e47 || b.length > 32 * 1024 * 1024) throw new Error('not a png');
    const dir = path.join(dataDir(), 'masks');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${crypto.createHash('sha1').update(b).digest('hex').slice(0, 20)}.png`);
    if (!fs.existsSync(file)) fs.writeFileSync(file, b);
    return file;
  });
  ipcMain.handle('fonts:list', () => listUserFonts());
  ipcMain.handle('fonts:system', () => systemFonts());
  ipcMain.handle('fonts:install', (_e, paths: string[]) => { const r = installFonts(strs(paths)); if (r.installed.length) fontsChanged(); return r; });
  ipcMain.handle('fonts:pick', async () => {
    let paths: string[];
    if (process.env.KADRO_TEST_PICK) paths = process.env.KADRO_TEST_PICK.split('|');
    else {
      const r = await dialog.showOpenDialog(win!, { title: tx('Установить шрифт'), properties: ['openFile', 'multiSelections'], filters: [{ name: tx('Шрифты'), extensions: ['ttf', 'otf', 'ttc', 'otc', 'woff', 'woff2'] }] });
      if (r.canceled) return { installed: [], already: [], errors: [] };
      paths = r.filePaths;
    }
    const r = installFonts(paths);
    if (r.installed.length) fontsChanged();
    return r;
  });
  ipcMain.handle('fonts:remove', async (_e, files: string[]) => { const ok = await removeUserFonts(strs(files), (f) => shell.trashItem(f)); fontsChanged(); return ok; });
  ipcMain.handle('fonts:open', async () => { const d = userFontsDir(); if (!process.env.KADRO_NO_OPEN) await shell.openPath(d); return d; });
  ipcMain.handle('fonts:face', (_e, file: string, index: number) => {
    const f = path.resolve(String(file));
    const roots = [userFontsDir(), ...systemFontDirs()].map((d) => path.resolve(d));
    if (!FONT_EXT.test(f) || !roots.some((r) => f.startsWith(r + path.sep))) throw new Error('not a font file');
    return loadableFace(f, Math.max(0, Math.floor(Number(index) || 0)));
  });
  // собрать проект в папку (для переноса на другой компьютер)
  ipcMain.handle('project:pack', async (_e, project: Project) => {
    let parent: string;
    if (process.env.KADRO_TEST_DIR) parent = process.env.KADRO_TEST_DIR;
    else {
      const r = await dialog.showOpenDialog(win!, { title: tx('Куда собрать проект'), buttonLabel: tx('Собрать сюда'), defaultPath: app.getPath('documents'), properties: ['openDirectory', 'createDirectory'] });
      if (r.canceled || !r.filePaths.length) return null;
      parent = r.filePaths[0];
    }
    try {
      const res = await packProject(project, parent);
      if (!process.env.KADRO_NO_OPEN && res.dir) void shell.openPath(res.dir);
      return res;
    } catch (e) {
      log('pack failed', e);
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
  // обновления
  ipcMain.handle('update:state', () => updateState());
  ipcMain.handle('update:check', () => checkUpdate(true));
  ipcMain.handle('update:download', () => downloadUpdate());
  ipcMain.handle('update:install', () => installUpdate());
  ipcMain.handle('update:cancel', () => { cancelDownload(); return updateState(); });
  ipcMain.handle('update:auto', (_e, on: boolean) => setAutoCheck(!!on));
  ipcMain.handle('update:seen', () => clearUpdated());
}

// неожиданная ошибка в главном процессе — в журнал, программа продолжает работать
process.on('uncaughtException', (e) => log('uncaught', e));
process.on('unhandledRejection', (e) => log('unhandled rejection', e));
// автотесты: ненастоящий микрофон без запроса разрешения
if (process.env.KADRO_FAKE_MEDIA) {
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
  app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
}
// шейдеры (переходы, эффекты, хромакей) на WebGL: если видеокарта недоступна или в чёрном списке Chromium —
// программная отрисовка вместо отказа (Kadro не открывает чужие сайты, так что это безопасно)
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
// автотесты на машине без видеокарты: программная видеокарта (SwiftShader), чтобы проверить WebGL-хромакей
if (process.env.KADRO_SWIFTSHADER) {
  app.commandLine.appendSwitch('use-angle', 'swiftshader');
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
}
const lock = process.env.KADRO_MULTI ? true : app.requestSingleInstanceLock();
if (!lock) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (!win) return;
    tray.open(); // и спрятанное окно (экспорт в фоне) — тоже

    const files = filesFromArgv(argv);
    if (files.length) win.webContents.send('app:openFiles', files);
  });
  app.whenReady().then(() => {
    protocol.handle('kmedia', (req) => serveFile(req));
    registerIpc();
    nativeTheme.themeSource = readSettings().theme ?? 'dark';
    nativeTheme.on('updated', () => applyTheme(nativeTheme.themeSource as ThemePref));
    initUpdater({ emit: (s) => win?.webContents.send('update:changed', s), log });
    createWindow();
    if (!process.env.KADRO_NO_TRAY) tray.create();
    customStyles.setEnabled(appearance().custom);
    // проверка кодировщиков видеокарты — на слабом ПК позже, когда окно уже открылось и успокоилось
    const probeHw = () => { void hardwareInfo().then((h) => log('hw', JSON.stringify({ cpu: h.cpu, threads: h.threads, ram: h.ramGb, gpus: h.gpus, enc: h.encoders.map((e) => (e.ok ? e.id : `${e.id}:${e.code}${e.need ? `>=${e.need}` : ''}`)) }))); };
    void hardwareBasic().then((b) => setTimeout(probeHw, weakPc(b) ? 30000 : 3000));
    setTimeout(cleanTempOnStart, 6000); // временные файлы прошлых сеансов
    // Linux, AppImage: ярлык в меню приложений (AppImage — просто файл, сам в меню не попадает)
    if (process.platform === 'linux' && process.env.APPIMAGE) void import('./linuxDesktop').then(({ integrateAppImage }) => integrateAppImage(iconPng(appearance()), log));
    // свой Telegram-бот (если включён в настройках)
    void import('./tgbot').then(({ tgInit }) => tgInit({
      read: () => readSettings().tg ?? {},
      write: (c) => writeSettings({ ...readSettings(), tg: c }),
      emit: (st) => win?.webContents.send('tg:state', st),
      task: (t) => { void track(`tg/${t.kind}`); win?.webContents.send('tg:task', t); },
      reach: async (file) => {
        const { reachScan } = await import('./reach');
        const { reachText } = await import('../shared/tgbot');
        void track('tg/reach');
        return reachText(await reachScan(file, 'tiktok', () => undefined));
      },
      transcribe: async (file) => {
        // русская модель точнее на русском; какой из двух уже скачана — той и слушаем
        const order: AsrModelId[] = (process.env.KADRO_LANG ?? 'ru') === 'ru' ? ['ru', 'multi'] : ['multi', 'ru'];
        const model = order.find((m) => asrModelReady(m));
        if (!model) throw new Error(tx('модель распознавания речи ещё не скачана — сделай в Kadro субтитры к любому видео один раз'));
        void track('tg/voice');
        const wav = path.join(cacheDir('tmp'), `tgvoice_${Date.now()}.wav`);
        await runFfmpeg(['-hide_banner', '-y', '-i', file, '-vn', '-ac', '1', '-ar', '16000', wav], { low: true });
        try { return (await transcribeOn(`tgv_${Date.now()}`, wav, model)).text; } finally { fs.rmSync(wav, { force: true }); }
      },
      outDir: () => process.env.KADRO_TG_OUT ?? path.join(app.getPath('videos'), 'Kadro', 'Telegram'),
      log,
    }));
    // плагины: правка файла в папке — сразу в окне
    try { ensurePluginDirs(); watchPlugins((list) => win?.webContents.send('plugins:changed', list)); } catch (e) { log('plugins', e); }
    // свои шрифты: положили файл в папку через Проводник — сразу в списке
    try {
      let t: NodeJS.Timeout | undefined;
      fs.watch(userFontsDir(), () => { clearTimeout(t); t = setTimeout(() => win?.webContents.send('fonts:changed', listUserFonts()), 400); });
    } catch (e) { log('fonts watch', e); }
    // установщик пересоздаёт ярлыки со значком по умолчанию — возвращаем выбранный
    if (app.isPackaged) setTimeout(() => { try { applyShortcutIcons(appearance()); } catch (e) { log('shortcut icons', e); } }, 4000);
    log('Kadro started', app.getVersion(), process.platform, 'ffmpeg:', ffmpegPath());
    setTimeout(() => { void track('active').then(() => track(`ver/${app.getVersion()}`)).then(() => track(`os/${process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'mac' : 'linux'}`)); }, 8000);
  });
  app.on('before-quit', () => { tray.quitting = true; });
  app.on('before-quit', () => stopSysmon());
app.on('window-all-closed', () => {
    for (const w of workers.values()) w.kill();
    app.quit();
  });
}
