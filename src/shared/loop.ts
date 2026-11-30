// «Бесконечный ролик»: конец незаметно перетекает в начало. TikTok, Reels и Shorts крутят видео по кругу, а
// повторы засчитываются как досмотры — если склейку не видно, ролик смотрят по второму и третьему разу.
// Как: первые D секунд ролика переезжают в конец и плавно проявляются поверх последних D секунд (картинка и звук),
// а сам ролик теперь начинается с момента D. Последний кадр совпадает с первым, звук перетекает без щелчка.
import { newTrack, uid } from './defaults';
import { tx } from './i18n';
import { clipDuration, clipEnd, edit, layoutMain, mainTrack, placeFree, projectDuration, round } from './timeline';
import type { Clip, Keyframe, MediaClip, Project, TextClip, Track, TrackKind } from './types';

export const LOOP_DEFAULT = 0.5;
export const LOOP_MIN = 0.2;
export const LOOP_MAX = 1.5;
/** Остаток надписи короче этого после обрезки — убираем (мелькнёт и пропадёт). */
const TEXT_MIN = 0.15;

export type LoopResult = { project: Project; dur: number; trackId: string } | { error: string };

/** Сколько секунд реально уйдёт на перетекание: не длиннее трети первого клипа и четверти ролика. */
export function loopDur(p: Project, want = LOOP_DEFAULT): number {
  const first = mainTrack(p).clips[0];
  if (!first || first.type !== 'media') return 0;
  return round(Math.min(LOOP_MAX, Math.max(LOOP_MIN, want), clipDuration(first) / 3, projectDuration(p) / 4), 3);
}

/**
 * Прозрачность копии нарастает с 0 до 1 за время перетекания (ключи — во времени исходника). Полностью видна копия
 * уже на последнем кадре ролика (на кадр раньше конца): тогда последний кадр — ровно предыдущий к первому.
 */
function fadeInKeys(c: MediaClip, v0: number, v1: number, frame: number): Keyframe[] {
  const end = Math.max(c.in + (c.out - c.in) * 0.5, c.out - frame * c.speed);
  return [{ t: round(c.in), v: round(v0, 4), ease: 'linear' }, { t: round(end), v: round(v1, 4), ease: 'linear' }];
}

/** Часть медиаклипа [s0, e0] (время таймлайна) — новым клипом с началом at. */
function mediaPart(c: MediaClip, s0: number, e0: number, at: number): MediaClip {
  const x: MediaClip = structuredClone(c);
  x.id = uid('c');
  x.in = round(c.in + (s0 - c.start) * c.speed);
  x.out = round(c.in + (e0 - c.start) * c.speed);
  x.start = round(at);
  delete x.transitionOut;
  delete x.cutSound;
  if (x.anim) { if (e0 < clipEnd(c) - 1e-3) delete x.anim.out; if (s0 > c.start + 1e-3) delete x.anim.in; }
  return x;
}

/** Срезать у клипа первые cut секунд (он начинается раньше нуля после сдвига). */
function trimFront(c: Clip, cut: number): void {
  if (c.type === 'media') {
    c.in = round(c.in + cut * c.speed);
  } else {
    c.duration = round(c.duration - cut);
    if (c.words) c.words = c.words.filter((w) => w.end > cut + 0.02).map((w) => ({ ...w, start: round(Math.max(0, w.start - cut)), end: round(w.end - cut) }));
    if (c.keyframes) {
      for (const k of Object.keys(c.keyframes) as (keyof NonNullable<TextClip['keyframes']>)[]) {
        c.keyframes[k] = c.keyframes[k]!.map((f) => ({ ...f, t: round(f.t - cut) })).filter((f) => f.t >= -1e-6);
      }
    }
  }
  if (c.anim) delete c.anim.in; // продолжение после склейки цикла не «влетает» заново
  c.start = 0;
}

/**
 * Зациклить ролик. want — длина перетекания, сек (0,2…1,5; по умолчанию 0,5). Ролик становится короче на это время.
 * Надписи не копируются (две надписи поверх друг друга хуже, чем смена надписи на склейке), а сдвигаются вместе со всем.
 */
export function makeLoop(p: Project, want = LOOP_DEFAULT): LoopResult {
  const first = mainTrack(p).clips[0];
  if (!first || first.type !== 'media') return { error: tx('Сначала добавь видео на основную дорожку') };
  const dur = loopDur(p, want);
  if (dur < LOOP_MIN - 1e-6) return { error: tx('Ролик слишком короткий, чтобы зациклить') };
  const T = projectDuration(p);
  const L = round(T - dur);   // новая длина
  const at = round(L - dur);  // отсюда начало ролика проявляется поверх конца
  let trackId = '';
  const project = edit(p, (d) => {
    const main = mainTrack(d);
    const f = main.clips[0] as MediaClip;
    // 1) начало основного клипа — копией на дорожку сразу над основной: проявляется поверх конца
    const frame = 1 / (d.settings.fps || 30);
    const head = mediaPart(f, 0, dur, at);
    head.keyframes = { ...(head.keyframes ?? {}), opacity: fadeInKeys(head, 0, 1, frame) };
    head.fadeIn = dur;
    head.fadeOut = 0;
    const loopTrack: Track = newTrack('video', tx('Цикл'));
    loopTrack.clips.push(head);
    d.tracks.splice(d.tracks.indexOf(main) + 1, 0, loopTrack);
    trackId = loopTrack.id;
    // 2) ролик начинается с момента dur: обрезаем начало первого клипа (основная дорожка выровняется сама)
    f.in = round(f.in + dur * f.speed);
    if (f.anim) delete f.anim.in;
    // 3) остальные дорожки: картинки и звук из первых dur секунд — копией в конец; всё сдвигается на dur влево
    const copies: { kind: Exclude<TrackKind, 'main'>; track: string; clip: MediaClip }[] = [];
    for (const t of d.tracks) {
      if (t.kind === 'main' || t === loopTrack) continue;
      for (const c of t.clips) {
        if (c.type !== 'media') continue;
        const s0 = Math.max(c.start, 0);
        const e0 = Math.min(clipEnd(c), dur);
        if (e0 - s0 < 0.02) continue;
        const x = mediaPart(c, s0, e0, at + s0);
        if (t.kind === 'video') x.keyframes = { ...(x.keyframes ?? {}), opacity: fadeInKeys(x, s0 / dur, e0 / dur, frame) };
        x.fadeIn = s0 < 0.01 ? round(e0 - s0) : 0;
        x.fadeOut = 0;
        copies.push({ kind: t.kind, track: t.id, clip: x });
      }
      t.clips = t.clips.flatMap((c) => {
        const ns = round(c.start - dur);
        const ne = clipEnd(c) - dur;
        if (ne <= (c.type === 'text' ? TEXT_MIN : 0.02)) return [];
        if (ns < 0) trimFront(c, -ns); else c.start = ns;
        return [c];
      });
    }
    for (const x of copies) placeFree(d, x.kind, x.clip, x.track);
    // 4) звук, который играет до самого конца, затихает, пока начало нарастает
    layoutMain(d);
    for (const t of d.tracks) {
      if (t === loopTrack) continue;
      for (const c of t.clips) if (c.type === 'media' && !copies.some((x) => x.clip.id === c.id) && Math.abs(clipEnd(c) - L) < 0.05) c.fadeOut = Math.max(c.fadeOut, dur);
    }
    d.tracks = d.tracks.filter((t) => t.kind === 'main' || t.clips.length > 0);
  });
  return { project, dur, trackId };
}
