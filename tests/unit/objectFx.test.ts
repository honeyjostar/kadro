import { describe, expect, it } from 'vitest';
import { videoSource } from '../../src/shared/ai';
import { effectiveColor } from '../../src/shared/color';
import { newMediaClip, newProject } from '../../src/shared/defaults';
import { buildGraph } from '../../src/shared/exportGraph';
import { expandObject, objectLayerClip, objFxWanted } from '../../src/shared/objectFx';
import { expandPerson } from '../../src/shared/person';
import type { MediaAsset, MediaClip, ObjectFx } from '../../src/shared/types';

function sample(fx: ObjectFx) {
  const p = newProject('Маска');
  const video: MediaAsset = {
    id: 'v', kind: 'video', name: 'v.mp4', path: 'v.mp4', previewPath: 'v.mp4',
    width: 640, height: 360, duration: 10, fps: 30, hasAudio: true, hasVideo: true, size: 10, rotation: 0, proxy: 'none',
  };
  p.assets.push(video);
  const c = newMediaClip(video);
  c.in = 3;
  c.out = 7;
  c.object = { enabled: true, status: 'ready', path: 'obj.webm', range: [2, 8], at: 4, points: [] };
  c.objFx = fx;
  p.tracks[0].clips.push(c);
  return { p, c };
}

describe('Выделенный объект', () => {
  it('нейтральные значения не создают слой, нулевая насыщенность убирает цвет', () => {
    const { p, c } = sample({ brightness: 1, saturation: 1, pixelate: 0, objectBlur: 0 });
    expect(expandObject(p)).toBe(p);
    expect(objFxWanted({ brightness: 1.1 })).toBe(true);
    expect(objFxWanted({ saturation: 0 })).toBe(true);
    c.objFx = { saturation: 0 };
    const layer = expandObject(p).tracks[1].clips[0] as MediaClip;
    expect(layer.color.saturation).toBe(0);
    expect(c.color.saturation).toBe(1);
  });

  it('настройки клипа, объекта и фона не перебивают друг друга', () => {
    const { p, c } = sample({ brightness: 1.2, saturation: 1.35, dim: 0.5, mono: true, blur: 0.6 });
    c.color.brightness = 0.8;
    c.color.saturation = 0.5;
    const before = structuredClone(p);
    const out = expandObject(p);
    const bg = out.tracks[0].clips[0] as MediaClip;
    const layer = out.tracks[1].clips[0] as MediaClip;
    expect(bg.color.brightness).toBeCloseTo(0.48);
    expect(bg.color.saturation).toBe(0);
    expect(bg.effects).toEqual([{ type: 'blur', amount: 0.6 }]);
    expect(layer.color.brightness).toBeCloseTo(0.96);
    expect(layer.color.saturation).toBeCloseTo(0.675);
    expect(layer.effects).toBeUndefined();
    expect(p).toEqual(before);
  });

  it('ограничивает итоговую насыщенность при совместном действии пресета и регулировок', () => {
    const { c } = sample({ saturation: 2 });
    c.color.preset = 'vivid';
    c.color.saturation = 1.2;
    expect(effectiveColor(objectLayerClip(c, 'layer').color).s).toBeCloseTo(2);
  });

  it.each([
    { settings: { pixelate: 0.8 }, effect: 'pixelate', filter: 'pixelize' },
    { settings: { objectBlur: 0.8 }, effect: 'blur', filter: 'gblur' },
  ])('$effect меняет только цвета выделения, сохраняет маску и исходный звук', ({ settings, effect, filter }) => {
    const { p } = sample(settings);
    const before = structuredClone(p);
    const out = expandObject(p);
    const bg = out.tracks[0].clips[0] as MediaClip;
    const layer = out.tracks[1].clips[0] as MediaClip;
    expect(bg.effects).toBeUndefined();
    expect(bg.muted).toBe(false);
    expect(layer.muted).toBe(true);
    expect(layer.effects).toEqual([{ type: effect, amount: 0.8, params: { preserveAlpha: true } }]);
    expect(videoSource(layer)).toEqual({ path: 'obj.webm', offset: 2, alpha: true });
    expect(layer.objFx).toBeUndefined();
    const graph = buildGraph(out, { width: 640, height: 360, fps: 30, textLayers: [] });
    expect(graph.inputs.find((a) => a.includes('obj.webm'))).toContain('libvpx-vp9');
    expect(graph.filter).toMatch(new RegExp(filter + '=[^,;]+:planes=7'));
    expect(p).toEqual(before);
  });

  it('при извлечении на отдельную дорожку сохраняет обработку, не дублирует мозаику', () => {
    const { c } = sample({ pixelate: 12, brightness: 1.2 });
    c.effects = [{ type: 'blur', amount: 0.2 }, { type: 'pixelate', amount: 0.1 }];
    const layer = objectLayerClip(c, 'layer');
    expect(layer.effects).toEqual([
      { type: 'blur', amount: 0.2, params: { preserveAlpha: true } },
      { type: 'pixelate', amount: 1, params: { preserveAlpha: true } },
    ]);
    expect(layer.color.brightness).toBeCloseTo(1.2);
    expect(c.effects[0].params).toBeUndefined();
    expect(c.effects[1].amount).toBe(0.1);
  });

  it('мозаика над портретным слоем, чтобы исходное лицо не перекрыло эффект', () => {
    const { p, c } = sample({ pixelate: 0.8 });
    c.person = { front: true };
    c.removeBg = { enabled: true, status: 'ready', path: 'person.webm', range: [2, 8] };
    const out = expandObject(expandPerson(p));
    const a = out.tracks.findIndex((t) => t.name === 'person');
    const b = out.tracks.findIndex((t) => t.name === 'object');
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(out.tracks.filter((t) => t.name === 'object')).toHaveLength(1);
  });

  it('цвет выделения виден поверх портрета без размытия фона, скрытая дорожка скрывает оба слоя', () => {
    const { p, c } = sample({ saturation: 0 });
    c.person = { blur: 0.6 };
    c.removeBg = { enabled: true, status: 'ready', path: 'person.webm', range: [2, 8] };
    const out = expandObject(expandPerson(p));
    expect(out.tracks.slice(1).map(t => t.name)).toEqual(['person', 'object']);
    const layer = out.tracks[2].clips[0] as MediaClip;
    expect(layer.color.saturation).toBe(0);
    expect(layer.effects?.some(e => e.type === 'blur')).toBeFalsy();
    p.tracks[0].hidden = true;
    expect(expandObject(expandPerson(p))).toBe(p);
  });

  it('не показывает объект без действующей маски или с отключённой дорожки', () => {
    const { p, c } = sample({ objectBlur: 0.7 });
    p.tracks[0].hidden = true;
    expect(expandObject(p)).toBe(p);
    p.tracks[0].hidden = false;
    c.out = 9;
    expect(expandObject(p)).toBe(p);
    c.out = 7;
    c.object!.status = 'error';
    expect(expandObject(p)).toBe(p);
  });
});
