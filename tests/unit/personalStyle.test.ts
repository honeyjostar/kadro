import { describe, expect, it } from 'vitest';
import { autoEdit, type AutoInput } from '../../src/shared/autoEdit';
import { newMediaClip, newProject, newTextClip, newTrack } from '../../src/shared/defaults';
import {
  combineStyles, parseStyleHistory, rememberStyle, sampleStyle, STYLE_HISTORY,
} from '../../src/shared/personalStyle';
import { clipDuration, layoutMain, mainTrack } from '../../src/shared/timeline';
import type { MediaAsset, MediaClip, Project } from '../../src/shared/types';

const asset = (id: string, duration = 50): MediaAsset => ({
  id, kind: 'video', path: '/private/' + id, previewPath: '/private/' + id,
  name: id, width: 1920, height: 1080, hasAudio: true, hasVideo: true, size: 12, fps: 25,
  duration, rotation: 0, proxy: 'none',
});
const main = (p: Project) => mainTrack(p).clips as MediaClip[];
function example(lengths: number[], preset = 'warm', transition = 0.3): Project {
  const p = newProject('private');
  p.assets.push(asset('private-clip'));
  lengths.forEach((d, i) => {
    const c = newMediaClip(p.assets[0]);
    c.out = d;
    c.color = { ...c.color, saturation: 0.83, preset, presetAmount: 0.51 };
    if (i !== lengths.length - 1 && transition) c.transitionOut = { type: 'fade', duration: transition };
    main(p).push(c);
  });
  layoutMain(p);
  return p;
}

const input = (reference: Project): AutoInput => ({
  media: [{ asset: asset('a') }, { asset: asset('b') }, { asset: asset('c') }],
  style: 'clean', aspect: '16:9', length: 15, title: '', videoSound: 'off', seed: 9,
  personal: sampleStyle(reference)!,
});

describe('Мой стиль', () => {
  it('только с двух планов основной дорожки, без имён, текста, файлов и пользовательских плагинов', () => {
    const p = example([2]);
    p.tracks.push({ ...newTrack('text'), clips: [newTextClip(0, 'private')] });
    expect(sampleStyle(p)).toBeNull();
    const q = example([2, 1, 3]);
    main(q)[0].transitionOut!.type = 'plug:t/private.glsl';
    main(q)[1].transitionOut!.type = 'gl:KadroFire';
    main(q)[1].transitionOut!.params = { private: 5 };
    const before = structuredClone(q);
    const s = sampleStyle(q)!;
    expect(s.transitions).toEqual(['gl:KadroFire']);
    expect(s.frequency).toBe(0.5);
    expect(JSON.stringify(s)).not.toContain('private');
    expect(q).toEqual(before);
  });

  it('измеряет интервалы между центрами переходов и переносит фильтр с его силой', () => {
    const p = example([2.4, 1.4, 2.2], 'cool', 0.4);
    main(p)[0].speed = 2;
    const s = sampleStyle(p)!;
    expect(s.seconds).toEqual([1, 1, 2]);
    expect(s.duration).toBe(0.4);
    expect(s.color).toMatchObject({ preset: 'cool', presetAmount: 0.51, saturation: 0.83 });
    expect(s.frequency).toBe(1);
  });

  it('история ограничена и не даёт длинному проекту перевесить остальные', () => {
    const fast = sampleStyle(example([1, 2], 'warm', 0))!;
    const slow = sampleStyle(example(Array(99).fill(3), 'cool', 0))!;
    const history = rememberStyle([slow], fast);
    expect(rememberStyle(parseStyleHistory(JSON.parse(JSON.stringify(history))), fast)).toEqual(history);
    const combined = combineStyles(history)!;
    expect(combined.seconds).toEqual([2, 2.5, 2, 2.5, 2, 2.5, 2, 2.5]);
    expect(combined.color.preset).toBe('warm');
    let all = history;
    for (let i = 0; i < STYLE_HISTORY; i++) all = rememberStyle(all, { ...fast, seconds: [1, 1 + i * 0.1] });
    expect(all.length).toBe(STYLE_HISTORY);
    expect(all).not.toContain(slow);
    expect(combineStyles([])).toBeNull();
  });

  it('отбрасывает повреждённые записи, ограничивает длину планов и параметры цвета', () => {
    const s = sampleStyle(example([0.1, 40]))!;
    expect(s.seconds).toEqual([0.45, 4]);
    expect(parseStyleHistory([null, 'x', {}, { ...s, seconds: [NaN, 1] }])).toEqual([]);
    const [safe] = parseStyleHistory([{ ...s, duration: 81, transitions: ['plug:private'], color: { preset: '/path', warmth: 7 }, seconds: [-3, 5] }]);
    expect(safe).toMatchObject({ duration: 0, transitions: [], frequency: 0, color: { preset: 'none', warmth: 1 }, seconds: [0.45, 4] });
  });

  it('сохраняет музыку и границы переходов, применяет цвет к новым клипам и учитывает ритм', () => {
    const music = { ...asset('track', 30), kind: 'audio' as const, beats: Array.from({ length: 60 }, (_, i) => i / 2), bpm: 120 };
    const args = { ...input(example([1.2, 1.4, 1.2], 'warm', 0.4)), music };
    const { project: p } = autoEdit(newProject(), args);
    const shots = main(p);
    expect(shots.length).toBeGreaterThan(10);
    expect(main(autoEdit(newProject(), { ...args, personal: undefined }).project).length).toBeLessThan(shots.length);
    expect(p.assets.map((a) => a.id)).toEqual(['a', 'b', 'c', 'track']);
    shots.forEach((c, i) => {
      expect(c.color).toMatchObject({ preset: 'warm', saturation: 0.83, presetAmount: 0.51 });
      const center = c.start + (shots[i - 1]?.transitionOut?.duration ?? 0) / 2;
      expect(center * 2).toBeCloseTo(Math.round(center * 2), 3);
      if (i + 1 < shots.length) {
        expect(c.transitionOut?.type).toBe('fade');
        expect(c.transitionOut!.duration).toBeLessThanOrEqual(Math.min(clipDuration(c), clipDuration(shots[i + 1])) * 0.45 + 1e-4);
      }
    });
    shots[0].color.warmth = 1;
    expect(shots[1].color.warmth).toBe(0);
    expect(args.personal!.color.warmth).toBe(0);
  });

  it('прямые склейки без музыки и в длинном фильме, длинные планы собираются реже', () => {
    const slow = input(example([3, 3], 'cool', 0));
    const fast = input(example([0.5, 0.5], 'warm', 0));
    for (const length of [15, 'full'] as const) {
      const a = main(autoEdit(newProject(), { ...slow, length, hook: false }).project);
      const b = main(autoEdit(newProject(), { ...fast, length, hook: false }).project);
      expect(a.length).toBeLessThan(b.length);
      expect(a.every((c) => !c.transitionOut && c.color.preset === 'cool')).toBe(true);
    }
  });
});
