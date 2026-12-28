// «Что в кадре» для автомонтажа: CLIP ViT-B/32 (OpenAI, лицензия MIT; ONNX и квантование — Xenova, ~89 МБ,
// скачивается один раз при первом авто-ролике). Кадры 224×224, раз в 1–4 секунды,
// одинаковые подряд модель не смотрит. Описания посчитаны заранее
// (resources/models/clip_prompts.json), текстовой части модели в программе нет.
// Лица: живые люди — YuNet (встроен в Kadro), аниме-персонажи — детектор deepghs (YOLOv8n, MIT, 12 МБ, скачивается
// вместе с CLIP): крупный план героя ценится выше общего плана.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { app } from 'electron';
import { tx } from '../../shared/i18n';
import type { Highlights } from '../../shared/autoEdit';
import { decodeYunet, YUNET_SIZE } from '../../shared/blur';
import { applyMeaning, faceFocus, frameMeaning, meaningRate, yoloFaces, type ClipPrompts, type Meaning } from '../../shared/meaning';
import { bundledModel, ffmpegPath, modelsDir } from '../bins';
import { readExtra, writeExtra } from '../highlights';
import { fetchToFile, netReason, sha256File } from './download';
import { FACE_MODEL } from './models';

const REV = '6b7c523703ae26e39be4b03774966f8571c7f523';
export const CLIP = {
  file: 'clip_vit_b32_vision_q8.onnx',
  url: `https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/${REV}/onnx/vision_model_quantized.onnx`,
  size: 89117001,
  sha256: '583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299',
};
const ANIME_REV = '784dc4c0bb692351ddcdbe6131a050b17d3025d5';
export const ANIME_FACE = {
  file: 'anime_face_yolov8n_v14.onnx',
  url: `https://huggingface.co/deepghs/anime_face_detection/resolve/${ANIME_REV}/face_detect_v1.4_n/model.onnx`,
  size: 12102558,
  sha256: 'fd860b650a4377046842c3cd80d01b0b408bdfbdb4acee5759630f82c6ef04a9',
};
/** Порог уверенности аниме-детектора (по F1 у авторов — 0.278, берём чуть строже). */
const ANIME_CONF = 0.35;
const TAG = 'clip3';
const SIDE = 224;
const MEAN = [0.48145466, 0.4578275, 0.40821073];
const STD = [0.26862954, 0.26130258, 0.27577711];

type ModelFile = { file: string; url: string; size: number; sha256: string };
const pathOf = (m: ModelFile): string => path.join(modelsDir(), m.file);
const readyOf = (m: ModelFile): boolean => { try { return fs.statSync(pathOf(m)).size === m.size; } catch { return false; } };
export const clipReady = (): boolean => readyOf(CLIP);

