// «Блочный мир»: кадры через FFmpeg → глубина нейросетью ~3 раза в секунду (между расчётами — плавный переход) →
// кадр из блоков (shared/blockWorld) → H.264. Звук остаётся у оригинала клипа.
import { spawn } from 'node:child_process';
import { tx } from '../../shared/i18n';
import { blockGrid, blockWorkSize, cellNearness, cellTiers, depthEvery, mixNear, renderBlocks, squareRgb, type BlockSize } from '../../shared/blockWorld';
import { ffmpegPath } from '../bins';
import { DEPTH_N, depthOfSquare } from './depth';
import { eachFrame } from './frames';

export interface BlockJob {
  src: string; ss: number; dur: number; fps: number; width: number; height: number;
  size: BlockSize; depth: boolean; out: string;
  onProgress?: (p: number, stage?: string) => void; signal?: AbortSignal;
  log?: (...a: unknown[]) => void;
}

export async function blockWorld(j: BlockJob): Promise<{ frames: number; depthRuns: number; ms: number }> {
  const t0 = Date.now();
  const { w, h } = blockWorkSize(j.width, j.height);
  const g = blockGrid(w, h, j.size);
  const every = depthEvery(j.fps);
  const total = Math.max(1, Math.ceil(j.dur * j.fps));
  const enc = spawn(ffmpegPath(), ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${w}x${h}`, '-framerate', String(j.fps), '-i', '-',
    '-vf', 'format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-g', '15', '-movflags', '+faststart', j.out], { windowsHide: true });
  let encErr = '';
  enc.stderr.on('data', (d: Buffer) => { encErr = (encErr + d.toString()).slice(-1500); });
  const encDone = new Promise<void>((resolve, reject) => {
    enc.on('error', reject);
    enc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(encErr.trim() || `ffmpeg ${code}`))));
  });
  enc.stdin.on('error', () => undefined);
  const abort = () => enc.kill('SIGKILL');
  j.signal?.addEventListener('abort', abort, { once: true });

  let depthRuns = 0;
  const nearOf = async (fr: Buffer): Promise<Float32Array> => {
    if (!j.depth) return cellNearness(g, null, 0, 0);
    depthRuns++;
    return cellNearness(g, await depthOfSquare(squareRgb(fr, w, h, DEPTH_N)), DEPTH_N, DEPTH_N);
  };
  let tiers: Uint8Array | null = null;
  let done = 0;
  const emit = async (fr: Buffer, near: Float32Array) => {
    tiers = cellTiers(near, tiers);
    const out = Buffer.allocUnsafe(w * h * 3); // свой буфер на кадр: поток держит ссылку, пока не отдаст FFmpeg
    renderBlocks(fr, out, g, near, tiers);
    if (!enc.stdin.write(out)) await new Promise((r) => enc.stdin.once('drain', r));
    done++;
    j.onProgress?.(Math.min(0.99, done / total), tx('Собираю мир из блоков: кадр {0} из {1}', done, total));
  };

  let prev: Float32Array | null = null;
  let wait: Buffer[] = []; // кадры между расчётами глубины — ждут следующего расчёта
  try {
    await eachFrame({ src: j.src, ss: j.ss, dur: j.dur, fps: j.fps, vf: `scale=${w}:${h}`, w, h, pix: 'rgb24', signal: j.signal }, async (fr, i) => {
      if (i % every !== 0) { wait.push(fr); return; }
      const near = await nearOf(fr);
      if (prev) for (let k = 0; k < wait.length; k++) await emit(wait[k], mixNear(prev, near, (k + 1) / (wait.length + 1)));
      wait = [];
      await emit(fr, near);
      prev = near;
    });
    for (const fr of wait) await emit(fr, prev ?? cellNearness(g, null, 0, 0));
  } catch (e) {
    abort();
    throw e;
  }
  enc.stdin.end();
  await encDone;
  j.signal?.removeEventListener('abort', abort);
  const ms = Date.now() - t0;
  j.log?.('blocks', `${w}x${h}`, j.size, `${done} frames`, `${depthRuns} depth`, `${ms} ms`);
  return { frames: done, depthRuns, ms };
}
