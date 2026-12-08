// Выделение объекта (нейросеть SAM 2.1): маска — 256 × 256 вероятностей на весь кадр (кадр сжат в квадрат,
// поэтому сетка ложится на доли кадра без поправки на пропорции). Здесь — чистые функции: выбор маски, подсказка
// для следующего кадра при слежении, контур для показа под курсором и мягкая альфа по краям объекта.
// Их проверяют тесты; нейросеть запускает main/ai/segment.ts.

/** Сторона маски нейросети. */
export const MASK_N = 256;

/** Точка подсказки: доли кадра исходника; label 1 — «это объект», 0 — «это не объект». */
export interface ObjPoint { x: number; y: number; label: 0 | 1 }

/** Рамка в долях кадра. */
export interface FBox { x0: number; y0: number; x1: number; y1: number }

export interface MaskStats {
  /** доля кадра под маской */
  area: number;
  box: FBox;
  cx: number;
  cy: number;
  /** точка глубже всего внутри маски (подсказка «это объект» для следующего кадра) */
  ix: number;
  iy: number;
}

const sigmoid = (v: number) => 1 / (1 + Math.exp(-v));

/** Логиты нейросети (n × n) → вероятности 0…255. */
export function probFromLogits(logits: ArrayLike<number>, n = MASK_N, offset = 0): Uint8Array {
  const out = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) out[i] = Math.round(sigmoid(logits[offset + i]) * 255);
  return out;
}

/**
 * Без соринок: отдельные крошечные кусочки маски (блики, буквы надписи рядом) убираются, крошечные дырки внутри
 * объекта заливаются. Крошечные — меньше 2 % самого большого куска (и не больше пары десятков клеток).
 */
export function cleanMask(m: Uint8Array, n = MASK_N): Uint8Array {
  const out = m.slice();
  const lab = new Int32Array(n * n).fill(-1);
  const stack = new Int32Array(n * n);
  const comps: { inside: boolean; size: number; cells: number[]; border: boolean }[] = [];
  for (let s = 0; s < n * n; s++) {
    if (lab[s] >= 0) continue;
    const inside = m[s] >= 128;
    const id = comps.length;
    const cells: number[] = [];
    let border = false;
    let top = 0;
    stack[top++] = s;
    lab[s] = id;
    while (top) {
      const i = stack[--top];
      cells.push(i);
      const x = i % n, y = (i - x) / n;
      if (x === 0 || y === 0 || x === n - 1 || y === n - 1) border = true;
      const nb = [x > 0 ? i - 1 : -1, x < n - 1 ? i + 1 : -1, y > 0 ? i - n : -1, y < n - 1 ? i + n : -1];
      for (const j of nb) if (j >= 0 && lab[j] < 0 && (m[j] >= 128) === inside) { lab[j] = id; stack[top++] = j; }
    }
    comps.push({ inside, size: cells.length, cells, border });
  }
  const biggest = Math.max(0, ...comps.filter((c) => c.inside).map((c) => c.size));
  if (!biggest) return out;
  const tiny = Math.max(6, biggest * 0.02);
  for (const c of comps) {
    if (c.size >= tiny) continue;
    if (c.inside) for (const i of c.cells) out[i] = Math.min(out[i], 100); // соринка — убрать
    else if (!c.border) for (const i of c.cells) out[i] = Math.max(out[i], 160); // дырка — залить
  }
  return out;
}

/** Пересечение / объединение двух масок (порог 50 %). Обе пустые — 1. */
export function maskIou(a: Uint8Array, b: Uint8Array): number {
  let inter = 0, uni = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] >= 128, y = b[i] >= 128;
    if (x && y) inter++;
    if (x || y) uni++;
  }
  return uni ? inter / uni : 1;
}

/** Сколько клеток внутри маски. */
export function maskArea(m: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < m.length; i++) if (m[i] >= 128) n++;
  return n;
}

/**
 * Площадь, рамка, центр и самая «глубокая» точка маски (расстояние до края — двумя проходами, шахматная метрика).
 * Пустая маска — null.
 */
