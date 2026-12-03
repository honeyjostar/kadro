import { describe, expect, it } from 'vitest';
import { blockGrid, blockWorkSize, cellNearness, cellTiers, depthEvery, hash2, mixNear, renderBlocks, squareRgb, tierOf } from '../../src/shared/blockWorld';
import { parseOne } from '../../src/shared/commands';

const solid = (w: number, h: number, rgb: [number, number, number]) => {
  const a = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) a.set(rgb, i * 3);
  return a;
};
const px = (a: Uint8Array, w: number, x: number, y: number) => Array.from(a.subarray((y * w + x) * 3, (y * w + x) * 3 + 3));

describe('сетка и ярусы', () => {
  it('мелкий блок — доля короткой стороны, клетка — 4 блока', () => {
    const g = blockGrid(1920, 1080, 'medium');
    expect(g.b).toBe(15);
    expect(g.cell).toBe(60);
    expect(g.cols).toBe(32);
    expect(g.rows).toBe(18);
    expect(blockGrid(1920, 1080, 'large').b).toBeGreaterThan(blockGrid(1920, 1080, 'small').b);
  });

  it('близко — крупный ярус, далеко — мелкий; у порога ярус не дёргается', () => {
    expect(tierOf(0.9, -1)).toBe(2);
    expect(tierOf(0.5, -1)).toBe(1);
    expect(tierOf(0.1, -1)).toBe(0);
    // чуть ниже порога крупного — остаётся крупным, сильно ниже — средний
    expect(tierOf(0.68, 2)).toBe(2);
    expect(tierOf(0.6, 2)).toBe(1);
    expect(tierOf(0.44, 0)).toBe(0);
    expect(tierOf(0.5, 0)).toBe(1);
  });

  it('близость клеток — по карте глубины, без карты — середина', () => {
    const g = blockGrid(40, 20, 'large'); // b=2? короткая 20/48 → 2, клетка 8
    const dw = 4, dh = 2;
    const depth = new Uint8Array([0, 0, 255, 255, 0, 0, 255, 255]); // левая половина далеко, правая близко
    const near = cellNearness(g, depth, dw, dh);
    expect(near[0]).toBeLessThan(0.1);
    expect(near[g.cols - 1]).toBeGreaterThan(0.9);
    expect(Array.from(cellNearness(g, null, 0, 0)).every((v) => v === 0.5)).toBe(true);
    const t = cellTiers(near, null);
    expect(t[0]).toBe(0);
    expect(t[g.cols - 1]).toBe(2);
  });

  it('глубина ~3 раза в секунду; переход между расчётами плавный', () => {
    expect(depthEvery(30)).toBe(10);
    expect(depthEvery(24)).toBe(8);
    expect(depthEvery(2)).toBe(1);
    const m = mixNear(new Float32Array([0, 1]), new Float32Array([1, 0]), 0.25);
    expect(m[0]).toBeCloseTo(0.25);
    expect(m[1]).toBeCloseTo(0.75);
  });

  it('рабочий размер — до 1080 по короткой стороне, стороны чётные', () => {
    expect(blockWorkSize(3840, 2160)).toEqual({ w: 1920, h: 1080 });
    expect(blockWorkSize(1080, 1920)).toEqual({ w: 1080, h: 1920 });
    expect(blockWorkSize(641, 361)).toEqual({ w: 642, h: 362 });
  });

  it('шум текстуры стабилен и в пределах −1…1', () => {
    expect(hash2(3, 7, 1)).toBe(hash2(3, 7, 1));
    expect(hash2(3, 7, 1)).not.toBe(hash2(4, 7, 1));
    for (let i = 0; i < 200; i++) { const v = hash2(i, i * 3, 2); expect(v).toBeGreaterThanOrEqual(-1); expect(v).toBeLessThanOrEqual(1); }
  });
});

describe('отрисовка', () => {
  const W = 192, H = 108;

  it('однотонный кадр: блоки с гранями — верх и лево светлее, низ и право темнее', () => {
    const src = solid(W, H, [96, 128, 160]);
    const g = blockGrid(W, H, 'large'); // мелкий блок 2 → крупный 8
    const near = new Float32Array(g.cols * g.rows).fill(0.9); // всё близко — крупные блоки
    const out = new Uint8Array(W * H * 3);
    renderBlocks(src, out, g, near, cellTiers(near, null));
    const s = g.b << 2;
    const top = px(out, W, s + 3, s); // верхняя грань блока (1, 1)
    const mid = px(out, W, s + 3, s + 3);
    const bottom = px(out, W, s + 3, 2 * s - 1); // нижняя грань
    expect(top[2]).toBeGreaterThan(mid[2]);
    expect(bottom[2]).toBeLessThan(mid[2]);
    // цвет близок к исходному (палитра 16 ступеней)
    expect(Math.abs(mid[2] - 160)).toBeLessThan(32);
  });

  it('вблизи блоки крупнее: на однотонном «далеко» граней больше, чем «близко»', () => {
    const src = solid(W, H, [200, 200, 200]);
    const g = blockGrid(W, H, 'medium');
    const edges = (nearV: number) => {
      const near = new Float32Array(g.cols * g.rows).fill(nearV);
      const out = new Uint8Array(W * H * 3);
      renderBlocks(src, out, g, near, cellTiers(near, null));
      let n = 0;
      for (let x = 1; x < W; x++) if (Math.abs(px(out, W, x, 50)[0] - px(out, W, x - 1, 50)[0]) > 30) n++;
      return n;
    };
    expect(edges(0.1)).toBeGreaterThan(edges(0.95) * 2.5);
  });

  it('один и тот же кадр — одинаковый результат (без мигания)', () => {
    const src = new Uint8Array(W * H * 3);
    for (let i = 0; i < src.length; i++) src[i] = (i * 37) % 256;
    const g = blockGrid(W, H, 'small');
    const near = new Float32Array(g.cols * g.rows).map((_, i) => (i % 7) / 6);
    const t = cellTiers(near, null);
    const a = new Uint8Array(W * H * 3), b = new Uint8Array(W * H * 3);
    renderBlocks(src, a, g, near, t);
    renderBlocks(src, b, g, near, t);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  it('вход нейросети: кадр ужимается до квадрата', () => {
    const src = solid(8, 4, [10, 20, 30]);
    src.set([250, 0, 0], (3 * 8 + 7) * 3); // правый нижний угол
    const sq = squareRgb(src, 8, 4, 4);
    expect(sq.length).toBe(4 * 4 * 3);
    expect(px(sq, 4, 0, 0)).toEqual([10, 20, 30]);
    expect(px(sq, 4, 3, 3)).toEqual([250, 0, 0]);
  });
});

describe('команды словами', () => {
  it('«как в майнкрафте» — блочный мир, «убери блоки» — выключить, субтитры — свои', () => {
    expect(parseOne('сделай как в майнкрафте')).toEqual({ kind: 'blocks', on: true });
    expect(parseOne('собери видео из кубиков')).toEqual({ kind: 'blocks', on: true });
    expect(parseOne('make it minecraft style')).toEqual({ kind: 'blocks', on: true });
    expect(parseOne('убери блочный мир')).toEqual({ kind: 'blocks', on: false });
    expect(parseOne('субтитры как в майнкрафте')).toMatchObject({ kind: 'captions', style: 'pixel' });
  });
});
