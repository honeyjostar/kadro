// Авто-ролик: из видео, фото и музыки — готовый монтаж, который дальше можно править как обычно.
// Склейки — на долях музыки. Из видео берутся лучшие куски: резкие, хорошо освещённые, с умеренным движением
// и без склеек внутри. Стиль задаёт длину кадров, переходы, цвет, эффекты и надпись.
import { tx } from './i18n';
import type { Meaning } from './meaning';
import { directMedia, musicSection, shotBonus, type DirectorOptions, type ShotRole } from './director';
import { frameAutoClips } from './autoFraming';
import { personalCut, type PersonalStyle } from './personalStyle';
import { ASPECTS, DEFAULT_COLOR, DEFAULT_TRANSFORM, TEXT_PRESETS, newMediaClip, newTextClip, newTrack } from './defaults';
import { layoutMain, mainTrack } from './timeline';
import type {
  AspectKey, ClipAnim, ColorAdjust, Effect, MediaAsset, MediaClip, Project, TextAnim, TextClip, TextStyle, Transition, TransitionType,
} from './types';

// ---------- разбор видео ----------
/** Размер кадра для разбора (серый, маленький — хватает, чтобы оценить резкость, свет и движение). */
export const HL_W = 80;
export const HL_H = 45;

/** Кадр покрупнее (вдвое) — для оценки фокуса: размытое теряет мелкие детали сильнее крупных. */
export const HL_FINE_W = HL_W * 2;
export const HL_FINE_H = HL_H * 2;

/**
 * b — средняя яркость 0..255, s — резкость (средний модуль лапласиана), m — движение (средняя разница с прошлым кадром),
 * c — контраст, g — «отпечаток» кадра: средняя яркость в клетках 4×4 (чтобы не брать два одинаковых куска).
 * vx, vy — сдвиг картинки от прошлого кадра (движение камеры, точки кадра 80×45), r — что изменилось помимо сдвига,
 * f — фокус: мелкие детали относительно крупных (по кадру покрупнее; нет его — не считается).
 */
export interface FrameStat { b: number; s: number; m: number; c: number; g?: number[]; vx?: number; vy?: number; r?: number; f?: number }
/**
 * Оценка видео по времени: score[i] — насколько хорош момент i·step (0..1); cuts — где внутри видео склейки;
 * sig — отпечатки кадров подряд по 16 чисел (может не быть у старых разборов).
 */
export interface Highlights {
  step: number; score: number[]; cuts: number[]; sig?: number[]; act?: number[];
  /** Оценки CLIP и положение лица в координатах исходника. */
  meaning?: Meaning;
  /** Громкость звука с шагом SPEECH_STEP — чтобы не резать посреди фразы. */
  speech?: number[];
  /** Средняя яркость кадра 0…255 — чтобы выровнять свет между кусками. */
  lum?: number[];
  /** Только для сопоставления сцен. Средний цвет RGB и вектор движения с картой контуров на каждом шаге. */
  rgb?: number[];
  edges?: number[];
}
/** Шаг громкости для склеек в паузах речи, сек. */
export const SPEECH_STEP = 0.1;
const speechRef = new WeakMap<number[], number>();
/**
 * «Цена» склейки в момент t по звуку видео: 0 — тишина (пауза между фразами), около 1 и больше — посреди речи или
 * громкого звука. Без громкости — 0 (не мешает).
 */
export function cutCost(hl: Highlights | null | undefined, t: number): number {
  const sp = hl?.speech;
  if (!sp?.length) return 0;
  let ref = speechRef.get(sp);
  if (ref === undefined) { ref = Math.max(1e-4, quantile(sp, 0.75)); speechRef.set(sp, ref); }
  const i = Math.round(t / SPEECH_STEP);
  let v = 0; let n = 0;
  for (let k = i - 1; k <= i + 1; k++) if (k >= 0 && k < sp.length) { v += sp[k]; n++; }
  return n ? v / n / ref : 0;
}
export const SIG_N = 16;

function lapMean(g: ArrayLike<number>, w: number, h: number): number {
  let lap = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      lap += Math.abs(4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w]);
    }
  }
  return lap / ((w - 2) * (h - 2));
}

/** Средняя разница a и b, если b сдвинуть на (dx, dy) (только общая часть кадра, без полей). */
function sad(a: ArrayLike<number>, b: ArrayLike<number>, w: number, h: number, dx: number, dy: number, edge: number): number {
  let s = 0; let n = 0;
  for (let y = edge; y < h - edge; y++) {
    const yb = y - dy;
    if (yb < 0 || yb >= h) continue;
    for (let x = edge; x < w - edge; x++) {
      const xb = x - dx;
      if (xb < 0 || xb >= w) continue;
      s += Math.abs(a[y * w + x] - b[yb * w + xb]); n++;
    }
  }
  return n ? s / n : Infinity;
}

/** Сдвиг камеры между кадрами: полный перебор ±8 точек на кадре 80×45 (до 10% кадра за шаг разбора). */
export function cameraShift(g: ArrayLike<number>, prev: ArrayLike<number>, w = HL_W, h = HL_H): { vx: number; vy: number; r: number } {
  const R = 8;
  let best = { dx: 0, dy: 0, v: sad(g, prev, w, h, 0, 0, R) };
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    if (!dx && !dy) continue;
    const v = sad(g, prev, w, h, dx, dy, R);
    // при равенстве — меньший сдвиг (у ровной картинки любой сдвиг «подходит»)
    if (v < best.v - 0.02 || (v <= best.v + 1e-9 && Math.hypot(dx, dy) < Math.hypot(best.dx, best.dy))) best = { dx, dy, v };
  }
  return { vx: best.dx, vy: best.dy, r: best.v };
}

export function frameStat(g: ArrayLike<number>, prev: ArrayLike<number> | null, w = HL_W, h = HL_H, fineFrame?: ArrayLike<number>): FrameStat {
  const n = w * h;
  let sum = 0; let sum2 = 0; let diff = 0;
  const cell = new Array<number>(SIG_N).fill(0);
  const cnt = new Array<number>(SIG_N).fill(0);
  for (let i = 0; i < n; i++) {
    const v = g[i];
    sum += v; sum2 += v * v;
    if (prev) diff += Math.abs(v - prev[i]);
    const k = Math.min(3, Math.floor(((i / w) | 0) * 4 / h)) * 4 + Math.min(3, Math.floor(((i % w) * 4) / w));
    cell[k] += v; cnt[k]++;
  }
  const s = lapMean(g, w, h);
  const mean = sum / n;
  const out: FrameStat = { b: mean, s, m: prev ? diff / n : 0, c: Math.sqrt(Math.max(0, sum2 / n - mean * mean)), g: cell.map((x, k) => Math.round(x / Math.max(1, cnt[k]))) };
  if (prev && w === HL_W && h === HL_H) Object.assign(out, cameraShift(g, prev, w, h));
  if (fineFrame) out.f = lapMean(fineFrame, w * 2, h * 2) / Math.max(1, s);
  return out;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
function quantile(xs: number[], q: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * q)))];
}
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Оценки кадров → оценка моментов и склейки внутри видео. step — секунд между кадрами разбора.
 * Плохо: темно или пересвечено, не в фокусе (на спокойном кадре), картинка стоит (ничего не происходит),
 * камеру трясёт (сдвиг кадра скачет туда-сюда), рывок камеры. Хорошо: резко, контрастно, умеренное движение.
 */
export function scoreFrames(st: FrameStat[], step: number): Highlights {
  const n = st.length;
  if (!n) return { step, score: [], cuts: [] };
  const sharpRef = Math.max(1, quantile(st.map((x) => x.s), 0.9));
  const toQuarter = Math.min(1, 0.25 / step); // движение «за четверть секунды», чтобы не зависеть от частоты разбора
  const hasVec = st.some((f) => f.vx !== undefined);
  const cuts: number[] = [];
  const act: number[] = [];
  const raw = st.map((f, i) => {
    // склейка: кадр резко не похож на прошлый, и это не просто быстрое движение (соседи спокойнее)
    if (i > 0) {
      const around: number[] = [];
      for (let k = i - 3; k <= i + 3; k++) if (k > 0 && k < n && k !== i) around.push(st[k].m);
      const med = quantile(around, 0.5);
      if (f.m > 30 && f.m > 2.5 * Math.max(med, 4)) cuts.push(r3((i - 0.5) * step));
    }
    const sharp = clamp(f.s / sharpRef, 0, 1);
    const expo = f.b < 60 ? clamp((f.b - 12) / 48, 0, 1) : f.b > 195 ? clamp((245 - f.b) / 50, 0, 1) : 1;
    const contrast = clamp(f.c / 45, 0, 1);
    // движение — по соседним кадрам (один кадр без изменений ещё не «стоит»)
    const mAvg = (st[Math.max(1, i - 1)]?.m + f.m + (st[Math.min(n - 1, i + 1)]?.m ?? f.m)) / 3;
    const mq = (i === 0 ? (st[1]?.m ?? 0) : mAvg) * toQuarter;
    // стоит (стоп-кадр, стена, экран) → скучно; спокойно → неплохо; живо → отлично; мельтешит → хуже
    const motion = mq < 0.8 ? 0.1 + 0.3 * (mq / 0.8) : mq < 3 ? 0.4 + 0.45 * ((mq - 0.8) / 2.2) : mq <= 14 ? 1 : clamp(1 - (mq - 14) / 22, 0, 1);
    act.push(r3(clamp(mq / 10, 0, 1)));
    // фокус: размытый кадр теряет мелкие детали; в движении смаз нормален, на спокойном кадре — брак
    const focus = f.f === undefined ? 1 : mq < 3 ? clamp((f.f - 0.52) / 0.2, 0, 1) : clamp((f.f - 0.38) / 0.2, 0, 1);
    let shake = 0;
    let whip = 0;
    if (hasVec && i > 1 && i < n - 1) {
      // тряска: сдвиг кадра скачет туда-сюда, и сдвигом объясняется заметная часть разницы (это камера, а не то, что в кадре)
      let acc = 0; let gain = 0; let c = 0; let speed = 0;
      for (let k = Math.max(2, i - 2); k <= Math.min(n - 1, i + 2); k++) {
        const a = st[k]; const p = st[k - 1];
        acc += Math.hypot((a.vx ?? 0) - (p.vx ?? 0), (a.vy ?? 0) - (p.vy ?? 0));
        gain += a.m > 1 ? clamp((a.m - (a.r ?? a.m)) / a.m, 0, 1) : 0;
        speed += Math.hypot(a.vx ?? 0, a.vy ?? 0);
        c++;
      }
      acc = (acc / c) * toQuarter; gain /= c; speed = (speed / c) * toQuarter;
      shake = clamp((acc - 3) / 7, 0, 1) * clamp((gain - 0.15) / 0.25, 0, 1);
      // рывок: камера резко уводится в сторону (больше 10% кадра за четверть секунды)
      whip = clamp((speed - 8) / 3, 0, 1) * (1 - 0.5 * focus);
    } else if (i > 1 && i < n - 2) {
      // разбор без сдвигов (старый): движение то сильное, то слабое при заметном движении в целом
      let jit = 0; let mm = 0;
      for (let k = i - 1; k <= i + 2; k++) { jit += Math.abs(st[k].m - st[k - 1].m); mm += st[k].m; }
      mm /= 4; jit /= 4;
      const mq4 = mm * toQuarter;
      if (mq4 > 5) shake = clamp((jit / Math.max(1, mm) - 0.45) / 0.5, 0, 1) * clamp((mq4 - 5) / 10, 0, 1);
    }
    // основа — свет, резкость, контраст, движение; брак (стоит, не в фокусе, тряска, рывок) — множителем: портит любой кадр
    const base = 0.25 * sharp + 0.3 * expo + 0.15 * contrast + 0.3 * motion;
    const frozen = 0.6 + 0.4 * clamp(mq / 0.8, 0, 1);
    return base * frozen * (0.45 + 0.55 * focus) * (1 - 0.6 * shake) * (1 - 0.4 * whip);
  });
  const score = raw.map((v, i) => r3(clamp((raw[Math.max(0, i - 1)] + 2 * v + raw[Math.min(n - 1, i + 1)]) / 4, 0, 1)));
  const sig = st.every((f) => f.g?.length === SIG_N) ? st.flatMap((f) => f.g!) : undefined;
  const lum = st.map((f) => Math.round(f.b));
  return { step, score, cuts, act, lum, ...(sig ? { sig } : {}) };
}

