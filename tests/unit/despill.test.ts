import { describe, expect, it } from 'vitest';
import { applyChromaPixels, paintAlpha } from '../../src/renderer/engine/chroma';
import { ffmpegDespill, spillChannel, spillLevels } from '../../src/shared/despill';
import type { ChromaKey } from '../../src/shared/types';

const green: ChromaKey = { color: '#14ce29', similarity: 0.1, smoothness: 0.2 };

describe('подавление каймы хромакея', () => {
  it('учитывает только явно зелёный и синий фон, в том числе выбранный пипеткой', () => {
    expect(spillChannel(green.color)).toBe('green');
    expect(spillChannel('#4169E1')).toBe('blue');
    for (const color of ['#ff3322', '#828780', '#00ffff', '#ffffff', '#1122', 'orange']) {
      expect(spillChannel(color)).toBeNull();
      expect(ffmpegDespill({ ...green, color, spill: 1 })).toBeNull();
    }
  });

  it('не включает фильтр для старых проектов и ограничивает некорректную силу', () => {
    for (const spill of [undefined, 0, -1, NaN, Infinity]) {
      expect(spillLevels({ ...green, spill })).toEqual([0, 0]);
      expect(ffmpegDespill({ ...green, spill })).toBeNull();
    }
    expect(spillLevels({ ...green, spill: 3 })).toEqual([1, 0]);
    expect(spillLevels({ ...green, color: '#0000ff', spill: 0.6 })).toEqual([0, 0.6]);
  });

  it('ослабляет только избыток нужного канала, не затрагивая прозрачность и кисть', () => {
    const run = (color: string, spill?: number) => {
      const px = new Uint8ClampedArray([80, 190, 100, 255, 80, 100, 190, 255, 180, 90, 60, 255]);
      const mask = new Uint8ClampedArray([128, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0]);
      applyChromaPixels(px, 3, 1, { ...green, color, spill }, new Float32Array(3).fill(0.2), mask);
      return Array.from(px);
    };
    expect(run('#00ff00')).toEqual([80, 190, 100, 128, 80, 100, 190, 255, 180, 90, 60, 0]);
    expect(run('#00ff00', 0.4)).toEqual([80, 150, 100, 128, 80, 100, 190, 255, 180, 90, 60, 0]);
    expect(run('#0000ff', 1)).toEqual([80, 190, 100, 128, 80, 100, 90, 255, 180, 90, 60, 0]);
  });

  it('даже восстанавливающая кисть не закрашивает прозрачные пиксели исходного слоя', () => {
    const px = new Uint8ClampedArray([10, 30, 20, 0, 20, 40, 10, 128]);
    applyChromaPixels(px, 2, 1, green, new Float32Array(2), new Uint8ClampedArray(8).fill(255));
    expect([px[3], px[7]]).toEqual([0, 128]);
  });

  it('скользящее окно совпадает с исходным 3×3 в центре, углах и полосках шириной в пиксель', () => {
    for (const [w, h] of [[1, 1], [1, 9], [9, 1], [11, 8]]) {
      const d = Float32Array.from({ length: w * h }, (_, i) => (i * 13 % 41) / 100);
      const pm = Uint8ClampedArray.from({ length: 4 * w * h }, (_, i) => i * 19 % 256);
      for (const smoothness of [0, 0.2]) {
        const px = new Uint8ClampedArray(4 * w * h).fill(255);
        applyChromaPixels(px, w, h, { ...green, smoothness }, d, pm);
        for (let i = 0; i < d.length; i++) {
          let sum = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const x = Math.max(0, Math.min(w - 1, i % w + dx));
            const y = Math.max(0, Math.min(h - 1, Math.floor(i / w) + dy));
            sum += d[y * w + x];
          }
          const delta = sum / 9 - green.similarity;
          const a = smoothness ? Math.min(1, Math.max(0, delta / smoothness)) : Number(delta > 0);
          expect(px[4 * i + 3]).toBe(Math.round(paintAlpha(a, pm[4 * i]) * 255));
        }
      }
    }
  });
});
