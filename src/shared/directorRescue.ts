import { seqSimilarity, sigSeq, type AutoMedia, type Highlights } from './autoEdit';
import { applyColorToPixel, effectiveColor } from './color';
import { rgbToLab } from './colorMatch';
import { recutEligible } from './recut';
import { clipDuration, clipEnd, mainTrack } from './timeline';
import type { ColorAdjust, MediaAsset, MediaClip, Project } from './types';

type RGB = [number, number, number];
export type RescueIssue =
  | { kind: 'still'; id: string; at: number; duration: number }
  | { kind: 'repeat'; id: string; at: number; first: number }
  | { kind: 'light' | 'color'; id: string; at: number; color?: ColorAdjust };
export interface RescueReport { issues: RescueIssue[]; scanned: number; skipped: number; pinned: number }

/** Проверяем только реально использованные исходники. Закреплённый план может служить образцом. */
export function rescueSources(p: Project): MediaAsset[] {
  const main = mainTrack(p);
  if (main.hidden) return [];
  const ids = new Set(main.clips.flatMap((c) => c.type === 'media' && !c.group && !c.retime ? [c.assetId] : []));
  return p.assets.filter((a) => ids.has(a.id) && a.kind === 'video' && a.hasVideo && !a.missing &&
    !a.adjust && !a.loop && !a.derived && a.duration > 0);
}

const animated = (c: MediaClip) => !!(c.anim?.in || c.anim?.out || c.autoZoom?.length ||
  Object.values(c.keyframes ?? {}).some((keys) => keys?.length));

/** Самый длинный малоподвижный отрезок, с переводом из секунд файла в секунды проекта. */
function still(c: MediaClip, hl: Highlights): RescueIssue | undefined {
  if (!hl.act?.length || animated(c) || clipDuration(c) < 4) return;
  const start = Math.ceil(c.in / hl.step);
  const end = Math.min(hl.act.length, Math.ceil(c.out / hl.step));
  let best = 0, pos = 0;
  // Четыре секунды почти неподвижной картинки или восемь с очень слабым движением.
  for (const [limit, length] of [[0.10, 4], [0.24, 8]]) {
    let a = start;
    for (let i = start; i < end; i++) {
      if (!(hl.act[i] <= limit)) { a = i + 1; continue; }
      const duration = (Math.min(c.out, (i + 1) * hl.step) - a * hl.step) / c.speed;
      if (duration >= length && duration > best) { best = duration; pos = a * hl.step; }
    }
  }
  if (best) return { kind: 'still', id: c.id, at: c.start + (pos - c.in) / c.speed, duration: best };
}

// Берём около полусекунды с каждого края. Нужны хотя бы три замера, чтобы отсеять одиночную вспышку.
function edge(c: MediaClip, hl: Highlights, tail: boolean): RGB | undefined {
  const first = Math.ceil(c.in / hl.step);
  const end = Math.min(hl.score.length, Math.ceil(c.out / hl.step));
  if (first >= end) return;
  const n = Math.min(Math.ceil((end - first) / 3), Math.max(3, Math.ceil(0.5 * c.speed / hl.step)));
  const channels: RGB = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const values: number[] = [];
    for (let j = 0; j < n; j++) {
      const i = tail ? end - j - 1 : first + j;
      const v = hl.rgb?.[3 * i + k] ?? hl.lum?.[i];
      if (v !== undefined && Number.isFinite(v)) values.push(v);
    }
    if (!values.length) return;
    channels[k] = values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
  }
  return channels;
}

function lab(rgb: RGB, color: ColorAdjust): RGB {
  const [r, g, b] = applyColorToPixel(rgb, effectiveColor(color));
  return rgbToLab(r / 255, g / 255, b / 255);
}

function jump(previous: MediaClip, c: MediaClip, left: RGB, right: RGB): RescueIssue | undefined {
  if (previous.transitionOut || previous.anim?.out || c.anim?.in || previous.grade || c.grade ||
    Math.abs(clipEnd(previous) - c.start) > 0.02) return;
  const [l, a, b] = lab(left, previous.color);
  const [l2, a2, b2] = lab(right, c.color);
  const light = Math.abs(l - l2), tint = Math.hypot(a - a2, b - b2);
  if (light < 26 && tint < 34) return;
  // Подбираем ограниченную коррекцию только следующего плана. Не создаём LUT и копий файла.
  const current = c.color;
  let best = Math.hypot(light, tint), color: ColorAdjust | undefined;
  for (const br of light >= 26 ? [0, -0.12, 0.12] : [0]) {
    for (const warmth of tint >= 34 ? [0, -0.25, 0.25] : [0]) {
      for (const saturation of tint >= 34 ? [0, -0.1] : [0]) {
        const test = { ...current, brightness: Math.max(0.3, Math.min(1.7, current.brightness + br)),
          warmth: Math.max(-1, Math.min(1, current.warmth + warmth)), saturation: Math.max(0, current.saturation + saturation) };
        const [x, y, z] = lab(right, test);
        const error = Math.hypot(l - x, a - y, b - z);
        if (error < best - 0.5) { best = error; color = test; }
      }
    }
  }
  return { kind: light >= 26 ? 'light' : 'color', id: c.id, at: c.start, color };
}

