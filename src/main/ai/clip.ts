// «Что в кадре» для автомонтажа: CLIP ViT-B/32 (OpenAI, лицензия MIT; ONNX и квантование — Xenova, ~89 МБ,
// скачивается один раз при первом авто-ролике). Кадры — только ключевые (декодировать почти ничего не нужно),
// 224×224, раз в 1–4 секунды; одинаковые подряд модель не смотрит. Описания посчитаны заранее
// (resources/models/clip_prompts.json), текстовой части модели в программе нет.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { app } from 'electron';
import { tx } from '../../shared/i18n';
import type { Highlights } from '../../shared/autoEdit';
import { applyMeaning, interestOf, meaningRate, type ClipPrompts, type Meaning } from '../../shared/meaning';
import { bundledModel, ffmpegPath, modelsDir } from '../bins';
import { readExtra, writeExtra } from '../highlights';
import { fetchToFile, netReason, sha256File } from './download';

const REV = '6b7c523703ae26e39be4b03774966f8571c7f523';
export const CLIP = {
  file: 'clip_vit_b32_vision_q8.onnx',
  url: `https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/${REV}/onnx/vision_model_quantized.onnx`,
  size: 89117001,
  sha256: '583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299',
};
const TAG = 'clip1';
const SIDE = 224;
const MEAN = [0.48145466, 0.4578275, 0.40821073];
const STD = [0.26862954, 0.26130258, 0.27577711];

export const clipPath = (): string => path.join(modelsDir(), CLIP.file);
export const clipReady = (): boolean => { try { return fs.statSync(clipPath()).size === CLIP.size; } catch { return false; } };

let downloading: Promise<void> | null = null;
export function downloadClip(onProgress: (p: number) => void, signal?: AbortSignal): Promise<void> {
  if (clipReady()) return Promise.resolve();
  downloading ??= (async () => {
    const tmp = `${clipPath()}.dl`;
    try {
      await fetchToFile(CLIP.url, tmp, { size: CLIP.size, signal, onBytes: (got) => onProgress(Math.min(0.999, got / CLIP.size)) });
    } catch (e) {
      if (signal?.aborted) throw new Error(tx('Отменено'));
      throw new Error(tx('Модель для автомонтажа не скачалась: {0}', netReason(e)));
    }
    if ((await sha256File(tmp)) !== CLIP.sha256) { fs.rmSync(tmp, { force: true }); throw new Error(tx('Модель для автомонтажа скачалась с ошибкой — попробуй ещё раз')); }
    fs.renameSync(tmp, clipPath());
  })().finally(() => { downloading = null; });
  return downloading;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const ort = require('onnxruntime-node');
let session: Promise<any> | null = null;
const getSession = () => (session ??= ort.InferenceSession.create(clipPath(), { executionProviders: ['cpu'], intraOpNumThreads: Math.max(1, Math.min(8, os.cpus().length - 1)), graphOptimizationLevel: 'all' }));
let prompts: ClipPrompts | null = null;
const getPrompts = (): ClipPrompts => (prompts ??= JSON.parse(fs.readFileSync(bundledModel('clip_prompts.json'), 'utf8')) as ClipPrompts);

/** Кадры 224×224 RGB по времени (keyOnly — только ключевые кадры: быстро, но у видео без частых ключевых — мало разных). */
function frames(file: string, rate: number, keyOnly: boolean, signal?: AbortSignal): Promise<Buffer[]> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath(), [
      '-hide_banner', '-nostdin', '-v', 'error', ...(keyOnly ? ['-skip_frame', 'nokey'] : ['-skip_frame', 'noref']),
      '-i', file, '-map', '0:v:0', '-an', '-sn', '-dn',
      '-vf', `fps=${rate},scale=${SIDE}:${SIDE}:force_original_aspect_ratio=increase:flags=bilinear,crop=${SIDE}:${SIDE}`,
      '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1',
    ], { windowsHide: true });
    const size = SIDE * SIDE * 3;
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
export async function clipScan(file: string, duration: number, opts: { light?: boolean; signal?: AbortSignal; onProgress?: (p: number) => void } = {}): Promise<Meaning> {
  const rate = meaningRate(duration, opts.light);
  let fr = await frames(file, rate, true, opts.signal);
  const distinct = (xs: Buffer[]) => xs.filter((b, i) => i === 0 || !b.equals(xs[i - 1])).length;
  // ключевых кадров почти нет (запись экрана, длинная группа кадров) — смотрим честно, это дольше
  if (fr.length > 6 && distinct(fr) < Math.max(3, fr.length / 8)) fr = await frames(file, rate, false, opts.signal);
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
    opts.onProgress?.(Math.min(0.99, (k + part.length) / Math.max(1, todo.length)));
  }
  // повторы того же кадра — как у первого из них
  for (let i = 1; i < v.length; i++) if (fr[i].equals(fr[i - 1])) v[i] = v[i - 1];
  return { step: 1 / rate, v };
}

/**
 * Разбор видео + смысл кадров. Модели ещё нет — скачиваем (в собранной программе; в разработке и тестах — только
 * если уже лежит). Любой сбой — оценки как были: автомонтаж работает и без модели.
 */
export async function withMeaning(file: string, duration: number, hl: Highlights, opts: { light?: boolean; signal?: AbortSignal; onProgress?: (p: number, label: string) => void; log?: (...a: unknown[]) => void }): Promise<Highlights> {
  if (process.env.KADRO_NO_CLIP === '1' || !hl.score.length) return hl;
  try {
    const cached = readExtra<Meaning>(file, TAG);
    if (cached?.v?.length) return applyMeaning(hl, cached);
    if (!clipReady()) {
      if (!app.isPackaged && process.env.KADRO_CLIP_DOWNLOAD !== '1') return hl;
      await downloadClip((p) => opts.onProgress?.(p * 0.5, tx('Скачиваю ИИ для автомонтажа — один раз')), opts.signal);
    }
    const t0 = Date.now();
    const m = await clipScan(file, duration, { light: opts.light, signal: opts.signal, onProgress: (p) => opts.onProgress?.(0.5 + p * 0.5, tx('ИИ смотрит, что в кадре')) });
    writeExtra(file, TAG, m);
    opts.log?.('clip', path.basename(file), `${m.v.length} frames in ${Date.now() - t0} ms`);
    return applyMeaning(hl, m);
  } catch (e) {
    if (opts.signal?.aborted) throw e;
    opts.log?.('clip: skipped', e instanceof Error ? e.message : String(e));
    return hl;
  }
}
