// Действия редактора, которые вызываются из разных мест интерфейса.
import { findGameMoments, gameSeries, gameShortProject, type GameLayout } from '../shared/gameClips';
import { tx } from '../shared/i18n';
import { aiCovers, aiSource, aiStale, videoInputFor, videoSource } from '../shared/ai';
import { setMaskReveal } from '../shared/smartMask';
import { normalizeRamp, originalRange } from '../shared/retime';
import { reframeKeyframes } from '../shared/reframe';
import { CAPTION_STYLE, DEFAULT_TRANSFORM, newProject, shortSideOf, sizeFor, uid } from '../shared/defaults';
import { exportSize } from '../shared/geometry';
import type { AiJob, AiOutput, AiResponse, DemoFiles, ExportResult, TtsVoiceId } from '../shared/ipc';
import {
  addAsset, addFree, addText, addToMain, alignMainToBeats, clipDuration, clipLocked, mainTrack, moveClipsBy, trimClip, beatTimes, deleteClips, duplicateClip, findClip, keepSourceRanges, projectDuration, setCaptions,
  splitClip, updateAsset, updateClip, clipEnd, insertFreeze, setRetime, planGroup, applyGroup, ungroupClip, setSettings, sourceTimeAt, type SourceRange,
} from '../shared/timeline';
import { renderTextLayers } from './engine/textExport';
import { renderGlSegments } from './engine/glExport';
import { DEMO_SCENES, DEMO_TEMPLATE, applyTemplate, projectToTemplate, type Template } from '../shared/templates';
import { autoEdit, isFullLength, type AutoMedia, type AutoSummary, type Highlights } from '../shared/autoEdit';
import { recutFrameKey } from '../shared/recut';
import { commitRecut, withRecutPins } from '../shared/recutSession';
import { applyTake, otherTakes } from '../shared/autoTakes';
import type { DirectorOptions } from '../shared/director';
import { readingTime, scriptBase, scriptEdit, splitScript, type ScriptScene, type ScriptSummary } from '../shared/scriptVideo';
import type { AspectKey, BlurRegion, Clip, ExportOptions, MediaAsset, MediaClip, Model3D, ObjectFx, PersonFx, Project, RampPoint, Retime, StickerMotion, TextClip, VoiceEffect, Word } from '../shared/types';
import { retimeWords } from '../shared/captions';
import { cuesToSrt, parseSubtitles } from '../shared/subtitles';
import { copyAttrs } from '../shared/attrs';
import { addClone, type CloneSource } from '../shared/clone';
import { addStickerClip } from '../shared/stickers';
import { applyBoomerang, boomerangPiece } from '../shared/boomerang';
import { matchLut } from '../shared/colorMatch';
import { bassBoost, dramaZoom, MEMES, slowMo, TENSION_MAX, tensionFrom, toBeContinued, type MemeId, type MemeSound } from '../shared/memes';
import { groupCues, guessLang, langInline, splitTranslation, type LangCode } from '../shared/translate';
import { FILTER_PRESETS } from '../shared/color';
import { readTaste } from './shortsTaste';
import { applyBlogStyle, BLOG_STYLES } from '../shared/blogCaptions';
import { api, getState, takeEarlyPatches, type AutoParams } from './store';
import { fmtDur, fmtTime, plural, uidShort } from './util';
import { VoiceRecorder } from './recorder';
import { addMarker, nextMarker, prevMarker, youtubeChapters } from '../shared/markers';
import { SHORT_LENS, prepareMoments, loudnessFrom, shortProject, type MomentPicker, type ShortLen, type ShortMoment, type ShortOpts } from '../shared/shorts';
import type { BlogStyle } from '../shared/blogCaptions';
import { retentionIssues, zoomKeys, type RetIssue } from '../shared/retention';
import { captionCues, dubPhrases, fitSpeed, placeDub, quietOriginal, slotOf } from '../shared/dub';
import { personWanted } from '../shared/person';
import { objFxWanted, objectLayerClip } from '../shared/objectFx';
import type { ObjPoint } from '../shared/segment';
import { SUBSCRIBE_DUR } from '../shared/subscribe';
import { EFFECTS } from '../shared/effects';
import { edit, layoutMain, placeFree, setTransition } from '../shared/timeline';
import { BG_DURATION, bgPreset } from '../shared/backgrounds';
import { TEXT_THEME_DUR, TEXT_THEMES } from '../shared/textThemes';
import { rewardsOpen } from '../shared/rewards';
import { MASCOT_STICKERS } from '../shared/stickers';
import type { EffectType, TransitionType } from '../shared/types';
import { noteUsed } from './favs';
import { findLag, SYNC_MIN_CONFIDENCE, syncedPlacement } from '../shared/audioSync';
import { frameStats, type FrameStats } from '../shared/cover';
import { cutLength, cutRanges, cutTimeline, fillerIndices, transcriptWords } from '../shared/textEdit';
import { COMMAND_CHIPS, parseCommands, type Command } from '../shared/commands';
import { LOOP_DEFAULT, makeLoop } from '../shared/loop';
import { applyAutoZoom, applyBeatPunch, clearAutoZoom, zoomMoments, ZOOM, type ZoomStrength } from '../shared/autoZoom';
import { BLUR_HOLD, linkTracks, newRegion, padFace, regionSpan } from '../shared/blur';
import { mediaKeyTime } from '../shared/anim';
import { addAdjustLayer } from '../shared/adjust';
import { canvasToSource, followKeys, objectPath } from '../shared/follow';
import { aiAllowed, type EnhanceMode } from '../shared/enhance';
import type { BlockSize } from '../shared/blockWorld';
import { clampMix, clampPitch, voiceChanged } from '../shared/voiceFx';
import type { Photo3d, Photo3dMotion } from '../shared/photo3d';

// ---------- импорт ----------
export async function importPaths(paths: string[], place?: { mode: 'main' | 'overlay' | 'auto'; at?: number }): Promise<string[]> {
  // файл субтитров — не медиа: встаёт дорожкой субтитров
  const subs = paths.filter((p) => /\.(srt|vtt)$/i.test(p));
  if (subs.length) { await importSubtitles(subs[subs.length - 1]); paths = paths.filter((p) => !subs.includes(p)); }
  if (!paths.length) return [];
  const s = getState();
  const jobId = `import_${uidShort()}`;
  s.setJob({ id: jobId, label: paths.length > 1 ? tx('Добавляю файлы ({0})', paths.length) : tx('Добавляю файл'), progress: 0.3, cancellable: false });
  try {
    const r = await api.importMedia(paths);
    for (const e of r.errors) s.toast(tx('Не получилось открыть «{0}»: {1}', e.path.split(/[\\/]/).pop(), e.message), 'err');
    if (!r.assets.length) return [];
    getState().commit((p) => r.assets.reduce((acc, a) => addAsset(acc, a), p));
    const ids = r.assets.map((a) => a.id);
    takeEarlyPatches(ids);
    if (place) {
      let at = place.at ?? getState().playhead;
      for (const a of r.assets) {
        const id = addAssetToTimeline(a.id, place.mode, at);
        const f = id ? findClip(getState().project, id) : undefined;
        if (f) at = clipEnd(f.clip);
      }
    }
    return ids;
  } finally {
    getState().setJob(null, jobId);
  }
}

/**
 * Файлы из библиотеки — на таймлайн по порядку (от курсора или от at). Файл, который уже есть в проекте,
 * второй раз не импортируется: берётся тот же.
 */
export async function placeLibraryFiles(paths: string[], place: { mode: 'main' | 'overlay' | 'auto'; at?: number } = { mode: 'auto' }): Promise<void> {
  if (!paths.length) return;
  const have = new Map(getState().project.assets.filter((a) => !a.derived && !a.missing).map((a) => [a.path, a.id]));
  const fresh = paths.filter((p) => !have.has(p));
  if (fresh.length) {
    const ids = await importPaths(fresh);
    ids.forEach((id) => { const a = getState().project.assets.find((x) => x.id === id); if (a) have.set(a.path, id); });
  }
  let at = place.at ?? getState().playhead;
  for (const p of paths) {
    const id = have.get(p);
    if (!id) continue;
    const clipId = addAssetToTimeline(id, place.mode, at);
    const f = clipId ? findClip(getState().project, clipId) : undefined;
    if (f) at = clipEnd(f.clip);
  }
}

/** Папки, брошенные в окно, — в библиотеку; файлы — в проект. */
export async function dropPaths(paths: string[]): Promise<void> {
  if (!paths.length) return;
  const dirs = await api.whichDirs(paths);
  const folders = paths.filter((_, i) => dirs[i]);
  const files = paths.filter((_, i) => !dirs[i]);
  if (folders.length) {
    await api.libAdd(folders);
    getState().setLeftTab('media');
    getState().setLibJump(folders[0]);
    getState().toast(folders.length === 1 ? tx('Папка «{0}» добавлена в библиотеку', folders[0].split(/[\\/]/).pop()) : tx('Папок добавлено в библиотеку: {0}', folders.length), 'ok');
  }
  if (files.length) {
    const empty = projectDuration(getState().project) === 0;
    await importPaths(files, empty ? { mode: 'auto', at: 0 } : undefined);
  }
}

export async function pickAndImport(place?: { mode: 'main' | 'overlay' | 'auto'; at?: number }): Promise<void> {
  const paths = await api.pickMedia();
  await importPaths(paths, place);
}

/** Добавить файл из медиатеки на таймлайн. auto: видео/фото — на основную, звук — на аудиодорожку. */
export function addAssetToTimeline(assetId: string, mode: 'main' | 'overlay' | 'auto', at?: number, range?: SourceRange): string | null {
  const s = getState();
  const a = s.project.assets.find((x) => x.id === assetId);
  if (!a) return null;
  const t = at ?? s.playhead;
  let clipId: string | null = null;
  s.commit((p) => {
    const r = a.kind === 'audio' || mode === 'overlay' ? addFree(p, assetId, t, range) : addToMain(p, assetId, t, range);
    clipId = r.clipId;
    return r.project;
  });
  if (clipId) { s.select([clipId]); s.revealClip(clipId); }
  return clipId;
}

/**
 * Музыка и звуки из раздела «Аудио»: сразу на таймлайн — с начала ролика или к курсору (как выбрано),
 * или только в список. Добавленный клип выделяется, таймлайн прокручивается к нему.
 */
export async function importAudio(paths?: string[]): Promise<string[]> {
  const files = paths ?? await api.pickMedia();
  if (!files.length) return [];
  const where = getState().audioPlace;
  const ids = await importPaths(files, where === 'list' ? undefined : { mode: 'auto', at: where === 'start' ? 0 : getState().playhead });
  if (!ids.length) return ids;
  const s = getState();
  if (where === 'list') s.toast(ids.length === 1 ? tx('Файл в списке — перетащи его на таймлайн или нажми «+»') : tx('Файлов в списке: {0}', ids.length), 'ok');
  else s.toast(tx('На дорожке звука{0}', where === 'start' ? tx(' с начала ролика') : tx(' с {0}', fmtTime(s.playhead))), 'ok');
  return ids;
}

/** Где этот файл на таймлайне: выделить его клипы, курсор — к первому. */
export function findOnTimeline(assetId: string): boolean {
  const s = getState();
  const clips = s.project.tracks.flatMap((t) => t.clips).filter((c) => c.type === 'media' && (c.assetId === assetId || c.retime?.assetId === assetId))
    .sort((a, b) => a.start - b.start);
  if (!clips.length) { s.toast(tx('Этого файла на таймлайне нет')); return false; }
  s.select(clips.map((c) => c.id));
  s.setPlaying(false);
  s.setPlayhead(clips[0].start);
  s.revealClip(clips[0].id);
  return true;
}

// ---------- параметры клипа ----------
/** Ctrl+Shift+C: запомнить параметры выделенного клипа. */
export function copyClipAttrs(): boolean {
  const s = getState();
  const id = s.selection[0];
  const f = id ? findClip(s.project, id) : undefined;
  if (!f) { s.toast(tx('Выдели клип, с которого скопировать параметры')); return false; }
  const name = f.clip.type === 'media' ? s.project.assets.find((a) => a.id === (f.clip as MediaClip).assetId)?.name ?? tx('Клип') : (f.clip as TextClip).text.split('\n')[0].slice(0, 40) || tx('Текст');
  s.setCopiedAttrs(copyAttrs(f.clip, name));
  s.toast(tx('Параметры «{0}» скопированы — выдели другие клипы и нажми Ctrl+Shift+V', name), 'ok');
  return true;
}
/** Ctrl+Shift+V: окно со скопированными параметрами и выбором, что вставить. */
export function openPasteAttrs(): boolean {
  const s = getState();
  if (!s.copiedAttrs) { s.toast(tx('Сначала скопируй параметры клипа: выдели его и нажми Ctrl+Shift+C')); return false; }
  if (!s.selection.length) { s.toast(tx('Выдели клипы, в которые вставить параметры')); return false; }
  s.setPasteOpen(true);
  return true;
}

// ---------- маркеры ----------
/** Маркер там, где линия времени (M). */
export function addMarkerAtPlayhead(): string | null {
  const s = getState();
  s.setPlaying(false);
  let id: string | null = null;
  s.commit((p) => { const r = addMarker(p, s.playhead); id = r.id; return r.project; });
  return id;
}
/** К следующему (dir = 1) или предыдущему (−1) маркеру. */
export function jumpMarker(dir: 1 | -1): void {
  const s = getState();
  const m = dir > 0 ? nextMarker(s.project, s.playhead) : prevMarker(s.project, s.playhead);
  if (!m) return;
  s.setPlaying(false);
  s.setPlayhead(m.t);
}
/** Главы для описания на YouTube — в буфер обмена. */
export async function copyChapters(): Promise<string> {
  const s = getState();
  const { text, problems } = youtubeChapters(s.project);
  if (!text) { s.toast(tx('Поставь маркеры (клавиша M) и назови их — из них получатся главы'), 'info'); return ''; }
  try { await navigator.clipboard.writeText(text); } catch { s.toast(tx('Не удалось скопировать главы'), 'err'); return ''; }
  s.toast(tx('Главы скопированы — вставь их в описание ролика на YouTube'), 'ok');
  for (const p of problems) s.toast(p, 'info');
  return text;
}

// ---------- правка ----------
export function splitAtPlayhead(): void {
  const s = getState();
  const t = s.playhead;
  const targets = s.selection.length
    ? s.selection
    : s.project.tracks.flatMap((tr) => tr.clips.filter((c) => t > c.start && t < clipEnd(c)).map((c) => c.id)).slice(0, 1);
  if (!targets.length) { s.toast(tx('Поставь курсор на клип, который нужно разрезать')); return; }
  let last: string | null = null;
  s.commit((p) => targets.reduce((acc, id) => {
    const r = splitClip(acc, id, t);
    if (r.clipId) last = r.clipId;
    return r.project;
  }, p));
  if (last) s.select([last]);
}

/**
 * Q / W — как в CapCut и Premiere (ripple trim): убрать у клипа под курсором кусок до курсора (Q) или после (W).
 * Клип — выделенный под курсором, иначе — основной дорожки, иначе — любой под курсором.
 */
export function trimAtPlayhead(side: 'left' | 'right'): void {
  const s = getState();
  const t = s.playhead;
  const under = (c: Clip) => t > c.start + 1e-3 && t < clipEnd(c) - 1e-3;
  const sel = s.selection.map((id) => findClip(s.project, id)?.clip).find((c): c is Clip => !!c && under(c));
  const target = sel ?? mainTrack(s.project).clips.find(under) ?? s.project.tracks.flatMap((tr) => tr.clips).find(under);
  if (!target) { s.toast(tx('Поставь курсор на клип: Q убирает кусок до курсора, W — после')); return; }
  if (clipLocked(s.project, target.id)) { s.toast(tx('Дорожка с замком: её клипы не режутся. Сними замок слева от дорожки')); return; }
  const onMain = findClip(s.project, target.id)?.track.kind === 'main';
  let keep: string | null = null;
  s.commit((p) => {
    const r = splitClip(p, target.id, t);
    if (!r.clipId) return p;
    keep = side === 'left' ? r.clipId : target.id;
    return deleteClips(r.project, [side === 'left' ? target.id : r.clipId]);
  });
  if (!keep) return;
  // на основной дорожке всё после сдвинулось влево — курсор на место склейки
  if (side === 'left' && onMain) s.setPlayhead(target.start);
  s.select([keep]);
}

/** ↑ / ↓ — к предыдущей / следующей склейке (начало или конец любого клипа). */
export function jumpEdit(dir: -1 | 1): void {
  const s = getState();
  const t = s.playhead;
  const pts = [...new Set(s.project.tracks.filter((tr) => !tr.hidden).flatMap((tr) => tr.clips.flatMap((c) => [c.start, clipEnd(c)])))].sort((a, b) => a - b);
  const to = dir > 0 ? pts.find((x) => x > t + 1e-3) : [...pts].reverse().find((x) => x < t - 1e-3);
  if (to === undefined) return;
  s.setPlaying(false);
  s.setPlayhead(to);
}

export function deleteSelection(): void {
  const s = getState();
  if (!s.selection.length) return;
  const free = s.selection.filter((id) => !clipLocked(s.project, id));
  if (free.length < s.selection.length) s.toast(tx('Дорожка с замком: её клипы не удаляются. Сними замок слева от дорожки'));
  if (!free.length) return;
  s.commit((p) => deleteClips(p, free));
  s.select(s.selection.filter((id) => !free.includes(id)));
}

export function duplicateSelection(): void {
  const s = getState();
  if (s.selection.length !== 1) return;
  let id = '';
  s.commit((p) => { const r = duplicateClip(p, s.selection[0]); id = r.clipId; return r.project; });
  if (id) s.select([id]);
}

// ---------- ИИ ----------
let progressHooked = false;
function hookProgress(): void {
  if (progressHooked) return;
  progressHooked = true;
  api.onAiProgress((jobId, p, stage) => {
    const j = getState().jobs[jobId];
    if (j) getState().setJob({ ...j, progress: p, stage: stage ?? j.stage });
  });
}

export async function runJob(label: string, job: AiJob, clipId?: string, cancellable = true): Promise<AiResponse> {
  hookProgress();
  const s = getState();
  s.setJob({ id: job.jobId, label, progress: 0, clipId, cancellable });
  try {
    return await api.runAi(job);
  } finally {
    getState().setJob(null, job.jobId);
  }
}

export function cancelJob(id: string): void { api.cancelAi(id); }

export function jobForClip(clipId: string): boolean {
  return Object.values(getState().jobs).some((j) => j.clipId === clipId);
}

function mediaClip(clipId: string): { clip: MediaClip; p: Project } | null {
  const p = getState().project;
  const f = findClip(p, clipId);
  if (!f || f.clip.type !== 'media') return null;
  return { clip: f.clip, p };
}

/** GIF играет по кругу — обработка фрагмента исходника к нему не применяется. */
function gifBlocked(p: Project, c: MediaClip, what: string): boolean {
  const a = p.assets.find((x) => x.id === c.assetId);
  if (!a?.loop) return false;
  getState().toast(tx('{0} не работает с GIF — только с обычным видео', what));
  return true;
}

/** Удалить фон у клипа. done — своё сообщение об успехе. true — получилось. */
export async function removeBackground(clipId: string, forPerson = false, done?: string): Promise<boolean> {
  const m = mediaClip(clipId);
  if (!m || gifBlocked(m.p, m.clip, tx('Удаление фона'))) return false;
  const a = m.p.assets.find((x) => x.id === m.clip.assetId);
  if (!a || a.kind !== 'video') { getState().toast(tx('Удаление фона работает с видео')); return false; }
  const st = videoInputFor(m.clip, 'removeBg');
  const src = st ? { path: st.path, off: st.offset } : { path: a.path, off: 0 };
  const r = await runJob(tx('Удаляю фон'), { kind: 'removeBg', jobId: `bg_${uidShort()}`, path: src.path, in: m.clip.in - src.off, out: m.clip.out - src.off, offset: src.off, width: a.width, height: a.height, fps: Math.min(60, a.fps || 30) }, clipId);
  if (!r.ok || r.output?.kind !== 'removeBg') { if (r.error !== tx('Отменено')) getState().toast(tx('Фон убрать не удалось: {0}', r.error), 'err'); return false; }
  const out = r.output;
  getState().commit((p) => updateClip(p, clipId, { removeBg: { enabled: true, status: 'ready', path: out.path, range: out.range } }));
  getState().toast(done ?? (forPerson ? tx('Человек вырезан — фон остаётся') : tx('Фон удалён')), 'ok');
  return true;
}

/**
 * «Клон себя»: над клипом — копия с другого момента или второй дубль, у копии удаляется фон.
 * Не получилось удалить фон — клон убирается (иначе он просто закрыл бы клип).
 */
export async function cloneSelf(clipId: string, src: CloneSource): Promise<string | null> {
  const r = addClone(getState().project, clipId, src);
  if ('error' in r) { getState().toast(r.error, 'err'); return null; }
  getState().commit(() => r.project);
  getState().select([r.cloneId]);
  const ok = await removeBackground(r.cloneId, false, tx('Клон готов — ты дважды в кадре'));
  if (!ok) { getState().commit((p) => deleteClips(p, [r.cloneId])); getState().select([clipId]); return null; }
  return r.cloneId;
}

export function disableRemoveBg(clipId: string): void {
  getState().commit((p) => {
    const f = findClip(p, clipId);
    if (!f || f.clip.type !== 'media') return p;
    return updateClip(p, clipId, { removeBg: { ...f.clip.removeBg, enabled: false } });
  });
}

