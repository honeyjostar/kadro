// Варианты выделенного участка. Длины и позиции на таймлайне зафиксированы.
import { cutCost, sigSimilarity, windowSig, type AutoMedia, type Highlights } from './autoEdit';
import { frameAutoClips } from './autoFraming';
import { directMedia } from './director';
import type { MediaAsset, MediaClip, Project, Track } from './types';

export type RecutFocus = 'people' | 'action' | 'scenic';
export interface RecutVariant { focus: RecutFocus; project: Project; changed: string[] }

/** После ручной правки положения старую автоматическую проводку стирать нельзя.
 * Сравниваем только положение, пользователь может независимо менять зум и цвет. */
export function recutFrameKey(c: MediaClip): string {
  const keys = (axis: 'x' | 'y') => c.keyframes?.[axis]?.map((k) => [k.t, k.v, k.ease]) ?? [];
  const data = JSON.stringify([c.transform.x, c.transform.y, keys('x'), keys('y')]);
  let h = 2166136261;
  for (let i = 0; i < data.length; i++) h = Math.imul(h ^ data.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

function usable(a: MediaAsset | undefined): a is MediaAsset {
  return !!a && a.kind === 'video' && a.hasVideo && !a.missing && !a.derived && !a.loop && !a.adjust
    && a.duration > 0 && Number.isFinite(a.duration);
}

/** Защищаем обе стороны трекинга, в том числе если за этим клипом едет текст. */
function editable(c: MediaClip): boolean {
  if (c.recutPinned || c.recutPair || c.follow || c.group || c.retime || c.mask || c.chroma || c.blurs?.length
      || c.person || c.object || c.objFx || c.pin || c.photo3d || c.model3d) return false;
  if ([c.removeBg, c.denoise, c.stab, c.beauty, c.enhance, c.blocks, c.voice]
    .some((x) => x && (x.enabled || x.status !== 'none' || x.path))) return false;
  return c.in >= 0 && c.out > c.in && Number.isFinite(c.out) && c.speed > 0;
}

export function recutEligible(p: Project, c: MediaClip): boolean {
  const main = p.tracks.find((t) => t.kind === 'main');
  return !!main && !main.locked && main.clips.includes(c) && editable(c)
    && usable(p.assets.find((a) => a.id === c.assetId))
    && !p.tracks.some((t) => t.clips.some((x) => x.follow?.target === c.id));
}

type Range = [number, number];
interface Source { asset: MediaAsset; hl: Highlights; free: Range[]; sum: Float64Array }
interface Choice { src: Source; start: number; score: number; gap: number }

/** Свободные промежутки одного плана. Заняты даже те секунды, которые будут заменены,
 * иначе пакетная замена просто переставит те же кадры местами. */
function available(duration: number, used: Range[], cuts: number[]): Range[] {
  const occupied = used.concat(cuts.map((t): Range => [t, t])).sort((a, b) => a[0] - b[0]);
  const gaps: Range[] = [];
  let from = 0;
  for (const [a, b] of occupied) {
    if (a > from) gaps.push([from, Math.min(a, duration)]);
    from = Math.max(from, b);
    if (from >= duration) break;
  }
  if (from < duration) gaps.push([from, duration]);
  return gaps;
}

function occupied(tracks: Track[], assets: Map<string, MediaAsset>) {
  const byPath = new Map<string, Range[]>();
  const add = (id: string, a: number, b: number) => {
    const path = assets.get(id)?.path;
    if (!path) return;
    if (!byPath.has(path)) byPath.set(path, []);
    byPath.get(path)!.push([a, b]);
  };
  const visit = (list: Track[]) => {
    for (const track of list) for (const c of track.clips) {
      if (c.type !== 'media') continue;
      add(c.assetId, c.in, c.out);
      if (c.retime) add(c.retime.assetId, c.retime.in, c.retime.out);
      if (c.group) visit(c.group.tracks);
    }
  };
  visit(tracks);
  return byPath;
}

function silent(c: MediaClip, asset: MediaAsset): boolean {
  return c.muted || c.volume === 0 || !asset.hasAudio;
}

// Не усреднять заново тысячи отпечатков для каждого сдвига длинного фрагмента.
function signature(hl: Highlights, start: number, len: number): number[] | null {
  const sample = Math.min(len, 4 * hl.step);
  return windowSig(hl, start + (len - sample) / 2, sample);
}

/** Сканируем свободные места, сохраняя один лучший результат. На длинных исходниках
 * средняя оценка считается за O(1) по накопленным суммам, шаг перебора увеличивается. */
function pick(c: MediaClip, asset: MediaAsset, pool: Source[], prior: Choice[], neighbours: string[], original?: Highlights): Choice | undefined {
  const len = c.out - c.in;
  const audible = !silent(c, asset);
  const old = original ? signature(original, c.in, len) : null;
  const previous = prior.map((x) => signature(x.src.hl, x.start, len)).filter((x) => x !== null);
  const budget = Math.max(50, Math.floor(4000 / Math.max(1, pool.length)));
  let best: Choice | undefined;
  for (const src of pool) {
    const { hl, sum, free } = src;
    // Учитываем и закреплённые планы по краям. При сопоставимом качестве меняем ракурс.
    const repetition = neighbours.filter((path) => path === src.asset.path).length * 0.13;
    const step = Math.max(0.05, Math.min(hl.step, len / 3), src.asset.duration / budget);
    for (let gap = 0; gap < free.length; gap++) {
      const [a, b] = free[gap];
      const span = b - a - len;
      if (span < -1e-8) continue;
      // Всегда смотрим также правый край. В узком зазоре может помещаться ровно один план.
      const count = Math.max(0, Math.ceil(span / step));
      for (let n = 0; n <= count; n++) {
        const start = a + (count ? span * n / count : 0);
        const i = Math.floor(start / hl.step);
        const j = Math.min(hl.score.length, Math.ceil((start + len) / hl.step));
        if (j <= i) continue;
        const mean = (sum[j] - sum[i]) / (j - i);
        const low = Math.min(hl.score[i], hl.score[(i + j) >> 1], hl.score[j - 1]);
        let score = 0.75 * mean + 0.25 * low - repetition;
        if (audible) score -= 0.12 * (Math.min(1, cutCost(hl, start)) + Math.min(1, cutCost(hl, start + len)));
        // Если есть запас, в каждой версии показываем другой отрывок для этого места.
        // При нехватке материала допускаем тот же план, если меняется другой.
        for (const prev of prior) if (prev.src.asset.path === src.asset.path) {
          const d = Math.abs(prev.start - start);
          if (d < len - 1e-8) score -= 1.4 + (1 - d / len);
        }
        if (best && score <= best.score) continue;
        if (old || previous.length) {
          const sig = signature(hl, start, len);
          score -= 0.16 * sigSimilarity(old, sig);
          for (const priorSig of previous) score -= 0.1 * sigSimilarity(priorSig, sig);
        }
        if (!best || score > best.score) best = { src, start, score, gap };
      }
    }
  }
  if (best) {
    const { src, start, gap } = best;
    const [a, b] = src.free[gap];
    src.free.splice(gap, 1, [a, start], [start + len, b]);
    // Две записи медиатеки для одного файла делят интервалы, но сохраняют свои id.
    if (asset.path === src.asset.path && asset.id !== src.asset.id) best.src = { ...src, asset };
  }
  return best;
}

function replace(p: Project, c: MediaClip, pick: Choice, followFaces: boolean): MediaClip {
  const next = structuredClone(c);
  const { src, start } = pick;
  const shift = start - c.in;
  next.in = start;
  next.out = Math.min(start + (c.out - c.in), src.asset.duration);
  next.assetId = src.asset.id;
  if (next.assetId !== c.assetId && src.asset.hasAudio) next.muted = true;
  const manual = c.recutFrame !== undefined ? c.recutFrame !== recutFrameKey(c)
    : !!(c.transform.x || c.transform.y || c.keyframes?.x?.length || c.keyframes?.y?.length);
  delete next.recutFrame;
  if (!manual) {
    next.transform.x = next.transform.y = 0;
    if (next.keyframes) { delete next.keyframes.x; delete next.keyframes.y; }
  }
  for (const keys of Object.values(next.keyframes ?? {})) for (const k of keys ?? []) k.t += shift;
  if (next.autoZoom) next.autoZoom = next.autoZoom.map((t) => t + shift);
  if (!manual && followFaces) {
    const main = p.tracks.find((t) => t.kind === 'main')!;
    if (frameAutoClips({ ...p, tracks: [{ ...main, clips: [next] }] }, [src])) next.recutFrame = recutFrameKey(next);
  }
  return next;
}

/** Все варианты строятся от одного оригинала. Плеер может показывать их по очереди
 * без правок проекта, истории, титров, музыки или исходных оценок анализа. */
export function recutVariants(p: Project, ids: string[], media: AutoMedia[], opts: { otherSources: boolean; followFaces: boolean }): RecutVariant[] {
  const main = p.tracks.find((t) => t.kind === 'main');
  if (!main || main.locked || !ids.length) return [];
  const selected = new Set(ids);
  const shots = main.clips.filter((c): c is MediaClip => c.type === 'media' && selected.has(c.id) && recutEligible(p, c));
  if (!shots.length) return [];
  const assets = new Map(p.assets.map((a) => [a.id, a]));
  const positions = new Map(main.clips.map((c, i) => [c.id, i]));
  const ranges = occupied(p.tracks, assets);
  const inputs = media.filter(({ asset, hl }) => {
    const live = assets.get(asset.id);
    return usable(live) && usable(asset) && asset.path === live.path && live.duration === asset.duration && live.size === asset.size
      && !!hl?.score.length && hl.step > 0 && Number.isFinite(hl.step);
  });
  // Сначала самые требовательные планы: длинные и со звуком, которым нужен свой файл.
  const flexible = (c: MediaClip) => opts.otherSources && silent(c, assets.get(c.assetId)!);
  shots.sort((a, b) => Number(flexible(a)) - Number(flexible(b)) || (b.out - b.in) - (a.out - a.in));
  const versions: RecutVariant[] = [];
  const previous: Map<string, Choice>[] = [];
  for (const focus of ['people', 'action', 'scenic'] as const) {
    const files = new Map<string, Source>();
    for (const { asset, hl } of directMedia(inputs, focus)) {
      if (!hl || files.has(asset.path)) continue;
      const free = available(asset.duration, ranges.get(asset.path) ?? [], hl.cuts);
      const sum = new Float64Array(hl.score.length + 1);
      for (let i = 0; i < hl.score.length; i++) sum[i + 1] = sum[i] + hl.score[i];
      files.set(asset.path, { asset: assets.get(asset.id)!, hl, free, sum });
    }
    const sources = [...files.values()];
    const plan = new Map<string, Choice>();
    for (const c of shots) {
      const asset = assets.get(c.assetId)!;
      const own = files.get(asset.path);
      const pool = flexible(c) ? sources : own ? [own] : [];
      const prior = previous.flatMap((m) => m.get(c.id) ?? []);
      const i = positions.get(c.id)!;
      const neighbours = pool.length > 1 ? [main.clips[i - 1], main.clips[i + 1]].flatMap((n) => {
        if (n?.type !== 'media') return [];
        return plan.get(n.id)?.src.asset.path ?? assets.get(n.assetId)?.path ?? [];
      }) : [];
      const picked = pick(c, asset, pool, prior, neighbours, own?.hl);
      if (picked) plan.set(c.id, picked);
    }
    // Почти одинаковые версии с разницей в несколько кадров не предлагаем.
    const duplicate = previous.some((prev) => prev.size === plan.size && shots.every((c) => {
      const a = plan.get(c.id), b = prev.get(c.id);
      return !a || (!!b && a.src.asset.path === b.src.asset.path && Math.abs(a.start - b.start) < (c.out - c.in) / 2);
    }));
    if (!plan.size || duplicate) continue;
    previous.push(plan);
    const changed: string[] = [];
    const clips = main.clips.map((c) => {
      const choice = plan.get(c.id);
      if (!choice || c.type !== 'media') return c;
      changed.push(c.id);
      return replace(p, c, choice, opts.followFaces);
    });
    const tracks = p.tracks.map((t) => t === main ? { ...t, clips } : t);
    versions.push({ focus, changed, project: { ...p, tracks, updatedAt: Date.now() } });
  }
  return versions;
}
