import type { ChromaKey } from './types';

const quantile = (values: number[], q: number) => values.sort((a, b) => a - b)[Math.floor((values.length - 1) * q)];

/** Оцениваем фон по внешней рамке. Середина кадра обычно занята человеком.
 * Не подбираем ключ по редким цветным предметам или разноцветному фону. */
export function sampleScreen(rgba: Uint8ClampedArray, w: number, h: number): ChromaKey | null {
  const green: number[][] = [], blue: number[][] = [];
  const edge = Math.max(1, Math.round(Math.min(w, h) * 0.1));
  let total = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x >= edge && y >= edge && x < w - edge && y < h - edge) continue;
    total++;
    const i = (y * w + x) * 4;
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    if (rgba[i + 3] < 240 || Math.max(g, b) < 60) continue;
    if (g - Math.max(r, b) >= 32) green.push([r, g, b]);
    if (b - Math.max(r, g) >= 32) blue.push([r, g, b]);
  }
  const pixels = green.length > blue.length ? green : blue;
  if (pixels.length < 8 || pixels.length < total * 0.55) return null;
  const rgb = [0, 1, 2].map(i => quantile(pixels.map(c => c[i]), 0.5));
  // Расстояние в UV, в тех же единицах, что у chromakey.
  const distances = pixels.map(([r, g, b]) => {
    r -= rgb[0]; g -= rgb[1]; b -= rgb[2];
    return Math.hypot(-0.16874 * r - 0.33126 * g + 0.5 * b, 0.5 * r - 0.41869 * g - 0.08131 * b)
      * 224 / (255 * 255 * Math.SQRT2);
  });
  const spread = quantile(distances, 0.85);
  if (spread > 0.13) return null;
  const similarity = Math.round(Math.max(0.055, spread + 0.025) * 200) / 200;
  return { color: '#' + rgb.map(c => c.toString(16).padStart(2, '0')).join(''), similarity, smoothness: 0.05, spill: 0.45 };
}
