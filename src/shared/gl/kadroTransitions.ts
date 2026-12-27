// Собственные переходы Kadro (шейдеры GLSL в формате gl-transitions). Идут в тот же каталог, что и 123 перехода
// gl-transitions: плеер и экспорт рисуют их одинаково. Названия — в GL_RU (glsl.ts).
import type { GlTransitionJson } from './glsl';
import { KADRO_KIT } from './transitionKit';

/** «Огонь»: кадр прогорает снизу вверх — обугленная кромка, раскалённый край, языки пламени, искры, дрожание от жара. */
const FIRE = `// Author: Kadro
// License: GPL-3.0
// Description: The image burns away from the bottom up: a charred rim, a white-hot ember edge, flame tongues and sparks
// Tags: burn, fire, flames

// @range(0.02, 0.25) Ширина раскалённой кромки
uniform float band; // = 0.08
// @range(0, 0.4) Высота языков пламени
uniform float flames; // = 0.16
// @color Цвет пламени
uniform vec3 flameColor; // = vec3(1.0, 0.42, 0.06)

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

vec4 transition(vec2 uv) {
  if (progress <= 0.0) return getFromColor(uv);
  if (progress >= 1.0) return getToColor(uv);
  float t = progress;
  vec2 p = vec2(uv.x * ratio, uv.y);
  // где горит: снизу вверх, по рваному краю
  float n = fbm(p * 2.5 + vec2(3.1, 0.0));
  float field = uv.y * 0.7 + n * 0.5;
  float front = mix(-0.08, 1.28, t);
  float d = field - front; // < 0 — уже сгорело (новый кадр), > 0 — ещё старый
  // воздух дрожит от жара над краем
  float near = 1.0 - smoothstep(0.0, 0.3, abs(d));
  vec2 haze = (vec2(noise(p * 14.0 + vec2(0.0, -t * 40.0)), noise(p * 14.0 + vec2(5.2, -t * 40.0))) - 0.5) * 0.014 * near;
  vec4 from = getFromColor(uv + haze);
  vec4 to = getToColor(uv);
  if (d < 0.0) {
    // новый кадр под краем: тлеющий отсвет и дым, дальше — чистая картинка
    float glow = 1.0 - smoothstep(0.0, band * 1.6, -d);
    // тёплый отсвет: подкрашиваем, а не прибавляем цвет (иначе на синем выходит розовая дымка)
    vec3 c = to.rgb * mix(vec3(1.0), vec3(1.0, 0.6, 0.35) * 0.8, glow * 0.75) + flameColor * glow * glow * 0.35;
    return vec4(min(c, vec3(1.0)), to.a);
  }
  // старый кадр: обугливается у края
  float charred = 1.0 - smoothstep(0.0, band * 2.5, d);
  vec3 c = mix(from.rgb, vec3(0.06, 0.04, 0.03), charred * 0.85);
  // раскалённая кромка: белое → жёлтое → оранжевое → тёмно-красное
  float e = 1.0 - smoothstep(0.0, band * 0.6, d);
  vec3 hot = mix(vec3(0.7, 0.08, 0.0), mix(flameColor, vec3(1.0, 0.95, 0.7), e * e), e);
  c = mix(c, hot, e);
  // языки пламени лижут картинку вверх от края
  float fl = fbm(vec2(p.x * 7.0, p.y * 2.0 - t * 9.0));
  float h = max(0.001, flames * (0.3 + fl));
  float k = clamp(d / h, 0.0, 1.0); // 0 — у края, 1 — кончик языка
  float tongue = (1.0 - smoothstep(0.55, 1.0, k)) * smoothstep(0.3, 0.7, fl);
  vec3 flameCol = mix(vec3(1.0, 0.92, 0.6), mix(flameColor, vec3(0.75, 0.1, 0.02), k), smoothstep(0.0, 0.6, k));
  c = mix(c, flameCol, tongue * (1.0 - k * 0.5));
  // искры: круглые точки летят вверх над краем
  vec2 sp = vec2(p.x * 36.0, p.y * 36.0 - t * 55.0);
  vec2 cell = floor(sp);
  float on = step(0.975, hash(cell));
  vec2 off = vec2(hash(cell + 3.1), hash(cell + 7.7)) * 0.6 + 0.2;
  float dot0 = 1.0 - smoothstep(0.08, 0.2, length(fract(sp) - off));
  float s = on * dot0 * (1.0 - smoothstep(0.0, 0.3, d));
  c += vec3(1.0, 0.75, 0.35) * s;
  return vec4(min(c, vec3(1.0)), from.a);
}
`;

