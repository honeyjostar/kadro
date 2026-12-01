// «Что в кадре» для автомонтажа: CLIP ViT-B/32 (OpenAI, лицензия MIT; ONNX и квантование — Xenova, ~89 МБ,
// скачивается один раз при первом авто-ролике). Кадры — только ключевые (декодировать почти ничего не нужно),
// 224×224, раз в 1–4 секунды; одинаковые подряд модель не смотрит. Описания посчитаны заранее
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
import { applyMeaning, faceValue, interestOf, meaningRate, yoloFaceShare, type ClipPrompts, type Meaning } from '../../shared/meaning';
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
const TAG = 'clip2';
const SIDE = 224;
const MEAN = [0.48145466, 0.4578275, 0.40821073];
const STD = [0.26862954, 0.26130258, 0.27577711];

type ModelFile = { file: string; url: string; size: number; sha256: string };
const pathOf = (m: ModelFile): string => path.join(modelsDir(), m.file);
const readyOf = (m: ModelFile): boolean => { try { return fs.statSync(pathOf(m)).size === m.size; } catch { return false; } };
export const clipReady = (): boolean => readyOf(CLIP);

const downloading = new Map<string, Promise<void>>();
function download(m: ModelFile, onProgress: (p: number) => void, signal?: AbortSignal): Promise<void> {
  if (readyOf(m)) return Promise.resolve();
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
    })().finally(() => { downloading.delete(m.file); }));
  }
  return downloading.get(m.file)!;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const ort = require('onnxruntime-node');
let session: Promise<any> | null = null;
const opts = () => ({ executionProviders: ['cpu'], intraOpNumThreads: Math.max(1, Math.min(8, os.cpus().length - 1)), graphOptimizationLevel: 'all' });
const getSession = () => (session ??= ort.InferenceSession.create(pathOf(CLIP), opts()));
let yunet: Promise<any> | null = null;
let anime: Promise<any> | null = null;
const getYunet = () => (yunet ??= ort.InferenceSession.create(FACE_MODEL(), opts()));
const getAnime = () => (anime ??= ort.InferenceSession.create(pathOf(ANIME_FACE), opts()));
let prompts: ClipPrompts | null = null;
const getPrompts = (): ClipPrompts => (prompts ??= JSON.parse(fs.readFileSync(bundledModel('clip_prompts.json'), 'utf8')) as ClipPrompts);

const CLIP_VF = `scale=${SIDE}:${SIDE}:force_original_aspect_ratio=increase:flags=bilinear,crop=${SIDE}:${SIDE}`;
/** Кадр вписан в квадрат детектора лиц (поля справа и снизу, как у поиска лиц в «Скрыть»). */
const FACE_VF = `scale=${YUNET_SIZE}:${YUNET_SIZE}:force_original_aspect_ratio=decrease:flags=area,pad=${YUNET_SIZE}:${YUNET_SIZE}:0:0:black`;

/** Кадры RGB по времени, side×side (keyOnly — только ключевые кадры: быстро, но у видео без частых ключевых — мало разных). */
function frames(file: string, rate: number, keyOnly: boolean, signal?: AbortSignal, vf = CLIP_VF, side = SIDE): Promise<Buffer[]> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath(), [
      '-hide_banner', '-nostdin', '-v', 'error', ...(keyOnly ? ['-skip_frame', 'nokey'] : ['-skip_frame', 'noref']),
      '-i', file, '-map', '0:v:0', '-an', '-sn', '-dn',
      '-vf', `fps=${rate},${vf}`,
      '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1',
    ], { windowsHide: true });
    const size = side * side * 3;
    const out: Buffer[] = [];
    let pending: Buffer = Buffer.alloc(0);
    let err = '';
    proc.stdout.on('data', (d: Buffer) => {
      pending = pending.length ? Buffer.concat([pending, d]) : d;
      while (pending.length >= size) { out.push(Buffer.from(pending.subarray(0, size))); pending = pending.subarray(size); }
    });
    proc.stderr.on('data', (d: Buffer) => { err = (err + d.toString()).slice(-4000); });
    const onAbort = () => { try { proc.kill('SIGKILL'); } catch { /* уже всё */ } };
    signal?.addEventListener('abort', onAbort, { once: true });
    proc.on('error', reject);
    proc.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) reject(new Error(tx('Отменено')));
      else if (code !== 0 && !out.length) reject(new Error(err.trim() || `ffmpeg ${code}`));
      else resolve(out);
    });
  });
}

