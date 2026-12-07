// Выделенный объект отдельным слоем: подсветка (светящийся контур), всё вокруг темнее, цвет только у объекта,
// размытый фон, текст за объектом. Как у человека отдельным слоем (person.ts): при показе и экспорте клип
// раскладывается на фон (с затемнением, ч/б или размытием) и вырезанный объект поверх — плеер и экспорт рисуют
// одинаково. Вырезанный объект — файл с прозрачностью от нейросети выделения (clip.object).
import { aiCovers } from './ai';
import type { MediaClip, ObjectFx, Project, Track } from './types';

export const GLOW_DEFAULT = { color: '#ffd84a', width: 16, pulse: false };
export const DIM_DEFAULT = 0.6;
export const OBJ_BLUR_DEFAULT = 0.6;

/** Включено ли что-то. */
export const objFxWanted = (f: ObjectFx | undefined): boolean => !!f && (!!f.glow || !!f.dim || !!f.mono || !!f.blur || !!f.front);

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
  delete layer.object;
  delete layer.objFx;
  delete layer.person;
  return layer;
}

/**
 * Проект для показа и экспорта: у клипов с выделенным объектом фон — сам клип (темнее, ч/б или размыт),
 * а объект — копией на своей дорожке: сразу над клипом или (текст за объектом) над надписями, но под субтитрами.
 * Без таких клипов возвращает тот же проект.
 */
export function expandObject(p: Project): Project {
  if (!p.tracks.some((t) => t.clips.some((c) => c.type === 'media' && objectActive(c)))) return p;
  const d: Project = structuredClone(p);
  const above = new Map<number, Track[]>();
  const front: Track[] = [];
  d.tracks.forEach((t, ti) => {
    if (t.kind === 'audio' || t.kind === 'text') return;
    for (const c of t.clips) {
      if (c.type !== 'media' || !objectActive(c)) continue;
      const f = c.objFx!;
      const layer = objectLayerClip(c, `${c.id}~o`);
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
      // фон: темнее, без цвета, размыт
      c.color = { ...c.color };
      if (f.dim) c.color.brightness = c.color.brightness * (1 - 0.8 * Math.min(1, f.dim));
      if (f.mono) c.color.saturation = 0;
      if (f.blur) c.effects = [...(c.effects ?? []).filter((e) => e.type !== 'blur'), { type: 'blur', amount: Math.min(1, Math.max(0.05, f.blur)) }];
      delete c.objFx;
      const track: Track = { id: `${t.id}~o~${c.id}`, kind: 'video', name: 'object', muted: true, hidden: false, clips: [layer] };
      if (f.front) front.push(track);
      else above.set(ti, [...(above.get(ti) ?? []), track]);
    }
  });
  const out: Track[] = [];
  d.tracks.forEach((t, ti) => { out.push(t); for (const x of above.get(ti) ?? []) out.push(x); });
  const cap = out.findIndex((t) => isCaptionTrack(t) || t.kind === 'audio');
  out.splice(cap < 0 ? out.length : cap, 0, ...front);
  d.tracks = out;
  return d;
}
