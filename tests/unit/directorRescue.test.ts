import { describe, expect, it } from 'vitest';
import type { AutoMedia, Highlights } from '../../src/shared/autoEdit';
import { newMediaClip, newProject, newTextClip, newTrack } from '../../src/shared/defaults';
import { inspectRescue, rescuePreview, rescueSources, type RescueIssue } from '../../src/shared/directorRescue';
import { commitRecut } from '../../src/shared/recutSession';
import type { MediaAsset, MediaClip, Project } from '../../src/shared/types';

type RGB = [number, number, number];
const clip = (p: Project, i: number) => p.tracks[0].clips[i] as MediaClip;
function sample(rgb: RGB[] = [[75, 75, 75], [184, 184, 184]]) {
  const p = newProject('Review', '16:9');
  const media: AutoMedia[] = [];
  rgb.forEach((value, i) => {
    const asset: MediaAsset = { id: String(i), path: i + '.mp4', previewPath: i + '.mp4', name: String(i),
      kind: 'video', hasAudio: true, hasVideo: true, duration: 30, width: 1280, height: 720, size: 2, fps: 30, proxy: 'none', rotation: 0 };
    const c = newMediaClip(asset, i * 6);
    c.in = 3; c.out = 9;
    const hl: Highlights = { step: 0.25, cuts: [], score: Array(120).fill(0.8), act: Array(120).fill(0.5), rgb: Array(120).fill(value).flat() };
    media.push({ asset, hl });
    p.assets.push(asset);
    p.tracks[0].clips.push(c);
  });
  p.tracks.push({ ...newTrack('text'), clips: [newTextClip(0, 'Subtitle')] });
  const issues = () => inspectRescue(p, media).issues;
  return { p, media, issues };
}

describe('Спасатель монтажа', () => {
  it('проверяет только видимые исходные видео, сохраняет закреплённый план как образец', () => {
    const { p, media } = sample();
    clip(p, 0).recutPinned = true;
    const report = inspectRescue(p, media);
    expect(report).toMatchObject({ scanned: 2, pinned: 1, skipped: 0, issues: [{ kind: 'light', at: 6 }] });
    p.assets[1].missing = true;
    expect(rescueSources(p)).toEqual([p.assets[0]]);
    p.tracks[0].hidden = true;
    expect(rescueSources(p)).toEqual([]);
    expect(inspectRescue(p, media).issues).toEqual([]);
  });

  it('изменяет яркость только входящего клипа с сохранением времени, звука, оформления и соседей', () => {
    const { p, issues } = sample();
    const before = structuredClone(p);
    const preview = rescuePreview(p, issues()[0]);
    expect(p).toEqual(before);
    expect(clip(preview, 0)).toBe(clip(p, 0));
    expect(preview.tracks[1]).toBe(p.tracks[1]);
    expect(clip(preview, 1)).toEqual({ ...clip(p, 1), color: { ...clip(p, 1).color, brightness: 0.88 } });
    expect(commitRecut(p, p, preview).tracks).toEqual(preview.tracks);
    const changed = structuredClone(p);
    expect(commitRecut(changed, p, preview)).toBe(changed);
  });

  it('обнаруживает разницу оттенка при сходной яркости, игнорирует плавный переход и ручной LUT', () => {
    const { p, issues } = sample([[180, 125, 62], [65, 140, 190]]);
    expect(issues()[0]).toMatchObject({ kind: 'color', at: 6 });
    const adjusted = clip(rescuePreview(p, issues()[0]), 1).color;
    expect(adjusted.warmth).toBeGreaterThan(0);
    expect(adjusted.brightness).toBe(1);
    clip(p, 0).transitionOut = { type: 'fade', duration: 0.4 };
    expect(issues()).toEqual([]);
    delete clip(p, 0).transitionOut;
    clip(p, 1).grade = { lut: { name: 'my', path: 'my.cube', amount: 0.5 } };
    expect(issues()).toEqual([]);
  });

  it('не реагирует на одиночную вспышку, цвет измеряет на краях обрезанного участка', () => {
    const { media, issues } = sample([[90, 90, 90], [90, 90, 90]]);
    media[1].hl!.rgb!.fill(255, 0, 3 * 12);
    media[1].hl!.rgb!.fill(255, 3 * 36);
    media[1].hl!.rgb!.fill(252, 3 * 13, 3 * 14);
    expect(issues()).toEqual([]);
  });

  it('учитывает скорость и смещение, ставит ключи только на неподвижном фрагменте и бережёт ручные', () => {
    const { p, media, issues } = sample([[90, 90, 90]]);
    const c = clip(p, 0);
    c.speed = 0.5;
    media[0].hl!.act!.fill(0, 16, 25);
    expect(issues()).toEqual([{ kind: 'still', at: 2, duration: 4.5, id: c.id }]);
    const preview = rescuePreview(p, issues()[0]);
    expect(clip(preview, 0).keyframes?.scale).toEqual([{ t: 4, v: 1, ease: 'smooth' }, { t: 6.25, v: 1.07, ease: 'smooth' }]);
    expect(c.keyframes).toBeUndefined();
    c.keyframes = { x: [{ t: 4, v: 0.1 }] };
    expect(issues()).toEqual([]);
  });

  it('распознаёт повторы между файлами по последовательности, не путает однотонные планы', () => {
    const { p, media, issues } = sample([[90, 90, 90], [90, 90, 90]]);
    for (const { hl } of media) hl!.sig = Array(120 * 16).fill(90);
    expect(issues()).toEqual([]);
    for (const { hl } of media) hl!.sig = hl!.sig!.map((n, i) => n + (i % 16) * 4);
    expect(issues()).toEqual([{ kind: 'repeat', id: clip(p, 1).id, at: 6, first: 0 }]);
    media[1].hl!.sig!.fill(215, 16 * 21, 16 * 26);
    expect(issues()).toEqual([]);
    clip(p, 1).assetId = clip(p, 0).assetId;
    expect(issues()[0].kind).toBe('repeat');
  });

  it('не применяет правки к защищённым, связанным или заблокированным планам', () => {
    const { p, media, issues } = sample();
    const change: RescueIssue = issues()[0];
    clip(p, 1).recutPinned = true;
    expect(inspectRescue(p, media).issues).toEqual([]);
    expect(rescuePreview(p, change)).toBe(p);
    delete clip(p, 1).recutPinned;
    p.tracks[0].locked = true;
    expect(rescuePreview(p, change)).toBe(p);
    p.tracks[0].locked = false;
    p.tracks[1].clips[0].follow = { target: clip(p, 1).id, scale: true };
    expect(rescuePreview(p, change)).toBe(p);
  });
});
