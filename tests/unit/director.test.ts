import { describe, expect, it } from 'vitest';
import { autoEdit, beatGrid, pickWindows, type AutoInput, type Highlights } from '../../src/shared/autoEdit';
import { directMedia } from '../../src/shared/director';
import { applyTake, otherTakes } from '../../src/shared/autoTakes';
import { newMediaClip, newProject } from '../../src/shared/defaults';
import { clipDuration } from '../../src/shared/timeline';
import type { MediaAsset, MediaClip } from '../../src/shared/types';

const video: MediaAsset = {
  kind: 'video', id: 'a', name: 'movie', path: 'a', previewPath: 'a', duration: 30, width: 1920, height: 1080,
  fps: 30, hasAudio: true, hasVideo: true, rotation: 0, proxy: 'none', size: 1,
};
const series = (i: number) => Array.from({ length: 30 }, (_, j) => Math.floor(j / 10) === i ? 1 : 0);
const hl: Highlights = {
  step: 0.25, cuts: [10, 20], score: Array(120).fill(0.75),
  meaning: {
    step: 1, v: Array(30).fill(1), people: series(0), action: series(1), scenic: series(2),
    face: series(0), cx: Array(30).fill(0.7), cy: Array(30).fill(0.5),
  },
};
const song: MediaAsset = {
  ...video, id: 'b', path: 'b', kind: 'audio', hasVideo: false, duration: 50,
  beats: Array.from({ length: 100 }, (_, i) => 0.5 * i),
  shape: { step: 0.2, phase: 2, drops: [26], energy: Array.from({ length: 250 }, (_, i) => i >= 130 && i <= 190 ? 1 : 0.1) },
};
const params: AutoInput = { media: [{ asset: video, hl }], music: song, aspect: '9:16', style: 'clean', title: '', seed: 3, length: 3, videoSound: 'off' };

