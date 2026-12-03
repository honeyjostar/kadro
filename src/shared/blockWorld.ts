// «Блочный мир»: видео собирается из кубиков. Нейросеть глубины говорит, что близко, — там блоки крупнее, вдали
// мельче; у каждого блока светлые верхняя и левая грани, тёмные нижняя и правая, мелкая «текстура» и лёгкая дымка
// вдали. Здесь — чистые функции над сырыми кадрами RGB (без Electron и сети): сетка, ярусы, отрисовка.
//
// Сетка привязана к кадру и не плывёт: клетка 4×4 мелких блока либо целый крупный блок, либо четыре средних, либо
// шестнадцать мелких — без щелей. Ярус клетки меняется с запасом (гистерезис), чтобы блоки не мигали.

export type BlockSize = 'small' | 'medium' | 'large';
export const BLOCK_SIZES: BlockSize[] = ['small', 'medium', 'large'];

/** Мелкий блок в точках кадра: доля высоты кадра (крупный блок вблизи — вчетверо больше). */
const SHARE: Record<BlockSize, number> = { small: 1 / 108, medium: 1 / 72, large: 1 / 48 };

export interface BlockGrid { w: number; h: number; b: number; cell: number; cols: number; rows: number }

export function blockGrid(w: number, h: number, size: BlockSize): BlockGrid {
  const b = Math.max(2, Math.round(Math.min(w, h) * SHARE[size]));
  const cell = b * 4;
  return { w, h, b, cell, cols: Math.ceil(w / cell), rows: Math.ceil(h / cell) };
}

/** Пороги близости (0 — далеко, 1 — близко) для ярусов: 0 — мелкие, 1 — средние, 2 — крупные. */
const T1 = 0.42, T2 = 0.7, HYST = 0.06;

/** Ярус клетки по близости с учётом прошлого яруса (prev < 0 — прошлого нет). */
export function tierOf(near: number, prev: number): number {
  let t = near >= T2 ? 2 : near >= T1 ? 1 : 0;
  if (prev >= 0 && t !== prev) {
    // меняем ярус, только если близость ушла за порог с запасом
    const edge = Math.max(t, prev) === 2 ? T2 : T1;
    if (Math.abs(near - edge) < HYST && Math.abs(t - prev) === 1) t = prev;
  }
  return t;
}

/**
 * Близость каждой клетки по карте глубины (dw × dh, 0…255, больше — ближе), растянутой на кадр. Среднее по 3×3
 * точкам внутри клетки. Без карты — все клетки «средние по дальности» (0.5).
 */
export function cellNearness(g: BlockGrid, depth: Uint8Array | null, dw: number, dh: number): Float32Array {
  const out = new Float32Array(g.cols * g.rows);
  if (!depth) { out.fill(0.5); return out; }
  for (let r = 0; r < g.rows; r++) {
    for (let c = 0; c < g.cols; c++) {
      const x0 = c * g.cell, y0 = r * g.cell;
      const x1 = Math.min(g.w, x0 + g.cell), y1 = Math.min(g.h, y0 + g.cell);
      let s = 0;
      for (let j = 0; j < 3; j++) {
        for (let i = 0; i < 3; i++) {
          const x = x0 + ((i + 0.5) / 3) * (x1 - x0), y = y0 + ((j + 0.5) / 3) * (y1 - y0);
          const dx = Math.min(dw - 1, Math.floor((x / g.w) * dw)), dy = Math.min(dh - 1, Math.floor((y / g.h) * dh));
          s += depth[dy * dw + dx];
        }
      }
      out[r * g.cols + c] = s / 9 / 255;
    }
  }
  return out;
}

/** Ярусы всех клеток; prev — ярусы прошлого кадра (или null). */
export function cellTiers(near: Float32Array, prev: Uint8Array | null): Uint8Array {
  const t = new Uint8Array(near.length);
  for (let i = 0; i < near.length; i++) t[i] = tierOf(near[i], prev ? prev[i] : -1);
  return t;
}

