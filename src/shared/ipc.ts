// Контракт между интерфейсом (renderer) и главным процессом.
import type { TtsVoiceId } from './voices';
import type { Cue } from './timeline';
import type { Template } from './templates';
import type { Highlights } from './autoEdit';
import type { Appearance } from './appearance';
import type { CacheInfo } from './cache';
/** Файл плагина-шейдера из папки пользователя. */
export interface PluginFile { kind: 'transition' | 'effect'; file: string; src: string }
/** Шрифт с диска: свой (установлен в Kadro) или системный. index — номер в коллекции .ttc. */
export interface FontFile { file: string; family: string; sub: string; full: string; weight: number; italic: boolean; variable: boolean; index: number; source: 'user' | 'system' }
export interface FontInstallResult { installed: { family: string; file: string }[]; already: string[]; errors: string[] }
/** «Собрать проект в папку»: что получилось. */
export interface PackResult { ok: boolean; dir?: string; file?: string; media?: number; fonts?: number; plugins?: number; luts?: number; missing?: string[]; size?: number; error?: string }
/** Проект открыт из собранной папки: что из неё поставлено и сколько файлов нашлось рядом. */
export interface ProjectExtras { fonts: string[]; plugins: string[]; relinked: number }
export interface AppearanceResult { appearance?: Appearance; shortcuts?: number; windows?: boolean }
export interface CustomStatus { on: boolean; dir: string; error?: string; skipped?: string[] }
import type { ExportOptions, MediaAsset, Project, RampPoint, VoiceEffect } from './types';

export type { TtsVoiceId } from './voices';
/** pack — архив голоса: у студийных английских он один на всех. */
export interface VoiceInfo { id: TtsVoiceId; label: string; sizeMb: number; ready: boolean; lang: string; gender: 'f' | 'm'; hq: boolean; pack: string }

export interface TextLayerReq {
  trackId: string;
  clips: { start: number; duration: number; png: Uint8Array }[];
}

export interface ExportReq {
  project: Project;
  opts: ExportOptions;
  textLayers: TextLayerReq[];
  blankPng: Uint8Array; // прозрачный кадр размера экспорта
  /** Куски с шейдерами: кадры уже нарисованы окном (glFrame) в папку задания glToken. */
  glToken?: string;
  glSegments?: { start: number; frames: number }[];
}

export interface ExportResult { ok: boolean; path?: string; error?: string; encoder?: string; seconds?: number; /** попросить звезду на GitHub */ askStar?: boolean }

export interface ModelInfo { id: 'multi' | 'ru'; label: string; note: string; sizeMb: number; ready: boolean }

