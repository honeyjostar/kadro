// Нейросеть ритма Beat This! (JKU Linz, ISMIR 2024; MIT): по лог-мел спектрограмме — где доли и где сильные доли
// (начало такта). Здесь — чистые функции: спектрограмма ровно как у авторов, нарезка на окна и поправка нашей сетки.
// Темп остаётся от нашего детектора (он устойчив на всей песне), а нейросеть решает две вещи, где он ошибается:
// сдвиг сетки внутри доли и какая из четырёх долей — начало такта.

export const BN_SR = 22050;
export const BN_FPS = 50;
const N_FFT = 1024;
const HOP = 441;
const MELS = 128;
/** Окно нейросети, кадров (6 с) — экспорт ONNX рассчитан на столько; поля по краям окна не берём. */
export const BN_CHUNK = 300;
export const BN_BORDER = 6;

/** Стерео → моно средним арифметическим (как у авторов; «-ac 1» в ffmpeg громче в √2 раз и сдвигает доли). */
export function monoMean(interleaved: Float32Array, channels: number): Float32Array {
  if (channels <= 1) return interleaved;
  const n = Math.floor(interleaved.length / channels);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let c = 0; c < channels; c++) s += interleaved[i * channels + c]; out[i] = s / channels; }
  return out;
}

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1;
    for (; j & b; b >>= 1) j ^= b;
    j ^= b;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len; const wr = Math.cos(a); const wi = Math.sin(a); const h = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1; let ci = 0;
      for (let k = 0; k < h; k++) {
        const p = i + k; const q = p + h;
        const vr = re[q] * cr - im[q] * ci; const vi = re[q] * ci + im[q] * cr;
        re[q] = re[p] - vr; im[q] = im[p] - vi; re[p] += vr; im[p] += vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

/**
 * Лог-мел спектрограмма Beat This!: STFT 1024, шаг 441 (50 кадров в секунду), периодическое окно Ханна, отражение по
 * краям, модуль ÷ √1024, мел-фильтры torchaudio (fb — [513, 128] построчно), log1p(1000·x). Выход — T×128.
 */
export function logMel(x: Float32Array, fb: Float32Array): { data: Float32Array; frames: number } {
  const T = Math.floor(x.length / HOP) + 1;
  const out = new Float32Array(T * MELS);
  const win = new Float64Array(N_FFT);
  for (let n = 0; n < N_FFT; n++) win[n] = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / N_FFT);
  const re = new Float64Array(N_FFT); const im = new Float64Array(N_FFT);
  const last = x.length - 1;
  const at = (i: number) => { if (last <= 0) return 0; let k = i < 0 ? -i : i; if (k > last) k = 2 * last - k; return x[Math.min(last, Math.max(0, k))]; };
  const norm = 1 / Math.sqrt(N_FFT);
  for (let f = 0; f < T; f++) {
    const c = f * HOP - N_FFT / 2;
    for (let n = 0; n < N_FFT; n++) { re[n] = at(c + n) * win[n]; im[n] = 0; }
    fft(re, im);
    const o = f * MELS;
    for (let k = 0; k <= N_FFT / 2; k++) {
      const m = Math.hypot(re[k], im[k]) * norm;
      if (!m) continue;
      const row = k * MELS;
      for (let b = 0; b < MELS; b++) out[o + b] += m * fb[row + b];
    }
    for (let b = 0; b < MELS; b++) out[o + b] = Math.log1p(1000 * out[o + b]);
  }
  return { data: out, frames: T };
}

/** Начала окон (могут быть < 0 — там тишина): с полями BN_BORDER, последнее — вплотную к концу. */
export function chunkStarts(T: number, C = BN_CHUNK, B = BN_BORDER): number[] {
  const starts: number[] = [];
  for (let s = -B; s < T - B; s += C - 2 * B) starts.push(s);
  if (starts.length > 1 && starts[starts.length - 1] + C > T + B) starts[starts.length - 1] = T + B - C;
  return starts;
}

const sig = (v: number) => 1 / (1 + Math.exp(-v));

/** Значение активации в момент t (с): линейно между кадрами, за краями — очень «нет». */
function act(logits: ArrayLike<number>, t: number): number {
  const f = t * BN_FPS;
  const i = Math.floor(f);
  if (i < 0 || i >= logits.length - 1) return 0;
  return sig(logits[i] + (logits[i + 1] - logits[i]) * (f - i));
}

/**
 * Поправить нашу сетку долей по нейросети. beats — наши доли (ровный темп), beat/down — логиты нейросети (50 в секунду).
 * Сдвиг всей сетки внутри ±½ доли — если на сдвинутой сетке нейросеть заметно увереннее; начало такта — та из четырёх
 * долей, где нейросеть чаще видит сильную долю. Нейросеть не уверена — оставляем как было.
 */
export function refineGrid(beats: number[], beat: ArrayLike<number>, down: ArrayLike<number>, phase0: number): { beats: number[]; phase: number; shift: number; confident: boolean } {
  if (beats.length < 8) return { beats, phase: phase0, shift: 0, confident: false };
  const iv = beats.slice(1).map((b, i) => b - beats[i]).sort((a, b) => a - b);
  const period = iv[Math.floor(iv.length / 2)];
  const meanAt = (s: number) => beats.reduce((acc, b) => acc + act(beat, b + s), 0) / beats.length;
  const base = meanAt(0);
  let best = 0; let bestV = base;
  for (let s = -period / 2; s <= period / 2 + 1e-9; s += 0.01) {
    const v = meanAt(s);
    if (v > bestV) { bestV = v; best = s; }
  }
  // сдвиг — только если на новой сетке нейросеть уверена и это заметно лучше нашей
  const shift = bestV >= 0.5 && bestV - base >= 0.12 ? Math.round(best * 1000) / 1000 : 0;
  const grid = shift ? beats.map((b) => Math.round((b + shift) * 1000) / 1000).filter((b) => b >= 0) : beats;
  const dropped = beats.length - grid.length; // доли до нуля после сдвига назад
  const score = [0, 1, 2, 3].map((k) => {
    let s = 0; let n = 0;
    for (let i = k; i < grid.length; i += 4) { s += act(down, grid[i]); n++; }
    return n ? s / n : 0;
  });
  const order = [...score.keys()].sort((a, b) => score[b] - score[a]);
  const confident = score[order[0]] >= 0.35 && score[order[0]] - score[order[1]] >= 0.15;
  const phase = confident ? order[0] : ((phase0 - dropped) % 4 + 4) % 4;
  return { beats: grid, phase, shift, confident: confident || shift !== 0 };
}
