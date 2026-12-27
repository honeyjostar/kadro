import { clipEnd, projectDuration } from './timeline';
import type { Clip, MediaAsset, Project, Track } from './types';

export type PreviewItem = { clip: Clip; track: Track; index: number; asset?: MediaAsset; end: number };

/**
 * На обычной дорожке и начало, и конец клипов идут по порядку, включая переходы.
 * Для вложенных/неотсортированных наложений сохраняем порядок рисования и полный поиск.
 * Индекс живёт до ближайшего setProject, в проект ничего не записываем.
 */
export class PreviewIndex {
  readonly duration: number;
  readonly assets: Map<string, MediaAsset>;
  private readonly rows: { items: PreviewItem[]; ordered: boolean }[] = [];

  constructor(p: Project) {
    this.duration = projectDuration(p);
    this.assets = new Map(p.assets.map(a => [a.id, a]));
    for (const track of p.tracks) {
      const items = track.clips.map((clip, index) => ({
        clip, track, index, end: clipEnd(clip), asset: clip.type === 'media' ? this.assets.get(clip.assetId) : undefined,
      }));
      const ordered = items.every((x, i) => !i ||
        (x.clip.start >= items[i - 1].clip.start && x.end >= items[i - 1].end));
      if (items.length) this.rows.push({ items, ordered });
    }
  }

  /** Включаем границы для предзагрузки. При показе стык без перекрытия принадлежит следующему клипу. */
  range(from: number, to: number, atFrame = false): PreviewItem[] {
    const found: PreviewItem[] = [];
    for (const { items, ordered } of this.rows) {
      const track = items[0].track;
      if (atFrame && (track.hidden || track.kind === 'audio')) continue;
      let i = 0;
      if (ordered) {
        let hi = items.length;
        while (i < hi) {
          const mid = (i + hi) >>> 1;
          if (items[mid].end < from) i = mid + 1;
          else hi = mid;
        }
      }
      for (; i < items.length; i++) {
        const item = items[i];
        if (item.clip.start > to) {
          if (ordered) break;
          continue;
        }
        if (atFrame ? item.end > from : item.end >= from) found.push(item);
      }
    }
    return found;
  }

  frame(t: number, epsilon: number): PreviewItem[] {
    return this.range(t + epsilon, t + epsilon, true);
  }
}
