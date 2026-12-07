import { describe, expect, it } from 'vitest';
import {
  histSim, MASK_N, maskContour, maskHist, maskIou, maskStats, negativePoint, objectAlpha, pickMask, promptFor, segFps, shiftMask, velocity,
} from '../../src/shared/segment';
import { expandObject, objectActive, GLOW_DEFAULT } from '../../src/shared/objectFx';
import { newProject } from '../../src/shared/defaults';
import { addAsset, addText, addToMain, updateClip } from '../../src/shared/timeline';
import type { MediaAsset, MediaClip } from '../../src/shared/types';

const N = MASK_N;
/** Круг в сетке маски: центр и радиус — в клетках. */
function disk(cx: number, cy: number, r: number): Uint8Array {
  const m = new Uint8Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r) m[y * N + x] = 255;
  return m;
}
function rect(x0: number, y0: number, x1: number, y1: number): Uint8Array {
  const m = new Uint8Array(N * N);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * N + x] = 255;
  return m;
}

describe('маска объекта', () => {
  it('площадь, рамка, центр и самая глубокая точка круга', () => {
    const s = maskStats(disk(100, 80, 30))!;
    expect(s.area).toBeCloseTo((Math.PI * 900) / (N * N), 2);
    expect(s.box.x0 * N).toBeCloseTo(70, 0);
    expect(s.box.x1 * N).toBeCloseTo(130, 0);
    expect(s.cx * N).toBeCloseTo(100, 0);
    expect(Math.hypot(s.ix * N - 100, s.iy * N - 80)).toBeLessThan(3);
    expect(maskStats(new Uint8Array(N * N))).toBeNull();
  });

  it('у «подковы» глубокая точка — внутри маски, а не в пустом центре', () => {
    const m = disk(128, 128, 60);
    const hole = disk(150, 128, 40);
    for (let i = 0; i < m.length; i++) if (hole[i]) m[i] = 0;
    const s = maskStats(m)!;
    const i = Math.floor(s.iy * N) * N + Math.floor(s.ix * N);
    expect(m[i]).toBe(255);
  });

  it('контур круга лежит на его краю и гладкий (без лесенки)', () => {
    const seg = maskContour(disk(128, 128, 50));
    expect(seg.length).toBeGreaterThan(200);
    for (let i = 0; i < seg.length; i += 2) expect(Math.abs(Math.hypot(seg[i] * N - 128, seg[i + 1] * N - 128) - 50)).toBeLessThan(1.2);
  });

  it('из трёх масок: колёсико выбирает по размеру, слежение — похожую на прошлую', () => {
    const small = disk(128, 128, 10), mid = disk(128, 128, 30), big = disk(128, 128, 60);
    const cands = [mid, big, small];
    expect(pickMask(cands, [0.9, 0.8, 0.7], null, 0)).toBe(2);
    expect(pickMask(cands, [0.9, 0.8, 0.7], null, 2)).toBe(1);
    expect(pickMask(cands, [0.7, 0.95, 0.8])).toBe(1); // без подсказки — оценка нейросети
    // была средняя — остаётся средней, даже если крупную нейросеть оценила выше
    expect(pickMask(cands, [0.8, 0.95, 0.9], disk(130, 128, 30))).toBe(0);
  });

  it('сдвиг маски и пересечение', () => {
    const a = rect(10, 10, 50, 50);
    expect(maskIou(a, a)).toBe(1);
    const b = shiftMask(a, 20 / N, 0);
    expect(maskIou(a, b)).toBeCloseTo((20 * 40) / (60 * 40), 2);
  });
});

