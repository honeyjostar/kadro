// Выделение объекта на видео: SAM 2.1 tiny (Meta, Apache-2.0; ONNX из onnx-community, ~155 МБ, скачивается один
// раз). Кодировщик смотрит на кадр 1024 × 1024 (≈1 с на процессоре, доли секунды на видеокарте), декодер по точке
// или рамке выдаёт маску за ~0,1 с — поэтому под курсором объект подсвечивается сразу, без задержек.
// Слежение: маска кадра → рамка и точка для следующего (со сдвигом по скорости), вперёд и назад от выбранного
// кадра. Готовый объект — WebM VP9 с прозрачностью, как у удаления фона.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { tx } from '../../shared/i18n';
import { blendMasks, cleanMask, histSim, MASK_N, maskHist, maskIou, maskStats, negativePoint, objectAlpha, pickMask, probFromLogits, promptFor, segFps, shiftMask, velocity, type FBox, type MaskStats, type ObjPoint } from '../../shared/segment';
import { ffmpegPath, modelsDir } from '../bins';
import { fetchToFile, netReason, sha256File } from './download';
import { processSize } from './matting';

const REV = 'b9034919d2d898944252ac8984061e0efa48ed21';
const BASE = `https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/resolve/${REV}/onnx`;
export const SEG_FILES = [
  { file: 'vision_encoder.onnx', size: 354238, sha256: '4f30aacd3aaefbca81a0b7fe4c1fc96345570ea0a6f80ced599493d1b3be2e8c' },
  { file: 'vision_encoder.onnx_data', size: 134084864, sha256: 'e83df9866a5afe68ea7f0f721f18f65137fc3acbf0da1c74e946d363e09c69cc' },
  { file: 'prompt_encoder_mask_decoder.onnx', size: 213114, sha256: '874414704c5d686db7d206a35f6e15d26563d50c8c4468fccc6739bd7e491dcf' },
  { file: 'prompt_encoder_mask_decoder.onnx_data', size: 20958208, sha256: 'e9874d900dd4134ed60eab1e97910327c2419e0b2954485d8fd6e7f1a1470f47' },
];
export const SEG_MB = Math.round(SEG_FILES.reduce((s, f) => s + f.size, 0) / 1e6);
const segDir = () => path.join(modelsDir(), 'sam2.1-tiny');
export const segReady = (): boolean => SEG_FILES.every((f) => { try { return fs.statSync(path.join(segDir(), f.file)).size === f.size; } catch { return false; } });

