// Состояние редактора: проект, история (отмена/повтор), выделение, плейхед, задачи ИИ, уведомления.
import { shareEqual } from '../shared/share';
import { editingBudget, perfMode, type EditingBudget, type EditingHardware, type PerfMode } from '../shared/performance';
import type { LightCopyPref } from '../shared/lightCopy';
import { tx } from '../shared/i18n';
import type { UiMode } from '../shared/uiMode';
import { create } from 'zustand';
import { newProject } from '../shared/defaults';
import type { DemoFiles, KadroApi, ThemePref } from '../shared/ipc';
import type { Platform } from '../shared/safezones';
import { projectDuration } from '../shared/timeline';
import type { AspectKey, MediaAsset, Model3D, Project } from '../shared/types';
import type { AutoStyle } from '../shared/autoEdit';
import type { PersonalStyle } from '../shared/personalStyle';
import type { DirectorOptions } from '../shared/director';
import { normalizeAppearance, type Appearance } from '../shared/appearance';
import type { CustomStatus } from '../shared/ipc';

export const api: KadroApi = (window as unknown as { kadro: KadroApi }).kadro;

export type LeftTab = import('../shared/workspace').WorkspaceTab;
export type AudioPlace = 'start' | 'cursor' | 'list';
export type PreviewQuality = import('../shared/performance').PreviewQuality;

export interface Job { id: string; label: string; progress: number; stage?: string; clipId?: string; cancellable: boolean }
export interface Toast { id: number; text: string; kind: 'info' | 'ok' | 'err' }
/** Настройки авто-ролика (что выбрал человек). */
export interface AutoParams extends DirectorOptions {
  personal?: PersonalStyle;
  files: string[];                 // видео и фото по порядку
  music: string | null;            // путь к музыке
  style: AutoStyle;
  aspect: AspectKey;
  length: number | 'auto' | 'full' | 'song';
  title: string;
  videoSound: 'off' | 'quiet' | 'on';
  /** длинный ролик начинается с лучшего момента */
  hook?: boolean;
}
/** Окно «Авто-ролик»: заранее выбранные файлы; fresh — собрать новым проектом (с главного экрана). */
export interface AutoOpen { files: string[]; music?: string | null; fresh: boolean; /** заранее выбранная длина (например, «вся песня» из «Под бит») */ length?: AutoParams['length'] }

