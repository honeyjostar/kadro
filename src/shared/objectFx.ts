// Выделенный объект отдельным слоем: подсветка (светящийся контур), всё вокруг темнее, цвет только у объекта,
// размытый фон, текст за объектом. Как у человека отдельным слоем (person.ts): при показе и экспорте клип
// раскладывается на фон (с затемнением, ч/б или размытием) и вырезанный объект поверх — плеер и экспорт рисуют
// одинаково. Вырезанный объект — файл с прозрачностью от нейросети выделения (clip.object).
import { aiCovers } from './ai';
import { effectiveColor } from './color';
import { DEFAULT_MASK } from './mask';
import { clipDuration } from './timeline';
import type { MediaClip, ObjectFx, Project, Track } from './types';

export const GLOW_DEFAULT = { color: '#ffd84a', width: 16, pulse: false };
export const DIM_DEFAULT = 0.6;
export const OBJ_BLUR_DEFAULT = 0.6;
export const OBJ_HIDE_DEFAULT = 0.8;

const strength = (v?: number) => v !== undefined && Number.isFinite(v) && v > 0 ? Math.min(1, Math.max(0.05, v)) : 0;
const multiplier = (v?: number) => v !== undefined && Number.isFinite(v) ? Math.max(0, Math.min(2, v)) : 1;
const limit = (v: number, min: number, max: number) => Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : min;
const tintOn = (f: ObjectFx) => !!f.tint && /^#[0-9a-f]{6}$/i.test(f.tint.color) && strength(f.tint.amount) > 0;

/** Включено ли что-то. */
export const objFxWanted = (f: ObjectFx | undefined): boolean => !!f && (
  tintOn(f) || (f.still && Number.isFinite(f.still.at)) || !!f.trail || !!f.frame || !!f.reveal ||
  !!f.glow || !!f.dim || !!f.mono || !!f.blur || !!f.front ||
  !!strength(f.pixelate) || !!strength(f.objectBlur) || multiplier(f.brightness) !== 1 || multiplier(f.saturation) !== 1
);

/** Объект вырезан и годится для всего клипа. */
export const objectReady = (c: MediaClip): boolean => !!c.object && aiCovers(c.object, c.in, c.out);

/** Есть ли что показывать. */
export const objectActive = (c: MediaClip): boolean => objFxWanted(c.objFx) && objectReady(c) && !c.person?.layer;

const isCaptionTrack = (t: Track) => t.kind === 'text' && t.clips.length > 0 && t.clips.every((c) => c.type === 'text' && c.role === 'caption');

/** Клип с вырезанным объектом вместо картинки: для слоя поверх и для «Вырезать на слой». */
export function objectLayerClip(c: MediaClip, id: string): MediaClip {
  const layer: MediaClip = structuredClone(c);
  layer.id = id;
  const o = c.object!;
  layer.removeBg = { enabled: true, status: 'ready', path: o.path, rel: o.rel, range: o.range };
  const f = c.objFx;
  if (f) {
    if (tintOn(f)) layer.grade = { ...layer.grade, tint: { color: f.tint!.color, amount: strength(f.tint!.amount) } };
    // Учитываем базовую коррекцию клипа и не переносим сюда настройки фона.
    layer.color.brightness *= multiplier(f.brightness);
    const saturation = multiplier(f.saturation);
    if (saturation !== 1) {
      layer.color.saturation *= saturation;
      // Пресет тоже умножает насыщенность. Большие коэффициенты не примет FFmpeg colorchannelmixer.
      const { s } = effectiveColor(layer.color);
      if (s > 2) layer.color.saturation *= 2 / s;
    }
    const pixelate = strength(f.pixelate);
    const amount = pixelate || strength(f.objectBlur);
    if (amount) {
      const type = pixelate ? 'pixelate' : 'blur';
      // На вырезанном слое меняются только цвета. Сглаживание альфы ослабило бы маску на краях.
      const effects = (layer.effects ?? []).filter((e) => e.type !== type);
      for (const e of effects) {
        if (e.type === 'pixelate' || e.type === 'blur') e.params = { ...e.params, preserveAlpha: true };
      }
      layer.effects = [...effects, { type, amount, params: { preserveAlpha: true } }];
    }
  }
  delete layer.object;
  delete layer.objFx;
  delete layer.objectHold;
  delete layer.person;
  return layer;
}

/** До трёх эхо-слоёв. Смещаем сам источник, а не позицию силуэта в кадре.
 *  У всех один конец, все приглушены и не меняют длину проекта. */
function trailTracks(layer: MediaClip, trackId: string, trail: NonNullable<ObjectFx['trail']>): Track[] {
  const tracks: Track[] = [];
  const count = Math.round(limit(trail.count, 1, 3));
  const delay = limit(trail.delay, 0.035, 0.35);
  const color = /^#[0-9a-f]{6}$/i.test(trail.color) ? trail.color : '#16d9fa';
  for (let k = count; k > 0; k--) {
    const shift = k * delay;
    if (clipDuration(layer) <= shift + 0.09) continue;
    const echo = structuredClone(layer);
    echo.id += '~trail' + k;
    echo.start += shift;
    echo.out -= shift * echo.speed;
    const alpha = 0.54 * Math.pow(0.65, k - 1);
    echo.opacity = (echo.opacity ?? 1) * alpha;
    for (const key of echo.keyframes?.opacity ?? []) key.v *= alpha;
    echo.person = { layer: true, neon: { color, width: 10 + k * 3, pulse: false } };
    echo.grade = { ...echo.grade, tint: { color, amount: 1 } };
    echo.anim = { ...echo.anim, in: { type: 'fade', dur: 0.09 } };
    tracks.push({ id: trackId + '~trail' + k, kind: 'video', name: 'trail', muted: true, hidden: false, clips: [echo] });
  }
  return tracks;
}

