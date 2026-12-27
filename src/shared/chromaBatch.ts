import { edit } from './timeline';
import type { ChromaKey, MediaClip, Project } from './types';

export type ChromaScope = { selection: string[] } | { source: MediaClip };

export function chromaTargets(p: Project, scope: ChromaScope): MediaClip[] {
  const ids = 'selection' in scope ? new Set(scope.selection) : undefined;
  const assets = new Set(p.assets.filter(a => a.kind !== 'audio' && !a.adjust && !a.missing).map(a => a.id));
  const result: MediaClip[] = [];
  for (const track of p.tracks) {
    if (track.locked || track.hidden || (track.kind !== 'main' && track.kind !== 'video')) continue;
    for (const c of track.clips) {
      if (c.type !== 'media' || c.group || !assets.has(c.assetId)) continue;
      if ('source' in scope ? c.assetId === scope.source.assetId && c.id !== scope.source.id : ids?.has(c.id)) result.push(c);
    }
  }
  return result;
}

/** Одна правка на серию. У каждого фрагмента остаётся собственная карта кисти. */
export function applyChromaBatch(p: Project, scope: ChromaScope, key: ChromaKey): Project {
  const { color, similarity, smoothness, spill } = key;
  const changed = chromaTargets(p, scope).filter(({ chroma: c }) =>
    !c || c.color !== color || c.similarity !== similarity || c.smoothness !== smoothness || (c.spill ?? 0) !== (spill ?? 0));
  if (!changed.length) return p;
  const ids = new Set(changed.map(c => c.id));
  return edit(p, d => {
    for (const t of d.tracks) for (const c of t.clips) {
      if (c.type === 'media' && ids.has(c.id)) c.chroma = { ...c.chroma, color, similarity, smoothness, spill };
    }
  });
}
