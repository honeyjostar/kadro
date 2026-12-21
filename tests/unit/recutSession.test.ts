import { describe, expect, it } from 'vitest';
import { newMediaClip, newProject, newTextClip, newTrack } from '../../src/shared/defaults';
import type { RecutVariant } from '../../src/shared/recut';
import { commitRecut, mixRecut, withRecutPins } from '../../src/shared/recutSession';
import type { MediaAsset, Project } from '../../src/shared/types';

function fixture() {
  const p = newProject('Поездка');
  const video: MediaAsset = {
    id: 'v', kind: 'video', path: 'a.mp4', previewPath: 'a.mp4', name: 'a.mp4', width: 1920, height: 1080,
    duration: 30, size: 100, rotation: 0, fps: 30, hasAudio: true, hasVideo: true, proxy: 'pending',
  };
  p.assets = [video, { ...video, id: 'alias' }];
  const a = { ...newMediaClip(video), out: 2, recutFrame: 'frame', transitionOut: { type: 'fade' as const, duration: 0.2 } };
  const b = { ...newMediaClip(video, 1.8), in: 3, out: 5 };
  p.tracks[0].clips = [a, b];
  p.tracks.push({ ...newTrack('text'), clips: [newTextClip(0, 'Лето')] });
  const variant = (from: number, focus: RecutVariant['focus']): RecutVariant => {
    const clips = [{ ...a, in: from, out: from + 2 }, { ...b, assetId: 'alias', in: from + 2, out: from + 4 }];
    return { focus, changed: [a.id, b.id], project: { ...p, tracks: [{ ...p.tracks[0], clips }, p.tracks[1]] } };
  };
  return { p, a, b, variant };
}

describe('закреплённые планы', () => {
  it('меняет только флаги основной дорожки, сохраняет разметку и не создаёт лишний шаг отмены', () => {
    const { p, a, b } = fixture();
    const pins = new Set([a.id, p.tracks[1].clips[0].id]);
    const next = withRecutPins(p, pins);
    expect(next.tracks[0].clips[0]).toEqual({ ...a, recutPinned: true });
    expect(a).not.toHaveProperty('recutPinned');
    expect(next.tracks[0].clips[1]).toBe(b);
    expect(next.tracks[1]).toBe(p.tracks[1]);
    expect(withRecutPins(next, pins)).toBe(next);
    expect(withRecutPins(next, new Set())).toEqual(p);
  });

  it('замок дорожки блокирует закрепление, подмену плана и применение готового варианта', () => {
    const { p, a, variant } = fixture();
    const v = variant(10, 'people');
    p.tracks[0].locked = true;
    expect(withRecutPins(p, new Set([a.id]))).toBe(p);
    expect(mixRecut(p, [v], new Map([[a.id, 1]])).project).toBe(p);
    expect(commitRecut(p, p, v.project)).toBe(p);
  });
});

describe('монтаж из нескольких вариантов', () => {
  it('собирает два плана из разных версий, сохраняет титры и возвращает закреплённый план к оригиналу', () => {
    const { p, a, b, variant } = fixture();
    const versions = [variant(8, 'people'), variant(16, 'action')];
    const picks = new Map([[a.id, 1], [b.id, 2]]);
    const { project, changed, conflicts } = mixRecut(p, versions, picks);
    expect(changed).toEqual([a.id, b.id]);
    expect(conflicts.size).toBe(0);
    expect(project.tracks[0].clips).toMatchObject([{ in: 8, out: 10 }, { in: 18, out: 20 }]);
    expect(project.tracks[1]).toBe(p.tracks[1]);
    expect(p.tracks[0].clips).toEqual([a, b]);
    const pinned = withRecutPins(p, new Set([a.id]));
    expect(mixRecut(pinned, versions, picks).changed).toEqual([b.id]);
    picks.set(b.id, 0);
    expect(mixRecut(pinned, versions, picks).project).toBe(pinned);
  });

  it('замечает наложение по пути файла даже у разных ID, но разрешает соседние окна', () => {
    const { p, a, b, variant } = fixture();
    const first = variant(10, 'people');
    const picks = new Map([[a.id, 1], [b.id, 2]]);
    const mix = (start: number) => mixRecut(p, [first, variant(start, 'scenic')], picks);
    expect(mix(9).conflicts).toEqual(new Set([a.id, b.id]));
    expect(mix(10).conflicts.size).toBe(0);
  });

  it('игнорирует недоступную версию, чужой ID и не предложенный этой версией план', () => {
    const { p, a, b, variant } = fixture();
    const v = variant(10, 'action');
    v.changed = [a.id];
    expect(mixRecut(p, [v], new Map([[a.id, 3], [b.id, 1]])).project).toBe(p);
    v.project.tracks[0].clips.reverse();
    expect(mixRecut(p, [v], new Map([[a.id, 1]])).project).toBe(p);
  });
});

describe('применение режиссёрской правки', () => {
  it('переносит только основную дорожку поверх новых миниатюр, формы волны и прокси', () => {
    const { p, variant } = fixture();
    const result = variant(9, 'scenic').project;
    const current: Project = {
      ...p, name: 'Новый заголовок',
      assets: [{ ...p.assets[0], thumbs: ['frame.jpg'], peaks: [0.3, 0.6], proxy: 'ready', previewPath: 'proxy.mp4' }, p.assets[1]],
    };
    const accepted = commitRecut(current, p, result);
    expect(accepted.tracks[0]).toBe(result.tracks[0]);
    expect(accepted.tracks[1]).toBe(current.tracks[1]);
    expect(accepted.assets).toBe(current.assets);
    expect(accepted.name).toBe(current.name);
    expect(commitRecut(current, p, p)).toBe(current);
  });

  it('отклоняет старую версию после правки таймлайна, настроек или замены исходников', () => {
    const { p, a, variant } = fixture();
    const result = variant(9, 'scenic').project;
    const edits: Project[] = [
      withRecutPins(p, new Set([a.id])),
      { ...p, settings: { ...p.settings, fps: 60 } },
      { ...p, assets: [p.assets[0]] },
      ...[{ path: 'other.mp4' }, { size: 101 }, { duration: 7 }, { missing: true }]
        .map((patch) => ({ ...p, assets: [p.assets[0], { ...p.assets[1], ...patch }] })),
    ];
    for (const current of edits) expect(commitRecut(current, p, result)).toBe(current);
  });
});
