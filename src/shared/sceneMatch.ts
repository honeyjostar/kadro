import { HL_H, HL_W, SIG_N, type FrameStat, type Highlights } from './autoEdit';

// Направление движения и карта контуров 4×4. Никаких пикселей исходника в проект не записываем.
const STRIDE = 2 + SIG_N;
export function collectSceneFeatures(g: Float32Array, stat: FrameStat, out: number[]) {
  // При вспышке или смене плана даже лучший сдвиг почти не объясняет разницу.
  const confidence = stat.m > 0.6 ? Math.min(1, Math.max(0, (1 - (stat.r ?? stat.m) / stat.m) * 2)) : 0;
  out.push(Math.round(10 * (stat.vx ?? 0) * confidence), Math.round(10 * (stat.vy ?? 0) * confidence));
  const map = new Float32Array(SIG_N);
  for (let y = 1; y < HL_H - 1; y++) for (let x = 1; x < HL_W - 1; x++) {
    const i = y * HL_W + x;
    const gradient = Math.abs(g[i + 1] - g[i - 1]) + Math.abs(g[i + HL_W] - g[i - HL_W]);
    map[Math.floor(4 * y / HL_H) * 4 + Math.floor(4 * x / HL_W)] += Math.min(120, gradient);
  }
  for (const cell of map) out.push(Math.round(cell / 100));
}

export interface SceneEdge {
  x: number; y: number;
  rgb: number[];
  layout: number[];
  contours: number[];
}
export type MatchReason = 'motion' | 'contours' | 'composition' | 'color' | 'different';
export interface CutMatch { score: number; reason: MatchReason }

export function hasSceneIndex(hl: Highlights) {
  const count = hl.score.length;
  return count > 0 && hl.step > 0 && hl.sig?.length === count * SIG_N &&
    hl.rgb?.length === count * 3 && hl.edges?.length === count * STRIDE;
}

// Берём середину существующего перехода. У жёсткой склейки — ближайший
// отсчёт внутри плана. Вектор движения никогда не берём из предыдущего плана.
export function sceneEdge(hl: Highlights, start: number, end: number, speed: number, atEnd: boolean, overlap: number): SceneEdge {
  const time = atEnd ? end - overlap * speed / 2 : start + overlap * speed / 2;
  const last = hl.score.length - 1;
  const from = Math.min(last, Math.max(0, Math.floor(start / hl.step)));
  const to = Math.max(from, Math.min(last, Math.ceil(end / hl.step - 1e-7) - 1));
  const i = Math.max(from, Math.min(to, Math.floor(time / hl.step)));
  const vec = atEnd ? i : i + 1;
  const edges = hl.edges!;
  const scale = vec > from && vec <= to ? speed / (10 * hl.step) : 0;
  return {
    x: scale ? edges[vec * STRIDE] * scale / HL_W : 0,
    y: scale ? edges[vec * STRIDE + 1] * scale / HL_H : 0,
    rgb: hl.rgb!.slice(i * 3, i * 3 + 3),
    layout: hl.sig!.slice(i * SIG_N, (i + 1) * SIG_N),
    contours: edges.slice(i * STRIDE + 2, (i + 1) * STRIDE),
  };
}

// Композицию сравниваем по относительной яркости, контуры по распределению
// границ внутри кадра. Плавный переход из дня в ночь всё ещё может совпасть по форме.
function similarity(a: number[], b: number[], centered: boolean) {
  const mean = (v: number[]) => centered ? v.reduce((s, x) => s + x, 0) / v.length : 0;
  const ma = mean(a), mb = mean(b);
  let aa = 0, ab = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] - ma, y = b[i] - mb;
    aa += x * x; ab += x * y; bb += y * y;
  }
  if (Math.min(aa, bb) < 16) return null;
  return Math.max(0, Math.min(1, ab / Math.sqrt(aa * bb)));
}

export function matchCut(a: SceneEdge, b: SceneEdge): CutMatch {
  const colorDelta = Math.hypot(...a.rgb.map((v, i) => v - b.rgb[i]));
  const color = Math.exp(-colorDelta / 125);
  const layout = similarity(a.layout, b.layout, true);
  const contours = similarity(a.contours, b.contours, false);
  const va = Math.hypot(a.x, a.y), vb = Math.hypot(b.x, b.y);
  const motion = Math.max(va, vb) < 0.024 ? null
    : Math.max(0, 1 - Math.hypot(a.x - b.x, a.y - b.y) / Math.max(va, vb));
  let sum = 0, weight = 0, best = 0.56;
  let reason: MatchReason = 'different';
  const measure = (value: number | null, importance: number, label: MatchReason) => {
    if (value == null) return;
    weight += importance; sum += importance * value;
    if (value > best) { best = value; reason = label; }
  };
  measure(motion, 4, 'motion');
  measure(layout, 3, 'composition');
  measure(contours, 2, 'contours');
  measure(color, 2, 'color');
  return { score: sum / weight, reason };
}

/** Слабейший стык важнее небольшой разницы в качестве съёмки. */
export function bridgeScore(left: number, right: number, quality: number) {
  return 0.46 * Math.min(left, right) + 0.21 * (left + right) + 0.12 * quality;
}