/** Насколько похожи два куска видео (по отпечаткам кадров): 0 — разные, 1 — одно и то же. */
export function windowSig(hl: Highlights, s: number, len: number): number[] | null {
  if (!hl.sig || hl.sig.length < SIG_N) return null;
  const frames = hl.sig.length / SIG_N;
  const a = clamp(Math.round(s / hl.step), 0, frames - 1);
  const b = clamp(Math.round((s + len) / hl.step), a + 1, frames);
  const out = new Array<number>(SIG_N).fill(0);
  for (let f = a; f < b; f++) for (let k = 0; k < SIG_N; k++) out[k] += hl.sig[f * SIG_N + k];
  return out.map((x) => x / (b - a));
}
export function sigSimilarity(x: number[] | null, y: number[] | null): number {
  if (!x || !y) return 0;
  let d = 0;
  for (let k = 0; k < SIG_N; k++) d += Math.abs(x[k] - y[k]);
  return clamp((18 - d / SIG_N) / 12, 0, 1);
}

/** Отпечатки куска в нескольких точках по времени — чтобы сравнивать дубли «кадр в кадр», а не одну среднюю картинку. */
export function sigSeq(hl: Highlights, s: number, len: number, k = 5): number[][] | null {
  if (!hl.sig || hl.sig.length < SIG_N) return null;
  const out: number[][] = [];
  for (let p = 0; p < k; p++) {
    const w = windowSig(hl, s + (len * p) / k, len / k);
    if (!w) return null;
    out.push(w);
  }
  return out;
}
/** Похожесть двух кусков по времени — худшая из точек: дубль похож всё время, а не только в среднем. */
export function seqSimilarity(x: number[][] | null, y: number[][] | null): number {
  if (!x || !y || x.length !== y.length) return 0;
  let mn = 1;
  for (let p = 0; p < x.length; p++) mn = Math.min(mn, sigSimilarity(x[p], y[p]));
  return mn;
}

/** Средняя оценка лучших 30% моментов (насколько видео в целом «удачное»). */
export function topScore(hl: Highlights | null | undefined): number {
  if (!hl?.score.length) return 0.5;
  const s = [...hl.score].sort((a, b) => b - a);
  const k = Math.max(1, Math.round(s.length * 0.3));
  return s.slice(0, k).reduce((a, b) => a + b, 0) / k;
}

/** Оценка куска: средняя, но один провал (темнота, смаз, рывок камеры) тянет вниз — такой кусок хуже ровного. */
function windowValue(sc: number[], pre: number[], a: number, b: number): number {
  const mean = (pre[b] - pre[a]) / (b - a);
  let mn = Infinity;
  for (let i = a; i < b; i++) if (sc[i] < mn) mn = sc[i];
  return 0.75 * mean + 0.25 * (Number.isFinite(mn) ? mn : mean);
}

/** Лучшее окно длиной len внутри [lo, hi]: начало и оценка (средняя, со штрафом за склейку внутри окна). */
export function scanWindow(hl: Highlights | null | undefined, len: number, lo: number, hi: number, noise?: () => number): { start: number; value: number } {
  if (hi - lo <= len + 1e-6) return { start: Math.max(0, lo), value: 0 };
  const span = hi - len - lo;
  if (!hl?.score.length) return { start: lo + span / 2, value: 0.5 };
  const step = Math.max(0.05, Math.min(hl.step, span / 40 || hl.step));
  const sc = hl.score;
  const pre = [0];
  for (const v of sc) pre.push(pre[pre.length - 1] + v);
  const at = (t: number) => clamp(Math.round(t / hl.step), 0, sc.length - 1);
  let best = lo; let bestV = -Infinity;
  for (let s = lo; s <= hi - len + 1e-6; s += step) {
    const a = at(s); const b = Math.max(a + 1, at(s + len) + 1);
    const mean = windowValue(sc, pre, a, b);
    const cut = hl.cuts.some((c) => c > s + 0.08 && c < s + len - 0.08);
    const center = 1 - Math.abs((s - lo) / Math.max(1e-6, span) - 0.5) * 0.04; // при равенстве — ближе к середине
    const v = mean * center - (cut ? 0.6 : 0) + (noise ? noise() * 0.06 : 0);
    if (v > bestV) { bestV = v; best = s; }
  }
  return { start: best, value: bestV };
}
/** Лучшее начало окна длиной len внутри [lo, hi]. noise — случайная добавка (для «другого варианта»). */
export function bestWindow(hl: Highlights | null | undefined, len: number, lo: number, hi: number, noise?: () => number): number {
  return scanWindow(hl, len, lo, hi, noise).start;
}

/** Сколько секунд в видео «хороших» (оценка заметно выше средней) — от этого зависит, сколько кусков из него брать. */
export function goodSeconds(hl: Highlights | null | undefined, a0: number, a1: number): number {
  const len = Math.max(0, a1 - a0);
  if (!hl?.score.length) return len;
  const bar = Math.max(0.45, topScore(hl) * 0.75);
  let n = 0; let all = 0;
  hl.score.forEach((v, i) => { const t = i * hl.step; if (t >= a0 - 1e-6 && t <= a1 + 1e-6) { all++; if (v >= bar) n++; } });
  return all ? Math.max(Math.min(len, 1.5), (len * n) / all) : len;
}
/**
 * Насколько разное видео внутри (0 — один и тот же вид всё время, 1 — сцены сильно меняются): по отпечаткам кадров
 * кусков через каждые ~2 с и склейкам. Из «одинакового» видео берём меньше кусков — иначе ролик будто повторяется.
 */
export function variety(hl: Highlights | null | undefined, a0: number, a1: number): number {
  if (!hl?.sig) return 1; // без разбора — как раньше
  const len = a1 - a0;
  if (len < 3) return 0.3;
  const k = Math.max(2, Math.min(8, Math.floor(len / 2)));
  const sigs = Array.from({ length: k }, (_, i) => windowSig(hl, a0 + (len * i) / k, Math.min(1, len / k)));
  let diff = 0; let c = 0;
  for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) { diff += 1 - sigSimilarity(sigs[i], sigs[j]); c++; }
  const cuts = hl.cuts.filter((x) => x > a0 && x < a1).length;
  return clamp((c ? diff / c : 0) * 1.4 + cuts * 0.15, 0, 1);
}

/** Самый длинный кусок видео без склеек внутри. */
export function longestShot(hl: Highlights | null | undefined, a0: number, a1: number): number {
  const cuts = (hl?.cuts ?? []).filter((c) => c > a0 && c < a1);
  const pts = [a0, ...cuts, a1];
  return Math.max(...pts.slice(1).map((x, i) => x - pts[i]));
}

/**
 * Куски одного видео для кадров с длинами needs (по порядку в ролике): по времени видео, без наложений,
 * с наибольшей суммарной оценкой (динамическое программирование по сетке начал).
 * Без разбора — видео делится на части по порядку, кусок из середины каждой.
 */
/** Начал кусков в разборе не больше стольких (длинное видео — шаг крупнее). */
const MAX_STARTS = 1500;
/** Сколько лучших прошлых кусков сравнивать на похожесть с новым. */
const TOP_K = 8;

/**
 * want[r] — громкость музыки под кадром r (0…1; дроп — 1): громким местам — куски, где больше движения, тихим —
 * спокойные. Порядок по времени видео сохраняется, поэтому это добавка к оценке, а не перестановка кусков.
 */
export const ENERGY_W = 0.22;
export function pickWindows(hl: Highlights | null | undefined, needs: number[], a0: number, a1: number, noise?: () => number, want?: number[], opts?: { roles?: ShotRole[]; audible?: boolean }): number[] {
  const span = a1 - a0;
  const total = needs.reduce((x, y) => x + y, 0);
  const R = needs.length;
  if (!R) return [];
  if (hl?.score.length && total <= span + 1e-6) {
    const bonus = opts?.roles && shotBonus(hl, opts.roles);
    const audible = opts?.audible && hl.speech?.length;
    const gap = Math.min(0.5, Math.max(0, (span - total) / (R + 1)));
    // сетка начал кусков: шаг разбора (мельче — у коротких видео), но не больше ~1500 начал: у серии на час
    // иначе были бы миллионы вариантов и окно Kadro подвисало бы на минуты
    const st = Math.max(0.05, Math.min(hl.step, span / 200), span / MAX_STARTS);
    const P = Math.floor(span / st + 1e-6) + 1;
    const pos = (p: number) => a0 + p * st;
    const sc = hl.score;
    const pre = [0];
    for (const v of sc) pre.push(pre[pre.length - 1] + v);
    const at = (t: number) => clamp(Math.round(t / hl.step), 0, sc.length - 1);
    // склейка внутри куска — двоичным поиском по отсортированным склейкам (а не перебором всех на каждый вариант)
    const cutsSorted = [...hl.cuts].sort((x, y) => x - y);
    const firstAfter = (t: number) => { let lo = 0; let hi = cutsSorted.length; while (lo < hi) { const m = (lo + hi) >> 1; if (cutsSorted[m] <= t) lo = m + 1; else hi = m; } return lo; };
    // движение куска относительно этого видео: −1 (спокойнее обычного) … 1 (живее обычного)
    const act = want && hl.act?.length === sc.length ? hl.act : null;
    const preAct = [0];
    if (act) for (const v of act) preAct.push(preAct[preAct.length - 1] + v);
    const actMid = act ? quantile(act, 0.5) : 0;
    const actSpread = act ? Math.max(0.05, quantile(act, 0.9) - quantile(act, 0.1)) : 1;
    const value = (s: number, len: number, r: number) => {
      const x = at(s); const y = Math.max(x + 1, at(s + len) + 1);
      const i = firstAfter(s + 0.08);
      const cut = i < cutsSorted.length && cutsSorted[i] < s + len - 0.08;
      let v = windowValue(sc, pre, x, y) - (cut ? 0.6 : 0) + (noise ? noise() * 0.06 : 0);
      if (bonus) v += bonus(r, x, y);
      // Длину и сетку не меняем. При равной картинке предпочитаем паузы на обоих краях.
      if (audible) v -= 0.11 * (Math.min(1, cutCost(hl, s)) + Math.min(1, cutCost(hl, s + len)));
      if (act && want![r] !== undefined) {
        const rel = clamp(((preAct[y] - preAct[x]) / (y - x) - actMid) / actSpread, -1, 1);
        v += ENERGY_W * (2 * clamp(want![r], 0, 1) - 1) * rel;
      }
      return v;
    };
    // соседние куски, похожие как две капли (камера стоит, ничего не происходит), — штраф: ролик не должен повторяться
    const sigOf = new Map<string, number[] | null>();
    const sigAt = (p: number, len: number) => {
      const k = `${p}:${len}`;
      if (!sigOf.has(k)) sigOf.set(k, windowSig(hl, pos(p), len));
      return sigOf.get(k)!;
    };
    const SIM_PEN = 0.35;
    const best: Float64Array[] = [];
    const from: Int32Array[] = [];
    for (let r = 0; r < R; r++) {
      const cur = new Float64Array(P).fill(-Infinity);
      const arg = new Int32Array(P).fill(-1);
      // для каждого предела — несколько лучших прошлых кусков среди начал 0…предел (по убыванию счёта):
      // штраф за похожесть ≤ SIM_PEN, так что дальше этих кандидатов лучшего почти никогда не найти
      const prevBest = r > 0 ? best[r - 1] : null;
      const topAt: number[][] = [];
      if (prevBest) {
        let top: number[] = [];
        for (let q = 0; q < P; q++) {
          const v = prevBest[q];
          if (v > -Infinity) {
            let i = top.length;
            while (i > 0 && prevBest[top[i - 1]] < v) i--;
            if (i < TOP_K) top = [...top.slice(0, i), q, ...top.slice(i)].slice(0, TOP_K);
          }
          topAt.push(top);
        }
      }
      const rest = needs.slice(r + 1).reduce((x, y) => x + y, 0);
      for (let p = 0; p < P; p++) {
        const s = pos(p);
        if (s + needs[r] + rest > a1 + 1e-6) break;
        let prev = 0;
        if (prevBest) {
          const lim = Math.floor((s - needs[r - 1] - gap - a0) / st + 1e-6);
          if (lim < 0) continue;
          const cands = topAt[Math.min(lim, P - 1)];
          if (!cands.length) continue;
          let bv = -Infinity; let ba = -1;
          const mine = hl.sig ? sigAt(p, needs[r]) : null;
          for (const q of cands) {
            const v0 = prevBest[q];
            if (v0 <= bv) break;
            const v = mine ? v0 - SIM_PEN * sigSimilarity(mine, sigAt(q, needs[r - 1])) : v0;
            if (v > bv) { bv = v; ba = q; }
            if (!mine) break;
          }
          if (ba < 0) continue;
          prev = bv;
          arg[p] = ba;
        }
        cur[p] = prev + value(s, needs[r], r);
      }
      best.push(cur);
      from.push(arg);
    }
    let end = -1;
    best[R - 1].forEach((v, p) => { if (v > -Infinity && (end < 0 || v > best[R - 1][end])) end = p; });
    if (end >= 0) {
      const out: number[] = new Array(R);
      for (let r = R - 1, p = end; r >= 0; r--) { out[r] = pos(p); p = from[r][p]; }
      if (out.every((x) => Number.isFinite(x))) return out;
    }
  }
  // по порядку: каждое окно — в своей части видео
  const out: number[] = [];
  let prevEnd = a0;
  let cum = 0;
  const slack = Math.max(0, span - total);
  needs.forEach((len, r) => {
    const rs = a0 + cum + slack * (r / R);
    const re = rs + len + slack / R;
    const reserve = needs.slice(r + 1).reduce((x, y) => x + y, 0);
    const lo = Math.max(prevEnd, rs - (re - rs) * 0.25);
    let hi = Math.min(a1 - reserve, re + (re - rs) * 0.25);
    if (hi - lo < len) hi = Math.min(a1 - reserve, lo + len);
    const s0 = clamp(bestWindow(hl, len, lo, Math.max(hi, lo + len), noise), a0, Math.max(a0, a1 - len));
    out.push(s0);
    prevEnd = s0 + len;
    cum += len;
  });
  return out;
}

