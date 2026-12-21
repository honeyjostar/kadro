// «Что в кадре» для автомонтажа. Модель CLIP сравнивает кадр с короткими описаниями: интересное (экшен, лицо крупно,
// драка, взрыв, красивый план) против мусора (чёрный экран, титры, заставка с текстом, логотип, интерфейс программы,
// смаз). Здесь — чистые функции: вероятности по сходству и поправка оценок разбора видео.
import type { Highlights } from './autoEdit';
import type { Det } from './blur';

/** Описания и их векторы (посчитаны заранее текстовой частью той же модели — в программе её нет). */
export interface ClipPrompts { model: string; scale: number; pos: string[]; neg: string[]; vec: number[][] }
/** Момент i·step. Оценки по темам доступны при разборе CLIP, координаты — при разборе лиц. */
export interface Meaning {
  step: number;
  v: number[];
  action?: number[];
  people?: number[];
  scenic?: number[];
  /** Крупность лица и центр в долях кадра после поворота. При face = 0 центр не используется. */
  face?: number[];
  cx?: number[];
  cy?: number[];
}

/**
 * Выход YOLOv8 [1, 5, n] (cx, cy, w, h, уверенность) → рамки в тех же координатах, что у YuNet.
 */
export function yoloFaces(out: ArrayLike<number>, n: number, minConf: number): Det[] {
  const dets: Det[] = [];
  for (let i = 0; i < n; i++) {
    const score = out[4 * n + i];
    if (score >= minConf) dets.push({ x: out[i], y: out[n + i], w: out[2 * n + i], h: out[3 * n + i], score });
  }
  return dets;
}
export function yoloFaceShare(out: ArrayLike<number>, n: number, short: number, minConf: number): number {
  const area = yoloFaces(out, n, minConf).reduce((max, d) => Math.max(max, d.w * d.h), 0);
  return Math.sqrt(area) / Math.max(1, short);
}
/** Крупность лица → 0…1: мелкое на общем плане (до 6% кадра) — 0, крупный план (от трети кадра) — 1. */
export const faceValue = (share: number): number => Math.round(clamp((share - 0.06) / 0.27, 0, 1) * 1000) / 1000;

/** Размеры видимой картинки в квадрате детектора, без чёрных полей справа или снизу. */
export function faceFocus(dets: Det[], width: number, height: number) {
  let best: Det | undefined;
  for (const d of dets) {
    if (!(d.x >= 0 && d.x < width && d.y >= 0 && d.y < height && d.w > 0 && d.h > 0)) continue;
    if (!best || d.w * d.h > best.w * best.h) best = d;
  }
  if (best) {
    const face = faceValue(Math.sqrt(best.w * best.h) / Math.max(1, Math.min(width, height)));
    if (face) return { face, cx: round(best.x / width), cy: round(best.y / height) };
  }
  return { face: 0, cx: 0.5, cy: 0.5 };
}

const round = (x: number) => Math.round(x * 1000) / 1000;
// По тексту из clip_prompts.json, чтобы перестановка описаний не меняла результат.
const themes: Record<string, 'action' | 'people' | 'scenic'> = {
  'an action scene with fast movement': 'action',
  'a close-up of a face with strong emotion': 'people',
  'an anime character in a dramatic scene': 'people',
  'an explosion, fire or sparks': 'action',
  'a beautiful cinematic shot': 'scenic',
  'people dancing or performing on stage': 'people',
  'a fight scene': 'action',
  'a car racing at high speed': 'action',
  'a person laughing': 'people',
};

/** Один проход по вектору кадра для общей оценки и для всех трёх вариантов монтажа. */
export function frameMeaning(emb: ArrayLike<number>, p: ClipPrompts) {
  let n = 0;
  for (let i = 0; i < emb.length; i++) n += emb[i] * emb[i];
  n = Math.sqrt(n) || 1;
  const logits = p.vec.map((t) => { let s = 0; for (let i = 0; i < t.length; i++) s += t[i] * emb[i]; return (p.scale * s) / n; });
  const m = Math.max(...logits);
  const e = logits.map((l) => Math.exp(l - m));
  const z = e.reduce((a, b) => a + b, 0);
  const sum = { action: 0, people: 0, scenic: 0 };
  const count = { ...sum };
  let pos = 0;
  for (let i = 0; i < p.pos.length; i++) {
    pos += e[i];
    const theme = themes[p.pos[i]];
    if (theme) { sum[theme] += e[i]; count[theme]++; }
  }
  // У пейзажей одно описание, у движения четыре. Усредняем внутри каждой группы, затем
  // делим между ними общую оценку v, чтобы на титрах все три оценки были низкими.
  const v = pos / z;
  const action = sum.action / Math.max(1, count.action);
  const people = sum.people / Math.max(1, count.people);
  const scenic = sum.scenic / Math.max(1, count.scenic);
  const scale = v / (action + people + scenic || 1);
  return { v: round(v), action: round(action * scale), people: round(people * scale), scenic: round(scenic * scale) };
}

export const interestOf = (emb: ArrayLike<number>, p: ClipPrompts): number => frameMeaning(emb, p).v;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };

/**
 * Поправить оценки разбора: кадр сильно «скучнее» обычного для этого видео (титры, логотип, чёрный экран) — до
 * 0,45 оценки; обычный и интересный — как был. Сравнение — с медианой этого же видео: мультфильм или запись экрана,
 * где модель вся «не уверена», не проседает целиком.
 */
export function applyMeaning(hl: Highlights, m: Meaning | null): Highlights {
  if (!m?.v.length || !hl.score.length || m.step <= 0) return hl;
  // обычный для этого видео кадр (медиана) и всё, что интереснее, — без поправки
  const ref = Math.max(0.04, median(m.v) * 0.9);
  const k = (t: number) => clamp(Math.round(t / m.step), 0, m.v.length - 1);
  // лица: в эдитах смотрят на героев, а не на фон. Если в видео вообще есть лица крупно, кадры без них — до −18%
  // (не «плюс» лицам: чёткие кадры и так у потолка оценки, прибавка бы ничего не меняла). Видео без лиц — как было.
  const faces = m.face?.length === m.v.length && m.face.some((x) => x >= 0.3) ? m.face : null;
  const score = hl.score.map((s, i) => {
    const j = k(i * hl.step);
    const f = faces ? 0.82 + 0.18 * faces[j] : 1;
    return Math.round(clamp(s * (0.45 + 0.55 * clamp(m.v[j] / ref, 0, 1)) * f, 0, 1) * 1000) / 1000;
  });
  return { ...hl, score, meaning: m };
}

/** Сколько кадров в секунду смотреть моделью: смысл кадра меняется медленнее, чем движение. */
export const meaningRate = (duration: number, light = false): number => (duration <= 120 ? 1 : duration <= 600 ? 0.5 : 0.25) / (light ? 2 : 1);