/** Стоп-фон, выход за рамку и шлейф не должны воспроизводить скрытые детали
 *  вне маски размытия, которая меняется во времени. */
export function spatialMaskSafe(c: MediaClip): boolean {
  return !c.objFx?.pixelate && !c.objFx?.objectBlur && !c.blurs?.some(b => !b.off);
}

/**
 * Проект для показа и экспорта: у клипов с выделенным объектом фон — сам клип (темнее, ч/б или размыт),
 * а объект — копией на своей дорожке: сразу над клипом или (текст за объектом) над надписями, но под субтитрами.
 * Без таких клипов возвращает тот же проект.
 */
export function expandObject(p: Project): Project {
  if (!p.tracks.some((t) => !t.hidden && t.clips.some((c) => c.type === 'media' && objectActive(c)))) return p;
  const d: Project = structuredClone(p);
  const trackIndex = new Map(d.tracks.map((t, i) => [t.id, i]));
  const above = new Map<number, Track[]>();
  const front: Track[] = [];
  d.tracks.forEach((t, ti) => {
    if (t.hidden || t.kind === 'audio' || t.kind === 'text') return;
    for (const c of t.clips) {
      if (c.type !== 'media' || !objectActive(c)) continue;
      const f = c.objFx!;
      // Портрет уже отделён от размытого фона. Берём его исходные эффекты,
      // чтобы размытие фона не попало на сам объект.
      const portrait = trackIndex.get(`${t.id}~p~${c.id}`) ?? -1;
      const person = d.tracks[portrait]?.clips[0];
      const layer = objectLayerClip(person?.type === 'media' && person.object ? person : c, `${c.id}~o`);
      // светящийся контур рисуется как неон у человека отдельным слоем
      layer.person = { neon: f.glow, layer: true };
      layer.muted = true;
      layer.transitionOut = undefined;
      if (t.kind === 'main') {
        const i = t.clips.indexOf(c);
        const prev = t.clips[i - 1];
        layer.fadeIn = Math.max(c.fadeIn, prev?.type === 'media' ? prev.transitionOut?.duration ?? 0 : 0);
        layer.fadeOut = Math.max(c.fadeOut, c.transitionOut?.duration ?? 0);
        layer.start = c.start;
      }
      const spatial = spatialMaskSafe(c);
      if (spatial && f.still && Number.isFinite(f.still.at)) {
        const fps = d.assets.find(a => a.id === c.assetId)?.fps || 30;
        const end = Math.max(c.in, c.out - 1 / Math.max(1, fps));
        c.objectHold = limit(f.still.at, c.in, end);
      }
      if (spatial && f.frame && !c.mask) {
        const inner = 1 - 2 * limit(f.frame.inset, 0.03, 0.4);
        c.mask = {
          ...DEFAULT_MASK, shape: 'rect', feather: 0,
          w: f.frame.edges === 'bars' ? 1 : inner,
          h: f.frame.edges === 'sides' ? 1 : inner,
        };
        if (person?.type === 'media') person.mask = c.mask;
      }
      if (spatial && t.kind === 'main' && f.reveal && c.transitionOut?.type === 'fade' && c.transitionOut.params?.maskReveal === true) {
        layer.anim = { ...layer.anim, out: { type: f.reveal.motion, dur: c.transitionOut.duration * 0.68 } };
      }
      // фон: темнее, без цвета, размыт
      c.color = { ...c.color };
      if (f.dim) c.color.brightness = c.color.brightness * (1 - 0.8 * Math.min(1, f.dim));
      if (f.mono) c.color.saturation = 0;
      if (f.blur) c.effects = [...(c.effects ?? []).filter((e) => e.type !== 'blur'), { type: 'blur', amount: Math.min(1, Math.max(0.05, f.blur)) }];
      delete c.objFx;
      const track: Track = { id: `${t.id}~o~${c.id}`, kind: 'video', name: 'object', muted: true, hidden: false, clips: [layer] };
      const layers = spatial && f.trail ? [...trailTracks(layer, track.id, f.trail), track] : [track];
      if (f.front) front.push(...layers);
      else {
        // Цвет и скрытие должны быть видны и на самом портрете.
        const onObject = f.pixelate || f.objectBlur || tintOn(f) || f.frame || f.trail || f.reveal || multiplier(f.brightness) !== 1 || multiplier(f.saturation) !== 1;
        const anchor = onObject ? Math.max(ti, portrait) : ti;
        above.set(anchor, [...(above.get(anchor) ?? []), ...layers]);
      }
    }
  });
  const out: Track[] = [];
  d.tracks.forEach((t, ti) => { out.push(t); for (const x of above.get(ti) ?? []) out.push(x); });
  const cap = out.findIndex((t) => isCaptionTrack(t) || t.kind === 'audio');
  out.splice(cap < 0 ? out.length : cap, 0, ...front);
  d.tracks = out;
  return d;
}
