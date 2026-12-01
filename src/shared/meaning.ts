// «Что в кадре» для автомонтажа. Модель CLIP сравнивает кадр с короткими описаниями: интересное (экшен, лицо крупно,
// драка, взрыв, красивый план) против мусора (чёрный экран, титры, заставка с текстом, логотип, интерфейс программы,
// смаз). Здесь — чистые функции: вероятности по сходству и поправка оценок разбора видео.
import type { Highlights } from './autoEdit';

/** Описания и их векторы (посчитаны заранее текстовой частью той же модели — в программе её нет). */
export interface ClipPrompts { model: string; scale: number; pos: string[]; neg: string[]; vec: number[][] }
/** Разбор файла: «интересность» кадров 0…1 с шагом step секунд; face — крупность лица в кадре 0…1 (0 — лица нет или оно мелкое). */
export interface Meaning { step: number; v: number[]; face?: number[] }

/**
 * Самое крупное лицо из выхода YOLOv8 [1, 5, n] (cx, cy, w, h, уверенность — в точках входа модели): сторона лица
 * в долях короткой стороны картинки (short — в тех же точках). Нет лица увереннее minConf — 0.
 */
export function yoloFaceShare(out: ArrayLike<number>, n: number, short: number, minConf: number): number {
  let best = 0;
  for (let i = 0; i < n; i++) {
    if (out[4 * n + i] < minConf) continue;
    const side = Math.sqrt(Math.max(0, out[2 * n + i]) * Math.max(0, out[3 * n + i])) / Math.max(1, short);
    if (side > best) best = side;
  }
  return best;
}
/** Крупность лица → 0…1: мелкое на общем плане (до 6% кадра) — 0, крупный план (от трети кадра) — 1. */
export const faceValue = (share: number): number => Math.round(clamp((share - 0.06) / 0.27, 0, 1) * 1000) / 1000;

/** Вектор кадра (как выдала модель) → доля «интересных» описаний среди всех (softmax по сходству). */
export function interestOf(emb: ArrayLike<number>, p: ClipPrompts): number {
  let n = 0;
  for (let i = 0; i < emb.length; i++) n += emb[i] * emb[i];
  n = Math.sqrt(n) || 1;
  const logits = p.vec.map((t) => { let s = 0; for (let i = 0; i < t.length; i++) s += t[i] * emb[i]; return (p.scale * s) / n; });
  const m = Math.max(...logits);
  const e = logits.map((l) => Math.exp(l - m));
  const z = e.reduce((a, b) => a + b, 0);
  let pos = 0;
  for (let i = 0; i < p.pos.length; i++) pos += e[i];
  return Math.round((pos / z) * 1000) / 1000;
}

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
  return { ...hl, score };
}

/** Сколько кадров в секунду смотреть моделью: смысл кадра меняется медленнее, чем движение. */
export const meaningRate = (duration: number, light = false): number => (duration <= 120 ? 1 : duration <= 600 ? 0.5 : 0.25) / (light ? 2 : 1);