describe('слежение', () => {
  it('рамка подсказки едет за объектом и с запасом', () => {
    const s = maskStats(rect(100, 100, 140, 140))!;
    const p = promptFor(s, 0.05, 0);
    expect(p.box.x0).toBeLessThan(s.box.x0 + 0.05);
    expect(p.box.x1).toBeGreaterThan(s.box.x1 + 0.05);
    expect(p.point.x).toBeCloseTo(s.ix + 0.05, 5);
  });

  it('скорость — по краю, который не упёрся в то, что закрывает объект', () => {
    // правый край стоит (объект уходит за препятствие), левый едет на 8 клеток
    const a = maskStats(rect(100, 100, 150, 140))!, b = maskStats(rect(108, 100, 150, 140))!;
    expect(velocity(a, b, 1).vx * N).toBeCloseTo(8, 0);
    // объект приближается: края расходятся — середина
    const c = maskStats(rect(96, 100, 154, 140))!;
    expect(Math.abs(velocity(a, c, 1).vx * N)).toBeLessThan(1.5);
    // два кадра без объекта — скорость за кадр
    const d = maskStats(rect(120, 100, 170, 140))!;
    expect(velocity(a, d, 2).vx * N).toBeCloseTo(10, 0);
  });

  it('точка «это не объект» — в соседнем куске внутри рамки, не в углу кадра', () => {
    // выбрана «скорлупа» сверху, внизу в той же рамке — «стекло»
    const shell = rect(60, 60, 180, 110);
    const box = { x0: 50 / N, y0: 50 / N, x1: 190 / N, y1: 190 / N };
    const neg = negativePoint(shell, box)!;
    expect(neg).not.toBeNull();
    expect(neg.y * N).toBeGreaterThan(115);
    expect(neg.x * N).toBeGreaterThan(70);
    expect(neg.x * N).toBeLessThan(170);
    // объект почти во весь кадр — не подсказываем
    expect(negativePoint(rect(0, 0, 200, 200), { x0: 0, y0: 0, x1: 1, y1: 1 })).toBeNull();
    // маска заполняет рамку — «не объекта» нет
    expect(negativePoint(rect(60, 60, 180, 180), { x0: 58 / N, y0: 58 / N, x1: 182 / N, y1: 182 / N })).toBeNull();
  });

  it('цвета объекта: тот же — похож, другой — нет', () => {
    const side = 64;
    const img = new Uint8Array(side * side * 3);
    for (let i = 0; i < side * side; i++) { const x = i % side; img.set(x < 32 ? [220, 40, 40] : [40, 50, 60], i * 3); }
    const left = rect(0, 0, 120, N), right = rect(136, 0, N, N);
    const h = maskHist(img, side, left);
    expect(histSim(h, maskHist(img, side, left))).toBeCloseTo(1, 5);
    expect(histSim(h, maskHist(img, side, right))).toBeLessThan(0.05);
  });

  it('частота слежения: видеокарта — до 30 кадров в секунду, процессор — до 15', () => {
    expect(segFps(60, true)).toBe(30);
    expect(segFps(60, false)).toBe(15);
    expect(segFps(10, false)).toBe(10);
  });
});

describe('альфа объекта', () => {
  it('внутри — 1, снаружи — 0, край узкий', () => {
    const W = 320, H = 180;
    const a = objectAlpha(rect(64, 64, 192, 192), W, H);
    expect(a[Math.round(H / 2) * W + Math.round(W / 2)]).toBe(1);
    expect(a[5 * W + 5]).toBe(0);
    // переход у левого края (64/256 ширины = 80 пикселей) — не шире пары пикселей
    const row = Math.round(H / 2) * W;
    let soft = 0;
    for (let x = 60; x < 100; x++) if (a[row + x] > 0.05 && a[row + x] < 0.95) soft++;
    expect(soft).toBeLessThanOrEqual(4);
  });

  it('край круга гладкий: без лесенки клеток маски', () => {
    const W = 1280, H = 720;
    const a = objectAlpha(disk(128, 128, 60), W, H);
    // радиус по горизонтали — 60 клеток × 5 пикселей; край на каждой строке — там, где положено по кругу
    let worst = 0;
    for (let y = 200; y < 520; y += 7) {
      let x = W / 2; while (x < W && a[y * W + x] >= 0.5) x++;
      const v = (y + 0.5) / H * N - 128;
      const expect = W / 2 + Math.sqrt(Math.max(0, 60 * 60 - v * v)) * (W / N);
      worst = Math.max(worst, Math.abs(x - expect));
    }
    expect(worst).toBeLessThan(3.5);
  });
});

