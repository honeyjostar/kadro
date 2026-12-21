// Автокадрирование готового монтажа. Все времена — в исходнике, в том числе у ускоренных клипов.
import { valueAt } from './anim';
import type { AutoMedia } from './autoEdit';
import { placeOnCanvas, stretchedSize } from './geometry';
import type { Meaning } from './meaning';
import type { Keyframe, MediaClip, Project } from './types';

type Axis = 'x' | 'y';
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Устойчивый центр лица внутри одного плана. Шаг модели может быть больше длины клипа. */
function facePath(m: Meaning, axis: Axis, start: number, end: number, speed: number, cuts: number[]): Keyframe[] {
  const pos = axis === 'x' ? m.cx : m.cy;
  const { step, face } = m;
  if (!face || !pos) return [];
  const first = Math.ceil(start / step - 1e-7);
  const stop = Math.ceil(end / step - 1e-7);
  const valid = (i: number) => face[i] >= 0.18 && face[i] <= 1 && Number.isFinite(pos[i]) && pos[i] >= 0 && pos[i] <= 1;
  const hits: number[] = [];
  for (let i = first; i < Math.min(stop, face.length); i++) if (valid(i)) hits.push(i);
  // Короткий фрагмент между отсчётами. Только если соседние кадры согласны и между ними нет склейки.
  if (first === stop && step <= 2 && valid(first - 1) && valid(first) && Math.abs(pos[first] - pos[first - 1]) < 0.1
      && !cuts.some((t) => t > (first - 1) * step && t <= first * step)) {
    return [{ t: start, v: (pos[first] + pos[first - 1]) / 2 }];
  }
  // Не двигать камеру из-за одного случайного лица во всём плане или слишком редкого разбора.
  if (!hits.length || hits.length < (stop - first) * 0.45) return [];
  if (hits.length === 1 && (face[hits[0]] < 0.4 || end - start > 2.2)) return [];

  // При двух героях детектор иногда на один отсчёт переключается на другое лицо.
  const stable = hits.filter((i, j) => {
    if (j === 0 || j === hits.length - 1) return true;
    const l = pos[hits[j - 1]], r = pos[hits[j + 1]];
    return !(Math.abs(l - r) < 0.1 && Math.abs(pos[i] - (l + r) / 2) > 0.14);
  });
  if (stable.length <= hits.length / 2) return []; // хаотичное переключение между двумя лицами
  const path: Keyframe[] = [];
  for (const [j, i] of stable.entries()) {
    let sum = pos[i] * face[i], weight = face[i];
    for (const k of [stable[j - 1], stable[j + 1]]) {
      if (k === undefined || Math.abs(k - i) * step > 2) continue;
      const w = face[k] * 0.25;
      sum += w * pos[k];
      weight += w;
    }
    let v = sum / weight;
    const last = path.at(-1);
    if (last) {
      // Не следовать за мелкой дрожью. Проводку ограничиваем по скорости уже на таймлайне.
      const range = 0.38 * (i * step - last.t) / speed;
      v = Math.abs(v - last.v) < 0.018 ? last.v : clamp(v, last.v - range, last.v + range);
    }
    path.push({ t: i * step, v, ease: 'smooth' });
  }
  return path;
}

function frameClip(c: MediaClip, { asset, hl }: AutoMedia, W: number, H: number): boolean {
  const m = hl?.meaning;
  if (!hl || !m?.face?.length || !Number.isFinite(m.step) || m.step <= 0 || asset.kind !== 'video') return false;
  const k = c.keyframes;
  // Не менять ручное кадрирование, трекинг и повороты вокруг произвольной оси.
  if (c.fit !== 'cover' || c.pin || c.tilt || c.retime || c.follow || c.transform.rotation || k?.rotation?.length
      || c.transform.x || c.transform.y || k?.x?.length || k?.y?.length || !(c.out > c.in && c.speed > 0)) return false;
  // При импорте размеры уже приведены к ориентации кадра в плеере и FFmpeg.
  const src = stretchedSize(asset.width, asset.height, c.stretch);
  if (!(src.w > 0 && src.h > 0 && W > 0 && H > 0)) return false;
  const pl = placeOnCanvas(W, H, src.w, src.h, 'cover', { ...c.transform, scale: 1 });
  const axis = pl.w / W > pl.h / H ? 'x' : 'y';
  const ratio = axis === 'x' ? pl.w / W : pl.h / H;
  // Только по оси обрезки. Лимит по минимальному зуму безопасен и между ключами,
  // даже когда кривая приближения не совпадает с проводкой. Оставляем запас на округление при экспорте.
  const zoom = (t: number) => valueAt(k?.scale, c.transform.scale, t);
  const scaleKeys = k?.scale?.filter(({ t }) => t > c.in && t < c.out) ?? [];
  const minZoom = Math.min(zoom(c.in), zoom(c.out), ...scaleKeys.map(({ v }) => v));
  const limit = (ratio * minZoom - 1) / 2 - 0.006;
  if (ratio < 1.04 || !(limit > 0) || minZoom < 1) return false;

  const cuts = hl.cuts.filter((t) => t > c.in && t < c.out);
  const keys: Keyframe[] = [];
  let start = c.in;
  for (const end of [...cuts, c.out]) {
    const path = facePath(m, axis, start, end, c.speed, hl.cuts);
    const still = path.every(({ v }) => v === path[0].v);
    // У склейки удерживаем последний кадр до смены плана. В новом плане свой центр.
    const last = end === c.out ? end : Math.max(start, end - 0.0001 * c.speed);
    const times = new Set([start, last, ...(still ? [] : path.map(({ t }) => t)), ...scaleKeys.map(({ t }) => t)]);
    for (const t of [...times].sort((a, b) => a - b)) {
      if (t < start || t > last) continue;
      const delta = 0.5 - valueAt(path, 0.5, t);
      const v = Math.abs(delta) < 0.015 ? 0 : clamp(delta * ratio * zoom(t), -limit, limit);
      if (keys.length > 1 && keys.at(-1)!.v === v && keys.at(-2)!.v === v) keys.pop();
      // У неподвижного лица повторяем кривую зума. Иначе при наезде оно будет плавать вокруг центра.
      const ease = still ? k?.scale?.findLast((p) => p.t <= t)?.ease : 'smooth';
      keys.push({ t, v, ease });
    }
    start = end;
  }
  // FFmpeg вкладывает выражения ключей друг в друга. Не перегружать граф на длинном сыром исходнике.
  if (keys.length > 40 || !keys.some(({ v }) => Math.abs(v) > 0.015)) return false;
  c.transform = { ...c.transform, [axis]: keys[0].v };
  if (keys.some(({ v }) => v !== keys[0].v)) c.keyframes = { ...k, [axis]: keys };
  return true;
}

/** Применяется один раз к собранному монтажу, до передачи в редактор. Возвращает число перекадрированных клипов. */
export function frameAutoClips(project: Project, media: AutoMedia[]): number {
  const main = project.tracks.find((tr) => tr.kind === 'main');
  if (!main || main.locked) return 0;
  const { width, height } = project.settings;
  const byId = new Map(media.map((m) => [m.asset.id, m]));
  let count = 0;
  for (const c of main.clips) {
    if (c.type !== 'media') continue;
    const item = byId.get(c.assetId);
    if (item && frameClip(c, item, width, height)) count++;
  }
  return count;
}
