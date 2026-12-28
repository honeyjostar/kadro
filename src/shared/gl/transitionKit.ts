import { parseGlsl, type GlTransitionJson } from './glsl';

// Те же исходники можно импортировать в 1.2 как обычные файлы .glsl.
// Пределы, подписи и начальные значения берём из объявления uniform.
function transition(name: string, categoryTag: string, glsl: string): GlTransitionJson {
  const { author, description, tags, params } = parseGlsl(glsl);
  return {
    name, author, description, license: 'GPL-3.0', glsl, tags: [...new Set([categoryTag, ...tags])],
    defaultParams: Object.fromEntries(params.map(p => [p.name, p.value])),
    paramsTypes: Object.fromEntries(params.map(p => [p.name, p.type])),
  };
}

export const KADRO_KIT = [
  transition('KadroGlide', 'motion', `// Name: Панорама по движению
// Author: Kadro
// Description: Directional shutter with softened motion at the cut.
// Tags: cinematic, slide, motion
// @range(-180, 180) Angle
uniform float heading; // = 0.0
// @range(0, 1) Shutter
uniform float shutter; // = 0.6
vec2 kdFold(vec2 uv) { return 1.0 - abs(mod(uv, 2.0) - 1.0); }
vec4 transition(vec2 uv) {
  if (progress <= 0.0) return getFromColor(uv);
  if (progress >= 1.0) return getToColor(uv);
  float q = smoothstep(0.0,1.0,progress);
  float burst = 4.0*q*(1.0-q);
  vec2 dir = vec2(cos(radians(heading)),sin(radians(heading)));
  float mask = smoothstep(0.36,0.64,q-dot(uv-0.5,dir)*0.20);
  vec2 delta = dir*vec2(min(1.0,1.0/ratio),min(1.0,ratio));
  vec4 sum = vec4(0.0);
  for(int j=0;j<9;j++){
    float s = (float(j)-4.0)*0.0375*shutter*burst;
    vec2 p = (uv-0.5)*(1.0-0.16*burst)+0.5+s*delta;
    sum += mix(getFromColor(kdFold(p-0.65*q*q*delta)),getToColor(kdFold(p+0.65*(1.0-q)*(1.0-q)*delta)),mask);
  }
  return sum/9.0;
}`),
  transition('KadroFocus', 'lens', `// Name: Наезд на движение
// Author: Kadro
// Description: A quick push towards the moving subject, easing into the next shot.
// Tags: lens, zoom, cinematic
// @range(0, 1) Center X
uniform float aimX; // = 0.5
// @range(0, 1) Center Y
uniform float aimY; // = 0.5
// @range(0, 1) Depth
uniform float push; // = 0.55
vec4 transition(vec2 uv) {
  if (progress <= 0.0) return getFromColor(uv);
  if (progress >= 1.0) return getToColor(uv);
  vec2 axis = vec2(aimX,aimY);
  float p = smoothstep(0.0,1.0,progress);
  float z = pow(4.0*p*(1.0-p),2.0);
  float f = smoothstep(0.30,0.70,p);
  vec4 sum = vec4(0.0);
  for (int j=0;j<7;j++){
    float d = z*push*(0.39+float(j)*0.055);
    vec2 xy = mix(uv,axis,d);
    sum += mix(getFromColor(xy),getToColor(xy),f);
  }
  return sum/7.0;
}`),
  transition('KadroGlass', 'lens', `// Name: Рифлёное стекло
// Author: Kadro
// Description: Волна прозрачных линз преломляет оба плана и оставляет тонкую радужную кромку.
// Tags: glass, lens, refraction
// @range(4, 28) Число линз
uniform float flutes; // = 13.0
// @range(0, 1) Преломление
uniform float refraction; // = 0.72
// @range(0, 1) Блики
uniform float sheen; // = 0.65

vec2 kgFold(vec2 v) { return 1.0 - abs(mod(v, 2.0) - 1.0); }

vec4 transition(vec2 uv) {
  if (progress <= 0.0) return getFromColor(uv);
  if (progress >= 1.0) return getToColor(uv);
  float p = progress * progress * (3.0 - 2.0 * progress);
  float n = max(4.0, floor(flutes + 0.5));
  float x = uv.x + 0.065 * (uv.y - 0.5) + (p - 0.5) * 0.13;
  float cell = floor(x * n);
  float u = fract(x * n) - 0.5;
  float pos = (cell + 0.5) / n;
  float lag = p * 2.02 - 0.51 - pos + (uv.y - 0.5) * 0.075;
  float bell = 1.0 - smoothstep(0.005, 0.388, abs(lag));
  float swap = smoothstep(-0.13, 0.13, lag + 0.13 * u);
  float curve = u * (1.3 + 3.8 * u * u);
  float k = bell * refraction;
  vec2 bend = vec2((curve + 0.42 * (0.5 - swap)) / n, (0.5 - uv.y) * 0.095 + 0.014 * curve) * k;
  vec2 a = uv + bend, b = uv - bend;
  vec2 chroma = vec2((0.022 + 0.06 * abs(curve)) * k / n, 0.001 * k);
  vec4 c = mix(getFromColor(kgFold(a)), getToColor(kgFold(b)), swap);
  c.r = mix(getFromColor(kgFold(a + chroma)).r, getToColor(kgFold(b - chroma)).r, swap);
  c.b = mix(getFromColor(kgFold(a - chroma)).b, getToColor(kgFold(b + chroma)).b, swap);
  float ridge = exp(-65.0 * abs(u + 0.447));
  float gloss = pow(max(0.0, 1.0 - abs(u + 0.23 + lag * 0.6)), 6.0);
  float light = sheen * bell;
  c.rgb *= 1.0 - light * (0.12 + 0.36 * smoothstep(0.08, 0.50, u));
  c.rgb += vec3(0.81, 0.94, 1.0) * light * (0.70 * ridge + 0.28 * gloss);
  return c;
}
`),
  transition('KadroFilm', 'retro', `// Name: Фотолента
// Author: Kadro
// Description: Камера отъезжает от кадра. Лента прокручивается в кадровом окне и останавливается на следующем плане.
// Tags: analog, film, 35mm
// @range(0.10, 0.32) Отъезд камеры
uniform float pullback; // = 0.23
// @range(-1, 1) Наклон
uniform float tilt; // = -0.46
// @range(0, 1) Засветка
uniform float flare; // = 0.48

float kfBox(vec2 q, vec2 h, float r) {
  vec2 d = abs(q) - h + r;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
}
float kfGate(float d) { return 1.0 - smoothstep(-0.0015, 0.0015, d); }

vec4 transition(vec2 uv) {
  if (progress <= 0.0) return getFromColor(uv);
  if (progress >= 1.0) return getToColor(uv);
  float p = progress;
  float drive = smoothstep(0.16, 0.84, p);
  float ramp = smoothstep(0.0, 0.30, p) * (1.0 - smoothstep(0.70, 1.0, p));
  float moving = 4.0 * drive * (1.0 - drive);
  bool vertical = ratio < 0.88;
  vec2 axis = vertical ? vec2(uv.y, 1.0 - uv.x) : uv;
  float ar = vertical ? 1.0 / ratio : ratio;
  vec2 q = (axis - 0.5) * vec2(ar, 1.0);
  float phi = tilt * ramp * (0.088 + 0.07 * (drive - 0.5));
  q = mat2(cos(phi), -sin(phi), sin(phi), cos(phi)) * q;
  q /= vec2(ar, 1.0) * (1.0 - pullback * ramp);
  q.y += 0.008 * moving * sin(18.85 * drive);
  float pitch = 1.0 + 0.068 / ar;
  q.x += drive * pitch;
  float frameNo = floor(q.x / pitch + 0.5);
  vec2 local = vec2(q.x - pitch * frameNo, q.y);
  vec2 filmUV = vertical ? vec2(0.5 - local.y, local.x + 0.5) : local + 0.5;
  float d = kfBox(local * vec2(ar, 1.0), vec2(0.5 * ar, 0.5), 0.024 * ramp);
  float inside = mix(1.0, kfGate(d), smoothstep(0.0, 0.08, ramp));
  vec2 smear = vec2(0.016 * moving / ar, 0.0);
  if (vertical) smear = smear.yx;
  vec4 frameColor = vec4(0.0);
  for (int i = 0; i < 5; ++i) {
    vec2 sampleUV = clamp(filmUV + (float(i) - 2.0) * smear, 0.0, 1.0);
    frameColor += (frameNo < 0.5 ? getFromColor(sampleUV) : getToColor(sampleUV)) * 0.2;
  }
  float grain = fract(52.982 * fract(dot(floor(q * vec2(820.0 * ar, 820.0)), vec2(0.06711, 0.00583)))) - 0.5;
  vec3 matte = vec3(0.053, 0.044, 0.054) + 0.024 * grain;
  float perfX = (fract(q.x * ar / 0.127 + 0.5) - 0.5) * 0.127;
  vec2 perf = vec2(perfX, abs(q.y) - 0.555);
  float punched = kfGate(kfBox(perf, vec2(0.037, 0.023), 0.007));
  float rail = kfGate(abs(abs(q.y) - 0.607) - 0.001);
  vec3 base = vec3(0.94, 0.869, 0.744) * (1.0 - 0.11 * abs(q.x - drive));
  matte = mix(matte + vec3(0.75, 0.30, 0.075) * rail, base, punched);
  matte = mix(matte, vec3(0.016, 0.014, 0.021), smoothstep(0.625, 0.630, abs(q.y)));
  vec3 stock = frameColor.rgb * (1.0 - 0.14 * ramp * smoothstep(0.25, 0.72, length(local)));
  stock += vec3(0.027, 0.016, 0.009) * ramp + grain * 0.045 * ramp;
  vec3 color = mix(matte, stock, inside);
  float leakX = q.x - pitch * 0.5 + 0.12 * q.y;
  float leak = exp(-6.0 * abs(leakX) * ar) * (0.4 + smoothstep(-0.3, 0.6, q.y));
  color += vec3(1.0, 0.34, 0.064) * leak * ramp * flare;
  return vec4(color, mix(1.0, frameColor.a, inside));
}
`),
  transition('KadroTrail', 'wipe', `// Name: Световой след
// Author: Kadro
// Description: Узкие световые нити проводят границу между сценами, как на длинной выдержке.
// Tags: light, motion, silk
// @range(0, 1) Изгиб
uniform float curvature; // = 0.72
// @range(0, 1) Сияние
uniform float glow; // = 0.74
// @color Цвет следа
uniform vec3 trailColor; // = vec3(1.0, 0.32, 0.075)

float ktPath(float u, float p) {
  float arc = sin(6.283185 * (u - 0.5) + 2.45 * (p - 0.5));
  return 0.5 + 2.46 * (p - 0.5) + 0.42 * (u - 0.5) + 0.196 * curvature * arc;
}

vec4 transition(vec2 uv) {
  if (progress <= 0.0) return getFromColor(uv);
  if (progress >= 1.0) return getToColor(uv);
  float p = progress * 0.60 + 0.4 * smoothstep(0.0, 1.0, progress);
  bool portrait = ratio < 1.0;
  float ar = portrait ? 1.0 / ratio : ratio;
  vec2 q = portrait ? vec2(uv.y, uv.x) : uv;
  float d = q.y - ktPath(q.x, p);
  if (d > 0.79) return getFromColor(uv);
  if (d < -0.79) return getToColor(uv);
  float pulse = smoothstep(0.035, 0.29, p) * (1.0 - smoothstep(0.71, 0.965, p));
  float halo = exp(-8.5 * abs(d));
  vec2 offset = vec2(0.012, -0.038) * pulse * halo;
  if (portrait) offset = offset.yx;
  float mask = smoothstep(-0.055, 0.075, d);
  vec4 c = mix(getToColor(uv + offset), getFromColor(uv - offset), mask);
  float core = exp(-135.0 * abs(d));
  float silk = 0.0;
  float ribbons = 0.0;
  for (int i = 0; i < 7; ++i) {
    float j = float(i) + 1.0;
    float wave = 0.5 + 0.5 * sin(q.x * (2.1 + 0.57 * j) - 5.3 * p + j * 2.449);
    float lane = d + (0.008 + wave * 0.019) * j - 0.008 * j * cos(j * 3.04 + 3.1 * q.x + 5.8 * p);
    float weight = (1.0 - j * 0.095) * (0.35 + wave);
    silk += weight * exp(-abs(lane) * (290.0 - j * 15.0));
    ribbons += weight * exp(-abs(lane) * 46.0);
  }
  float runner = ar * (q.x - (1.9 * p - 0.45));
  float flare = exp(-10.0 * length(vec2(runner, d * 1.7)));
  vec3 warm = mix(trailColor, vec3(1.0), 0.18);
  vec3 light = trailColor * (0.72 * halo + 0.34 * ribbons) + warm * (0.77 * silk + 0.94 * flare);
  light += vec3(1.0, 0.98, 0.92) * (1.52 * core + 0.38 * silk + 0.76 * flare);
  c.rgb = 1.0 - (1.0 - c.rgb) * exp(-pulse * glow * light * 1.78);
  return c;
}
`),
];
