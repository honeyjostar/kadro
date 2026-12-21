import { describe, expect, it } from 'vitest';
import { mediaPropsAt } from '../../src/shared/anim';
import { frameAutoClips } from '../../src/shared/autoFraming';
import { newMediaClip, newProject, newTrack } from '../../src/shared/defaults';
import { buildGraph } from '../../src/shared/exportGraph';
import { placeOnCanvas } from '../../src/shared/geometry';
import type { Meaning } from '../../src/shared/meaning';
import type { AspectKey, MediaAsset } from '../../src/shared/types';

function fixture(cx: number[], aspect: AspectKey = '9:16') {
  const project = newProject('test', aspect);
  const asset: MediaAsset = {
    id: 'a', kind: 'video', path: '/x.mp4', previewPath: '/x.mp4', name: 'x', duration: cx.length,
    width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 1, rotation: 0, proxy: 'none',
  };
  const clip = newMediaClip(asset);
  clip.fit = 'cover';
  project.assets.push(asset);
  project.tracks[0].clips.push(clip);
  const meaning: Meaning = { step: 1, v: cx.map(() => 1), cx, cy: cx.map(() => 0.5), face: cx.map(() => 0.8) };
  const hl = { step: 1, score: cx.map(() => 1), cuts: [] as number[], meaning };
  const run = () => frameAutoClips(project, [{ asset, hl }]);
  function placement(t: number) {
    const { width, height } = project.settings;
    return placeOnCanvas(width, height, asset.width, asset.height, clip.fit, mediaPropsAt(clip, t));
  }
  return { project, asset, clip, meaning, hl, run, placement };
}