interface State {
  project: Project;
  projectPath: string | null;
  savedAt: number | null;
  dirty: boolean;
  past: Project[];
  future: Project[];
  lastKey: string | null;
  lastAt: number;
  selection: string[];
  junction: string | null; // клип основной дорожки, после которого выбран стык (для переходов)
  playhead: number;
  playing: boolean;
  /** скорость J/K/L: 1 — обычная, 2/4/8 — быстрее вперёд, −1/−2/−4/−8 — назад */
  playRate: number;
  /** скорость пуска пробелом / кнопкой (0.25…2): смотреть быстрые моменты медленно или длинные — быстрее */
  playSpeed: number;
  pxPerSec: number;
  leftTab: LeftTab;
  jobs: Record<string, Job>;
  toasts: Toast[];
  exportOpen: boolean;
  tlHeight: number;
  /** простой режим (новичку — только главное) или «Про» (все инструменты) */
  uiMode: UiMode;
  setUiMode: (m: UiMode) => void;
  /** Боковые панели спрятаны — плеер шире (Ctrl+\\). */
  wide: boolean;
  /** Открыт поиск по всему (Ctrl+K). */
  searchOpen: boolean;
  /** Открыто окно «Обложка». */
  coverOpen: boolean;
  /** «Проверка охватов»: какой файл (null — выбрать), это ли экспорт текущего проекта, для какой площадки */
  reachOpen: { file: string | null; project: boolean; platform?: Platform } | null;
  /** «Опубликовать»: готовый файл (null — выбрать) */
  publishOpen: { file: string | null } | null;
  /** Открыто окно «Запись экрана». */
  screenRecOpen: boolean;
  /** Слева — «Монтаж текстом» вместо раздела. */
  textEditOpen: boolean;
  /** Идёт запись голоса: с какого места таймлайна и заглушён ли звук проекта. */
  recording: { startT: number; muted: boolean } | null;
  /** Открыт стартовый экран. */
  home: boolean;
  /** Демо-ролики и превью шаблонов из комплекта программы. */
  demo: DemoFiles | null;
  /** Выбранная тема и та, что сейчас на экране (для «как в Windows»). */
  themePref: ThemePref;
  /** Основной формат роликов (первый запуск) — подсвечен на главном экране, по умолчанию в авто-ролике и ролике по сценарию. */
  defaultFormat: AspectKey | null;
  setDefaultFormat: (a: AspectKey) => void;
  theme: 'dark' | 'light';
  /** Показывать в плеере, где интерфейс TikTok / Reels / Shorts закроет видео. */
  safeZone: Platform | null;
  /** Папку только что бросили в окно — открыть её в библиотеке. */
  libJump: string | null;
  /** Открыто окно настройки 3D-объекта (clipId — правим уже добавленный). */
  model3dEdit: { init: Model3D; clipId?: string } | null;
  /** Открыто окно «Авто-ролик». */
  autoOpen: AutoOpen | null;
  recutOpen: boolean;
  recutBridge?: boolean;
  /** Открыто окно «Ролик по сценарию». */
  scriptOpen: boolean;
  /** «Нарезать в шортсы»; 'game' — сразу режим «Игра» (виджет «Моменты из GTA 6 и других игр»). */
  shortsOpen: boolean | 'game';
  /** «Где пролистнут»: найденные места (null — не проверяли) */
  retention: import('../shared/retention').RetIssue[] | null;
  /** Окно «Сообщить об ошибке» (текст — заготовка, например сообщение с экрана сбоя). */
  bugOpen: { what: string } | null;
  pluginCatalogOpen: boolean;
  /** Скопированные параметры клипа (Ctrl+Shift+C) и окно вставки (Ctrl+Shift+V). */
  copiedAttrs: import('../shared/attrs').ClipAttrs | null;
  pasteOpen: boolean;
  /** Клип, для которого открыт «Ластик для хромакея». */
  chromaPaintClip: string | null;
  /** «Скрыть»: рамки областей на плеере (id клипа) и режим обводки предмета мышью. */
  blurShow: string | null;
  blurDraw: string | null;
  /** «Следовать за объектом»: обводка объекта для клипа followDraw.id (scale — менять размер вместе с объектом). */
  followDraw: { id: string; scale: boolean } | null;
  /** «Выделить объект»: навёл на видео — объект подсвечивается, кликнул — выбран. */
  objTool: boolean;
  setObjTool: (on: boolean) => void;
  setFollowDraw: (f: { id: string; scale: boolean } | null) => void;
  /** Окно «Повторить монтаж по ролику»: fresh — новым проектом; ref — сразу разобрать этот ролик. */
  refOpen: { fresh: boolean; ref?: string; files?: string[] } | null;
  keysOpen: boolean;
  /** Виджет «Нагрузка ПК» (процессор, память, видеокарта, температуры). */
  monOpen: boolean;
  /** «Набор создателя» (стикеры маскота, эксклюзивные фоны и надписи) и код приглашения. */
  rewards: import('../shared/rewards').Rewards | null;
  setRewards: (r: import('../shared/rewards').Rewards | null) => void;
  setMonOpen: (b: boolean) => void;
  /** Обновления Kadro (состояние из главного процесса). */
  update: import('../shared/update').UpdateState | null;
  /** обучение «Первый ролик за 3 шага» и был ли удачный экспорт, пока оно идёт */
  coach: import('../shared/coach').CoachState | null;
  coachExported: boolean;
  /** экскурсия по окну: какая остановка (null — не идёт) */
  tour: number | null;
  /** Последний собранный авто-ролик — для «Ещё вариант». */
  autoLast: AutoParams | null;
  /** Оформление (акцент, значок, размер интерфейса, своё оформление) и окно настроек. */
  appearance: Appearance;
  customStatus: CustomStatus | null;
  settingsOpen: boolean;
  /** Куда класть добавленную музыку: с начала ролика, к курсору или только в список. */
  audioPlace: AudioPlace;
  /** Показать клип на таймлайне: прокрутить к нему и подсветить (n — чтобы сработало повторно). */
  reveal: { id: string; n: number } | null;
  /** Качество превью в плеере: ниже — быстрее на слабом компьютере (на экспорт не влияет). */
  previewQuality: PreviewQuality;
  perfMode: PerfMode;
  editingHardware: EditingHardware | null;
  budget: EditingBudget;
  /** клавиши: как в Kadro и CapCut или как в Premiere Pro (Ctrl+K — разрезать, Ctrl+F — поиск) */
  keymap: 'kadro' | 'premiere';
  setKeymap: (k: 'kadro' | 'premiere') => void;
  lowEnd: boolean;
  setPerfMode: (m: PerfMode) => void;
  setEditingHardware: (hw: EditingHardware | null) => void;
  lightCopy: LightCopyPref;
  setLightCopy: (v: LightCopyPref) => Promise<void>;
  /** Открыт просмотр файла — «Взять кусок» (in/out исходника). */
  sourceView: string | null;