export function maskStats(m: Uint8Array, n = MASK_N): MaskStats | null {
  let cnt = 0, sx = 0, sy = 0, x0 = n, y0 = n, x1 = -1, y1 = -1;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (m[y * n + x] < 128) continue;
    cnt++; sx += x; sy += y;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (!cnt) return null;
  // расстояние до края (вне маски — 0, край кадра — тоже край)
  const d = new Uint16Array(n * n);
  const BIG = 65000;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x;
    if (m[i] < 128) { d[i] = 0; continue; }
    const up = y > 0 ? d[i - n] : 0, left = x > 0 ? d[i - 1] : 0;
    d[i] = Math.min(BIG, Math.min(up, left) + 1);
  }
  let best = -1, bi = 0;
  for (let y = n - 1; y >= 0; y--) for (let x = n - 1; x >= 0; x--) {
    const i = y * n + x;
    if (!d[i]) continue;
    const down = y < n - 1 ? d[i + n] : 0, right = x < n - 1 ? d[i + 1] : 0;
    d[i] = Math.min(d[i], Math.min(down, right) + 1);
    // при равной глубине — ближе к центру масс
    const k = d[i] * 4096 - Math.abs(x - sx / cnt) - Math.abs(y - sy / cnt);
    if (k > best) { best = k; bi = i; }
  }
  const f = (v: number) => (v + 0.5) / n;
  return {
    area: cnt / (n * n), box: { x0: x0 / n, y0: y0 / n, x1: (x1 + 1) / n, y1: (y1 + 1) / n },
    cx: f(sx / cnt), cy: f(sy / cnt), ix: f(bi % n), iy: f(Math.floor(bi / n)),
  };
}

/** Маска, сдвинутая на (dx, dy) долей кадра (для сравнения с кадром, где объект уже сдвинулся). */
export function shiftMask(m: Uint8Array, dx: number, dy: number, n = MASK_N): Uint8Array {
  const sx = Math.round(dx * n), sy = Math.round(dy * n);
  if (!sx && !sy) return m;
  const out = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) {
    const yy = y - sy;
    if (yy < 0 || yy >= n) continue;
    for (let x = 0; x < n; x++) {
      const xx = x - sx;
      if (xx >= 0 && xx < n) out[y * n + x] = m[yy * n + xx];
    }
  }
  return out;
}

/**
 * Какую из трёх масок взять. Нейросеть даёт три варианта (часть, побольше, целиком) и свою оценку каждому.
 * level — выбор человека (0 — самая мелкая … 2 — самая крупная); без него — по оценке нейросети, а при слежении —
 * та, что больше похожа на маску прошлого кадра (так объект не «скачет» между частью и целым).
 */
export function pickMask(cands: Uint8Array[], scores: number[], prev?: Uint8Array | null, level?: number | null): number {
  if (level != null) {
    const order = cands.map((m, i) => ({ i, a: maskArea(m) })).sort((a, b) => a.a - b.a);
    return order[Math.max(0, Math.min(order.length - 1, Math.round(level)))].i;
  }
  let best = 0, bestK = -Infinity;
  const pa = prev ? maskArea(prev) : 0;
  cands.forEach((m, i) => {
    let k = scores[i];
    if (prev) {
      // похожа на прошлую и того же размера — важнее оценки нейросети
      const ratio = pa ? Math.max(1, maskArea(m)) / pa : 1;
      k = 0.6 * maskIou(m, prev) + 0.2 * scores[i] + 0.2 * Math.max(0, 1 - Math.abs(Math.log(ratio)));
    }
    if (k > bestK) { bestK = k; best = i; }
  });
  return best;
}

/**
 * Подсказка для следующего кадра: рамка последней найденной маски, сдвинутая туда, где объект должен быть
 * (dx, dy — ожидаемый сдвиг), с запасом на ускорение; точка «это объект» — самая глубокая точка маски со сдвигом.
 */