export type AiJob =
  | { kind: 'captions'; jobId: string; project: Project; model: 'multi' | 'ru'; includeMusic: boolean }
  | { kind: 'silence'; jobId: string; path: string; in: number; out: number }
  | { kind: 'denoise'; jobId: string; path: string; in: number; out: number }
  | { kind: 'audioMaster'; jobId: string; clips: import('./audioMix').MasterInput[] }
  | { kind: 'removeBg'; jobId: string; path: string; in: number; out: number; width: number; height: number; fps: number; offset?: number }
  | { kind: 'download'; jobId: string; model: 'multi' | 'ru' }
  | { kind: 'voice'; jobId: string; path: string; in: number; out: number; effect: VoiceEffect; denoise: boolean; pitch?: number; mix?: number }
  | { kind: 'tts'; jobId: string; text: string; voice: TtsVoiceId; speed: number }
  | { kind: 'ttsDownload'; jobId: string; voice: TtsVoiceId }
  | { kind: 'modelImport'; jobId: string; what: 'asr' | 'tts'; id: string; file: string }
  | { kind: 'stab'; jobId: string; path: string; in: number; out: number; strength: number; offset?: number; mode?: import('./types').StabilizeMode; preview?: boolean }
  | { kind: 'beats'; jobId: string; path: string }
  | { kind: 'vision'; jobId: string; path: string; duration: number; query: string; light?: boolean }
  | { kind: 'highlights'; jobId: string; path: string; duration: number; bridge?: boolean; /** ещё и громкость звука на той же сетке (игры) */ loud?: boolean; /** громкость с шагом 0.1 с — склейки в паузах речи (авто-ролик) */ speech?: boolean; /** слабый ПК: вдвое реже кадры разбора */ light?: boolean; /** авто-ролик: ИИ смотрит, что в кадре (титры, логотипы, чёрный экран — вниз; лица крупно — вверх) */ smart?: boolean; /** размер картинки на экране (с поворотом) — для крупности лиц */ width?: number; height?: number }
  | { kind: 'refEdit'; jobId: string; path: string }
  | { kind: 'reframe'; jobId: string; path: string; in: number; out: number; width: number; height: number }
  | { kind: 'faces'; jobId: string; path: string; in: number; out: number; width: number; height: number; image?: boolean }
  | { kind: 'trackBox'; jobId: string; path: string; in: number; out: number; at: number; box: { x: number; y: number; w: number; h: number }; width: number; height: number }
  | { kind: 'retime'; jobId: string; path: string; in: number; out: number; reverse: boolean; ramp?: RampPoint[]; smooth?: boolean; timelapse?: number; hasVideo: boolean; hasAudio: boolean; width: number; height: number; fps: number }
  | { kind: 'freeze'; jobId: string; path: string; t: number; fps: number; alpha: boolean }
  | { kind: 'beauty'; jobId: string; path: string; in: number; out: number; offset: number; smooth: number; bright: number; width: number; height: number }
  | { kind: 'depth'; jobId: string; path: string; width: number; height: number; at?: number }
  | { kind: 'enhance'; jobId: string; mode: 'fast' | 'ai'; path: string; in: number; out: number; offset: number; width: number; height: number; fps: number }
  | { kind: 'blocks'; jobId: string; path: string; in: number; out: number; offset: number; width: number; height: number; fps: number; size: import('./blockWorld').BlockSize; depth: boolean }
  | { kind: 'translate'; jobId: string; texts: string[]; from: import('./translate').LangCode; to: import('./translate').LangCode }
  | { kind: 'reach'; jobId: string; path: string; platform: import('./safezones').Platform | null }
  // выделение объекта: скачать нейросеть; кадр под курсором (t — сек файла); маска по точкам; объект по всему клипу
  | { kind: 'segPrepare'; jobId: string }
  | { kind: 'segFrame'; jobId: string; path: string; t: number }
  | { kind: 'segPoint'; jobId: string; key: string; points: import('./segment').ObjPoint[]; level?: number | null }
  | { kind: 'objectCut'; jobId: string; path: string; in: number; out: number; offset: number; at: number; points: import('./segment').ObjPoint[]; level?: number | null; width: number; height: number; fps: number };

export type AiOutput =
  | { kind: 'captions'; cues: Cue[]; text: string; device?: 'gpu' | 'cpu' }
  | { kind: 'silence'; ranges: [number, number][] }
  | { kind: 'denoise'; path: string; range: [number, number] }
  | { kind: 'audioMaster'; clips: import('./audioMix').MasterOutput[] }
  | { kind: 'removeBg'; path: string; range: [number, number] }
  | { kind: 'download' }
  | { kind: 'voice'; path: string; range: [number, number] }
  | { kind: 'tts'; path: string; duration: number }
  | { kind: 'stab'; path: string; range: [number, number] }
  | { kind: 'beats'; beats: number[]; bpm: number; shape?: import('./beats').MusicShape }
  | { kind: 'vision'; step: number; scores: number[] }
  | { kind: 'highlights'; hl: Highlights; loud?: number[]; speech?: number[] }
  | { kind: 'refEdit'; template: import('./templates').Template; shots: number; flashes: number; zooms: number; music: boolean; duration: number }
  | { kind: 'reframe'; points: { t: number; x: number; y: number; found: boolean }[] }
  | { kind: 'faces'; frames: import('./blur').DetFrame[] }
  | { kind: 'trackBox'; boxes: import('./types').BlurBox[] }
  | { kind: 'retime'; path: string; duration: number }
  | { kind: 'freeze'; path: string }
  | { kind: 'translate'; texts: string[] }
  | { kind: 'beauty'; path: string; range: [number, number] }
  | { kind: 'depth'; path: string; w: number; h: number }
  | { kind: 'enhance'; path: string; range: [number, number]; size: [number, number]; device?: 'gpu' | 'cpu' }
  | { kind: 'blocks'; path: string; range: [number, number] }
  | { kind: 'reach'; report: import('./reach').ReachReport }
  | { kind: 'segFrame'; key: string }
  | { kind: 'segPoint'; mask: Uint8Array; score: number; levels: number; present: boolean }
  | { kind: 'objectCut'; path: string; range: [number, number]; found: number };

