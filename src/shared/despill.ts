import type { ChromaKey } from './types';

/** У серого, бирюзового и других ключей без явно ведущего G/B не меняем цвет. */
export function spillChannel(color: string): 'green' | 'blue' | null {
  if (!/^#[a-f\d]{6}$/i.test(color)) return null;
  const n = parseInt(color.slice(1), 16);
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  if (g >= Math.max(r, b) + 8) return 'green';
  if (b >= Math.max(r, g) + 8) return 'blue';
  return null;
}

/** Коэффициенты G и B для WebGL, CPU и FFmpeg. Без spill старые проекты выглядят как прежде. */
export function spillLevels(key: ChromaKey): [number, number] {
  const value = key.spill ?? 0;
  if (!Number.isFinite(value) || value <= 0) return [0, 0];
  const strength = Math.min(1, value);
  const channel = spillChannel(key.color);
  return [channel === 'green' ? strength : 0, channel === 'blue' ? strength : 0];
}

/** Убираем лишь избыток канала над средним двух других (despill mix=0.5). */
export function despillValue(channel: number, red: number, other: number, strength: number): number {
  return channel - strength * Math.max(0, channel - (red + other) / 2);
}

/** В режиме blue у FFmpeg по умолчанию всё равно green=-1, задаём оба коэффициента явно. */
export function ffmpegDespill(key: ChromaKey): string | null {
  const [g, b] = spillLevels(key);
  if (!g && !b) return null;
  return `despill=type=${g ? 'green' : 'blue'}:mix=0.5:green=${-g}:blue=${-b}:alpha=0`;
}
