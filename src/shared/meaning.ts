// «Что в кадре» для автомонтажа. Модель CLIP сравнивает кадр с короткими описаниями: интересное (экшен, лицо крупно,
// драка, взрыв, красивый план) против мусора (чёрный экран, титры, заставка с текстом, логотип, интерфейс программы,
// смаз). Здесь — чистые функции: вероятности по сходству и поправка оценок разбора видео.
import type { Highlights } from './autoEdit';

/** Описания и их векторы (посчитаны заранее текстовой частью той же модели — в программе её нет). */
export interface ClipPrompts { model: string; scale: number; pos: string[]; neg: string[]; vec: number[][] }
/** Разбор файла: «интересность» кадров 0…1 с шагом step секунд. */
export interface Meaning { step: number; v: number[] }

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
  const at = (t: number) => m.v[clamp(Math.round(t / m.step), 0, m.v.length - 1)];
  const score = hl.score.map((s, i) => Math.round(s * (0.45 + 0.55 * clamp(at(i * hl.step) / ref, 0, 1)) * 1000) / 1000);
  return { ...hl, score };
}

/** Сколько кадров в секунду смотреть моделью: смысл кадра меняется медленнее, чем движение. */
export const meaningRate = (duration: number, light = false): number => (duration <= 120 ? 1 : duration <= 600 ? 0.5 : 0.25) / (light ? 2 : 1);