/** «Блоки»: картинка пикселится и рассыпается на квадратные блоки — по каждому бежит трещина, и он падает, открывая новый кадр. */
const BLOCKS = `// Author: Kadro
// License: GPL-3.0
// Description: The image turns into pixels, then breaks into square blocks: each one cracks and falls away, revealing the next shot
// Tags: blocks, pixel, voxel, break

// @range(4, 24) Блоков по ширине
uniform float columns; // = 10.0
// @range(0, 1) Разброс по времени
uniform float spread; // = 0.6

float hash(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

vec4 transition(vec2 uv) {
  if (progress <= 0.0) return getFromColor(uv);
  if (progress >= 1.0) return getToColor(uv);
  float t = progress;
  float cols = max(2.0, floor(columns + 0.5));
  vec2 grid = vec2(cols, max(1.0, floor(cols / ratio + 0.5)));
  vec2 cell = floor(uv * grid);
  vec2 local = fract(uv * grid);
  // у каждого блока свой момент: волна сверху вниз и случайность
  float order = (cell.y + 0.5) / grid.y * (1.0 - spread) + hash(cell) * spread;
  float start = 0.2 + order * 0.5;
  float lp = clamp((t - start) / 0.3, 0.0, 1.0);
  // блок трескается, сжимается и проваливается внутрь — под ним новый кадр
  float k = lp * lp;
  float size = 1.0 - k;
  vec2 q = (local - 0.5) / max(0.001, size) + 0.5 - vec2(0.0, 0.15 * k);
  vec4 to = getToColor(uv);
  if (lp >= 1.0 || q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return to;
  // старый кадр мельчает до крупных пикселей (6 на блок) — как в пиксельной игре
  float px = mix(48.0, 6.0, smoothstep(0.0, 0.35, t));
  vec2 fine = grid * px;
  vec2 src = (cell + q) / grid;
  vec4 from = getFromColor((floor(src * fine) + 0.5) / fine);
  // трещина от центра блока
  vec2 c = q - 0.5;
  float ang = atan(c.y, c.x) + hash(cell + 1.7) * 6.28;
  float crack = (1.0 - smoothstep(0.0, 0.035, abs(sin(ang * 2.5)) * length(c))) * smoothstep(0.0, 0.2, lp);
  // тень по краю блока — видно, что это блоки
  float edge = 1.0 - smoothstep(0.0, 0.07, min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y)));
  vec3 col = from.rgb * (1.0 - 0.6 * crack) * (1.0 - 0.4 * edge * smoothstep(0.0, 0.25, t)) * (1.0 - 0.4 * k);
  return vec4(col, 1.0);
}
`;

export const KADRO_TRANSITIONS: GlTransitionJson[] = [
  {
    name: 'KadroFire', author: 'Kadro', license: 'GPL-3.0',
    description: 'The image burns away from the bottom up: a charred rim, a white-hot ember edge, flame tongues and sparks',
    tags: ['burn', 'fire', 'flames'],
    defaultParams: { band: 0.08, flames: 0.16, flameColor: [1, 0.42, 0.06] },
    paramsTypes: { band: 'float', flames: 'float', flameColor: 'vec3' },
    glsl: FIRE,
  },
  {
    name: 'KadroBlocks', author: 'Kadro', license: 'GPL-3.0',
    description: 'The image turns into pixels, then breaks into square blocks: each one cracks and falls away, revealing the next shot',
    tags: ['blocks', 'pixel', 'voxel', 'break'],
    defaultParams: { columns: 10, spread: 0.6 },
    paramsTypes: { columns: 'float', spread: 'float' },
    glsl: BLOCKS,
  },
  ...KADRO_KIT,
];
