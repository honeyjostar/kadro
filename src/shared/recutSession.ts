import type { RecutVariant } from './recut';
import { mainTrack } from './timeline';
import type { Clip, MediaClip, Project } from './types';

/** Отдельно от монтажных операций: для смены флага не пересчитываем переходы и длину. */
export function withRecutPins(p: Project, pins: ReadonlySet<string>): Project {
  const main = mainTrack(p);
  if (main.locked) return p;
  const clips = main.clips.map((clip) => {
    if (clip.type !== 'media' || pins.has(clip.id) === !!clip.recutPinned) return clip;
    const c = { ...clip };
    if (pins.has(c.id)) c.recutPinned = true;
    else delete c.recutPinned;
    return c;
  });
  if (clips.every((c, i) => c === main.clips[i])) return p;
  return { ...p, tracks: p.tracks.map((t) => t === main ? { ...main, clips } : t) };
}

/** Свой монтаж из нескольких предложений. Индекс 0 — оригинал, 1…3 — версии.
 * Если две версии претендуют на пересекающиеся места, их можно просмотреть,
 * но применить только после устранения повтора. */
export function mixRecut(base: Project, variants: RecutVariant[], picks: ReadonlyMap<string, number>) {
  const main = mainTrack(base);
  const versions = variants.map((v) => ({ clips: mainTrack(v.project).clips, ids: new Set(v.changed) }));
  const changed: string[] = [];
  const conflicts = new Set<string>();
  const ranges = new Map<string, MediaClip[]>();
  const paths = new Map(base.assets.map((a) => [a.id, a.path]));
  const clips = main.clips.map((orig, i): Clip => {
    if (main.locked || orig.type !== 'media' || orig.recutPinned) return orig;
    const v = versions[(picks.get(orig.id) ?? 0) - 1];
    const c = v?.clips[i];
    if (!v?.ids.has(orig.id) || c?.id !== orig.id || c.type !== 'media') return orig;
    changed.push(c.id);
    const key = paths.get(c.assetId) ?? c.assetId;
    const used = ranges.get(key) ?? [];
    for (const other of used) {
      if (c.in < other.out - 1e-6 && other.in < c.out - 1e-6) {
        conflicts.add(c.id);
        conflicts.add(other.id);
      }
    }
    used.push(c);
    ranges.set(key, used);
    return c;
  });
  const project = changed.length ? { ...base, tracks: base.tracks.map((t) => t === main ? { ...main, clips } : t) } : base;
  return { project, changed, conflicts };
}

/** Фоновые миниатюры, волна и прокси приходят, пока идёт сравнение.
 * Нельзя заменить их снимком проекта или применить результат к другому монтажу. */
export function commitRecut(current: Project, original: Project, result: Project): Project {
  if (current.tracks !== original.tracks || current.settings !== original.settings || mainTrack(current).locked) return current;
  const target = mainTrack(result);
  if (target === mainTrack(original)) return current;
  const assets = new Map(current.assets.map((a) => [a.id, a]));
  const old = new Map(original.assets.map((a) => [a.id, a]));
  for (const c of target.clips) {
    if (c.type !== 'media') continue;
    const a = assets.get(c.assetId), o = old.get(c.assetId);
    if (!a || !o || a.path !== o.path || a.size !== o.size || a.duration !== o.duration || !!a.missing !== !!o.missing) return current;
  }
  return { ...current, tracks: current.tracks.map((t) => t.kind === 'main' ? target : t), updatedAt: Date.now() };
}