/** «Интересность» кадров файла моделью CLIP. */
export async function clipScan(file: string, duration: number, opts: { light?: boolean; signal?: AbortSignal; onProgress?: (p: number) => void; width?: number; height?: number } = {}): Promise<Meaning> {
  const rate = meaningRate(duration, opts.light);
  let keyOnly = true;
  let fr = await frames(file, rate, true, opts.signal);
  const distinct = (xs: Buffer[]) => xs.filter((b, i) => i === 0 || !b.equals(xs[i - 1])).length;
  // ключевых кадров почти нет (запись экрана, длинная группа кадров) — смотрим честно, это дольше
  if (fr.length > 6 && distinct(fr) < Math.max(3, fr.length / 8)) { keyOnly = false; fr = await frames(file, rate, false, opts.signal); }
  const sess = await getSession();
  const p = getPrompts();
  const v: number[] = new Array(fr.length).fill(0.5);
  const HW = SIDE * SIDE;
  const todo = fr.map((_, i) => i).filter((i) => i === 0 || !fr[i].equals(fr[i - 1]));
  const BATCH = 8;
  for (let k = 0; k < todo.length; k += BATCH) {
    if (opts.signal?.aborted) throw new Error(tx('Отменено'));
    const part = todo.slice(k, k + BATCH);
    const data = new Float32Array(part.length * 3 * HW);
    part.forEach((fi, n) => {
      const b = fr[fi];
      const o = n * 3 * HW;
      for (let i = 0; i < HW; i++) for (let c = 0; c < 3; c++) data[o + c * HW + i] = (b[i * 3 + c] / 255 - MEAN[c]) / STD[c];
    });
    const res = await sess.run({ pixel_values: new ort.Tensor('float32', data, [part.length, 3, SIDE, SIDE]) });
    const emb = res.image_embeds as { data: Float32Array; dims: number[] };
    const D = emb.dims[1];
    part.forEach((fi, n) => { v[fi] = interestOf(emb.data.subarray(n * D, (n + 1) * D), p); });
    opts.onProgress?.(Math.min(0.7, 0.7 * (k + part.length) / Math.max(1, todo.length)));
  }
  // повторы того же кадра — как у первого из них
  for (let i = 1; i < v.length; i++) if (fr[i].equals(fr[i - 1])) v[i] = v[i - 1];
  const face = await faceScan(file, rate, keyOnly, fr.length, opts);
  return face ? { step: 1 / rate, v, face } : { step: 1 / rate, v };
}

