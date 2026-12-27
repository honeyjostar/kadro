import { describe, expect, it } from 'vitest';
import { frameStat, HL_W, HL_H, type Highlights } from '../../src/shared/autoEdit';
import { newMediaClip, newProject, newTextClip, newTrack } from '../../src/shared/defaults';
import { bridgeTrio, bridgeVariants } from '../../src/shared/recut';
import { bridgeScore, collectSceneFeatures, matchCut, sceneEdge } from '../../src/shared/sceneMatch';
import { layoutMain } from '../../src/shared/timeline';
import type { MediaAsset, MediaClip } from '../../src/shared/types';

function setup() {
  const p = newProject('Director', '16:9');
  const media = ['A','B','C','onlyFirst','both','other'].map((id,i) => {
    const asset: MediaAsset = { id, name: id, path: id + '.mp4', previewPath: id + '.mp4', kind: 'video', hasAudio: true, hasVideo: true,
      width: 1280, height: 720, fps: 30, duration: 2, size: 2, rotation: 0, proxy: 'none' };
    const f = Array.from({ length: 8 }, (_, j) => i === 0 || (i === 3 && j < 4) || (i === 4 && j < 4) ? 1 :
      i === 2 || (i === 4 && j >= 4) ? 2 : 3);
    const hl: Highlights = { step: .25, score: f.map(() => .8), cuts: [],
      edges: f.flatMap((v) => [v === 3 ? -30 : 30, 0, ...Array.from({ length: 16 }, (_, k) => k === v ? 60 : 0)]),
      rgb: f.flatMap((v) => [v * 60, 30, 230 - v * 50]),
      sig: f.flatMap((v) => Array.from({ length:16 }, (_, k) => k % 4 === v ? 250 : 30)) };
    return { asset, hl };
  });
  p.assets.push(...media.map(({asset}) => asset));
  const [a,b,c] = media.slice(0,3).map((m) => newMediaClip(m.asset));
  a.recutPinned = c.recutPinned = true;
  b.muted = true;
  b.transitionOut = { type: 'fade', duration: .25 };
  p.tracks[0].clips.push(a,b,c);
  p.tracks.push({ ...newTrack('text'), clips: [newTextClip(0, 'Кадры')] });
  layoutMain(p);
  return { p, a, b, c, media, run: () => bridgeVariants(p, b.id, media) };
}
describe('Связать сцены', () => {
  it('подбирает обе границы сразу и сохраняет соседей, длительность, переход и титры', () => {
    const { p, a, b, c, run } = setup();
    const before = structuredClone(p);
    const versions = run();
    expect(versions).toHaveLength(3);
    expect(versions[0].project.tracks[0].clips).toEqual([a, { ...b, assetId: 'both' }, c]);
    expect(versions[0].project.tracks[1]).toBe(p.tracks[1]);
    expect(versions[0].match?.left).toBe('motion');
    expect(versions[0].match?.right).toBe('motion');
    expect(bridgeScore(.7,.7,.8)).toBeGreaterThan(bridgeScore(.99,.4,.8));
    expect(p).toEqual(before);
  });
  it('исключает пересечения, недоступные и разрезанные исходники', () => {
    const { p, media, run } = setup();
    media[4].hl.cuts = [1]; media[5].asset.missing = true;
    expect(run()).toHaveLength(1);
    p.tracks.push({ ...newTrack('video'), clips: [newMediaClip(media[3].asset)] });
    expect(run()).toEqual([]);
  });
  it('не заменяет речь, защищённый план, первый или последний кадр', () => {
    const { p, a, b, c, run } = setup();
    a.recutPinned = c.recutPinned = false;
    expect(bridgeTrio(p, a.id)).toBeUndefined();
    expect(bridgeTrio(p, c.id)).toBeUndefined();
    b.muted = false;
    expect(run()).toEqual([]);
    b.volume = 0;
    expect((run()[0].project.tracks[0].clips[1] as MediaClip).muted).toBe(true);
    b.recutPinned = true;
    expect(run()).toEqual([]);
  });
  it('различает противоположные движения и не использует сдвиг перед началом клипа', () => {
    const { media } = setup();
    const edge = sceneEdge(media[0].hl, 0, 2, 1, false, 0);
    expect(matchCut(edge, edge).score).toBeGreaterThan(matchCut(edge, {...edge, x: -edge.x}).score);
    expect(sceneEdge(media[0].hl, 1, 1.1, 1, false, 0).x).toBe(0);
    const g = Float32Array.from({length:HL_W * HL_H}, (_,i) => i % 13 + (i % HL_W > 37 ? 127 : 0));
    const out: number[] = [];
    collectSceneFeatures(g,frameStat(g,null),out);
    expect(out).toHaveLength(18);
    expect(out.slice(0,2)).toEqual([0,0]);
    expect(Math.max(...out)).toBeGreaterThan(0);
  });
});
