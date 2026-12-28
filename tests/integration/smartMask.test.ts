import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { newMediaClip, newProject, newTrack } from '../../src/shared/defaults';
import { expandObject } from '../../src/shared/objectFx';
import { setMaskReveal } from '../../src/shared/smartMask';
import { layoutMain } from '../../src/shared/timeline';
import { assetFromFile, ff, makeColorSeconds, near, pixelAt, probe, runExport, tmpDir, zeroCrossFreq } from '../helpers/media';

const dir = tmpDir('power-mask');
const f = (name: string) => path.join(dir, name);
const size = { width: 320, height: 180, fps: 30 };

beforeAll(() => {
  makeColorSeconds(f('src.mp4'), ['red', 'blue', 'yellow'], size.width, size.height);
  // Движущийся прямоугольник с прозрачным окружением вместо запуска сети сегментации.
  ff(['-f', 'lavfi', '-i', "nullsrc=s=320x180:r=30:d=3,format=yuva420p,geq=lum=126:cb=128:cr=128:a='if(between(X,80+50*T,120+50*T),255,0)'",
    '-c:v', 'libvpx-vp9', '-lossless', '1', '-auto-alt-ref', '0', '-pix_fmt', 'yuva420p', f('obj.webm')]);
});
function sample() {
  const p = newProject('Mask', '16:9');
  const a = assetFromFile('source', f('src.mp4'), 'video');
  p.assets.push(a);
  const c = newMediaClip(a);
  c.object = { enabled: true, status: 'ready', at: 1.4, path: f('obj.webm'), range: [0, 3], points: [] };
  p.tracks[0].clips.push(c);
  return { p, c, a };
}

describe('Умная маска в готовом MP4', () => {
  it('движущийся предмет перекрашен и выходит за полосы стоп-фона, звук идёт своим ходом', () => {
    const { p, c } = sample();
    c.objFx = { tint: { color: '#00ff00', amount: 1 }, frame: { inset: 0.2, edges: 'bars' }, still: { at: 1.4 } };
    const out = f('frame.mp4');
    runExport(expandObject(p), out, size);
    for (const t of [0.4, 2.4]) {
      expect(near(pixelAt(out, t, 45, 80), [0, 0, 254])).toBe(true);
      expect(near(pixelAt(out, t, 45, 10), [0, 0, 0])).toBe(true);
      const [r, g, b] = pixelAt(out, t, 100 + 50 * t, 10);
      expect(g).toBeGreaterThan(135);
      expect(Math.max(r, b)).toBeLessThan(35);
    }
    expect(zeroCrossFreq(out, 1, 1.6)).toBeCloseTo(440, -1);
    expect(probe(out).duration).toBeCloseTo(3, 1);
  });

  it('шлейф остаётся позади объекта на наложении, фон не продолжает движение', () => {
    const { p, c, a } = sample();
    p.tracks[0].clips = [newMediaClip(a)];
    p.tracks.push({ ...newTrack('video'), clips: [c] });
    c.objFx = { still: { at: 0.3 }, trail: { color: '#00ffff', count: 2, delay: 0.3 } };
    const out = f('trail.mp4');
    runExport(expandObject(p), out, size);
    const [r, g, b] = pixelAt(out, 1.6, 148, 80);
    expect(Math.max(g, b)).toBeGreaterThan(25);
    expect(r).toBeLessThan(235);
    expect(near(pixelAt(out, 1.6, 20, 80), [254, 0, 0])).toBe(true);
    expect(probe(out).duration).toBeCloseTo(3, 1);
  });

  it('смена плана за объектом укладывается в обычную длину перехода', () => {
    const { p, c, a } = sample();
    p.tracks[0].clips.push(newMediaClip(a));
    layoutMain(p);
    const out = f('reveal.mp4');
    runExport(expandObject(setMaskReveal(p, c.id, 'zoomout', 0.8)), out, size);
    expect(probe(out).duration).toBeCloseTo(5.2, 1);
    const pixel = pixelAt(out, 2.4, 220, 90);
    expect(Math.max(...pixel) - Math.min(...pixel)).toBeLessThan(15);
    expect(near(pixelAt(out, 3.1, 220, 90), [254, 0, 0])).toBe(true);
  });
});