describe('кадрирование лиц в автомонтаже', () => {
  it('поставит лицо в центр с учётом зума и сохранит исходные ключи масштаба и прозрачности', () => {
    const { project, clip, run, placement } = fixture([0.75, 0.75, 0.75]);
    const scale = [{ t: 0, v: 1 }, { t: 1, v: 1.2 }, { t: 3, v: 1 }];
    const opacity = [{ t: 1, v: 0.6 }];
    clip.keyframes = { scale, opacity };
    expect(run()).toBe(1);
    expect(clip.keyframes.scale).toBe(scale);
    expect(clip.keyframes.opacity).toBe(opacity);
    expect(clip.keyframes.y).toBeUndefined();
    for (const t of [0, 0.25, 1, 1.75, 2, 3]) {
      const { x, w } = placement(t);
      expect(x + w * 0.75).toBeCloseTo(project.settings.width / 2);
    }
    expect(run()).toBe(0);
  });

  it('не показывает края даже между разными кривыми масштаба и позиции', () => {
    const { project, clip, run, placement } = fixture([0, 0, 0.3, 0.45, 0.75, 1, 1]);
    clip.keyframes = { scale: [{ t: 0, v: 1.25, ease: 'smooth' }, { t: 1.72, v: 1 }, { t: 7, v: 1.2 }] };
    expect(run()).toBe(1);
    for (let i = 0; i <= 210; i++) {
      const { x, w } = placement(i / 30);
      expect(x).toBeLessThan(-2);
      expect(x + w).toBeGreaterThan(project.settings.width + 2);
    }
  });

  it('идёт по времени исходника и использует обычную анимацию превью и экспорта', () => {
    const { project, clip, run } = fixture([0.9, 0.9, 0.9, 0.25, 0.45, 0.65, 0.85, 0.9]);
    clip.in = 3;
    clip.out = 7;
    clip.speed = 2;
    expect(run()).toBe(1);
    const keys = clip.keyframes!.x!;
    expect(keys[0].t).toBe(3);
    expect(keys.at(-1)!.t).toBe(7);
    expect(mediaPropsAt(clip, 0).x).toBeGreaterThan(0.5);
    expect(mediaPropsAt(clip, 1).x).toBeLessThan(-0.2);
    const graph = buildGraph(project, { width: 360, height: 640, fps: 30, textLayers: [] });
    expect(graph.duration).toBe(2);
    expect(graph.filter).toContain('perspective=');
    expect(graph.filter).not.toMatch(/NaN|Infinity/);
  });

  it('не тянет проводку через склейку и не переносит центр в следующий план без лиц', () => {
    const { hl, meaning, clip, run } = fixture([0.2, 0.2, 0.8, 0.8, 0.5, 0.5]);
    hl.cuts = [2, 4];
    meaning.face = [1, 1, 1, 1, 0, 0];
    expect(run()).toBe(1);
    expect(mediaPropsAt(clip, 1.99).x).toBeGreaterThan(0.8);
    expect(mediaPropsAt(clip, 2).x).toBeLessThan(-0.8);
    expect(mediaPropsAt(clip, 3.99).x).toBeLessThan(-0.8);
    expect(mediaPropsAt(clip, 4).x).toBe(0);
  });

  it('учитывает поворот телефона и кадрирует по высоте при вертикальном исходнике', () => {
    const { asset, meaning, run, placement, project } = fixture([0.9, 0.9, 0.9], '1:1');
    Object.assign(asset, { rotation: 270, width: 1080, height: 1920 });
    meaning.cy = [0.35, 0.35, 0.35];
    expect(run()).toBe(1);
    const { x, y, h } = placement(0);
    expect(x).toBe(0);
    expect(y + h * 0.35).toBeCloseTo(project.settings.height / 2);
  });

  it('оставляет портрет с метаданными поворота на месте в вертикальном проекте', () => {
    const { asset, clip, run } = fixture([0.8, 0.8, 0.8]);
    Object.assign(asset, { rotation: 90, width: 1080, height: 1920 });
    expect(run()).toBe(0);
    expect(clip.transform.x).toBe(0);
    expect(clip.transform.y).toBe(0);
  });

  it('не следует за дрожью детектора, пропусками и одиночным перескоком на другое лицо', () => {
    const { meaning, clip, run } = fixture([0.25, 0.255, 0.9, 0.25, 0.5, 0.251]);
    meaning.face = [0.7, 0.7, 1, 0.7, 0, 0.7];
    expect(run()).toBe(1);
    expect(clip.transform.x).toBeGreaterThan(0.7);
    expect(clip.keyframes?.x).toBeUndefined();
    expect(fixture([0.2, 0.8, 0.2, 0.8, 0.2]).run()).toBe(0);
  });

  it('не заимствует лицо за границей плана для короткой вставки между отсчётами', () => {
    const { clip, hl, run } = fixture([0.75, 0.75]);
    clip.in = 0.2;
    clip.out = 0.7;
    hl.cuts = [0.1];
    expect(run()).toBe(0);
    hl.cuts = [];
    expect(run()).toBe(1);
  });

  it('не трогает слабые, повреждённые или устаревшие данные и слишком редкие наблюдения', () => {
    const { project, meaning, run } = fixture([0.8, 0.8, 0.8, 0.8, 0.8]);
    const before = structuredClone(project);
    for (const face of [[0.04, 0.08, 0.02, 0.06, 0.08], [0, 0, 1, 0, 0], undefined]) {
      meaning.face = face;
      expect(run()).toBe(0);
    }
    meaning.face = [1, 1, 1, 1, 1];
    meaning.step = 8;
    expect(run()).toBe(0);
    meaning.step = 1;
    meaning.cx = [NaN, 2, -1, Infinity];
    expect(run()).toBe(0);
    meaning.cx = undefined;
    expect(run()).toBe(0);
    expect(project).toEqual(before);
  });

  it('сохраняет наложения, ручную проводку, вписанное видео и исходники под формат проекта', () => {
    const { project, clip, run } = fixture([0.8, 0.8, 0.8], '16:9');
    expect(run()).toBe(0);
    project.settings = newProject().settings;
    const overlay = newTrack('video');
    overlay.clips.push(structuredClone(clip));
    project.tracks.push(overlay);
    clip.fit = 'contain';
    const manual = structuredClone(clip);
    manual.fit = 'cover';
    manual.keyframes = { x: [{ t: 1, v: 0.1 }] };
    project.tracks[0].clips.push(manual);
    const before = structuredClone(project);
    expect(run()).toBe(0);
    expect(project).toEqual(before);
  });
});