// ---------- стили ----------
export type AutoStyle = 'energy' | 'smooth' | 'cinema' | 'retro' | 'velocity' | 'pixel' | 'flash' | 'zoom3d' | 'kinetic' | 'glitch' | 'clean';
export interface AutoStyleDef {
  id: AutoStyle;
  label: string;
  hint: string;
  bpm: number;              // темп без музыки
  cut: number;              // средняя длина кадра, сек
  first: number;            // во сколько раз длиннее первый кадр (на нём надпись)
  pattern: number[];        // ритм длин кадров (множители), по кругу
  trEvery: number;          // переход на каждой n-й склейке (остальные — резкие)
  trans: TransitionType[];
  trDur: (beat: number) => number;
  color: Partial<ColorAdjust>;
  effects: Effect[];        // на всех кадрах
  accent?: Effect;          // на кадрах, которые начинаются резкой склейкой на сильную долю
  zoom: number;             // наезд на фото (1 → 1 + zoom)
  zoomVideo: number;        // наезд на видео
  fadeIn: boolean;          // ролик проявляется из чёрного
  title: { preset: string; style: Partial<TextStyle>; anim: { in?: TextAnim; out?: TextAnim } };
  swatch: string;
  // ритм и динамика (по форме музыки: громкость и дропы)
  dyn?: number;             // 0..1 — насколько громкость музыки меняет длину кадров (громче — короче)
  burst?: boolean;          // после дропа — 8 долей короткими кадрами
  accentEvery?: number;     // акцент на резкой склейке каждые столько долей от сильной (по умолчанию 8)
  accentFirst?: boolean;    // акцент и на первом кадре
  dropFx?: Effect[];        // на кадре, который начинается с дропа
  build?: number;           // наезд на кадре перед дропом (1 → 1 + build)
  punch?: number;           // «удар» масштабом на каждой доле внутри кадра
  velocity?: boolean;       // ускорение и замедление: первая половина кадра быстро, вторая — замедленно
  kinetic?: boolean;        // надпись — по слову на долю
}

export const AUTO_STYLES: AutoStyleDef[] = [
  {
    id: 'energy', label: tx('Динамичный'), hint: tx('Быстрые склейки в ритм, вспышки на сильных долях, сочный цвет'),
    bpm: 124, cut: 0.9, first: 2, pattern: [1, 1, 1, 1, 0.5, 0.5, 1, 2], trEvery: 6,
    trans: ['zoomin', 'smoothleft', 'smoothup', 'fadewhite'],
    trDur: (b) => clamp(b * 0.5, 0.2, 0.35),
    color: { preset: 'vivid', presetAmount: 0.45 }, effects: [], accent: { type: 'flash', amount: 0.3 },
    zoom: 0.12, zoomVideo: 0, fadeIn: false,
    title: { preset: 'classic', style: { font: 'Unbounded', size: 112, bold: true, uppercase: true }, anim: { in: { type: 'pop', dur: 0.35 }, out: { type: 'zoom', dur: 0.25 } } },
    swatch: 'linear-gradient(135deg,#ff3d6e,#ffb238)',
    dyn: 0.6, burst: true, accentEvery: 16, dropFx: [{ type: 'shake', amount: 0.3 }], build: 0.15,
  },
  {
    id: 'smooth', label: tx('Плавный'), hint: tx('Длинные кадры, мягкие переходы, медленные наезды'),
    bpm: 90, cut: 2.6, first: 1, pattern: [1], trEvery: 1,
    trans: ['fade', 'smoothleft', 'dissolve', 'smoothup', 'fadeslow', 'circleopen'],
    trDur: (b) => clamp(b, 0.5, 0.9),
    color: { preset: 'soft', presetAmount: 0.6 }, effects: [{ type: 'glow', amount: 0.2 }],
    zoom: 0.1, zoomVideo: 0.06, fadeIn: true,
    title: { preset: 'classic', style: { font: 'Cormorant Garamond', size: 120, bold: true }, anim: { in: { type: 'blur', dur: 0.8 }, out: { type: 'fade', dur: 0.6 } } },
    swatch: 'linear-gradient(135deg,#f6d5c8,#9db4d8)',
    dyn: 0.25,
  },
  {
    id: 'cinema', label: tx('Кино'), hint: tx('Кинополосы, цвет как в фильме, переходы через чёрное'),
    bpm: 80, cut: 3.4, first: 1, pattern: [1, 1, 2], trEvery: 2,
    trans: ['fadeblack', 'fade', 'fadeslow'],
    trDur: (b) => clamp(b, 0.5, 1),
    color: { preset: 'tealorange', presetAmount: 0.55 }, effects: [{ type: 'letterbox', amount: 0.4 }, { type: 'grain', amount: 0.1 }],
    zoom: 0.06, zoomVideo: 0.05, fadeIn: true,
    title: { preset: 'classic', style: { font: 'Montserrat', size: 66, bold: true, uppercase: true }, anim: { in: { type: 'wipe', dur: 0.8 }, out: { type: 'fade', dur: 0.6 } } },
    swatch: 'linear-gradient(135deg,#0f3b4a,#d9823b)',
    dyn: 0.2, build: 0.1,
  },
  {
    id: 'retro', label: tx('Плёнка'), hint: tx('Тёплый плёночный цвет, зерно и засветки'),
    bpm: 104, cut: 1.7, first: 1.5, pattern: [1, 1, 2, 1], trEvery: 3,
    trans: ['fadewhite', 'dissolve', 'fade'],
    trDur: (b) => clamp(b * 0.5, 0.25, 0.45),
    color: { preset: 'kodak', presetAmount: 0.65 }, effects: [{ type: 'grain', amount: 0.25 }], accent: { type: 'lightleak', amount: 0.35 },
    zoom: 0.08, zoomVideo: 0, fadeIn: false,
    title: { preset: 'classic', style: { font: 'Press Start 2P', size: 54, color: '#ffe9b0' }, anim: { in: { type: 'typewriter', dur: 0.8 }, out: { type: 'fade', dur: 0.4 } } },
    swatch: 'linear-gradient(135deg,#c9763a,#5a3d2b)',
    dyn: 0.4, accentEvery: 16,
  },
  {
    id: 'velocity', label: tx('Велосити'), hint: tx('Как в TikTok: кадр мчится и замирает в замедлении на доле, резкие склейки, вспышка на дропе'),
    bpm: 128, cut: 1.3, first: 1, pattern: [1, 1, 2, 1], trEvery: 0,
    trans: [], trDur: () => 0,
    color: { preset: 'drama', presetAmount: 0.45, contrast: 1.05 }, effects: [], accent: { type: 'flash', amount: 0.35 },
    zoom: 0, zoomVideo: 0, fadeIn: false,
    title: { preset: 'classic', style: { font: 'Dela Gothic One', size: 104, uppercase: true }, anim: { in: { type: 'pop', dur: 0.3 }, out: { type: 'zoom', dur: 0.2 } } },
    swatch: 'linear-gradient(135deg,#111827,#f43f5e 60%,#fde047)',
    dyn: 0.7, burst: true, accentEvery: 8, dropFx: [{ type: 'quake', amount: 0.3 }], velocity: true,
  },
  {
    id: 'pixel', label: tx('Пиксель'), hint: tx('Для Minecraft и пиксельных игр: кадр рассыпается на блоки, удар в ритм, тряска на дропе, пиксельная надпись'),
    bpm: 128, cut: 1.2, first: 1.5, pattern: [1, 1, 2, 1], trEvery: 3,
    trans: ['gl:KadroBlocks', 'pixelize'],
    trDur: (b) => clamp(b * 0.75, 0.3, 0.6),
    color: { preset: 'vivid', presetAmount: 0.45, contrast: 1.06 }, effects: [], accent: { type: 'flash', amount: 0.3 },
    zoom: 0.05, zoomVideo: 0, fadeIn: false,
    title: { preset: 'outline', style: { font: 'Press Start 2P', size: 64, color: '#ffffff', strokeColor: '#3f3f3f', strokeWidth: 8, uppercase: true }, anim: { in: { type: 'typewriter', dur: 0.6 }, out: { type: 'fade', dur: 0.3 } } },
    swatch: 'linear-gradient(135deg,#5a9e2f 0 33%,#86603e 33% 66%,#3d8fd8 66%)',
    dyn: 0.65, burst: true, accentEvery: 8, dropFx: [{ type: 'shake', amount: 0.35 }], punch: 0.03,
  },
  {
    id: 'flash', label: tx('Бит-флеш'), hint: tx('Очень частые склейки, белые вспышки на сильных долях, на дропе — двоение цвета'),
    bpm: 132, cut: 0.5, first: 2, pattern: [1, 1, 1, 1, 2, 1, 1, 1], trEvery: 0,
    trans: [], trDur: () => 0,
    color: { preset: 'vivid', presetAmount: 0.5, contrast: 1.05 }, effects: [], accent: { type: 'bwflash', amount: 0.4 },
    zoom: 0, zoomVideo: 0, fadeIn: false,
    title: { preset: 'classic', style: { font: 'Russo One', size: 112, uppercase: true }, anim: { in: { type: 'pop', dur: 0.25 }, out: { type: 'zoom', dur: 0.2 } } },
    swatch: 'linear-gradient(90deg,#fff 0 12%,#0f172a 12% 30%,#fff 30% 38%,#7c3aed 38% 70%,#fff 70% 76%,#0f172a 76%)',
    dyn: 0.9, burst: true, accentEvery: 8, accentFirst: true, dropFx: [{ type: 'rgbsplit', amount: 0.4 }], punch: 0.04,
  },
  {
    id: 'zoom3d', label: tx('3D-зум'), hint: tx('Переходы с объёмом и зумом, «удар» масштабом на каждую долю'),
    bpm: 112, cut: 1.4, first: 1.5, pattern: [1, 1, 2], trEvery: 2,
    trans: ['gl:CrossZoom', 'gl:Cube', 'gl:DreamyZoom', 'gl:ZoomInOut', 'gl:SimpleZoom', 'zoomin'],
    trDur: (b) => clamp(b * 0.6, 0.3, 0.5),
    color: { preset: 'cool', presetAmount: 0.4 }, effects: [], accent: { type: 'zoomin', amount: 0.35 },
    zoom: 0, zoomVideo: 0, fadeIn: false,
    title: { preset: 'classic', style: { font: 'Unbounded', size: 100, bold: true }, anim: { in: { type: 'zoom', dur: 0.4 }, out: { type: 'zoom', dur: 0.3 } } },
    swatch: 'radial-gradient(circle at 50% 50%,#a5f3fc,#3b82f6 45%,#1e1b4b)',
    dyn: 0.5, punch: 0.05, build: 0.18, accentEvery: 16,
  },
  {
    id: 'kinetic', label: tx('Текст в ритм'), hint: tx('Надпись по слову на каждую долю, потом кадры с мягкими сдвигами'),
    bpm: 110, cut: 1.6, first: 1, pattern: [1, 1, 2, 1], trEvery: 3,
    trans: ['smoothleft', 'smoothup', 'coverleft', 'slideup'],
    trDur: (b) => clamp(b * 0.5, 0.25, 0.4),
    color: { preset: 'clean', presetAmount: 0.6 }, effects: [],
    zoom: 0.08, zoomVideo: 0.04, fadeIn: false,
    title: { preset: 'classic', style: { font: 'Rubik Mono One', size: 120, uppercase: true }, anim: { in: { type: 'pop', dur: 0.2 } } },
    swatch: 'linear-gradient(135deg,#fef08a,#fb923c 55%,#111)',
    dyn: 0.5, kinetic: true,
  },
  {
    id: 'glitch', label: tx('Глитч'), hint: tx('Цифровые помехи на склейках, двоение цвета, неоновый цвет'),
    bpm: 120, cut: 0.95, first: 1.5, pattern: [1, 1, 1, 2], trEvery: 4,
    trans: ['gl:GlitchMemories', 'gl:GlitchDisplace', 'pixelize', 'hlslice'],
    trDur: (b) => clamp(b * 0.5, 0.2, 0.35),
    color: { preset: 'nightcity', presetAmount: 0.45 }, effects: [], accent: { type: 'glitch', amount: 0.4 },
    zoom: 0.06, zoomVideo: 0, fadeIn: false,
    title: { preset: 'classic', style: { font: 'Tektur', size: 104, bold: true, uppercase: true }, anim: { in: { type: 'typewriter', dur: 0.5 }, out: { type: 'fade', dur: 0.3 } } },
    swatch: 'linear-gradient(135deg,#0b1020 20%,#22d3ee 21% 40%,#0b1020 41% 60%,#f0abfc 61% 72%,#0b1020 73%)',
    dyn: 0.6, burst: true, accentEvery: 8, dropFx: [{ type: 'vhs', amount: 0.35 }],
  },
  {
    id: 'clean', label: tx('Чистый'), hint: tx('Только резкие склейки точно в долю, естественный цвет, без эффектов'),
    bpm: 100, cut: 1.8, first: 1, pattern: [1, 1, 2, 1], trEvery: 0,
    trans: [], trDur: () => 0,
    color: { preset: 'clean', presetAmount: 0.35 }, effects: [],
    zoom: 0.05, zoomVideo: 0, fadeIn: false,
    title: { preset: 'classic', style: { font: 'Onest', size: 92, bold: true }, anim: { in: { type: 'fade', dur: 0.4 }, out: { type: 'fade', dur: 0.4 } } },
    swatch: 'linear-gradient(135deg,#f8fafc,#cbd5e1)',
    dyn: 0.45,
  },
];
export const autoStyle = (id: AutoStyle): AutoStyleDef => AUTO_STYLES.find((s) => s.id === id) ?? AUTO_STYLES[0];

