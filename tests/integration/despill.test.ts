import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { rgbPng } from '../../src/main/png';
import { applyChromaPixels } from '../../src/renderer/engine/chroma';
import { newMediaClip, newProject } from '../../src/shared/defaults';
import { ffmpegDespill } from '../../src/shared/despill';
import { FFMPEG, assetFromFile, near, pixelAt, runExport, tmpDir } from '../helpers/media';

describe('хромакей с подавлением каймы в FFmpeg', () => {
  for (const color of ['#00ff00', '#0000ff']) {
    it(`сохраняет альфу и совпадает с CPU с точностью до округления для ${color}`, () => {
      const input = Uint8ClampedArray.from({ length: 4 * 256 }, (_, i) => (i * 67 + Math.floor(i / 4) ** 2) % 256);
      const n = input.length / 4;
      for (const spill of [0.35, 1]) {
        const key = { color, similarity: 0.1, smoothness: 0.2, spill };
        const frame = execFileSync(FFMPEG, ['-v', 'error', '-s', `${n}x1`, '-pix_fmt', 'rgba', '-f', 'rawvideo', '-i', '-',
          '-vf', ffmpegDespill(key)!, '-frames:v', '1', '-pix_fmt', 'rgba', '-f', 'rawvideo', '-'], { input: Buffer.from(input) });
        const cpu = input.slice();
        applyChromaPixels(cpu, n, 1, key, new Float32Array(n).fill(0.2), null);
        expect(frame.length).toBe(input.length);
        for (let i = 0; i < input.length; i++) {
          if (i % 4 === 3) expect(frame[i]).toBe(input[i]);
          else expect(Math.abs(frame[i] - cpu[i])).toBeLessThanOrEqual(1);
        }
      }
    });
  }

  it('в готовом ролике край нейтральный, фон прозрачный, старый монтаж без фильтра', () => {
    const dir = tmpDir('despill');
    const file = path.join(dir, 'frame.png');
    const w = 96, h = 64;
    const px = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) px.set(i % w < w / 2 ? [0, 255, 0] : [100, 180, 100], i * 3);
    fs.writeFileSync(file, rgbPng(px, w, h));
    const project = newProject('Край');
    project.settings.background = 'white';
    const asset = assetFromFile('fg', file, 'image');
    project.assets.push(asset);
    const clip = newMediaClip(asset);
    clip.out = 0.6;
    project.tracks[0].clips.push(clip);
    for (const spill of [undefined, 1]) {
      const out = path.join(dir, spill ? 'clean.mp4' : 'old.mp4');
      clip.chroma = { color: '#00ff00', similarity: 0.05, smoothness: 0.02, spill };
      const { filter } = runExport(project, out, { width: w, height: h, fps: 12 });
      expect(filter.includes('despill=')).toBe(!!spill);
      expect(near(pixelAt(out, 0.1, 20, 32), [255, 255, 255])).toBe(true);
      expect(near(pixelAt(out, 0.1, 76, 32), spill ? [100, 100, 100] : [100, 180, 100])).toBe(true);
    }
  });
});