export async function downloadSeg(onProgress: (p: number) => void, signal?: AbortSignal): Promise<void> {
  if (segReady()) return;
  const total = SEG_FILES.reduce((s, f) => s + f.size, 0);
  let done = 0;
  for (const f of SEG_FILES) {
    const dest = path.join(segDir(), f.file);
    try { if (fs.statSync(dest).size === f.size) { done += f.size; continue; } } catch { /* нет */ }
    const tmp = `${dest}.dl`;
    try {
      await fetchToFile(`${BASE}/${f.file}`, tmp, { size: f.size, signal, onBytes: (got) => onProgress(Math.min(0.999, (done + got) / total)) });
    } catch (e) {
      if (signal?.aborted) throw new Error(tx('Отменено'));
      throw new Error(tx('Нейросеть выделения не скачалась: {0}', netReason(e)));
    }
    if ((await sha256File(tmp)) !== f.sha256) { fs.rmSync(tmp, { force: true }); throw new Error(tx('Нейросеть выделения скачалась с ошибкой — попробуй ещё раз')); }
    fs.renameSync(tmp, dest);
    done += f.size;
  }
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const ort = require('onnxruntime-node');
let sessions: { enc: any; dec: any; gpu: boolean } | null = null;
let opening: Promise<{ enc: any; dec: any; gpu: boolean }> | null = null;

async function getSessions(): Promise<{ enc: any; dec: any; gpu: boolean }> {
  if (sessions) return sessions;
  opening ??= (async () => {
    const tries: string[][] = process.platform === 'win32' && !process.env.KADRO_SEG_CPU ? [['dml'], ['cpu']] : [['cpu']];
    let last: unknown;
    for (const eps of tries) {
      const gpu = eps[0] === 'dml';
      // без «арены» памяти: она растёт кусками всё крупнее, и на втором кадре Electron отказывает в огромном куске
      // (служебный процесс падает). DirectML: без параллельных запусков и без шаблонов памяти
      const o = { executionProviders: eps, intraOpNumThreads: Math.max(1, os.cpus().length - 1), graphOptimizationLevel: 'all', enableCpuMemArena: false,
        ...(gpu ? { enableMemPattern: false, executionMode: 'sequential' } : {}) };
      try {
        const enc = await ort.InferenceSession.create(path.join(segDir(), 'vision_encoder.onnx'), o);
        const dec = await ort.InferenceSession.create(path.join(segDir(), 'prompt_encoder_mask_decoder.onnx'), o);
        sessions = { enc, dec, gpu };
        console.log(`segment: ${gpu ? 'DirectML' : 'CPU'}`);
        return sessions;
      } catch (e) { last = e; }
    }
    opening = null;
    throw last;
  })();
  return opening;
}

// запуски нейросети — по одному (видеокарта не любит параллельные), подсказки под курсором встают в ту же очередь
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(f: () => Promise<T>): Promise<T> {
  const r = chain.then(f, f);
  chain = r.catch(() => undefined);
  return r;
}

const N = 1024;
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
type Emb = Record<string, any>;

/** Кадр 1024 × 1024 RGB → признаки кадра (три тензора). */
async function embed(rgb: Uint8Array): Promise<Emb> {
  const s = await getSessions();
  const x = new Float32Array(3 * N * N);
  for (let i = 0; i < N * N; i++) for (let c = 0; c < 3; c++) x[c * N * N + i] = (rgb[i * 3 + c] / 255 - MEAN[c]) / STD[c];
  return serial(() => s.enc.run({ pixel_values: new ort.Tensor('float32', x, [1, 3, N, N]) }));
}

/** Три маски-кандидата по точкам и/или рамке (доли кадра). */
async function decode(emb: Emb, points: ObjPoint[], box?: FBox | null): Promise<{ masks: Uint8Array[]; scores: number[]; present: number }> {
  const s = await getSessions();
  const pts = points.length ? points : [{ x: 0, y: 0, label: 0 as const }];
  const feeds: Record<string, any> = {
    input_points: new ort.Tensor('float32', Float32Array.from(pts.flatMap((p) => [p.x * N, p.y * N])), [1, 1, pts.length, 2]),
    // без точек — одна «пустая» (метка −1 — не учитывается)
    input_labels: new ort.Tensor('int64', BigInt64Array.from(points.length ? pts.map((p) => BigInt(p.label)) : [-1n]), [1, 1, pts.length]),
    input_boxes: box ? new ort.Tensor('float32', Float32Array.from([box.x0 * N, box.y0 * N, box.x1 * N, box.y1 * N]), [1, 1, 4]) : new ort.Tensor('float32', new Float32Array(0), [1, 0, 4]),
    'image_embeddings.0': emb['image_embeddings.0'], 'image_embeddings.1': emb['image_embeddings.1'], 'image_embeddings.2': emb['image_embeddings.2'],
  };
  const r = await serial(() => s.dec.run(feeds)) as Emb;
  const dims = r.pred_masks.dims as number[];
  const k = dims[2], h = dims[3], w = dims[4];
  if (h !== MASK_N || w !== MASK_N) throw new Error(`mask ${w}x${h}`);
  const data = r.pred_masks.data as Float32Array;
  const masks = Array.from({ length: k }, (_, i) => cleanMask(probFromLogits(data, MASK_N, i * h * w)));
  return { masks, scores: Array.from(r.iou_scores.data as Float32Array).slice(0, k), present: (r.object_score_logits.data as Float32Array)[0] };
}

function ffBytes(args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath(), ['-v', 'error', ...args], { windowsHide: true });
    const out: Buffer[] = [];
    let err = '';
    p.stdout.on('data', (d: Buffer) => out.push(d));
    p.stderr.on('data', (d: Buffer) => { err += d.toString(); });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(err.trim() || `ffmpeg ${code}`))));
  });
}

// ---------- под курсором: кадр один раз, потом маска на каждую точку ----------
const frames = new Map<string, Emb>();