// ---------- сборка ----------
export interface AutoMedia { asset: MediaAsset; hl?: Highlights | null }
export interface AutoInput extends DirectorOptions {
  /** Для режиссёра по команде. Длины задаются до разметки тактов и выбора фрагментов. */
  pacing?: { slowIntro: boolean; fastCuts: boolean; gentleEnding: boolean; transitions: 'off' | 'motion' | 'flash' };
  personal?: PersonalStyle;
  media: AutoMedia[];             // видео и фото по порядку
  music?: MediaAsset | null;      // если у неё есть beats — склейки на её долях
  style: AutoStyle;
  aspect: AspectKey;
  length: number | 'auto' | 'full' | 'song'; // секунды, «сколько получится» (клип до 45 с), «весь материал» (фильм) или «вся песня» (клип под бит на всю музыку)
  title: string;
  videoSound: 'off' | 'quiet' | 'on';
  seed: number;
  /** «Весь материал»: начать с лучшего момента (1–2 с «тизер», потом по порядку) — зритель не листает дальше */
  hook?: boolean;
}
export interface AutoSummary {
  reframed?: number;
  musicIn?: number;
  analyzed?: number;
  cuts: number;
  duration: number;
  used: number;                   // сколько файлов вошло
  dropped: number;                // сколько не поместилось
  repeated: boolean;              // материала мало — кадры повторяются
  bpm: number;
  onBeats: boolean;               // склейки на долях музыки (а не по сетке темпа)
  dupes?: number;                 // «Весь материал»: сколько дублей (одно и то же снято дважды) выброшено
  hook?: boolean;                 // начинается с «тизера» — лучшего момента
  light?: number;                 // в скольких кусках выровнен свет (снято темнее или светлее остальных)
}

/** Свой ритм подстраивается под сетку новой музыки. Зум и оформление текста берём
 * из «Чистого», без случайных вспышек и эффектов других стилей. */
function styleFor(inp: AutoInput): AutoStyleDef {
  const profile = inp.personal;
  if (!profile) return autoStyle(inp.style);
  const cut = personalCut(profile);
  return {
    ...autoStyle('clean'),
    cut, first: 0, pattern: profile.seconds.map((d) => d / cut), dyn: 0,
    bpm: clamp(Math.round(cut * 2) * 60 / cut, 80, 160),
    color: profile.color,
    trEvery: profile.frequency && profile.transitions.length ? Math.max(1, Math.round(1 / profile.frequency)) : 0,
    trDur: () => profile.duration,
    trans: profile.transitions,
  };
}

/** Предсказуемые «случайные» числа: один seed — один и тот же ролик, другой — другой вариант. */
export function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** «Сколько получится» — не короче стольких секунд, если материала хватает. */
export const AUTO_MIN = 8;
/** …и не длиннее стольких (длинный ролик — выбери длину сам). */
export const AUTO_MAX = 45;
const isVideo = (a: MediaAsset) => a.kind === 'video' && a.hasVideo && a.duration >= 0.5;
const usable = (a: MediaAsset) => {
  // начало и конец видео — камера включается и выключается (дёргается, уходит в сторону): их не берём
  const edge = a.duration > 4 ? Math.min(0.4, a.duration * 0.05) : Math.min(0.2, a.duration * 0.05);
  return { a0: edge, a1: a.duration - edge, len: a.duration - 2 * edge };
};

/**
 * Сетка долей на таймлайне: 0, потом доли музыки (или ровный темп), до maxT.
 * Музыка начинается с сильной доли (первой доли такта): тогда склейки по 2, 4, 8 долей ложатся на «раз»,
 * а не на слабые доли (иначе кажется, что монтаж «невпопад»). phase — сильная доля в новой сетке (всегда 0 с музыкой).
 */
export function beatGrid(music: MediaAsset | null | undefined, bpm: number, maxT: number, peak = false): { grid: number[]; beat: number; musicIn: number; onBeats: boolean; phase: number } {
  const raw = (music?.beats ?? []).filter((b) => b >= 0 && b <= (music?.duration ?? 0)).sort((a, b) => a - b);
  const beats: number[] = [];
  for (const b of raw) if (!beats.length || b - beats[beats.length - 1] >= 0.18) beats.push(b);
  if (music && beats.length >= 8) {
    const diffs = beats.slice(1).map((b, i) => b - beats[i]);
    const beat = quantile(diffs, 0.5);
    // первая сильная доля (номер доли в такте — из формы музыки); долгое тихое вступление — пропускаем
    const phase = clamp(Math.round(music.shape?.phase ?? 0), 0, 3) % beats.length;
    const p0 = peak ? musicSection(music, beats, phase, maxT) : phase;
    const first = beats[p0];
    const musicIn = first > 0.3 ? Math.max(0, first - 0.02) : 0;
    const grid = [0, ...beats.slice(p0 + 1).map((b) => b - musicIn).filter((b) => b >= beat * 0.6)];
    const end = Math.min(maxT, music.duration - musicIn);
    while (grid[grid.length - 1] + beat <= end + 1e-6) grid.push(grid[grid.length - 1] + beat);
    return { grid: grid.filter((g) => g <= end + 1e-6), beat, musicIn, onBeats: true, phase: 0 };
  }
  const beat = 60 / (music?.bpm && music.bpm > 40 ? music.bpm : bpm);
  const end = music ? Math.min(maxT, music.duration) : maxT;
  const grid: number[] = [];
  for (let t = 0; t <= end + 1e-6; t += beat) grid.push(Math.round(t * 1e6) / 1e6);
  return { grid, beat, musicIn: 0, onBeats: false, phase: 0 };
}

/** Длина кадра в долях — ближайшая из 1, 2, 4, 8 (так склейки ложатся на сильные доли). */
function baseBeats(cut: number, beat: number): number {
  const k = cut / beat;
  return [1, 2, 4, 8].reduce((best, x) => (Math.abs(Math.log(x / k)) < Math.abs(Math.log(best / k)) ? x : best), 1);
}

/**
 * Чей кусок в каждом кадре: у файла i — counts[i] кусков, всего n кадров. Куски каждого файла раскладываются
 * равномерно по ролику («плетёнка»), соседние кадры по возможности из разных файлов. quality — какой файл
 * удачнее (он открывает ролик).
 */
export function weaveOwners(counts: number[], n: number, quality: number[] = []): number[] {
  const rank = counts.map((_, i) => i).sort((a, b) => (quality[b] ?? 0) - (quality[a] ?? 0) || a - b);
  const F = Math.max(1, counts.filter((c) => c > 0).length);
  const items: { i: number; at: number }[] = [];
  counts.forEach((c, i) => {
    const r = rank.indexOf(i);
    for (let q = 0; q < c; q++) items.push({ i, at: (q + 0.5 * (1 + r / F)) / c });
  });
  items.sort((a, b) => a.at - b.at || rank.indexOf(a.i) - rank.indexOf(b.i));
  const seq = items.slice(0, n).map((x) => x.i);
  // открывает ролик самый удачный файл
  const top = rank.find((i) => counts[i] > 0);
  const at0 = top === undefined ? -1 : seq.indexOf(top);
  if (at0 > 0) seq.unshift(...seq.splice(at0, 1));
  // два подряд из одного файла — меняем со следующим «чужим» кадром, если от этого не появится новая пара
  for (let k = 1; k < seq.length; k++) {
    if (seq[k] !== seq[k - 1]) continue;
    for (let m = k + 1; m < seq.length; m++) {
      if (seq[m] === seq[k]) continue;
      const okLeft = seq[m] !== seq[k - 1];
      const okRight = k + 1 >= seq.length || seq[m] !== seq[k + 1] || m === k + 1;
      const okBack = seq[k] !== seq[m - 1] || m - 1 === k;
      const okFwd = m + 1 >= seq.length || seq[k] !== seq[m + 1];
      if (okLeft && okRight && okBack && okFwd) { [seq[k], seq[m]] = [seq[m], seq[k]]; break; }
    }
  }
  while (seq.length < n) seq.push(seq.length ? seq[seq.length % Math.max(1, seq.length)] : 0);
  return seq;
}

