import { describe, expect, it } from 'vitest';
import { newMediaClip, newProject, newTrack } from '../../src/shared/defaults';
import { recutStrip, replacementAt, stripIndex, stripPage } from '../../src/shared/recutStrip';
import { layoutMain } from '../../src/shared/timeline';
import type { MediaAsset } from '../../src/shared/types';

function sample() {
  const project = newProject('Река');
  const asset: MediaAsset = {
    id: 'a', name: 'Река', kind: 'video', width: 1280, height: 720, fps: 30, duration: 10, proxy: 'none',
    path: 'a.mp4', previewPath: 'a.mp4', rotation: 0, hasVideo: true, hasAudio: true, size: 12,
    thumbs: Array.from({ length: 10 }, (_, i) => String(i) + '.jpg'),
  };
  const clips = Array.from({ length: 4 }, (_, i) => ({ ...newMediaClip(asset), in: 2 * i, out: 2 * (i + 1) }));
  clips[0].transitionOut = { type: 'fade', duration: 0.4 };
  clips[1].recutPinned = true;
  project.assets.push(asset);
  project.tracks[0].clips = clips;
  const overlay = newMediaClip(asset);
  project.tracks.push({ ...newTrack('video'), clips: [overlay] });
  layoutMain(project);
  const changed = new Set([clips[0].id, clips[1].id, clips[3].id, overlay.id]);
  return { project, clips, asset, changed };
}

describe('лента замен', () => {
  it('в кадре только основная дорожка и выбранный участок, граница — в середине перехода', () => {
    const { project, clips, changed } = sample();
    const before = structuredClone(project);
    const { shots, replacements } = recutStrip(project, changed, 1, 5);
    expect(shots.map((s) => [s.start, s.end])).toEqual([[1, 1.8], [1.8, 3.6], [3.6, 5]]);
    expect(stripIndex(shots, 1.799)).toBe(0);
    expect(stripIndex(shots, 1.8)).toBe(1);
    expect(stripIndex(shots, 5)).toBe(2);
    expect(replacements.map((s) => s.clip.id)).toEqual([clips[0].id]);
    expect(project).toEqual(before);
    const pinned = recutStrip(project, changed, 1.8, 3.6);
    expect(pinned.shots).toHaveLength(1);
    expect(pinned.replacements).toHaveLength(0);
  });

  it('не показывает скрытую дорожку, пустую выборку и кадры за границей участка', () => {
    const { project, changed } = sample();
    expect(recutStrip(project, changed, 1, 1).shots).toEqual([]);
    expect(recutStrip(project, changed, 9, 10).shots).toEqual([]);
    project.tracks[0].hidden = true;
    const { shots, replacements } = recutStrip(project, changed, 0, 7);
    expect(shots).toEqual([]);
    expect(stripIndex(shots, 0)).toBe(-1);
    expect(replacementAt(replacements, 0, 1)).toBeUndefined();
  });

  it('обе стрелки обходят замены по кругу, пропуская оригиналы и закреплённые планы', () => {
    const { project, changed, clips } = sample();
    const { replacements } = recutStrip(project, changed, 0, 7.6);
    const hop = (t: number, dir: 1 | -1) => replacementAt(replacements, t, dir)?.clip.id;
    expect(hop(0, -1)).toBe(clips[3].id);
    expect(hop(0, 1)).toBe(clips[3].id);
    expect(hop(1.8, -1)).toBe(clips[0].id);
    expect(hop(3.9, 1)).toBe(clips[3].id);
    expect(hop(5.6, -1)).toBe(clips[0].id);
    expect(hop(7.5, 1)).toBe(clips[0].id);
    expect(replacementAt(replacements.slice(0, 1), 0.1, -1)?.clip.id).toBe(clips[0].id);
  });

  it('выбирает готовые миниатюры по исходному времени с учётом скорости и обрезки', () => {
    const { project, clips, changed, asset } = sample();
    clips[0].in = 2; clips[0].out = 8; clips[0].speed = 2;
    layoutMain(project);
    const frames = () => stripPage(recutStrip(project, changed, 1, 2).shots, 0, 10, 120)[0].frames;
    expect(frames()).toEqual(['4.jpg', '5.jpg']);
    asset.missing = true;
    expect(frames()).toEqual([]);
    asset.missing = false;
    delete asset.thumbs;
    expect(frames()).toEqual([]);
  });

  it('строит лишь видимую страницу длинной дорожки и отдаёт ей всю ширину', () => {
    const { project, clips, changed } = sample();
    project.tracks[0].clips = Array.from({ length: 3001 }, (_, i) => ({
      ...clips[2], id: String(i), in: 0, out: i % 2 ? 2 : 0.1,
    }));
    layoutMain(project);
    const { shots } = recutStrip(project, changed, 0, 10000);
    const index = stripIndex(shots, 3123.5);
    const page = stripPage(shots, Math.floor(index / 12), 12, 680);
    expect(page).toHaveLength(12);
    expect(page[index % 12].shot.clip.id).toBe(String(index));
    expect(page.reduce((w, entry) => w + entry.span, 0)).toBeCloseTo(1);
    expect(page.every((entry) => entry.span * 680 >= 26)).toBe(true);
    expect(stripPage(shots, 250, 12, 680)).toHaveLength(1);
    expect(stripPage(shots, 0, 12, 0)).toEqual([]);
  });
});