export async function enhanceVoice(clipId: string): Promise<void> {
  const m = mediaClip(clipId);
  if (!m) return;
  const a = m.p.assets.find((x) => x.id === m.clip.assetId);
  if (!a || !a.hasAudio) { getState().toast(tx('В этом клипе нет звука')); return; }
  const r = await runJob(tx('Улучшаю голос'), { kind: 'denoise', jobId: `dn_${uidShort()}`, path: a.path, in: m.clip.in, out: m.clip.out }, clipId);
  if (!r.ok || r.output?.kind !== 'denoise') { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', r.error), 'err'); return; }
  const out = r.output;
  getState().commit((p) => updateClip(p, clipId, { denoise: { enabled: true, status: 'ready', path: out.path, range: out.range } }));
  getState().toast(tx('Голос очищен от шума'), 'ok');
  await refreshVoice(clipId);
}

export function disableDenoise(clipId: string): void {
  getState().commit((p) => {
    const f = findClip(p, clipId);
    if (!f || f.clip.type !== 'media') return p;
    return updateClip(p, clipId, { denoise: { ...f.clip.denoise, enabled: false } });
  });
  void refreshVoice(clipId);
}

// ---------- голос: эффекты ----------
/** Включить эффект голоса (обрабатывает звук фрагмента; чистка шума учитывается). Тон (полутоны) и сила эффекта
 *  берутся из opts, а без них — как были у клипа. */
export async function setVoiceEffect(clipId: string, effect: VoiceEffect, opts: { pitch?: number; mix?: number } = {}): Promise<void> {
  const m = mediaClip(clipId);
  if (!m) return;
  const pitch = clampPitch(opts.pitch ?? m.clip.voice?.pitch ?? 0);
  const mix = clampMix(opts.mix ?? m.clip.voice?.mix ?? 1);
  if (!voiceChanged(effect, pitch)) {
    getState().commit((p) => updateClip(p, clipId, { voice: { enabled: false, status: 'none', effect: 'none', pitch: 0, mix } }));
    return;
  }
  const a = m.p.assets.find((x) => x.id === m.clip.assetId);
  if (!a || !a.hasAudio) { getState().toast(tx('В этом клипе нет звука')); return; }
  const withDenoise = m.clip.denoise.enabled;
  const r = await runJob(effect === 'studio' ? tx('Делаю голос студийным') : tx('Меняю голос'), { kind: 'voice', jobId: `vo_${uidShort()}`, path: a.path, in: m.clip.in, out: m.clip.out, effect, denoise: withDenoise, pitch, mix }, clipId);
  if (!r.ok || r.output?.kind !== 'voice') { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', r.error), 'err'); return; }
  const out = r.output;
  getState().commit((p) => updateClip(p, clipId, { voice: { enabled: true, status: 'ready', path: out.path, range: out.range, effect, withDenoise, pitch, mix } }));
  if (effect === 'studio') getState().toast(tx('Голос как в студии — уже в превью и экспорте'), 'ok');
}

/** Эффект голоса пересчитывается, если поменялась чистка шума. */
async function refreshVoice(clipId: string): Promise<void> {
  const m = mediaClip(clipId);
  const fx = m?.clip.voice?.effect ?? 'none';
  if (!m || !voiceChanged(fx, m.clip.voice?.pitch)) return;
  if (m.clip.voice?.withDenoise === m.clip.denoise.enabled && aiCovers(m.clip.voice, m.clip.in, m.clip.out)) return;
  await setVoiceEffect(clipId, fx);
}

// ---------- стабилизация ----------
export async function stabilizeClip(clipId: string, strength?: number, mode?: import('../shared/types').StabilizeMode): Promise<void> {
  const m = mediaClip(clipId);
  if (!m || gifBlocked(m.p, m.clip, tx('Стабилизация'))) return;
  const a = m.p.assets.find((x) => x.id === m.clip.assetId);
  if (!a || a.kind !== 'video') { getState().toast(tx('Стабилизация работает с видео')); return; }
  const en = videoInputFor(m.clip, 'stab');
  strength ??= m.clip.stab?.strength ?? .5;
  mode ??= m.clip.stab?.mode ?? 'walk';
  const src = en ? { path: en.path, off: en.offset } : { path: a.path, off: 0 };
  const r = await runJob(tx('Стабилизирую'), { kind: 'stab', jobId: `st_${uidShort()}`, path: src.path, in: m.clip.in - src.off, out: m.clip.out - src.off, offset: src.off, strength, mode }, clipId);
  if (!r.ok || r.output?.kind !== 'stab') { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', r.error), 'err'); return; }
  const out = r.output;
  const current = mediaClip(clipId)?.clip;
  if (!current || current.assetId !== m.clip.assetId || current.in !== m.clip.in || current.out !== m.clip.out ||
    videoInputFor(current,'stab')?.path !== en?.path) return;
  getState().commit((p) => updateClip(p, clipId, { stab: { enabled: true, status: 'ready', path: out.path, range: out.range, mode, strength } }));
  getState().toast(tx('Видео стабилизировано'), 'ok');
  await rebuildAfter(clipId, 'stab');
}
export function disableStab(clipId: string): void {
  getState().commit((p) => {
    const f = findClip(p, clipId);
    if (!f || f.clip.type !== 'media' || !f.clip.stab) return p;
    return updateClip(p, clipId, { stab: { ...f.clip.stab, enabled: false } });
  });
  void rebuildAfter(clipId, 'stab');
}

/** Обработки картинки идут цепочкой (улучшение → стабилизация → ретушь → блоки → без фона): после смены звена
 *  пересобираем следующие (каждое звено само пересобирает идущие за ним). */
async function rebuildAfter(clipId: string, changed: 'enhance' | 'stab' | 'beauty' | 'blocks'): Promise<void> {
  const c = mediaClip(clipId)?.clip;
  if (!c) return;
  const order = ['enhance', 'stab', 'beauty', 'blocks'] as const;
  const after = order.slice(order.indexOf(changed) + 1);
  if (after.includes('stab') && c.stab?.enabled) { await stabilizeClip(clipId); return; }
  if (after.includes('beauty') && c.beauty?.enabled) { await retouchClip(clipId, c.beauty.smooth, c.beauty.bright); return; }
  if (after.includes('blocks') && c.blocks?.enabled) { await blockWorldClip(clipId, c.blocks.size); return; }
  if (c.removeBg.enabled) await removeBackground(clipId);
  // объект вырезан из прежней картинки — вырезаем заново
  if (mediaClip(clipId)?.clip.object) { const o = mediaClip(clipId)!.clip.object!; await cutObject(clipId, o.at, o.points, o.level ?? null, true).catch(() => false); }
}

// ---------- «Блочный мир» ----------
/** Видео из блоков: вблизи — крупные, вдали — мелкие (глубину видит нейросеть, модель скачивается один раз). */
export async function blockWorldClip(clipId: string, size: BlockSize = 'medium'): Promise<boolean> {
  const m = mediaClip(clipId);
  if (!m || gifBlocked(m.p, m.clip, tx('Блочный мир'))) return false;
  const a = m.p.assets.find((x) => x.id === m.clip.assetId);
  if (!a || a.kind !== 'video') { getState().toast(tx('«Блочный мир» работает с видео')); return false; }
  const inp = videoInputFor(m.clip, 'blocks');
  const src = inp ? { path: inp.path, off: inp.offset } : { path: a.path, off: 0 };
  const r = await runJob(tx('Собираю мир из блоков'), {
    kind: 'blocks', jobId: `bl_${uidShort()}`, path: src.path, in: m.clip.in - src.off, out: m.clip.out - src.off, offset: src.off,
    width: a.width, height: a.height, fps: Math.min(30, a.fps || 30), size, depth: true,
  }, clipId);
  if (!r.ok || r.output?.kind !== 'blocks') { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', r.error), 'err'); return false; }
  const out = r.output;
  getState().commit((p) => updateClip(p, clipId, { blocks: { enabled: true, status: 'ready', path: out.path, range: out.range, size } }));
  getState().toast(tx('Мир из блоков готов — уже в превью и экспорте'), 'ok');
  await rebuildAfter(clipId, 'blocks');
  return true;
}
/** Ctrl+K «Блочный мир»: выделенные видеоклипы, а без выделения — видео основной дорожки. */
export async function blockWorldSelected(size: BlockSize = 'medium'): Promise<void> {
  const vids = cmdVideo().filter((v) => assetOf(v)?.kind === 'video');
  if (!vids.length) { getState().toast(tx('«Блочный мир» работает с видео')); return; }
  for (const x of vids) if (!(await blockWorldClip(x.id, size))) break;
}
export function disableBlockWorld(clipId: string): void {
  getState().commit((p) => {
    const f = findClip(p, clipId);
    if (!f || f.clip.type !== 'media' || !f.clip.blocks) return p;
    return updateClip(p, clipId, { blocks: { ...f.clip.blocks, enabled: false } });
  });
  void rebuildAfter(clipId, 'blocks');
}

// ---------- улучшение качества ----------
/** Маленькое видео → 1080p: «Быстро» (FFmpeg) или «Нейросеть» (Real-ESRGAN, лучше на видеокарте). */
export async function enhanceClip(clipId: string, mode: EnhanceMode): Promise<boolean> {
  const m = mediaClip(clipId);
  if (!m || gifBlocked(m.p, m.clip, tx('Улучшение качества'))) return false;
  const a = m.p.assets.find((x) => x.id === m.clip.assetId);
  if (!a || a.kind !== 'video') { getState().toast(tx('Улучшение качества работает с видео')); return false; }
  if (mode === 'ai' && !aiAllowed(a.width, a.height)) { getState().toast(tx('Видео уже чёткое (больше 720p) — нейросеть почти ничего не добавит. Попробуй «Быстро»: только резкость.')); return false; }
  const r = await runJob(mode === 'ai' ? tx('Улучшаю качество нейросетью') : tx('Улучшаю качество'), {
    kind: 'enhance', jobId: `en_${uidShort()}`, mode, path: a.path, in: m.clip.in, out: m.clip.out, offset: 0, width: a.width, height: a.height, fps: Math.min(60, a.fps || 30),
  }, clipId);
  if (!r.ok || r.output?.kind !== 'enhance') { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', r.error), 'err'); return false; }
  const out = r.output;
  getState().commit((p) => updateClip(p, clipId, { enhance: { enabled: true, status: 'ready', path: out.path, range: out.range, mode, size: out.size } }));
  getState().toast(tx('Качество улучшено: {0}×{1} — уже в превью и экспорте', out.size[0], out.size[1]), 'ok');
  await rebuildAfter(clipId, 'enhance');
  return true;
}
export function disableEnhance(clipId: string): void {
  getState().commit((p) => {
    const f = findClip(p, clipId);
    if (!f || f.clip.type !== 'media' || !f.clip.enhance) return p;
    return updateClip(p, clipId, { enhance: { ...f.clip.enhance, enabled: false } });
  });
  void rebuildAfter(clipId, 'enhance');
}

// ---------- ретушь ----------
export async function retouchClip(clipId: string, smooth: number, bright: number): Promise<void> {
  const m = mediaClip(clipId);
  if (!m || gifBlocked(m.p, m.clip, tx('Ретушь'))) return;
  const a = m.p.assets.find((x) => x.id === m.clip.assetId);
  if (!a || a.kind !== 'video') { getState().toast(tx('Ретушь работает с видео')); return; }
  if (smooth < 0.01 && bright < 0.01) { disableRetouch(clipId); return; }
  const st = videoInputFor(m.clip, 'beauty');
  const src = st ? { path: st.path, off: st.offset } : { path: a.path, off: 0 };
  const r = await runJob(tx('Ретушь'), {
    kind: 'beauty', jobId: `be_${uidShort()}`, path: src.path, in: m.clip.in - src.off, out: m.clip.out - src.off, offset: src.off,
    smooth, bright, width: a.width, height: a.height,
  }, clipId);
  if (!r.ok || r.output?.kind !== 'beauty') { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', r.error), 'err'); return; }
  const out = r.output;
  getState().commit((p) => updateClip(p, clipId, { beauty: { enabled: true, status: 'ready', path: out.path, range: out.range, smooth, bright } }));
  getState().toast(tx('Ретушь готова'), 'ok');
  await rebuildAfter(clipId, 'beauty');
}
export function disableRetouch(clipId: string): void {
  getState().commit((p) => {
    const f = findClip(p, clipId);
    if (!f || f.clip.type !== 'media' || !f.clip.beauty) return p;
    return updateClip(p, clipId, { beauty: { ...f.clip.beauty, enabled: false } });
  });
  void rebuildAfter(clipId, 'beauty');
}

// ---------- бесконечный ролик ----------
/** Зациклить: конец незаметно перетекает в начало (shared/loop.ts). Ctrl+Z — как было. */
export function loopVideo(dur = LOOP_DEFAULT): boolean {
  const r = makeLoop(getState().project, dur);
  if ('error' in r) { getState().toast(r.error); return false; }
  getState().commit(() => r.project);
  getState().toast(tx('Ролик зациклен: последние {0} с плавно перетекают в начало — на повторе склейку не видно. Не нравится — Ctrl+Z', String(r.dur).replace('.', ',')), 'ok');
  return true;
}

// ---------- ритм ----------
/** «Удар в ритм»: кадр толкается вперёд на каждую долю музыки. Ритм ещё не искали — найдём сам. */
export async function beatPunch(strong = false): Promise<number> {
  const s = getState();
  if (!beatTimes(s.project).length) {
    const music = s.project.tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.clips)
      .map((c) => (c.type === 'media' ? s.project.assets.find((a) => a.id === c.assetId) : undefined))
      .filter((a): a is MediaAsset => !!a && !!a.hasAudio && !a.beats?.length);
    if (!music.length) { s.toast(tx('Для удара в ритм нужна музыка на дорожке звука')); return 0; }
    for (const a of [...new Set(music)]) await findBeats(a.id);
  }
  const beats = beatTimes(getState().project);
  if (!beats.length) return 0;
  let count = 0;
  getState().commit((p) => { const r = applyBeatPunch(p, beats, strong ? 1.14 : 1.08, 1); count = r.count; return r.project; });
  if (count) getState().toast(tx('Удар в ритм: толчков {0}. Убрать — «Убрать автозум» или Ctrl+Z', count), 'ok');
  else getState().toast(tx('Доли есть, но на основной дорожке в эти моменты нет видео'));
  return count;
}

export async function findBeats(assetId: string): Promise<boolean> {
  const a = getState().project.assets.find((x) => x.id === assetId);
  if (!a || !a.hasAudio) { getState().toast(tx('В этом файле нет звука')); return false; }
  const r = await runJob(tx('Ищу ритм'), { kind: 'beats', jobId: `bt_${uidShort()}`, path: a.path });
  if (!r.ok || r.output?.kind !== 'beats') { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', r.error), 'err'); return false; }
  const { beats, bpm, shape } = r.output;
  if (!beats.length) { getState().toast(tx('Ритм не найден — слишком тихо или нет ударных')); return false; }
  getState().commit((p) => updateAsset(p, assetId, { beats, bpm, shape }));
  getState().toast(tx('Ритм найден: {0} ударов в минуту, {1} долей', Math.round(bpm), beats.length), 'ok');
  return true;
}
/** Музыка на дорожках звука (по порядку на таймлайне). */
function musicOnTracks(p: Project): MediaAsset[] {
  const out: MediaAsset[] = [];
  for (const t of p.tracks) {
    if (t.kind !== 'audio') continue;
    for (const c of [...t.clips].sort((a, b) => a.start - b.start)) {
      if (c.type !== 'media') continue;
      const a = p.assets.find((x) => x.id === c.assetId);
      if (a && a.hasAudio && !out.includes(a)) out.push(a);
    }
  }
  return out;
}
/** Кусок видео на основной дорожке длиннее этого — это исходник без монтажа, а не кадр клипа. */
export const RAW_CLIP = 20;

/**
 * «Под бит»: склейки основной дорожки — на доли музыки. Ритм у музыки ещё не искали — найдём сам.
 * На дорожке длинное видео без склеек (серия, запись, влог одним куском) — подгонять нечего: открываем
 * авто-ролик «вся песня» с этим видео и этой музыкой (монтаж под бит на весь трек).
 */
export async function alignToBeats(): Promise<void> {
  const s = getState();
  if (!beatTimes(s.project).length) {
    const music = musicOnTracks(s.project).filter((a) => !a.beats?.length);
    if (!music.length) { s.toast(tx('Добавь музыку на дорожку звука — склейки встанут на её доли')); return; }
    for (const a of music) await findBeats(a.id);
  }
  const p = getState().project;
  const beats = beatTimes(p);
  if (!beats.length) return;
  const main = mainTrack(p).clips.filter((c): c is MediaClip => c.type === 'media');
  const assetOfClip = (c: MediaClip) => p.assets.find((a) => a.id === c.assetId);
  const raw = main.some((c) => assetOfClip(c)?.kind === 'video' && clipDuration(c) > RAW_CLIP);
  const song = musicOnTracks(p).find((a) => a.beats?.length);
  if (raw && song) {
    const files = [...new Set(main.map(assetOfClip).filter((a): a is MediaAsset => !!a && (a.kind === 'video' || a.kind === 'image')).map((a) => a.path))];
    getState().setAutoOpen({ files, music: song.path, fresh: true, length: 'song' });
    getState().toast(tx('Видео на дорожке одним куском — подгонять нечего. Собери монтаж под бит на всю песню: видео и музыка уже выбраны.'));
    return;
  }
  getState().commit((d) => alignMainToBeats(d, beats));
  getState().toast(tx('Склейки подогнаны под доли такта'), 'ok');
}

// ---------- автокадрирование ----------
export async function autoReframe(clipId: string): Promise<void> {
  const m = mediaClip(clipId);
  if (!m || gifBlocked(m.p, m.clip, tx('Автокадрирование'))) return;
  const a = m.p.assets.find((x) => x.id === m.clip.assetId);
  if (!a || a.kind !== 'video') { getState().toast(tx('Автокадрирование работает с видео')); return; }
  const st = aiSource(m.clip, 'stab');
  const src = st ? { path: st.path, off: st.offset } : { path: a.path, off: 0 };
  const r = await runJob(tx('Автокадрирование'), { kind: 'reframe', jobId: `rf_${uidShort()}`, path: src.path, in: m.clip.in - src.off, out: m.clip.out - src.off, width: a.width, height: a.height }, clipId);
  if (!r.ok || r.output?.kind !== 'reframe') { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', r.error), 'err'); return; }
  const pts = r.output.points.map((q) => ({ ...q, t: q.t + src.off }));
  if (!pts.some((q) => q.found)) { getState().toast(tx('Человек в кадре не найден — кадр оставлен по центру')); return; }
  const { width: W, height: H } = getState().project.settings;
  const scale = Math.max(1, m.clip.transform.scale);
  const k = reframeKeyframes(pts, a.width, a.height, W, H, scale);
  getState().commit((p) => updateClip(p, clipId, {
    fit: 'cover',
    transform: { ...m.clip.transform, scale, x: 0, y: 0 },
    keyframes: { ...m.clip.keyframes, x: k.x.length ? k.x : undefined, y: k.y.length ? k.y : undefined },
  }));
  getState().toast(tx('Кадр следует за человеком'), 'ok');
}

// ---------- реверс и кривая скорости ----------
/**
 * Меняет реверс и/или кривую скорости клипа. ramp: undefined — оставить как есть, null — убрать.
 * Копия фрагмента строится из исходника заново; без реверса и кривой клип возвращается к исходнику.
 */
/** Кривая, которую видит пользователь (при плавном замедлении в копию вшита кривая × скорость). */
export function userCurve(r: Retime | undefined): RampPoint[] | undefined {
  return r?.smooth ? r.userRamp : r?.ramp;
}
/** Скорость клипа, как её видит пользователь. */
export function userSpeed(c: MediaClip): number {
  return c.retime?.smooth ? c.retime.speed ?? 1 : c.speed;
}

export async function retimeClip(clipId: string, opts: { reverse?: boolean; ramp?: RampPoint[] | null; preset?: string; smooth?: boolean; speed?: number }): Promise<void> {
  const m = mediaClip(clipId);
  if (!m || gifBlocked(m.p, m.clip, tx('Реверс, кривая скорости и плавное замедление'))) return;
  const c = m.clip;
  const orig = originalRange(c);
  const src = m.p.assets.find((a) => a.id === orig.assetId);
  if (!src || src.kind === 'image') { getState().toast(tx('Реверс, кривая скорости и плавное замедление работают с видео и звуком')); return; }
  if (src.missing) { getState().toast(tx('Файл «{0}» не найден на диске', src.name), 'err'); return; }
  const reverse = opts.reverse ?? c.retime?.reverse ?? false;
  const ramp = opts.ramp === undefined ? userCurve(c.retime) : opts.ramp ?? undefined;
  const preset = opts.ramp === undefined ? c.retime?.preset : opts.ramp ? opts.preset ?? 'custom' : undefined;
  const smooth = (opts.smooth ?? c.retime?.smooth ?? false) && src.hasVideo;
  const speed = opts.speed ?? userSpeed(c);
  const same = (q: Project) => {
    const f = findClip(q, clipId);
    if (!f || f.clip.type !== 'media') return false;
    const o = originalRange(f.clip);
    return o.assetId === orig.assetId && Math.abs(o.in - orig.in) < 1e-3 && Math.abs(o.out - orig.out) < 1e-3;
  };
  if (!reverse && !ramp && !smooth) {
    getState().commit((p) => updateClip(setRetime(p, clipId, undefined, orig.assetId, orig.in, orig.out), clipId, { speed }));
    await reprocessAi(clipId);
    return;
  }
  // плавно: скорость клипа вшивается в копию (кривая × скорость), а сам клип играет её 1:1
  const userRamp = ramp && normalizeRamp(ramp);
  const effRamp = smooth ? normalizeRamp((userRamp ?? [{ x: 0, v: 1 }, { x: 1, v: 1 }]).map((q) => ({ x: q.x, v: q.v * speed }))) : userRamp;
  const r: Retime = {
    assetId: orig.assetId, in: orig.in, out: orig.out, reverse, ramp: effRamp, preset,
    ...(smooth ? { smooth: true, speed, userRamp } : {}),
  };
  const label = smooth ? tx('Плавное замедление') : reverse && !ramp ? tx('Переворачиваю клип') : tx('Меняю скорость');
  const res = await runJob(label, {
    kind: 'retime', jobId: `rt_${uidShort()}`, path: src.path, in: r.in, out: r.out, reverse, ramp: r.ramp, smooth,
    hasVideo: src.hasVideo, hasAudio: src.hasAudio, width: src.width, height: src.height,
    // плавное — сразу в частоте проекта (дорисованные кадры как раз на неё); иначе — как у исходника
    fps: smooth ? getState().project.settings.fps || src.fps : src.fps || getState().project.settings.fps,
  }, clipId);
  if (!res.ok || res.output?.kind !== 'retime') { if (res.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', res.error), 'err'); return; }
  const out = res.output;
  const what = [reverse && tx('реверс'), smooth && tx('плавно'), !smooth && ramp && tx('кривая скорости')].filter(Boolean).join(', ');
  const asset = await importDerived(out.path, `${src.name} · ${what}`);
  if (!asset) return;
  if (!same(getState().project)) { getState().toast(tx('Клип изменился, пока шла обработка — повтори действие')); return; }
  getState().commit((p) => {
    const q = setRetime(addAsset(p, asset), clipId, r, asset.id, 0, Math.min(asset.duration || out.duration, out.duration));
    // только реверс без кривой — скорость остаётся у клипа
    return r.ramp ? q : updateClip(q, clipId, { speed });
  });
  takeEarlyPatches([asset.id]);
  await reprocessAi(clipId);
}

/** Таймлапс: фрагмент клипа ускоряется в factor раз, соседние кадры смешиваются; null — обратно к обычной скорости. */
export async function timelapseClip(clipId: string, factor: number | null): Promise<void> {
  const m = mediaClip(clipId);
  if (!m || gifBlocked(m.p, m.clip, tx('Таймлапс'))) return;
  const c = m.clip;
  if (factor === null) {
    if (c.retime?.timelapse) await retimeClip(clipId, { reverse: false, ramp: null, smooth: false, speed: 1 });
    return;
  }
  const orig = originalRange(c);
  const src = m.p.assets.find((a) => a.id === orig.assetId);
  if (!src || src.kind !== 'video' || !src.hasVideo) { getState().toast(tx('Таймлапс делается из видео')); return; }
  if (src.missing) { getState().toast(tx('Файл «{0}» не найден на диске', src.name), 'err'); return; }
  if ((orig.out - orig.in) / factor < 0.2) { getState().toast(tx('Фрагмент слишком короткий для такого ускорения — возьми кусок длиннее')); return; }
  const r: Retime = { assetId: orig.assetId, in: orig.in, out: orig.out, reverse: false, ramp: [{ x: 0, v: factor }, { x: 1, v: factor }], timelapse: factor };
  const res = await runJob(tx('Собираю таймлапс'), {
    kind: 'retime', jobId: `tl_${uidShort()}`, path: src.path, in: r.in, out: r.out, reverse: false, timelapse: factor,
    hasVideo: true, hasAudio: false, width: src.width, height: src.height, fps: getState().project.settings.fps || src.fps || 30,
  }, clipId);
  if (!res.ok || res.output?.kind !== 'retime') { if (res.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', res.error), 'err'); return; }
  const out = res.output;
  const asset = await importDerived(out.path, `${src.name} · ${tx('таймлапс {0}×', factor)}`);
  if (!asset) return;
  const now = findClip(getState().project, clipId);
  const o2 = now?.clip.type === 'media' ? originalRange(now.clip as MediaClip) : null;
  if (!o2 || o2.assetId !== orig.assetId || Math.abs(o2.in - orig.in) > 1e-3 || Math.abs(o2.out - orig.out) > 1e-3) {
    getState().toast(tx('Клип изменился, пока шла обработка — повтори действие'));
    return;
  }
  getState().commit((p) => updateClip(setRetime(addAsset(p, asset), clipId, r, asset.id, 0, Math.min(asset.duration || out.duration, out.duration)), clipId, { speed: 1 }));
  takeEarlyPatches([asset.id]);
  await reprocessAi(clipId);
  getState().toast(tx('Таймлапс {0}×: {1} → {2}', factor, fmtDur(orig.out - orig.in), fmtDur(out.duration)), 'ok');
}

/** Добавляет служебный файл (копию, кадр) как скрытый ресурс проекта. */
async function importDerived(path: string, name: string): Promise<MediaAsset | null> {
  const imp = await api.importMedia([path]);
  const asset = imp.assets[0];
  if (!asset) { getState().toast(tx('Не получилось добавить результат: {0}', imp.errors[0]?.message ?? ''), 'err'); return null; }
  asset.name = name;
  asset.derived = true;
  return asset;
}

/** После смены источника клипа — повторить включённую ИИ-обработку. */
async function reprocessAi(clipId: string): Promise<void> {
  const m = mediaClip(clipId);
  if (!m) return;
  if (m.clip.enhance?.enabled && aiStale(m.clip, 'enhance')) { await enhanceClip(clipId, m.clip.enhance.mode); return; } // сама пересоберёт остальное
  if (m.clip.stab?.enabled && aiStale(m.clip, 'stab')) await stabilizeClip(clipId); // сама пересоберёт ретушь и фон
  const c1 = mediaClip(clipId)?.clip;
  if (c1?.beauty?.enabled && aiStale(c1, 'beauty')) await retouchClip(clipId, c1.beauty.smooth, c1.beauty.bright);
  const c2 = mediaClip(clipId)?.clip;
  if (c2?.blocks?.enabled && aiStale(c2, 'blocks')) await blockWorldClip(clipId, c2.blocks.size);
  if (mediaClip(clipId)?.clip.removeBg.enabled && aiStale(mediaClip(clipId)!.clip, 'removeBg')) await removeBackground(clipId);
  if (mediaClip(clipId)?.clip.denoise.enabled && aiStale(mediaClip(clipId)!.clip, 'denoise')) await enhanceVoice(clipId);
  else await refreshVoice(clipId);
  const c3 = mediaClip(clipId)?.clip;
  if (c3?.object && aiStale(c3, 'object')) await recutObject(clipId);
}

// ---------- извлечь звук ----------
/**
 * Звук видеоклипа — отдельным клипом на аудиодорожке: тот же кусок, скорость, громкость и затухания,
 * эффект голоса и чистый голос переносятся (обработка повторится для нового клипа). У видео звук выключается.
 */
export async function extractAudio(clipId: string): Promise<string | null> {
  const m = mediaClip(clipId);
  if (!m) return null;
  const c = m.clip;
  const a = m.p.assets.find((x) => x.id === c.assetId);
  if (!a || a.kind === 'audio') { getState().toast(tx('Выдели видеоклип — у звукового клипа звук и так отдельно')); return null; }
  if (!a.hasAudio) { getState().toast(tx('У этого клипа нет звука')); return null; }
  if (a.missing) { getState().toast(tx('Файл «{0}» не найден на диске', a.name), 'err'); return null; }
  const jobId = `xa_${uidShort()}`;
  getState().setJob({ id: jobId, label: tx('Извлекаю звук'), progress: 0.3, cancellable: false, clipId });
  let file: string;
  try { file = await api.extractAudio(a.path); } catch (e) {
    getState().toast(tx('Не получилось извлечь звук: {0}', e instanceof Error ? e.message : String(e)), 'err');
    return null;
  } finally { getState().setJob(null, jobId); }
  const r = await api.importMedia([file]);
  const au = r.assets[0];
  if (!au) { getState().toast(tx('Не получилось открыть извлечённый звук'), 'err'); return null; }
  let newId = '';
  getState().commit((p) => {
    let q = addAsset(p, au);
    const f = findClip(q, clipId);
    if (!f || f.clip.type !== 'media') return p;
    const v = f.clip;
    const add = addFree(q, au.id, v.start);
    newId = add.clipId;
    q = updateClip(add.project, newId, {
      in: v.in, out: Math.min(v.out, au.duration), speed: v.speed, volume: v.volume, fadeIn: v.fadeIn, fadeOut: v.fadeOut,
      denoise: { ...v.denoise, status: 'none', path: undefined, range: undefined },
      ...(v.voice ? { voice: { ...v.voice, status: 'none', path: undefined, range: undefined } } : {}),
    });
    return updateClip(q, clipId, { muted: true });
  });
  takeEarlyPatches([au.id]);
  if (!newId) return null;
  getState().select([newId]);
  getState().toast(tx('Звук на отдельной дорожке — его можно резать, двигать и обрабатывать отдельно. У видео звук выключен'), 'ok');
  await reprocessAi(newId);
  return newId;
}

// ---------- стоп-кадр ----------
/** Клип для стоп-кадра: выделенный (если под курсором) или клип основной дорожки под курсором. */
function freezeTarget(): MediaClip | null {
  const s = getState();
  const t = s.playhead;
  const ok = (c: unknown): c is MediaClip => {
    const x = c as MediaClip;
    if (!x || x.type !== 'media' || t < x.start - 1e-6 || t > clipEnd(x) + 1e-6) return false;
    const a = s.project.assets.find((q) => q.id === x.assetId);
    return !!a && a.kind === 'video';
  };
  if (s.selection.length === 1) {
    const f = findClip(s.project, s.selection[0]);
    if (f && ok(f.clip)) return f.clip;
  }
  const main = s.project.tracks.find((tr) => tr.kind === 'main')!;
  return main.clips.find(ok) ?? null;
}

export async function freezeFrame(dur = 2): Promise<void> {
  const c = freezeTarget();
  if (!c) { getState().toast(tx('Стоп-кадр берётся из кадра под розовой линией времени. Передвинь её на видео и нажми ещё раз')); return; }
  const p = getState().project;
  const a = p.assets.find((x) => x.id === c.assetId)!;
  const t = getState().playhead;
  const fps = a.fps || p.settings.fps;
  let s = Math.min(c.out - 0.5 / fps, Math.max(c.in, c.in + (t - c.start) * c.speed));
  if (a.loop && a.duration > 0) s = Math.min(a.duration - 0.5 / fps, s % a.duration);
  const vs = videoSource(c);
  const res = await runJob(tx('Делаю стоп-кадр'), { kind: 'freeze', jobId: `fz_${uidShort()}`, path: vs?.path ?? a.path, t: s - (vs?.offset ?? 0), fps, alpha: !!vs?.alpha || !!a.loop }, c.id, false);
  if (!res.ok || res.output?.kind !== 'freeze') { getState().toast(tx('Не получилось: {0}', res.error), 'err'); return; }
  const asset = await importDerived(res.output.path, tx('Стоп-кадр · {0}', a.name));
  if (!asset) return;
  let id = '';
  getState().commit((q) => { const r = insertFreeze(addAsset(q, asset), c.id, t, asset.id, dur); id = r.clipId; return r.project; });
  takeEarlyPatches([asset.id]);
  if (id) getState().select([id]);
  getState().toast(tx('Стоп-кадр добавлен'), 'ok');
}

// ---------- цвет как у другого клипа ----------
/** Моменты исходника, по которым меряется цвет клипа: четверть, середина, три четверти. */
function sampleTimes(c: MediaClip, kind: string): number[] {
  if (kind === 'image') return [0];
  return [0.25, 0.5, 0.75].map((k) => c.in + (c.out - c.in) * k);
}

/** Подобрать цвет клипа под клип-образец: LUT с переносом цвета, сила — 100%. Одним шагом (Ctrl+Z). */
export async function matchColor(clipId: string, refId: string): Promise<boolean> {
  const p = getState().project;
  const a = mediaClip(clipId); const b = mediaClip(refId);
  if (!a || !b || clipId === refId) return false;
  const aa = p.assets.find((x) => x.id === a.clip.assetId); const ba = p.assets.find((x) => x.id === b.clip.assetId);
  if (!aa || !ba || aa.kind === 'audio' || ba.kind === 'audio') { getState().toast(tx('Цвет подбирается между видео и фото'), 'err'); return false; }
  const jobId = `cm_${uidShort()}`;
  getState().setJob({ id: jobId, label: tx('Подбираю цвет'), progress: 0.4, clipId, cancellable: false });
  try {
    const [tgt, ref] = await Promise.all([api.colorStats(aa.path, sampleTimes(a.clip, aa.kind)), api.colorStats(ba.path, sampleTimes(b.clip, ba.kind))]);
    if (!tgt || !ref) { getState().toast(tx('Не получилось прочитать кадры для подбора цвета'), 'err'); return false; }
    const name = tx('Как у «{0}»', ba.name.replace(/\.[^.]+$/, ''));
    const lut = await api.saveLut(name, matchLut(tgt, ref, name));
    getState().commit((q) => {
      const f = findClip(q, clipId);
      if (!f || f.clip.type !== 'media') return q;
      return updateClip(q, clipId, { grade: { ...f.clip.grade, lut: { path: lut.path, name: lut.name, amount: 1 } } });
    });
    getState().toast(tx('Цвет подобран — LUT «{0}». Сила — ползунком во вкладке «Цвет».', lut.name), 'ok');
    return true;
  } finally {
    getState().setJob(null, jobId);
  }
}

// ---------- бумеранг ----------
/** Бумеранг у курсора: кусок 1,5 с вперёд-назад дважды, быстрее и без звука — одним шагом (Ctrl+Z). */
export async function boomerang(clipId?: string): Promise<boolean> {
  const c = clipId ? mediaClip(clipId)?.clip ?? null : freezeTarget();
  if (!c) { getState().toast(tx('Поставь розовую линию времени на видео — бумеранг возьмёт кусок оттуда'), 'err'); return false; }
  const p0 = getState().project;
  const t = getState().playhead >= c.start && getState().playhead < clipEnd(c) ? getState().playhead : c.start;
  const piece = boomerangPiece(p0, c.id, t);
  if ('error' in piece) { getState().toast(piece.error, 'err'); return false; }
  const m = findClip(piece.project, piece.clipId)!.clip as MediaClip;
  const src = p0.assets.find((a) => a.id === m.assetId)!;
  const res = await runJob(tx('Делаю бумеранг'), {
    kind: 'retime', jobId: `bm_${uidShort()}`, path: src.path, in: m.in, out: m.out, reverse: true, smooth: false,
    hasVideo: true, hasAudio: false, width: src.width, height: src.height, fps: src.fps || p0.settings.fps,
  }, c.id);
  if (!res.ok || res.output?.kind !== 'retime') { if (res.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', res.error), 'err'); return false; }
  const rev = await importDerived(res.output.path, `${src.name} · ${tx('бумеранг')}`);
  if (!rev) return false;
  // пока шла обработка, проект мог поменяться — кусок режем заново по текущему и сверяем с тем, что перевернули
  const again = boomerangPiece(getState().project, c.id, t);
  const now = 'error' in again ? null : findClip(again.project, again.clipId)?.clip as MediaClip | undefined;
  if ('error' in again || !now || now.assetId !== m.assetId || Math.abs(now.in - m.in) > 1e-3 || Math.abs(now.out - m.out) > 1e-3) {
    getState().toast(tx('Клип изменился, пока шла обработка — повтори действие')); return false;
  }
  const out = applyBoomerang(addAsset(again.project, rev), again.clipId, rev.id, Math.min(rev.duration || res.output.duration, res.output.duration));
  getState().commit(() => out.project);
  takeEarlyPatches([rev.id]);
  getState().select(out.ids);
  getState().toast(tx('Бумеранг готов — Ctrl+Z, чтобы убрать'), 'ok');
  return true;
}

// ---------- мем-кнопки ----------
/** Звук мема как файл проекта: уже есть — тот же, нет — импорт (ещё не в проекте: добавляется вместе с правкой). */
async function memeSoundAsset(sound: MemeSound): Promise<MediaAsset | null> {
  const demo = await loadDemoFiles();
  const file = sound === 'boom' ? demo.sfx?.boom : demo.memes?.[sound];
  if (!file) return null;
  const have = getState().project.assets.find((a) => a.path === file && !a.missing);
  if (have) return have;
  const imp = await api.importMedia([file]);
  const a = imp.assets[0];
  if (!a) return null;
  a.name = MEMES.find((m) => m.sound === sound)?.label ?? a.name;
  return a;
}

/**
 * Мем у курсора: правка клипа и звук на дорожке звука — одним шагом (Ctrl+Z убирает всё сразу).
 * Клип — выделенный (если курсор на нём) или клип основной дорожки под курсором.
 */
export async function applyMeme(id: MemeId): Promise<boolean> {
  const meme = MEMES.find((m) => m.id === id)!;
  const c = freezeTarget();
  if (!c) { getState().toast(tx('Поставь розовую линию времени на видео — мем начнётся с этого места'), 'err'); return false; }
  const t = getState().playhead;
  const p0 = getState().project;
  const src = p0.assets.find((a) => a.id === c.assetId)!;
  const sound = await memeSoundAsset(meme.sound);
  let res: { project: Project; clipId: string } | { error: string };
  // свой звук куска — обработкой голоса (готовый файл, одинаково в плеере и в экспорте)
  const soundFx = async (r0: { project: Project; clipId: string }, effect: VoiceEffect, label: string) => {
    if (!src.hasAudio) return r0;
    const mid = findClip(r0.project, r0.clipId)!.clip as MediaClip;
    const r = await runJob(label, { kind: 'voice', jobId: `mv_${uidShort()}`, path: src.path, in: mid.in, out: mid.out, effect, denoise: mid.denoise.enabled }, c.id);
    if (!r.ok || r.output?.kind !== 'voice') return r0;
    const o = r.output;
    return { project: updateClip(r0.project, r0.clipId, { voice: { enabled: true, status: 'ready', path: o.path, range: o.range, effect, withDenoise: mid.denoise.enabled } }), clipId: r0.clipId };
  };
  if (id === 'drama') res = dramaZoom(p0, c.id, t);
  else if (id === 'slowmo') res = slowMo(p0, c.id, t);
  else if (id === 'tension') {
    // «туннельный слух»: свой звук клипа постепенно глохнет, сердце и гул — поверх
    res = tensionFrom(p0, c.id, t);
    if (!('error' in res)) res = await soundFx(res, 'tunnel', tx('Напряжение'));
  } else if (id === 'bass') {
    // звук куска — в басы
    res = bassBoost(p0, c.id, t);
    if (!('error' in res)) res = await soundFx(res, 'bassboost', tx('Басс-буст'));
  } else {
    const fps = src.fps || p0.settings.fps;
    const s = Math.min(c.out - 0.5 / fps, Math.max(c.in, sourceTimeAt(c, t)));
    const vs = videoSource(c);
    const fr = await runJob(tx('Делаю стоп-кадр'), { kind: 'freeze', jobId: `fz_${uidShort()}`, path: vs?.path ?? src.path, t: s - (vs?.offset ?? 0), fps, alpha: !!vs?.alpha }, c.id, false);
    if (!fr.ok || fr.output?.kind !== 'freeze') { getState().toast(tx('Не получилось: {0}', fr.error), 'err'); return false; }
    const img = await importDerived(fr.output.path, tx('Стоп-кадр · {0}', src.name));
    if (!img) return false;
    res = toBeContinued(addAsset(p0, img), c.id, t, img.id, p0.settings.height > p0.settings.width);
  }
  if ('error' in res) { getState().toast(res.error, 'err'); return false; }
  let q = res.project;
  if (sound) {
    if (!q.assets.some((a) => a.id === sound.id)) q = addAsset(q, sound);
    const r = addFree(q, sound.id, t);
    q = updateClip(r.project, r.clipId, { volume: 0.9 });
    // «Напряжение»: звук ровно на длину куска, мягко входит и уходит
    if (id === 'tension') {
      const mid = findClip(q, res.clipId)?.clip;
      const len = mid ? clipEnd(mid) - t : TENSION_MAX;
      const sc = findClip(q, r.clipId)!.clip as MediaClip;
      q = updateClip(q, r.clipId, { volume: 0.8, out: Math.min(sc.out, sc.in + len), fadeIn: 0.6, fadeOut: Math.min(1.2, len / 3) });
    }
  }
  const done = q;
  const target = res.clipId;
  getState().commit(() => done);
  if (sound) takeEarlyPatches([sound.id]);
  getState().select([target]);
  getState().toast(tx('Мем «{0}» добавлен — Ctrl+Z, чтобы убрать', meme.label), 'ok');
  return true;
}

// ---------- запись голоса ----------
let recorder: VoiceRecorder | null = null;
export function voiceLevel(): number { return recorder?.level() ?? 0; }

/** Начать запись с микрофона: с текущего места, таймлайн играет, звук проекта по желанию заглушён. */
export async function startRecording(deviceId?: string, muteProject = true): Promise<boolean> {
  const s = getState();
  if (recorder || s.recording) return false;
  const r = new VoiceRecorder();
  try {
    await r.start(deviceId);
  } catch (e) {
    r.cancel();
    const name = (e as { name?: string }).name;
    s.toast(name === 'NotAllowedError' || name === 'SecurityError'
      ? tx('Нет доступа к микрофону. В Windows: Параметры → Конфиденциальность → Микрофон → разрешить классическим приложениям.')
      : name === 'NotFoundError' ? tx('Микрофон не найден — подключи его и попробуй снова.')
        : tx('Микрофон не включился: {0}', e instanceof Error ? e.message : String(e)), 'err');
    return false;
  }
  recorder = r;
  getState().setRecording({ startT: getState().playhead, muted: muteProject });
  if (projectDuration(getState().project) > getState().playhead + 0.05) getState().setPlaying(true);
  return true;
}

/** Закончить запись и положить её на аудиодорожку с того места, где начали. */
export async function stopRecording(): Promise<string | null> {
  const s = getState();
  const r = recorder;
  const rec = s.recording;
  if (!r || !rec) return null;
  recorder = null;
  s.setPlaying(false);
  s.setRecording(null);
  const jobId = `rec_${uidShort()}`;
  s.setJob({ id: jobId, label: tx('Сохраняю запись'), progress: 0.5, cancellable: false });
  try {
    const blob = await r.stop();
    if (blob.size < 200) { getState().toast(tx('Запись пустая — микрофон ничего не передал'), 'err'); return null; }
    const path = await api.saveRecording(await blob.arrayBuffer());
    const imp = await api.importMedia([path]);
    const asset = imp.assets[0];
    if (!asset) { getState().toast(tx('Запись не добавилась: {0}', imp.errors[0]?.message ?? ''), 'err'); return null; }
    const n = getState().project.assets.filter((a) => a.name.startsWith(tx('Голос '))).length + 1;
    asset.name = tx('Голос {0}', n);
    asset.voice = true;
    let clipId = '';
    getState().commit((p) => { const res = addFree(addAsset(p, asset), asset.id, rec.startT); clipId = res.clipId; return res.project; });
    takeEarlyPatches([asset.id]);
    getState().select([clipId]);
    getState().toast(tx('Запись добавлена: {0} с', asset.duration.toFixed(1)), 'ok');
    return clipId;
  } catch (e) {
    getState().toast(tx('Запись не сохранилась: {0}', e instanceof Error ? e.message : String(e)), 'err');
    return null;
  } finally {
    getState().setJob(null, jobId);
  }
}

export function cancelRecording(): void {
  recorder?.cancel();
  recorder = null;
  getState().setPlaying(false);
  getState().setRecording(null);
}

// ---------- группы (составные клипы) ----------
/** Отрисовывает содержимое группы в файл (через тот же экспорт). */
async function renderGroup(sub: Project, alpha: boolean): Promise<MediaAsset | null> {
  const s = getState();
  if (s.exportOpen) { s.toast(tx('Сначала закрой окно экспорта')); return null; }
  const { width: W, height: H, fps } = sub.settings;
  const jobId = `grp_${uidShort()}`;
  s.setJob({ id: jobId, label: tx('Собираю группу'), progress: 0, cancellable: false });
  const off = api.onExportProgress((p) => { const j = getState().jobs[jobId]; if (j) getState().setJob({ ...j, progress: 0.05 + p * 0.95 }); });
  try {
    const { layers, blank } = await renderTextLayers(sub, W, H, fps);
    const outPath = await api.groupPath(alpha ? 'webm' : 'mp4');
    const r = await api.startExport({
      project: sub, textLayers: layers, blankPng: blank,
      opts: { height: Math.min(W, H) as 1080, fps: fps as 30, quality: 'high', encoder: 'auto', outPath, alpha },
    });
    if (!r.ok || !r.path) { getState().toast(tx('Группа не собралась: {0}', r.error ?? ''), 'err'); return null; }
    const name = tx('Группа · {0} клипа', sub.tracks.reduce((n, t) => n + t.clips.length, 0));
    const asset = await importDerived(r.path, name);
    if (asset && alpha) asset.alpha = true;
    return asset;
  } finally {
    off();
    getState().setJob(null, jobId);
  }
}

/** Ctrl+G: выделенные клипы → один составной клип. */
export async function groupSelection(): Promise<string | null> {
  const s = getState();
  const plan = planGroup(s.project, s.selection);
  if ('error' in plan) { s.toast(plan.error); return null; }
  const ids = [...s.selection];
  const before = s.project;
  const asset = await renderGroup(plan.sub, plan.data.alpha);
  if (!asset) return null;
  if (getState().project.tracks !== before.tracks) {
    // за время сборки что-то поменяли — проверим, что выделенные клипы на месте
    const again = planGroup(getState().project, ids);
    if ('error' in again || JSON.stringify(again.data) !== JSON.stringify(plan.data)) { getState().toast(tx('Клипы изменились, пока собиралась группа — повтори')); return null; }
  }
  let id = '';
  getState().commit((p) => { const r = applyGroup(addAsset(p, asset), ids, asset.id, plan.data, plan.t0); id = r.clipId; return r.project; });
  takeEarlyPatches([asset.id]);
  getState().select(id ? [id] : []);
  getState().toast(tx('Группа готова. Разгруппировать — Ctrl+Shift+G'), 'ok');
  return id || null;
}

/** Ctrl+Shift+G: вернуть клипы из группы. */
export function ungroupSelection(): void {
  const s = getState();
  const f = s.selection.length === 1 ? findClip(s.project, s.selection[0]) : undefined;
  if (!f || f.clip.type !== 'media' || !f.clip.group) { s.toast(tx('Выдели группу на таймлайне')); return; }
  let ids: string[] = [];
  s.commit((p) => { const r = ungroupClip(p, f.clip.id); ids = r.ids; return r.project; });
  s.select(ids);
}

/** Пересобрать группу (файл пропал или поменялся формат кадра). */
export async function rebuildGroup(clipId: string): Promise<void> {
  const f = findClip(getState().project, clipId);
  if (!f || f.clip.type !== 'media' || !f.clip.group) return;
  const g = f.clip.group;
  const p = getState().project;
  const sub: Project = { ...structuredClone(p), tracks: structuredClone(g.tracks), name: tx('{0} — группа', p.name) };
  const asset = await renderGroup(sub, g.alpha);
  if (!asset) return;
  getState().commit((q) => {
    const r = addAsset(q, asset);
    const mc = f.clip as MediaClip;
    return setRetime(r, clipId, undefined, asset.id, Math.min(mc.in, asset.duration), Math.min(mc.out, asset.duration));
  });
  takeEarlyPatches([asset.id]);
}

// ---------- шаблоны ----------
/** Применить шаблон: к выбранным файлам (from='pick') или ко всем видео и фото медиатеки. Отмена — Ctrl+Z. */
export async function startFromTemplate(t: Template, from: 'pick' | 'library'): Promise<boolean> {
  let assets: MediaAsset[];
  if (from === 'pick') {
    const paths = await api.pickMedia();
    if (!paths.length) return false;
    assets = await importForTemplate(paths);
  } else {
    assets = getState().project.assets.filter((a) => !a.derived && !a.missing && (a.kind === 'video' || a.kind === 'image'));
  }
  return applyTemplateNow(t, assets);
}

/** Шаблон со стартового экрана: выбрать свои файлы → новый проект по шаблону. */
export async function templateFromFiles(t: Template): Promise<boolean> {
  const paths = await api.pickMedia();
  if (!paths.length) return false;
  await replaceProject(newProject(t.name, t.aspect));
  return applyTemplateNow(t, await importForTemplate(paths));
}

async function importForTemplate(paths: string[]): Promise<MediaAsset[]> {
  const ids = await importPaths(paths);
  return ids.map((id) => getState().project.assets.find((a) => a.id === id)).filter((a): a is MediaAsset => !!a);
}

async function applyTemplateNow(t: Template, all: MediaAsset[], o: { useMusic?: boolean; videoSound?: 'off' | 'quiet' | 'on' } = {}): Promise<boolean> {
  const assets = all.filter((a) => a.kind === 'video' || a.kind === 'image');
  if (!assets.length) { getState().toast(tx('Нужны видео или фото — добавь их в медиатеку')); return false; }
  getState().setPlaying(false);
  // музыка шаблона (у шаблона «по ролику» — звук образца)
  let music: MediaAsset | null = null;
  if (t.music?.path && o.useMusic !== false) {
    const have = getState().project.assets.find((a) => a.path === t.music!.path && !a.missing);
    if (have) music = have;
    else {
      const [id] = await importPaths([t.music.path]);
      music = getState().project.assets.find((a) => a.id === id) ?? null;
      if (!music) getState().toast(tx('Музыка шаблона не нашлась — ролик собран без неё'), 'err');
    }
  }
  const hl = new Map<string, Highlights | null>();
  for (const a of assets) if (a.kind === 'video' && hlMemo.has(a.path)) hl.set(a.id, hlMemo.get(a.path) ?? null);
  getState().commit((p) => applyTemplate(p, t, assets, { hl, music, videoSound: o.videoSound ?? 'off' }));
  getState().select([]);
  getState().setPlayhead(0);
  getState().toast(tx('Шаблон «{0}» готов: {1} окошек из {2} файлов. Отменить — Ctrl+Z', t.name, t.slots.length, assets.length), 'ok');
  return true;
}

/** Сохранить текущий монтаж как свой шаблон (с картинкой кадра). */
export async function saveAsTemplate(name: string): Promise<boolean> {
  const p = getState().project;
  let thumb: string | undefined;
  try {
    const eng = (window as unknown as { __kadroEngine?: { snapshot(): string } }).__kadroEngine;
    const src = eng?.snapshot();
    if (src) thumb = await shrink(src, 180);
  } catch { /* без картинки */ }
  let t: Template;
  try { t = projectToTemplate(p, name, thumb); } catch (e) { getState().toast(e instanceof Error ? e.message : String(e)); return false; }
  const ok = await api.saveTemplate(t);
  getState().toast(ok ? tx('Шаблон «{0}» сохранён', t.name) : tx('Шаблон не сохранился'), ok ? 'ok' : 'err');
  return ok;
}
function shrink(dataUrl: string, max: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * k));
      c.height = Math.max(1, Math.round(img.height * k));
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
}

// ---------- модели ИИ вручную ----------
/** Поставить модель из архива, скачанного в браузере. */
export async function importModelFile(what: 'asr' | 'tts', id: string): Promise<boolean> {
  const file = await api.pickModelArchive();
  if (!file) return false;
  const r = await runJob(tx('Ставлю модель из файла'), { kind: 'modelImport', jobId: `imp_${uidShort()}`, what, id, file });
  if (!r.ok) { if (r.error !== tx('Отменено')) getState().toast(tx('Модель не встала: {0}', r.error), 'err'); return false; }
  getState().toast(tx('Модель установлена — работает без интернета'), 'ok');
  return true;
}
/** Открыть ссылку на архив модели в браузере (браузер качает через свой VPN и прокси). */
export async function modelInBrowser(what: 'asr' | 'tts', id: string): Promise<void> {
  const urls = await api.modelUrls(what, id);
  const url = urls[urls.length - 1];
  if (url && (await api.openModelUrl(url))) getState().toast(tx('Открыл ссылку в браузере. Когда файл скачается — нажми «Из файла…» и укажи его.'));
}

// ---------- озвучка текста ----------
export async function ensureVoice(voice: TtsVoiceId): Promise<boolean> {
  const list = await api.ttsVoices();
  if (list.find((v) => v.id === voice)?.ready) return true;
  const r = await runJob(tx('Скачиваю голос'), { kind: 'ttsDownload', jobId: `tdl_${uidShort()}`, voice });
  if (!r.ok) { if (r.error !== tx('Отменено')) getState().toast(tx('Голос не скачался: {0}', r.error), 'err'); return false; }
  return true;
}
export async function speakText(clipId: string, voice: TtsVoiceId, speed: number, effect: VoiceEffect = 'none'): Promise<void> {
  const f = findClip(getState().project, clipId);
  if (!f || f.clip.type !== 'text' || !f.clip.text.trim()) { getState().toast(tx('Сначала напиши текст')); return; }
  const text = f.clip.text;
  if (!(await ensureVoice(voice))) return;
  const r = await runJob(tx('Озвучиваю текст'), { kind: 'tts', jobId: `tts_${uidShort()}`, text, voice, speed }, clipId);
  if (!r.ok || r.output?.kind !== 'tts') { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', r.error), 'err'); return; }
  const out = r.output;
  const imp = await api.importMedia([out.path]);
  const asset = imp.assets[0];
  if (!asset) { getState().toast(tx('Не получилось добавить озвучку'), 'err'); return; }
  const start = (findClip(getState().project, clipId)?.clip.start) ?? 0;
  asset.name = tx('Озвучка: {0}{1}', text.slice(0, 24), text.length > 24 ? '…' : '');
  asset.voice = true;
  let spoken = '';
  getState().commit((p) => {
    let q = addAsset(p, asset);
    const added = addFree(q, asset.id, start);
    q = added.project;
    spoken = added.clipId;
    return updateClip(q, clipId, { duration: Math.max(0.5, Math.round(out.duration * 100) / 100 + 0.2) });
  });
  takeEarlyPatches([asset.id]);
  getState().toast(tx('Текст озвучен — звук на аудиодорожке'), 'ok');
  // характер (робот, великан…) — эффект голоса на готовой озвучке; поменять или снять можно у клипа в «Звуке»
  if (effect !== 'none' && spoken) await setVoiceEffect(spoken, effect);
}

export async function removePauses(clipId: string): Promise<void> {
  const m = mediaClip(clipId);
  if (!m) return;
  const a = m.p.assets.find((x) => x.id === m.clip.assetId);
  if (!a || !a.hasAudio) { getState().toast(tx('В этом клипе нет звука — паузы искать не по чему')); return; }
  const r = await runJob(tx('Ищу паузы'), { kind: 'silence', jobId: `sil_${uidShort()}`, path: a.path, in: m.clip.in, out: m.clip.out }, clipId);
  if (!r.ok || r.output?.kind !== 'silence') { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', r.error), 'err'); return; }
  const ranges = r.output.ranges;
  if (!ranges.length) { getState().toast(tx('Речь не найдена — клип оставлен как есть')); return; }
  const before = (m.clip.out - m.clip.in) / m.clip.speed;
  const after = ranges.reduce((s, [x, y]) => s + (y - x), 0) / m.clip.speed;
  if (before - after < 0.2) { getState().toast(tx('Пауз почти нет — резать нечего'), 'ok'); return; }
  const f = findClip(getState().project, clipId);
  if (f?.track.kind === 'main' && f.clip.type === 'media') {
    // основная дорожка: вырезаем куски таймлайна — субтитры и всё, что после, сдвигаются вместе с видео
    const c = f.clip;
    const cuts: [number, number][] = [];
    let prev = c.in;
    for (const [a, b] of ranges) { if (a - prev > 1e-3) cuts.push([prev, a]); prev = Math.max(prev, b); }
    if (c.out - prev > 1e-3) cuts.push([prev, c.out]);
    const toT = (src: number) => c.start + (src - c.in) / c.speed;
    getState().commit((p) => cutTimeline(p, cuts.map(([a, b]) => [toT(a), toT(b)] as [number, number])));
  } else {
    getState().commit((p) => keepSourceRanges(p, clipId, ranges));
  }
  getState().toast(tx('Паузы вырезаны: ролик короче на {0} с', (before - after).toFixed(1)), 'ok');
}

export async function ensureModel(model: 'multi' | 'ru'): Promise<boolean> {
  const models = await api.models();
  if (models.find((m) => m.id === model)?.ready) return true;
  const r = await runJob(tx('Скачиваю модель распознавания'), { kind: 'download', jobId: `dl_${uidShort()}`, model });
  if (!r.ok) { if (r.error !== tx('Отменено')) getState().toast(tx('Модель не скачалась: {0}', r.error), 'err'); return false; }
  getState().toast(tx('Модель скачана — работает без интернета'), 'ok');
  return true;
}

/** Готовые субтитры из файла .srt/.vtt (file не задан — окно выбора): встают вместо прежних, время — как в файле. */
export async function importSubtitles(file?: string): Promise<boolean> {
  const f = file ?? (await api.pickSubtitles());
  if (!f) return false;
  const r = await api.readSubtitles(f);
  const name = f.split(/[\\/]/).pop() ?? f;
  if ('error' in r) { getState().toast(tx('Не получилось открыть «{0}»: {1}', name, r.error), 'err'); return false; }
  const cues = parseSubtitles(r.text);
  if (!cues.length) { getState().toast(tx('В «{0}» нет субтитров: нужен файл .srt или .vtt со временем и текстом', name), 'err'); return false; }
  const vertical = getState().project.settings.height > getState().project.settings.width;
  getState().commit((p) => setCaptions(p, cues, CAPTION_STYLE, vertical ? 0.64 : 0.86));
  getState().toast(tx('Загружено субтитров: {0}. Их можно поправить — кликни по любому.', cues.length), 'ok');
  return true;
}

/** Все субтитры проекта — в файл .srt (для YouTube и плееров). */
export async function exportSubtitles(): Promise<boolean> {
  const s = getState();
  const caps = s.project.tracks.flatMap((t) => t.clips.filter((c): c is TextClip => c.type === 'text' && c.role === 'caption'));
  if (!caps.length) { s.toast(tx('Субтитров пока нет')); return false; }
  const text = cuesToSrt(caps.map((c) => ({ start: c.start, end: c.start + c.duration, text: c.text })));
  const saved = await api.saveSubtitles(s.project.name || 'Kadro', text);
  if (saved) getState().toast(tx('Субтитры сохранены: {0}', saved.split(/[\\/]/).pop() ?? saved), 'ok');
  return !!saved;
}

export async function makeCaptions(model: 'multi' | 'ru', includeMusic: boolean): Promise<boolean> {
  const s = getState();
  if (projectDuration(s.project) <= 0) { s.toast(tx('Сначала добавь видео со звуком на таймлайн')); return false; }
  if (!(await ensureModel(model))) return false;
  const r = await runJob(tx('Создаю субтитры'), { kind: 'captions', jobId: `cap_${uidShort()}`, project: getState().project, model, includeMusic });
  if (!r.ok || r.output?.kind !== 'captions') { if (r.error !== tx('Отменено')) getState().toast(tx('Субтитры не получились: {0}', r.error), 'err'); return false; }
  const cues = r.output.cues;
  if (!cues.length) { getState().toast(tx('Речь не найдена. Проверь, что у видео есть звук и он не выключен.')); return false; }
  const vertical = getState().project.settings.height > getState().project.settings.width;
  // на вертикальном видео — выше подписи и кнопок TikTok, Reels и Shorts
  getState().commit((p) => setCaptions(p, cues, CAPTION_STYLE, vertical ? 0.64 : 0.86));
  getState().toast(tx('Готово: {0} субтитров. Их можно поправить — кликни по любому.', cues.length), 'ok');
  return true;
}

/**
 * Перевести все субтитры без интернета: соседние обрывки фраз склеиваются в предложения, перевод
 * раскладывается обратно по тем же субтитрам (время не меняется). mode: replace — вместо оригинала,
 * both — две строки: оригинал и перевод.
 */
export async function translateCaptions(from: LangCode, to: LangCode, mode: 'replace' | 'both'): Promise<boolean> {
  const caps = getState().project.tracks.flatMap((t) => t.clips)
    .filter((c): c is TextClip => c.type === 'text' && c.role === 'caption')
    .sort((a, b) => a.start - b.start);
  if (!caps.length) { getState().toast(tx('Сначала создай субтитры')); return false; }
  const cues = caps.map((c) => ({ text: c.text.split('\n')[0].trim(), start: c.start, end: c.start + c.duration }));
  const groups = groupCues(cues);
  const r = await runJob(tx('Перевожу субтитры: {0}', langInline(to)), { kind: 'translate', jobId: `mt_${uidShort()}`, texts: groups.map((g) => g.map((i) => cues[i].text).join(' ')), from, to });
  if (!r.ok || r.output?.kind !== 'translate') { if (r.error !== tx('Отменено')) getState().toast(tx('Перевод не получился: {0}', r.error), 'err'); return false; }
  const texts = r.output.texts;
  const next = new Map<string, string>();
  groups.forEach((g, k) => {
    const parts = splitTranslation(texts[k] ?? '', g.map((i) => cues[i].text.length));
    g.forEach((i, j) => next.set(caps[i].id, parts[j] || parts.filter(Boolean).pop() || cues[i].text));
  });
  getState().commit((p) => {
    let q = p;
    for (const c of caps) {
      const t = next.get(c.id);
      if (t === undefined) continue;
      q = updateClip(q, c.id, mode === 'both'
        ? { text: `${cues[caps.indexOf(c)].text}\n${t}`, words: undefined }
        : { text: t, words: retimeWords(t, c.words) });
    }
    return q;
  });
  getState().toast(tx('Субтитры переведены: {0}. Отменить — Ctrl+Z.', langInline(to)), 'ok');
  return true;
}

/** Предупреждение перед экспортом: ИИ-обработка устарела (клип обрезали после обработки). */
export function staleAiClips(p: Project): string[] {
  const out: string[] = [];
  for (const t of p.tracks) for (const c of t.clips) {
    if (c.type === 'media' && (aiStale(c, 'removeBg') || aiStale(c, 'denoise') || aiStale(c, 'stab') || aiStale(c, 'beauty') || aiStale(c, 'voice') || aiStale(c, 'enhance') || (!!c.objFx && aiStale(c, 'object')))) out.push(c.id);
  }
  return out;
}

// ---------- проект ----------
export async function saveProject(as = false): Promise<boolean> {
  const s = getState();
  const path = await api.saveProject(s.project, as ? null : s.projectPath);
  if (!path) return false;
  getState().markSaved(path);
  getState().toast(tx('Проект сохранён'), 'ok');
  void snapshotNow();
  return true;
}

// ---------- версии проекта ----------
/** Снять версию проекта сейчас (если с прошлой что-то изменилось). */
export async function snapshotNow(): Promise<boolean> {
  const p = getState().project;
  if (p.tracks.every((t) => t.clips.length === 0)) return false;
  return api.versionSnapshot(p).catch(() => false);
}
/** Открыть сохранённую версию вместо текущего проекта — одним действием, Ctrl+Z вернёт как было. */
export async function restoreVersion(file: string, when: string): Promise<boolean> {
  try {
    await snapshotNow(); // текущий вариант тоже останется в версиях
    const v = await api.versionRead(file);
    getState().commit((p) => ({ ...v, createdAt: p.createdAt, updatedAt: Date.now() }));
    getState().setVersionsOpen(false);
    getState().toast(tx('Открыта версия от {0}. Вернуть как было — Ctrl+Z', when), 'ok');
    return true;
  } catch (e) {
    getState().toast(tx('Не получилось открыть версию: {0}', e instanceof Error ? e.message : String(e)), 'err');
    return false;
  }
}

/** «Собрать проект в папку»: проект, видео, музыка, обработанные копии, шрифты, плагины, LUT — для переноса. */
export async function packProjectAction(): Promise<void> {
  const s = getState();
  const id = 'pack';
  s.setJob({ id, label: tx('Собираю проект в папку…'), progress: 0.5, cancellable: false });
  try {
    const r = await api.packProject(s.project);
    if (!r) return;
    if (!r.ok) { getState().toast(tx('Не получилось собрать проект: {0}', r.error ?? ''), 'err'); return; }
    const mb = Math.max(1, Math.round((r.size ?? 0) / 1e6));
    getState().toast(tx('Проект собран: {0} — файлов {1}, шрифтов {2}, {3} МБ', r.dir ?? '', r.media ?? 0, r.fonts ?? 0, mb), 'ok');
    if (r.missing?.length) getState().toast(tx('Не нашлись и не попали в папку: {0}', r.missing.join(', ')), 'err');
  } finally {
    getState().setJob(null, id);
  }
}

/** «Открыть»: проект .kadro — открывается; видео, фото, звук — добавляются в проект (с главного экрана — в новый). */
export async function openProject(): Promise<void> {
  const r = await api.openProject();
  if (!r) return;
  if ('media' in r) { await openFiles(r.media, { fresh: getState().home }); return; }
  await replaceProject(r.project, r.path);
  reportMissing(r.project);
}

/** Формат кадра под первое видео или фото (как в CapCut: проект подстраивается под материал). */
export function aspectFor(w: number, h: number): AspectKey {
  if (!w || !h) return '16:9';
  const r = w / h;
  const opts: [AspectKey, number][] = [['16:9', 16 / 9], ['9:16', 9 / 16], ['1:1', 1], ['4:5', 4 / 5], ['4:3', 4 / 3], ['3:4', 3 / 4], ['21:9', 21 / 9]];
  return opts.reduce((b, x) => (Math.abs(Math.log(x[1] / r)) < Math.abs(Math.log(b[1] / r)) ? x : b))[0];
}

/**
 * Открыть файлы: .kadro — как проект; видео, фото и звук — на таймлайн (видео и фото — на основную дорожку
 * в конец, звук — на аудиодорожку). fresh — новым проектом, формат кадра — по первому видео.
 */
export async function openFiles(paths: string[], opts: { fresh?: boolean } = {}): Promise<void> {
  if (!paths.length) return;
  const kadro = paths.find((p) => p.toLowerCase().endsWith('.kadro'));
  if (kadro) { await openRecent(kadro); return; }
  const fresh = opts.fresh || getState().project.tracks.every((t) => !t.clips.length) && !getState().project.assets.length;
  if (fresh) await replaceProject(newProject(tx('Новый проект'), getState().project.settings.aspect));
  getState().setHome(false);
  const at = projectDuration(getState().project);
  const ids = await importPaths(paths, { mode: 'auto', at });
  if (!ids.length) return;
  if (fresh) {
    const first = getState().project.assets.find((a) => ids.includes(a.id) && a.kind !== 'audio');
    if (first) {
      const aspect = aspectFor(first.width, first.height);
      getState().commit((p) => setSettings(p, { aspect, ...sizeFor(aspect, shortSideOf(p.settings)) }));
    }
  }
  getState().toast(ids.length === 1 ? tx('Файл добавлен на таймлайн') : tx('Добавлено на таймлайн файлов: {0}', ids.length), 'ok');
}

/** Брошено на главный экран: папки — в библиотеку, файлы — новым проектом. */
export async function dropOnHome(paths: string[]): Promise<void> {
  const dirs = await api.whichDirs(paths);
  const folders = paths.filter((_, i) => dirs[i]);
  const files = paths.filter((_, i) => !dirs[i]);
  if (folders.length) await dropPaths(folders);
  if (files.length) await openFiles(files, { fresh: true });
}

/** Открыть проект из списка недавних. */
export async function openRecent(file: string): Promise<boolean> {
  const r = await api.openProjectPath(file);
  if ('error' in r) { getState().toast(r.error, 'err'); return false; }
  await replaceProject(r.project, r.path);
  reportMissing(r.project);
  return true;
}

/** В проекте есть монтаж или файлы. */
function hasWork(p: Project): boolean {
  return p.assets.length > 0 || p.tracks.some((t) => t.clips.length > 0);
}

/**
 * Заменить проект другим. Если в текущем есть несохранённая работа — сначала копия в «Черновики»
 * (видна в «Моих проектах» на главном экране), чтобы новый проект, демо или пример шаблона ничего не стёрли.
 */
export async function replaceProject(next: Project, path: string | null = null): Promise<void> {
  const s = getState();
  let stashed = false;
  if (hasWork(s.project) && (!s.projectPath || s.dirty)) {
    try {
      await api.stashDraft(s.project);
      stashed = true;
    } catch {
      const message = tx('Не удалось записать черновик. Сохрани текущий проект перед переключением.');
      getState().toast(message, 'err');
      throw new Error(message);
    }
  }
  getState().replace(next, path);
  getState().setHome(false);
  if (stashed) getState().toast(tx('Прошлый проект сохранён — он в «Моих проектах» на главном экране'), 'ok');
}

export async function loadDemoFiles(): Promise<DemoFiles> {
  const cached = getState().demo;
  if (cached) return cached;
  const info = await api.homeInfo();
  getState().setDemo(info.demo);
  return info.demo;
}

/** Собрать пример из демо-роликов по шаблону (с демо-битом), как готовый проект. */
async function buildExample(t: Template, name: string): Promise<boolean> {
  const demo = await loadDemoFiles();
  const files = [...new Set((t.demo ?? DEMO_SCENES).map((x) => demo.scenes[x]).filter(Boolean))];
  if (!files.length) { getState().toast(tx('Демо-ролики не найдены — переустанови Kadro'), 'err'); return false; }
  return buildWith(t, name, files, demo.beat);
}

/** Ролик для главного экрана (сборка, не для пользователя): монтаж демо-проекта на своих файлах, вертикальный или горизонтальный. */
export async function buildDemoWith(files: string[], aspect: Template['aspect'] = '9:16'): Promise<boolean> {
  const demo = await loadDemoFiles();
  return buildWith({ ...DEMO_TEMPLATE, aspect }, tx('Демо Kadro'), files, demo.beat);
}

async function buildWith(t: Template, name: string, files: string[], beatFile: string | null): Promise<boolean> {
  getState().setPlaying(false);
  await replaceProject(newProject(name, t.aspect));
  const ids = await importPaths(beatFile ? [...files, beatFile] : files);
  const assets = ids.map((id) => getState().project.assets.find((a) => a.id === id)).filter((a): a is MediaAsset => !!a);
  const media = files.map((f) => assets.find((a) => a.path === f && a.kind !== 'audio')).filter((a): a is MediaAsset => !!a);
  if (!media.length) return false;
  getState().commit((p) => applyTemplate(p, t, media));
  const beat = assets.find((a) => a.kind === 'audio');
  if (beat) {
    const total = projectDuration(getState().project);
    getState().commit((p) => {
      const r = addFree(p, beat.id, 0);
      return updateClip(r.project, r.clipId, { out: Math.min(beat.duration, total), fadeOut: 1.2 });
    });
  }
  // готовый пример — без истории правок, чтобы Ctrl+Z не разбирал его по кусочкам
  const ready = getState().project;
  getState().replace(ready, null);
  getState().select([]);
  return true;
}

/** Демо-проект со стартового экрана: все демо-ролики под бит, эффекты, переходы, надписи. */
export async function openDemo(): Promise<boolean> {
  const ok = await buildExample(DEMO_TEMPLATE, tx('Демо Kadro'));
  if (ok) getState().toast(tx('Это демо-проект: нажми пробел, чтобы посмотреть, и меняй что угодно'), 'ok');
  return ok;
}

/** Шаблон на демо-роликах: посмотреть, как он выглядит, без своих файлов. */
export async function tryTemplate(t: Template): Promise<boolean> {
  const ok = await buildExample(t, tx('{0} (пример)', t.name));
  if (ok) getState().toast(tx('Шаблон «{0}» на демо-роликах. Чтобы поставить свои видео, нажми на шаблон во вкладке «Шаблоны» → «Свои файлы…»', t.name), 'ok');
  return ok;
}

/** Экспорт без окна (сборка превью шаблонов и демо-ролика). */
export async function exportTo(outPath: string, shortSide: number, fps = 30): Promise<ExportResult> {
  const p = getState().project;
  const size = exportSize(p.settings.width, p.settings.height, shortSide);
  const { layers, blank } = await renderTextLayers(p, size.w, size.h, fps, () => undefined);
  const gl = await renderGlSegments(p, size.w, size.h, fps);
  const opts: ExportOptions = { height: shortSide as ExportOptions['height'], fps: fps as ExportOptions['fps'], quality: 'high', encoder: 'x264', outPath };
  return api.startExport({ project: p, opts, textLayers: layers, blankPng: blank, glToken: gl?.token, glSegments: gl?.segments });
}

/** Предупредить о файлах, которых нет на диске. */
export function reportMissing(p: Project): void {
  // пропавшие служебные копии (реверс, кривая) пересобираем из исходника, если он на месте
  const rebuild: string[] = [];
  const rebuilt = new Set<string>();
  for (const t of p.tracks) {
    for (const c of t.clips) {
      if (c.type !== 'media' || !c.retime) continue;
      const a = p.assets.find((x) => x.id === c.assetId);
      const o = p.assets.find((x) => x.id === c.retime!.assetId);
      if (a?.missing && o && !o.missing) { rebuild.push(c.id); rebuilt.add(a.id); }
    }
  }
  // то же для групп: все клипы внутри на месте — собираем заново
  const regroup: string[] = [];
  for (const t of p.tracks) {
    for (const c of t.clips) {
      if (c.type !== 'media' || !c.group) continue;
      const a = p.assets.find((x) => x.id === c.assetId);
      const inner = c.group.tracks.flatMap((tr) => tr.clips).filter((x): x is MediaClip => x.type === 'media');
      if (a?.missing && inner.every((x) => !p.assets.find((q) => q.id === x.assetId)?.missing)) { regroup.push(c.id); rebuilt.add(a.id); }
    }
  }
  if (rebuild.length || regroup.length) {
    void (async () => {
      for (const id of rebuild) await retimeClip(id, {});
      for (const id of regroup) await rebuildGroup(id);
    })();
  }
  const lost = p.assets.filter((a) => a.missing && !rebuilt.has(a.id));
  if (!lost.length) return;
  getState().toast(lost.length === 1
    ? tx('Не найден файл «{0}». Верни его на место — иначе клип не попадёт в видео.', lost[0].name)
    : tx('Не найдено файлов: {0}. Верни их на место — иначе эти клипы не попадут в видео.', lost.length), 'err');
}

export async function newProjectAction(aspect?: AspectKey): Promise<void> {
  await replaceProject(newProject(tx('Новый проект'), aspect ?? getState().project.settings.aspect));
}

// ---------- 3D-объекты ----------
/**
 * Собрать 3D-объект в видео с прозрачным фоном и поставить на дорожку наложений у курсора
 * (или заменить им уже добавленный 3D-клип clipId — положение, эффекты и анимация остаются).
 */
export async function place3D(m: Model3D, clipId?: string, onProgress?: (p: number) => void, cancelled?: () => boolean): Promise<boolean> {
  const { renderModelVideo } = await import('./three/scene3d');
  const file = await renderModelVideo(m, api, { onProgress, cancelled });
  const ids = await importPaths([file]);
  const id = ids[0];
  const a = id ? getState().project.assets.find((x) => x.id === id) : undefined;
  if (!a) return false;
  getState().commit((p) => updateAsset(p, a.id, { derived: true, name: `3D: ${m.name}` }));
  if (clipId) {
    getState().commit((p) => updateClip(p, clipId, { assetId: a.id, in: 0, out: a.duration, model3d: m }), `m3d-${clipId}`);
    getState().select([clipId]);
    getState().toast(tx('3D-объект обновлён'), 'ok');
    return true;
  }
  const newId = addAssetToTimeline(a.id, 'overlay', getState().playhead);
  if (newId) getState().commit((p) => updateClip(p, newId, { model3d: m }));
  getState().toast(tx('3D «{0}» на дорожке наложений — двигай и масштабируй его прямо в кадре', m.name), 'ok');
  return true;
}

// ---------- авто-ролик ----------
/** Этап сборки авто-ролика — для окна: что сейчас происходит и какая задача (её прогресс — в store.jobs). */
export interface AutoStage { label: string; jobId?: string; step: number; steps: number }

const hlMemo = new Map<string, Highlights | null>();
// shareEqual сохраняет объект неизменённого клипа. При ручном редактировании
// предложение замены исчезнет, а отмена вернёт и клип, и его варианты.
const autoShots = new WeakMap<MediaClip, DirectorOptions>();
export function takeOptions(p: Project, c: MediaClip, a: MediaAsset) {
  const options = autoShots.get(c);
  if (!options || c.recutPinned || a.missing || a.kind !== 'video') return null;
  return otherTakes(p, c, { asset: a, hl: hlMemo.get(a.path) }, options.focus);
}
export function chooseTake(c: MediaClip, a: MediaAsset, start: number) {
  const s = getState();
  const opts = autoShots.get(c);
  if (!opts || !takeOptions(s.project, c, a)?.some((x) => x.start === start)) return;
  s.setPlaying(false);
  s.commit((p) => {
    const updated = applyTake(p, c, { asset: a, hl: hlMemo.get(a.path) }, start, opts.followFaces !== false);
    const shot = findClip(updated, c.id)?.clip;
    if (shot?.type === 'media' && shot !== c) shot.recutFrame = recutFrameKey(shot);
    return updated;
  });
  const next = findClip(getState().project, c.id)?.clip;
  if (next?.type === 'media') autoShots.set(next, opts);
  s.setPlayhead(c.start + clipDuration(c) / 2);
}
// Шаблоны и поиск провалов сохраняют только оценки картинки. Авто-ролику нужны ещё смысл и звук.
const autoMemo = new Map<string, { size: number; duration: number; light: boolean }>();
function needsAutoScan(a: MediaAsset): boolean {
  const hit = autoMemo.get(a.path);
  return !hit || !hlMemo.get(a.path) || hit.size !== a.size || hit.duration !== a.duration || (hit.light && !getState().lowEnd);
}
/** Переносим только метку авто-ролика, без изменения его звука, геометрии и истории. */
export function pinRecut(ids: string[], pinned: boolean): void {
  const s = getState();
  const main = mainTrack(s.project);
  if (!ids.length || main.locked) return;
  const pins = new Set(main.clips.filter((c) => c.type === 'media' && c.recutPinned).map((c) => c.id));
  for (const id of ids) { if (pinned) pins.add(id); else pins.delete(id); }
  const next = withRecutPins(s.project, pins);
  if (next !== s.project) acceptRecut(s.project, next);
}

export function acceptRecut(original: Project, preview: Project): boolean {
  const s = getState();
  const next = commitRecut(s.project, original, preview);
  if (next === s.project) return false;
  s.commit(() => next);
  const current = getState().project;
  if (current === s.project) return false;
  // Изменение значка не должно отключить прежнюю быструю замену одного плана.
  const prev = mainTrack(s.project).clips;
  mainTrack(current).clips.forEach((c, i) => {
    const old = prev[i];
    if (c.type !== 'media' || old?.type !== 'media' || c.id !== old.id) return;
    const opts = autoShots.get(old);
    if (opts && old.in === c.in && old.assetId === c.assetId) autoShots.set(c, opts);
  });
  return true;
}

async function scanAutoSource(a: MediaAsset, jobId: string, stopped: () => boolean) {
  const src = a.proxy === 'ready' && a.previewPath ? a.previewPath : a.path;
  const light = getState().lowEnd;
  const job: AiJob = { kind: 'highlights', jobId, path: src, duration: a.duration, speech: a.hasAudio, light, smart: true, width: a.width, height: a.height };
  const r = await runJob(tx('Смотрю видео'), job);
  if (stopped()) return;
  const out = r.ok && r.output?.kind === 'highlights' ? r.output : null;
  hlMemo.set(a.path, out ? { ...out.hl, ...(out.speech?.length ? { speech: out.speech } : {}) } : null);
  if (out) autoMemo.set(a.path, { size: a.size, duration: a.duration, light });
}

/** После открытия сохранённого проекта поднимаем прежние оценки из кэша через обычное задание ИИ. */
export async function recutMedia(assets: MediaAsset[], signal: AbortSignal, stage: (s: AutoStage) => void, bridge = false): Promise<AutoMedia[]> {
  const memo = bridge ? new Map<string, Highlights | null>() : hlMemo;
  const todo = [...new Map((bridge ? assets : assets.filter(needsAutoScan)).map((a) => [a.path, a])).values()];
  for (const [step, asset] of todo.entries()) {
    if (signal.aborted) return [];
    const jobId = `rc_${uidShort()}`;
    const stop = () => { void api.cancelAi(jobId); };
    signal.addEventListener('abort', stop, { once: true });
    stage({ label: asset.name, step, steps: todo.length, jobId });
    try {
      if (bridge) {
        const path = asset.proxy === 'ready' && asset.previewPath ? asset.previewPath : asset.path;
        const r = await runJob(tx('Сравниваю сцены'), {
          kind: 'highlights', bridge: true, path, jobId, duration: asset.duration, light: getState().lowEnd,
        });
        if (signal.aborted) return [];
        memo.set(asset.path, r.ok && r.output?.kind === 'highlights' ? r.output.hl : null);
      } else await scanAutoSource(asset, jobId, () => signal.aborted);
    }
    finally { signal.removeEventListener('abort', stop); }
  }
  return assets.map((asset) => ({ asset, hl: memo.get(asset.path) ?? null }));
}
let autoCancel: (() => void) | null = null;
let autoStopped = false;

// ---------- повторить монтаж по ролику ----------
export type RefInfo = Extract<AiOutput, { kind: 'refEdit' }>;
/** Разобрать ролик-образец: склейки, вспышки, наезды, музыка → шаблон в «Моих шаблонах». */
export async function analyzeReference(ref: string, onStage?: (s: AutoStage) => void): Promise<RefInfo | null> {
  autoStopped = false;
  const job: AiJob = { kind: 'refEdit', jobId: `ref_${uidShort()}`, path: ref };
  onStage?.({ label: tx('Разбираю ролик-образец'), jobId: job.jobId, step: 0, steps: 1 });
  autoCancel = () => api.cancelAi(job.jobId);
  try {
    const r = await runJob(tx('Разбираю ролик-образец'), job);
    if (autoStopped) return null;
    if (!r.ok || r.output?.kind !== 'refEdit') { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось разобрать ролик: {0}', r.error ?? ''), 'err'); return null; }
    return r.output;
  } finally { autoCancel = null; }
}

/** Собрать ролик по шаблону «по ролику»: свои файлы в окошки (лучшие куски видео), музыка образца. */
export async function buildFromReference(t: Template, files: string[], o: { fresh: boolean; useMusic: boolean; videoSound: 'off' | 'quiet' | 'on'; onStage?: (s: AutoStage) => void }): Promise<boolean> {
  autoStopped = false;
  const stage = o.onStage ?? (() => undefined);
  if (o.fresh) await replaceProject(newProject(t.name, t.aspect));
  stage({ label: tx('Добавляю файлы'), step: 0, steps: 1 });
  const byPath = await assetsForPaths(files);
  const media = files.map((f) => byPath.get(f)).filter((a): a is MediaAsset => !!a && (a.kind === 'image' || (a.kind === 'video' && a.hasVideo)));
  if (!media.length) { getState().toast(tx('Нужны видео или фото — выбери хотя бы один файл'), 'err'); return false; }
  const todo = [...new Map(media.filter((a) => a.kind === 'video' && !hlMemo.has(a.path)).map((a) => [a.path, a])).values()];
  for (const [n, a] of todo.entries()) {
    const src = a.proxy === 'ready' && a.previewPath ? a.previewPath : a.path;
    const job: AiJob = { kind: 'highlights', jobId: `hl_${uidShort()}`, path: src, duration: a.duration };
    stage({ label: todo.length > 1 ? tx('Смотрю видео {0} из {1}', n + 1, todo.length) : tx('Смотрю видео'), jobId: job.jobId, step: n, steps: todo.length });
    autoCancel = () => api.cancelAi(job.jobId);
    let r: AiResponse;
    try { r = await runJob(tx('Смотрю видео'), job); } finally { autoCancel = null; }
    if (autoStopped) return false;
    hlMemo.set(a.path, r.ok && r.output?.kind === 'highlights' ? r.output.hl : null);
  }
  stage({ label: tx('Собираю ролик'), step: todo.length, steps: Math.max(1, todo.length) });
  return applyTemplateNow(t, media, { useMusic: o.useMusic, videoSound: o.videoSound });
}

/** Остановить сборку авто-ролика (текущий разбор или поиск ритма). */
export function cancelAutoEdit(): void {
  autoStopped = true;
  autoCancel?.();
}

/** Файлы по путям → файлы проекта (что уже есть — берём, остальное добавляем). */
async function assetsForPaths(paths: string[]): Promise<Map<string, MediaAsset>> {
  const have = new Map(getState().project.assets.filter((a) => !a.derived && !a.missing).map((a) => [a.path, a] as const));
  const fresh = [...new Set(paths.filter((p) => !have.has(p)))];
  if (fresh.length) {
    const ids = await importPaths(fresh);
    for (const id of ids) { const a = getState().project.assets.find((x) => x.id === id); if (a) have.set(a.path, a); }
  }
  return have;
}

/**
 * Собрать авто-ролик: файлы → (ритм музыки) → (разбор каждого видео) → монтаж.
 * fresh — новым проектом (прошлый уйдёт в «Черновики»), иначе — вместо монтажа текущего проекта (Ctrl+Z вернёт).
 */
export async function buildAutoEdit(params: AutoParams, opts: { fresh: boolean; seed?: number; onStage?: (s: AutoStage) => void }): Promise<AutoSummary | null> {
  if (!opts.fresh && mainTrack(getState().project).clips.some((c) => c.type === 'media' && c.recutPinned)) {
    getState().toast(tx('Есть закреплённые кадры. Открой «Режиссёрскую правку» или начни новый проект.'));
    return null;
  }
  autoStopped = false;
  const stage = opts.onStage ?? (() => undefined);
  const s0 = getState();
  s0.setPlaying(false);
  if (opts.fresh) await replaceProject(newProject(params.title.trim() || tx('Авто-ролик'), params.aspect));
  stage({ label: tx('Добавляю файлы'), step: 0, steps: 1 });
  const paths = [...params.files, ...(params.music ? [params.music] : [])];
  const byPath = await assetsForPaths(paths);
  const media = params.files.map((f) => byPath.get(f)).filter((a): a is MediaAsset => !!a && (a.kind === 'image' || (a.kind === 'video' && a.hasVideo)));
  if (!media.length) { getState().toast(tx('Нужны видео или фото — выбери хотя бы один файл'), 'err'); return null; }
  let music = params.music ? byPath.get(params.music) ?? null : null;
  if (music && music.kind !== 'audio') { getState().toast(tx('Музыка — это звуковой файл (MP3, WAV, M4A…). Ролик собран без неё.'), 'err'); music = null; }

  const videos = [...new Map(media.filter((a) => a.kind === 'video').map((a) => [a.path, a])).values()];
  const needBeats = !!music && (!music.beats || !music.shape); // форма музыки (громкость, дропы) — для ритма монтажа
  const todo = videos.filter(needsAutoScan);
  const steps = todo.length + (needBeats ? 1 : 0);
  let step = 0;
  const run = async (label: string, job: AiJob): Promise<AiResponse> => {
    stage({ label, jobId: job.jobId, step: step++, steps: Math.max(1, steps) });
    autoCancel = () => api.cancelAi(job.jobId);
    try { return await runJob(label, job); } finally { autoCancel = null; }
  };
  // ритм музыки
  if (music && needBeats) {
    const r = await run(tx('Ищу ритм музыки'), { kind: 'beats', jobId: `bt_${uidShort()}`, path: music.path });
    if (autoStopped) return null;
    if (r.ok && r.output?.kind === 'beats' && r.output.beats.length) {
      const { beats, bpm, shape } = r.output;
      const id = music.id;
      getState().commit((p) => updateAsset(p, id, { beats, bpm, shape }));
      music = { ...music, beats, bpm, shape };
    }
  }
  // лучшие места в видео
  // много файлов — смотрим по несколько сразу (ffmpeg на одном видео не загружает все ядра и видеокарту)
  const lanes = todo.length < 3 ? 1 : getState().budget.scans;
  const running = new Map<string, string>(); // jobId → путь: «Остановить» отменяет все
  let done = 0;
  let next = 0;
  const lane = async () => {
    while (!autoStopped && next < todo.length) {
      const a = todo[next++];
      const jobId = `hl_${uidShort()}`;
      running.set(jobId, a.path);
      stage({ label: todo.length > 1 ? tx('Смотрю видео {0} из {1}', Math.min(todo.length, done + 1), todo.length) : tx('Смотрю видео'), jobId, step: step + done, steps: Math.max(1, steps) });
      autoCancel = () => { for (const id of running.keys()) void api.cancelAi(id); };
      try { await scanAutoSource(a, jobId, () => autoStopped); } finally { running.delete(jobId); }
      if (autoStopped) return;
      done++;
    }
  };
  await Promise.all(Array.from({ length: lanes }, lane));
  autoCancel = null;
  step += done;
  if (autoStopped) return null;

  stage({ label: tx('Собираю ролик'), step: steps, steps: Math.max(1, steps) });
  const seed = opts.seed ?? ((Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0);
  let summary: AutoSummary | null = null;
  const current = getState().project.assets;
  const live = (a: MediaAsset) => current.find((x) => x.id === a.id) ?? a; // миниатюры и прокси могли подъехать
  try {
    getState().commit((p) => {
      const r = autoEdit(p, {
        media: media.map((a) => ({ asset: live(a), hl: hlMemo.get(a.path) ?? null })),
        music: music ? { ...live(music), beats: music.beats, bpm: music.bpm, shape: music.shape } : null,
        style: params.style, aspect: params.aspect, length: params.length, title: params.title, videoSound: params.videoSound, seed, hook: params.hook,
        focus: params.focus, followFaces: params.followFaces, peak: params.peak, personal: params.personal,
      });
      summary = r.summary;
      for (const c of mainTrack(r.project).clips) {
        if (c.type === 'media' && (c.transform.x || c.transform.y || c.keyframes?.x || c.keyframes?.y)) c.recutFrame = recutFrameKey(c);
      }
      return r.project;
    });
  } catch (e) {
    getState().toast(tx('Не получилось собрать ролик: {0}', e instanceof Error ? e.message : String(e)), 'err');
    return null;
  }
  const sum = summary as AutoSummary | null;
  if (!sum) return null;
  const st = getState();
  // В велосити ускорение и замедление образуют один непрерывный фрагмент.
  if (params.style !== 'velocity' || isFullLength(params.length)) {
    for (const c of mainTrack(st.project).clips) if (c.type === 'media') autoShots.set(c, params);
  }
  st.setAutoLast(params);
  api.track(`auto/${params.length === 'full' ? 'full' : params.length === 'auto' ? 'clip' : 'len'}`);
  st.select([]);
  st.setPlayhead(0);
  st.setLeftTab('templates');
  const notes: string[] = [];
  if (sum.reframed) notes.push(tx('кадров с фокусом на лице — {0}', sum.reframed));
  if (params.peak && typeof params.length === 'number' && !isFullLength(params.length) && music && sum.onBeats) notes.push(tx('музыка с {0}', fmtTime(sum.musicIn ?? 0)));
  if (videos.length && !sum.analyzed && params.focus && params.focus !== 'auto') notes.push(tx('CLIP недоступна, отбор по локальным признакам'));
  if (music && !sum.onBeats) notes.push(tx('ритм в музыке не нашёлся — склейки по ровному темпу'));
  if (sum.dropped > 0) notes.push(tx('не поместилось файлов: {0} ({1})', sum.dropped, params.length === 'auto' ? tx('музыка короче') : tx('выбери длину побольше')));
  if (sum.repeated) notes.push(tx('материала мало — кадры повторяются'));
  if (sum.light) notes.push(tx('выровнен свет у кусков: {0} — снято темнее или светлее остальных', sum.light));
  if (sum.dupes) notes.push(tx('убрано дублей: {0} (одно и то же снято дважды — оставлен лучший)', sum.dupes));
  st.toast(tx('Авто-ролик готов: {0} {1}{2}, {3}.{4} Не нравится — «Ещё вариант» слева или Ctrl+Z.', sum.cuts + 1, plural(sum.cuts + 1, tx('кадр'), tx('кадра'), tx('кадров')), sum.onBeats ? tx(' в ритм музыки') : '', fmtDur(sum.duration), notes.length ? tx(' Важно: {0}.', notes.join('; ')) : ''), 'ok');
  return sum;
}

// ---------- ролик по сценарию ----------
export interface ScriptParams {
  text: string;
  voice: TtsVoiceId | null;     // null — без голоса (длина сцен по скорости чтения)
  speed: number;                // темп речи
  files: string[];
  music: string | null;
  aspect: AspectKey;
  title: string;
  captions: boolean;
}

/** Текст → сцены → озвучка → кадры из своих видео и фото → субтитры и музыка. Новым проектом (прошлый — в «Мои проекты»). */
export async function buildScriptVideo(params: ScriptParams, onStage?: (s: AutoStage) => void): Promise<ScriptSummary | null> {
  autoStopped = false;
  const stage = onStage ?? (() => undefined);
  const texts = splitScript(params.text);
  if (!texts.length) { getState().toast(tx('Напиши сценарий — хотя бы одну фразу'), 'err'); return null; }
  getState().setPlaying(false);
  await replaceProject(scriptBase(params.aspect, params.title));
  stage({ label: tx('Добавляю файлы'), step: 0, steps: 1 });
  const byPath = await assetsForPaths([...params.files, ...(params.music ? [params.music] : [])]);
  const media = params.files.map((f) => byPath.get(f)).filter((a): a is MediaAsset => !!a && (a.kind === 'image' || (a.kind === 'video' && a.hasVideo)));
  if (!media.length) { getState().toast(tx('Нужны видео или фото — выбери хотя бы один файл'), 'err'); return null; }
  const music = params.music ? byPath.get(params.music) ?? null : null;
  const videos = [...new Map(media.filter((a) => a.kind === 'video').map((a) => [a.path, a])).values()].filter((a) => !hlMemo.has(a.path));
  const steps = videos.length + (params.voice ? texts.length + 1 : 0);
  let step = 0;
  const run = async (label: string, job: AiJob): Promise<AiResponse> => {
    stage({ label, jobId: job.jobId, step: step++, steps: Math.max(1, steps) });
    autoCancel = () => api.cancelAi(job.jobId);
    try { return await runJob(label, job); } finally { autoCancel = null; }
  };
  // озвучка: каждая сцена — свой файл (длина сцены = длина речи + короткая пауза)
  const scenes: ScriptScene[] = [];
  if (params.voice) {
    stage({ label: tx('Готовлю голос'), step: step++, steps });
    if (!(await ensureVoice(params.voice))) return null;
    for (const [i, text] of texts.entries()) {
      const r = await run(texts.length > 1 ? tx('Озвучиваю сцену {0} из {1}', i + 1, texts.length) : tx('Озвучиваю'), { kind: 'tts', jobId: `tts_${uidShort()}`, text, voice: params.voice, speed: params.speed });
      if (autoStopped) return null;
      if (!r.ok || r.output?.kind !== 'tts') { getState().toast(tx('Не получилось озвучить: {0}', r.error ?? tx('ошибка')), 'err'); return null; }
      const imp = await api.importMedia([r.output.path]);
      const a = imp.assets[0];
      if (!a) { getState().toast(tx('Не получилось добавить озвучку'), 'err'); return null; }
      a.name = tx('Голос {0}: {1}{2}', i + 1, text.slice(0, 24), text.length > 24 ? '…' : '');
      a.voice = true;
      scenes.push({ text, dur: Math.round((r.output.duration + 0.3) * 100) / 100, voice: a });
    }
  } else {
    for (const text of texts) scenes.push({ text, dur: Math.round((readingTime(text) / Math.max(0.5, params.speed)) * 100) / 100 });
  }
  // лучшие места в видео (как у авто-ролика; разбор запоминается)
  for (const [n, a] of videos.entries()) {
    const src = a.proxy === 'ready' && a.previewPath ? a.previewPath : a.path;
    const r = await run(videos.length > 1 ? tx('Смотрю видео {0} из {1}', n + 1, videos.length) : tx('Смотрю видео'), { kind: 'highlights', jobId: `hl_${uidShort()}`, path: src, duration: a.duration });
    if (autoStopped) return null;
    hlMemo.set(a.path, r.ok && r.output?.kind === 'highlights' ? r.output.hl : null);
  }
  stage({ label: tx('Собираю ролик'), step: steps, steps: Math.max(1, steps) });
  const current = getState().project.assets;
  const live = (a: MediaAsset) => current.find((x) => x.id === a.id) ?? a;
  let summary: ScriptSummary | null = null;
  try {
    getState().commit((p) => {
      const r = scriptEdit(p, {
        scenes, media: media.map((a) => ({ asset: live(a), hl: hlMemo.get(a.path) ?? null })), music: music && music.kind === 'audio' ? live(music) : null,
        aspect: params.aspect, title: params.title, captions: params.captions, shot: 2.6, seed: (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0,
      });
      summary = r.summary;
      return r.project;
    });
  } catch (e) {
    getState().toast(tx('Не получилось собрать ролик: {0}', e instanceof Error ? e.message : String(e)), 'err');
    return null;
  }
  const sum = summary as ScriptSummary | null;
  if (!sum) return null;
  for (const sc of scenes) if (sc.voice) takeEarlyPatches([sc.voice.id]);
  const st = getState();
  st.select([]);
  st.setPlayhead(0);
  st.toast(tx('Ролик по сценарию готов: {0} {1}, {2} {3}, {4}.{5} Кадр не тот — перетащи другой файл на его место или «Взять кусок».', sum.scenes, plural(sum.scenes, tx('сцена'), tx('сцены'), tx('сцен')), sum.shots, plural(sum.shots, tx('кадр'), tx('кадра'), tx('кадров')), fmtDur(sum.duration), sum.repeated ? tx(' Видео мало — некоторые куски повторяются.') : ''), 'ok');
  return sum;
}

/** Тот же авто-ролик заново, с другими кусками и переходами (разбор видео уже есть — это быстро). */
export async function autoVariant(): Promise<AutoSummary | null> {
  if (mainTrack(getState().project).clips.some((c) => c.type === 'media' && c.recutPinned)) {
    getState().setRecutOpen(true);
    return null;
  }
  const last = getState().autoLast;
  if (!last) return null;
  return buildAutoEdit({ ...last, aspect: getState().project.settings.aspect }, { fresh: false });
}

// ---------- кадр из плеера в PNG ----------
/** Сохранить кадр под курсором картинкой в полном размере проекта (как в экспорте: текст, эффекты, логотип). */
export async function saveFrame(): Promise<string | null> {
  const s = getState();
  const eng = (window as unknown as { __kadroEngine?: import('./engine/preview').PreviewEngine }).__kadroEngine;
  if (!eng || projectDuration(s.project) <= 0) { s.toast(tx('Нечего сохранять — на таймлайне пусто'), 'err'); return null; }
  s.setPlaying(false);
  const { width, height } = s.project.settings;
  const blob = await eng.capture(width, height);
  if (!blob) { s.toast(tx('Кадр не сохранился'), 'err'); return null; }
  const t = Math.max(0, getState().playhead);
  const stamp = `${String(Math.floor(t / 60)).padStart(2, '0')}-${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const file = await api.saveFrame(`${s.project.name} ${stamp}`, new Uint8Array(await blob.arrayBuffer()));
  if (file) getState().toast(tx('Кадр сохранён: {0}', file.split(/[\\/]/).pop() ?? file), 'ok');
  return file;
}

// ---------- скорость пуска ----------
export const PLAY_SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2] as const;
/** Shift+< / Shift+> — скорость пуска на ступень медленнее / быстрее. */
export function stepPlaySpeed(dir: 1 | -1): void {
  const s = getState();
  const i = PLAY_SPEEDS.findIndex((x) => x >= s.playSpeed - 1e-6);
  const next = PLAY_SPEEDS[Math.max(0, Math.min(PLAY_SPEEDS.length - 1, (i < 0 ? 3 : i) + dir))];
  s.setPlaySpeed(next);
  s.toast(tx('Скорость пуска: {0}', `${next}×`));
}

// ---------- J / K / L ----------
/** L — вперёд: пуск, каждое нажатие быстрее (1×, 2×, 4×, 8×); J — так же назад; K — пауза. */
export function shuttle(dir: 1 | -1 | 0): void {
  const s = getState();
  if (dir === 0) { s.setPlaying(false); return; }
  const same = s.playing && Math.sign(s.playRate) === dir;
  const rate = same ? Math.max(-8, Math.min(8, s.playRate * 2)) : dir;
  s.setPlayRate(rate);
  if (!s.playing) s.setPlaying(true);
}

// ---------- нарезка длинного видео в шортсы ----------
export interface ShortsStage { label: string; jobId?: string; step: number; steps: number }

/** Видео для нарезки: из проекта (если уже есть) или открыть файл. */
export async function shortsAsset(path: string): Promise<MediaAsset | null> {
  const have = getState().project.assets.find((a) => a.path === path && !a.derived);
  if (have) return have;
  const r = await api.importMedia([path]);
  for (const e of r.errors) getState().toast(tx('Не получилось открыть «{0}»: {1}', e.path.split(/[\\/]/).pop(), e.message), 'err');
  return r.assets[0] ?? null;
}

/** Распознать речь всего видео и найти лучшие моменты. null — отменили или не вышло (сообщение уже показано). */
export async function findShortMoments(asset: MediaAsset, o: { len: ShortLen; count: number; model: 'multi' | 'ru'; topic?: string; from?: number; to?: number; onAnalyzed?: (pick: MomentPicker) => void }, onStage: (s: ShortsStage) => void): Promise<ShortMoment[] | null> {
  if (asset.kind !== 'video' || !asset.hasAudio) { getState().toast(tx('Нужно видео со звуком — шортсы ищутся по речи'), 'err'); return null; }
  onStage({ label: tx('Готовлю распознавание'), step: 1, steps: 2 });
  if (!(await ensureModel(o.model))) return null;
  let tmp = addAsset(newProject(asset.name), asset);
  tmp = addToMain(tmp, asset.id, 0).project;
  const jobId = `shorts_${uidShort()}`;
  onStage({ label: tx('Распознаю речь — для длинного видео это несколько минут'), jobId, step: 2, steps: 2 });
  const r = await runJob(tx('Ищу моменты для шортсов'), { kind: 'captions', jobId, project: tmp, model: o.model, includeMusic: false });
  if (!r.ok || r.output?.kind !== 'captions') { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', r.error), 'err'); return null; }
  const words: Word[] = r.output.cues.flatMap((c) => c.words?.length ? c.words : [{ text: c.text, start: c.start, end: c.end }]);
  if (!words.length) { getState().toast(tx('Речь не найдена. Проверь, что у видео есть звук.')); return null; }
  const len = SHORT_LENS[o.len];
  const taste = readTaste();
  const pick = prepareMoments(words, { min: len.min, max: len.max, count: o.count, loud: loudnessFrom(asset.peaks, asset.duration), taste: taste.n ? taste.w : undefined, topic: o.topic, from: o.from, to: o.to });
  const ms = pick('auto');
  if (ms.length) o.onAnalyzed?.(pick);
  if (!ms.length) getState().toast(o.from != null || o.to != null
    ? tx('Подходящих моментов нет: в выбранном куске видео мало речи — расширь «Где искать».')
    : tx('Подходящих моментов нет: видео короче, чем нужно для шортса, или в нём мало речи.'));
  else if (o.topic?.trim() && !ms.some((m) => m.topic)) getState().toast(tx('Про «{0}» в речи ничего не нашлось — показываю лучшие моменты из всего видео', o.topic.trim()));
  return ms;
}

/** Игра: лучшие моменты по экшену — громкость и движение кадра (речь не нужна). */
export async function findGameShortMoments(asset: MediaAsset, o: { len: ShortLen; count: number; from?: number; to?: number }, onStage: (s: ShortsStage) => void): Promise<ShortMoment[] | null> {
  if (asset.kind !== 'video') { getState().toast(tx('Нужно видео'), 'err'); return null; }
  const jobId = `hl_${uidShort()}`;
  onStage({ label: tx('Смотрю игру — для длинной записи это пара минут'), jobId, step: 1, steps: 1 });
  const src = asset.proxy === 'ready' && asset.previewPath ? asset.previewPath : asset.path;
  const r = await runJob(tx('Ищу яркие моменты'), { kind: 'highlights', jobId, path: src, duration: asset.duration, loud: !!asset.hasAudio });
  if (!r.ok || r.output?.kind !== 'highlights') { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', r.error), 'err'); return null; }
  const len = SHORT_LENS[o.len];
  const ms = findGameMoments(gameSeries(r.output.hl, asset.peaks, asset.duration, r.output.loud), asset.duration, { min: len.min, max: len.max, count: o.count, from: o.from, to: o.to });
  if (!ms.length) getState().toast(tx('Подходящих моментов нет: запись короче, чем нужно для клипа.'));
  return ms;
}

/** Собрать игровые клипы (9:16) и сохранить в «Мои проекты». */
export async function createGameShorts(asset: MediaAsset, moments: ShortMoment[], layout: GameLayout, onStage: (s: ShortsStage) => void): Promise<string[] | null> {
  api.track('shorts/game');
  onStage({ label: tx('Собираю клипы'), step: 1, steps: 1 });
  const projects = moments.map((m, i) => gameShortProject(asset, m, i + 1, layout));
  try {
    return await api.saveShorts(projects, asset.name.replace(/\.[^.]+$/, ''));
  } catch (e) {
    getState().toast(tx('Не получилось сохранить шортсы: {0}', e instanceof Error ? e.message : String(e)), 'err');
    return null;
  }
}

/**
 * Собрать проекты шортсов и сохранить их в «Мои проекты». reframe — кадр следует за человеком (дольше);
 * opts — плотно (без пауз и «э-э») и с заголовком-крючком.
 */
export async function createShorts(asset: MediaAsset, moments: ShortMoment[], style: BlogStyle, reframe: boolean, onStage: (s: ShortsStage) => void, opts: ShortOpts = {}): Promise<string[] | null> {
  api.track('shorts/talk');
  const projects: Project[] = [];
  for (let i = 0; i < moments.length; i++) {
    let p = shortProject(asset, moments[i], i + 1, style, opts);
    if (reframe) {
      const jobId = `shrf_${uidShort()}`;
      onStage({ label: tx('Шортс {0} из {1}: ищу человека в кадре', i + 1, moments.length), jobId, step: i + 1, steps: moments.length });
      // после вырезания пауз клип — несколько кусков: ищем человека на всём отрезке исходника,
      // ключи — по времени исходника, поэтому годятся всем кускам
      const clips = mainTrack(p).clips.filter((c): c is MediaClip => c.type === 'media');
      const a0 = Math.min(...clips.map((c) => c.in)), a1 = Math.max(...clips.map((c) => c.out));
      const r = await runJob(tx('Автокадрирование'), { kind: 'reframe', jobId, path: asset.path, in: a0, out: a1, width: asset.width, height: asset.height });
      if (!r.ok && r.error === tx('Отменено')) return null;
      if (r.ok && r.output?.kind === 'reframe' && r.output.points.some((q) => q.found)) {
        const k = reframeKeyframes(r.output.points, asset.width, asset.height, p.settings.width, p.settings.height, 1);
        for (const clip of clips) p = updateClip(p, clip.id, { keyframes: { ...clip.keyframes, x: k.x.length ? k.x : undefined, y: k.y.length ? k.y : undefined } });
      }
    } else onStage({ label: tx('Собираю шортс {0} из {1}', i + 1, moments.length), step: i + 1, steps: moments.length });
    projects.push(p);
  }
  try {
    return await api.saveShorts(projects, asset.name.replace(/\.[^.]+$/, ''));
  } catch (e) {
    getState().toast(tx('Не получилось сохранить шортсы: {0}', e instanceof Error ? e.message : String(e)), 'err');
    return null;
  }
}

// ---------- «Где пролистнут» ----------
/** Движение видео на отрезке исходника — по разбору «Смотрю видео» (тот же, что у авто-ролика). */
function motionFrom(hl: Highlights | null | undefined, s0: number, s1: number): number | undefined {
  if (!hl?.act?.length || hl.step <= 0) return undefined;
  const a = Math.max(0, Math.floor(s0 / hl.step));
  const b = Math.min(hl.act.length, Math.max(a + 1, Math.ceil(s1 / hl.step)));
  if (a >= hl.act.length) return hl.act[hl.act.length - 1];
  let s = 0;
  for (let i = a; i < b; i++) s += hl.act[i];
  return s / (b - a);
}

/** Посмотреть ролик «глазами TikTok»: разобрать видео (один раз), найти слабые места, отметить их на таймлайне. */
export async function checkRetention(): Promise<RetIssue[] | null> {
  const p = getState().project;
  if (projectDuration(p) <= 0) { getState().toast(tx('Сначала добавь видео на таймлайн')); return null; }
  const used = new Set(p.tracks.flatMap((t) => t.clips.map((c) => (c.type === 'media' ? c.assetId : ''))));
  const videos = [...new Map(p.assets.filter((a) => used.has(a.id) && a.kind === 'video' && !a.missing && !hlMemo.has(a.path)).map((a) => [a.path, a])).values()];
  for (const [n, a] of videos.entries()) {
    const src = a.proxy === 'ready' && a.previewPath ? a.previewPath : a.path;
    const r = await runJob(videos.length > 1 ? tx('Смотрю видео {0} из {1}', n + 1, videos.length) : tx('Смотрю видео'), { kind: 'highlights', jobId: `hl_${uidShort()}`, path: src, duration: a.duration });
    if (!r.ok && r.error === tx('Отменено')) return null;
    hlMemo.set(a.path, r.ok && r.output?.kind === 'highlights' ? r.output.hl : null);
  }
  const issues = retentionIssues(getState().project, { motion: (a, s0, s1) => motionFrom(hlMemo.get(a.path), s0, s1) });
  getState().setRetention(issues);
  return issues;
}

/** Исправить одной кнопкой (и проверить заново). */
export async function fixRetention(i: RetIssue): Promise<void> {
  const s = getState();
  const p = s.project;
  const clip = i.clipId ? findClip(p, i.clipId)?.clip : undefined;
  const media = clip?.type === 'media' ? clip : undefined;
  switch (i.fix) {
    case 'hookZoom':
    case 'staticZoom': {
      if (!media) return;
      const keys = i.fix === 'hookZoom' ? zoomKeys(media, 0, Math.min(clipEnd(media), 2.5), 1.15) : zoomKeys(media, i.t0, i.t1, 1.12);
      s.commit((q) => updateClip(q, media.id, { keyframes: { ...media.keyframes, scale: keys } }));
      s.toast(i.fix === 'hookZoom' ? tx('Добавил наезд камеры в начале') : tx('Добавил медленный зум'), 'ok');
      break;
    }
    case 'louder': {
      s.commit((q) => q.tracks.reduce((acc, t) => t.clips.reduce((a2, c) => {
        if (c.type !== 'media' || c.muted) return a2;
        const as = a2.assets.find((x) => x.id === c.assetId);
        return as?.hasAudio ? updateClip(a2, c.id, { volume: Math.min(2, Math.round(c.volume * 2 * 100) / 100) }) : a2;
      }, acc), q));
      s.toast(tx('Сделал звук громче'), 'ok');
      break;
    }
    case 'trimStart': {
      if (!media) return;
      const first = captionsStart(p);
      if (first === undefined) return;
      const cut = Math.max(0, Math.round((first - 0.3) * 1000) / 1000);
      s.commit((q) => {
        let r = trimClip(q, media.id, 'start', cut);
        // остальное (субтитры, надписи, музыка) — сдвигаем вместе с началом
        const rest = r.tracks.filter((t) => t.kind !== 'main').flatMap((t) => t.clips);
        r = deleteClips(r, rest.filter((c) => clipEnd(c) <= cut + 1e-3).map((c) => c.id));
        for (const c of rest.filter((x) => clipEnd(x) > cut + 1e-3 && x.start < cut)) r = trimClip(r, c.id, 'start', cut);
        return moveClipsBy(r, rest.filter((c) => clipEnd(c) > cut + 1e-3).map((c) => c.id), -cut);
      });
      s.toast(tx('Начало обрезано — ролик начинается сразу с речи'), 'ok');
      break;
    }
    case 'music':
      s.setLeftTab('audio');
      s.toast(tx('Добавь музыку во вкладке «Аудио» — например, демо-бит'));
      return;
    case 'pauses':
      if (media) await removePauses(media.id);
      break;
    default:
      return;
  }
  await checkRetention();
}

const captionsStart = (p: Project): number | undefined => {
  const caps = p.tracks.flatMap((t) => t.clips).filter((c): c is TextClip => c.type === 'text' && c.role === 'caption').sort((a, b) => a.start - b.start);
  const c = caps[0];
  return c ? c.start + (c.words?.[0]?.start ?? 0) : undefined;
};

/** Показать место: курсор туда, клип — выделить. */
export function showRetention(i: RetIssue): void {
  const s = getState();
  s.setPlaying(false);
  s.setPlayhead(Math.min(projectDuration(s.project), i.t0 + 0.05));
  if (i.clipId && findClip(s.project, i.clipId)) s.select([i.clipId]);
}

// ---------- дубляж ----------
export interface DubOptions { from: LangCode; to: LangCode; voice: TtsVoiceId; original: 'duck' | 'mute'; subs: boolean }

/**
 * Перевести речь ролика и озвучить другим голосом по тем же таймингам. Субтитров нет — сначала распознаёт речь.
 * Всё одной правкой: Ctrl+Z возвращает как было.
 */
export async function dubProject(o: DubOptions, onStage?: (label: string, k: number, n: number) => void): Promise<boolean> {
  const s = getState();
  if (projectDuration(s.project) <= 0) { s.toast(tx('Сначала добавь видео со звуком на таймлайн')); return false; }
  if (!captionCues(getState().project).length) {
    onStage?.(tx('Распознаю речь'), 0, 1);
    if (!(await makeCaptions(o.from === 'ru' ? 'ru' : 'multi', false))) return false;
  }
  const base = getState().project;
  const cues = captionCues(base);
  const ph = dubPhrases(cues);
  if (!ph.length) return false;
  onStage?.(tx('Перевожу'), 0, ph.length);
  const tr = await runJob(tx('Перевожу речь: {0}', langInline(o.to)), { kind: 'translate', jobId: `dubmt_${uidShort()}`, texts: ph.map((x) => x.text), from: o.from, to: o.to });
  if (!tr.ok || tr.output?.kind !== 'translate') { if (tr.error !== tx('Отменено')) getState().toast(tx('Перевод не получился: {0}', tr.error), 'err'); return false; }
  const texts = tr.output.texts;
  if (!(await ensureVoice(o.voice))) return false;
  const total = projectDuration(base);
  const files: { path: string; start: number; text: string }[] = [];
  for (let i = 0; i < ph.length; i++) {
    const text = (texts[i] ?? '').trim();
    if (!text) continue;
    onStage?.(tx('Озвучиваю фразу {0} из {1}', i + 1, ph.length), i, ph.length);
    const say = (speed: number) => runJob(tx('Озвучиваю фразу {0} из {1}', i + 1, ph.length), { kind: 'tts', jobId: `dub_${uidShort()}`, text, voice: o.voice, speed });
    let r = await say(1);
    if (!r.ok || r.output?.kind !== 'tts') { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось озвучить: {0}', r.error), 'err'); return false; }
    // не влезает до следующей фразы — озвучить быстрее
    const sp = fitSpeed(r.output.duration, slotOf(ph, i, total));
    if (sp > 1) {
      const r2 = await say(sp);
      if (r2.ok && r2.output?.kind === 'tts') r = r2;
    }
    if (r.output?.kind === 'tts') files.push({ path: r.output.path, start: ph[i].start, text });
  }
  if (!files.length) { getState().toast(tx('Нечего озвучивать — перевод пустой')); return false; }
  const imp = await api.importMedia(files.map((f) => f.path));
  if (imp.assets.length !== files.length) { getState().toast(tx('Не получилось добавить озвучку'), 'err'); return false; }
  imp.assets.forEach((a, k) => { a.name = tx('Дубляж: {0}{1}', files[k].text.slice(0, 24), files[k].text.length > 24 ? '…' : ''); a.voice = true; });
  getState().commit((p) => {
    let q = imp.assets.reduce((acc, a) => addAsset(acc, a), p);
    q = placeDub(q, imp.assets.map((a, k) => ({ assetId: a.id, start: files[k].start })), tx('Дубляж ({0})', langInline(o.to)));
    q = quietOriginal(q, o.original, q.tracks[q.tracks.length - 1].id);
    if (o.subs) {
      // субтитры — на языке дубляжа: перевод раскладывается по тем же субтитрам
      for (const [k, g] of ph.entries()) {
        const parts = splitTranslation(texts[k] ?? '', g.cues.map((i) => cues[i].text.length));
        g.cues.forEach((i, j) => {
          const t = parts[j] || parts.filter(Boolean).pop() || cues[i].text;
          const c = findClip(q, cues[i].id)?.clip;
          q = updateClip(q, cues[i].id, { text: t, words: retimeWords(t, c?.type === 'text' ? c.words : undefined) });
        });
      }
    }
    return q;
  });
  takeEarlyPatches(imp.assets.map((a) => a.id));
  getState().toast(tx('Дубляж готов: {0} на отдельной дорожке. Отменить — Ctrl+Z', `${files.length} ${plural(files.length, tx('фраза'), tx('фразы'), tx('фраз'))}`), 'ok');
  return true;
}

// ---------- человек отдельным слоем: портрет, неон, текст за человеком ----------
/** Включить или поменять фишки. Нужен вырезанный человек — если фон ещё не удалён, удаляем (фон при этом остаётся). */
export async function setPersonFx(clipId: string, patch: Partial<PersonFx>): Promise<void> {
  const f = findClip(getState().project, clipId);
  if (!f || f.clip.type !== 'media') return;
  const cur = f.clip.person ?? {};
  const next: PersonFx = { ...cur, ...patch };
  for (const k of Object.keys(next) as (keyof PersonFx)[]) if (next[k] === undefined || next[k] === false || next[k] === 0) delete next[k];
  getState().commit((p) => updateClip(p, clipId, { person: personWanted(next) ? next : undefined }), `person-${Object.keys(patch).join('-')}`);
  if (!personWanted(next)) return;
  const c = findClip(getState().project, clipId)?.clip;
  if (c?.type !== 'media') return;
  const r = c.removeBg;
  if (aiCovers(r, c.in, c.out)) return;
  // уже обработан, но выключен «Вернуть фон» — просто включаем
  if (r.status === 'ready' && r.path && r.range && c.in >= r.range[0] - 1e-3 && c.out <= r.range[1] + 1e-3) {
    getState().commit((p) => updateClip(p, clipId, { removeBg: { ...r, enabled: true } }));
    return;
  }
  await removeBackground(clipId, true);
}

// ---------- выделение объекта: навёл — подсветился, кликнул — выбран, дальше с ним что-то делаем ----------
/** Нейросеть выделения скачана? Нет — скачиваем (ход виден в списке задач). */
export async function segPrepare(): Promise<boolean> {
  const r = await runJob(tx('Скачиваю нейросеть выделения'), { kind: 'segPrepare', jobId: `sp_${uidShort()}` });
  if (!r.ok) { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', r.error), 'err'); return false; }
  return true;
}

/** Откуда и с какого момента брать кадр клипа для нейросети: та же картинка, что видна в клипе. */
function segSource(c: MediaClip, a: MediaAsset): { path: string; off: number } {
  const inp = videoInputFor(c, 'object');
  return inp ? { path: inp.path, off: inp.offset } : { path: a.path, off: 0 };
}

/** Почему у клипа нельзя выделить объект (или null — можно). */
export function objectBlocked(p: Project, c: Clip): string | null {
  if (c.type !== 'media') return tx('Выделить объект можно на видео');
  const a = p.assets.find((x) => x.id === c.assetId);
  if (!a || a.kind !== 'video') return tx('Выделить объект можно на видео');
  if (a.loop) return tx('Выделение объекта не работает с GIF — только с обычным видео');
  if (c.pin) return tx('У клипа включены «Углы» — выдели объект без них');
  return null;
}

let segAsk: Promise<boolean> | null = null;
/**
 * Кадр клипа в момент source (сек исходника) — нейросеть смотрит на него один раз (≈1 с), дальше маска под
 * курсором считается мгновенно. Возвращает ключ кадра или null.
 */
export async function segFrameAt(clipId: string, source: number): Promise<string | null> {
  const m = mediaClip(clipId);
  if (!m) return null;
  const a = m.p.assets.find((x) => x.id === m.clip.assetId);
  if (!a || objectBlocked(m.p, m.clip)) return null;
  const src = segSource(m.clip, a);
  const job = () => api.runAi({ kind: 'segFrame', jobId: `sf_${uidShort()}`, path: src.path, t: Math.max(0, source - src.off) });
  let r = await job();
  if (!r.ok && r.error === 'SEG_MODEL') {
    segAsk ??= segPrepare().finally(() => { segAsk = null; });
    if (!(await segAsk)) return null;
    r = await job();
  }
  if (!r.ok || r.output?.kind !== 'segFrame') { if (r.error && r.error !== 'SEG_MODEL') getState().toast(tx('Не получилось: {0}', r.error), 'err'); return null; }
  return r.output.key;
}

/** Маска объекта под точками на кадре key (256 × 256, 0…255). null — кадр забыт (надо попросить заново). */
export async function segMaskAt(key: string, points: ObjPoint[], level?: number | null): Promise<{ mask: Uint8Array; score: number; levels: number; present: boolean } | null> {
  const r = await api.runAi({ kind: 'segPoint', jobId: `sq_${uidShort()}`, key, points, level: level ?? null });
  if (!r.ok || r.output?.kind !== 'segPoint') return null;
  return r.output;
}

/** Вырезать объект по всему клипу (точки — на кадре at, сек исходника). Уже вырезан по тем же точкам — не повторяем. */
async function cutObject(clipId: string, at: number, points: ObjPoint[], level: number | null, quiet = false): Promise<boolean> {
  const m = mediaClip(clipId);
  if (!m) return false;
  const why = objectBlocked(m.p, m.clip);
  if (why) { getState().toast(why); return false; }
  const c = m.clip;
  const same = c.object && c.object.at === at && (c.object.level ?? null) === level && JSON.stringify(c.object.points) === JSON.stringify(points);
  if (same && aiCovers(c.object, c.in, c.out)) return true;
  const a = m.p.assets.find((x) => x.id === c.assetId)!;
  const src = segSource(c, a);
  // кадр, где выбрали, мог остаться за краем клипа (клип обрезали) — захватываем и его
  const from = Math.min(c.in, at), to = Math.max(c.out, at + 0.05);
  const r = await runJob(tx('Выделяю объект'), {
    kind: 'objectCut', jobId: `oc_${uidShort()}`, path: src.path, in: from - src.off, out: to - src.off, offset: src.off, at: at - src.off, points, level,
    width: a.width, height: a.height, fps: Math.min(60, a.fps || 30),
  }, clipId);
  if (!r.ok || r.output?.kind !== 'objectCut') { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', r.error), 'err'); return false; }
  const out = r.output;
  getState().commit((p) => updateClip(p, clipId, { object: { enabled: true, status: 'ready', path: out.path, range: out.range, at, points, level, found: out.found } }));
  if (!quiet && out.found < 0.6) getState().toast(tx('Объект виден не весь клип: Kadro не нашёл его на части кадров (закрыли или ушёл из кадра)'));
  return true;
}

/**
 * Выделить объект и что-то с ним сделать: подсветить, затемнить всё вокруг, оставить цвет только ему, размыть фон,
 * спрятать за него текст. Нейросеть ведёт объект по всему клипу (вперёд и назад от кадра, где кликнули).
 */
export async function selectObject(clipId: string, at: number, points: ObjPoint[], level: number | null, fx: ObjectFx): Promise<boolean> {
  api.track('object');
  if (!(await cutObject(clipId, at, points, level))) return false;
  const c = findClip(getState().project, clipId)?.clip;
  if (c?.type !== 'media') return false;
  const next: ObjectFx = { ...(c.objFx ?? {}), ...fx };
  getState().commit((p) => updateClip(p, clipId, { objFx: objFxWanted(next) ? next : undefined }));
  getState().select([clipId]);
  getState().toast(tx('Объект выделен — настройки в «ИИ» → «Объект отдельно». Отменить — Ctrl+Z'), 'ok');
  return true;
}

/** Поменять, что делаем с выделенным объектом (карточка «Объект отдельно»). */
export function setObjectFx(clipId: string, patch: Partial<ObjectFx>): void {
  const c = findClip(getState().project, clipId)?.clip;
  if (c?.type !== 'media') return;
  const next: ObjectFx = { ...(c.objFx ?? {}), ...patch };
  for (const k of Object.keys(next) as (keyof ObjectFx)[]) {
    const neutral = k === 'brightness' || k === 'saturation' ? 1 : 0;
    if (next[k] === undefined || next[k] === false || next[k] === neutral) delete next[k];
  }
  getState().commit((p) => updateClip(p, clipId, { objFx: objFxWanted(next) ? next : undefined }), `objfx-${clipId}-${Object.keys(patch).join('-')}`);
}

/** Убрать выделение объекта с клипа. */
export function clearObject(clipId: string): void {
  getState().commit((p) => updateClip(setMaskReveal(p, clipId, null), clipId, { object: undefined, objFx: undefined }));
}

/** Объект — отдельным клипом на дорожке выше: его можно двигать, увеличивать, класть эффекты. */
export async function cutObjectToLayer(clipId: string, at?: number, points?: ObjPoint[], level: number | null = null): Promise<string | null> {
  if (at !== undefined && points && !(await cutObject(clipId, at, points, level))) return null;
  const f = findClip(getState().project, clipId);
  if (!f || f.clip.type !== 'media' || !f.clip.object || !aiCovers(f.clip.object, f.clip.in, f.clip.out)) { getState().toast(tx('Сначала выдели объект')); return null; }
  api.track('object-layer');
  const id = uid('clip');
  const base = f.clip;
  getState().commit((p) => edit(p, (d) => {
    const layer = objectLayerClip(base, id);
    Object.assign(layer, { muted: true, transitionOut: undefined, cutSound: undefined, stab: undefined, beauty: undefined, enhance: undefined, blocks: undefined, voice: undefined, denoise: { enabled: false, status: 'none' }, blend: undefined, chroma: undefined });
    placeFree(d, 'video', layer);
  }));
  getState().select([id]);
  getState().toast(tx('Объект — отдельным клипом на дорожке выше: двигай, увеличивай, добавляй эффекты'), 'ok');
  return id;
}

/** Обработка картинки поменялась или клип стал длиннее — вырезать объект заново по тем же точкам. */
async function recutObject(clipId: string): Promise<void> {
  const c = mediaClip(clipId)?.clip;
  const o = c?.object;
  if (!c || !o) return;
  await cutObject(clipId, o.at, o.points, o.level ?? null, true).catch(() => false);
}

// ---------- кнопка «Подписаться» ----------
/** Добавить анимированную кнопку «Подписаться» с колокольчиком у курсора. */
/** Стикер у курсора (эмодзи с движением по кругу). */
export function addSticker(emoji: string, motion: StickerMotion): void {
  if (MASCOT_STICKERS.some((m) => m.glyph === emoji) && rewardGate()) return;
  api.track('sticker');
  const s = getState();
  let id = '';
  s.commit((p) => { const r = addStickerClip(p, s.playhead, emoji, motion); id = r.clipId; return r.project; });
  if (id) s.select([id]);
}

export function addSubscribe(color: string): void {
  const s = getState();
  const at = s.playhead;
  const vertical = s.project.settings.height > s.project.settings.width;
  let id = '';
  s.commit((p) => {
    const r = addText(p, at, tx('ПОДПИСАТЬСЯ'), { font: 'Montserrat', bold: true, size: 54, color: '#ffffff', bgColor: color, bgOpacity: 1, strokeWidth: 0, shadow: false });
    id = r.clipId;
    return updateClip(r.project, r.clipId, { widget: 'subscribe', duration: SUBSCRIBE_DUR, y: vertical ? 0.72 : 0.78 });
  });
  if (id) s.select([id]);
}

// ---------- эффекты, фильтры, переходы: из поиска (Ctrl+K) и перетаскиванием на клип ----------
/** Клип, на который ставятся эффект и фильтр: видео или фото (не звук и не текст). */
function visualClip(id: string): MediaClip | null {
  const s = getState();
  const f = findClip(s.project, id);
  if (!f || f.clip.type !== 'media') return null;
  const clip = f.clip as MediaClip;
  const a = s.project.assets.find((x) => x.id === clip.assetId);
  return a && a.kind !== 'audio' ? clip : null;
}

/** Выделенные видео и фото — им достаётся эффект или фильтр из поиска. */
export function selectedVisualClips(): MediaClip[] {
  return getState().selection.map(visualClip).filter((c): c is MediaClip => !!c);
}

/** Добавить эффект на клип (если его там ещё нет). */
export function addEffectTo(clipId: string, type: EffectType, name?: string): boolean {
  const s = getState();
  const clip = visualClip(clipId);
  if (!clip) { s.toast(tx('Эффект ставится на видео или фото')); return false; }
  noteUsed('fx', type);
  if (clip.effects?.some((e) => e.type === type)) { s.toast(tx('Этот эффект уже есть на клипе')); return true; }
  const def = EFFECTS.find((x) => x.type === type);
  s.commit((p) => updateClip(p, clip.id, { effects: [...(clip.effects ?? []), { type, amount: def?.toggle ? 1 : 0.6 }] }));
  if (name) s.toast(tx('Эффект «{0}» добавлен', name), 'ok');
  return true;
}

/** Поставить фильтр (пресет цвета) на клип. */
export function setFilterOn(clipId: string, preset: string, name?: string): boolean {
  const s = getState();
  const clip = visualClip(clipId);
  if (!clip) { s.toast(tx('Фильтр ставится на видео или фото')); return false; }
  s.commit((p) => updateClip(p, clip.id, { color: { ...clip.color, preset, presetAmount: clip.color.preset === preset ? clip.color.presetAmount : 1 } }));
  if (preset !== 'none') noteUsed('filter', preset);
  if (name) s.toast(tx('Фильтр «{0}» поставлен', name), 'ok');
  return true;
}

/** Куда встанет переход: выбранный стык, выделенный клип основной дорожки или стык, ближайший к времени `at`
 *  (по умолчанию — к розовой линии времени). auto — стык выбран сам, по близости. */
export function transitionTarget(at?: number): { id: string | null; auto: boolean } {
  const s = getState();
  const main = mainTrack(s.project);
  if (at === undefined) {
    if (s.junction) return { id: s.junction, auto: false };
    if (s.selection.length === 1) {
      const i = main.clips.findIndex((c) => c.id === s.selection[0]);
      if (i >= 0 && i < main.clips.length - 1) return { id: s.selection[0], auto: false };
    }
  }
  const t = at ?? s.playhead;
  let id: string | null = null;
  let best = Infinity;
  for (const c of main.clips.slice(0, -1)) {
    const d = Math.abs(clipEnd(c) - t);
    if (d < best) { best = d; id = c.id; }
  }
  return { id, auto: true };
}

/** Поставить переход на стык (см. transitionTarget); длительность — как у прежнего перехода на этом стыке. */
export function applyTransition(type: TransitionType, at?: number, name?: string): boolean {
  const s = getState();
  const { id } = transitionTarget(at);
  if (!id) { s.toast(tx('Переход ставится между двумя клипами — добавь на основную дорожку ещё одно видео или фото')); return false; }
  const cur = (findClip(s.project, id)?.clip as MediaClip | undefined)?.transitionOut;
  s.commit((p) => setTransition(p, id, { type, duration: cur?.duration ?? 0.5 }));
  s.select([], id);
  noteUsed('tr', type);
  if (name) s.toast(tx('Переход «{0}» поставлен', name), 'ok');
  return true;
}

// ---------- синхронизация камер по звуку ----------
/**
 * Выделенные клипы со звуком (два ракурса, отдельный диктофон…) встают так, чтобы их звук совпал.
 * Опора — клип основной дорожки (или первый выделенный); двигаются клипы наложения и звука.
 */
export async function syncByAudio(): Promise<number> {
  const s = getState();
  const p = s.project;
  const picked = s.selection
    .map((id) => findClip(p, id))
    .filter((f): f is NonNullable<ReturnType<typeof findClip>> => !!f && f.clip.type === 'media')
    .map((f) => ({ track: f.track, clip: f.clip as MediaClip, asset: p.assets.find((a) => a.id === (f.clip as MediaClip).assetId) }))
    .filter((x): x is { track: typeof x.track; clip: MediaClip; asset: MediaAsset } => !!x.asset && x.asset.kind !== 'image' && x.asset.hasAudio);
  if (picked.length < 2) { s.toast(tx('Выдели два или больше клипа со звуком (Ctrl+щелчок) — например, два ракурса одной сцены')); return 0; }
  if (picked.some((x) => Math.abs(x.clip.speed - 1) > 1e-6 || x.clip.retime)) { s.toast(tx('Синхронизация по звуку — для клипов с обычной скоростью (1×), без реверса')); return 0; }
  const ref = picked.find((x) => x.track.kind === 'main') ?? picked[0];
  const others = picked.filter((x) => x !== ref);
  if (others.some((x) => x.track.kind === 'main')) { s.toast(tx('Двигаются только клипы наложения и звука: второй ракурс положи на дорожку над основной')); return 0; }
  const jobId = 'sync-audio';
  s.setJob({ id: jobId, label: tx('Сравниваю звук'), progress: 0.2, cancellable: false });
  const envs = new Map<string, Float32Array | null>();
  try {
    for (const x of picked) if (!envs.has(x.asset.path)) envs.set(x.asset.path, await api.audioEnvelope(x.asset.path));
  } finally {
    s.setJob(null, jobId);
  }
  const eRef = envs.get(ref.asset.path);
  if (!eRef) { s.toast(tx('Не получилось прочитать звук «{0}»', ref.asset.name), 'err'); return 0; }
  const moves: { id: string; start: number; in: number }[] = [];
  const failed: string[] = [];
  for (const x of others) {
    const e = envs.get(x.asset.path);
    const r = e ? findLag(eRef, e) : null;
    const pl = r && r.confidence >= SYNC_MIN_CONFIDENCE ? syncedPlacement(ref.clip, x.clip, r.lag) : null;
    if (pl) moves.push({ id: x.clip.id, ...pl });
    else failed.push(x.asset.name);
  }
  if (moves.length) {
    s.commit((p0) => moves.reduce((acc, m) => {
      const f = findClip(acc, m.id);
      if (!f || f.clip.type !== 'media') return acc;
      const c = f.clip as MediaClip;
      const trimmed = Math.abs(m.in - c.in) > 1e-6 ? updateClip(acc, m.id, { in: m.in }) : acc;
      return moveClipsBy(trimmed, [m.id], m.start - c.start);
    }, p0));
  }
  if (failed.length) s.toast(tx('Не нашёл общего звука: {0}. Проверь, что это запись той же сцены', failed.join(', ')), moves.length ? 'info' : 'err');
  if (moves.length) s.toast(tx('Синхронизировано по звуку: {0}', moves.length), 'ok');
  return moves.length;
}

// ---------- переезд из CapCut ----------
/** Открыть свой проект CapCut в Kadro: склейки, обрезка, скорость, громкость, видео поверх, музыка, надписи. */
export async function importCapcut(): Promise<boolean> {
  const s = getState();
  const r = await api.pickCapcut();
  if (!r) return false;
  if ('error' in r) { s.toast(r.error, 'err'); return false; }
  const { capcutToProject, draftFiles, parseDraft } = await import('../shared/capcut');
  const parsed = parseDraft(r.text);
  if ('error' in parsed) { s.toast(parsed.error, 'err'); return false; }
  const files = draftFiles(parsed.draft, r.dir);
  const jobId = `cc_${uidShort()}`;
  s.setJob({ id: jobId, label: tx('Открываю проект CapCut'), progress: 0.3, cancellable: false });
  let assets: MediaAsset[] = [];
  try { assets = files.length ? (await api.importMedia(files)).assets : []; } finally { getState().setJob(null, jobId); }
  const byPath = new Map(assets.map((a) => [a.path, a]));
  const conv = capcutToProject(parsed.draft, r.dir, r.name, (p) => byPath.get(p));
  const clips = conv.project.tracks.reduce((n, t) => n + t.clips.length, 0);
  if (!clips) { s.toast(tx('В проекте CapCut не нашлось клипов, которые можно открыть: {0}', conv.missing.length ? tx('файлы не найдены на диске') : tx('пустой проект')), 'err'); return false; }
  await replaceProject(conv.project);
  takeEarlyPatches(assets.map((a) => a.id));
  const notes = [tx('Проект CapCut открыт: клипов — {0}', clips)];
  if (conv.missing.length) notes.push(tx('не найдено файлов: {0}', conv.missing.length));
  if (conv.skipped) notes.push(tx('эффекты, фильтры и переходы CapCut ({0}) не переносятся — у Kadro свои', conv.skipped));
  getState().toast(notes.join('. '), conv.missing.length ? 'info' : 'ok');
  api.track('capcut/import');
  return true;
}

// ---------- подкаст: камера на говорящего ----------
/**
 * После синхронизации по звуку: ракурсы на дорожках наложений показываются, только когда их человек говорит.
 * Основная дорожка — общий план (говорят вместе или молчат). Звук ракурсов уходит на свои дорожки целиком,
 * чтобы не прерывался на склейках. Ракурсы — выделенные клипы или все видео поверх клипа основной дорожки под курсором.
 */
export async function autoSwitchCameras(): Promise<number> {
  const s = getState();
  const p = s.project;
  type Angle = { clip: MediaClip; asset: MediaAsset; main: boolean };
  const asAngle = (id: string): Angle | null => {
    const f = findClip(p, id);
    if (!f || f.clip.type !== 'media') return null;
    const a = p.assets.find((x) => x.id === (f.clip as MediaClip).assetId);
    return a && a.kind === 'video' && a.hasVideo && a.hasAudio ? { clip: f.clip as MediaClip, asset: a, main: f.track.kind === 'main' } : null;
  };
  let angles = s.selection.map(asAngle).filter((x): x is Angle => !!x);
  if (angles.length < 2) {
    // ничего не выделено: клип основной дорожки под курсором и всё видео поверх него
    const t = s.playhead;
    const base = mainTrack(p).clips.find((c) => c.type === 'media' && c.start <= t && clipEnd(c) > t);
    if (base) {
      const over = p.tracks.filter((tr) => tr.kind === 'video' && !tr.hidden).flatMap((tr) => tr.clips)
        .filter((c) => c.type === 'media' && c.start < clipEnd(base) && clipEnd(c) > base.start);
      angles = [base, ...over].map((c) => asAngle(c.id)).filter((x): x is Angle => !!x);
    }
  }
  const main = angles.find((x) => x.main);
  const others = angles.filter((x) => !x.main);
  if (!main || !others.length) { s.toast(tx('Нужны два ракурса со звуком: общий план — на основной дорожке, остальные — поверх (сначала «Синхронизировать по звуку»)')); return 0; }
  if (angles.some((x) => Math.abs(x.clip.speed - 1) > 1e-6 || x.clip.retime)) { s.toast(tx('Переключение камер — для клипов с обычной скоростью (1×)')); return 0; }
  // общий отрезок, где есть все ракурсы
  const T0 = Math.max(...angles.map((x) => x.clip.start));
  const T1 = Math.min(...angles.map((x) => clipEnd(x.clip)));
  if (T1 - T0 < 4) { s.toast(tx('Ракурсы почти не идут вместе — сначала «Синхронизировать по звуку»')); return 0; }
  const jobId = 'multicam';
  s.setJob({ id: jobId, label: tx('Слушаю, кто говорит'), progress: 0.2, cancellable: false });
  const lv = new Map<string, number[] | null>();
  try {
    for (const x of [main, ...others]) if (!lv.has(x.asset.path)) lv.set(x.asset.path, await api.audioLevels(x.asset.path));
  } finally { s.setJob(null, jobId); }
  const { SWITCH_DEFAULTS, keepOnly, rangesOf, switchPlan } = await import('../shared/multicam');
  const step = SWITCH_DEFAULTS.step;
  const n = Math.floor((T1 - T0) / step);
  const levels: number[][] = [];
  for (const x of [main, ...others]) {
    const l = lv.get(x.asset.path);
    if (!l?.length) { s.toast(tx('Не получилось прочитать звук «{0}»', x.asset.name), 'err'); return 0; }
    levels.push(Array.from({ length: n }, (_, i) => l[Math.min(l.length - 1, Math.max(0, Math.round((x.clip.in + (T0 + i * step - x.clip.start)) / step)))] ?? 0));
  }
  const shots = switchPlan(levels);
  if (shots.length < 2) { s.toast(tx('Не слышу смены говорящих — проверь, что у каждой камеры свой звук')); return 0; }
  // звук ракурсов — на свои дорожки целиком (иначе он прервётся там, где ракурс не виден)
  for (const x of others) if (!x.clip.muted && x.clip.volume > 0) await extractAudio(x.clip.id);
  getState().commit((q0) => {
    let q = q0;
    others.forEach((x, k) => {
      const c = findClip(q, x.clip.id)?.clip;
      if (!c) return;
      const keep: [number, number][] = [...rangesOf(shots, k + 1, T0)];
      if (c.start < T0) keep.push([c.start, T0]);
      if (clipEnd(c) > T1) keep.push([T1, clipEnd(c)]);
      q = keepOnly(q, c.id, keep);
    });
    return q;
  });
  const cuts = shots.length - 1;
  getState().toast(tx('Камеры переключаются по голосу: {0} склеек. Отменить — Ctrl+Z', cuts), 'ok');
  api.track('multicam');
  return cuts;
}

// ---------- обложка ----------
export interface CoverFrame { file: string; url: string; t: number; stats: FrameStats; img: HTMLImageElement }

/** Кадры-кандидаты для обложки: count моментов по всему ролику (основная дорожка, иначе всё видео), с оценкой. */
export async function coverFrames(count = 18): Promise<CoverFrame[]> {
  const p = getState().project;
  const total = projectDuration(p);
  if (total <= 0) return [];
  const visual = (c: Clip) => {
    if (c.type !== 'media') return null;
    const a = p.assets.find((x) => x.id === c.assetId);
    return a && (a.kind === 'video' || a.kind === 'image') && !a.missing ? a : null;
  };
  const main = mainTrack(p).clips.filter((c) => visual(c));
  const pool = main.length ? main : p.tracks.filter((t) => t.kind !== 'audio').flatMap((t) => t.clips).filter((c) => visual(c));
  const items: { path: string; t: number; at: number }[] = [];
  for (let k = 0; k < count; k++) {
    const at = ((k + 0.5) * total) / count;
    const c = pool.find((x) => at >= x.start && at < clipEnd(x)) as MediaClip | undefined;
    if (!c) continue;
    const a = visual(c)!;
    const t = a.kind === 'image' ? 0 : Math.max(0, Math.min(a.duration - 0.05, sourceTimeAt(c, at)));
    if (!items.some((x) => x.path === a.path && Math.abs(x.t - t) < 0.3)) items.push({ path: a.path, t, at });
  }
  const files = await api.grabFrames(items.map(({ path, t }) => ({ path, t })), 1280);
  const out: CoverFrame[] = [];
  const cv = document.createElement('canvas');
  for (let i = 0; i < items.length; i++) {
    const file = files[i];
    if (!file) continue;
    const url = api.mediaUrl(file);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    try { await img.decode(); } catch { continue; }
    cv.width = 160;
    cv.height = Math.max(1, Math.round((160 * img.naturalHeight) / Math.max(1, img.naturalWidth)));
    const ctx = cv.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    const d = ctx.getImageData(0, 0, cv.width, cv.height);
    out.push({ file, url, t: items[i].at, stats: frameStats(d.data, cv.width, cv.height), img });
  }
  return out;
}

/** Сохранить обложку PNG (окно «Сохранить как»). */
export async function saveCover(name: string, blob: Blob): Promise<string | null> {
  const file = await api.saveFrame(name, new Uint8Array(await blob.arrayBuffer()));
  if (file) getState().toast(tx('Обложка сохранена: {0}', file.split(/[\\/]/).pop() ?? file), 'ok');
  return file;
}

// ---------- запись экрана ----------
/** Готовую запись — в конец основной дорожки; камеру — кружком в углу поверх экрана, с тем же началом. */
export async function placeRecording(files: { screen: string | null; cam: string | null }): Promise<void> {
  const at = projectDuration(getState().project);
  const clipOf = (assetId: string) => getState().project.tracks.flatMap((t) => t.clips).find((c) => c.type === 'media' && c.assetId === assetId);
  let start = at;
  if (files.screen) {
    const [aid] = await importPaths([files.screen], { mode: 'main', at });
    const c = aid ? clipOf(aid) : undefined;
    if (c) start = c.start;
  }
  if (files.cam) {
    const [cid] = await importPaths([files.cam], { mode: files.screen ? 'overlay' : 'main', at: start });
    const c = cid ? clipOf(cid) : undefined;
    const a = cid ? getState().project.assets.find((x) => x.id === cid) : undefined;
    if (c && a && files.screen) {
      const { width, height } = getState().project.settings;
      const vertical = height > width;
      // кружок: диаметр — 90 % высоты кадра камеры; размер и место — по формату проекта
      const k = a.width && a.height ? a.height / a.width : 9 / 16;
      getState().commit((p) => updateClip(p, c.id, {
        transform: vertical ? { scale: 0.62, x: 0.24, y: 0.3, rotation: 0 } : { scale: 0.36, x: 0.36, y: 0.3, rotation: 0 },
        mask: { shape: 'circle', x: 0, y: 0, w: 0.9 * k, h: 0.9, rotation: 0, feather: 0.02, invert: false },
        muted: true,
      }));
    }
  }
  getState().toast(tx('Запись добавлена в проект'), 'ok');
}

// ---------- монтаж через текст ----------
const isCaptionTrack = (t: Project['tracks'][number]) => t.kind === 'text' && t.clips.length > 0 && t.clips.every((c) => c.type === 'text' && c.role === 'caption');

/** Расшифровка есть? Нет — распознаём речь; если субтитров в ролике не было, их дорожка прячется. */
export async function ensureTranscript(): Promise<boolean> {
  if (transcriptWords(getState().project).length) return true;
  const had = getState().project.tracks.some(isCaptionTrack);
  if (!(await makeCaptions('multi', false))) return false;
  if (!had) {
    getState().commit((p) => ({ ...p, tracks: p.tracks.map((t) => (isCaptionTrack(t) ? { ...t, hidden: true } : t)) }));
    getState().toast(tx('Речь распознана. Субтитры спрятаны — показать их можно глазом у дорожки «Субтитры»'), 'ok');
  }
  return true;
}

/** Вырезать из ролика слова расшифровки (номера по порядку). */
export function cutWords(indices: number[]): number {
  const s = getState();
  const words = transcriptWords(s.project);
  const ranges = cutRanges(words, indices);
  if (!ranges.length) return 0;
  const sec = cutLength(ranges);
  s.commit((p) => cutTimeline(p, ranges));
  s.toast(tx('Вырезано слов: {0} · ролик короче на {1} с', indices.length, sec.toFixed(1)), 'ok');
  return sec;
}

const mainMedia = () => mainTrack(getState().project).clips.filter((c): c is MediaClip => c.type === 'media');
const withAudio = (c: MediaClip) => !!getState().project.assets.find((a) => a.id === c.assetId)?.hasAudio;

const assetOf = (c: MediaClip) => getState().project.assets.find((a) => a.id === c.assetId);
/** Для команды про картинку: выделенные клипы, а если ничего не выделено — всё видео и фото основной дорожки. */
const cmdVideo = (withSound = false): MediaClip[] => {
  const sel = selectedVisualClips();
  if (sel.length) return sel;
  return mainMedia().filter((x) => withSound || assetOf(x)?.kind !== 'audio');
};

/** Выполнить команды словами («убери паузы, музыку тише»). Что сделано — подписи для подсказки. */
export async function runCommands(text: string, opts: { skip?: Command['kind'][] } = {}): Promise<{ done: string[]; unknown: string[] }> {
  const parsed = parseCommands(text);
  // из Telegram: без того, что требует человека у экрана (выделение, окна) — экспорт бот делает сам
  const cmds = parsed.cmds.filter((c) => !opts.skip?.includes(c.kind));
  const { unknown } = parsed;
  const done: string[] = [];
  const s = () => getState();
  // экспорт и обложка — после всего остального; цикл — перед ними (иначе вырезанные потом паузы сломают склейку)
  const last = (c: Command) => c.kind === 'export' || c.kind === 'cover' || c.kind === 'shorts';
  const ordered = [...cmds.filter((c) => !last(c) && c.kind !== 'loop'), ...cmds.filter((c) => c.kind === 'loop'), ...cmds.filter(last)];
  for (const c of ordered as Command[]) {
    switch (c.kind) {
      case 'pauses': {
        const ids = mainMedia().filter(withAudio).map((x) => x.id);
        if (!ids.length) { s().toast(tx('Паузы ищутся в видео со звуком на основной дорожке')); break; }
        for (const id of ids) await removePauses(id);
        done.push(tx('паузы вырезаны'));
        break;
      }
      case 'fillers': {
        if (!(await ensureTranscript())) break;
        const idx = fillerIndices(transcriptWords(s().project));
        if (idx.length) { cutWords(idx); done.push(tx('слова-паразиты убраны: {0}', idx.length)); } else done.push(tx('слов-паразитов нет'));
        break;
      }
      case 'captions': {
        if (s().project.tracks.some(isCaptionTrack)) s().commit((p) => ({ ...p, tracks: p.tracks.map((t) => (isCaptionTrack(t) ? { ...t, hidden: false } : t)) }));
        else if (!(await makeCaptions('multi', false))) break;
        // «субтитры как у Хормози» — сразу в этом стиле
        const blog = c.style ? BLOG_STYLES.find((b) => b.id === c.style) : undefined;
        if (blog) {
          const vertical = s().project.settings.height > s().project.settings.width;
          s().commit((p) => applyBlogStyle(p, blog, vertical));
          done.push(tx('субтитры «{0}»', blog.label));
        } else done.push(tx('субтитры'));
        break;
      }
      case 'noCaptions':
        s().commit((p) => ({ ...p, tracks: p.tracks.map((t) => (isCaptionTrack(t) ? { ...t, hidden: true } : t)) }));
        done.push(tx('субтитры спрятаны'));
        break;
      case 'pitch': {
        let n = 0;
        for (const x of cmdVideo()) {
          const a = assetOf(x);
          if (!a?.hasAudio) continue;
          await setVoiceEffect(x.id, x.voice?.enabled ? x.voice.effect ?? 'none' : 'none', { pitch: (x.voice?.enabled ? x.voice.pitch ?? 0 : 0) + c.semis });
          n++;
        }
        if (n) done.push(c.semis < 0 ? tx('голос ниже на {0}', -c.semis) : tx('голос выше на {0}', c.semis));
        break;
      }
      case 'music': case 'voice': {
        const k = c.factor;
        s().commit((p) => ({
          ...p,
          tracks: p.tracks.map((t) => ((c.kind === 'music' ? t.kind === 'audio' : t.kind === 'main')
            ? { ...t, clips: t.clips.map((x) => (x.type === 'media' ? { ...x, volume: Math.round(Math.min(2, Math.max(0, x.volume * k)) * 100) / 100 } : x)) }
            : t)),
        }));
        done.push(c.kind === 'music' ? (k < 1 ? tx('музыка тише') : tx('музыка громче')) : k < 1 ? tx('голос тише') : tx('голос громче'));
        break;
      }
      case 'cleanVoice': {
        for (const x of mainMedia().filter(withAudio)) await enhanceVoice(x.id);
        done.push(tx('чистый голос'));
        break;
      }
      case 'aspect':
        s().commit((p) => setSettings(p, { aspect: c.aspect, ...sizeFor(c.aspect, shortSideOf(p.settings)) }));
        done.push(tx('формат {0}', c.aspect));
        break;
      case 'speed': {
        const sel = s().selection.map((id) => findClip(s().project, id)?.clip).filter((x): x is MediaClip => x?.type === 'media');
        const targets = sel.length ? sel : mainMedia();
        s().commit((p) => targets.reduce((acc, x) => updateClip(acc, x.id, { speed: Math.round(Math.min(4, Math.max(0.25, x.speed * c.factor)) * 100) / 100 }), p));
        done.push(c.factor > 1 ? tx('ускорено в {0} раза', c.factor) : tx('замедлено в {0} раза', Math.round((1 / c.factor) * 10) / 10));
        break;
      }
      case 'removeBg': {
        const sel = selectedVisualClips()[0] ?? mainMedia()[0];
        if (sel && (await removeBackground(sel.id))) done.push(tx('фон убран'));
        break;
      }
      case 'export': s().setExportOpen(true); done.push(tx('экспорт')); break;
      case 'cover': s().setCoverOpen(true); done.push(tx('обложка')); break;
      case 'autoZoom': if (await autoZoomWords('mid')) done.push(tx('автозум')); break;
      case 'noAutoZoom': removeAutoZoom(); done.push(tx('автозум убран')); break;
      case 'hideFaces': {
        const sel = selectedVisualClips();
        const targets = sel.length ? sel : mainMedia().filter((x) => s().project.assets.find((a) => a.id === x.assetId)?.kind !== 'audio');
        let n = 0;
        for (const x of targets) n += await hideFaces(x.id, true);
        done.push(n ? tx('лица скрыты: {0}', n) : tx('лиц не нашлось'));
        break;
      }
      case 'volume': {
        const v = Math.min(2, Math.max(0, c.percent / 100));
        s().commit((p) => ({
          ...p,
          tracks: p.tracks.map((t) => ((c.target === 'music' ? t.kind === 'audio' : t.kind === 'main')
            ? { ...t, clips: t.clips.map((x) => (x.type === 'media' ? { ...x, volume: v } : x)) }
            : t)),
        }));
        done.push(c.target === 'music' ? tx('музыка {0}%', c.percent) : tx('голос {0}%', c.percent));
        break;
      }
      case 'mute': {
        const targets = cmdVideo(true).filter(withAudio);
        s().commit((p) => targets.reduce((acc, x) => updateClip(acc, x.id, { muted: c.on }), p));
        done.push(c.on ? tx('звук выключен') : tx('звук включён'));
        break;
      }
      case 'stabilize': {
        const targets = cmdVideo().filter((x) => assetOf(x)?.kind === 'video');
        if (!targets.length) { s().toast(tx('Стабилизация — для видео: выдели клип или положи видео на основную дорожку')); break; }
        for (const x of targets) await stabilizeClip(x.id);
        done.push(tx('стабилизация'));
        break;
      }
      case 'enhance': {
        let n = 0;
        for (const x of cmdVideo()) if (await enhanceClip(x.id, 'fast')) n++;
        if (n) done.push(tx('качество улучшено'));
        break;
      }
      case 'filter': {
        const name = FILTER_PRESETS.find((f) => f.id === c.preset)?.label ?? c.preset;
        let n = 0;
        for (const x of cmdVideo()) if (setFilterOn(x.id, c.preset)) n++;
        if (n) done.push(c.preset === 'none' ? tx('фильтр убран') : tx('фильтр «{0}»', name));
        break;
      }
      case 'brightness': {
        const targets = cmdVideo();
        s().commit((p) => targets.reduce((acc, x) => updateClip(acc, x.id, { color: { ...x.color, brightness: Math.round(Math.min(1.6, Math.max(0.5, x.color.brightness * c.factor)) * 100) / 100 } }), p));
        if (targets.length) done.push(c.factor > 1 ? tx('светлее') : tx('темнее'));
        break;
      }
      case 'translate': {
        const caps = s().project.tracks.flatMap((t) => t.clips).filter((x): x is TextClip => x.type === 'text' && x.role === 'caption');
        const from = guessLang(caps.slice(0, 30).map((x) => x.text.split('\n')[0]).join(' '));
        const to = c.to ?? (from === 'en' ? 'ru' : 'en');
        if (to === from) { s().toast(tx('Субтитры уже на этом языке')); break; }
        if (await translateCaptions(from, to, 'replace')) done.push(tx('субтитры переведены'));
        break;
      }
      case 'retouch': {
        const x = cmdVideo()[0];
        if (x) { await retouchClip(x.id, 0.5, 0.15); done.push(tx('ретушь')); }
        break;
      }
      case 'reframe': {
        const x = cmdVideo().find((v) => assetOf(v)?.kind === 'video');
        if (x) { await autoReframe(x.id); done.push(tx('автокадрирование')); }
        break;
      }
      case 'beats': {
        // ритм у музыки ещё не искали — сначала найдём
        await alignToBeats();
        break;
      }
      case 'beatPunch': if (await beatPunch()) done.push(tx('удар в ритм')); break;
      case 'freeze': await freezeFrame(); done.push(tx('стоп-кадр')); break;
      case 'split': splitAtPlayhead(); done.push(tx('разрезано')); break;
      case 'delete':
        if (!s().selection.length) { s().toast(tx('Сначала выдели клип, который убрать')); break; }
        deleteSelection();
        done.push(tx('клип удалён'));
        break;
      case 'shorts': s().setShortsOpen(true); done.push(tx('шортсы')); break;
      case 'loop': if (loopVideo()) done.push(tx('ролик зациклен')); break;
      case 'tension': if (await applyMeme('tension')) done.push(tx('напряжение')); break;
      case 'blocks': {
        const vids = cmdVideo().filter((v) => assetOf(v)?.kind === 'video');
        if (!c.on) { let n = 0; for (const x of vids) if (x.blocks?.enabled) { disableBlockWorld(x.id); n++; } if (n) done.push(tx('блоки убраны')); break; }
        let n = 0;
        for (const x of vids) if (await blockWorldClip(x.id, 'medium')) n++;
        if (n) done.push(tx('мир из блоков'));
        break;
      }
      case 'undo': s().undo(); break;
      case 'redo': s().redo(); break;
      case 'help':
        s().toast(tx('Умею: {0}. Весь список — «Что умеет» под строкой команды', COMMAND_CHIPS.map((x) => `«${x}»`).join(', ')));
        break;
    }
  }
  if (done.length) s().toast(tx('Сделано: {0}', done.join(', ')), 'ok');
  if (unknown.length) s().toast(tx('Не понял: «{0}». Примеры — под строкой команды, весь список — «Что умеет»', unknown.join('», «')));
  return { done, unknown };
}

// ---------- автозум на важных словах ----------
/** Наезды камеры на ключевых словах (по субтитрам; нет субтитров — сначала распознаём речь). */
export async function autoZoomWords(strength: ZoomStrength = 'mid'): Promise<number> {
  if (!(await ensureTranscript())) return 0;
  const z = ZOOM[strength];
  const moments = zoomMoments(transcriptWords(getState().project), z.gap);
  if (!moments.length) { getState().toast(tx('Не нашёл слов для наезда — в ролике мало речи')); return 0; }
  let count = 0;
  getState().commit((p) => { const r = applyAutoZoom(p, moments, z.to); count = r.count; return r.project; });
  if (count) getState().toast(tx('Автозум: наездов {0}. Убрать — «Убрать автозум» или Ctrl+Z', count), 'ok');
  else getState().toast(tx('Слова есть, но наезды не встали: на основной дорожке нет видео в эти моменты'));
  return count;
}

export function removeAutoZoom(): void {
  getState().commit((p) => clearAutoZoom(p));
}

// ---------- скрыть лица и номера ----------
const STILL_HOLD = 1e6; // у фото область видна всё время

function blurInput(c: MediaClip, a: MediaAsset): { path: string; off: number } {
  const vs = videoSource(c);
  return vs ? { path: vs.path, off: vs.offset } : { path: a.path, off: 0 };
}

/** Найти все лица в клипе и скрыть их (прежние области лиц заменяются, обведённые предметы остаются). */
export async function hideFaces(clipId: string, quiet = false): Promise<number> {
  const m = mediaClip(clipId);
  if (!m || gifBlocked(m.p, m.clip, tx('Скрыть лица'))) return 0;
  const a = m.p.assets.find((x) => x.id === m.clip.assetId);
  if (!a || a.kind === 'audio') return 0;
  const image = a.kind === 'image';
  const src = image ? { path: a.path, off: 0 } : blurInput(m.clip, a);
  const r = await runJob(tx('Ищу лица'), {
    kind: 'faces', jobId: `fc_${uidShort()}`, path: src.path, image,
    in: image ? 0 : m.clip.in - src.off, out: image ? 1 : m.clip.out - src.off, width: a.width, height: a.height,
  }, clipId);
  if (!r.ok || r.output?.kind !== 'faces') { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', r.error), 'err'); return 0; }
  const frames = r.output.frames.map((f) => ({ ...f, t: image ? 0 : Math.round((f.t + src.off) * 1000) / 1000 }));
  const dt = frames.length > 1 ? frames[1].t - frames[0].t : 0.125;
  const tracks = linkTracks(frames, { maxGap: Math.max(0.8, dt * 2.5) });
  if (!tracks.length) { if (!quiet) getState().toast(tx('Лиц в клипе не нашлось')); return 0; }
  const regions = tracks.map((b) => {
    const reg = newRegion(`bf_${uidShort()}`, 'face', b.map(padFace));
    reg.hold = image ? STILL_HOLD : Math.round(Math.max(BLUR_HOLD, dt * 1.3) * 1000) / 1000;
    return reg;
  });
  getState().commit((p) => {
    const c = findClip(p, clipId)?.clip;
    if (!c || c.type !== 'media') return p;
    return updateClip(p, clipId, { blurs: [...(c.blurs ?? []).filter((x) => x.kind !== 'face'), ...regions] });
  });
  if (!quiet) getState().toast(tx('Скрыто лиц: {0}. Вид и силу — во вкладке «Скрыть»', regions.length), 'ok');
  return regions.length;
}

/** Скрыть обведённый предмет (номер, логотип): box — доли кадра исходника в момент бегунка; дальше следит трекер. */
export async function hideObject(clipId: string, box: { x: number; y: number; w: number; h: number }): Promise<boolean> {
  const m = mediaClip(clipId);
  if (!m || gifBlocked(m.p, m.clip, tx('Скрыть предмет'))) return false;
  const a = m.p.assets.find((x) => x.id === m.clip.assetId);
  if (!a || a.kind === 'audio') return false;
  const b = { x: Math.min(1, Math.max(0, box.x)), y: Math.min(1, Math.max(0, box.y)), w: Math.min(1, Math.max(0.01, box.w)), h: Math.min(1, Math.max(0.01, box.h)) };
  const add = (reg: BlurRegion) => getState().commit((p) => {
    const c = findClip(p, clipId)?.clip;
    return c && c.type === 'media' ? updateClip(p, clipId, { blurs: [...(c.blurs ?? []), reg] }) : p;
  });
  if (a.kind === 'image') {
    const reg = newRegion(`bo_${uidShort()}`, 'object', [{ t: 0, ...b }]);
    reg.hold = STILL_HOLD;
    add(reg);
    getState().toast(tx('Предмет скрыт'), 'ok');
    return true;
  }
  const c = m.clip;
  const at = Math.min(c.out - 0.05, Math.max(c.in, mediaKeyTime(c, getState().playhead)));
  const src = blurInput(c, a);
  const r = await runJob(tx('Слежу за предметом'), {
    kind: 'trackBox', jobId: `tb_${uidShort()}`, path: src.path, in: c.in - src.off, out: c.out - src.off, at: at - src.off, box: b, width: a.width, height: a.height,
  }, clipId);
  if (!r.ok || r.output?.kind !== 'trackBox') { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', r.error), 'err'); return false; }
  const boxes = r.output.boxes.map((x) => ({ ...x, t: Math.round((x.t + src.off) * 1000) / 1000 }));
  if (!boxes.length) boxes.push({ t: at, ...b });
  const reg = newRegion(`bo_${uidShort()}`, 'object', boxes);
  reg.hold = 0.15;
  add(reg);
  const [t0, t1] = regionSpan(reg);
  const whole = t0 <= c.in + 0.25 && t1 >= c.out - 0.25;
  getState().toast(whole ? tx('Предмет скрыт на весь клип — Kadro следит за ним')
    : tx('Предмет скрыт на {0} с — дальше Kadro его потерял. Обведи его ещё раз там, где он снова виден', Math.round((t1 - t0) * 10) / 10), whole ? 'ok' : undefined);
  return true;
}

export function updateBlur(clipId: string, regionId: string, patch: Partial<BlurRegion>, key?: string): void {
  getState().commit((p) => {
    const c = findClip(p, clipId)?.clip;
    if (!c || c.type !== 'media') return p;
    return updateClip(p, clipId, { blurs: (c.blurs ?? []).map((r) => (r.id === regionId ? { ...r, ...patch } : r)) });
  }, key);
}

/** Убрать одну область (или все — regionId не задан). */
export function removeBlur(clipId: string, regionId?: string): void {
  getState().commit((p) => {
    const c = findClip(p, clipId)?.clip;
    if (!c || c.type !== 'media') return p;
    const rest = regionId ? (c.blurs ?? []).filter((r) => r.id !== regionId) : [];
    return updateClip(p, clipId, { blurs: rest.length ? rest : undefined });
  });
}

// ---------- 3D-фото ----------
/** Оживить фото объёмом: карта глубины считается один раз (модель скачивается при первом разе), дальше — движение камеры. */
export async function make3dPhoto(clipId: string, motion: Photo3dMotion = 'dolly', amount = 0.6): Promise<boolean> {
  const m = mediaClip(clipId);
  if (!m) return false;
  const a = m.p.assets.find((x) => x.id === m.clip.assetId);
  if (!a || a.kind !== 'image') { getState().toast(tx('3D-фото работает с фотографиями')); return false; }
  if (m.clip.photo3d?.depth) {
    getState().commit((p) => updateClip(p, clipId, { photo3d: { ...m.clip.photo3d!, motion, amount } }));
    return true;
  }
  const r = await runJob(tx('3D-фото'), { kind: 'depth', jobId: `dp_${uidShort()}`, path: a.path, width: a.width, height: a.height }, clipId);
  if (!r.ok || r.output?.kind !== 'depth') { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', r.error), 'err'); return false; }
  const out = r.output;
  getState().commit((p) => updateClip(p, clipId, { photo3d: { depth: out.path, w: out.w, h: out.h, motion, amount } }));
  getState().toast(tx('Фото ожило: ближнее движется сильнее дальнего. Включи воспроизведение'), 'ok');
  return true;
}
export function set3dPhoto(clipId: string, patch: Partial<Photo3d> | null, key?: string): void {
  getState().commit((p) => {
    const c = findClip(p, clipId)?.clip;
    if (!c || c.type !== 'media' || !c.photo3d) return p;
    return updateClip(p, clipId, { photo3d: patch ? { ...c.photo3d, ...patch } : undefined });
  }, key);
}

// ---------- текст и стикер за объектом ----------
/**
 * Привязать клип (текст, стикер, видео поверх) к объекту: box — рамка объекта на холсте (доли) в момент бегунка,
 * underId — видео, в котором объект. Трекер ведёт объект, клип получает ключи положения (и размера).
 */
export async function followObject(followerId: string, underId: string, box: { x: number; y: number; w: number; h: number }, withScale: boolean): Promise<boolean> {
  const s = getState();
  const p = s.project;
  const fol = findClip(p, followerId)?.clip;
  const under = findClip(p, underId)?.clip;
  if (!fol || !under || under.type !== 'media') return false;
  const a = p.assets.find((x) => x.id === under.assetId);
  if (!a || a.kind !== 'video') { s.toast(tx('Объект нужно обвести на видео')); return false; }
  const { width: W, height: H } = p.settings;
  const T0 = s.playhead;
  const src = canvasToSource(under, a, W, H, T0, box);
  const sb = { x: Math.min(1, Math.max(0, src.x)), y: Math.min(1, Math.max(0, src.y)), w: Math.min(1, Math.max(0.01, src.w)), h: Math.min(1, Math.max(0.01, src.h)) };
  const vin = blurInput(under, a);
  const at = Math.min(under.out - 0.05, Math.max(under.in, mediaKeyTime(under, T0)));
  // следить нужно только там, где клип и видео идут вместе
  const from = Math.max(under.in, mediaKeyTime(under, fol.start)), to = Math.min(under.out, mediaKeyTime(under, clipEnd(fol)));
  const r = await runJob(tx('Слежу за объектом'), {
    kind: 'trackBox', jobId: `tb_${uidShort()}`, path: vin.path, in: Math.min(from, at) - vin.off, out: Math.max(to, at + 0.05) - vin.off, at: at - vin.off, box: sb, width: a.width, height: a.height,
  }, followerId);
  if (!r.ok || r.output?.kind !== 'trackBox') { if (r.error !== tx('Отменено')) getState().toast(tx('Не получилось: {0}', r.error), 'err'); return false; }
  const boxes = r.output.boxes.map((x) => ({ ...x, t: x.t + vin.off }));
  if (boxes.length < 2) { getState().toast(tx('Не получилось проследить объект — обведи его там, где он хорошо виден')); return false; }
  const cur = findClip(getState().project, followerId)?.clip;
  if (!cur) return false;
  const keys = followKeys(cur, objectPath(under, a, boxes, W, H), T0, withScale);
  getState().commit((q) => updateClip(q, followerId, {
    keyframes: { ...cur.keyframes, ...keys, ...(withScale ? {} : { scale: cur.follow?.scale ? undefined : cur.keyframes?.scale }) },
    follow: { target: underId, scale: withScale },
  } as Partial<Clip>));
  const span = boxes[boxes.length - 1].t - boxes[0].t;
  getState().toast(tx('Едет за объектом: {0} с. Отвязать — «Отвязать» или Ctrl+Z', Math.round(span * 10) / 10), 'ok');
  return true;
}

/** Отвязать: убрать ключи положения (и размера), которые поставило слежение. */
export function unfollow(clipId: string): void {
  getState().commit((p) => {
    const c = findClip(p, clipId)?.clip;
    if (!c || !c.follow) return p;
    const k = { ...c.keyframes };
    delete k.x; delete k.y;
    if (c.follow.scale) delete k.scale;
    return updateClip(p, clipId, { keyframes: k, follow: undefined } as Partial<Clip>);
  });
}

// ---------- корректирующий слой ----------
/** Корректирующий слой с бегунка: на длину клипа под ним (или 5 с), выделяется — дальше цвет, фильтр, эффекты. */
export function addAdjustmentLayer(): string | null {
  const s = getState();
  const p = s.project;
  const at = Math.max(0, s.playhead);
  const under = mainTrack(p).clips.find((c) => at >= c.start - 1e-6 && at < clipEnd(c) - 1e-6);
  const dur = under ? Math.max(0.5, clipEnd(under) - at) : 5;
  let id: string | null = null;
  s.commit((q) => { const r = addAdjustLayer(q, uid('adj'), at, dur); id = r.clipId; return r.project; });
  if (id) {
    getState().select([id]);
    getState().toast(tx('Корректирующий слой: фильтр, цвет и эффекты на нём меняют всё, что под ним. Прозрачность — сила'), 'ok');
  }
  return id;
}

// ---------- живые фоны ----------
/**
 * Живой фон из «Шаблонов» → «Фоны»: клип-основа (чёрная картинка) с шейдером фона, на BG_DURATION секунд.
 * Пустой проект — с начала; иначе — к курсору на основную дорожку. Поверх кладётся видео, текст или озвучка.
 */
export async function addBackground(id: string): Promise<string | null> {
  const b = bgPreset(id);
  if (!b) return null;
  if (b.reward && rewardGate()) return null;
  api.track(`bg/${id}`);
  const demo = await loadDemoFiles();
  if (!demo.bgBase) { getState().toast(tx('Файл для фонов не найден — переустанови Kadro'), 'err'); return null; }
  const byPath = await assetsForPaths([demo.bgBase]);
  const asset = byPath.get(demo.bgBase);
  if (!asset) return null;
  const s = getState();
  const empty = projectDuration(s.project) === 0;
  const at = empty ? 0 : s.playhead;
  let clipId: string | null = null;
  s.commit((p) => {
    const r = addToMain(p, asset.id, at);
    clipId = r.clipId;
    return edit(r.project, (d) => {
      for (const t of d.tracks) for (const c of t.clips) {
        if (c.id !== r.clipId || c.type !== 'media') continue;
        c.in = 0;
        c.out = BG_DURATION;
        c.fit = 'cover';
        c.effects = [{ ...b.effect, params: { ...(b.effect.params ?? {}) } }];
      }
      layoutMain(d);
    });
  });
  if (clipId) {
    s.select([clipId]);
    s.revealClip(clipId);
    s.toast(tx('Фон «{0}» на {1} с. Поверх положи видео, текст или озвучку; длину меняй за край клипа, цвет и скорость — во вкладке «Эффекты».', b.label, BG_DURATION), 'ok');
  }
  return clipId;
}

// ---------- тематический текст ----------
/** Тематическая надпись у курсора: стиль, анимация, место; сразу выделена — текст можно менять справа. */
export function addTextTheme(id: string): string | null {
  const t = TEXT_THEMES.find((x) => x.id === id);
  if (!t) return null;
  if (t.reward && rewardGate()) return null;
  api.track(`theme/${id}`);
  const s = getState();
  let clipId = '';
  s.commit((p) => {
    const r = addText(p, s.playhead, t.text, t.style);
    clipId = r.clipId;
    return updateClip(r.project, r.clipId, { duration: TEXT_THEME_DUR, anim: structuredClone(t.anim), ...(t.y !== undefined ? { y: t.y } : {}) });
  });
  if (clipId) {
    s.select([clipId]);
    setTimeout(() => window.dispatchEvent(new Event('kadro:edit-text')), 30);
  }
  return clipId || null;
}

// ---------- «Набор создателя» ----------
/** Набор ещё закрыт: подсказать, как открыть, и показать раздел «Друзья» в настройках. true — закрыт. */
export function rewardGate(): boolean {
  const s = getState();
  if (rewardsOpen(s.rewards)) return false;
  s.toast(tx('Это из «Набора создателя». Он откроется за концовку «Сделано в Kadro» в экспорте или за приглашение друга — подробности в настройках, раздел «Друзья».'), 'info');
  openFriends();
  return true;
}
/** Настройки → «Друзья и награды». */
export function openFriends(): void {
  getState().setSettingsOpen(true);
  setTimeout(() => document.getElementById('friends-sec')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 120);
}

// ---------- крутящееся лого Kadro ----------
/** Лого Kadro крутится поверх видео: в правом верхнем углу у курсора, 3 секунды (анимация по кругу), растягивается за край. */
export async function addLogoSpin(): Promise<string | null> {
  const demo = await loadDemoFiles();
  if (!demo.logoSpin) { getState().toast(tx('Файл лого не найден — переустанови Kadro'), 'err'); return null; }
  const byPath = await assetsForPaths([demo.logoSpin]);
  const asset = byPath.get(demo.logoSpin);
  if (!asset) return null;
  const s = getState();
  if (!asset.loop) s.commit((p) => updateAsset(p, asset.id, { loop: true }));
  const id = addAssetToTimeline(asset.id, 'overlay', s.playhead);
  if (!id) return null;
  const vertical = s.project.settings.height > s.project.settings.width;
  getState().commit((p) => updateClip(p, id, { in: 0, out: 3, fit: 'contain', transform: { ...DEFAULT_TRANSFORM, scale: vertical ? 0.24 : 0.16, x: vertical ? 0.33 : 0.4, y: vertical ? -0.38 : -0.36 } } as Partial<MediaClip>));
  api.track('sticker');
  return id;
}