export interface AiResponse { ok: boolean; output?: AiOutput; error?: string }

export interface AppInfo { version: string; platform: string; dataDir: string; mattingProvider?: string }

export interface ImportResult { assets: MediaAsset[]; errors: { path: string; message: string }[] }

// ---------- библиотека папок ----------
export type LibKind = 'video' | 'image' | 'audio';
export interface LibFolder { path: string; name: string; exists: boolean; count: number }
export interface LibDir { path: string; name: string; count: number }
export interface LibFile { path: string; name: string; kind: LibKind; size: number; mtime: number }
export interface LibListing { dir: string; dirs: LibDir[]; files: LibFile[]; error?: string }
/** Кадр-превью и сведения о файле библиотеки (появляются по мере готовности). */
export interface LibMeta { thumb?: string; duration?: number; width?: number; height?: number; broken?: boolean; missing?: boolean }

/** Тема: тёмная, светлая или как в Windows. */
export type ThemePref = 'dark' | 'light' | 'system';
export interface RecentProject { path: string; name: string; mtime: number; clips: number; duration: number; aspect: string; thumb?: string; size?: number; draft?: boolean }
/** Демо-файлы из комплекта программы: ролики-сцены, бит, демо-ролик и превью шаблонов. Только те, что есть на диске. */
export interface DemoFiles { scenes: Record<string, string>; beat: string | null; reel: string | null; reelWide?: string | null; previews: Record<string, string>; /** звуки на стыках */ sfx?: Record<string, string>; /** звуки мем-кнопок */ memes?: Record<string, string>; /** основа живых фонов (чёрная картинка) */ bgBase?: string | null; /** маскот для концовки «Сделано в Kadro» */ outro?: string | null; /** крутящееся лого Kadro (WebM с прозрачностью) */ logoSpin?: string | null }
/** show — настройка «показывать при запуске», autoOpen — открыть ли сейчас (в автотестах выключено). */
export interface HomeInfo { show: boolean; autoOpen: boolean; demo: DemoFiles; recent: RecentProject[]; /** «Скоро в Kadro» (null — нет или скрыт) */ next?: import('./next').NextInfo | null }