export function promptFor(st: MaskStats, dx: number, dy: number): { box: FBox; point: { x: number; y: number } } {
  const w = st.box.x1 - st.box.x0, h = st.box.y1 - st.box.y0;
  const mx = w * 0.06 + 0.006 + Math.abs(dx) * 0.5, my = h * 0.06 + 0.006 + Math.abs(dy) * 0.5;
  const c = (v: number) => Math.max(0, Math.min(1, v));
  const box = { x0: c(st.box.x0 + dx - mx), y0: c(st.box.y0 + dy - my), x1: c(st.box.x1 + dx + mx), y1: c(st.box.y1 + dy + my) };
  return { box, point: { x: c(st.ix + dx), y: c(st.iy + dy) } };
}

/**
 * Скорость объекта (доли кадра за кадр) — по краям рамки: если оба края идут в одну сторону, берём тот, что ушёл
 * дальше (второй может упираться в то, что закрывает объект), если в разные (объект приближается) — середину.
 * Не больше половины размера объекта, чтобы один промах не унёс рамку.
 */
export function velocity(from: MaskStats, to: MaskStats, frames: number): { vx: number; vy: number } {
  const lim = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  const k = Math.max(1, frames);
  const axis = (a0: number, a1: number, b0: number, b1: number) => {
    const d0 = b0 - a0, d1 = b1 - a1;
    // край почти стоит, а другой едет — первый упёрся в то, что закрывает объект
    const stuck = (a: number, b: number) => Math.abs(a) < Math.abs(b) * 0.2;
    if (d0 * d1 > 0 || stuck(d0, d1) || stuck(d1, d0)) return Math.abs(d0) > Math.abs(d1) ? d0 : d1;
    return (d0 + d1) / 2;
  };
  return {
    vx: lim(axis(from.box.x0, from.box.x1, to.box.x0, to.box.x1) / k, Math.max(0.02, (to.box.x1 - to.box.x0) * 0.5)),
    vy: lim(axis(from.box.y0, from.box.y1, to.box.y0, to.box.y1) / k, Math.max(0.02, (to.box.y1 - to.box.y0) * 0.5)),
  };
}

/**
 * Цвета объекта: гистограмма 4 × 4 × 4 по клеткам маски на кадре rgb (side × side). Нужна, чтобы при слежении
 * не перескочить на другой предмет, когда объект закрыли или он ушёл из кадра.
 */
export function maskHist(rgb: ArrayLike<number>, side: number, m: Uint8Array, n = MASK_N): Float32Array {
  const h = new Float32Array(64);
  const k = side / n;
  let cnt = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (m[y * n + x] < 128) continue;
    const px = Math.min(side - 1, Math.floor((x + 0.5) * k)), py = Math.min(side - 1, Math.floor((y + 0.5) * k));
    const i = (py * side + px) * 3;
    h[(rgb[i] >> 6) * 16 + (rgb[i + 1] >> 6) * 4 + (rgb[i + 2] >> 6)]++;
    cnt++;
  }
  if (cnt) for (let i = 0; i < 64; i++) h[i] /= cnt;
  return h;
}

/** Похожесть двух гистограмм цвета: 1 — одинаковые, 0 — ничего общего. */
export function histSim(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.sqrt(a[i] * b[i]);
  return s;
}

/** Рамка и точки маски, сдвинутые на (dx, dy). */
export function shiftStats(st: MaskStats, dx: number, dy: number): MaskStats {
  return { ...st, box: { x0: st.box.x0 + dx, y0: st.box.y0 + dy, x1: st.box.x1 + dx, y1: st.box.y1 + dy }, cx: st.cx + dx, cy: st.cy + dy, ix: st.ix + dx, iy: st.iy + dy };
}

/**
 * Точка «это не объект» для следующего кадра: внутри рамки подсказки, но дальше всего от маски (например, стекло
 * шлема, когда выбрана только его скорлупа) — так нейросеть не расползается на соседнее. Нет такого места — null.
 */
