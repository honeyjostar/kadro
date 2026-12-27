// Для «Моего стиля» нужны только статистики монтажа. Файлы, идентификаторы проекта,
// тексты и настройки сторонних шейдеров не попадают в образец.
import { FILTER_PRESETS } from './color';
import { DEFAULT_COLOR, TRANSITIONS } from './defaults';
import { clipDuration } from './timeline';
import type { ColorAdjust, MediaClip, Project, TransitionType } from './types';

export const STYLE_HISTORY = 8;
const PATTERN = 8;
const basic = new Set(TRANSITIONS.map((t) => t.type));
const filters = new Set(FILTER_PRESETS.map((f) => f.id));
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const mean = (a: number[]) => a.reduce((s, n) => s + n, 0) / a.length;
const median = (a: number[]) => {
  const b = [...a].sort((x, y) => x - y);
  return r3((b[Math.floor(b.length / 2)] + b[Math.floor((b.length - 1) / 2)]) / 2);
};
const builtIn = (id: TransitionType) => basic.has(id) || /^gl:[A-Za-z0-9._-]{1,60}$/.test(id);

export interface PersonalStyle {
  seconds: number[]; // повторяющийся рисунок в секундах до привязки к биту
  color: ColorAdjust;
  transitions: TransitionType[];
  frequency: number; // доля склеек с переходом
  duration: number;
}

function top<T extends string>(items: T[]): T[] {
  const counts = new Map<T, number>();
  for (const id of items) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!);
}

function safeColor(c: ColorAdjust): ColorAdjust {
  const safe = (x: number, fallback: number, lo: number, hi: number) =>
    Number.isFinite(x) ? r3(clamp(x, lo, hi)) : fallback;
  return {
    brightness: safe(c.brightness, 1, 0.6, 1.4),
    contrast: safe(c.contrast, 1, 0.5, 1.6),
    saturation: safe(c.saturation, 1, 0, 2),
    warmth: safe(c.warmth, 0, -1, 1),
    preset: filters.has(c.preset) ? c.preset : 'none',
    presetAmount: safe(c.presetAmount, 1, 0, 1),
  };
}

// Типичный цвет и наиболее частый встроенный фильтр. Силу фильтра берём только у его применений.
function typicalColor(colors: ColorAdjust[]): ColorAdjust {
  const preset = top(colors.map((c) => c.preset))[0];
  return {
    brightness: median(colors.map((c) => c.brightness)),
    contrast: median(colors.map((c) => c.contrast)),
    saturation: median(colors.map((c) => c.saturation)),
    warmth: median(colors.map((c) => c.warmth)),
    preset, presetAmount: median(colors.filter((c) => c.preset === preset).map((c) => c.presetAmount)),
  };
}

export function sampleStyle(project: Project): PersonalStyle | null {
  const shots = project.tracks.find((tr) => tr.kind === 'main')?.clips
    .filter((c): c is MediaClip => c.type === 'media' && Number.isFinite(clipDuration(c)) && clipDuration(c) > 0) ?? [];
  if (shots.length < 2) return null;
  const transitions: TransitionType[] = [];
  const durations: number[] = [];
  // От центра одного перехода до центра следующего, с учётом скорости клипов.
  const overlap = shots.map(({ transitionOut: tr }, i) => {
    if (!tr || i + 1 === shots.length || !Number.isFinite(tr.duration) || tr.duration <= 0) return 0;
    const d = Math.min(tr.duration, 0.45 * clipDuration(shots[i]), 0.45 * clipDuration(shots[i + 1]));
    if (builtIn(tr.type)) { transitions.push(tr.type); durations.push(d); }
    return d;
  });
  const rhythm: number[][] = Array.from({ length: Math.min(PATTERN, shots.length) }, () => []);
  shots.forEach((c, i) => rhythm[i % PATTERN].push(clamp(clipDuration(c) - (overlap[i] + (overlap[i - 1] ?? 0)) / 2, 0.45, 4)));
  return {
    seconds: rhythm.map(median),
    color: typicalColor(shots.map((c) => safeColor(c.color ?? DEFAULT_COLOR))),
    transitions: top(transitions).slice(0, 3),
    frequency: transitions.length / (shots.length - 1),
    duration: durations.length ? clamp(median(durations), 0.12, 0.8) : 0,
  };
}

/** Восстанавливаем только известные поля и ограничиваем все числа до построения сетки ритма. */
export function parseStyleHistory(raw: unknown): PersonalStyle[] {
  if (!Array.isArray(raw)) return [];
  const result: PersonalStyle[] = [];
  for (const s of raw.slice(0, STYLE_HISTORY) as PersonalStyle[]) {
    if (!s || !Array.isArray(s.seconds) || s.seconds.length < 2 || s.seconds.length > PATTERN
      || !s.seconds.every(Number.isFinite) || !s.color || typeof s.color !== 'object'
      || !Array.isArray(s.transitions) || !Number.isFinite(s.frequency) || !Number.isFinite(s.duration)) continue;
    const transitions = s.transitions.slice(0, 3).filter((t) => typeof t === 'string' && builtIn(t));
    result.push({
      seconds: s.seconds.map((d) => r3(clamp(d, 0.45, 4))),
      color: safeColor(s.color),
      transitions, frequency: transitions.length ? clamp(s.frequency, 0, 1) : 0,
      duration: transitions.length ? clamp(s.duration, 0.12, 0.8) : 0,
    });
  }
  return result;
}

export function rememberStyle(history: PersonalStyle[], sample: PersonalStyle): PersonalStyle[] {
  const key = JSON.stringify(sample);
  return [sample, ...history.filter((s) => JSON.stringify(s) !== key)].slice(0, STYLE_HISTORY);
}

/** У длинного фильма и короткого клипа одинаковый голос. При равенстве побеждает свежий пример. */
export function combineStyles(history: PersonalStyle[]): PersonalStyle | null {
  if (!history.length) return null;
  const count = Math.max(...history.map((s) => s.seconds.length));
  const seconds = Array.from({ length: count }, (_, i) => median(history.map((s) => s.seconds[i % s.seconds.length])));
  const transitions = top(history.flatMap((s) => s.transitions.flatMap((t, i) => Array<TransitionType>(3 - i).fill(t)))).slice(0, 3);
  const durations = history.filter((s) => s.transitions.length).map((s) => s.duration);
  return {
    seconds, color: typicalColor(history.map((s) => s.color)), transitions,
    frequency: mean(history.map((s) => s.frequency)),
    duration: durations.length ? median(durations) : 0,
  };
}

export const personalCut = (profile: PersonalStyle) => mean(profile.seconds);
