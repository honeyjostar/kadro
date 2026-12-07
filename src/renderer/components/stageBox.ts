// Рамка клипа в окне плеера: где на экране лежит кадр клипа (с анимацией, поворотом и «Углами»).
// Нужна плееру (выделение, перетаскивание) и инструментам поверх кадра (обвести, выделить объект).
import { placeOnCanvas, stretchedSize } from '../../shared/geometry';
import { mediaPropsAt } from '../../shared/anim';
import { textBounds } from '../../shared/textRender';
import type { Clip, Project } from '../../shared/types';

export interface Box { id: string; cx: number; cy: number; w: number; h: number; rot: number; kind: 'media' | 'text'; pin?: number[] }

const measure = document.createElement('canvas').getContext('2d')!;

/** Рамка клипа в координатах окна просмотра в момент t (с учётом анимации). */
export function boxOf(p: Project, c: Clip, W: number, H: number, t: number): Box | null {
  if (c.type === 'text') {
    const b = textBounds(measure, c, W, H, t - c.start);
    return { id: c.id, cx: b.cx, cy: b.cy, w: b.w, h: b.h, rot: b.rotation, kind: 'text' };
  }
  const a = p.assets.find((x) => x.id === c.assetId);
  if (!a || a.kind === 'audio') return null;
  if (c.pin) {
    // «Углы»: рамка — по четырём точкам
    const xs = [c.pin[0], c.pin[2], c.pin[4], c.pin[6]].map((v) => v * W);
    const ys = [c.pin[1], c.pin[3], c.pin[5], c.pin[7]].map((v) => v * H);
    const x0 = Math.min(...xs); const x1 = Math.max(...xs); const y0 = Math.min(...ys); const y1 = Math.max(...ys);
    return { id: c.id, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, rot: 0, kind: 'media', pin: c.pin };
  }
  const mp = mediaPropsAt(c, t);
  const ss = stretchedSize(a.width, a.height, c.stretch);
  const pl = placeOnCanvas(W, H, ss.w, ss.h, c.fit, { x: mp.x, y: mp.y, scale: mp.scale, rotation: mp.rotation });
  return { id: c.id, cx: pl.cx, cy: pl.cy, w: pl.w, h: pl.h, rot: pl.rotation, kind: 'media' };
}

export function inside(b: Box, x: number, y: number): boolean {
  const r = (-b.rot * Math.PI) / 180;
  const dx = x - b.cx;
  const dy = y - b.cy;
  const lx = dx * Math.cos(r) - dy * Math.sin(r);
  const ly = dx * Math.sin(r) + dy * Math.cos(r);
  return Math.abs(lx) <= b.w / 2 && Math.abs(ly) <= b.h / 2;
}

/** Точка окна просмотра → доли кадра клипа (с учётом поворота рамки). */
export function toLocal(b: Box, x: number, y: number): { u: number; v: number } {
  const r = (-b.rot * Math.PI) / 180;
  const dx = x - b.cx, dy = y - b.cy;
  return { u: (dx * Math.cos(r) - dy * Math.sin(r)) / b.w + 0.5, v: (dx * Math.sin(r) + dy * Math.cos(r)) / b.h + 0.5 };
}