export function negativePoint(m: Uint8Array, box: FBox, dx = 0, dy = 0, n = MASK_N): { x: number; y: number } | null {
  const X0 = Math.max(0, Math.floor(box.x0 * n)), X1 = Math.min(n, Math.ceil(box.x1 * n));
  const Y0 = Math.max(0, Math.floor(box.y0 * n)), Y1 = Math.min(n, Math.ceil(box.y1 * n));
  const w = X1 - X0, h = Y1 - Y0;
  // объект почти во весь кадр — «не объект» внутри рамки ненадёжно (попадает в угол кадра)
  if (w < 4 || h < 4 || w * h > n * n * 0.5) return null;
  const sm = shiftMask(m, dx, dy, n);
  // расстояние до маски (шахматная метрика) внутри рамки; край рамки — не граница
  const BIG = 60000;
  const d = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (sm[(y + Y0) * n + x + X0] >= 128) { d[i] = 0; continue; }
    const up = y > 0 ? d[i - w] : BIG, left = x > 0 ? d[i - 1] : BIG;
    d[i] = Math.min(BIG, Math.min(up, left) + 1);
  }
  let best = -Infinity, bi = -1;
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (!d[i]) continue;
    const down = y < h - 1 ? d[i + w] : BIG, right = x < w - 1 ? d[i + 1] : BIG;
    d[i] = Math.min(d[i], Math.min(down, right) + 1);
    // не у края рамки: там просто фон вокруг объекта, а нужно соседнее внутри (стекло шлема под скорлупой)
    const edge = Math.min(x, y, w - 1 - x, h - 1 - y);
    // при равной дальности — ближе к середине рамки
    if (d[i] < BIG && edge >= Math.min(w, h) * 0.1) {
      const k = d[i] * 4096 - Math.abs(x - w / 2) - Math.abs(y - h / 2);
      if (k > best) { best = k; bi = i; }
    }
  }
  // далеко от объекта (не край маски) — иначе это просто фон в углу рамки
  if (bi < 0 || d[bi] < Math.max(4, Math.min(w, h) * 0.12)) return null;
  return { x: (X0 + (bi % w) + 0.5) / n, y: (Y0 + Math.floor(bi / w) + 0.5) / n };
}

/**
 * Контур маски для показа: отрезки по линии 50 % (марширующие квадраты с подстройкой по вероятности — линия
 * гладкая, а не лесенкой). Координаты — доли кадра. step — шаг сетки (2 — вдвое меньше отрезков).
 */
export function maskContour(m: Uint8Array, n = MASK_N, step = 1): number[] {
  const out: number[] = [];
  const v = (x: number, y: number) => (x < 0 || y < 0 || x >= n || y >= n ? 0 : m[y * n + x]);
  const T = 127.5;
  const lerp = (a: number, b: number) => (a === b ? 0.5 : (T - a) / (b - a));
  for (let y = -step; y < n; y += step) for (let x = -step; x < n; x += step) {
    const a = v(x, y), b = v(x + step, y), c = v(x + step, y + step), d = v(x, y + step);
    const code = (a > T ? 8 : 0) | (b > T ? 4 : 0) | (c > T ? 2 : 0) | (d > T ? 1 : 0);
    if (code === 0 || code === 15) continue;
    // точки на рёбрах: верх, право, низ, лево
    const top = () => [x + step * lerp(a, b), y];
    const right = () => [x + step, y + step * lerp(b, c)];
    const bottom = () => [x + step * lerp(d, c), y + step];
    const left = () => [x, y + step * lerp(a, d)];
    const seg = (p: number[], q: number[]) => out.push((p[0] + 0.5) / n, (p[1] + 0.5) / n, (q[0] + 0.5) / n, (q[1] + 0.5) / n);
    switch (code) {
      case 1: case 14: seg(left(), bottom()); break;
      case 2: case 13: seg(bottom(), right()); break;
      case 3: case 12: seg(left(), right()); break;
      case 4: case 11: seg(top(), right()); break;
      case 6: case 9: seg(top(), bottom()); break;
      case 7: case 8: seg(left(), top()); break;
      case 5: seg(left(), top()); seg(bottom(), right()); break;
      case 10: seg(top(), right()); seg(left(), bottom()); break;
    }
  }
  return out;
}