export function autoEdit(base: Project, inp: AutoInput): { project: Project; summary: AutoSummary } {
  // длинный ролик (весь материал, от 2 минут) — фильм: все файлы по порядку, их лучшие куски, звук видео
  if (inp.length === 'full' || (typeof inp.length === 'number' && inp.length >= FULL_FROM)) return fullEdit(base, inp);
  const recipe = styleFor(inp);
  const st: AutoStyleDef = inp.pacing ? {
    ...recipe,
    trEvery: inp.pacing.transitions === 'off' ? 0 : inp.style === 'cinema' ? 1 : 2,
    trans: inp.pacing.transitions === 'flash' ? ['fadewhite'] : ['fade'],
    trDur: b => inp.pacing?.transitions === 'flash' ? 0.18 : clamp(b * .72, .22, .65),
  } : recipe;
  const rand = rng(inp.seed);
  const media = directMedia(inp.media.filter((m) => isVideo(m.asset) || m.asset.kind === 'image'), inp.focus);
  if (!media.length) throw new Error(tx('Нужны видео или фото'));
  const music = inp.music && (inp.music.kind === 'audio' || inp.music.hasAudio) ? inp.music : null;
  // «вся песня» — тот же клип под бит, только длиной с музыку (эдит на целый трек: аниме, игры, тревел)
  const len: number | 'auto' = inp.length === 'song' ? songSeconds(music) : inp.length;

  // сколько кадров «естественно» даёт каждый файл
  const good = media.map((m) => (isVideo(m.asset) ? goodSeconds(m.hl, usable(m.asset).a0, usable(m.asset).a1) : 0));
  // из «однообразного» видео (один вид, камера почти стоит) — меньше кусков: иначе они выглядят как повтор
  const vary = media.map((m) => (isVideo(m.asset) ? variety(m.hl, usable(m.asset).a0, usable(m.asset).a1) : 1));
  const natural = media.map((m, i) => (isVideo(m.asset) ? clamp(Math.round((good[i] / (st.cut * 2.2)) * (0.35 + 0.65 * vary[i])), 1, 5) : 1));
  const cap = media.map((m, i) => (isVideo(m.asset) ? Math.max(1, Math.floor((good[i] / (st.cut * 1.6)) * (0.45 + 0.55 * vary[i]))) : 1));
  const weight = media.map((m, i) => (isVideo(m.asset) ? (1 + Math.min(3, good[i] / (st.cut * 4))) * (0.6 + 0.8 * topScore(m.hl)) : 1));

  const maxT = len === 'auto' ? 600 : len;
  const { grid, beat, musicIn, onBeats, phase } = beatGrid(music, st.bpm, maxT, inp.peak && typeof inp.length === 'number');
  const k0 = baseBeats(st.cut, beat);
  const maxIdx = grid.length - 1;
  // форма музыки: громкость по времени ролика, дропы — на долях сетки, сильная доля такта
  const shape = onBeats ? music?.shape : undefined;
  const energyAt = (t: number) => {
    if (!shape?.energy.length) return 0.5;
    return shape.energy[clamp(Math.round((t + musicIn) / shape.step), 0, shape.energy.length - 1)];
  };
  const nearestIdx = (t: number) => grid.reduce((b, g, i) => (Math.abs(g - t) < Math.abs(grid[b] - t) ? i : b), 0);
  const dropIdx = [...new Set((shape?.drops ?? []).map((d) => d - musicIn).filter((d) => d > 0.5 && d <= grid[maxIdx]).map(nearestIdx))].filter((i) => i > 0 && i < maxIdx);
  const inBurst = (at: number) => !!st.burst && dropIdx.some((d) => at >= d && at < d + 8);
  /** Длина кадра j в долях, если он начинается с доли at: ритм стиля, громкость музыки, всплеск после дропа. */
  const kAt = (j: number, at = 0) => {
    let k = (inp.personal ? st.cut / beat : k0) * st.pattern[j % st.pattern.length];
    if (j === 0) k = Math.max(k, k0 * st.first);
    if (shape && st.dyn) k *= Math.pow(2, st.dyn * (0.5 - energyAt(grid[Math.min(at, maxIdx)])) * 2);
    if (inBurst(at)) k = Math.min(k, Math.max(1, k0 / 2));
    if (inp.pacing) {
      if (j === 0 && inp.pacing.slowIntro) k = Math.max(k, 2.6 / beat);
      else if (inp.pacing.fastCuts) k = Math.min(k, (inp.style === 'cinema' ? 1.55 : .86) / beat);
      if (inp.pacing.gentleEnding && typeof len === 'number' && len - grid[Math.min(at,maxIdx)] <= 2.6) k = Math.max(k, 2 / beat);
    }
    return Math.max(1, Math.round(k));
  };

  // сколько долей займёт ролик
  const capTotal = cap.reduce((a, b) => a + b, 0);
  let NB: number;
  if (len === 'auto') {
    // столько кадров, сколько естественно даёт материал, но не короче AUTO_MIN секунд, если материала хватает
    const want = Math.max(1, natural.reduce((a, b) => a + b, 0));
    let sum = 0;
    for (let j = 0; j < capTotal && (j < want || sum * beat < AUTO_MIN) && (j === 0 || (sum + kAt(j, sum)) * beat <= AUTO_MAX); j++) sum += kAt(j, sum);
    NB = Math.min(sum, maxIdx);
  } else {
    let i = 0;
    while (i < maxIdx && grid[i + 1] <= len + beat * 0.25) i++;
    NB = i;
  }
  // кончаем на сильной доле (кратно 4): вверх, если есть музыка и материал, иначе вниз, если это немного
  const up = Math.ceil(NB / 4) * 4;
  const down = NB - (NB % 4);
  if (NB % 4) {
    if (len === 'auto' && up <= maxIdx && (up - NB) * beat <= Math.max(1.6, 0.15 * NB * beat)) NB = up;
    // При заданной длине не теряем целые секунды ради последней сильной доли.
    else if (down >= 4 && (NB - down) * beat <= (len === 'auto' ? Math.max(1.6, 0.12 * NB * beat) : 0.5)) NB = down;
  }
  NB = Math.max(1, NB);

  // кадры: длины в долях по ритму стиля
  let ks: number[] = [];
  for (let sum = 0, j = 0; sum < NB; j++) {
    let k = Math.min(kAt(j, sum), NB - sum);
    // склейка точно на дропе и на начале музыкальной фразы (каждые 16 долей — 4 такта): на них держится ритм ролика
    const d = dropIdx.find((x) => x > sum && x < sum + k) ?? (onBeats ? [16 * Math.ceil((sum + 1) / 16)].find((x) => x > sum && x < sum + k && x - sum >= 1 && NB - x >= k0) : undefined);
    if (d !== undefined) k = d - sum;
    ks.push(k);
    sum += k;
  }
  // последний кадр не обрывается коротким: меньше ¾ обычного — сливается с предыдущим
  if (ks.length > 1 && ks[ks.length - 1] < Math.max(1, k0 * 0.75)) {
    const tail = ks.pop()!;
    const prev = ks.length - 1;
    // При двух планах лучше поделить такты, чем потерять второй исходник.
    if (prev === 0 && media.length > 1 && tail + ks[prev] >= 4) {
      const total = tail + ks[prev];
      ks = [Math.ceil(total / 2), Math.floor(total / 2)];
    } else ks[prev] += tail;
  }

  // какие файлы в какие кадры
  const count = media.map((_, i) => natural[i]);
  let N = ks.length;
  const sumOf = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  let repeated = false;
  while (sumOf(count) > N) {
    // меньше кусков из видео, где их много, потом — без самых слабых файлов
    let pick = -1;
    count.forEach((c, i) => { if (c > 1 && (pick < 0 || c / weight[i] > count[pick] / weight[pick])) pick = i; });
    if (pick >= 0) { count[pick]--; continue; }
    let weakest = -1;
    count.forEach((c, i) => { if (c > 0 && (weakest < 0 || weight[i] < weight[weakest])) weakest = i; });
    count[weakest] = 0;
  }
  while (sumOf(count) < N) {
    let pick = -1;
    count.forEach((c, i) => { if (c > 0 && c < cap[i] && (pick < 0 || weight[i] / (c + 1) > weight[pick] / (count[pick] + 1))) pick = i; });
    if (pick < 0) break;
    count[pick]++;
  }
  if (sumOf(count) < N) {
    if (len === 'auto') {
      // материала меньше, чем просили доли, — ролик короче
      N = sumOf(count);
      ks = ks.slice(0, N);
    } else {
      repeated = true;
    }
  }
  // порядок кадров: куски разных файлов вперемешку (каждый файл — равномерно по всему ролику, его куски — по времени
  // видео), два куска одного файла подряд — только если иначе нельзя; первым — самый удачный файл
  const owner = weaveOwners(repeated ? media.map((_, i) => (count[i] > 0 ? Math.ceil(N / Math.max(1, count.filter((c) => c > 0).length)) : 0)) : count, N, media.map((m) => topScore(m.hl) + (isVideo(m.asset) ? 0 : -0.05)));

  // короткие видео почти не замедляем (не меньше 0.8×), кадр видео — не длиннее куска без склеек,
  // фото — не дольше полутора обычных кадров: лишние доли — соседним кадрам
  const tdGuess = st.trEvery ? st.trDur(beat) : 0;
  const photoMax = Math.max(st.cut * 1.6, 2 * beat);
  const limits = media.map((m) => {
    if (!isVideo(m.asset)) return { can: Infinity, shot: photoMax };
    const u = usable(m.asset);
    // материала мало и кадры повторяются — куски одного видео могут пересекаться, общий предел не нужен
    return { can: repeated ? Infinity : u.len * 1.25, shot: longestShot(m.hl, u.a0, u.a1), len: repeated ? Infinity : u.len };
  });
  const slotsOf = (i: number) => owner.map((o, j) => (o === i ? j : -1)).filter((j) => j >= 0);
  const needOf = (js: number[]) => js.reduce((s, j) => s + ks[j] * beat + tdGuess, 0);
  for (let i = 0; i < media.length; i++) {
    const mine = slotsOf(i);
    if (!mine.length) continue;
    const { can, shot } = limits[i];
    const canTake = (q: number) => {
      const o = owner[q];
      const lim = limits[o];
      if (!isVideo(media[o].asset)) return (ks[q] + 1) * beat <= lim.shot + 1e-6;
      return needOf(slotsOf(o)) + beat <= (lim.len ?? Infinity) && (ks[q] + 1) * beat + tdGuess <= lim.shot + 1e-6;
    };
    const taker = (j: number) => [j + 1, j - 1, j + 2, j - 2].find((q) => q >= 0 && q < N && owner[q] !== i && canTake(q));
    for (let guard = 0; guard < 1000; guard++) {
      if (needOf(mine) > can + 1e-6) {
        // всё видео короче нужного — укорачиваем самый длинный кадр (доля уходит соседу, если он может взять)
        const j = mine.reduce((b, x) => (ks[x] > ks[b] ? x : b), mine[0]);
        if (ks[j] <= 1) break;
        const q = taker(j);
        ks[j]--;
        if (q !== undefined) ks[q]++;
        continue;
      }
      // кадр длиннее допустимого — укорачиваем, только если долю есть кому отдать (длина ролика не меняется)
      const tdHere = isVideo(media[i].asset) ? tdGuess : 0;
      const move = mine.map((j) => ({ j, q: ks[j] > 1 && ks[j] * beat + tdHere > shot + 1e-6 ? taker(j) : undefined })).find((x) => x.q !== undefined);
      if (!move) break;
      ks[move.j]--;
      ks[move.q!]++;
    }
  }

  // время кадров
  const idx: number[] = [0];
  for (const k of ks) idx.push(Math.min(maxIdx, idx[idx.length - 1] + k));
  const B = idx.map((i) => grid[i]);
  const L = ks.map((_, j) => B[j + 1] - B[j]);
  // убираем пустые кадры (могли появиться, если сетка кончилась)
  const keep = L.map((l) => l > 0.12);
  const slots = ks.map((_, j) => j).filter((j) => keep[j]);

  // переходы
  const trOff = Math.floor(rand() * Math.max(1, st.trEvery));
  const td: number[] = slots.map(() => 0);
  const trType: (TransitionType | null)[] = slots.map(() => null);
  for (let q = 0; q < slots.length - 1; q++) {
    if (!st.trEvery || (q + 1 + trOff) % st.trEvery !== 0) continue;
    const d = Math.min(st.trDur(beat), 0.45 * Math.min(L[slots[q]], L[slots[q + 1]]));
    if (d < 0.12) continue;
    td[q] = Math.round(d * 1000) / 1000;
    trType[q] = st.trans[Math.floor(rand() * st.trans.length)];
  }

  // проект
  const asp = ASPECTS[inp.aspect];
  const p: Project = {
    ...structuredClone(base),
    settings: { ...base.settings, aspect: inp.aspect, width: asp.w, height: asp.h },
    tracks: [newTrack('main')],
    updatedAt: Date.now(),
  };
  for (const m of media) if (!p.assets.some((x) => x.id === m.asset.id)) p.assets.push(m.asset);
  if (music && !p.assets.some((x) => x.id === music.id)) p.assets.push(music);
  const main = mainTrack(p);
  const frameAR = asp.w / asp.h;
  let anyContain = false;
  let zoomDir = rand() < 0.5;

  /** Длина клипа кадра: переход делится пополам — до доли и после (середина перехода — точно на доле). */
  const durOf = (j: number, q: number) => L[j] + (td[q] + (q > 0 ? td[q - 1] : 0)) / 2;

  // «велосити»: кадр видео от 2 долей делится на долю — первая часть быстро, вторая замедленно
  const VEL_FAST = 2;
  const VEL_SLOW = 0.5;
  const velSplit = (j: number, q: number): { tA: number; tB: number } | null => {
    if (!st.velocity || ks[j] < 2 || !isVideo(media[owner[j]].asset)) return null;
    const kA = Math.floor(ks[j] / 2);
    const tA = grid[Math.min(maxIdx, idx[j] + kA)] - grid[idx[j]] + (q > 0 ? td[q - 1] / 2 : 0);
    const tB = durOf(j, q) - tA;
    return tA > 0.15 && tB > 0.15 ? { tA, tB } : null;
  };
  /** Сколько секунд исходника съест кадр (при скорости 1×). */
  const srcNeed = (j: number, q: number) => { const v = velSplit(j, q); return v ? v.tA * VEL_FAST + v.tB * VEL_SLOW : durOf(j, q); };

  /** Громкость музыки под кадром j (0…1): средняя по кадру, кадр с дропа — 1. */
  const slotEnergy = (j: number) => {
    if (dropIdx.includes(idx[j])) return 1;
    const a = B[j]; const b = B[j + 1];
    let s = 0; let n = 0;
    for (let t = a; t < b; t += Math.max(0.1, (b - a) / 8)) { s += energyAt(t); n++; }
    return n ? s / n : 0.5;
  };
  // куски видео: лучшие моменты, по времени видео
  const windows = new Map<number, { start: number; speed: number }[]>();
  media.forEach((m, i) => {
    if (!isVideo(m.asset)) return;
    const mine = slots.map((j, q) => ({ j, q })).filter((x) => owner[x.j] === i);
    if (!mine.length) return;
    const u = usable(m.asset);
    const needs = mine.map((x) => srcNeed(x.j, x.q));
    const total = sumOf(needs);
    if (repeated && total > u.len) {
      // материала мало, кадры повторяются: каждое окно — в своей части видео, наложения допустимы
      const part = u.len / needs.length;
      windows.set(i, needs.map((n, r) => {
        const len = Math.min(n, u.len);
        // Ускорение может потребовать больше своей части. Оставляем место до конца файла и для замедления.
        const lo = clamp(u.a0 + part * (r - 0.25), u.a0, u.a1 - len);
        const hi = Math.min(u.a1, Math.max(u.a0 + part * (r + 1.25), lo + len));
        return { start: bestWindow(m.hl, len, lo, hi, rand), speed: len < n - 1e-6 ? Math.max(0.25, len / n) : 1 };
      }));
      return;
    }
    // видео короче нужного — чуть замедляем все его куски
    const speed = total > u.len ? Math.max(0.25, u.len / total) : 1;
    const src = needs.map((n) => Math.min(n * speed, u.len));
    // громкость музыки под каждым кадром: на дроп и громкие места — куски живее, в тихих местах — спокойнее
    const want = shape ? mine.map((x) => slotEnergy(x.j)) : undefined;
    const roles = mine.map(({ j, q }): ShotRole => {
      if (dropIdx.includes(idx[j])) return 'peak';
      if (!q) return 'opening';
      if (q === slots.length - 1) return 'ending';
    });
    const starts = pickWindows(m.hl, src, u.a0, u.a1, rand, want, {
      roles, audible: (!music || inp.videoSound !== 'off') && !st.velocity && speed === 1,
    });
    windows.set(i, starts.map((start, r) => ({ start, speed: src[r] < needs[r] * speed - 1e-6 ? Math.max(0.25, src[r] / needs[r]) : speed })));
  });
  const used = new Map<number, number>();
  let lastAccent = -Infinity;
  const every = st.accentEvery ?? 16;
  const strongAt = (at: number) => (((at - phase) % every) + every) % every === 0;

  /** Клип из файла: кадрирование, звук, цвет. */
  const makeClip = (a: MediaAsset, inT: number, speed: number, dur: number): MediaClip => {
    const c: MediaClip = newMediaClip(a);
    const ar = a.width / Math.max(1, a.height);
    // вертикальное видео в горизонтальном ролике — целиком на размытом фоне; горизонтальное в вертикальном — обрезаем по бокам, как в TikTok
    c.fit = ar && frameAR && frameAR / ar > 1.5 ? 'contain' : 'cover';
    if (c.fit === 'contain') anyContain = true;
    c.transform = { ...DEFAULT_TRANSFORM };
    if (isVideo(a)) {
      c.speed = Math.round(speed * 1e4) / 1e4;
      c.in = inT;
      c.out = Math.min(a.duration, inT + dur * c.speed);
      if (inp.videoSound === 'off' && music) { c.muted = true; c.volume = 0; } else if (inp.videoSound === 'quiet' && music) c.volume = 0.3;
      if (c.speed < 0.999 || c.speed > 1.001) c.muted = true; // ускоренный и замедленный звук звучит плохо
    } else {
      c.in = 0;
      c.out = dur;
    }
    c.color = { ...DEFAULT_COLOR, ...st.color };
    return c;
  };
  /** Масштаб во времени: наезд (z0 → z1) или «удары» на долях внутри кадра. t0 — начало кадра на таймлайне. */
  const zoomKeys = (c: MediaClip, z0: number, z1: number) => {
    c.keyframes = { scale: [{ t: c.in, v: z0, ease: 'smooth' }, { t: c.out, v: z1, ease: 'smooth' }] };
    c.transform.scale = z0;
  };
  const punchKeys = (c: MediaClip, t0: number, dur: number, amt: number) => {
    const beatsIn = grid.filter((g, gi) => g > t0 + 0.12 && g < t0 + dur - 0.12 && (((gi - phase) % 2) + 2) % 2 === 0);
    if (!beatsIn.length) return;
    const decay = Math.min(0.3, beat * 0.8);
    const keys: { t: number; v: number; ease: 'smooth' }[] = [{ t: c.in, v: 1, ease: 'smooth' }];
    for (const b of beatsIn) {
      const src = c.in + (b - t0) * c.speed;
      keys.push({ t: src - 0.01 * c.speed, v: 1, ease: 'smooth' }, { t: src + 0.06 * c.speed, v: 1 + amt, ease: 'smooth' }, { t: src + decay * c.speed, v: 1, ease: 'smooth' });
    }
    const clean = keys.filter((k, i) => i === 0 || k.t > keys[i - 1].t + 1e-4).map((k) => ({ ...k, t: Math.round(k.t * 1e4) / 1e4 }));
    c.keyframes = { scale: clean };
  };

  slots.forEach((j, q) => {
    const m = media[owner[j]];
    const a = m.asset;
    const d = durOf(j, q);
    const t0 = B[j] - (q > 0 ? td[q - 1] / 2 : 0);
    const at = idx[j];
    const hardIn = q === 0 || !td[q - 1];
    const isDrop = dropIdx.includes(at);
    const beforeDrop = dropIdx.includes(idx[j + 1]);
    let w = { start: 0, speed: 1 };
    if (isVideo(a)) {
      const n = used.get(owner[j]) ?? 0;
      used.set(owner[j], n + 1);
      w = windows.get(owner[j])?.[n] ?? { start: usable(a).a0, speed: 1 };
    }
    const vel = velSplit(j, q);
    const parts: MediaClip[] = [];
    if (vel && w.speed >= 0.6) {
      const ca = makeClip(a, w.start, VEL_FAST * w.speed, vel.tA);
      const cb = makeClip(a, ca.out, Math.max(0.25, VEL_SLOW * w.speed), vel.tB);
      ca.recutPair = cb.recutPair = true;
      zoomKeys(cb, 1, beforeDrop && st.build ? 1 + st.build : 1.08); // замедление — с лёгким наездом
      parts.push(ca, cb);
    } else {
      const c = makeClip(a, w.start, w.speed, d);
      const z = isVideo(a) ? st.zoomVideo : st.zoom;
      if (beforeDrop && st.build) zoomKeys(c, 1, 1 + st.build);
      else if (st.punch) punchKeys(c, t0, d, st.punch);
      else if (z > 0) {
        zoomDir = !zoomDir;
        if (zoomDir) zoomKeys(c, 1, 1 + z); else zoomKeys(c, 1 + z, 1);
      }
      parts.push(c);
    }
    const head = parts[0];
    const fx: Effect[] = st.effects.map((e) => ({ ...e }));
    // акцент (вспышка и т. п.) — на сильной доле фразы или дропе, но не чаще раза в 3 секунды: иначе рябит
    const accentOk = q === 0 ? !!st.accentFirst : hardIn && (isDrop || (strongAt(at) && t0 - lastAccent >= Math.max(3, 6 * beat)));
    if (st.accent && accentOk) { fx.push({ ...st.accent }); lastAccent = t0; }
    if (isDrop && st.dropFx) for (const e of st.dropFx) if (!fx.some((x) => x.type === e.type)) fx.push({ ...e });
    if (fx.length) head.effects = fx;
    for (const c of parts.slice(1)) if (st.effects.length) c.effects = st.effects.map((e) => ({ ...e }));
    const tail = parts[parts.length - 1];
    if (trType[q] && q < slots.length - 1) tail.transitionOut = { type: trType[q]!, duration: td[q] } as Transition;
    if (q === 0 && st.fadeIn) head.anim = { in: { type: 'fade', dur: Math.min(0.6, d * 0.3) } };
    if (q === slots.length - 1) tail.anim = { ...(tail.anim ?? {}), out: { type: 'fade', dur: Math.round(Math.min(1, d * 0.4) * 100) / 100 } as ClipAnim };
    main.clips.push(...parts);
  });
  layoutMain(p);
  if (anyContain) p.settings.background = 'blur';
  const last = main.clips[main.clips.length - 1] as MediaClip;
  const total = Math.round((last.start + (last.out - last.in) / last.speed) * 1000) / 1000;

  // музыка
  if (music) {
    const mc = newMediaClip(music, 0);
    mc.in = musicIn;
    mc.out = Math.min(music.duration, musicIn + total);
    const cut = music.duration - musicIn > total + 0.1;
    mc.fadeOut = cut ? Math.round(Math.min(2, total * 0.15) * 100) / 100 : 0;
    const t = newTrack('audio', tx('Музыка'));
    t.clips.push(mc);
    p.tracks.push(t);
  }

  // надпись
  const title = inp.title.trim();
  const words = title.split(/\s+/).filter(Boolean);
  if (title && st.kinetic && words.length > 1) {
    // по слову на долю (короткая надпись — по слову на две доли), в конце ролика — надпись целиком
    const preset = TEXT_PRESETS.find((x) => x.id === st.title.preset)?.style ?? {};
    const per = words.length <= 3 ? 2 : 1;
    const t = newTrack('text');
    const list = words.slice(0, 12);
    list.forEach((wd, i) => {
      const a0 = grid[Math.min(maxIdx, i * per)];
      const a1 = Math.min(total - 0.05, grid[Math.min(maxIdx, (i + 1) * per)] ?? a0 + beat * per);
      if (a1 - a0 < 0.12) return;
      const c: TextClip = newTextClip(a0, wd, { ...preset, ...st.title.style });
      c.duration = Math.round((a1 - a0 - 0.02) * 1000) / 1000;
      c.y = inp.aspect === '9:16' ? 0.42 : 0.45;
      c.anim = structuredClone(st.title.anim);
      t.clips.push(c);
    });
    const lastStart = main.clips[main.clips.length - 1].start;
    const wordsEnd = grid[Math.min(maxIdx, list.length * per)] ?? 0;
    if (total - lastStart > 1.2 && lastStart > wordsEnd + 0.5) {
      const c: TextClip = newTextClip(lastStart + 0.1, title, { ...preset, ...st.title.style, size: Math.round((st.title.style.size ?? 100) * 0.7) });
      c.duration = Math.round((total - lastStart - 0.25) * 1000) / 1000;
      c.y = inp.aspect === '9:16' ? 0.42 : 0.45;
      c.anim = { in: { type: 'pop', dur: 0.3 }, out: { type: 'fade', dur: 0.4 } };
      t.clips.push(c);
    }
    if (t.clips.length) p.tracks.push(t);
  } else if (title) {
    const preset = TEXT_PRESETS.find((x) => x.id === st.title.preset)?.style ?? {};
    const c: TextClip = newTextClip(0.15, title, { ...preset, ...st.title.style });
    const firstLen = L[slots[0]] + (slots.length > 1 ? L[slots[1]] * 0.5 : 0);
    c.duration = Math.round(clamp(firstLen - 0.2, 1.4, Math.min(4, total - 0.2)) * 1000) / 1000;
    c.y = inp.aspect === '9:16' ? 0.42 : 0.45;
    c.anim = structuredClone(st.title.anim);
    const t = newTrack('text');
    t.clips.push(c);
    p.tracks.push(t);
  }
  p.name = title || tx('Авто-ролик');
  const light = evenLight(main.clips as MediaClip[], media);

  const usedCount = new Set(slots.map((j) => owner[j])).size;
  return {
    project: p,
    summary: {
      cuts: Math.max(0, main.clips.length - 1), duration: total, used: usedCount, dropped: media.length - usedCount, repeated,
      bpm: Math.round(60 / beat), onBeats, light, musicIn, ...directorSummary(p, media, inp),
    },
  };
}

