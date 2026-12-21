import { describe, expect, it } from 'vitest';
import type { AutoMedia, Highlights } from '../../src/shared/autoEdit';
import { newMediaClip, newProject, newTextClip, newTrack } from '../../src/shared/defaults';
import { recutEligible, recutFrameKey, recutVariants } from '../../src/shared/recut';
import { clipDuration } from '../../src/shared/timeline';
import type { MediaAsset, MediaClip, Project } from '../../src/shared/types';

const opts = { otherSources: false, followFaces: true };
const asset = (id: string, duration = 32): MediaAsset => ({
  id, duration, name: id, path: id + '.mp4', previewPath: id + '.mp4', kind: 'video', hasAudio: true, hasVideo: true,
  width: 1920, height: 1080, fps: 30, size: 1, rotation: 0, proxy: 'none',
});

function fixture() {
  const p = newProject('Тест', '9:16');
  const a = asset('a');
  const c = newMediaClip(a);
  c.in = 30; c.out = 32; c.fit = 'cover';
  p.assets.push(a);
  p.tracks[0].clips.push(c);
  const series = (i: number) => Array.from({ length: 32 }, (_, j) => Math.floor(j / 10) === i ? 1 : 0);
  const hl: Highlights = {
    step: 0.25, cuts: [10, 20, 30], score: Array(128).fill(0.75),
    meaning: {
      step: 1, v: Array(32).fill(1), people: series(0), action: series(1), scenic: series(2),
      cx: Array(32).fill(0.75), cy: Array(32).fill(0.5), face: series(0),
    },
  };
  const media: AutoMedia[] = [{ asset: a, hl }];
  const run = (options = opts) => recutVariants(p, [c.id], media, options);
  return { p, c, a, hl, media, run };
}
const shot = (p: Project, i = 0) => p.tracks[0].clips[i] as MediaClip;

