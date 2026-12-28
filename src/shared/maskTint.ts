// Перекрашивание только слоя объекта. Сопоставляем яркость исходника с точкой
// на отрезке чёрный → выбранный цвет → белый. Детали теней и бликов сохраняются.
type RGB = [number, number, number];
type Tint = { color: string; amount: number };
const luminance = ([r, g, b]: RGB) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// Один цвет для всей таблицы LUT. Храним только последний.
let cache: { color: string; rgb: RGB; y: number } | undefined;
export function tintPixel(rgb: RGB, tint: Tint): RGB {
  if (!Number.isFinite(tint.amount) || tint.amount <= 0) return rgb;
  if (!cache || cache.color !== tint.color) {
    if (!/^#[a-f0-9]{6}$/i.test(tint.color)) return rgb;
    const hex = Number.parseInt(tint.color.slice(1), 16);
    const target: RGB = [(hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
    cache = { color: tint.color, rgb: target, y: luminance(target) };
  }
  const y = luminance(rgb);
  const a = Math.min(1, tint.amount);
  const light = y > cache.y ? (y - cache.y) / (1 - cache.y) : 0;
  const gain = y < cache.y ? y / cache.y : 1 - light;
  const [r, g, b] = cache.rgb;
  return [
    (1 - a) * rgb[0] + a * (r * gain + light),
    (1 - a) * rgb[1] + a * (g * gain + light),
    (1 - a) * rgb[2] + a * (b * gain + light),
  ];
}