/** Вероятность маски в точке (u, v долей кадра), с плавным переходом между клетками. */
function sampleProb(m: Uint8Array, n: number, u: number, v: number): number {
  const fx = Math.max(0, Math.min(n - 1, u * n - 0.5)), fy = Math.max(0, Math.min(n - 1, v * n - 0.5));
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const x1 = Math.min(n - 1, x0 + 1), y1 = Math.min(n - 1, y0 + 1);
  const ax = fx - x0, ay = fy - y0;
  const p0 = m[y0 * n + x0] * (1 - ax) + m[y0 * n + x1] * ax;
  const p1 = m[y1 * n + x0] * (1 - ax) + m[y1 * n + x1] * ax;
  return (p0 * (1 - ay) + p1 * ay) / 255;
}

/**
 * Альфа объекта в размере кадра W × H (0…1): маска растягивается плавно (как у самой нейросети — по вероятности,
 * край по линии 50 %), переход — пара пикселей, без «лесенки» клеток.
 */
export function objectAlpha(m0: Uint8Array, W: number, H: number, n = MASK_N): Float32Array {
  const a = new Float32Array(W * H);
  const st = maskStats(m0, n);
  if (!st) return a;
  // там, где нейросеть не уверена (тёмное, блики), вероятность скачет от клетки к клетке — без сглаживания край
  // выходит «пиксельным»
  const m = smoothMask(m0, n);
  // считаем только около объекта
  const pad = 3 / n;
  const X0 = Math.max(0, Math.floor((st.box.x0 - pad) * W)), X1 = Math.min(W, Math.ceil((st.box.x1 + pad) * W));
  const Y0 = Math.max(0, Math.floor((st.box.y0 - pad) * H)), Y1 = Math.min(H, Math.ceil((st.box.y1 + pad) * H));
  // переход 35…65 %: уже — мелкая рябь вероятности там, где нейросеть не уверена, превращается в «клетку»;
  // шире — внутри объекта остаются полупрозрачные пятна (сквозь них видно затемнённый фон и подсветку)
  const k = 0.15;
  for (let y = Y0; y < Y1; y++) {
    const v = (y + 0.5) / H;
    for (let x = X0; x < X1; x++) {
      const p = sampleProb(m, n, (x + 0.5) / W, v);
      const t = Math.max(0, Math.min(1, (p - 0.5 + k) / (2 * k)));
      a[y * W + x] = t * t * (3 - 2 * t);
    }
  }
  return a;
}

/** Маска, слегка размытая (трижды [1 2 1] по строкам и столбцам, ≈ гаусс в клетку с небольшим). */
export function smoothMask(m: Uint8Array, n = MASK_N): Uint8Array {
  const a = Float32Array.from(m);
  const b = new Float32Array(n * n);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x;
      b[i] = (a[i - (x > 0 ? 1 : 0)] + 2 * a[i] + a[i + (x < n - 1 ? 1 : 0)]) / 4;
    }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x;
      a[i] = (b[i - (y > 0 ? n : 0)] + 2 * b[i] + b[i + (y < n - 1 ? n : 0)]) / 4;
    }
  }
  const out = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) out[i] = Math.round(a[i]);
  return out;
}

/** Вероятность между двумя кадрами маски (k — 0…1 от первого ко второму). */
export function blendMasks(a: Uint8Array, b: Uint8Array, k: number): Uint8Array {
  if (k <= 0) return a;
  if (k >= 1) return b;
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = Math.round(a[i] * (1 - k) + b[i] * k);
  return out;
}

/** Сколько кадров в секунду смотрит нейросеть при слежении: на видеокарте — до 30, на процессоре — до 15. */
export const segFps = (fps: number, gpu: boolean): number => Math.max(1, Math.min(fps || 30, gpu ? 30 : 15));
