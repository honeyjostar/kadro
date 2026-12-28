// Shared GLSL ES 1.00. Regenerate the standalone page library and previews with node scripts/make-site-scenes.mjs.
export const SCENE_NOISE = `
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * vnoise(p); p = p * 2.03 + 11.7; a *= 0.5; } return v; }
`;

export const SCENES: Record<string, string> = {
  silk: `
float silkBell(float d) { return exp(-d*d); }

vec3 scene(vec2 uv, float t, float aspect) {
  vec2 p = (uv - .5) * vec2(aspect,1.) / sqrt(aspect);
  float phase = t*.39 + 1.24;
  p += vec2(.09*sin(.81*phase),.045*cos(phase));
  vec2 center = p - vec2(.18*cos(phase*.56),.04);
  float curl = .46 + .15*cos(phase) - 2.67*exp(-dot(center,center)*4.7);
  float c = cos(curl), s = sin(curl);
  vec2 q = mat2(c,s,-s,c)*p;
  q.y += .095*sin(q.x*4. + phase*.75) + .25*q.x*q.x;
  vec3 col = vec3(.012,.002,.048);
  float fiber = h21(floor(uv*vec2(1800.*aspect,1800.))) - .5;
  for (int i=0; i<7; ++i) {
    float k = float(i);
    float swing = phase*.69 + k*1.76;
    float x = q.x + .14*sin(swing);
    float b = .62 - .207*k + .122*sin(3.9*x+swing) + .07*cos(5.3*x-k*.59);
    float d = b-q.y;
    float width = .18+.07*cos(5.4*x - k + .46*phase);
    float h = d/width;
    float light = .5+.5*cos(x*5.7+k*1.14+phase);
    float band = clamp((k-1.6)*.265 + .24*sin(4.2*x + .45*phase),0.,1.);
    vec3 dye = mix(vec3(1.,.026,.298),vec3(.79,.04,.99),smoothstep(.0,.57,band));
    dye = mix(dye,vec3(.072,.21,1.),smoothstep(.51,1.,band));
    float crest = silkBell((h-.32)*2.65);
    float gloss = silkBell((h-.18-.08*light)*8.8);
    float stitch = sin(255.*h + x*48.)*sin(63.*h+70.*x);
    float shine = .46+.68*light;
    float wrap = (.038+.83*crest+.24*silkBell((h-1.37)*2.6))*shine;
    vec3 layer = dye*wrap + (dye*.5+.5)*gloss*shine*shine*.59;
    layer += (vec3(.83,.58,.95)+dye)*silkBell(d*390.)*.23*shine;
    float ridge = silkBell((h+.02)*20.)+.35*silkBell((h-.078)*36.);
    layer += (dye*.5+.5)*ridge*shine*.55;
    float reflected = silkBell((h-1.16+.38*light)*22.) + .33*silkBell((h-.95+.37*light)*8.);
    layer += (dye*.85+.15)*reflected*.38*light;
    layer *= 1.+stitch*.04+fiber*.071;
    col *= 1.-.88*exp(-max(0.,-d)*24.);
    col = mix(col,layer,smoothstep(-.0014,.0014,d));
  }
  return col + vec3(.011,.005,.023) + .016*fiber;
}
`,

  aurora: `
// Fjord. Sky and mountain silhouettes reflect in the same rippled water plane.
float fjordStars(vec2 p, float t) {
  vec2 id = floor(p);
  float s = h21(id);
  vec2 d = fract(p) - 0.19 - 0.62 * vec2(h21(id + 19.0), h21(id - 3.2));
  float r = dot(d,d);
  float k = s * s * s;
  return smoothstep(0.56, 1.0, s) * (0.75 + 0.25 * sin(s * 144.0 + t * (s + 0.8)))
       * (exp(-r * mix(2700.0, 360.0, k)) + 0.13 * exp(-r * 54.0));
}
vec3 skyRibbon(float x, float y, float t, float layer) {
  // Converging rays trace the magnetic curtain, with a folded lower edge.
  float u = x / (1.34 - 0.71 * y) + 1.39 * layer + 0.025 * sin(t * 0.39 + layer)
          + 0.12 * layer * sin(3.0 * x + 0.79 * sin(t * 0.16));
  float trail = u * 9.0 + t * 0.26;
  float fold = sin(trail + 0.56 * sin(trail * 1.86 - t * 0.54));
  float bend = 0.049 * sin(7.5 * u - 0.23 * t + layer) + 0.029 * fold;
  float base = 0.48 + 0.181 * layer + bend + 0.11 * sin(4.31 * u - 0.67 + 0.44 * sin(t * 0.31));
  float d = y - base;
  float light = vnoise(vec2(u * 15.0 - t * 0.31, layer * 6.7 + t * 0.16));
  float rays = 0.43 + 0.55 * vnoise(vec2(u * 118.0 - t * 1.41, t * 0.24));
  rays += 0.28 * vnoise(vec2(u * 332.0 + t * 1.32, 2.8));
  float edge = smoothstep(-0.027, 0.022, d);
  float drop = exp(-max(0.0,d) * (7.5 + 6.0 * light));
  float energy = (0.42 + 0.44 * fold + 0.46 * light) * (1.16 - 0.21 * layer);
  vec3 core = mix(vec3(0.04,0.94,0.58), vec3(0.45,0.33,1.0), layer);
  vec3 hue = mix(core, vec3(0.51,0.16,1.0), smoothstep(0.022, 0.225, d));
  return energy * (hue * rays * drop * edge * 1.31 + core * 0.16 * exp(-abs(d) * 11.0));
}
vec3 scene(vec2 uv, float t, float aspect) {
  float waterline = 0.244;
  float x = (uv.x - 0.5) * aspect;
  float y = uv.y;
  float depth = max(0.0, waterline - y);
  float ripple = 0.0;
  if (y < waterline) {
    vec2 wave = vec2(x * 21.0 + t * 0.53, depth * 358.0 - t * 1.65);
    ripple = vnoise(wave) + 0.67 * vnoise(wave * 2.32 + t * 1.01) - 0.835;
    x += ripple * (0.002 + depth * 0.12);
    y = waterline + depth * (1.43 + ripple * 0.97);
  }
  vec2 p = vec2(x, y);
  float horizon = exp(-4.3 * (y - waterline));
  vec3 col = mix(vec3(0.006,0.011,0.059), vec3(0.047,0.28,0.46), horizon);
  float nebula = fbm(p * vec2(3.0,5.0) + vec2(t * 0.013,2.4));
  col += vec3(0.16,0.071,0.30) * nebula * nebula;
  col += vec3(0.82,0.91,1.0) * (fjordStars(p * 42.0, t) + 0.44 * fjordStars(p * 103.0, t + 6.7));
  col += skyRibbon(x, y, t, 0.0) + skyRibbon(x, y, t, 1.0);
  col += vec3(0.18,0.44,0.63) * exp(-16.0 * (y - waterline)) * (0.96 - 0.63 * abs(x));
  if (y < 0.55) {
    for (int i = 0; i < 3; i++) {
      float layer = float(i);
      float q = x * (13.0 - 2.6 * layer) + 3.1 * layer + 9.24;
      float crag = fbm(vec2(q, 4.77 * layer));
      float side = abs(x + 0.08 * sin(layer * 3.9));
      float height = 0.075 - 0.058 * layer + (crag - 0.51) * 0.19 + min(0.113, side * (0.085 + 0.18 * layer));
      float ridge = height + waterline - y;
      float flank = vnoise(vec2(q * 8.3 + y * 58.0, y * 31.0));
      float grit = vnoise(vec2(q * 26.0 + y * 133.0, y * 104.0));
      float snow = smoothstep(0.67, 0.78, crag - 5.1 * ridge + 0.19 * flank + 0.16 * grit);
      vec3 rock = mix(vec3(0.035,0.10,0.19),vec3(0.003,0.009,0.027),layer * 0.5);
      rock += (1.0 - 0.5 * layer) * (vec3(0.23,0.34,0.47) * snow * grit + vec3(0.038,0.115,0.12) * horizon);
      col = mix(col, rock, smoothstep(-0.0016, 0.0007, ridge));
    }
  }
  if (depth > 0.0) {
    col *= vec3(0.57,0.75,0.87) * (0.88 + 0.35 * ripple);
    col += vec3(0.022,0.055,0.09) * smoothstep(0.12,0.62,ripple);
  }
  return col * (1.0 - 0.29 * dot(uv - 0.5,uv - 0.5));
}
`,

  glass: `
float lensBell(float d) { return exp(-d*d); }

vec3 scene(vec2 uv, float t, float aspect) {
  vec2 p = (uv - .5) * vec2(aspect,1.) / sqrt(aspect);
  float phase = .42*t;
  vec3 snow = vec3(.91,.97,.99), ink = vec3(.106,.066,.328);
  vec3 fog = mix(vec3(.68,.65,.95),snow,.56+.42*sin(p.x*3.+p.y*4.+.7*phase));
  fog += vec3(-.21,.046,.039)*lensBell((p.x-.38)*2.+.41*p.y);

  float turn = -.93 + phase*.6;
  float c=cos(turn), s=sin(turn);
  vec2 q = mat2(c,s,-s,c)*p*1.093;
  q.x *= 1.27+.11*sin(phase);
  float a = atan(q.y,q.x+.00001);
  float r = length(q);
  float arc = a*3. + .86*phase;
  float ring = .302+.036*sin(arc)+.023*cos(2.*a-phase);
  float thick = .118+.041*sin(2.*a+phase*.91)+.025*cos(arc-.4);
  float x = (r-ring)/thick;
  float d = abs(x);
  float blur = lensBell(x*.64)*smoothstep(.0,.13,r);
  fog -= vec3(.22,.26,.04)*blur;
  fog += vec3(.08,.02,.09)*lensBell((d-1.11)*4.)*smoothstep(.0,.14,r);
  if (d>=1.02) return fog;
  float z = sqrt(max(0.,1.-x*x));
  float sweep = sin(a-turn+.65)+.39*cos(arc)+.25*sin(phase);
  float lens = 1.87*x+.64*z + .58*sweep;
  float shift = .36*cos(a*3.+phase)+.17*phase;
  vec3 ice = vec3(.06,.81,1.);
  vec3 orchid = vec3(.72,.39,1.);
  vec3 rose = vec3(1.,.51,.85);
  vec3 prism = mix(orchid,ice,.5+.5*cos(lens*3.+shift));
  prism = mix(prism,rose,.5+.5*cos(arc+1.6*lens));
  vec3 glass = mix(fog,prism,.87-.68*z);
  glass = mix(glass,ink,.68*lensBell((lens-.2)*2.5));
  glass = mix(glass,prism,.7*lensBell((lens+.15)*9.));
  glass += .52*lensBell((lens-.64)*11.)+.32*lensBell((lens+1.25)*4.);
  float key = x+.31*sweep;
  float streak = .64*lensBell((key+.67)*42.)+.43*lensBell((key-.78)*56.);
  vec2 N = vec2(cos(a-turn),sin(a-turn))*x;
  float ray = N.x*.87-N.y*.42+z*.55;
  float tube = ray+.52*cos(2.*a-phase)-.39;
  float refraction = .88*sin(a-turn+phase*.47)+.38*cos(arc-.1)-.87*x;
  glass = mix(glass,ink,.68*lensBell((tube-.72)*4.3));
  glass = mix(glass,ink,.78*lensBell((refraction+.86)*8.1));
  glass += vec3(.1,.45,.95)*lensBell((tube-.57)*19.);
  glass += vec3(.83,.77,1.)*lensBell((tube+.41)*8.)*(.44+.32*cos(3.*a+phase));
  glass += ice*.35*lensBell((refraction+.74)*18.);
  glass += vec3(.86,.95,1.)*(.42*lensBell((refraction-.83)*28.)+.93*lensBell((tube-.33)*54.));
  glass += vec3(.72,.76,1.)*lensBell((refraction+.31)*12.)*.37;
  glass *= 1.-.66*lensBell((d-.925)*21.);
  glass += prism*(.29*lensBell((d-.84)*26.) + .42*lensBell((d-.969)*92.));
  glass += .42*lensBell((d-.901)*65.)+.44*lensBell((d-.973)*81.);
  glass += (.65+.43*cos(2.*a+phase))*streak;
  glass += .069*cos(vec3(.3,1.3,2.4)+lens*17.+shift)*d;
  return mix(glass,fog,smoothstep(.988,1.012,d));
}
`,

  eclipse: `
// A sliver of stellar light on the limb of a dark world. The ring plane
// intersects the view ray both ahead of the planet and behind it.
float orbitDust(vec2 p, float t, float cutoff) {
  vec2 ip = floor(p);
  float seed = h21(ip);
  if (seed < cutoff) return 0.0;
  vec2 q = fract(p) - 0.085 - 0.83 * vec2(h21(ip+3.1), h21(ip-8.6));
  float r = dot(q,q);
  float b = (seed - cutoff) / (1.0 - cutoff);
  b *= b;
  float lum = (0.50 + 0.29 * sin(seed * 317.0 + 1.65 * t) + 0.51 * b);
  return lum * (exp(-r * (755.0 - 610.0 * b)) + 0.09 * b * exp(-r * 35.0));
}
float coronalSpot(vec2 p, float size) {
  vec2 u = p / size;
  return exp(-25.0 * dot(u,u)) + 0.43 * exp(-1.28 * length(u))
       + 0.39 * exp(-2.8 * abs(u.x) - 154.0 * abs(u.y))
       + 0.32 * exp(-5.3 * abs(u.y) - 108.0 * abs(u.x));
}
vec3 scene(vec2 uv, float t, float aspect) {
  vec2 p = (uv - 0.5) * vec2(aspect,1.0);
  float clock = t * 0.092;
  vec2 sky = p + vec2(0.026 * sin(clock),0.012 * cos(clock * 0.9));
  // Warped, turbulent gas and a streak of dark dust across the luminous band.
  vec2 q = mat2(0.81,-0.586,0.586,0.81) * sky;
  float gas = fbm(q * 4.7 + 4.1 + clock * 0.24);
  vec2 base = q * vec2(5.3,9.2) + vec2(gas * 1.2, gas * 2.71);
  float clump = fbm(base + vec2(-clock * 0.14, 3.2));
  float fine = fbm(base * 3.8 + clump * 2.4);
  float band = q.y + 0.19 * (gas - 0.5) + 0.083 * (clump - 0.5);
  float host = exp(-4.8 * abs(band)) * (0.50 + 0.95 * clump) * (0.56 + fine);
  float emission = smoothstep(0.34, 0.72, clump * 0.8 + fine * 0.2);
  float lane = smoothstep(0.00, 0.075, abs(band + 0.058 * (fine - 0.5)));
  vec3 violet = vec3(0.64,0.16,0.88);
  vec3 blue = vec3(0.054,0.32,0.96);
  vec3 nebula = mix(blue, violet, smoothstep(-0.4,0.3,q.x + gas - 0.48));
  vec3 col = vec3(0.009,0.008,0.032) + host * (0.16 + 0.67 * emission * lane) * nebula;
  col += vec3(0.46,0.56,0.92) * host * emission * emission * lane * 0.64;
  float stars = orbitDust(sky * 36.0, t, 0.82) + 0.91 * orbitDust(sky * 104.0, 0.8 * t, 0.62);
  col += vec3(0.89,0.93,1.0) * (stars * (0.58 + 0.71 * host) + 0.52 * host * orbitDust(sky * 218.0, 0.25 * t, 0.49));
  col += vec3(0.67,0.79,1.0) * coronalSpot(sky - vec2(-0.17,0.316),0.035);
  col += vec3(0.97,0.68,1.0) * coronalSpot(sky - vec2(0.184,-0.304),0.024);
  // Oblique, differentially rotating ice rings.
  vec2 world = p - vec2(0.007 * sin(clock), -0.02 + 0.014 * sin(clock * 1.4));
  float size = min(0.31,aspect * 0.338);
  vec2 n = world / size;
  float r = length(n);
  float angle = 0.4 + 0.038 * sin(clock);
  vec2 ring = mat2(cos(angle),-sin(angle),sin(angle),cos(angle)) * n;
  ring.y *= 5.3;
  float rho = length(ring);
  float rings = smoothstep(1.09,1.17,rho) * (1.0 - smoothstep(1.64,1.91,rho));
  rings *= 0.16 + 0.84 * smoothstep(0.012,0.033,abs(rho-1.42));
  float scatter = vnoise(vec2(rho * 144.0, ring.x * 2.4 + clock));
  rings *= 0.56 + scatter * 0.38 + 0.31 * sin(rho * 41.0) + 0.11 * sin(rho * 113.0);
  rings += 0.84 * exp(-abs(rho - 1.62) * 124.0) + 0.37 * exp(-abs(rho - 2.01) * 98.0);
  vec3 ice = mix(vec3(0.23,0.33,1.0), vec3(1.0,0.66,0.98), smoothstep(-1.1,1.1,ring.x));
  ice *= rings * 0.68;
  if (ring.y > 0.0) col += ice;
  // Let the rim bloom into the nebula outside the silhouette.
  vec2 normal = n / max(0.001,r);
  float arc = 1.18 + 0.17 * sin(clock * 1.5);
  vec2 sun = vec2(cos(arc),sin(arc));
  float side = max(0.0, dot(normal,sun));
  vec3 rim = mix(vec3(0.31,0.42,1.0),vec3(0.94,0.53,1.0),smoothstep(-0.54,0.61,normal.x));
  col += rim * (0.18 + side * side) * (0.71 * exp(-abs(r-1.0) * 11.0) + 0.21 * exp(-abs(r-1.0) * 2.0));
  vec3 shade = vec3(0.004,0.004,0.020) + vec3(0.024,0.016,0.042) * gas;
  shade += rim * (0.036 + 0.46 * side * side) * exp(-abs(r - 1.0) * 13.0);
  col = mix(shade, col, smoothstep(0.998,1.004,r));
  col += mix(rim,vec3(1.0),side * 0.83) * (0.11 + 1.42 * side * side) * exp(-abs(r-1.0) * 103.0);
  if (ring.y <= 0.0) col += ice * mix(0.3,1.0,smoothstep(-0.4,0.65,ring.x));
  col += vec3(0.92,0.79,1.0) * (1.23 + 0.08 * sin(t*1.6)) * coronalSpot(n - sun,0.47);
  col += vec3(0.41,0.47,1.0) * 0.45 * exp(-11.0 * length(n - sun));
  return col * (1.0 - 0.53 * dot(uv - 0.5,uv - 0.5));
}
`,

  coast: `
// Blue hour. Each ridgeline moves with its own parallax and fog bank.
float mountainBird(vec2 p, float flap) {
  float wing = abs(p.x);
  float sweep = wing * (1.01 + 0.39 * sin(flap)) - wing * wing * 0.87;
  float thick = mix(0.135,0.008,smoothstep(0.0,1.0,wing));
  return (1.0 - smoothstep(thick,thick + 0.051,abs(p.y - sweep))) * (1.0 - smoothstep(0.8,1.0,wing));
}
float pineTips(float x, float seed) {
  float z = floor(x);
  float k = h21(vec2(z,seed));
  float width = abs(fract(x) - 0.5);
  return (0.25 + 0.75 * k) * max(0.0,1.0 - 1.94 * width);
}
vec3 scene(vec2 uv, float t, float aspect) {
  float x = (uv.x - 0.5) * aspect;
  float y = uv.y;
  float breeze = 0.09 * t;
  float drift = 0.032 * sin(breeze);
  vec2 p = vec2(x,y);
  vec2 moon = vec2(0.057 + drift * 0.19, 0.694 + 0.012 * sin(breeze * 0.83));
  float radius = 0.092;
  vec2 disc = (p - moon) / radius;
  float r = length(disc);
  // Cool rose sky with a pale scatter halo around the moon.
  vec3 mist = vec3(1.0,0.775,0.875);
  vec3 col = mix(mist, vec3(0.305,0.36,0.708), smoothstep(0.43,1.07,y));
  col += vec3(0.34,0.237,0.205) * exp(-0.74 * r);
  col += vec3(0.071,0.06,0.103) * exp(-5.3 * abs(r-1.0));
  if (r < 1.02) {
    float maria = fbm(disc * 2.45 + 5.78);
    float rock = vnoise(disc * 13.0 + maria * 3.0);
    float shade = 0.15 * smoothstep(0.33,0.7,maria) + 0.032 * rock;
    vec3 pearl = mix(vec3(1.0,0.99,0.99), vec3(1.0,0.825,0.899), smoothstep(-0.36,1.0,-disc.y));
    col = mix(col, pearl - vec3(0.57,0.87,0.51) * shade, 1.0 - smoothstep(0.987,1.009,r));
  }
  if (y > 0.45) {
    vec2 wisps = vec2(x * 3.6 - t * 0.036, 15.0 * y + sin(3.0 * x + breeze) * 0.36);
    float cloud = fbm(wisps) + 0.18 * vnoise(wisps * 2.2 + vec2(breeze,1.3));
    float veil = smoothstep(0.54,0.90,cloud) * (1.0 - smoothstep(0.55,0.98,y)) * 0.88;
    col = mix(col, vec3(0.995,0.866,0.951), veil);
    vec2 id = floor(p * 70.0);
    float star = max(0.0,1.0 - 8.0 * length(fract(p * 70.0) - 0.5));
    col += star * step(0.96,h21(id)) * smoothstep(0.54, 0.9, y) * (0.3 + 0.25 * sin(t + id.x));
    // A small flock glides past the distant peaks.
    for (int i = 0; i < 4; i++) {
      float b = float(i);
      vec2 perch = vec2(-0.104 + 0.041 * b - 0.16 * sin(breeze * 0.94),
                         0.58 + 0.046 * sin(2.2 * b + 0.25) + 0.019 * sin(t * 0.33 + b));
      vec2 d = (p - perch) / (0.013 - 0.0016 * b);
      col = mix(col,vec3(0.24,0.19,0.37),0.89 * mountainBird(d,t * 3.9 + 1.72 * b));
    }
  }
  if (y < 0.67) {
    vec2 fogUV = vec2(x * 3.5 + t * 0.035, y * 24.0);
    float vapor = fbm(fogUV);
    for (int i = 0; i < 6; i++) {
      float j = float(i);
      float near = j * 0.2;
      float u = x + drift * (0.16 + near);
      float range = (7.4 - j * 0.9) * u + 2.4 * j;
      float height = 0.478 - 0.083 * j + 0.065 * sin(u * 7.3 + j * 2.85 - 0.9);
      float detail = fbm(vec2(range + 23.8, 2.93 * j + 8.4));
      height += (detail - 0.46) * mix(0.19,0.096,near);
      height += 0.015 * near + 0.12 * min(0.6,abs(x)) * near;
      if (j > 2.5) {
        float trees = pineTips(u * (163.0 - j * 17.0),j);
        trees = max(trees,pineTips(u * (305.0 - j * 28.0) + 2.49,j + 9.0) * 0.73);
        height += 0.036 * trees * near * near;
      }
      float dist = height - y;
      if (dist > -0.003) {
        vec3 hue = mix(vec3(0.71,0.57,0.788),vec3(0.025,0.034,0.113),near);
        hue += vec3(0.137,0.076,0.098) * (detail - 0.4) + vec3(0.16,0.045,0.08) * (0.5 - near);
        float fold = vnoise(vec2((u - dist * 0.57) * 62.0, y * 11.0));
        hue += (fold - 0.5) * vec3(0.072,0.045,0.073) * (1.0-near);
        if (j < 1.5) {
          float scree = vnoise(vec2((u - dist * 0.61) * 247.0, y * 105.0));
          float cap = smoothstep(0.59,0.76,detail + fold * 0.25 + 0.11 * scree - dist * 6.4);
          hue = mix(hue,vec3(0.97,0.816,0.91), cap * (0.62 + 0.38 * scree));
        }
        float mistFloor = 0.47 - j * 0.081 + 0.028 * sin(x * 8.0 + j + breeze);
        float fog = smoothstep(-0.02,0.115,mistFloor - y + 0.097 * (vapor - 0.51));
        hue = mix(hue,vec3(0.935,0.815,1.0),fog * (0.73 - near * near * 0.64));
        col = mix(col,hue,smoothstep(-0.0016,0.0007,dist));
      }
    }
  }
  float grain = h21(floor(p * 815.0)) - 0.5;
  return col * (1.0 - 0.19 * dot(uv - 0.5,uv - 0.5)) + grain * 0.018;
}
`,

  pulse: `
float pulseBell(float d) { return exp(-d*d); }

vec3 scene(vec2 uv, float t, float aspect) {
  vec2 p = (uv - .5) * vec2(aspect,1.) / sqrt(aspect);
  float sway = .07*sin(.57*t);
  p.y += .035*cos(.43*t) + p.x*sway;
  p.x += .048*cos(.8*t);
  vec2 sky = p - vec2(.02,.159);
  float r = length(sky);
  float glow = pulseBell(3.*r);
  vec3 ice = vec3(.08,.84,1.);
  vec3 blue = vec3(.046,.18,1.);
  vec3 col = vec3(.003,.007,.034)+vec3(.02,.033,.252)*glow;
  float radius = .177 + .009*sin(2.8*t);
  float halo = r-radius;
  float beam = .54+.46*cos(6.*atan(sky.y,sky.x+.00001)-2.*t);
  col += mix(blue,ice,beam)*(.26*pulseBell(12.*halo) + .58*pulseBell(57.*halo));
  col += (vec3(.6,.81,1.)+ice*.52)*pulseBell(385.*halo);
  vec2 dots = p*33.;
  float n = h21(floor(dots));
  vec2 sparkle = .5+.56*(vec2(h21(floor(dots)+.23),h21(floor(dots)+.61))-.5);
  col += ice*(.45+.32*cos(4.*t+n*505.))*step(.846,n)*pulseBell(14.*length(fract(dots)-sparkle));
  vec2 stars = p*68.;
  float star = h21(floor(stars));
  sparkle = .5+.56*(vec2(h21(floor(stars)+.13),h21(floor(stars)+.73))-.5);
  col += vec3(.54,.65,1.)*step(.91,star)*pulseBell(6.7*length(fract(stars)-sparkle))*(.36+.32*cos(t*2.+72.*star));
  for (int i=0;i<4;i++) {
    float k = float(i);
    float z = .275*k-.79;
    float x = p.x + .042*cos(t*.85+3.*k);
    float phase = t*.61 + k*3.48;
    float bend = .129*sin(5.2*x+phase)+.083*cos(9.*x-1.42*phase)+.021*sin(18.*x+.91*phase);
    float h = .078-.148*k+bend*(.72+.123*k);
    float below = h-p.y;
    float fade = exp(-abs(below)*14.);
    float d = max(.0,below);
    float density = 1.+.26*cos(7.42*x+phase+3.1*d)+.18*sin(9.*x-2.*phase);
    float l = sqrt(.012+d*density)*34.-t*3.+k*3.;
    float wave = abs(fract(l)-.5);
    float streak = pulseBell(wave*(5.5+19.*d));
    float flow = .52+.48*sin(10.*x+t*1.72+k);
    float racer = pulseBell((fract(.098*l-.05*t+z)-.5)*17.);
    vec3 dye = mix(blue,ice,.07+.86*flow);
    float spark = pulseBell((fract(x*.72-.22*t+k*.183+.007*l)-.5)*34.);
    float tint = pulseBell(2.4*(x+.43*sin(t*.71+k)));
    dye = mix(dye,vec3(.39,.12,1.),tint*.52*(1.-flow));
    vec3 rim = mix(ice,vec3(.86,.95,1.),flow);
    vec3 layer = dye*(.07*fade+(.42*fade+.32)*streak + (1.38*streak+.18)*racer);
    layer += rim*(.071*fade + .71*pulseBell(430.*d));
    layer += rim*spark*(.82*streak+.11)*(1.+2.*racer);
    layer *= exp(-d*2.1);
    col += dye*(.27+.1*flow)*fade;
    col = mix(col,layer,smoothstep(-.002,.002,below));
  }
  return col;
}
`,
};