/**
 * Ровный свет: куски, снятые заметно темнее или светлее остальных (телефон пересветил окно, вечер против дня),
 * подтягиваются к середине ролика яркостью — мягко (не больше ±20%), чтобы ролик смотрелся как одна съёмка.
 * Ночная съёмка целиком остаётся ночной: равняемся на сам ролик, а не на «правильную» яркость. Возвращает, сколько поправлено.
 */
export function evenLight(clips: MediaClip[], media: AutoMedia[]): number {
  const byAsset = new Map(media.map((m) => [m.asset.id, m.hl] as const));
  const lumOf = (c: MediaClip): number | null => {
    const hl = byAsset.get(c.assetId);
    if (!hl?.lum?.length) return null;
    const a = clamp(Math.floor(c.in / hl.step), 0, hl.lum.length - 1);
    const b = clamp(Math.ceil(c.out / hl.step), a + 1, hl.lum.length);
    let sum = 0;
    for (let k = a; k < b; k++) sum += hl.lum[k];
    return sum / (b - a);
  };
  const vals = clips.map(lumOf);
  const known = vals.filter((v): v is number => v !== null && v > 4);
  if (known.length < 3) return 0;
  const target = clamp(quantile(known, 0.5), 30, 190);
  let n = 0;
  clips.forEach((c, i) => {
    const v = vals[i];
    if (v === null || v <= 4) return;
    const off = target / v;
    if (Math.abs(off - 1) < 0.12) return;
    const k = Math.round(clamp(Math.pow(off, 0.6), 0.82, 1.2) * 100) / 100;
    if (Math.abs(k - 1) < 0.03) return;
    c.color = { ...c.color, brightness: Math.round((c.color?.brightness ?? 1) * k * 100) / 100 };
    n++;
  });
  return n;
}