interface Shot { c: MediaClip; path: string; seq: number[][] | null; head?: RGB; tail?: RGB }

/** Сравниваем содержимое в пяти точках. Сплошной фон и два статичных одинаково тёмных плана
 * не считаем дублем по одному лишь совпадению уровня серого. */
function repeated(shot: Shot, old: Shot) {
  const a = shot.c, b = old.c;
  const span = Math.max(a.out - a.in, b.out - b.in);
  if (shot.path === old.path && Math.min(a.out, b.out) - Math.max(a.in, b.in) >= 0.9 * span) return true;
  if (Math.min(a.out - a.in, b.out - b.in) < 0.8 * span || !shot.seq || !old.seq) return false;
  if (shot.head && old.head && shot.head.some((v, k) => Math.abs(v - old.head![k]) > 25)) return false;
  return shot.seq.some((s) => Math.max(...s) - Math.min(...s) > 28) && seqSimilarity(shot.seq, old.seq) >= 0.85;
}

export function inspectRescue(p: Project, media: AutoMedia[]): RescueReport {
  const main = mainTrack(p);
  const data = new Map(media.map((m) => [m.asset.id, m]));
  const issues: RescueIssue[] = [];
  const recent: Shot[] = [];
  const exact = new Map<string, number>();
  let prev: Shot | undefined;
  let scanned = 0, pinned = 0;
  for (const c of main.clips) {
    const source = c.type === 'media' ? data.get(c.assetId) : undefined;
    const hl = source?.hl;
    if (main.hidden || c.type !== 'media' || !source || !hl?.score.length || !(hl.step > 0) || c.group || c.retime ||
      c.out <= c.in || !(c.speed > 0) || c.in >= hl.score.length * hl.step) { prev = undefined; continue; }
    scanned++;
    const path = source.asset.path;
    const shot = { c, path, head: edge(c, hl, false), tail: edge(c, hl, true),
      seq: c.out - c.in >= 3 * hl.step ? sigSeq(hl, c.in, c.out - c.in) : null };
    const key = JSON.stringify([path, c.in, c.out]);
    if (c.recutPinned) pinned++;
    else {
      const first = exact.get(key) ?? recent.find((old) => repeated(shot, old))?.c.start;
      if (first != null) issues.push({ kind: 'repeat', id: c.id, at: c.start, first });
      if (prev?.tail && shot.head) {
        const seam = jump(prev.c, c, prev.tail, shot.head);
        if (seam) issues.push(seam);
      }
      const slow = still(c, hl);
      if (slow) issues.push(slow);
    }
    if (!exact.has(key)) exact.set(key, c.start);
    // Похожие кадры ищем в соседних планах, точные повторы — на всей дорожке.
    recent.push(shot);
    if (recent.length > 32) recent.shift();
    prev = shot;
  }
  return { issues, scanned, pinned, skipped: main.clips.length - scanned };
}

/** Проект для сравнения. Ни длительность, ни звук, ни соседние дорожки не меняем. */
export function rescuePreview(p: Project, issue: RescueIssue): Project {
  const main = mainTrack(p);
  const c = main.clips.find((x) => x.id === issue.id);
  if (main.hidden || c?.type !== 'media' || !recutEligible(p, c) || issue.kind === 'repeat') return p;
  let next: MediaClip;
  if (issue.kind === 'still') {
    if (animated(c) || c.transform.scale > 3.7) return p;
    const start = Math.max(c.in, c.in + (issue.at - c.start) * c.speed);
    const end = Math.min(c.out, start + issue.duration * c.speed);
    if (!(end > start)) return p;
    next = { ...c, keyframes: { ...c.keyframes, scale: [
      { t: start, v: c.transform.scale, ease: 'smooth' }, { t: end, v: c.transform.scale * 1.07, ease: 'smooth' },
    ] } };
  } else {
    if (!issue.color || c.grade) return p;
    next = { ...c, color: { ...issue.color } };
  }
  return { ...p, tracks: p.tracks.map((t) => t !== main ? t : { ...t, clips: t.clips.map((x) => x === c ? next : x) }) };
}
