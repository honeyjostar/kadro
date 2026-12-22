import { clipEnd, transitionDur } from './timeline';
import type { MediaAsset, MediaClip, Project } from './types';

export interface StripShot {
  clip: MediaClip;
  asset?: MediaAsset;
  start: number;
  end: number;
  changed: boolean;
}

/** На переходе границу между миниатюрами ставим в середине перекрытия. */
export function recutStrip(project: Project, changed: ReadonlySet<string>, from: number, to: number) {
  const shots: StripShot[] = [];
  const replacements: StripShot[] = [];
  const main = project.tracks.find((t) => t.kind === 'main');
  if (!main || main.hidden || !(to > from)) return { shots, replacements };
  const assets = new Map(project.assets.map((a) => [a.id, a]));
  for (const [i, clip] of main.clips.entries()) {
    if (clip.type !== 'media') continue;
    if (clip.start >= to) break;
    const start = Math.max(from, clip.start + transitionDur(main, i - 1) / 2);
    const overlap = transitionDur(main, i);
    const end = Math.min(to, overlap ? main.clips[i + 1].start + overlap / 2 : clipEnd(clip));
    if (end <= start) continue;
    const shot = { clip, start, end, asset: assets.get(clip.assetId), changed: !clip.recutPinned && changed.has(clip.id) };
    shots.push(shot);
    if (shot.changed) replacements.push(shot);
  }
  return { shots, replacements };
}

/** Первый план, начинающийся строго после курсора. Не обходим весь фильм на каждом кадре. */
function upper(shots: StripShot[], time: number): number {
  let lo = 0, hi = shots.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (shots[mid].start <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function stripIndex(shots: StripShot[], time: number): number {
  return shots.length ? Math.max(0, upper(shots, time) - 1) : -1;
}

export function replacementAt(replacements: StripShot[], time: number, direction: -1 | 1): StripShot | undefined {
  const n = replacements.length;
  if (!n) return;
  const i = upper(replacements, time);
  if (direction === 1) return replacements[i % n];
  const skipCurrent = i > 0 && replacements[i - 1].end > time;
  return replacements[(i - (skipCurrent ? 2 : 1) + n) % n];
}

/** Сохраняем короткие планы кликабельными. Для длинного фильма строим только текущую страницу. */
export function stripPage(shots: StripShot[], page: number, size: number, width: number) {
  if (!(width > 0) || size <= 0 || page < 0) return [];
  const visible = shots.slice(page * size, (page + 1) * size);
  const duration = visible.reduce((n, shot) => n + shot.end - shot.start, 0);
  const min = Math.min(26, width / Math.max(visible.length, 1));
  const free = width - visible.length * min;
  let left = 0;
  return visible.map((shot) => {
    const w = min + free * (shot.end - shot.start) / duration;
    const item = { shot, start: left / width, span: w / width, frames: stripFrames(shot, Math.max(1, Math.round(w / 60))) };
    left += w;
    return item;
  });
}

function stripFrames({ clip, asset, start, end }: StripShot, count: number): string[] {
  const thumbs = asset?.thumbs;
  if (!asset || asset.missing || !thumbs?.length) return [];
  return Array.from({ length: count }, (_, i) => {
    const t = start + (i + 0.5) * (end - start) / count;
    const raw = clip.in + (t - clip.start) * clip.speed;
    const src = asset.loop && asset.duration > 0 ? raw % asset.duration : raw;
    const index = asset.kind === 'image' ? 0 : Math.floor(src / Math.max(0.001, asset.duration) * thumbs.length);
    return thumbs[Math.min(thumbs.length - 1, Math.max(0, index))];
  });
}