// ---------- фильм из всего материала ----------
/** «Весь материал»: ролик — на столько от хороших секунд всех видео (остальное — повторы, тряска, пустые места). */
export const FULL_KEEP = 0.3;
/** Длинный ролик — не длиннее стольких секунд (больше — выбери длину сам). */
export const FULL_MAX = 30 * 60;
/** Длины от стольких секунд собираются как фильм, а не как клип под музыку. */
export const FULL_FROM = 120;
export const isFullLength = (l: AutoInput['length']): boolean => l === 'full' || (typeof l === 'number' && l >= FULL_FROM);
/** «Вся песня»: длина клипа — длина музыки (без музыки — минута), не больше 10 минут. */
export const SONG_MAX = 600;
export const songSeconds = (music: MediaAsset | null | undefined): number => Math.min(SONG_MAX, music && music.duration > 1 ? music.duration : 60);

/** Файлы по порядку съёмки: у камер и телефонов имя растёт со временем (VID_20261116_…, DJI_0042, IMG_1234). */
export function shootingOrder<T extends { asset: MediaAsset }>(media: T[]): T[] {
  return [...media].sort((a, b) => a.asset.name.localeCompare(b.asset.name, undefined, { numeric: true, sensitivity: 'base' }));
}

/** Доли музыки по кругу (музыка повторяется, пока идёт ролик): время на таймлайне. */
export function loopedBeats(music: MediaAsset | null | undefined, musicIn: number, until: number): number[] {
  if (!music?.beats?.length) return [];
  const period = music.duration - musicIn;
  if (period < 4) return [];
  const one = music.beats.map((b) => b - musicIn).filter((b) => b >= 0 && b < period).sort((a, b) => a - b);
  if (one.length < 8) return [];
  const out: number[] = [];
  for (let k = 0; k * period <= until + period; k++) for (const b of one) out.push(r3(b + k * period));
  return out;
}

/**
 * Сколько секунд из каждого файла: по хорошим секундам и удачности, каждый файл — хотя бы один кадр (если ролик
 * не слишком короткий для всех), но не больше 90% самого файла. Возвращает бюджеты по порядку media.
 */
export function fullBudgets(good: number[], quality: number[], lens: number[], isVid: boolean[], target: number, shot: number, photo: number): number[] {
  const n = good.length;
  const out = new Array<number>(n).fill(0);
  const minOf = (i: number) => (isVid[i] ? Math.min(lens[i] * 0.9, shot) : photo);
  // кто влезает хотя бы одним кадром: самые удачные
  const rank = good.map((_, i) => i).sort((a, b) => quality[b] * (1 + good[b] / 60) - quality[a] * (1 + good[a] / 60) || a - b);
  let left = target;
  const inSet = new Set<number>();
  for (const i of rank) {
    const m = minOf(i);
    if (m < 0.6) continue;
    if (left - m < -0.5 && inSet.size) continue;
    out[i] = m; left -= m; inSet.add(i);
  }
  // остальное — по хорошим секундам и удачности, с пределом 90% файла
  for (let guard = 0; guard < 50 && left > 0.5; guard++) {
    const open = [...inSet].filter((i) => isVid[i] && out[i] < lens[i] * 0.9 - 0.05);
    if (!open.length) break;
    const w = open.map((i) => good[i] * (0.5 + quality[i]));
    const W = w.reduce((a, b) => a + b, 0) || open.length;
    let spent = 0;
    open.forEach((i, k) => {
      const add = Math.min(lens[i] * 0.9 - out[i], (left * (w[k] || 1)) / W);
      out[i] += add; spent += add;
    });
    left -= spent;
    if (spent < 0.05) break;
  }
  return out.map((v) => r3(v));
}

/**
 * Монтаж из всего материала (десятки файлов, минуты и часы видео): все файлы по порядку съёмки, из каждого — его
 * лучшие куски по времени видео (без наложений, без склеек и тряски внутри), длина кадра — по стилю, склейки —
 * на долях музыки (музыка идёт по кругу), звук видео остаётся, переходы — между файлами, внутри файла — резкие.
 */
