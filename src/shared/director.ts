// Отбор по задаче. Одна и та же расшифровка CLIP пригодна для всех вариантов.
import type { AutoMedia, Highlights } from './autoEdit';
import type { MediaAsset } from './types';

export type AutoFocus = 'auto' | 'people' | 'action' | 'scenic';
export interface DirectorOptions {
  focus?: AutoFocus;
  /** Следить за героем при обрезке под другой формат. Включено по умолчанию. */
  followFaces?: boolean;
  /** Выбирать фрагмент музыки по динамике (фиксированная длина клипа). */
  peak?: boolean;
}

const unit = (v: number) => Math.min(1, Math.max(0, v));
export type ShotRole = 'opening' | 'peak' | 'ending' | undefined;

/** Лицо, действие и общий план. Подсказка от движения работает и без скачанных моделей. */
function cues(hl: Highlights, i: number) {
  const m = hl.meaning;
  const j = m && m.step > 0 ? Math.min(m.v.length - 1, Math.round(i * hl.step / m.step)) : -1;
  const face = m?.face?.[j] ?? 0;
  // Относительная сила темы при невысокой уверенности CLIP. Титры с v ≈ 0 остаются слабыми.
  const ref = Math.max(0.25, m?.v[j] ?? 1);
  const motion = hl.act?.[i];
  const action = m?.action?.[j];
  const scenic = m?.scenic?.[j];
  return {
    people: Math.max(face, (m?.people?.[j] ?? 0) / ref),
    action: action == null ? motion ?? 0 : 0.7 * action / ref + 0.3 * (motion ?? action),
    scenic: (scenic == null ? (motion == null ? 0 : 1 - motion) : 0.75 * scenic / ref + 0.25 * (1 - (motion ?? 0.5))) * (1 - 0.7 * face),
  };
}

/** Относительный приоритет ограничен. Даже крупное лицо не спасает неудачный кадр.
 * Изменяется копия оценок, а не разбор, который используют следующие варианты и другие инструменты. */
export function directMedia(media: AutoMedia[], focus: AutoFocus = 'auto'): AutoMedia[] {
  if (focus === 'auto') return media;
  return media.map((item) => {
    const hl = item.hl;
    if (!hl?.score.length) return item;
    const values = hl.score.map((_, i) => cues(hl, i)[focus]);
    const max = values.reduce((a, b) => Math.max(a, b), 0);
    if (max < 0.08 && !hl.meaning?.[focus]?.length) return item;
    const score = hl.score.map((q, i) => {
      const match = unit(values[i] / Math.max(0.55, max));
      return unit(q * (0.74 + 0.26 * match) + 0.13 * match * Math.min(q, 1 - q));
    });
    return { ...item, hl: { ...hl, score } };
  });
}

/** Акценты внутри клипа. Вступление — герой или действие, на дропе — действие,
 * в финале — реакция героя или красивый план. Префиксные суммы для перебора тысяч окон. */
export function shotBonus(hl: Highlights, roles: ShotRole[]) {
  if (!hl.meaning || !roles.some(Boolean)) return undefined;
  const sums = { opening: [0], peak: [0], ending: [0] };
  hl.score.forEach((q, i) => {
    const { people, action, scenic } = cues(hl, i);
    const w = 0.16 * q;
    sums.opening.push(sums.opening[i] + w * Math.max(people, 0.85 * action));
    sums.peak.push(sums.peak[i] + w * action);
    sums.ending.push(sums.ending[i] + w * Math.max(people, scenic));
  });
  return (slot: number, x: number, y: number) => {
    const role = roles[slot];
    return role ? (sums[role][y] - sums[role][x]) / (y - x) : 0;
  };
}

/** Индекс сильной доли с запасом на всю длину клипа. Ищем выразительный старт,
 * подъём в первой половине и плотную концовку. На ровном треке остаёмся в начале. */
export function musicSection(music: MediaAsset, beats: number[], phase: number, duration: number): number {
  const shape = music.shape;
  if (!shape?.energy.length || shape.step <= 0 || duration < 4 || duration >= music.duration) return phase;
  const { energy, step, drops } = shape;
  const sum = [0];
  for (const e of energy) sum.push(sum[sum.length - 1] + e);
  const at = (t: number) => Math.min(energy.length, Math.max(0, Math.round(t / step)));
  const mean = (a: number, b: number) => (sum[at(b)] - sum[at(a)]) / Math.max(1, at(b) - at(a));
  let best = phase;
  let high = -Infinity;
  for (let i = phase; i + 4 < beats.length; i += 4) {
    const t = beats[i];
    if (t + duration > music.duration || t + duration > energy.length * step + step) break;
    const end = t + duration;
    const intro = mean(t, t + Math.min(2, duration / 4));
    const tail = mean(end - duration / 4, end);
    let lift = 0;
    for (const d of drops) {
      const pos = (d - t) / duration;
      if (pos > 0.08 && pos < 0.8) lift = Math.max(lift, 1 - Math.abs(pos - 0.32) * 2);
    }
    const value = 0.55 * mean(t, end) + 0.15 * intro + 0.12 * tail + 0.18 * lift;
    if (value > high + 0.015) { high = value; best = i; }
  }
  return best;
}
