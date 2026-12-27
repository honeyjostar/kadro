import { describe, expect, it } from 'vitest';
import { newMediaClip, newProject, newTextClip, newTrack } from '../../src/shared/defaults';
import { PreviewIndex } from '../../src/shared/previewIndex';
import { clipEnd, projectDuration } from '../../src/shared/timeline';
import type { MediaAsset } from '../../src/shared/types';

const asset = { id: 'm', kind: 'video', duration: 3 } as MediaAsset;

describe('индекс предпросмотра', () => {
  it('совпадает с полным обходом при переходах, перемотке и вложенных наложениях', () => {
    const p = newProject();
    p.assets.push(asset);
    const a = newMediaClip(asset), b = newMediaClip(asset, 2.5), c = newMediaClip(asset, 4);
    b.speed = 2;
    p.tracks[0].clips.push(a, b, c);
    p.tracks.push(
      { ...newTrack('video'), clips: [newMediaClip(asset, 2), newMediaClip(asset, 0)] },
      { ...newTrack('video'), clips: [newMediaClip(asset), { ...newMediaClip(asset, 1), out: 0.3 }] },
      { ...newTrack('text'), clips: [newTextClip(1)] },
      { ...newTrack('video'), hidden: true, clips: [newMediaClip(asset)] },
      { ...newTrack('audio'), clips: [newMediaClip(asset)] },
    );
    const index = new PreviewIndex(p);
    expect(index.duration).toBe(projectDuration(p));
    const eps = 1e-6;
    for (const t of [0, 0.5, 1, 1.3, 2.5 - eps, 2.5, 3, 4, 7, 8, 3.5, 2.8, 1.1, 0]) {
      const expected = p.tracks.flatMap(track => track.hidden || track.kind === 'audio' ? []
        : track.clips.filter(c => t >= c.start - eps && t < clipEnd(c) - eps));
      expect(index.frame(t, eps).map(x => x.clip.id)).toEqual(expected.map(c => c.id));
      expect(index.range(t - 1, t + 3).map(x => x.clip.id)).toEqual(p.tracks.flatMap(track =>
        track.clips.filter(c => c.start <= t + 3 && clipEnd(c) >= t - 1).map(c => c.id)));
    }
    const cut = index.frame(4, eps).filter(x => x.track.kind === 'main');
    expect(cut).toHaveLength(1);
    expect(cut[0]).toMatchObject({ clip: c, index: 2, asset });
  });

  it('на точном стыке загружает оба клипа и показывает только второй, после правки обновляет границы', () => {
    const p = newProject();
    const a = newMediaClip(asset), b = newMediaClip(asset, 3);
    p.tracks[0].clips.push(a, b);
    const index = new PreviewIndex(p);
    expect(index.range(3, 3).map(x => x.clip)).toEqual([a, b]);
    expect(index.frame(3, 0).map(x => x.clip)).toEqual([b]);
    const d = structuredClone(p);
    d.tracks[0].clips.pop();
    expect(new PreviewIndex(d).frame(3, 0)).toEqual([]);
    expect(index.duration).toBe(6);
  });
});