/** Признаки кадра at (сек файла) — запоминаются под key (держим два последних кадра). */
export async function segFrame(key: string, src: string, at: number): Promise<void> {
  if (frames.has(key)) return;
  const rgb = await ffBytes(['-ss', String(Math.max(0, at)), '-i', src, '-frames:v', '1', '-vf', `scale=${N}:${N}:flags=bicubic`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  if (rgb.length < N * N * 3) throw new Error(tx('Не удалось прочитать кадр'));
  const emb = await embed(rgb);
  frames.set(key, emb);
  while (frames.size > 2) frames.delete(frames.keys().next().value as string);
}

/** Маска объекта под точками на запомненном кадре. level — часть / побольше / целиком (по размеру). */
export async function segPoint(key: string, points: ObjPoint[], level?: number | null): Promise<{ mask: Uint8Array; score: number; levels: number; present: boolean } | null> {
  const emb = frames.get(key);
  if (!emb) return null;
  const r = await decode(emb, points);
  const i = pickMask(r.masks, r.scores, null, level);
  return { mask: r.masks[i], score: r.scores[i], levels: r.masks.length, present: r.present > 0 };
}

// ---------- слежение по клипу ----------
export interface ObjectCutJob {
  src: string; ss: number; dur: number; fps: number; width: number; height: number; out: string;
  /** выбранный кадр (сек файла) и точки на нём */
  at: number; points: ObjPoint[]; level?: number | null;
  onProgress?: (p: number, stage?: string) => void; signal?: AbortSignal;
}

/** Кадры [from, from + count) сетки fps от ss, 1024 × 1024 — по одному, с обратным давлением. */
async function eachFrame(src: string, ss: number, fps: number, from: number, count: number, fn: (rgb: Buffer, i: number) => Promise<void>, signal?: AbortSignal, size = `${N}:${N}`): Promise<number> {
  const [w, h] = size.split(':').map(Number);
  const bytes = w * h * 3;
  const dec = spawn(ffmpegPath(), ['-v', 'error', '-ss', String(ss + from / fps), '-t', String((count + 0.5) / fps), '-i', src,
    '-vf', `fps=${fps},scale=${w}:${h}:flags=bicubic`, '-frames:v', String(count), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { windowsHide: true });
  const abort = () => dec.kill('SIGKILL');
  signal?.addEventListener('abort', abort, { once: true });
  let n = 0;
  let pending: Buffer = Buffer.alloc(0);
  await new Promise<void>((resolve, reject) => {
    let busy = Promise.resolve();
    dec.stdout.on('data', (d: Buffer) => {
      pending = pending.length ? Buffer.concat([pending, d]) : d;
      const fr: Buffer[] = [];
      while (pending.length >= bytes) { fr.push(Buffer.from(pending.subarray(0, bytes))); pending = pending.subarray(bytes); }
      if (!fr.length) return;
      dec.stdout.pause();
      busy = busy.then(async () => { for (const f of fr) { if (n < count) await fn(f, from + n); n++; } }).then(() => { dec.stdout.resume(); }, (e) => { abort(); reject(e); });
    });
    dec.on('close', () => busy.then(() => (signal?.aborted ? reject(new Error(tx('Отменено'))) : resolve()), reject));
    dec.on('error', reject);
  });
  signal?.removeEventListener('abort', abort);
  return n;
}

/**
 * Объект по всему фрагменту [ss, ss + dur]: маски на сетке segFps (вперёд и назад от выбранного кадра), затем
 * прозрачное видео в размере обработки (≤ 1280) с частотой исходника: цвет кадра, альфа — маска объекта. Возвращает, на какой доле кадров объект найден.
 */
export async function objectCut(j: ObjectCutJob): Promise<{ found: number; gpu: boolean }> {
  const s = await getSessions();
  const F = segFps(j.fps, s.gpu);
  const total = Math.max(1, Math.round(j.dur * F));
  const k0 = Math.max(0, Math.min(total - 1, Math.round((j.at - j.ss) * F)));
  const masks: (Uint8Array | null)[] = new Array(total).fill(null);
  let done = 0;
  const tick = () => { done++; j.onProgress?.(Math.min(0.85, 0.02 + 0.83 * (done / total)), tx('Слежу за объектом')); };

  // выбранный кадр — по точкам человека
  let first: Uint8Array | null = null;
  let firstHist: Float32Array | null = null;
  await eachFrame(j.src, j.ss, F, k0, 1, async (rgb) => {
    const emb = await embed(rgb);
    const r = await decode(emb, j.points);
    first = r.masks[pickMask(r.masks, r.scores, null, j.level)];
    firstHist = maskHist(rgb, N, first);
  }, j.signal);
  if (!first || !maskStats(first)) throw new Error(tx('На этом кадре объект не нашёлся — кликни точнее'));
  masks[k0] = first;
  tick();

  /**
   * Шаг слежения. Подсказка — последняя найденная маска там, где объект должен быть по скорости. Ответ нейросети
   * принимается, только если он похож на объект: размер, цвета и место. Объект закрыли или он вышел из кадра —
   * маска пустая, а рамка едет дальше с той же скоростью (до 2 с), пока объект не вернётся.
   */
  interface Track {
    /** последняя маска объекта целиком (не закрытого) и её место; сколько кадров назад */
    full: Uint8Array; st: MaskStats; ago: number;
    vx: number; vy: number; nv: number; lost: number; area: number; ref: Float32Array;
  }
  const empty0 = new Uint8Array(MASK_N * MASK_N);
  const follow = async (rgb: Buffer, i: number, s: Track) => {
    const emb = await embed(rgb);
    const k = s.ago + 1;
    const dx = s.vx * k, dy = s.vy * k;
    const exp = shiftMask(s.full, dx, dy);
    const pr = promptFor(s.st, dx, dy);
    const neg = s.lost ? null : negativePoint(s.full, pr.box, dx, dy);
    // потерян — пробуем ещё и шире: рамка побольше и одна точка там, где он должен быть
    const tries: { pts: ObjPoint[]; box: FBox | null }[] = [{ pts: [{ ...pr.point, label: 1 }, ...(neg ? [{ ...neg, label: 0 as const }] : [])], box: pr.box }];
    if (s.lost) {
      // чем дольше потерян, тем шире ищем: чуть впереди и чуть позади того места, где он должен быть
      const c = (v: number) => Math.max(0, Math.min(1, v));
      const grow = Math.min(2, 0.3 + 0.15 * s.lost);
      for (const f of [0, 0.5, -0.4]) {
        const ox = s.vx * k * f, oy = s.vy * k * f;
        const b = pr.box, w = b.x1 - b.x0, h = b.y1 - b.y0;
        tries.push({ pts: [{ x: c(pr.point.x + ox), y: c(pr.point.y + oy), label: 1 }],
          box: { x0: c(b.x0 + ox - w * grow / 2), y0: c(b.y0 + oy - h * grow / 2), x1: c(b.x1 + ox + w * grow / 2), y1: c(b.y1 + oy + h * grow / 2) } });
      }
      tries.push({ pts: [{ x: c(s.st.cx + dx), y: c(s.st.cy + dy), label: 1 }], box: null });
    }
    let best: { m: Uint8Array; st: MaskStats; sim: number; ok: boolean; partial: boolean; score: number; iou: number } | null = null;
    for (const t of tries) {
      const r = await decode(emb, t.pts, t.box);
      const mi = pickMask(r.masks, r.scores, exp);
      const m = r.masks[mi];
      const st = maskStats(m);
      if (!st || r.present <= 0) continue;
      const sim = histSim(maskHist(rgb, N, m), s.ref);
      const iou = maskIou(m, exp);
      const score = r.scores[mi];
      // целиком — не меньше 70 % обычного размера; долго «закрыт», а размер ровный — значит, просто стал меньше
      const sized = st.area < s.area * 2.5 && (st.area > s.area * 0.7 || (s.ago > F * 0.5 && st.area > s.area * 0.35));
      // объект целиком — похож размером, цветом и местом; закрытый частично — маленький, но тех же цветов и там же
      const whole = sized && sim >= 0.72 && (iou >= 0.15 || score >= 0.85);
      const part = !sized && st.area >= s.area * 0.04 && st.area < s.area && sim >= 0.8 && score >= 0.75 && iou >= 0.08;
      const cand = { m, st, sim, ok: whole || part, partial: !whole && part, score, iou };
      if (!best || (cand.ok && (!best.ok || cand.sim > best.sim))) best = cand;
      if (whole) break;
    }
    if (process.env.KADRO_SEG_DEBUG) console.log(`seg ${i} ${best?.ok ? (best.partial ? 'part' : 'ok  ') : 'LOST'} area ${((best?.st.area ?? 0) * 100).toFixed(2)}% score ${(best?.score ?? 0).toFixed(2)} iouExp ${(best?.iou ?? 0).toFixed(2)} colors ${(best?.sim ?? 0).toFixed(2)}${neg ? ' neg' : ''} at ${pr.point.x.toFixed(3)},${pr.point.y.toFixed(3)} v ${s.vx.toFixed(4)}`);
    if (!best?.ok) {
      masks[i] = empty0;
      s.lost++; s.ago++;
      if (s.lost > F * 2) { s.vx = 0; s.vy = 0; }
      return;
    }
    masks[i] = best.m;
    s.lost = 0;
    const h = maskHist(rgb, N, best.m);
    for (let q = 0; q < 64; q++) s.ref[q] = 0.92 * s.ref[q] + 0.08 * h[q];
    if (best.partial) { s.ago++; return; } // закрыт частично: место и скорость — по последнему целому
    const v = velocity(s.st, best.st, k);
    // первая оценка — как есть, дальше сглаживаем (после потери — заново)
    const w0 = s.nv && k === 1 ? 0.5 : 1;
    s.vx = (1 - w0) * s.vx + w0 * v.vx;
    s.vy = (1 - w0) * s.vy + w0 * v.vy;
    s.nv++;
    s.full = best.m; s.st = best.st; s.ago = 0;
    s.area = 0.8 * s.area + 0.2 * best.st.area;
  };
  const start = (): Track => { const st = maskStats(first!)!; return { full: first!, st, ago: 0, vx: 0, vy: 0, nv: 0, lost: 0, area: st.area, ref: firstHist!.slice() }; };

  // вперёд
  if (k0 + 1 < total) {
    const s = start();
    await eachFrame(j.src, j.ss, F, k0 + 1, total - k0 - 1, async (rgb, i) => { await follow(rgb, i, s); tick(); }, j.signal);
  }
  // назад — кусками (кадры куска в памяти, идём от конца к началу)
  if (k0 > 0) {
    const s = start();
    const CH = 16;
    for (let end = k0; end > 0; end -= CH) {
      const from = Math.max(0, end - CH);
      const buf: Buffer[] = [];
      await eachFrame(j.src, j.ss, F, from, end - from, async (rgb) => { buf.push(rgb); }, j.signal);
      for (let q = buf.length - 1; q >= 0; q--) { await follow(buf[q], from + q, s); tick(); }
    }
  }
  const got = masks.filter((m) => m && maskStats(m)).length / total;

  // прозрачное видео: частота исходника, маски между кадрами нейросети — плавно
  const { w: W, h: H } = processSize(j.width, j.height);
  const fo = Math.max(1, Math.min(60, Math.round(j.fps * 1000) / 1000));
  const outFrames = Math.max(1, Math.round(j.dur * fo));
  const enc = spawn(ffmpegPath(), ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(fo), '-i', '-',
    '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '24', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1',
    '-auto-alt-ref', '0', '-metadata:s:v:0', 'alpha_mode=1', j.out], { windowsHide: true });
  let encErr = '';
  enc.stderr.on('data', (d: Buffer) => { encErr += d.toString(); });
  const encDone = new Promise<void>((res, rej) => enc.on('close', (c) => (c === 0 ? res() : rej(new Error(tx('Кодирование прозрачного видео не удалось: {0}', encErr.slice(-500)))))));
  enc.stdin.on('error', () => undefined);
  const killEnc = () => enc.kill('SIGKILL');
  j.signal?.addEventListener('abort', killEnc, { once: true });
  const empty = new Uint8Array(MASK_N * MASK_N);
  let written = 0;
  await eachFrame(j.src, j.ss, fo, 0, outFrames, async (rgb, i) => {
    const sf = Math.min(total - 1, (i / fo) * F);
    const a = Math.floor(sf), b = Math.min(total - 1, a + 1);
    const m = blendMasks(masks[a] ?? empty, masks[b] ?? empty, sf - a);
    const alpha = objectAlpha(m, W, H);
    const out = Buffer.allocUnsafe(W * H * 4);
    for (let p = 0; p < W * H; p++) {
      out[p * 4] = rgb[p * 3]; out[p * 4 + 1] = rgb[p * 3 + 1]; out[p * 4 + 2] = rgb[p * 3 + 2];
      const v = alpha[p];
      out[p * 4 + 3] = v < 0.02 ? 0 : v > 0.98 ? 255 : Math.round(v * 255);
    }
    if (!enc.stdin.write(out)) await new Promise<void>((r) => enc.stdin.once('drain', () => r()));
    written++;
    j.onProgress?.(0.85 + 0.14 * (written / outFrames), tx('Собираю объект'));
  }, j.signal, `${W}:${H}`);
  enc.stdin.end();
  await encDone;
  j.signal?.removeEventListener('abort', killEnc);
  if (j.signal?.aborted) throw new Error(tx('Отменено'));
  if (!written) throw new Error(tx('Не удалось прочитать видео'));
  return { found: got, gpu: s.gpu };
}