/** Крупность лиц по тем же моментам: живые люди (YuNet) и аниме-персонажи (если детектор скачан). Сбой — null. */
async function faceScan(file: string, rate: number, keyOnly: boolean, n: number, opts: { signal?: AbortSignal; onProgress?: (p: number) => void; width?: number; height?: number }): Promise<number[] | null> {
  try {
    const S = YUNET_SIZE;
    const fr = (await frames(file, rate, keyOnly, opts.signal, FACE_VF, S)).slice(0, n);
    if (!fr.length) return null;
    const W = opts.width ?? 16, H = opts.height ?? 9;
    const k = S / Math.max(W, H);
    const short = Math.max(1, Math.min(W, H) * k); // короткая сторона картинки в квадрате детектора
    const yn = await getYunet();
    const an = readyOf(ANIME_FACE) ? await getAnime() : null;
    const N = S * S;
    const bgr = new Float32Array(3 * N);
    const rgb = an ? new Float32Array(3 * N) : null;
    const out: number[] = [];
    for (let i = 0; i < fr.length; i++) {
      if (opts.signal?.aborted) throw new Error(tx('Отменено'));
      if (i > 0 && fr[i].equals(fr[i - 1])) { out.push(out[i - 1]); continue; }
      const b = fr[i];
      for (let p = 0; p < N; p++) {
        const r = b[p * 3], g = b[p * 3 + 1], bl = b[p * 3 + 2];
        bgr[p] = bl; bgr[N + p] = g; bgr[2 * N + p] = r;
        if (rgb) { rgb[p] = r / 255; rgb[N + p] = g / 255; rgb[2 * N + p] = bl / 255; }
      }
      const yo = await yn.run({ input: new ort.Tensor('float32', bgr, [1, 3, S, S]) });
      const arrs: Record<string, Float32Array> = {};
      for (const key of Object.keys(yo)) arrs[key] = yo[key].data as Float32Array;
      let share = decodeYunet(arrs, S).reduce((m, d) => Math.max(m, Math.sqrt(d.w * d.h) / short), 0);
      if (an && rgb) {
        const ao = await an.run({ images: new ort.Tensor('float32', rgb, [1, 3, S, S]) });
        const o = ao.output0 as { data: Float32Array; dims: number[] };
        share = Math.max(share, yoloFaceShare(o.data, o.dims[2], short, ANIME_CONF));
      }
      out.push(faceValue(share));
      opts.onProgress?.(0.7 + 0.29 * ((i + 1) / fr.length));
    }
    while (out.length < n) out.push(out[out.length - 1] ?? 0);
    return out;
  } catch (e) {
    if (opts.signal?.aborted) throw e;
    return null;
  }
}

/**
 * Разбор видео + смысл кадров. Модели ещё нет — скачиваем (в собранной программе; в разработке и тестах — только
 * если уже лежит). Любой сбой — оценки как были: автомонтаж работает и без модели.
 */
export async function withMeaning(file: string, duration: number, hl: Highlights, opts: { light?: boolean; signal?: AbortSignal; onProgress?: (p: number, label: string) => void; log?: (...a: unknown[]) => void; width?: number; height?: number }): Promise<Highlights> {
  if (process.env.KADRO_NO_CLIP === '1' || !hl.score.length) return hl;
  try {
    const cached = readExtra<Meaning>(file, TAG);
    if (cached?.v?.length) return applyMeaning(hl, cached);
    const canDownload = app.isPackaged || process.env.KADRO_CLIP_DOWNLOAD === '1';
    if (!clipReady()) {
      if (!canDownload) return hl;
      await download(CLIP, (p) => opts.onProgress?.(p * 0.45, tx('Скачиваю ИИ для автомонтажа — один раз')), opts.signal);
    }
    // аниме-лица — по желанию: не скачалось — смотрим только живые лица
    if (!readyOf(ANIME_FACE) && canDownload) {
      try { await download(ANIME_FACE, (p) => opts.onProgress?.(0.45 + p * 0.05, tx('Скачиваю ИИ для автомонтажа — один раз')), opts.signal); } catch (e) { if (opts.signal?.aborted) throw e; opts.log?.('anime faces: skipped', e instanceof Error ? e.message : String(e)); }
    }
    const t0 = Date.now();
    const m = await clipScan(file, duration, { light: opts.light, signal: opts.signal, width: opts.width, height: opts.height, onProgress: (p) => opts.onProgress?.(0.5 + p * 0.5, tx('ИИ смотрит, что в кадре')) });
    writeExtra(file, TAG, m);
    const faces = m.face ? m.face.filter((x) => x > 0).length : -1;
    opts.log?.('clip', path.basename(file), `${m.v.length} frames in ${Date.now() - t0} ms, faces ${faces}${readyOf(ANIME_FACE) ? ' (+anime)' : ''}`);
    return applyMeaning(hl, m);
  } catch (e) {
    if (opts.signal?.aborted) throw e;
    opts.log?.('clip: skipped', e instanceof Error ? e.message : String(e));
    return hl;
  }
}
