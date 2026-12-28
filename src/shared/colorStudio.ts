import type { ColorAdjust, Grade } from './types';
import { HSL_BANDS, TONES, type Tone, type Wheel } from './grade';

export interface Look { color: ColorAdjust; grade?: Grade }
export type Gallery = (Look | null)[];
export const SLOTS = ['A', 'B', 'C', 'D'] as const;
export const ZERO: Wheel = { x: 0, y: 0, l: 0 };

/** Координаты круга. Одинаковое ограничение для мыши и стрелок. */
export function wheelPoint(w: Wheel): Wheel {
  const scale = Math.max(1, Math.hypot(w.x, w.y));
  return { x: w.x/scale, y: w.y/scale, l: Math.max(-1, Math.min(1, w.l)) };
}

export function changeWheel(g: Grade | undefined, tone: Tone, point: Wheel): Grade | undefined {
  const wheels = { ...g?.wheels };
  if (point.x || point.y || point.l) wheels[tone] = wheelPoint(point);
  else delete wheels[tone];
  return cleanGrade({ ...g, wheels });
}

export function cleanGrade(grade: Grade): Grade | undefined {
  const next = { ...grade };
  if (!Object.keys(next.wheels ?? {}).length) delete next.wheels;
  if (!next.skin) delete next.skin;
  return Object.values(next).some(Boolean) ? next : undefined;
}

function finite(v: number, min: number, max: number) {
  return Number.isFinite(v) && v >= min && v <= max;
}

/** Никаких пикселей. Слот хранит параметры и при наличии ссылку на локальный .cube. */
function validLook(value: Look | null): value is Look {
  if (!value?.color) return false;
  const {color: c, grade: g} = value;
  if (![c.brightness, c.contrast, c.saturation].every((v) => finite(v, 0, 4))
    || !finite(c.warmth, -1, 1) || !finite(c.presetAmount, 0, 1) || typeof c.preset !== 'string') return false;
  if (!g) return true;
  if (typeof g !== 'object' || Array.isArray(g)) return false;
  if (g.skin !== undefined && !finite(g.skin, 0, 1)) return false;
  if (g.lut && (typeof g.lut.path !== 'string' || typeof g.lut.name !== 'string' || !finite(g.lut.amount, 0, 1))) return false;
  if (g.tint && (typeof g.tint.color !== 'string' || !finite(g.tint.amount, 0, 1))) return false;
  for (const tone of TONES) {
    const w = g.wheels?.[tone];
    if (w && ![w.x,w.y,w.l].every(v => finite(v, -1, 1))) return false;
  }
  for (const { id } of HSL_BANDS) {
    const a = g.hsl?.[id];
    if (a && ![a.h,a.s,a.l].every(v => finite(v,-1,1))) return false;
  }
  for (const curve of Object.values(g.curves ?? {})) {
    if (curve && (!Array.isArray(curve) || !curve.every(p => p && finite(p.x,0,1) && finite(p.y,0,1)))) return false;
  }
  return true;
}

export function parseGallery(raw: string | null): Gallery {
  let list: Gallery = [];
  if (raw) try { list = JSON.parse(raw); } catch { /* Повреждённое хранилище. */ }
  return SLOTS.map((_, i) => Array.isArray(list) && validLook(list[i]) ? list[i] : null);
}

export type Scope = 'wave' | 'parade' | 'vector';
export const SCOPE_H = 192;
export const SCOPE_W = 384;
const luminance = (r: number, g: number, b: number) => .2126*r + .7152*g + .0722*b;

/** Координаты Cb/Cr Rec.709. В центре нейтраль, положительная Cr направлена вверх. */
export function vectorAt(r: number, g: number, b: number) {
  const y = luminance(r, g, b), scale = (SCOPE_H - 2)/255;
  return [Math.round(SCOPE_H/2 + (b-y)*scale/1.8556), Math.round(SCOPE_H/2 - (r-y)*scale/1.5748)];
}

/** Плотности отсчётов 8-битного кадра. Прозрачные пиксели не искажают уровень чёрного. */
export function scopeBins(mode: Scope, data: Uint8ClampedArray, width: number) {
  const bins = new Uint32Array((mode === 'vector' ? SCOPE_H : SCOPE_W)*SCOPE_H);
  const panel = SCOPE_W/3;
  const row = (v: number) => Math.round((255 - v)*(SCOPE_H - 1)/255)*SCOPE_W;
  for (let i=0; i<data.length; i+=4) {
    if (!data[i+3]) continue;
    const r = data[i], g = data[i+1], b = data[i+2];
    if (mode === 'vector') {
      const [x,y] = vectorAt(r,g,b);
      bins[y*SCOPE_H+x]++;
    } else {
      const f = ((i/4) % width)/width;
      if (mode === 'wave') bins[row(luminance(r,g,b)) + Math.floor(f*SCOPE_W)]++;
      else {
        const x = Math.floor(f*panel);
        bins[row(r)+x]++;
        bins[row(g)+x+panel]++;
        bins[row(b)+x+2*panel]++;
      }
    }
  }
  return bins;
}
