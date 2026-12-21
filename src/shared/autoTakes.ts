// Точечная замена в собранном авто-ролике. Длина окна, скорость и склейки на таймлайне зафиксированы.
import { cutCost, sigSimilarity, windowSig, type AutoMedia, type Highlights } from './autoEdit';
import { frameAutoClips } from './autoFraming';
import { directMedia, type AutoFocus } from './director';
import { mainTrack } from './timeline';
import type { MediaClip, Project } from './types';

export interface AutoTake { start: number; reason: AutoFocus }

function reasonFor(hl: Highlights, t: number): AutoFocus {
  const m = hl.meaning;
  const i = m ? Math.min(m.v.length - 1, Math.round(t / m.step)) : -1;
  if ((m?.face?.[i] ?? 0) > 0.35 || (m?.people?.[i] ?? 0) > 0.45) return 'people';
  if ((m?.action?.[i] ?? 0) > 0.45 || (hl.act?.[Math.round(t / hl.step)] ?? 0) > 0.7) return 'action';
  if ((m?.scenic?.[i] ?? 0) > 0.4) return 'scenic';
  return 'auto';
}

/** До трёх непересекающихся альтернатив из свободных мест того же исходника. */
export function otherTakes(project: Project, clip: MediaClip, media: AutoMedia, focus?: AutoFocus): AutoTake[] {
  const main = mainTrack(project);
  if (main.locked || !main.clips.includes(clip) || media.asset.id !== clip.assetId || media.asset.kind !== 'video') return [];
  const hl = directMedia([media], focus)[0].hl;
  const len = clip.out - clip.in;
  if (!hl?.score.length || !(len > 0 && hl.step > 0)) return [];
  const ranges = main.clips.flatMap((c) => c.type === 'media' && c.assetId === clip.assetId ? [[c.in, c.out]] : []);
  for (const t of hl.cuts) ranges.push([t, t]);
  ranges.sort((a, b) => a[0] - b[0]);
  const step = Math.max(0.05, Math.min(hl.step, len / 4), media.asset.duration / 3000);
  const old = windowSig(hl, clip.in, len);
  const pool: (AutoTake & { score: number })[] = [];
  let from = 0.1;
  for (const [end, next] of [...ranges, [media.asset.duration - 0.1, media.asset.duration]]) {
    for (let t = from; t + len <= end + 1e-6; t += step) {
      const first = Math.max(0, Math.round(t / hl.step));
      const stop = Math.min(hl.score.length, Math.ceil((t + len) / hl.step));
      if (stop <= first) continue;
      const scores = hl.score.slice(first, stop);
      const mean = scores.reduce((s, v) => s + v, 0) / scores.length;
      const audio = clip.muted ? 0 : Math.min(1, cutCost(hl, t)) + Math.min(1, cutCost(hl, t + len));
      const score = mean * 0.75 + 0.25 * Math.min(...scores) - 0.1 * audio - 0.2 * sigSimilarity(old, windowSig(hl, t, len));
      pool.push({ start: t, score, reason: reasonFor(hl, t + len / 2) });
    }
    from = Math.max(from, next);
  }
  const picks: AutoTake[] = [];
  for (const { start, reason } of pool.sort((a, b) => b.score - a.score)) {
    if (picks.every((p) => Math.abs(start - p.start) >= len)) picks.push({ start, reason });
    if (picks.length === 3) break;
  }
  return picks;
}

/** Применять только к исходному клипу авто-ролика, пока пользователь сам его не менял. */
export function applyTake(project: Project, clip: MediaClip, media: AutoMedia, start: number, followFaces: boolean): Project {
  const main = mainTrack(project);
  const out = start + (clip.out - clip.in);
  if (main.locked || !main.clips.includes(clip) || media.asset.id !== clip.assetId
    || !(start >= 0 && out <= media.asset.duration && out > start)) return project;
  const c = structuredClone(clip);
  const shift = start - c.in;
  c.in = start;
  c.out = out;
  // Переносим зум и удары, но траектория лица в этом месте своя.
  if (c.keyframes) {
    delete c.keyframes.x;
    delete c.keyframes.y;
    for (const keys of Object.values(c.keyframes)) for (const k of keys) k.t += shift;
  }
  c.transform.x = c.transform.y = 0;
  if (followFaces) frameAutoClips({ ...project, tracks: [{ ...main, clips: [c] }] }, [media]);
  const tracks = project.tracks.map((tr) => tr === main ? { ...tr, clips: tr.clips.map((x) => x === clip ? c : x) } : tr);
  return { ...project, tracks, updatedAt: Date.now() };
}