describe('режиссёрская правка', () => {
  it('три разных акцента из одного разбора, в исходном проекте ничего не изменилось', () => {
    const { p, c, media, run } = fixture();
    const before = structuredClone({ p, media });
    const versions = run();
    expect(versions.map((v) => v.focus)).toEqual(['people', 'action', 'scenic']);
    versions.forEach(({ project, changed }, i) => {
      const n = shot(project);
      expect(changed).toEqual([c.id]);
      expect(n.in).toBeGreaterThanOrEqual(i * 10);
      expect(n.out).toBeLessThanOrEqual((i + 1) * 10);
      expect(n.out - n.in).toBeCloseTo(2, 8);
      expect(n.transform.x < 0).toBe(i === 0);
    });
    expect({ p, media }).toEqual(before);
  });

  it('сохраняет хронометраж, ручные ключи, переход, музыку, титры и соседние клипы', () => {
    const { p, c, a, run } = fixture();
    c.speed = 2;
    c.transitionOut = { type: 'fade', duration: 0.25 };
    c.volume = 0.42;
    c.effects = [{ type: 'shake', amount: 0.3 }];
    c.keyframes = { x: [{ t: 30.5, v: 0.14 }], scale: [{ t: 31, v: 1.4 }] };
    c.recutFrame = recutFrameKey(c);
    c.keyframes.x![0].v = 0.15; // подвинули один ключ после сборки
    c.autoZoom = [31];
    const next = { ...newMediaClip(a, 0.75), in: 4, out: 9 };
    p.tracks[0].clips.push(next);
    p.tracks.push({ ...newTrack('text'), clips: [newTextClip(0, 'Каникулы')] }, newTrack('audio'));
    const { project } = run()[0];
    const n = shot(project);
    expect(n.keyframes!.x).toEqual([{ t: n.in + 0.5, v: 0.15 }]);
    expect(n.keyframes!.scale).toEqual([{ t: n.in + 1, v: 1.4 }]);
    expect(n.autoZoom).toEqual([n.in + 1]);
    expect(n).toMatchObject({ speed: 2, start: 0, transitionOut: c.transitionOut, volume: c.volume, effects: c.effects });
    expect(clipDuration(n)).toBeCloseTo(clipDuration(c), 8);
    expect(shot(project, 1)).toBe(next);
    expect(project.tracks[1]).toBe(p.tracks[1]);
    expect(project.tracks[2]).toBe(p.tracks[2]);
    expect(project.assets).toBe(p.assets);
  });

  it('различает автоматическую проводку и правку положения после повторного открытия проекта', () => {
    const { p, c, media, run } = fixture();
    c.transform.x = 0.4;
    c.keyframes = { x: [{ t: 30, v: 0.4 }] };
    c.recutFrame = recutFrameKey(c);
    const auto = shot(run()[0].project);
    expect(auto.transform.x).toBeLessThan(0);
    expect(auto.recutFrame).toBe(recutFrameKey(auto));
    const reset = shot(run({ ...opts, followFaces: false })[0].project);
    expect(reset.transform.x).toBe(0);
    expect(reset.keyframes?.x).toBeUndefined();
    const reloaded: Project = JSON.parse(JSON.stringify(p));
    shot(reloaded).transform.y = 0.1;
    const manual = shot(recutVariants(reloaded, [c.id], media, opts)[0].project);
    expect(manual.transform).toEqual(shot(reloaded).transform);
    expect(manual.keyframes!.x![0].v).toBe(0.4);
  });

  it('не использует занятые секунды, внутренние склейки и повторяющиеся версии', () => {
    const { p, c, a, hl, run } = fixture();
    p.tracks.push({ ...newTrack('video'), clips: [{ ...newMediaClip(a), in: 0, out: 26 }] });
    hl.cuts = [27, 29];
    const versions = run();
    expect(versions).toHaveLength(1);
    expect(shot(versions[0].project)).toMatchObject({ in: 27, out: 29 });
    hl.cuts.push(28);
    expect(run()).toEqual([]);
    expect(recutVariants(p, [c.id], [], opts)).toEqual([]);
  });

  it('без размеченных тем даёт разные участки и предпочитает паузы в речи', () => {
    const { hl, run } = fixture();
    delete hl.meaning;
    hl.speech = Array.from({ length: 320 }, (_, i) => Math.min(Math.abs(i - 55), Math.abs(i - 75)) <= 2 ? 0 : 1);
    const versions = run();
    expect(versions).toHaveLength(3);
    const starts = versions.map((v) => shot(v.project).in);
    expect(starts[0]).toBeCloseTo(5.5);
    starts.sort((a, b) => a - b);
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(2);
    expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(2);
  });

  it('пакетная замена не дублирует соседей и остаётся в границах выделения', () => {
    const { c, p, a, media } = fixture();
    const b = { ...newMediaClip(a, 2), in: 24, out: 30 };
    const pin = { ...newMediaClip(a, 8), in: 0, out: 2, recutPinned: true };
    const outside = { ...newMediaClip(a, 10), in: 2, out: 3 };
    p.tracks[0].clips.push(b, pin, outside);
    const versions = recutVariants(p, [pin.id, b.id, c.id, 'missing', b.id], media, opts);
    expect(versions.length).toBeGreaterThan(1);
    for (const { changed, project } of versions) {
      expect(changed).toEqual([c.id, b.id]);
      const x = shot(project), y = shot(project, 1);
      expect(Math.min(x.in, y.in)).toBeGreaterThanOrEqual(3);
      expect(Math.max(x.out, y.out)).toBeLessThanOrEqual(24);
      expect(x.out <= y.in || y.out <= x.in).toBe(true);
      expect(shot(project, 2)).toBe(pin);
      expect(shot(project, 3)).toBe(outside);
    }
  });

  it('чужие источники допустимы только для немого видео и по запросу, без появления чужого звука', () => {
    const { a, p, c, media, hl, run } = fixture();
    c.in = 0; c.out = a.duration;
    const other = asset('b', 60);
    media.push({ asset: other, hl: { ...hl, score: Array(240).fill(1), cuts: [] } });
    p.assets.push(other);
    const allow = { ...opts, otherSources: true };
    expect(run(allow)).toEqual([]);
    c.muted = true;
    expect(run()).toEqual([]);
    expect(shot(run(allow)[0].project)).toMatchObject({ assetId: 'b', muted: true });
    c.muted = false;
    a.hasAudio = false;
    expect(shot(run(allow)[0].project)).toMatchObject({ assetId: 'b', muted: true });
    other.missing = true;
    expect(run(allow)).toEqual([]);
    p.assets.pop();
    expect(run(allow)).toEqual([]);
  });

  it('при равных оценках не дублирует исходник закреплённого соседнего плана', () => {
    const { p, c, a, media, hl, run } = fixture();
    c.muted = true;
    p.tracks[0].clips.push({ ...newMediaClip(a, 2), in: 3, out: 5, recutPinned: true });
    const b = asset('b');
    media.push({ asset: b, hl });
    p.assets.push(b);
    const [v] = run({ ...opts, otherSources: true });
    expect(shot(v.project).assetId).toBe(b.id);
  });

  it('при повторном импорте файла сохраняет id, звук и исключает занятые другим клипом места', () => {
    const { p, c, a, media, hl, run } = fixture();
    const alias = { ...a, id: 'alias' };
    p.assets.push(alias);
    p.tracks[0].clips.push({ ...newMediaClip(alias, 2), in: 0, out: 28 });
    media.unshift({ asset: alias, hl });
    const result = run();
    expect(result).toHaveLength(1);
    expect(shot(result[0].project)).toMatchObject({ in: 28, out: 30, muted: false, assetId: c.assetId });
  });

  it('уходит от похожих по отпечатку кадров даже при одинаковом качестве', () => {
    const { hl, run } = fixture();
    delete hl.meaning;
    hl.sig = Array.from({ length: 128 * 16 }, (_, i) => i >= 16 * 40 && i < 16 * 80 ? 120 : 0);
    const best = shot(run()[0].project);
    expect(best.in).toBeGreaterThanOrEqual(10);
    expect(best.out).toBeLessThanOrEqual(20);
  });

  it('не затрагивает привязанные к кадру правки, замки и трекинг в обе стороны', () => {
    const { p, a, c, run } = fixture();
    expect(recutEligible(p, c)).toBe(true);
    const protectedClips: Partial<MediaClip>[] = [
      { recutPinned: true }, { recutPair: true }, { follow: { target: 'x', scale: true } },
      { group: { alpha: false, duration: 2, tracks: [] } },
      { stab: { enabled: false, path: 'copy.mp4', status: 'ready' } },
      { removeBg: { enabled: true, status: 'processing' } },
      { retime: { assetId: 'x', in: 0, out: 1, reverse: true } },
      { blurs: [{ id: 'blur', kind: 'face', strength: 1, shape: 'rect', style: 'blur', boxes: [] }] },
    ];
    for (const extra of protectedClips) {
      p.tracks[0].clips[0] = { ...c, ...extra };
      expect(run()).toEqual([]);
    }
    p.tracks[0].clips[0] = c;
    p.tracks[0].locked = true;
    expect(run()).toEqual([]);
    p.tracks[0].locked = false;
    a.missing = true;
    expect(run()).toEqual([]);
    a.missing = false;
    const title = newTextClip(0, 'Следуй');
    title.follow = { target: c.id, scale: false };
    p.tracks.push({ ...newTrack('text'), clips: [title] });
    expect(run()).toEqual([]);
  });
});
