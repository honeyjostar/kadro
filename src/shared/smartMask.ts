import { newTextClip, newTrack } from './defaults';
import { tx } from './i18n';
import { objectReady, objFxWanted } from './objectFx';
import { clipDuration, edit, findClip } from './timeline';
import type { MediaClip, ObjectFx, Project } from './types';

export type RevealMode = NonNullable<ObjectFx['reveal']>['motion'];

export const DEFAULT_TINT = { color: '#3385ff', amount: 0.85 };
export const DEFAULT_TRAIL = { color: '#16d9fa', count: 2, delay: 0.09 };
export const DEFAULT_FRAME: NonNullable<ObjectFx['frame']> = { inset: 0.18, edges: 'bars' };

export const revealOn = (clip: MediaClip) => !!clip.objFx?.reveal &&
  clip.transitionOut?.type === 'fade' && clip.transitionOut.params?.maskReveal === true;

export function revealLimit(p: Project, clipId: string): number {
  const item = findClip(p, clipId);
  if (!item || item.track.kind !== 'main' || item.track.locked || item.clip.type !== 'media') return 0;
  const next = item.track.clips[item.index + 1];
  if (!next || next.type !== 'media') return 0;
  return Math.min(1.8, Math.min(clipDuration(item.clip), clipDuration(next)) * 0.45);
}

/**
 * Фон растворяется в следующем плане раньше, чем уходит объект.
 * Настройка маски и переход — один шаг истории. Не откатываем чужие изменения стыка.
 */
export function setMaskReveal(p: Project, clipId: string, motion: RevealMode | null, seconds = 0.65): Project {
  const item = findClip(p, clipId);
  if (!item || item.clip.type !== 'media' || item.track.locked) return p;
  const c = item.clip;
  const max = revealLimit(p, clipId);
  if (motion && (!(max >= 0.1) || !Number.isFinite(seconds) || !objectReady(c))) return p;
  if (!motion && !c.objFx?.reveal) return p;
  return edit(p, d => {
    const target = findClip(d, clipId)!.clip as MediaClip;
    const fx: ObjectFx = { ...target.objFx };
    if (motion) {
      const previous = revealOn(target) ? fx.reveal?.previous : target.transitionOut;
      fx.reveal = { motion, previous };
      target.transitionOut = { type: 'fade', duration: Math.min(max, Math.max(0.1, seconds)), params: { maskReveal: true } };
    } else {
      if (revealOn(target)) target.transitionOut = fx.reveal?.previous;
      delete fx.reveal;
    }
    target.objFx = objFxWanted(fx) ? fx : undefined;
  });
}

/**
 * Отдельный редактируемый титр над исходной картинкой и нижними объектами,
 * под выбранным передним планом. Остальные титры и субтитры не переставляем.
 */
export function insertDepthTitle(p: Project, clipId: string, text: string): { project: Project; titleId?: string } {
  const item = findClip(p, clipId);
  const title = text.trim();
  if (!title || !item || item.track.locked || item.track.hidden ||
      item.clip.type !== 'media' || !objectReady(item.clip)) return { project: p };
  const c = item.clip;
  const label = newTextClip(c.start, title, {
    bold: true, color: '#ffffff', strokeWidth: 0, shadow: true, bgOpacity: 0, maxWidth: 0.95,
    size: Math.max(48, Math.min(230, Math.round(1580 / Math.max(1, Array.from(title).length)))),
  });
  label.duration = clipDuration(c);
  const project = edit(p, d => {
    const target = findClip(d, clipId)!.clip as MediaClip;
    target.objFx = { ...target.objFx, front: true };
    const track = newTrack('text', tx('Между планами'));
    track.clips = [label];
    const above = d.tracks.findIndex(t => t.kind === 'audio' ||
      (t.kind === 'text' && t.clips.length > 0 && t.clips.every(k => k.type === 'text' && k.role === 'caption')));
    d.tracks.splice(above < 0 ? d.tracks.length : above, 0, track);
  });
  return { project, titleId: label.id };
}