/** Стабильный «шум» −1…1 по целым координатам (текстура блока не мигает от кадра к кадру). */
export function hash2(x: number, y: number, z: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

/** Цвет блока чуть «зернистее» — палитра из 16 ступеней на канал, как у пиксельных текстур. */
const STEP = 16;
/** Ступень палитры с «дизерингом» по блоку: плавный градиент (небо) не режется на полосы, а рассыпается на блоки. */
const post = (v: number, d: number) => Math.max(0, Math.min(255, Math.round(v / STEP + d * 0.3) * STEP));

/** Дымка вдали — как воздух на горизонте: дальние мелкие блоки чуть бледнее (без осветления — тёмные сцены не сереют). */
const HAZE_K = 0.35;

/**
 * Нарисовать кадр из блоков. src и out — RGB w × h (могут не совпадать). near — близость клеток (cellNearness),
 * tiers — их ярусы (cellTiers).
 */
export function renderBlocks(src: Uint8Array, out: Uint8Array, g: BlockGrid, near: Float32Array, tiers: Uint8Array): void {
  const { w, h } = g;
  for (let r = 0; r < g.rows; r++) {
    for (let c = 0; c < g.cols; c++) {
      const ci = r * g.cols + c;
      const tier = tiers[ci];
      const s = g.b << tier; // сторона блока этого яруса
      const per = g.cell / s;
      const haze = (1 - near[ci]) * HAZE_K * (tier === 0 ? 1 : tier === 1 ? 0.5 : 0);
      for (let by = 0; by < per; by++) {
        for (let bx = 0; bx < per; bx++) {
          const x0 = c * g.cell + bx * s, y0 = r * g.cell + by * s;
          if (x0 >= w || y0 >= h) continue;
          const x1 = Math.min(w, x0 + s), y1 = Math.min(h, y0 + s);
          // средний цвет блока
          let sr = 0, sg = 0, sb = 0, n = 0;
          const step = s >= 12 ? 2 : 1;
          for (let y = y0; y < y1; y += step) {
            let k = (y * w + x0) * 3;
            for (let x = x0; x < x1; x += step, k += 3 * step) { sr += src[k]; sg += src[k + 1]; sb += src[k + 2]; n++; }
          }
          let cr = sr / n, cg = sg / n, cb = sb / n;
          const luma = 0.299 * cr + 0.587 * cg + 0.114 * cb;
          cr += (luma - cr) * haze; cg += (luma - cg) * haze; cb += (luma - cb) * haze;
          // мировые координаты блока его яруса — для текстуры и дизеринга
          const gx = (x0 / s) | 0, gy = (y0 / s) | 0;
          const dz = hash2(gx, gy, 7 + tier);
          cr = post(cr, dz); cg = post(cg, dz); cb = post(cb, dz);
          const e = Math.max(1, Math.round(s / 9)); // ширина грани
          const tex = Math.max(1, Math.floor(s / 8)); // 8×8 «текселей» на блок
          const texK = s >= 10 ? 0.1 : s >= 6 ? 0.06 : 0;
          for (let y = y0; y < y1; y++) {
            const v = y - y0;
            let k = (y * w + x0) * 3;
            for (let x = x0; x < x1; x++, k += 3) {
              const u = x - x0;
              let f = 1 + texK * hash2(gx * 8 + ((u / tex) | 0), gy * 8 + ((v / tex) | 0), tier);
              if (u >= s - e || v >= s - e) f *= 0.7; // нижняя и правая грани в тени
              else if (u < e || v < e) f *= 1.2; // верхняя и левая на свету
              out[k] = Math.min(255, cr * f);
              out[k + 1] = Math.min(255, cg * f);
              out[k + 2] = Math.min(255, cb * f);
            }
          }
        }
      }
    }
  }
}

/** Ровно сколько кадров между расчётами глубины: ~3 раза в секунду (нейросеть — самое медленное). */
export const depthEvery = (fps: number): number => Math.max(1, Math.round(fps / 3));

/** Сглаженная близость между двумя расчётами глубины: a → b, k = 0…1. */
export function mixNear(a: Float32Array, b: Float32Array, k: number): Float32Array {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] + (b[i] - a[i]) * k;
  return out;
}

/** Рабочий размер: как у видео, но не больше 1080 по короткой стороне; чётные стороны (для H.264). */
export function blockWorkSize(width: number, height: number): { w: number; h: number } {
  const k = Math.min(1, 1080 / Math.max(1, Math.min(width, height)));
  const even = (v: number) => Math.max(2, Math.round((v * k) / 2) * 2);
  return { w: even(width), h: even(height) };
}

/** Сжать RGB-кадр до n × n (по ближайшей точке) — вход нейросети глубины. */
export function squareRgb(src: Uint8Array, w: number, h: number, n: number): Uint8Array {
  const out = new Uint8Array(n * n * 3);
  for (let y = 0; y < n; y++) {
    const sy = Math.min(h - 1, Math.floor(((y + 0.5) / n) * h));
    for (let x = 0; x < n; x++) {
      const sx = Math.min(w - 1, Math.floor(((x + 0.5) / n) * w));
      const s = (sy * w + sx) * 3, d = (y * n + x) * 3;
      out[d] = src[s]; out[d + 1] = src[s + 1]; out[d + 2] = src[s + 2];
    }
  }
  return out;
}