describe('приоритеты и акценты авто-ролика', () => {
  it.each([['people', 0], ['action', 1], ['scenic', 2]] as const)('приоритет %s выбирает соответствующий план без повторного анализа', (focus, i) => {
    const before = structuredClone(hl);
    const { project, summary } = autoEdit(newProject(), { ...params, focus });
    const first = project.tracks[0].clips[0] as MediaClip;
    expect(Math.floor((first.in + first.out) / 20)).toBe(i);
    expect(summary.analyzed).toBe(1);
    expect(hl).toEqual(before);
    if (i === 0) {
      expect(first.transform.x).toBeLessThan(0);
      const off = autoEdit(newProject(), { ...params, focus, followFaces: false });
      expect((off.project.tracks[0].clips[0] as MediaClip).transform.x).toBe(0);
    }
  });
  it('акцент на дропе, а не случайная сцена той же резкости', () => {
    const [s] = pickWindows(hl, [2], 0, 30, undefined, undefined, { roles: ['peak'] });
    expect(s).toBeGreaterThanOrEqual(10);
    expect(s + 2).toBeLessThanOrEqual(20);
  });
  it('без моделей остаётся движение, без данных не меняются оценки', () => {
    const x = { step: 1, cuts: [], score: [0.7, 0.7], act: [0.1, 0.9] };
    const [item] = directMedia([{ asset: video, hl: x }], 'action');
    expect(item.hl!.score[1]).toBeGreaterThan(item.hl!.score[0]);
    expect(directMedia([{ asset: video, hl: x }], 'people')[0].hl).toBe(x);
  });
  it('при слышимом звуке помещает обе склейки в паузы, сохраняя длительность', () => {
    const speech = Array.from({ length: 300 }, (_, i) => Math.min(Math.abs(i - 55), Math.abs(i - 75)) <= 2 ? 0 : 1);
    const [t] = pickWindows({ ...hl, speech }, [2], 0, 30, undefined, undefined, { audible: true });
    expect(Math.abs(t - 5.5)).toBeLessThan(0.2);
  });
  it('отрывок с дропом начинается на сильной доле, хватает на весь клип', () => {
    const { musicIn, grid } = beatGrid(song, 120, 15, true);
    expect(musicIn).toBeGreaterThan(18);
    expect(musicIn).toBeLessThan(26);
    expect((musicIn + 0.02) % 2).toBeCloseTo(1);
    expect(grid.slice(1).every((t) => song.beats!.some((b) => Math.abs(b - t - musicIn) < 1e-5))).toBe(true);
    const { project, summary } = autoEdit(newProject(), { ...params, peak: true, length: 15 });
    const mc = project.tracks.find((tr) => tr.kind === 'audio')!.clips[0] as MediaClip;
    expect(mc.in).toBe(musicIn);
    expect(clipDuration(mc)).toBeCloseTo(summary.duration, 2);
    expect(beatGrid(song, 120, 60, true).musicIn).toBe(beatGrid(song, 120, 60).musicIn);
    const full = autoEdit(newProject(), { ...params, peak: true, length: 'song' });
    expect(full.summary.musicIn).toBeCloseTo(0.98);
  });
  it('два коротких плана в стиле кино не сливаются в один', () => {
    const { summary } = autoEdit(newProject(), { ...params, length: 8, style: 'cinema', media: [...params.media, { asset: { ...video, id: 'v2' } }] });
    expect(summary.used).toBe(2);
    expect(summary.duration).toBeGreaterThan(7);
  });
  it('при повторе коротких видео ускорение в конце файла не сдвигает следующие склейки с долей', () => {
    const media = [6, 4].map((duration, i) => ({ asset: { ...video, duration, id: 'v' + i } }));
    const music = { ...song, beats: Array.from({ length: 90 }, (_, i) => 0.535 * i + (i % 3) * 0.005) };
    for (let seed = 0; seed < 16; seed++) {
      const { project } = autoEdit(newProject(), { ...params, media, music, length: 15, seed, style: 'velocity' });
      const clips = project.tracks[0].clips as MediaClip[];
      const mc = project.tracks.find((tr) => tr.kind === 'audio')!.clips[0] as MediaClip;
      const grid = [0, ...music.beats.map((b) => b - mc.in)];
      clips.forEach((c, i) => {
        expect(c.out).toBeGreaterThan(c.in);
        const cut = c.start + (clips[i - 1]?.transitionOut?.duration ?? 0) / 2;
        expect(Math.min(...grid.map((b) => Math.abs(b - cut)))).toBeLessThan(0.01);
      });
    }
  });
});

describe('точечная замена момента', () => {
  it('не берёт использованные места и склейки, сохраняет ритм, эффекты и масштаб', () => {
    const p = newProject();
    const a = newMediaClip(video);
    a.in = 3; a.out = 5; a.speed = 2; a.fit = 'cover';
    a.keyframes = { scale: [{ t: 3, v: 1 }, { t: 5, v: 1.15 }] };
    a.transitionOut = { type: 'fade', duration: 0.2 };
    a.effects = [{ type: 'glitch', amount: 0.3 }];
    const b = { ...newMediaClip(video), in: 10, out: 20, start: 0.8 };
    p.tracks[0].clips = [a, b];
    const picks = otherTakes(p, a, params.media[0], 'people');
    expect(picks).toHaveLength(3);
    for (const { start } of picks) {
      expect(start + 2 <= 3 || start >= 5).toBe(true);
      expect(start + 2 <= 10 || start >= 20).toBe(true);
    }
    const t = picks[0].start;
    const next = applyTake(p, a, params.media[0], t, true);
    const c = next.tracks[0].clips[0] as MediaClip;
    expect(c.in).toBe(t);
    expect(clipDuration(c)).toBeCloseTo(clipDuration(a));
    expect(c.transitionOut).toEqual(a.transitionOut);
    expect(c.effects).toEqual(a.effects);
    expect(c.keyframes!.scale![0].t).toBeCloseTo(t);
    expect(c.transform.x).toBeLessThan(0);
    expect(next.tracks[0].clips[1]).toBe(b);
    expect(a.in).toBe(3);
    expect(a.keyframes.scale![0].t).toBe(3);
    p.tracks[0].locked = true;
    expect(otherTakes(p, a, params.media[0])).toEqual([]);
    expect(applyTake(p, a, params.media[0], t, false)).toBe(p);
  });
});