  commit: (fn: (p: Project) => Project, key?: string) => void;
  replace: (p: Project, path?: string | null) => void;
  patchAsset: (id: string, patch: Partial<MediaAsset>) => void;
  undo: () => void;
  redo: () => void;
  /** Перейти к любому шагу истории: i — номер состояния в [...past, project, ...future]. */
  jumpHistory: (i: number) => void;
  historyOpen: boolean;
  setHistoryOpen: (b: boolean) => void;
  versionsOpen: boolean;
  setVersionsOpen: (b: boolean) => void;
  select: (ids: string[], junction?: string | null) => void;
  setPlayhead: (t: number) => void;
  setPlaying: (b: boolean) => void;
  setPlayRate: (r: number) => void;
  setPlaySpeed: (r: number) => void;
  setZoom: (pps: number) => void;
  setLeftTab: (t: LeftTab) => void;
  toast: (text: string, kind?: Toast['kind']) => void;
  setJob: (job: Job | null, id?: string) => void;
  setExportOpen: (b: boolean) => void;
  markSaved: (path: string) => void;
  setTlHeight: (h: number) => void;
  setWide: (b: boolean) => void;
  setSearchOpen: (b: boolean) => void;
  setCoverOpen: (b: boolean) => void;
  setReachOpen: (r: State['reachOpen']) => void;
  setPublishOpen: (r: State['publishOpen']) => void;
  setScreenRecOpen: (b: boolean) => void;
  setTextEditOpen: (b: boolean) => void;
  setBlurShow: (id: string | null) => void;
  setBlurDraw: (id: string | null) => void;
  setRecording: (r: { startT: number; muted: boolean } | null) => void;
  setHome: (b: boolean) => void;
  setDemo: (d: DemoFiles) => void;
  setThemePref: (t: ThemePref) => void;
  setTheme: (t: 'dark' | 'light') => void;
  setSafeZone: (z: Platform | null) => void;
  setLibJump: (p: string | null) => void;
  setModel3dEdit: (e: { init: Model3D; clipId?: string } | null) => void;
  setAutoOpen: (o: AutoOpen | null) => void;
  setRecutOpen: (open: boolean, bridge?: boolean) => void;
  setScriptOpen: (b: boolean) => void;
  setShortsOpen: (b: boolean | 'game') => void;
  setRetention: (r: import('../shared/retention').RetIssue[] | null) => void;
  setBugOpen: (b: { what: string } | null) => void;
  setPluginCatalogOpen: (b: boolean) => void;
  setCopiedAttrs: (a: import('../shared/attrs').ClipAttrs | null) => void;
  setPasteOpen: (b: boolean) => void;
  setChromaPaintClip: (id: string | null) => void;
  setRefOpen: (o: { fresh: boolean; ref?: string; files?: string[] } | null) => void;
  setKeysOpen: (b: boolean) => void;
  setUpdate: (u: import('../shared/update').UpdateState | null) => void;
  setCoach: (c: import('../shared/coach').CoachState) => void;
  markExported: () => void;
  setTour: (n: number | null) => void;
  setAutoLast: (p: AutoParams | null) => void;
  setAppearance: (a: Appearance) => void;
  setCustomStatus: (s: CustomStatus | null) => void;
  setSettingsOpen: (b: boolean) => void;
  setAudioPlace: (p: AudioPlace) => void;
  revealClip: (id: string) => void;
  setPreviewQuality: (q: PreviewQuality) => void;
  setSourceView: (assetId: string | null) => void;
}

