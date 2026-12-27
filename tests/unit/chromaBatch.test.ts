import { expect, it } from 'vitest';
import { applyChromaBatch, chromaTargets } from '../../src/shared/chromaBatch';
import { DEFAULT_CHROMA, newMediaClip, newProject, newTrack } from '../../src/shared/defaults';
import { sampleScreen } from '../../src/shared/screenSample';
import type { MediaAsset, MediaClip } from '../../src/shared/types';

function setup() {
  const p = newProject();
  const a = { id: 'asset', kind: 'video', duration: 3 } as MediaAsset;
  const b = { ...a, id: 'other' };
  const adjust = { ...a, id: 'adjust', adjust: true };
  p.assets.push(a, b, adjust);
  const source = newMediaClip(a), target = newMediaClip(a, 3), other = newMediaClip(b, 6);
  source.chroma = { ...DEFAULT_CHROMA, spill: 0.6, paint: { path: 'brush1.png', w: 42, h: 24 } };
  target.chroma = { ...DEFAULT_CHROMA, paint: { path: 'brush2.png', w: 42, h: 24 } };
  p.tracks[0].clips.push(source, target, other, newMediaClip(adjust, 9));
  p.tracks.push(
    { ...newTrack('video'), clips: [newMediaClip(a)] },
    { ...newTrack('video'), locked: true, clips: [newMediaClip(a)] },
    { ...newTrack('video'), hidden: true, clips: [newMediaClip(a)] },
    { ...newTrack('audio'), clips: [newMediaClip(a)] },
  );
  return { p, source, target, other };
}

it('переносит ключ, сохраняя маски кисти, исходный проект и защищённые дорожки', () => {
  const { p, source, target } = setup();
  const scope = { source };
  expect(chromaTargets(p, scope)).toEqual([target, p.tracks[1].clips[0]]);
  const next = applyChromaBatch(p, scope, source.chroma!);
  expect((next.tracks[0].clips[1] as MediaClip).chroma).toEqual({ ...target.chroma, spill: 0.6 });
  expect((next.tracks[1].clips[0] as MediaClip).chroma).toEqual({ ...DEFAULT_CHROMA, spill: 0.6 });
  expect(target.chroma?.spill).toBeUndefined();
  expect(next.tracks.slice(2)).toEqual(p.tracks.slice(2));
  expect(applyChromaBatch(next, scope, source.chroma!)).toBe(next);
});

it('выделение работает для разных файлов и пропускает корректирующие слои', () => {
  const { p, target, other } = setup();
  const selection = [target.id, other.id, p.tracks[0].clips[3].id];
  expect(chromaTargets(p, { selection })).toEqual([target, other]);
  expect(applyChromaBatch(p, { selection: [] }, DEFAULT_CHROMA)).toBe(p);
});

it('автоцвет игнорирует середину, прозрачность и редкие предметы, отказывается от пёстрого фона', () => {
  const image = (edge: (x: number) => number[]) => {
    const pixels = new Uint8ClampedArray(64 * 36 * 4);
    for (let y = 0; y < 36; y++) for (let x = 0; x < 64; x++) {
      pixels.set(x >= 4 && x < 60 && y >= 4 && y < 32 ? [255, 0, 0, 255] : edge(x), (y * 64 + x) * 4);
    }
    return sampleScreen(pixels, 64, 36);
  };
  expect(image(x => x === 0 ? [240, 230, 240, 255] : [0, 177, 64, 255])).toMatchObject({ color: '#00b140', spill: 0.45 });
  expect(image(() => [50, 70, 207, 255])?.color).toBe('#3246cf');
  expect(image(() => [180, 184, 180, 255])).toBeNull();
  expect(image(() => [0, 255, 0, 0])).toBeNull();
  expect(image(x => x < 32 ? [0, 0, 255, 255] : [0, 255, 0, 255])).toBeNull();
});