export function fullEdit(base: Project, inp: AutoInput): { project: Project; summary: AutoSummary } {
  const st = styleFor(inp);
  const rand = rng(inp.seed);
  const media = directMedia(shootingOrder(inp.media.filter((m) => isVideo(m.asset) || m.asset.kind === 'image')), inp.focus);
  if (!media.length) throw new Error(tx('Нужны видео или фото'));
  const music = inp.music && (inp.music.kind === 'audio' || inp.music.hasAudio) ? inp.music : null;

  const vid = media.map((m) => isVideo(m.asset));
  const us = media.map((m) => (isVideo(m.asset) ? usable(m.asset) : { a0: 0, a1: 0, len: 0 }));
  const good = media.map((m, i) => (vid[i] ? goodSeconds(m.hl, us[i].a0, us[i].a1) : 0));
  const quality = media.map((m, i) => (vid[i] ? topScore(m.hl) : 0.45));
  const lens = us.map((u) => u.len);
  const shot = clamp(st.cut * 2, 2.2, 6);
  const photo = clamp(st.cut * 1.6, 2, 4);
  const all = lens.reduce((a, b) => a + b, 0) + media.filter((_, i) => !vid[i]).length * photo;
  const target = inp.length === 'full'
    ? clamp(good.reduce((a, b) => a + b, 0) * FULL_KEEP + media.filter((_, i) => !vid[i]).length * photo, Math.min(60, all), FULL_MAX)
    : Math.min(typeof inp.length === 'number' ? inp.length : 60, all);
  const budget = fullBudgets(good, quality, lens, vid, target, shot, photo);

  // кадры каждого файла: длины около shot (±25%), сумма — бюджет файла
  const needs: number[][] = media.map((_, i) => {
    if (!budget[i]) return [];
    if (!vid[i]) return [budget[i]];
    const k = Math.max(1, Math.round(budget[i] / shot));
    const raw = Array.from({ length: k }, (_, j) => inp.personal
      ? clamp(st.pattern[j % st.pattern.length], 0.65, 1.5) : 0.75 + rand() * 0.5);
    const s = raw.reduce((a, b) => a + b, 0);
    return raw.map((x) => r3((x / s) * budget[i]));
  });
  // куски: лучшие места каждого файла по времени
  const starts: number[][] = media.map((m, i) => (vid[i] && needs[i].length ? pickWindows(m.hl, needs[i], us[i].a0, us[i].a1, rand) : needs[i].map(() => 0)));

  const asp = ASPECTS[inp.aspect];
  const p: Project = {
    ...structuredClone(base),
    settings: { ...base.settings, aspect: inp.aspect, width: asp.w, height: asp.h },
    tracks: [newTrack('main')],
    updatedAt: Date.now(),
  };
  for (const m of media) if (!p.assets.some((x) => x.id === m.asset.id)) p.assets.push(m.asset);
  if (music && !p.assets.some((x) => x.id === music.id)) p.assets.push(music);
  const main = mainTrack(p);
  const frameAR = asp.w / asp.h;
  let anyContain = false;

  // доли музыки для склеек (музыка по кругу)
  const raw = (music?.beats ?? []).filter((b) => b >= 0).sort((a, b) => a - b);
  const p0 = clamp(Math.round(music?.shape?.phase ?? 0), 0, 3);
  const musicIn = music && raw.length > p0 && raw[p0] > 0.3 ? Math.max(0, raw[p0] - 0.02) : 0;
  const beats = loopedBeats(music, musicIn, target + 60);
  const beat = beats.length > 8 ? quantile(beats.slice(1, 64).map((b, i) => b - beats[i]), 0.5) : 60 / (music?.bpm && music.bpm > 40 ? music.bpm : st.bpm);
  let bi = 0;
  /** Конец кадра — на ближайшей доле (не дальше полудоли и не короче 1.2 с). */
  const snap = (t0: number, end: number): number => {
    if (!beats.length) return end;
    while (bi < beats.length - 1 && beats[bi + 1] <= end) bi++;
    const cands = [beats[bi], beats[bi + 1]].filter((b) => b !== undefined && b - t0 >= 1.2 && Math.abs(b - end) <= Math.max(0.25, beat * 0.55));
    if (!cands.length) return end;
    return cands.reduce((x, y) => (Math.abs(y - end) < Math.abs(x - end) ? y : x));
  };

  const makeClip = (a: MediaAsset, inT: number, dur: number): MediaClip => {
    const c: MediaClip = newMediaClip(a);
    const ar = a.width / Math.max(1, a.height);
    c.fit = ar && frameAR && frameAR / ar > 1.5 ? 'contain' : 'cover';
    if (c.fit === 'contain') anyContain = true;
    c.transform = { ...DEFAULT_TRANSFORM };
    if (isVideo(a)) {
      c.in = r3(inT);
      c.out = r3(Math.min(a.duration, inT + dur));
      if (music && inp.videoSound === 'off') { c.muted = true; c.volume = 0; } else if (music && inp.videoSound === 'quiet') c.volume = 0.3;
      // звук не обрывается щелчком на склейке
      if (a.hasAudio) { c.fadeIn = Math.min(0.08, dur / 4); c.fadeOut = Math.min(0.08, dur / 4); }
    } else {
      c.in = 0;
      c.out = r3(dur);
    }
    c.color = { ...DEFAULT_COLOR, ...st.color };
    if (st.effects.length) c.effects = st.effects.map((e) => ({ ...e }));
    return c;
  };

  // дубли: соседние по съёмке файлы, где снято одно и то же (второй-третий дубль), — оставляем лучший кусок
  const meanScore = (i: number, s0: number, len: number) => {
    const hl = media[i].hl;
    if (!hl?.score.length) return 0.5;
    const a = clamp(Math.floor(s0 / hl.step), 0, hl.score.length - 1);
    const b = clamp(Math.ceil((s0 + len) / hl.step), a + 1, hl.score.length);
    let sum = 0;
    for (let k = a; k < b; k++) sum += hl.score[k];
    return sum / (b - a);
  };
  // Дубль — только если похоже всё время (по 5 точкам), файлы примерно одной длины, и не больше трети файлов:
  // похожие пролёты дрона над одним полем или одна точка съёмки в разное время — не дубли.
  let prevShot: { i: number; r: number; sig: number[][] | null; v: number } | null = null;
  let dupes = 0;
  const maxDupes = Math.max(1, Math.floor(media.filter((_, i) => vid[i]).length / 3));
  for (let i = 0; i < media.length; i++) {
    if (!vid[i]) { prevShot = null; continue; }
    for (let r = 0; r < needs[i].length; r++) {
      const hl = media[i].hl;
      const sig = hl ? sigSeq(hl, starts[i][r], needs[i][r]) : null;
      const v = meanScore(i, starts[i][r], needs[i][r]);
      const dA = media[i].asset.duration; const dB = prevShot ? media[prevShot.i].asset.duration : 0;
      const alike = !!prevShot && prevShot.i !== i && dupes < maxDupes && Math.max(dA, dB) <= 2 * Math.min(dA, dB) && seqSimilarity(prevShot.sig, sig) > 0.92;
      if (prevShot && alike) {
        // похожие как две капли: слабый из двух — прочь (нулевая длина = кадра нет)
        if (v > prevShot.v) { needs[prevShot.i][prevShot.r] = 0; prevShot = { i, r, sig, v }; } else needs[i][r] = 0;
        dupes++;
        continue;
      }
      prevShot = { i, r, sig, v };
    }
  }
  for (let i = 0; i < media.length; i++) {
    const keep = needs[i].map((n, r) => ({ n, s: starts[i][r] })).filter((x) => x.n > 0);
    needs[i] = keep.map((x) => x.n);
    starts[i] = keep.map((x) => x.s);
  }

  let t = 0;
  let zoomDir = rand() < 0.5;
  let switches = 0;
  const trOff = Math.floor(rand() * 3);
  const order = media.map((_, i) => i).filter((i) => needs[i].length);

  let hooked = false;
  // «тизер»: самый яркий момент всего материала — первым, 1–2 секунды, со вспышкой; дальше — по порядку съёмки.
  // Так делают в TikTok и Reels: первые секунды решают, досмотрят ли ролик.
  if (inp.hook !== false && target >= 25) {
    let best: { i: number; s: number; len: number; v: number } | null = null;
    for (const i of order) {
      if (!vid[i]) continue;
      needs[i].forEach((len, r) => { const v = meanScore(i, starts[i][r], len); if (!best || v > best.v) best = { i, s: starts[i][r], len, v }; });
    }
    const b = best as { i: number; s: number; len: number; v: number } | null;
    if (b) {
      hooked = true;
      const T = clamp(shot * 0.7, 1.2, 2);
      const s0 = b.s + Math.max(0, (b.len - T) / 2);
      const c = makeClip(media[b.i].asset, s0, Math.min(T, b.len));
      c.effects = [...(c.effects ?? []), { type: 'flash', amount: 0.35 }];
      c.transitionOut = { type: 'fadewhite', duration: 0.25 } as Transition;
      main.clips.push(c);
      t += Math.min(T, b.len) - 0.25;
    }
  }
  // со звуком видео склейки — в паузах речи: начало и конец куска сдвигаются к тишине (не режем посреди слова)
  const speechAware = inp.videoSound !== 'off' || !music;
  order.forEach((i, oi) => {
    const a = media[i].asset;
    const hl = media[i].hl;
    const useSpeech = speechAware && vid[i] && !!hl?.speech?.length;
    let fileEnd = us[i].a0; // конец прошлого куска этого файла — новый не залезает на него
    needs[i].forEach((len, r) => {
      let s0 = starts[i][r] ?? 0;
      const next = vid[i] ? Math.min(us[i].a1, r + 1 < needs[i].length ? starts[i][r + 1] : us[i].a1) : Infinity;
      if (useSpeech) {
        let best = s0; let bv = Infinity;
        // начало — в паузе перед фразой (до 1.5 с от лучшего места; дальше — хуже по картинке)
        for (let x = Math.max(fileEnd, us[i].a0, s0 - 1.5); x <= Math.min(s0 + 1.5, next - len * 0.6); x += 0.05) {
          const v = cutCost(hl, x) + 0.12 * Math.abs(x - s0);
          if (v < bv) { bv = v; best = x; }
        }
        s0 = best;
      }
      // длина кадра: на доле музыки и (со звуком) в паузе речи; из видео можно взять чуть больше или меньше, но не за пределы его куска
      const room = next - s0;
      let d = len;
      const e = snap(t, t + len);
      if (e - t <= room + 1e-6 && e - t >= 0.6) d = e - t;
      if (useSpeech) {
        const cands: { d: number; beat: boolean }[] = [{ d, beat: e - t === d && beats.length > 0 }];
        // фраза важнее ровной длины кадра: кусок может быть от 0.6 до 1.8 обычной длины
        for (const b of beats) { const dd = b - t; if (dd >= len * 0.6 && dd <= len * 1.8 && dd <= room) cands.push({ d: dd, beat: true }); if (b > t + len * 1.9) break; }
        for (let dd = len * 0.6; dd <= Math.min(len * 1.8, room); dd += 0.1) cands.push({ d: dd, beat: false });
        let bv = Infinity;
        for (const c of cands) {
          if (c.d < 0.8 || c.d > room + 1e-6) continue;
          const v = cutCost(hl, s0 + c.d) + 0.25 * Math.abs(c.d - len) / len + (beats.length && !c.beat ? 0.12 : 0);
          if (v < bv) { bv = v; d = c.d; }
        }
      }
      fileEnd = s0 + d;
      const c = makeClip(a, s0, d);
      const z = vid[i] ? st.zoomVideo : Math.max(st.zoom, 0.06);
      if (z > 0) {
        zoomDir = !zoomDir;
        c.keyframes = { scale: zoomDir ? [{ t: c.in, v: 1, ease: 'smooth' }, { t: c.out, v: 1 + z, ease: 'smooth' }] : [{ t: c.in, v: 1 + z, ease: 'smooth' }, { t: c.out, v: 1, ease: 'smooth' }] };
        c.transform.scale = zoomDir ? 1 : 1 + z;
      }
      main.clips.push(c);
      // переход — только на смене файла (новое место, новая сцена), и не на каждой: иначе ролик «плывёт»
      const lastOfFile = r === needs[i].length - 1;
      let td = 0;
      if (lastOfFile && oi < order.length - 1 && st.trans.length && st.trEvery) {
        switches++;
        if ((switches + trOff) % Math.max(1, Math.min(3, st.trEvery)) === 0) {
          td = r3(clamp(st.trDur(beat), 0.2, 0.6));
          c.transitionOut = { type: st.trans[Math.floor(rand() * st.trans.length)], duration: td } as Transition;
        }
      }
      t += d - td;
    });
  });
  const first = main.clips[0] as MediaClip;
  if (st.fadeIn && first) first.anim = { in: { type: 'fade', dur: 0.6 } };
  const lastC = main.clips[main.clips.length - 1] as MediaClip;
  if (lastC) lastC.anim = { ...(lastC.anim ?? {}), out: { type: 'fade', dur: 1 } as ClipAnim };
  layoutMain(p);
  if (anyContain) p.settings.background = 'blur';
  const total = r3(lastC.start + (lastC.out - lastC.in) / lastC.speed);

  // музыка по кругу до конца ролика
  if (music) {
    const tr = newTrack('audio', tx('Музыка'));
    const period = music.duration - musicIn;
    for (let at = 0; at < total - 0.3 && period > 1; at += period) {
      const mc = newMediaClip(music, r3(at));
      mc.in = r3(musicIn);
      mc.out = r3(Math.min(music.duration, musicIn + (total - at)));
      if (inp.videoSound === 'on') mc.volume = 0.45;
      const cut = mc.out < music.duration - 0.1;
      mc.fadeOut = cut ? r3(Math.min(2.5, (mc.out - mc.in) * 0.2)) : 0.15;
      if (at > 0) mc.fadeIn = 0.15;
      tr.clips.push(mc);
    }
    p.tracks.push(tr);
  }

  const title = inp.title.trim();
  if (title) {
    const preset = TEXT_PRESETS.find((x) => x.id === st.title.preset)?.style ?? {};
    const c: TextClip = newTextClip(0.3, title, { ...preset, ...st.title.style });
    c.duration = r3(clamp((main.clips[0] ? clipLen(main.clips[0] as MediaClip) : 3) + 0.5, 2, Math.min(4.5, total - 0.4)));
    c.y = inp.aspect === '9:16' ? 0.42 : 0.45;
    c.anim = structuredClone(st.title.anim);
    const tt = newTrack('text');
    tt.clips.push(c);
    p.tracks.push(tt);
  }
  p.name = title || tx('Фильм');
  const light = evenLight(main.clips as MediaClip[], media);

  const usedCount = order.length;
  return {
    project: p,
    summary: {
      cuts: Math.max(0, main.clips.length - 1), duration: total, used: usedCount, dropped: media.length - usedCount, repeated: false,
      bpm: Math.round(60 / beat), onBeats: beats.length > 0, dupes, hook: hooked, light, musicIn, ...directorSummary(p, media, inp),
    },
  };
}
const clipLen = (c: MediaClip) => (c.out - c.in) / c.speed;

function directorSummary(project: Project, media: AutoMedia[], options: DirectorOptions) {
  const analyzed = media.filter((m) => m.hl?.meaning?.action?.length).length;
  const reframed = options.followFaces === false ? 0 : frameAutoClips(project, media);
  return { analyzed, reframed };
}