const HISTORY = 120;
// мелкие настройки вида (не проект) — в памяти окна; хранилище может быть недоступно — тогда просто по умолчанию
function readPref<T>(key: string, def: T): T {
  try { const v = localStorage.getItem(key); return v === null ? def : (JSON.parse(v) as T); } catch { return def; }
}
function writePref(key: string, v: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* не страшно */ }
}
let toastId = 1;
// обновления файла (миниатюры, волна, прокси) могут прийти раньше, чем файл попал в проект
const earlyPatches = new Map<string, Partial<MediaAsset>>();

/** Применить отложенные обновления к только что добавленным файлам. */
export function takeEarlyPatches(ids: string[]): void {
  for (const id of ids) {
    const patch = earlyPatches.get(id);
    if (!patch) continue;
    earlyPatches.delete(id);
    useStore.getState().patchAsset(id, patch);
  }
}

function performanceState(mode: PerfMode, editingHardware: EditingHardware | null) {
  const budget = editingBudget(mode, editingHardware);
  return { perfMode: mode, editingHardware, budget, lowEnd: budget.profile === 'eco' };
}

export const useStore = create<State>((set, get) => ({
  project: newProject(undefined, api.defaultFormat ?? '9:16'),
  projectPath: null,
  savedAt: null,
  dirty: false,
  past: [],
  future: [],
  historyOpen: false,
  versionsOpen: false,
  lastKey: null,
  lastAt: 0,
  selection: [],
  junction: null,
  playhead: 0,
  playing: false,
  playRate: 1,
  playSpeed: 1,
  pxPerSec: 60,
  leftTab: 'media',
  jobs: {},
  toasts: [],
  exportOpen: false,
  tlHeight: readPref<number>('kadro.tlHeight', 300),
  uiMode: readPref<UiMode>('kadro.uiMode', 'pro'),
  setUiMode: (uiMode) => { writePref('kadro.uiMode', uiMode); set({ uiMode }); },
  wide: readPref<boolean>('kadro.wide', false),
  searchOpen: false,
  coverOpen: false,
  reachOpen: null,
  publishOpen: null,
  screenRecOpen: false,
  textEditOpen: false,
  recording: null,
  home: false,
  demo: null,
  themePref: api?.initialTheme?.pref ?? 'dark',
  defaultFormat: api?.defaultFormat ?? null,
  theme: api?.initialTheme?.dark === false ? 'light' : 'dark',
  safeZone: readPref<Platform | null>('kadro.safeZone', null),
  libJump: null,
  model3dEdit: null,
  autoOpen: null,
  recutOpen: false,
  scriptOpen: false,
  shortsOpen: false,
  retention: null,
  bugOpen: null,
  pluginCatalogOpen: false,
  copiedAttrs: null,
  pasteOpen: false,
  chromaPaintClip: null,
  blurShow: null,
  blurDraw: null,
  followDraw: null,
  objTool: false,
  setObjTool: (objTool) => set(objTool ? { objTool, playing: false, blurDraw: null, followDraw: null } : { objTool }),
  setFollowDraw: (followDraw) => set({ followDraw, blurDraw: null }),
  refOpen: null,
  keysOpen: false,
  rewards: null,
  monOpen: (() => { try { return localStorage.getItem('kadro.mon') === '1'; } catch { return false; } })(),
  update: null,
  coach: api.coach ?? null,
  coachExported: false,
  tour: null,
  autoLast: null,
  appearance: normalizeAppearance(api?.initialAppearance),
  customStatus: null,
  settingsOpen: false,
  audioPlace: readPref<AudioPlace>('kadro.audioPlace', 'start'),
  reveal: null,
  previewQuality: readPref<PreviewQuality>('kadro.previewQuality', 'auto'),
  ...performanceState(perfMode(readPref('kadro.perfMode', 'auto')), null),
  lightCopy: api.initialLightCopy ?? 'auto',
  keymap: readPref<'kadro' | 'premiere'>('kadro.keymap', 'kadro'),
  setKeymap: (keymap) => { writePref('kadro.keymap', keymap); set({ keymap }); },
  sourceView: null,

  commit: (fn, key) => {
    const s = get();
    let next: Project;
    try {
      // неизменённые клипы, дорожки и файлы остаются теми же объектами — перерисовывается только то, что поменялось
      next = shareEqual(s.project, fn(s.project));
    } catch (e) {
      get().toast(e instanceof Error ? e.message : String(e), 'err');
      return;
    }
    if (next === s.project) return;
    const now = performance.now();
    // ползунки: серия правок с одним ключом в пределах секунды — одна запись в истории
    const coalesce = key && key === s.lastKey && now - s.lastAt < 1000;
    const past = coalesce ? s.past : [...s.past, s.project].slice(-HISTORY);
    const ids = new Set(next.tracks.flatMap((t) => t.clips.map((c) => c.id)));
    set({
      project: next, past, future: [], dirty: true, lastKey: key ?? null, lastAt: now,
      selection: s.selection.filter((id) => ids.has(id)),
      playhead: Math.min(s.playhead, Math.max(0, projectDuration(next))),
    });
  },
  replace: (p, path = null) => {
    set({ project: p, projectPath: path, past: [], future: [], dirty: false, selection: [], playhead: 0, playing: false, junction: null, retention: null, autoLast: null, recutOpen: false });
    takeEarlyPatches(p.assets.map((a) => a.id));
  },
  patchAsset: (id, patch) => set((s) => {
    if (!s.project.assets.some((a) => a.id === id)) {
      earlyPatches.set(id, { ...earlyPatches.get(id), ...patch });
      return {};
    }
    return {
    project: { ...s.project, assets: s.project.assets.map((a) => (a.id === id ? { ...a, ...patch } : a)) },
    past: s.past.map((p) => ({ ...p, assets: p.assets.map((a) => (a.id === id ? { ...a, ...patch } : a)) })),
    future: s.future.map((p) => ({ ...p, assets: p.assets.map((a) => (a.id === id ? { ...a, ...patch } : a)) })),
    };
  }),
  undo: () => {
    const s = get();
    if (!s.past.length) return;
    const prev = s.past[s.past.length - 1];
    set({ project: prev, past: s.past.slice(0, -1), future: [s.project, ...s.future], dirty: true, lastKey: null });
  },
  redo: () => {
    const s = get();
    if (!s.future.length) return;
    const next = s.future[0];
    set({ project: next, future: s.future.slice(1), past: [...s.past, s.project], dirty: true, lastKey: null });
  },
  jumpHistory: (i) => {
    const s = get();
    const all = [...s.past, s.project, ...s.future];
    if (i < 0 || i >= all.length || i === s.past.length) return;
    const project = all[i];
    const ids = new Set(project.tracks.flatMap((t) => t.clips.map((c) => c.id)));
    set({ project, past: all.slice(0, i), future: all.slice(i + 1), dirty: true, lastKey: null,
      selection: s.selection.filter((id) => ids.has(id)), playhead: Math.min(s.playhead, Math.max(0, projectDuration(project))) });
  },
  setHistoryOpen: (historyOpen) => set({ historyOpen }),
  setVersionsOpen: (versionsOpen) => set({ versionsOpen, historyOpen: false }),
  select: (ids, junction = null) => set({ selection: ids, junction }),
  setPlayhead: (t) => set({ playhead: Math.max(0, t) }),
  setPlaying: (b) => set((s) => (b ? { playing: true } : { playing: false, playRate: s.playSpeed })),
  setPlayRate: (r) => set({ playRate: r }),
  // во время обычного пуска скорость меняется сразу; во время J/K/L (перемотки) — со следующего пуска
  setPlaySpeed: (r) => set((s) => ({ playSpeed: r, ...(!s.playing || s.playRate === s.playSpeed ? { playRate: r } : {}) })),
  setZoom: (pps) => set({ pxPerSec: Math.min(800, Math.max(4, pps)) }),
  setLeftTab: (t) => set({ leftTab: t }),
  toast: (text, kind = 'info') => {
    const id = toastId++;
    set((s) => ({ toasts: [...s.toasts, { id, text, kind }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'err' ? 7000 : 3500);
  },
  setJob: (job, id) => set((s) => {
    const jobs = { ...s.jobs };
    if (job) jobs[job.id] = job;
    else if (id) delete jobs[id];
    return { jobs };
  }),
  setExportOpen: (b) => set({ exportOpen: b }),
  markSaved: (path) => set({ projectPath: path, dirty: false, savedAt: Date.now() }),
  setRecording: (r) => set({ recording: r }),
  setTlHeight: (h) => { const tlHeight = Math.min(560, Math.max(180, h)); writePref('kadro.tlHeight', tlHeight); set({ tlHeight }); },
  setWide: (wide) => { writePref('kadro.wide', wide); set({ wide }); },
  setSearchOpen: (searchOpen) => set({ searchOpen }),
  setCoverOpen: (coverOpen) => set({ coverOpen }),
  setReachOpen: (reachOpen) => set({ reachOpen }),
  setPublishOpen: (publishOpen) => set({ publishOpen }),
  setScreenRecOpen: (screenRecOpen) => set({ screenRecOpen }),
  setTextEditOpen: (textEditOpen) => set(textEditOpen ? { textEditOpen, wide: false } : { textEditOpen }),
  setHome: (b) => set(b ? { home: true, playing: false } : { home: false }),
  setDemo: (d) => set({ demo: d }),
  setThemePref: (t) => { api.setTheme(t); set({ themePref: t }); },
  setDefaultFormat: (a) => { api.setDefaultFormat(a); set({ defaultFormat: a }); },
  setTheme: (t) => set({ theme: t }),
  setSafeZone: (z) => { writePref('kadro.safeZone', z); set({ safeZone: z }); },
  setLibJump: (p) => set({ libJump: p }),
  setModel3dEdit: (e) => set({ model3dEdit: e }),
  setAutoOpen: (o) => set({ autoOpen: o }),
  setRecutOpen: (recutOpen, recutBridge = false) => {
    if (recutOpen) {
      if (get().recording) { get().toast(tx('Сначала останови запись голоса.')); return; }
      get().setPlaying(false);
    }
    set({ recutOpen, recutBridge });
  },
  setScriptOpen: (b) => set({ scriptOpen: b }),
  setShortsOpen: (b) => set({ shortsOpen: b }),
  setRetention: (r) => set({ retention: r }),
  setBugOpen: (b) => set({ bugOpen: b }),
  setPluginCatalogOpen: (b) => set({ pluginCatalogOpen: b }),
  setCopiedAttrs: (a) => set({ copiedAttrs: a }),
  setPasteOpen: (b) => set({ pasteOpen: b }),
  setChromaPaintClip: (id) => set({ chromaPaintClip: id }),
  setBlurShow: (blurShow) => set(blurShow ? { blurShow } : { blurShow, blurDraw: null }),
  setBlurDraw: (blurDraw) => set({ blurDraw }),
  setRefOpen: (o) => set({ refOpen: o }),
  setKeysOpen: (b) => set({ keysOpen: b }),
  setRewards: (r) => set({ rewards: r }),
  setMonOpen: (b) => { try { localStorage.setItem('kadro.mon', b ? '1' : '0'); } catch { /* без хранилища — только до перезапуска */ } set({ monOpen: b }); },
  setUpdate: (u) => set({ update: u }),
  setCoach: (c) => { api.setCoach(c); set({ coach: c, coachExported: c === 'active' ? false : get().coachExported }); },
  markExported: () => set({ coachExported: true }),
  setTour: (n) => set({ tour: n }),
  setAutoLast: (p) => set({ autoLast: p }),
  setAppearance: (a) => set({ appearance: a }),
  setCustomStatus: (st) => set({ customStatus: st }),
  setSettingsOpen: (b) => set({ settingsOpen: b }),
  setAudioPlace: (pl) => { writePref('kadro.audioPlace', pl); set({ audioPlace: pl }); },
  revealClip: (id) => set((st) => ({ reveal: { id, n: (st.reveal?.n ?? 0) + 1 } })),
  setPreviewQuality: (q) => { writePref('kadro.previewQuality', q); set({ previewQuality: q }); },
  setPerfMode: (m) => {
    const mode = perfMode(m);
    writePref('kadro.perfMode', mode);
    set((st) => performanceState(mode, st.editingHardware));
  },
  setEditingHardware: (hw) => set((st) => performanceState(st.perfMode, hw)),
  setLightCopy: async (v) => {
    try { set({ lightCopy: await api.setLightCopy(v) }); }
    catch (e) { get().toast(e instanceof Error ? e.message : String(e), 'err'); }
  },
  setSourceView: (id) => set(id ? { sourceView: id, playing: false } : { sourceView: null }),
}));

export const getState = () => useStore.getState();