const downloading = new Map<string, Promise<void>>();
const retryAt = new Map<string, number>();
function download(m: ModelFile, onProgress: (p: number) => void, signal?: AbortSignal): Promise<void> {
  if (readyOf(m)) return Promise.resolve();
  // При отсутствии сети не ждём один и тот же тайм-аут для каждого файла из папки.
  if ((retryAt.get(m.file) ?? 0) > Date.now()) return Promise.reject(new Error(m.file));
  if (!downloading.has(m.file)) {
    downloading.set(m.file, (async () => {
      const tmp = `${pathOf(m)}.dl`;
      try {
        await fetchToFile(m.url, tmp, { size: m.size, signal, onBytes: (got) => onProgress(Math.min(0.999, got / m.size)) });
      } catch (e) {
        if (signal?.aborted) throw new Error(tx('Отменено'));
        throw new Error(tx('Модель для автомонтажа не скачалась: {0}', netReason(e)));
      }
      if ((await sha256File(tmp)) !== m.sha256) { fs.rmSync(tmp, { force: true }); throw new Error(tx('Модель для автомонтажа скачалась с ошибкой — попробуй ещё раз')); }
      fs.renameSync(tmp, pathOf(m));
    })().catch((e) => {
      if (!signal?.aborted) retryAt.set(m.file, Date.now() + 60_000);
      throw e;
    }).finally(() => { downloading.delete(m.file); }));
  }
  return downloading.get(m.file)!;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const ort = require('onnxruntime-node');
let session: Promise<any> | null = null;
const opts = () => ({ executionProviders: ['cpu'], intraOpNumThreads: Math.max(1, Math.min(8, os.cpus().length - 1)), graphOptimizationLevel: 'all' });
const getSession = () => (session ??= ort.InferenceSession.create(pathOf(CLIP), opts()).catch((e: unknown) => { session = null; throw e; }));
export { download as downloadClipModel, frames as clipFrames };

/** Одна и та же нормализация и одна сессия CLIP для автоподбора и поиска. */
export async function embedFrames(images: readonly Buffer[]): Promise<Float32Array> {
  const sess = await getSession();
  const hw = SIDE * SIDE;
  const data = new Float32Array(images.length * 3 * hw);
  images.forEach((frame, n) => {
    for (let i = 0; i < hw; i++) for (let c = 0; c < 3; c++)
      data[(n * 3 + c) * hw + i] = (frame[i * 3 + c] / 255 - MEAN[c]) / STD[c];
  });
  const res = await sess.run({ pixel_values: new ort.Tensor('float32', data, [images.length, 3, SIDE, SIDE]) });
  return res.image_embeds.data;
}
let yunet: Promise<any> | null = null;
let anime: Promise<any> | null = null;
const getYunet = () => (yunet ??= ort.InferenceSession.create(FACE_MODEL(), opts()));
const getAnime = () => (anime ??= ort.InferenceSession.create(pathOf(ANIME_FACE), opts()));
let prompts: ClipPrompts | null = null;
const getPrompts = (): ClipPrompts => (prompts ??= JSON.parse(fs.readFileSync(bundledModel('clip_prompts.json'), 'utf8')) as ClipPrompts);

const CLIP_VF = `scale=${SIDE}:${SIDE}:force_original_aspect_ratio=increase:flags=bilinear,crop=${SIDE}:${SIDE}`;
/** Кадр вписан в квадрат детектора лиц (поля справа и снизу, как у поиска лиц в «Скрыть»). */
const FACE_VF = `scale=${YUNET_SIZE}:${YUNET_SIZE}:force_original_aspect_ratio=decrease:flags=area,pad=${YUNET_SIZE}:${YUNET_SIZE}:0:0:black`;

interface ScanOptions {
  light?: boolean;
  signal?: AbortSignal;
  onProgress?: (p: number) => void;
  width?: number;
  height?: number;
}

/** Потребитель запрашивает следующий кадр после обработки текущего. В памяти только пакет
 * CLIP и пара кадров детектора, даже если исходник — многочасовой стрим. */
async function* frames(file: string, rate: number, keyOnly: boolean, signal?: AbortSignal, vf = CLIP_VF, side = SIDE) {
  if (signal?.aborted) throw new Error(tx('Отменено'));
  const proc = spawn(ffmpegPath(), [
    '-hide_banner', '-nostdin', '-v', 'error', '-skip_frame', keyOnly ? 'nokey' : 'noref',
    '-i', file, '-map', '0:v:0', '-an', '-sn', '-dn',
    // У обычного fps первый отсчёт близок к середине интервала. Для проводки лица
    // нужен именно кадр в момент i / rate, включая начало и неполный последний интервал.
    '-vf', `setpts=PTS-STARTPTS,fps=fps=${rate}:round=up,${vf}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1',
  ], { windowsHide: true });
  const size = side * side * 3;
  const abort = () => proc.kill('SIGKILL');
  signal?.addEventListener('abort', abort, { once: true });
  let err = '';
  proc.stderr.on('data', (d: Buffer) => { err = (err + d.toString()).slice(-4000); });
  const closed = new Promise<number | null>((resolve) => {
    proc.once('error', (e) => { err = e.message; resolve(-1); });
    proc.once('close', resolve);
  });
  let frame = Buffer.allocUnsafe(size);
  let used = 0;
  try {
    for await (const chunk of proc.stdout) {
      for (let at = 0; at < chunk.length;) {
        const n = chunk.copy(frame, used, at, at + size - used);
        at += n;
        used += n;
        if (used === size) {
          if (signal?.aborted) throw new Error(tx('Отменено'));
          yield frame;
          frame = Buffer.allocUnsafe(size);
          used = 0;
        }
      }
    }
    const code = await closed;
    if (signal?.aborted) throw new Error(tx('Отменено'));
    if (code !== 0) throw new Error(err.trim() || `ffmpeg ${code}`);
  } finally {
    signal?.removeEventListener('abort', abort);
    if (proc.exitCode === null && !proc.killed) abort();
  }
}

/** Кадры CLIP: общая оценка и три независимых ряда для переключения цели без повторного запуска модели. */
export async function clipScan(file: string, duration: number, opts: ScanOptions = {}): Promise<Meaning> {
  const rate = meaningRate(duration, opts.light);
  const expected = Math.max(1, Math.ceil(duration * rate));
  let progress = 0;
  const p = getPrompts();
  const BATCH = 8;
  const scan = async (keyOnly: boolean) => {
    const v: number[] = [], action: number[] = [], people: number[] = [], scenic: number[] = [];
    let distinct = 0;
    const batch: { frame: Buffer; repeats: number }[] = [];
    const flush = async () => {
      if (!batch.length) return;
      if (opts.signal?.aborted) throw new Error(tx('Отменено'));
      const data = await embedFrames(batch.map(x => x.frame));
      const D = data.length / batch.length;
      batch.forEach(({ repeats }, n) => {
        const m = frameMeaning(data.subarray(n * D, (n + 1) * D), p);
        for (let i = 0; i < repeats; i++) {
          v.push(m.v); action.push(m.action); people.push(m.people); scenic.push(m.scenic);
        }
      });
      batch.length = 0;
      progress = Math.max(progress, 0.7 * Math.min(1, v.length / expected));
      opts.onProgress?.(progress);
    };
    for await (const frame of frames(file, rate, keyOnly, opts.signal)) {
      const prev = batch.at(-1);
      if (prev?.frame.equals(frame)) { prev.repeats++; continue; }
      if (batch.length === BATCH) await flush();
      batch.push({ frame, repeats: 1 });
      distinct++;
    }
    await flush();
    return { meaning: { step: 1 / rate, v, action, people, scenic }, distinct };
  };
  // В коротком ролике даже одной пропущенной смены сцены достаточно для ошибки кадрирования.
  // В длинном сначала смотрим ключевые кадры, если их мало или нет хвоста — пересчитываем.
  let keyOnly = duration > 120;
  let result = await scan(keyOnly);
  if (keyOnly && (result.distinct < expected / 3 || result.meaning.v.length + 2 < expected)) {
    keyOnly = false;
    result = await scan(keyOnly);
  }
  const m = result.meaning;
  const faces = await faceScan(file, rate, keyOnly, expected, { ...opts, onProgress: (p) => opts.onProgress?.(0.7 + 0.29 * p) });
  return faces && faces.face.length === m.v.length ? { ...m, ...faces } : m;
}

/** YuNet работает и без скачиваемых моделей. У обоих детекторов один входной размер,
 * после автоматического поворота FFmpeg ширина и высота уже переданы в экранном порядке. */
async function faceScan(file: string, rate: number, keyOnly: boolean, expected: number, opts: ScanOptions) {
  try {
    const S = YUNET_SIZE;
    const W = opts.width || 16, H = opts.height || 9;
    const k = S / Math.max(W, H);
    const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
    const yn = await getYunet();
    let an = readyOf(ANIME_FACE) ? await getAnime().catch(() => null) : null;
    const N = S * S;
    const bgr = new Float32Array(3 * N);
    const rgb = an ? new Float32Array(3 * N) : null;
    const face: number[] = [], cx: number[] = [], cy: number[] = [];
    let prev: Buffer | undefined;
    for await (const b of frames(file, rate, keyOnly, opts.signal, FACE_VF, S)) {
      if (prev?.equals(b)) {
        face.push(face.at(-1)!); cx.push(cx.at(-1)!); cy.push(cy.at(-1)!);
        continue;
      }
      prev = b;
      for (let p = 0; p < N; p++) {
        const r = b[p * 3], g = b[p * 3 + 1], bl = b[p * 3 + 2];
        bgr[p] = bl; bgr[N + p] = g; bgr[2 * N + p] = r;
        if (rgb) { rgb[p] = r / 255; rgb[N + p] = g / 255; rgb[2 * N + p] = bl / 255; }
      }
      const yo = await yn.run({ input: new ort.Tensor('float32', bgr, [1, 3, S, S]) });
      const arrs: Record<string, Float32Array> = {};
      for (const key of Object.keys(yo)) arrs[key] = yo[key].data as Float32Array;
      const dets = decodeYunet(arrs, S);
      if (an && rgb) {
        try {
          const ao = await an.run({ images: new ort.Tensor('float32', rgb, [1, 3, S, S]) });
          const o = ao.output0 as { data: Float32Array; dims: number[] };
          dets.push(...yoloFaces(o.data, o.dims[2], ANIME_CONF));
        } catch { an = null; } // дополнительная модель не должна отключать YuNet
      }
      const f = faceFocus(dets, w, h);
      face.push(f.face); cx.push(f.cx); cy.push(f.cy);
      opts.onProgress?.(Math.min(1, face.length / expected));
    }
    return face.length ? { face, cx, cy } : null;
  } catch (e) {
    if (opts.signal?.aborted) throw e;
    return null;
  }
}

/**
 * Разбор видео + смысл кадров. Модели ещё нет — скачиваем (в собранной программе; в разработке и тестах — только
 * если уже лежит). Если CLIP недоступна, используем встроенный детектор лиц с отдельным кэшем.
 */
export async function withMeaning(file: string, duration: number, hl: Highlights, opts: { light?: boolean; signal?: AbortSignal; onProgress?: (p: number, label: string) => void; log?: (...a: unknown[]) => void; width?: number; height?: number }): Promise<Highlights> {
  if (process.env.KADRO_NO_CLIP === '1' || !hl.score.length) return hl;
  const rate = meaningRate(duration, opts.light);
  const tag = `${TAG}:${rate}:${opts.width}x${opts.height}`;
  try {
    const cached = readExtra<Meaning>(file, tag);
    if (cached?.v?.length) return applyMeaning(hl, cached);
    const canDownload = app?.isPackaged || process.env.KADRO_CLIP_DOWNLOAD === '1';
    if (!clipReady()) {
      if (canDownload) await download(CLIP, (p) => opts.onProgress?.(p * 0.45, tx('Скачиваю ИИ для автомонтажа — один раз')), opts.signal);
      else if (process.env.KADRO_FAKE_MEDIA === '1') return hl;
    }
    // аниме-лица — по желанию: не скачалось — смотрим только живые лица
    if (!readyOf(ANIME_FACE) && canDownload) {
      try { await download(ANIME_FACE, (p) => opts.onProgress?.(0.45 + p * 0.05, tx('Скачиваю ИИ для автомонтажа — один раз')), opts.signal); } catch (e) { if (opts.signal?.aborted) throw e; opts.log?.('anime faces: skipped', e instanceof Error ? e.message : String(e)); }
    }
    if (clipReady()) {
      const t0 = Date.now();
      const m = await clipScan(file, duration, { ...opts, onProgress: (p) => opts.onProgress?.(0.5 + p * 0.5, tx('ИИ смотрит, что в кадре')) });
      writeExtra(file, tag, m);
      const faces = m.face ? m.face.filter((x) => x > 0).length : -1;
      opts.log?.('clip', path.basename(file), `${m.v.length} frames in ${Date.now() - t0} ms, faces ${faces}${readyOf(ANIME_FACE) ? ' (+anime)' : ''}`);
      return applyMeaning(hl, m);
    }
  } catch (e) {
    if (opts.signal?.aborted) throw e;
    opts.log?.('clip: skipped', e instanceof Error ? e.message : String(e));
  }
  const faceTag = `${tag}:faces`;
  const cached = readExtra<Meaning>(file, faceTag);
  if (cached?.v?.length) return applyMeaning(hl, cached);
  const faces = await faceScan(file, rate, false, Math.max(1, Math.ceil(duration * rate)), {
    ...opts, onProgress: (p) => opts.onProgress?.(0.5 + p * 0.5, tx('Ищу лица')),
  });
  if (!faces) return hl;
  const m = { step: 1 / rate, v: faces.face.map(() => 0.5), ...faces };
  writeExtra(file, faceTag, m);
  return applyMeaning(hl, m);
}
