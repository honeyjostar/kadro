// Нейросеть ритма Beat This! (CPJKU, MIT; ONNX — ashudesai/songbird-models, final0, 83 МБ — скачивается при первом
// авто-ролике с музыкой). Мел-фильтры torchaudio — resources/models/beat_this_mel_fb.bin (из musetric/beat-this-onnx, MIT).
// Наша сетка долей остаётся, нейросеть поправляет её сдвиг и начало такта (shared/beatNet.ts).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tx } from '../../shared/i18n';
import { BN_BORDER, BN_CHUNK, BN_SR, chunkStarts, logMel, monoMean, refineGrid } from '../../shared/beatNet';
import { bundledModel, modelsDir } from '../bins';
import { ffmpegToBuffer } from '../ffrun';
import { fetchToFile, netReason, sha256File } from './download';

const REV = '813eff2f8a91c564783f6194b062ade2b46a3ed6';
export const BEAT_NET = {
  file: 'beat_this_final0.onnx',
  url: `https://huggingface.co/ashudesai/songbird-models/resolve/${REV}/final0.onnx`,
  size: 83008114,
  sha256: 'd9d35ead7333768a6442aa59500a5ecfce9d7e7e6576fc1c3bb478e39b8eb69f',
};
const netPath = () => path.join(modelsDir(), BEAT_NET.file);
export const beatNetReady = (): boolean => { try { return fs.statSync(netPath()).size === BEAT_NET.size; } catch { return false; } };

let downloading: Promise<void> | null = null;
export function downloadBeatNet(onProgress: (p: number) => void, signal?: AbortSignal): Promise<void> {
  if (beatNetReady()) return Promise.resolve();
  downloading ??= (async () => {
    const tmp = `${netPath()}.dl`;
    try {
      await fetchToFile(BEAT_NET.url, tmp, { size: BEAT_NET.size, signal, onBytes: (got) => onProgress(Math.min(0.999, got / BEAT_NET.size)) });
    } catch (e) {
      if (signal?.aborted) throw new Error(tx('Отменено'));
      throw new Error(tx('Нейросеть ритма не скачалась: {0}', netReason(e)));
    }
    if ((await sha256File(tmp)) !== BEAT_NET.sha256) { fs.rmSync(tmp, { force: true }); throw new Error(tx('Нейросеть ритма скачалась с ошибкой — попробуй ещё раз')); }
    fs.renameSync(tmp, netPath());
  })().finally(() => { downloading = null; });
  return downloading;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const ort = require('onnxruntime-node');
let session: Promise<any> | null = null;
const getSession = () => (session ??= ort.InferenceSession.create(netPath(), { executionProviders: ['cpu'], intraOpNumThreads: Math.max(1, Math.min(8, os.cpus().length - 1)), graphOptimizationLevel: 'all' }));
let fb: Float32Array | null = null;
const getFb = () => { if (!fb) { const b = fs.readFileSync(bundledModel('beat_this_mel_fb.bin')); fb = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); } return fb; };

/** Логиты долей и сильных долей по всей песне (50 в секунду). */
export async function beatLogits(file: string, signal?: AbortSignal, onProgress?: (p: number) => void): Promise<{ beat: Float32Array; down: Float32Array }> {
  const buf = await ffmpegToBuffer(['-v', 'error', '-i', file, '-vn', '-ac', '2', '-ar', String(BN_SR), '-f', 'f32le', '-'], signal);
  const st = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + Math.floor(buf.length / 8) * 8));
  const { data, frames: T } = logMel(monoMean(st, 2), getFb());
  const sess = await getSession();
  const beat = new Float32Array(T).fill(Number.NEGATIVE_INFINITY);
  const down = new Float32Array(T).fill(Number.NEGATIVE_INFINITY);
  const starts = chunkStarts(T);
  const C = BN_CHUNK; const B = BN_BORDER;
  for (let w = 0; w < starts.length; w++) {
    if (signal?.aborted) throw new Error(tx('Отменено'));
    const s = starts[w];
    const x = new Float32Array(C * 128);
    for (let i = 0; i < C; i++) { const f = s + i; if (f >= 0 && f < T) x.set(data.subarray(f * 128, f * 128 + 128), i * 128); }
    const o = await sess.run({ [sess.inputNames[0]]: new ort.Tensor('float32', x, [1, C, 128]) });
    const ob = o.beat.data as Float32Array; const od = o.downbeat.data as Float32Array;
    // где окна перекрываются — берём первое (как у авторов), без краёв окна
    for (let i = B; i < C - B; i++) { const f = s + i; if (f >= 0 && f < T && beat[f] === Number.NEGATIVE_INFINITY) { beat[f] = ob[i]; down[f] = od[i]; } }
    onProgress?.((w + 1) / starts.length);
  }
  for (let f = 0; f < T; f++) if (beat[f] === Number.NEGATIVE_INFINITY) { beat[f] = -10; down[f] = -10; }
  return { beat, down };
}

/** Наша сетка + нейросеть. Модели нет или сбой — сетка как была. */
export async function refineBeats(file: string, beats: number[], phase: number, opts: { signal?: AbortSignal; onProgress?: (p: number) => void; log?: (...a: unknown[]) => void } = {}): Promise<{ beats: number[]; phase: number } | null> {
  if (!beatNetReady() || process.env.KADRO_NO_BEATNET === '1' || beats.length < 8) return null;
  try {
    const t0 = Date.now();
    const { beat, down } = await beatLogits(file, opts.signal, opts.onProgress);
    const r = refineGrid(beats, beat, down, phase);
    opts.log?.('beatnet', path.basename(file), `shift ${r.shift}s phase ${phase}->${r.phase} confident ${r.confident} in ${Date.now() - t0} ms`);
    return { beats: r.beats, phase: r.phase };
  } catch (e) {
    if (opts.signal?.aborted) throw e;
    opts.log?.('beatnet: skipped', e instanceof Error ? e.message : String(e));
    return null;
  }
}