export interface KadroApi {
  info(): Promise<AppInfo>;
  /** Процессор, память, видеокарты и их кодировщики (force — проверить заново). */
  hardware(force?: boolean): Promise<import('./hw').HwInfo>;
  /** процессор, память, видеокарты — быстро, без проверки кодировщиков */
  hardwareBasic(): Promise<Pick<import('./hw').HwInfo, 'cpu' | 'threads' | 'ramGb' | 'gpus'> | null>;
  editingLoad(profile: import('./performance').EditingProfile, busy: boolean): void;
  openDriverPage(vendor: 'nvidia' | 'amd' | 'intel'): Promise<boolean>;
  pickMedia(): Promise<string[]>;
  /** длительность и размер кадра видеофайла (с учётом поворота) */
  probeVideo(file: string): Promise<{ duration: number; width: number; height: number } | null>;
  /** переезд из CapCut: прочитать проект CapCut (папку или draft_content.json) */
  pickCapcut(): Promise<{ text: string; dir: string; name: string } | { error: string } | null>;
  /** монтаж с телефона: свой Telegram-бот */
  tgGet(): Promise<import('./tgbot').TgState>;
  tgSet(patch: { token?: string | null; on?: boolean }): Promise<import('./tgbot').TgState>;
  tgUnpair(): Promise<import('./tgbot').TgState>;
  tgResult(id: string, r: import('./tgbot').TgResult): Promise<void>;
  tgOpenBot(): Promise<boolean>;
  onTgState(cb: (s: import('./tgbot').TgState) => void): () => void;
  onTgTask(cb: (t: import('./tgbot').TgTask) => void): () => void;
  importMedia(paths: string[]): Promise<ImportResult>;
  onAssetUpdate(cb: (id: string, patch: Partial<MediaAsset>) => void): () => void;
  mediaUrl(path: string): string;
  pathForFile(file: File): string;
  saveProject(project: Project, path?: string | null): Promise<string | null>;
  /** Версии проекта: снять (если изменился), список, прочитать. */
  versionSnapshot(project: Project): Promise<boolean>;
  /** Анонимный счётчик ответов знакомства (только с согласия, адрес — из surveyHits). */
  surveyHit(url: string): Promise<void>;
  versionList(project: Project): Promise<import('./versions').VersionInfo[]>;
  versionRead(file: string): Promise<Project>;
  /** Открыть проект или видео: { media } — выбрали видео, фото, звук (не проект). */
  openProject(): Promise<{ project: Project; path: string } | { media: string[] } | null>;
  /** Файлы, с которыми запустили Kadro («Открыть с помощью»), — один раз. */
  pendingFiles(): Promise<string[]>;
  /** Язык интерфейса (известен до загрузки окна). */
  lang: 'ru' | 'en';
  setLang(l: 'ru' | 'en'): Promise<boolean>;
  /** Первый запуск: показать приветствие с выбором языка. */
  welcome: boolean;
  /** Ответы «О тебе» из установщика (если Kadro ставили новым установщиком), иначе null. */
  aboutFromInstaller: import('./survey').About | null;
  welcomeDone(): Promise<boolean>;
  /** Ответы «О тебе» — в settings.json (чтобы установщик не спрашивал снова). */
  saveAbout(a: import('./survey').About): void;
  /** Основной формат роликов (выбран при первом запуске): новые проекты сразу в нём; null — не выбран. */
  /** распознавание речи: на видеокарте или на процессоре */
  asrDeviceInfo(): Promise<import('./asrDevice').AsrDeviceInfo>;
  setAsrDevice(d: import('./asrDevice').AsrDevicePref): Promise<import('./asrDevice').AsrDeviceInfo>;
  resetAsrBench(): Promise<import('./asrDevice').AsrDeviceInfo>;
  defaultFormat: import('./types').AspectKey | null;
  setDefaultFormat(a: import('./types').AspectKey): void;
  bugInfo(): Promise<import('./bugReport').BugInfo>;
  openUrl(url: string): Promise<boolean>;
  /** нажали «Поставить звезду» — больше не просить */
  starDone(): void;
  /** Заставка при запуске: включена ли, предложить ли выключить (слабый компьютер), показывалась ли сейчас. */
  intro: { on: boolean; offer: boolean; shown: boolean };
  setIntro(on: boolean): void;
  introAsked(): void;
  /** Музыка тише под голос (во всех проектах). */
  initialDuck: import('./duck').DuckSettings;
  setDuck(patch: Partial<import('./duck').DuckSettings>): Promise<import('./duck').DuckSettings>;
  /** Лёгкие копии для 2K/4K: «auto» — только на слабом компьютере. */
  initialLightCopy: import('./lightCopy').LightCopyPref;
  setLightCopy(v: import('./lightCopy').LightCopyPref): Promise<import('./lightCopy').LightCopyPref>;
  /** Обучение «Первый ролик за 3 шага»: null — ещё не предлагали. */
  coach: import('./coach').CoachState | null;
  setCoach(c: import('./coach').CoachState): void;
  /** сохранить проекты шортсов (папка — по имени исходного видео); пути файлов */
  saveShorts(projects: Project[], folder: string): Promise<string[]>;
  /** сохранить кадр из плеера (PNG); путь или null, если отменили */
  saveFrame(defaultName: string, png: Uint8Array): Promise<string | null>;
  /** выбрать картинку-логотип */
  pickLogo(): Promise<string | null>;
  openLogs(): Promise<string>;
  glFramesBegin(): Promise<string>;
  glFrame(token: string, seg: number, k: number, png: Uint8Array): Promise<boolean>;
  glFramesDrop(token: string): void;
  onCoversReady(cb: () => void): () => void;
  /** анонс «Скоро в Kadro» поменялся */
  onNext(cb: (n: import('./next').NextInfo | null) => void): () => void;
  /** скрыть этот анонс (покажется следующий) */
  hideNext(id: string): void;
  renameProjectFile(file: string, name: string): Promise<{ path: string } | { error: string }>;
  duplicateProject(file: string): Promise<{ path: string } | { error: string }>;
  trashProject(file: string): Promise<{ ok: true } | { error: string }>;
  cacheInfo(): Promise<CacheInfo>;
  clearCache(what: 'preview' | 'derived', refs: string[]): Promise<{ freed: number; removed: number; info: CacheInfo }>;
  onOpenFiles(cb: (files: string[]) => void): () => void;
  /** Открыть проект по пути (из списка недавних). */
  openProjectPath(path: string): Promise<{ project: Project; path: string } | { error: string }>;
  /** Стартовый экран: показывать ли, недавние проекты, демо-файлы. */
  homeInfo(): Promise<HomeInfo>;
  setShowHome(show: boolean): void;
  /** Тема при запуске (читается сразу, чтобы окно не мигало): выбор и тёмная ли она сейчас. */
  initialTheme: { pref: ThemePref; dark: boolean };
  setTheme(pref: ThemePref): void;
  onThemeChanged(cb: (t: { pref: ThemePref; dark: boolean }) => void): () => void;
  /** Оформление: акцент, значок, размер интерфейса, своё оформление. */
  initialAppearance: Appearance;
  setAppearance(patch: Partial<Appearance>): Promise<AppearanceResult>;
  pickAppIcon(): Promise<AppearanceResult & { ok: boolean; error?: string }>;
  openCustomDir(): Promise<string>;
  openDocs(page: 'customize' | 'guide' | 'plugins'): void;
  plugins(): Promise<PluginFile[]>;
  openPluginsDir(): Promise<string>;
  onPluginsChanged(cb: (list: PluginFile[]) => void): () => void;
  pluginCatalog(): Promise<import('./pluginCatalog').CatalogResult>;
  installPlugins(ids: string[]): Promise<import('./pluginCatalog').InstallResult>;
  /** Платный пак: код покупки KP-… → расшифровать и поставить; обновить купленный. */
  activatePack(code: string): Promise<import('./pluginCatalog').PackResult>;
  refreshPack(id: string): Promise<import('./pluginCatalog').PackResult>;
  installPluginFiles(paths: string[]): Promise<import('./pluginCatalog').InstallResult>;
  pickPluginFiles(): Promise<import('./pluginCatalog').InstallResult>;
  removePlugin(file: string): Promise<boolean>;
  /** Шрифты: свои (папка fonts в данных Kadro) и системные (список читается при первом запросе). */
  fontsList(): Promise<FontFile[]>;
  fontsSystem(): Promise<FontFile[]>;
  installFonts(paths: string[]): Promise<FontInstallResult>;
  pickFonts(): Promise<FontInstallResult>;
  removeFonts(files: string[]): Promise<boolean>;
  openFontsDir(): Promise<string>;
  /** Файл, который можно загрузить в окно (начертание из .ttc — отдельным .ttf в кэше). */
  fontFace(file: string, index: number): Promise<string>;
  onFontsChanged(cb: (list: FontFile[]) => void): () => void;
  onProjectExtras(cb: (r: ProjectExtras) => void): () => void;
  /** Сохранить карту кисти хромакея (PNG) — путь к файлу в папке данных. */
  saveChromaPaint(png: Uint8Array): Promise<string>;
  /** Собрать проект в папку: сам проект, видео, музыка, шрифты, плагины, LUT. null — отменили. */
  packProject(project: Project): Promise<PackResult | null>;
  mtInfo(): Promise<{ pairs: string[]; sizes: Record<string, number>; ready: string[] }>;
  updateState(): Promise<import('./update').UpdateState>;
  checkUpdate(): Promise<import('./update').UpdateState>;
  downloadUpdate(): Promise<import('./update').UpdateState>;
  installUpdate(): Promise<import('./update').UpdateState>;
  cancelUpdate(): Promise<import('./update').UpdateState>;
  setAutoUpdate(on: boolean): Promise<import('./update').UpdateState>;
  updateSeen(): Promise<import('./update').UpdateState>;
  onUpdate(cb: (s: import('./update').UpdateState) => void): () => void;
  onAppearanceChanged(cb: (a: Appearance) => void): () => void;
  onCustomStatus(cb: (s: CustomStatus) => void): () => void;
  forgetRecent(path: string): void;
  /** Библиотека: папки, которые видны в любом проекте. */
  libFolders(): Promise<LibFolder[]>;
  /** Добавить папки (без путей — окно выбора папки). */
  libAdd(paths?: string[]): Promise<LibFolder[]>;
  libRemove(path: string): Promise<LibFolder[]>;
  libList(dir: string): Promise<LibListing>;
  libSearch(root: string, query: string): Promise<LibFile[]>;
  libMeta(file: string): Promise<LibMeta>;
  /** Какие из путей — папки (для перетаскивания в окно). */
  whichDirs(paths: string[]): Promise<boolean[]>;
  /** Сохранить копию проекта в «Черновики» (и в недавние). */
  stashDraft(project: Project): Promise<string>;
  loadLast(): Promise<{ project: Project; path: string | null } | null>;
  autosave(project: Project, path: string | null): void;
  /** То же, но дожидается записи — при закрытии окна. */
  autosaveNow(project: Project, path: string | null): void;
  pickExportPath(defaultName: string, format?: import('./types').ExportFormat, codec?: import('./types').VideoCodec): Promise<string | null>;
  startExport(req: ExportReq): Promise<ExportResult>;
  cancelExport(): void;
  onExportProgress(cb: (p: number) => void): () => void;
  models(): Promise<ModelInfo[]>;
  /** Модели ИИ вручную: выбрать скачанный архив, ссылки для браузера, открыть ссылку, удалить модель. */
  pickModelArchive(): Promise<string | null>;
  /** Готовые субтитры: выбрать .srt/.vtt, прочитать текст (кодировка — сама), сохранить .srt. */
  pickSubtitles(): Promise<string | null>;
  readSubtitles(file: string): Promise<{ text: string; name: string } | { error: string }>;
  saveSubtitles(name: string, text: string): Promise<string | null>;
  modelUrls(what: 'asr' | 'tts', id: string): Promise<string[]>;
  openModelUrl(url: string): Promise<boolean>;
  deleteModel(what: 'asr' | 'tts', id: string): Promise<boolean>;
  ttsVoices(): Promise<VoiceInfo[]>;
  runAi(job: AiJob): Promise<AiResponse>;
  /** Запись с микрофона (webm/opus) → FLAC в папке данных. */
  saveRecording(data: ArrayBuffer): Promise<string>;
  /** Выбрать файл .cube: копия в папке программы. null — отменили. */
  pickLut(): Promise<{ path: string; name: string } | { error: string } | null>;
  listLuts(): Promise<{ path: string; name: string }[]>;
  readLut(path: string): Promise<string | null>;
  /** Средний цвет и разброс (Lab) по кадрам файла в моменты times — для «Цвет как у другого клипа». */
  colorStats(path: string, times: number[]): Promise<import('./colorMatch').LabStats | null>;
  /** Сохранить LUT, сделанный Kadro, в папку LUT. */
  saveLut(name: string, text: string): Promise<{ path: string; name: string }>;
  /** Огибающая «начал звуков» файла (200 точек в секунду) — для синхронизации камер по звуку; нет звука — null. */
  audioEnvelope(path: string): Promise<Float32Array | null>;
  /** громкость (RMS) с шагом 0,1 с — кто говорит */
  audioLevels(path: string): Promise<number[] | null>;
  // ---------- запись экрана и веб-камеры ----------
  /** Экраны и окна, которые можно записать (без окна Kadro). */
  screenSources(): Promise<{ id: string; name: string; screen: boolean; thumb: string }[]>;
  /** Что записывать при следующем getDisplayMedia; ответ — можно ли писать звук компьютера (только Windows). */
  screenChoose(id: string | null, systemAudio: boolean): Promise<boolean>;
  srecBegin(kind: 'screen' | 'cam', mime: string): Promise<string>;
  srecChunk(id: string, data: ArrayBuffer): Promise<void>;
  /** Собрать запись в MP4 в «Видео/Kadro»; путь к файлу. */
  srecFinish(id: string, name: string): Promise<string | null>;
  srecCancel(id: string): Promise<void>;
  /** Сочетание Ctrl+Alt+R останавливает запись из любой программы (пока идёт запись). */
  srecHotkey(on: boolean): Promise<boolean>;
  srecMinimize(): Promise<void>;
  srecRestore(): Promise<void>;
  onSrecStop(cb: () => void): () => void;
  /** Кадры файлов в заданные моменты — JPEG до maxW по ширине (для обложки); не вышло — null. */
  grabFrames(items: { path: string; t: number }[], maxW: number): Promise<(string | null)[]>;
  /** Звук файла — отдельным файлом FLAC (для «Извлечь звук»). */
  extractAudio(path: string): Promise<string>;
  /** 3D: выбрать файл модели (GLB, GLTF, OBJ, STL, FBX). */
  pickModel(): Promise<string | null>;
  pickMusic(): Promise<string | null>;
  /** 3D: собрать кадры RGBA (снизу вверх) в видео с прозрачным фоном. */
  m3dBegin(w: number, h: number, fps: number): Promise<string>;
  m3dFrame(id: string, rgba: ArrayBuffer): Promise<void>;
  m3dEnd(id: string): Promise<{ path?: string; error?: string }>;
  m3dCancel(id: string): void;
  /** Новый путь для отрисованной группы в папке программы. */
  groupPath(ext: 'mp4' | 'webm'): Promise<string>;
  listTemplates(): Promise<Template[]>;
  saveTemplate(t: Template): Promise<boolean>;
  deleteTemplate(id: string): Promise<void>;
  cancelAi(jobId: string): void;
  onAiProgress(cb: (jobId: string, p: number, stage?: string) => void): () => void;
  /** «Нагрузка ПК»: включить или выключить замеры (раз в секунду). */
  sysmon(on: boolean): void;
  /** Анонимная статистика: согласие и событие (уйдёт, только если согласие есть, и не чаще раза в день). */
  statsGet(): Promise<boolean>;
  statsSet(on: boolean): Promise<void>;
  track(ev: string): void;
  /** «Набор создателя»: состояние, ввод кода (друга или ответного), открытие за концовку «Сделано в Kadro». */
  rewards(): Promise<import('./rewards').Rewards>;
  /** Раздел «Гифки»: список (папка Kadro и подключённые), загрузка своих, папки, удаление загруженного, миниатюра. */
  gifsList(): Promise<GifList>;
  gifsAdd(paths?: string[] | null): Promise<number>;
  gifsAddFolder(dir?: string | null): Promise<GifList>;
  gifsRemoveFolder(dir: string): Promise<GifList>;
  gifsRemove(path: string): Promise<boolean>;
  gifsMeta(path: string): Promise<LibMeta>;
  gifsOpen(): Promise<string>;
  /** Мастерская: удалить поставленный оттуда шаблон; свой шаблон — в файл для отправки. */
  removeWorkshopTemplate(file: string): Promise<boolean>;
  exportTemplate(id: string): Promise<string | null>;
  rewardsCode(code: string): Promise<import('./rewards').RefResult>;
  rewardsOutro(): Promise<import('./rewards').Rewards>;
  onSysmon(cb: (s: import('./sysmon').SysSample) => void): () => void;
  showInFolder(path: string): void;
  setTitle(title: string): void;
  /** Записать ошибку окна в журнал программы. */
  logError(message: string): void;
}

export interface GifList { folders: { path: string; name: string; own: boolean; exists: boolean }[]; files: { path: string; name: string; size: number; folder: string; kind: 'image' | 'video' }[] }