describe('объект отдельным слоем', () => {
  const v = { id: 'v', kind: 'video', path: '/v/v.mp4', name: 'v.mp4', duration: 10, width: 1280, height: 720, fps: 30, hasAudio: true } as MediaAsset;
  const base = () => {
    const p = addToMain(addAsset(newProject(), v), 'v', 0).project;
    const id = p.tracks[0].clips[0].id;
    const c = p.tracks[0].clips[0] as MediaClip;
    return { p: updateClip(p, id, { object: { enabled: true, status: 'ready', path: '/c/obj.webm', range: [c.in, c.out], at: 1, points: [{ x: 0.5, y: 0.5, label: 1 }] } }), id };
  };

  it('без настроек или без вырезанного объекта — проект как есть', () => {
    const { p, id } = base();
    expect(expandObject(p)).toBe(p);
    const q = updateClip(p, id, { objFx: { dim: 0.6 }, object: { enabled: true, status: 'ready', path: '/c/obj.webm', range: [3, 4], at: 3, points: [] } });
    expect(objectActive(q.tracks[0].clips[0] as MediaClip)).toBe(false);
    expect(expandObject(q)).toBe(q);
  });

  it('подсветка и затемнение: объект — копией поверх, фон темнее', () => {
    const { p, id } = base();
    const q = updateClip(p, id, { objFx: { glow: { ...GLOW_DEFAULT }, dim: 0.5 } });
    const d = expandObject(q);
    expect(d.tracks).toHaveLength(q.tracks.length + 1);
    const bg = d.tracks[0].clips[0] as MediaClip;
    expect(bg.color.brightness).toBeCloseTo(0.6, 5);
    expect(bg.objFx).toBeUndefined();
    const layer = d.tracks[1].clips[0] as MediaClip;
    expect(layer.id).toBe(`${id}~o`);
    expect(layer.removeBg).toMatchObject({ enabled: true, path: '/c/obj.webm' });
    expect(layer.person).toEqual({ neon: GLOW_DEFAULT, layer: true });
    expect(layer.muted).toBe(true);
    // исходный проект не тронут
    expect((q.tracks[0].clips[0] as MediaClip).color.brightness).toBe(1);
  });

  it('цвет только у объекта и размытый фон', () => {
    const { p, id } = base();
    const d = expandObject(updateClip(p, id, { objFx: { mono: true, blur: 0.7 } }));
    const bg = d.tracks[0].clips[0] as MediaClip;
    expect(bg.color.saturation).toBe(0);
    expect(bg.effects).toEqual([{ type: 'blur', amount: 0.7 }]);
    expect((d.tracks[1].clips[0] as MediaClip).color.saturation).toBe(1);
  });

  it('текст за объектом: слой объекта — над надписями', () => {
    const { p, id } = base();
    const withText = addText(p, 0, 'ПРИВЕТ').project;
    const d = expandObject(updateClip(withText, id, { objFx: { front: true } }));
    const ti = d.tracks.findIndex((t) => t.clips.some((c) => c.type === 'text'));
    const oi = d.tracks.findIndex((t) => t.name === 'object');
    expect(oi).toBeGreaterThan(ti);
  });
});

describe('маска без соринок', () => {
  it('крошечные кусочки рядом убираются, дырка внутри заливается, второй крупный кусок остаётся', async () => {
    const { cleanMask } = await import('../../src/shared/segment');
    const m = disk(100, 100, 40);
    for (const [x, y] of [[180, 40], [181, 40], [180, 41]]) m[y * N + x] = 255; // соринка
    m[100 * N + 100] = 0; m[100 * N + 101] = 0; // дырка
    const second = disk(200, 200, 15);
    for (let i = 0; i < m.length; i++) if (second[i]) m[i] = 255;
    const c = cleanMask(m);
    expect(c[40 * N + 180]).toBeLessThan(128);
    expect(c[100 * N + 100]).toBeGreaterThanOrEqual(128);
    expect(c[200 * N + 200]).toBe(255);
    expect(c[100 * N + 70]).toBe(255);
  });
});
