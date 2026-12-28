// Движок превью: синхронное воспроизведение всех дорожек и сборка кадра на canvas.
// Геометрия, цвет, переходы и текст — те же функции/формулы, что и в экспорте.
import { AdaptiveScale } from '../../shared/adaptive';
import { FramePacer, type EditingBudget } from '../../shared/performance';
import { duckGain, duckNow, isMusic, speechIntervals } from '../../shared/duck';
import { aiSource, audioSource, videoSource } from '../../shared/ai';
import { mediaKeyTime, mediaPropsAt } from '../../shared/anim';
import { maskBytes } from '../../shared/mask';
import { blurGroups, blurMaskBytes, blurRadius, maskSize, mosaicBlock } from '../../shared/blur';
import { displaceRgba, MAX_SHIFT, motionAt, type Photo3d } from '../../shared/photo3d';
import { adjustClipForRender } from '../../shared/adjust';
import { fxGeometry, particleEffects, sortedEffects } from '../../shared/effects';
import { clipAnimAt } from '../../shared/clipAnim';
import { hasTilt, layerQuad, pinQuad, quadSize } from '../../shared/perspective';
import { warper } from './warp';
import { drawParticles } from '../../shared/particles';
import { applyPixelEffects, drawMainBars } from './effectsPreview';
import { ChromaKeyer } from './chroma';
import { effectiveColor, isIdentity, svgFilterMarkup } from '../../shared/color';
import { gradeActive } from '../../shared/grade';
import { GradeProcessor, lutFor, onLutLoaded } from './grade';
import { BLUR_SIGMA_1080, placeOnCanvas, stretchedSize, unitScale } from '../../shared/geometry';
import { drawText } from '../../shared/textRender';
import { logoBox, progressBox } from '../../shared/logo';
import { expandPerson, neonPulse, projectBeats } from '../../shared/person';
import { expandObject } from '../../shared/objectFx';
import { expandSfx } from '../../shared/sfx';
import { clipDuration, clipEnd, trackSilent } from '../../shared/timeline';
import { PreviewIndex, type PreviewItem } from '../../shared/previewIndex';
import { sampleScreen } from '../../shared/screenSample';
import { applyGlEffects, drawAnyTransition, glEffectsOf } from './glDraw';
import type { BlendMode, Mask, MediaAsset, MediaClip, Project, Track } from '../../shared/types';

const COMPOSITE: Record<Exclude<BlendMode, 'normal'>, GlobalCompositeOperation> = {
  multiply: 'multiply', screen: 'screen', overlay: 'overlay', darken: 'darken', lighten: 'lighten', add: 'lighter',
};

type MediaEl = HTMLVideoElement | HTMLAudioElement | HTMLImageElement;

interface Entry {
  key: string;
  el: MediaEl;
  src: string;
  offset: number;       // время 0 в файле = этот момент исходника
  kind: 'video' | 'audio' | 'image';
  node?: MediaElementAudioSourceNode;
  gain?: GainNode;
  ready: boolean;
  fallback?: Entry;     // прежний файл клипа: показываем его, пока новый не загрузился (без чёрной вспышки)
}

const EPS = 1e-3;
// Ссылки url(#...) разрешаются во всём документе. Основной плеер, варианты и
// экспорт могут одновременно рисовать один и тот же клип с разными настройками.
let nextFilterId = 0;

export class PreviewEngine {
  private ctx: CanvasRenderingContext2D;
  private layerA = document.createElement('canvas');
  private layerB = document.createElement('canvas');
  private scratch = document.createElement('canvas');
  private media = new Map<string, Entry>();
  private ac: AudioContext | null = null;
  private master: GainNode | null = null;
  private muted = false;
  private project: Project | null = null;
  private index!: PreviewIndex;
  private nearby: PreviewItem[] = [];
  private raf = 0;
  private playing = false;
  private playRequest = 0;
  private wallStart = 0;
  /** скорость J/K/L (меньше нуля — назад: видео не играет, а перематывается) */
  private rate = 1;
  private tStart = 0;
  private t = 0;
  private dirty = true;
  private unsubscribeLut?: () => void;
  private filters = new Map<string, { el: Element; markup: string }>();
  W = 0;
  H = 0;
  onTime?: (t: number) => void;
  onEnded?: () => void;

  /** offline — экспорт по кадрам (renderAt). clock — немой второй ракурс сравнения,
   * который берёт время и состояние воспроизведения у основного плеера. */
  constructor(private canvas: HTMLCanvasElement, private mediaUrl: (p: string) => string, private readLut: (p: string) => Promise<string | null> = async () => null,
    private readonly offline = false,
    private readonly filterDefs: SVGDefsElement | null = document.querySelector('#kadro-filters defs'),
    private readonly clock?: PreviewEngine) {
    if (!offline) this.unsubscribeLut = onLutLoaded(() => { this.dirty = true; });
    this.ctx = canvas.getContext('2d', { alpha: false }) as CanvasRenderingContext2D;
    if (offline) return;
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      this.frame();
    };
    this.raf = requestAnimationFrame(loop);
  }

  /**
   * Кадр в момент t — точно (для экспорта шейдеров): все видео перемотаны и показывают нужный кадр,
   * только потом рисуем. Ждём не дольше timeout мс — пропавший файл не вешает экспорт.
   */
  async renderAt(t: number, timeout = 8000): Promise<void> {
    if (!this.project) return;
    this.t = Math.max(0, t);
    this.syncElements();
    const before = new Map<HTMLVideoElement, number>();
    for (const e of this.media.values()) if (e.kind === 'video') before.set(e.el as HTMLVideoElement, (e.el as HTMLVideoElement).currentTime);
    this.syncPlayback(this.t);
    // видео, которые перемотали: ждём, когда они действительно покажут новый кадр (requestVideoFrameCallback)
    const waits: Promise<void>[] = [];
    for (const [v0, was] of before) {
      const v = v0 as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
      if (v.currentTime === was && !v.seeking) continue;
      waits.push(new Promise<void>((res) => {
        let done = false;
        const fin = () => { if (!done) { done = true; res(); } };
        v.requestVideoFrameCallback?.(fin);
        if (!v.requestVideoFrameCallback) v.addEventListener('seeked', () => setTimeout(fin, 30), { once: true });
        setTimeout(fin, 500);
      }));
    }
    const visible = this.visibleClips(this.index.frame(this.t, EPS), true);
    const t0 = performance.now();
    // Перед экспортом ждём в том числе карту кисти видимого клипа.
    while ((visible.some((id) => this.framePending(id)) || this.paintsPending()) && performance.now() - t0 < timeout) {
      await new Promise((r) => setTimeout(r, 5));
      this.syncPlayback(this.t);
    }
    await Promise.all(waits);
    this.drewOnce = false;
    this.render(this.t);
  }

  private visibleClips(items: PreviewItem[], preload = false): string[] {
    const out: string[] = [];
    for (const { track, clip: c, asset: a } of items) {
      if (c.type !== 'media' || track.kind === 'text' || !a || a.missing || a.kind === 'audio' || a.adjust) continue;
      out.push(c.id);
      if (preload && c.chroma?.paint) this.paintFor(c.chroma.paint.path);
      if (preload && c.photo3d && a.kind === 'image') this.paintFor(c.photo3d.depth);
    }
    return out;
  }

  get time(): number { return this.t; }
  get isPlaying(): boolean { return this.playing; }

  /** «Превью: авто»: при воспроизведении размер холста сам подстраивается под скорость компьютера. */
  private adapt: AdaptiveScale | null = null;
  private baseW = 0;
  private baseH = 0;
  private lastFrameAt = 0;
  private readonly pacer = new FramePacer();
  private previewFps = 60;
  private idleMax = 8;
  setEditingBudget(budget: EditingBudget): void {
    if (this.offline) return;
    this.previewFps = budget.fps;
    this.idleMax = budget.idle;
    this.trimIdle();
    this.lastFrameAt = 0;
  }
  setAdaptive(on: boolean): void {
    this.adapt = on ? this.adapt ?? new AdaptiveScale() : null;
    this.applySize();
  }
  /** Доля размера, с которой сейчас считается превью (1 — полный). */
  get adaptFactor(): number { return this.adapt && this.playing ? this.adapt.factor : 1; }
  private applySize(): void {
    const k = this.adaptFactor;
    this.resize(this.baseW * k, this.baseH * k);
  }

  setSize(w: number, h: number): void {
    this.baseW = w;
    this.baseH = h;
    this.applySize();
  }

  private resize(w: number, h: number): void {
    w = Math.max(2, Math.round(w));
    h = Math.max(2, Math.round(h));
    if (w === this.W && h === this.H) return;
    this.W = w;
    this.H = h;
    for (const c of [this.canvas, this.layerA, this.layerB, this.scratch]) { c.width = w; c.height = h; }
    this.dirty = true;
  }

  setProject(p: Project): void {
    // человек отдельным слоем (портрет, неон, текст за человеком) — клип раскладывается на фон и вырезанного человека
    this.project = expandSfx(expandObject(expandPerson(p))); // и звуки на стыках — своей дорожкой
    this.index = new PreviewIndex(this.project);
    this.beats = projectBeats(p);
    this.duckIv = null; // где говорят — пересчитается при первом звуке
    this.ensureLogo(p);
    this.syncFilters();
    this.syncElements();
    this.dirty = true;
  }

  /** Сколько видео- и аудиоэлементов сейчас создано (для тестов: их не должно быть по одному на каждый клип). */
  get elementCount(): number {
    let n = this.idle.length;
    for (const e of this.media.values()) if (e.kind !== 'image') n += 1 + (e.fallback ? 1 : 0);
    return n;
  }

  seek(t: number): void {
    this.lastFrameAt = 0;
    this.t = Math.max(0, t);
    this.tStart = this.t;
    this.wallStart = performance.now();
    this.dirty = true;
    if (this.project) this.syncElements();
  }

  async play(from?: number): Promise<void> {
    if (!this.project || this.clock) return;
    const request = ++this.playRequest;
    if (from !== undefined) this.seek(from);
    this.syncElements();
    const dur = this.index.duration;
    if (this.t >= dur - 0.02 && this.rate > 0) this.seek(0);
    this.ensureAudio();
    if (this.ac?.state === 'suspended') await this.ac.resume().catch(() => undefined);
    if (this.playRequest !== request) return; // уже нажали паузу или закрыли второй плеер
    this.playing = true;
    this.lastFrameAt = 0;
    this.applySize();
    this.tStart = this.t;
    this.wallStart = performance.now();
    this.dirty = true;
  }

  /** Скорость воспроизведения: J/K/L. */
  setRate(r: number): void {
    if (!Number.isFinite(r) || r === 0 || r === this.rate) return;
    this.tStart = this.t;
    this.wallStart = performance.now();
    this.rate = r;
    this.dirty = true;
    if (this.project) this.syncElements();
  }

  pause(): void {
    this.playRequest++;
    this.playing = false;
    this.lastFrameAt = 0;
    this.applySize(); // на паузе — полный размер
    for (const e of this.media.values()) if (e.kind !== 'image') (e.el as HTMLMediaElement).pause();
    this.dirty = true;
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.playRequest++;
    this.unsubscribeLut?.();
    for (const { el } of this.filters.values()) el.remove();
    this.filters.clear();
    for (const e of this.media.values()) { this.dropFallback(e); this.dispose(e); }
    for (const e of this.idle) this.dispose(e);
    this.idle = [];
    this.media.clear();
    void this.ac?.close();
  }

  /** Всё загружено, перемотано и нарисовано (для автотестов и снимков кадра). */
  settled(): boolean {
    if (this.dirty || this.playing || this.paintsPending()) return false;
    if (this.logoImg && !this.logoImg.complete) return false;
    for (const e of this.media.values()) {
      if (!e.ready) return false;
      if (e.kind === 'video') {
        const v = e.el as HTMLVideoElement;
        if (v.seeking || v.readyState < 2) return false;
      }
    }
    return true;
  }

  /** Заглушить звук превью (во время записи голоса — чтобы не попадал в микрофон). */
  setMuted(b: boolean): void {
    this.muted = b;
    if (this.master) this.master.gain.value = b ? 0 : 1;
  }

  /** Текущий кадр как картинка (для тестов и стоп-кадра). */
  snapshot(): string { return this.canvas.toDataURL('image/png'); }

  /**
   * Кадр в полном размере W×H (PNG): холст ненадолго перерисовывается в нужном размере и возвращается обратно.
   * Ждёт, пока кадр видео загрузится (не дольше timeoutMs).
   */
  async capture(w: number, h: number, timeoutMs = 8000): Promise<Blob | null> {
    if (this.playing) this.pause();
    const prev = { w: this.W, h: this.H };
    this.setSize(w, h);
    this.seek(this.t);
    const t0 = performance.now();
    await new Promise<void>((done) => {
      const tick = () => (this.settled() || performance.now() - t0 > timeoutMs ? done() : requestAnimationFrame(tick));
      requestAnimationFrame(tick);
    });
    const blob = await new Promise<Blob | null>((r) => this.canvas.toBlob(r, 'image/png'));
    this.setSize(prev.w, prev.h);
    return blob;
  }

  private beats: number[] = [];

  // ---------- свой логотип ----------
  private logoImg: HTMLImageElement | null = null;
  private logoSrc = '';
  private ensureLogo(p: Project): void {
    const l = p.settings.logo;
    const src = l?.path ? this.mediaUrl(l.path) : '';
    if (src === this.logoSrc) return;
    this.logoSrc = src;
    this.logoImg = null;
    if (!src) { this.dirty = true; return; }
    const img = new Image();
    img.crossOrigin = 'anonymous'; // иначе холст «испорчен» и кадр не сохранить
    img.onload = () => { this.dirty = true; };
    img.onerror = () => { if (this.logoImg === img) this.logoImg = null; this.dirty = true; }; // файла нет — без логотипа, как в экспорте
    img.src = src;
    this.logoImg = img;
  }

  // ---------- элементы ----------
  private ensureAudio(): void {
    if (this.ac) return;
    this.ac = new AudioContext({ latencyHint: 'playback' });
    this.master = this.ac.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    this.master.connect(this.ac.destination);
    for (const e of this.media.values()) this.connect(e);
  }

  private connect(e: Entry): void {
    if (!this.ac || !this.master || e.kind === 'image' || e.node) return;
    try {
      e.node = this.ac.createMediaElementSource(e.el as HTMLMediaElement);
      e.gain = this.ac.createGain();
      e.gain.gain.value = 0;
      e.node.connect(e.gain).connect(this.master);
    } catch {
      /* элемент уже подключён */
    }
  }

  /**
   * Свободные элементы: клип ушёл из окна — его <video> не выбрасываем, а оставляем загруженным.
   * Следующий клип из того же файла берёт его сразу (без загрузки и чёрной вспышки), а одновременно
   * открытых видео — несколько, а не по одному на каждый кусок: видеокарта не тянет десятки декодеров.
   */
  private idle: Entry[] = [];
  private trimIdle(): void {
    while (this.idle.length > this.idleMax) this.dispose(this.idle.shift()!);
  }

  private release(e: Entry): void {
    if (e.kind === 'image' || !e.ready || e.fallback) { this.dropFallback(e); this.dispose(e); return; }
    const m = e.el as HTMLMediaElement;
    if (!m.paused) m.pause();
    if (e.gain) e.gain.gain.value = 0;
    m.loop = false;
    this.idle.push(e);
    this.trimIdle();
  }

  private take(key: string, kind: Entry['kind'], path: string, offset: number): Entry {
    const src = this.mediaUrl(path);
    const i = this.idle.findIndex((x) => x.src === src && x.kind === kind);
    if (i >= 0) {
      const e = this.idle.splice(i, 1)[0];
      e.key = key;
      e.offset = offset;
      return e;
    }
    return this.makeEntry(key, kind, path, offset);
  }

  private dispose(e: Entry): void {
    if (e.kind !== 'image') {
      const m = e.el as HTMLMediaElement;
      m.pause();
      m.removeAttribute('src');
      m.load();
    }
    try { e.node?.disconnect(); e.gain?.disconnect(); } catch { /* уже отключён */ }
  }

  private makeEntry(key: string, kind: Entry['kind'], path: string, offset: number): Entry {
    const src = this.mediaUrl(path);
    let el: MediaEl;
    if (kind === 'image') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => { entry.ready = true; this.dropFallback(entry); this.dirty = true; };
      img.onerror = () => { this.dirty = true; };
      img.src = src;
      el = img;
    } else {
      const m = document.createElement(kind === 'video' ? 'video' : 'audio');
      if (this.clock) m.muted = true;
      m.crossOrigin = 'anonymous';
      m.preload = 'auto';
      (m as HTMLVideoElement).playsInline = true;
      m.preservesPitch = true;
      m.onloadeddata = () => { entry.ready = true; this.dropFallback(entry); this.dirty = true; };
      // после перемотки кадр на видеокарте может появиться чуть позже события — перерисуем ещё пару раз
      m.onseeked = () => {
        this.dirty = true;
        setTimeout(() => { this.dirty = true; }, 60);
        setTimeout(() => { this.dirty = true; }, 250);
      };
      if (kind === 'video') {
        const v = m as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
        const onFrame = () => { this.dirty = true; if (v.src) v.requestVideoFrameCallback?.(onFrame); };
        v.requestVideoFrameCallback?.(onFrame);
      }
      m.onerror = () => { entry.ready = false; this.dirty = true; };
      m.src = src;
      el = m;
    }
    const entry: Entry = { key, el, src, offset, kind, ready: false };
    this.connect(entry);
    return entry;
  }

  private dropFallback(e: Entry): void {
    if (!e.fallback) return;
    this.dispose(e.fallback);
    e.fallback = undefined;
  }

  /**
   * Какие элементы нужны клипам рядом с курсором: картинка/видео и, при чистке голоса, отдельный звук.
   * Только окно вокруг текущего времени (при воспроизведении — на несколько секунд вперёд, чтобы следующий
   * кусок успел загрузиться и перемотаться), а не все клипы проекта сразу.
   */
  private wanted(): Map<string, { kind: Entry['kind']; path: string; offset: number }> {
    const want = new Map<string, { kind: Entry['kind']; path: string; offset: number }>();
    const p = this.project;
    if (!p) return want;
    const t = this.t;
    const ahead = this.playing ? PreviewEngine.AHEAD_PLAY : PreviewEngine.AHEAD_PAUSE;
    const reverse = this.playing && this.rate < 0;
    this.nearby = reverse ? this.index.range(t - ahead, t + PreviewEngine.BEHIND)
      : this.index.range(t - PreviewEngine.BEHIND, t + ahead);
    for (const { clip: c, asset: a } of this.nearby) {
      if (c.type !== 'media') continue;
      if (!a || a.adjust) continue; // корректирующему слою грузить нечего
      if (a.kind === 'image') { want.set(`${c.id}:v`, { kind: 'image', path: a.previewPath || a.path, offset: 0 }); continue; }
      if (a.kind === 'audio') {
        if (this.offline || this.clock) continue;
        const as = audioSource(c);
        want.set(`${c.id}:a`, { kind: 'audio', path: as ? as.path : a.previewPath || a.path, offset: as ? as.offset : 0 });
        continue;
      }
      const vs = videoSource(c);
      want.set(`${c.id}:v`, { kind: 'video', path: vs ? vs.path : a.previewPath || a.path, offset: vs ? vs.offset : 0 });
      if (this.offline || this.clock || c.person?.layer) continue; // вырезанный человек — без звука (звук у самого клипа)
      const as = audioSource(c);
      if (as) want.set(`${c.id}:a`, { kind: 'audio', path: as.path, offset: as.offset });
      else if ((vs || c.objectHold != null) && a.hasAudio) want.set(`${c.id}:a`, { kind: 'audio', path: a.previewPath || a.path, offset: 0 });
    }
    return want;
  }

  private static readonly AHEAD_PLAY = 3;
  private static readonly AHEAD_PAUSE = 1.5;
  private static readonly BEHIND = 1;
  private lastSync = 0;

  private syncElements(): void {
    this.lastSync = performance.now();
    const want = this.wanted();
    // У длинного монтажа не удерживаем полноразмерные холсты всех просмотренных клипов.
    if (this.canvases.size || this.paints.size) {
      const keep = new Set(this.nearby.map(item => item.clip.id));
      for (const [key, canvas] of this.canvases) {
        const id = key.slice(0, key.lastIndexOf(':'));
        if (key === 'p3:depth' || keep.has(id)) continue;
        canvas.width = canvas.height = 0;
        this.canvases.delete(key);
        this.maskKeys.delete(id);
      }
      if (this.paints.size) {
        const paths = new Set<string>();
        for (const { clip } of this.nearby) if (clip.type === 'media') {
          if (clip.chroma?.paint) paths.add(clip.chroma.paint.path);
          if (clip.photo3d) paths.add(clip.photo3d.depth);
        }
        for (const path of this.paints.keys()) if (!paths.has(path)) this.paints.delete(path);
      }
    }
    for (const [key, e] of this.media) {
      const w = want.get(key);
      if (!w) {
        this.media.delete(key);
        this.release(e);
      } else if (this.mediaUrl(w.path) !== e.src || w.kind !== e.kind) {
        this.media.delete(key);
        if (w.kind === e.kind && e.kind !== 'audio' && (e.ready || e.fallback)) {
          // файл клипа сменился (прокси готов, фон удалён): старый кадр держим до готовности нового
          const n = this.makeEntry(key, w.kind, w.path, w.offset);
          n.fallback = e.ready ? e : e.fallback;
          if (e.ready) this.dropFallback(e); else this.dispose(e);
          if (n.fallback && n.fallback.kind !== 'image') (n.fallback.el as HTMLMediaElement).pause();
          if (n.fallback?.gain) n.fallback.gain.gain.value = 0;
          this.media.set(key, n);
        } else {
          this.dropFallback(e);
          this.dispose(e);
        }
      } else {
        e.offset = w.offset;
      }
    }
    for (const [key, w] of want) {
      if (!this.media.has(key)) this.media.set(key, this.take(key, w.kind, w.path, w.offset));
    }
  }

  private syncFilters(): void {
    if (!this.filterDefs || !this.project) return;
    const seen = new Set<string>();
    for (const t of this.project.tracks) for (const c of t.clips) {
      if (c.type !== 'media') continue;
      const e = effectiveColor(c.color);
      if (isIdentity(e)) continue;
      seen.add(c.id);
      const prev = this.filters.get(c.id);
      const id = prev?.el.id ?? `kf-${++nextFilterId}`;
      const markup = svgFilterMarkup(id, e);
      if (prev?.markup === markup) continue;
      prev?.el.remove();
      this.filterDefs.insertAdjacentHTML('beforeend', markup);
      this.filters.set(c.id, { el: this.filterDefs.lastElementChild!, markup });
    }
    for (const [id, { el }] of this.filters) {
      if (!seen.has(id)) { el.remove(); this.filters.delete(id); }
    }
  }

  private colorFilter(id: string): string {
    const filter = this.filters.get(id);
    return filter ? `url(#${filter.el.id})` : 'none';
  }

  // ---------- каждый кадр ----------
  private frame(): void {
    const p = this.project;
    if (!p) return;
    let clockChanged = false;
    if (this.clock) {
      const { time, isPlaying } = this.clock;
      const switched = this.playing !== isPlaying;
      if (switched) {
        this.playing = isPlaying;
        this.lastFrameAt = 0;
        this.applySize();
      }
      if (switched || this.t !== time) {
        const jump = switched || !isPlaying || time < this.t || time - this.t > 0.2;
        clockChanged = true;
        this.t = time;
        this.rate = this.clock.rate;
        this.dirty = true;
        if (jump) this.syncElements();
      }
    }
    if (this.playing) {
      const now = performance.now();
      // Оцениваем нагрузку на каждом обновлении дисплея до пропуска лишних кадров.
      // Иначе на таймлайне 24 к/с адаптация примет заданный интервал за торможение.
      const first = !this.lastFrameAt;
      if (this.adapt && this.lastFrameAt && this.adapt.feed(now - this.lastFrameAt, now)) this.applySize();
      this.lastFrameAt = now;
      if (this.clock && !clockChanged) return;
      if (!this.clock) {
        const fps = Math.min(this.previewFps, Math.max(24, (p.settings.fps || 30) * Math.abs(this.rate)));
        if (!this.pacer.due(now, fps, first)) return;
        const dur = this.index.duration;
        this.t = this.tStart + (this.rate * (now - this.wallStart)) / 1000;
        const ended = (this.rate < 0 && this.t <= 0) || this.t >= dur;
        if (ended) {
          this.t = Math.max(0, Math.min(this.t, dur));
          this.pause();
        }
        this.onTime?.(this.t);
        if (ended) this.onEnded?.();
      }
    } else {
      // Перемотку и правки рисуем сразу, а запаздывающий кадр GPU ждём ещё 0.6 с.
      const now = performance.now();
      if (this.dirty) this.settleUntil = now + 600;
      if (now > this.settleUntil || !this.pacer.due(now, 30, this.dirty)) return;
    }
    // окно клипов сдвигается вместе со временем
    if (performance.now() - this.lastSync > (this.playing ? 200 : 120)) this.syncElements();
    this.syncPlayback(this.t);
    if (this.render(this.t)) this.dirty = false;
  }
  private settleUntil = 0;

  /** Музыка тише под голос: где говорят (время таймлайна); null — ещё не считали для этого проекта. */
  private duckIv: [number, number][] | null = null;
  /** Множитель громкости музыки (1 — не музыка или голоса рядом нет). */
  duckAt(c: MediaClip, track: Track, t: number): number {
    const d = duckNow(this.project);
    if (!d.on || !this.project) return 1;
    if (!isMusic(track, c, this.index.assets.get(c.assetId))) return 1;
    this.duckIv ??= speechIntervals(this.project);
    return duckGain(this.duckIv, t, d.level);
  }

  private gainFor(c: MediaClip, track: Track, prevTr: number, t: number, isVisualEntryWithSeparateAudio: boolean): number {
    if (isVisualEntryWithSeparateAudio || (this.project ? trackSilent(this.project, track) : track.muted) || c.muted) return 0;
    let v = c.volume * this.duckAt(c, track, t);
    const local = t - c.start;
    const dur = clipDuration(c);
    const fi = Math.max(c.fadeIn, prevTr);
    const fo = Math.max(c.fadeOut, track.kind === 'main' ? c.transitionOut?.duration ?? 0 : 0);
    if (fi > 0.001 && local < fi) v *= Math.max(0, local / fi);
    if (fo > 0.001 && dur - local < fo) v *= Math.max(0, (dur - local) / fo);
    return v;
  }

  private syncPlayback(t: number): void {
    const forward = this.playing && this.rate > 0;
    for (const { track, clip: c, index: i, asset } of this.nearby) {
      if (c.type !== 'media') continue;
      const prev = track.kind === 'main' && i > 0 ? track.clips[i - 1] : undefined;
      const prevTr = prev && prev.type === 'media' ? prev.transitionOut?.duration ?? 0 : 0;
      const ve = this.media.get(`${c.id}:v`);
      const ae = this.media.get(`${c.id}:a`);
      const loopDur = asset?.loop && asset.duration > 0 ? asset.duration : 0; // GIF: время по кругу
      const wrap = (s: number) => (loopDur ? ((s % loopDur) + loopDur) % loopDur : s);
      for (const e of [ve, ae]) {
        if (!e || e.kind === 'image') continue;
        const m = e.el as HTMLMediaElement;
        // Стоп-фон фиксирует только видеодекодер. Звук синхронизируется отдельно.
        if (e === ve && c.objectHold != null && Number.isFinite(c.objectHold)) {
          if (!m.paused) m.pause();
          const held = Math.max(0, c.objectHold - e.offset);
          if (Math.abs(m.currentTime - held) > 0.001) m.currentTime = held;
          continue;
        }
        const start = c.start;
        const end = clipEnd(c);
        const active = t >= start - EPS && t < end - EPS;
        const desired = wrap(c.in + (t - start) * c.speed - e.offset);
        if (loopDur && !m.loop) m.loop = true;
        const separateAudio = e === ve && !!ae;
        if (e.gain && this.ac) e.gain.gain.setTargetAtTime(this.gainFor(c, track, prevTr, t, separateAudio), this.ac.currentTime, 0.01);
        if (forward && active) {
          const rate = c.speed * this.rate;
          if (Math.abs(m.playbackRate - rate) > 0.001 && m.paused) m.playbackRate = rate;
          if (m.paused) {
            if (Math.abs(m.currentTime - desired) > 0.04) m.currentTime = Math.max(0, desired);
            m.playbackRate = rate;
            void m.play().catch(() => undefined);
          } else {
            let drift = m.currentTime - desired;
            if (loopDur) drift -= Math.round(drift / loopDur) * loopDur; // переход через конец круга — не рассинхрон
            if (Math.abs(drift) > 0.2) {
              m.currentTime = Math.max(0, desired);
            } else {
              // мягкая подстройка скорости вместо рывков
              const k = Math.max(-0.08, Math.min(0.08, drift * 0.6));
              m.playbackRate = rate * (1 - k);
            }
          }
        } else if (forward && t < start && start - t < 1.5 * this.rate) {
          if (!m.paused) m.pause();
          const pre = wrap(c.in - e.offset);
          if (Math.abs(m.currentTime - pre) > 0.04) m.currentTime = Math.max(0, pre);
        } else {
          if (!m.paused) m.pause();
          // назад (J): кадр за кадром перемоткой; пока прошлая перемотка не закончилась — новую не начинаем
          const back = this.playing && this.rate < 0;
          if ((!this.playing || back) && active && e === ve && !(back && m.seeking) && Math.abs(m.currentTime - desired) > 1 / 90) m.currentTime = Math.max(0, desired);
        }
      }
    }
  }

  private source(clipId: string): { el: CanvasImageSource; w: number; h: number } | null {
    const cur = this.media.get(`${clipId}:v`);
    const e = cur?.ready ? cur : cur?.fallback?.ready ? cur.fallback : undefined;
    if (!e) return null;
    if (e.kind === 'image') {
      const img = e.el as HTMLImageElement;
      return img.complete && img.naturalWidth ? { el: img, w: img.naturalWidth, h: img.naturalHeight } : null;
    }
    const v = e.el as HTMLVideoElement;
    if (v.readyState < 2 || !v.videoWidth) return null;
    return { el: v, w: v.videoWidth, h: v.videoHeight };
  }

  /** Только по нажатию. Берём исходник до хромакея, эффектов и наложений. */
  sampleScreenColor(clipId: string) {
    if (!this.project || !this.index.frame(this.t, EPS).some(x => x.clip.id === clipId)) return null;
    const src = this.source(clipId);
    if (!src || (src.el instanceof HTMLVideoElement && src.el.seeking)) return null;
    const cv = document.createElement('canvas');
    cv.width = 64;
    cv.height = 36;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    try {
      ctx.drawImage(src.el, 0, 0, cv.width, cv.height);
      return sampleScreen(ctx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height);
    } catch { return null; }
  }

  private drawLayer(c2d: CanvasRenderingContext2D, c: MediaClip, asset: MediaAsset, isMain: boolean, t: number): void {
    const { W, H } = this;
    const src = this.source(c.id);
    const bgRemoved = !!aiSource(c, 'removeBg');
    if (isMain) {
      const bg = this.project!.settings.background;
      c2d.save();
      c2d.globalAlpha = 1;
      c2d.filter = 'none';
      c2d.fillStyle = bg === 'white' ? '#fff' : '#000';
      c2d.fillRect(0, 0, W, H);
      if (bg === 'blur' && !bgRemoved && src) {
        const cov = Math.max(W / asset.width, H / asset.height);
        const cw = asset.width * cov;
        const ch = asset.height * cov;
        c2d.filter = `blur(${BLUR_SIGMA_1080 * unitScale(W, H)}px)`;
        c2d.drawImage(src.el, (W - cw) / 2, (H - ch) / 2, cw, ch);
      }
      c2d.restore();
    }
    if (!src) return;
    const mp = mediaPropsAt(c, t);
    const local = t - c.start;
    const g = fxGeometry(c.effects, local, clipDuration(c));
    // появление и исчезновение клипа — поверх эффектов движения
    const ga = clipAnimAt(c, local, clipDuration(c));
    g.dx += ga.dx; g.dy += ga.dy; g.drot += ga.drot; g.scale *= ga.scale;
    mp.opacity *= ga.opacity;
    if (mp.opacity <= 0.001) { if (isMain) drawMainBars(c2d, c, W, H); return; }
    const ss = stretchedSize(asset.width, asset.height, c.stretch); // растяжение по ширине или высоте
    const pl = placeOnCanvas(W, H, ss.w, ss.h, c.fit, { x: mp.x + g.dx, y: mp.y + g.dy, scale: mp.scale * g.scale, rotation: mp.rotation + g.drot });
    let img: CanvasImageSource = src.el;
    if (c.chroma) {
      const sc = Math.min(1, 1920 / Math.max(src.w, src.h));
      const live = this.livePaint?.clipId === c.id ? this.livePaint : null;
      const paint = live ? live.canvas : c.chroma.paint ? this.paintFor(c.chroma.paint.path) : null;
      img = this.keyer().process(src.el as TexImageSource, Math.max(1, Math.round(src.w * sc)), Math.max(1, Math.round(src.h * sc)), c.chroma, paint, live ? live.ver : 0) ?? src.el;
    }
    const colorFilter = this.colorFilter(c.id);
    c2d.save();
    c2d.globalAlpha = Math.min(1, mp.opacity);
    if (!isMain && c.blend && c.blend !== 'normal') c2d.globalCompositeOperation = COMPOSITE[c.blend];
    c2d.translate(pl.cx, pl.cy);
    if (pl.rotation) c2d.rotate((pl.rotation * Math.PI) / 180);
    c2d.imageSmoothingQuality = 'high';
    const fx = sortedEffects(c.effects);
    const glFx = glEffectsOf(c.effects);
    const cube = lutFor(c.grade?.lut?.path, this.readLut);
    const graded = gradeActive(c.grade, !!cube, c.color);
    // перспектива: «Углы» — картинка на 4 точках; наклон — углы слоя после 3D-поворота
    const quad = c.pin ? pinQuad(c.pin, W, H) : hasTilt(c.tilt) ? layerQuad(pl.w / 2, pl.h / 2, pl.cx, pl.cy, pl.rotation, c.tilt, W, H) : null;
    const blurOn = blurGroups(c.blurs).length > 0;
    const p3 = c.photo3d && asset.kind === 'image' ? c.photo3d : null;
    if (c.mask || fx.length || glFx.length || graded || quad || blurOn || p3) {
      // слой нужного размера: цвет → эффекты → маска (destination-in) → на холст
      const [qw, qh] = quad && c.pin ? quadSize(quad) : [pl.w, pl.h];
      const w = Math.max(1, Math.round(Math.min(qw, 3 * Math.max(W, H))));
      const h = Math.max(1, Math.round(Math.min(qh, 3 * Math.max(W, H))));
      const layer = this.canvasFor(`${c.id}:layer`, w, h);
      const lc = layer.getContext('2d', { willReadFrequently: true })!;
      lc.save();
      lc.globalCompositeOperation = 'copy';
      lc.filter = colorFilter;
      lc.imageSmoothingQuality = 'high';
      lc.drawImage(img, 0, 0, w, h);
      lc.filter = 'none';
      lc.restore();
      if (p3) this.apply3d(layer, p3, local / Math.max(1e-6, clipDuration(c)));
      if (blurOn) this.applyBlurs(layer, c, mediaKeyTime(c, t));
      if (graded) this.grader().apply(layer, c.grade ?? {}, cube, c.color);
      if (fx.length) applyPixelEffects(layer, c, local, (l, key, tb) => this.grader().applyTable(l, key, tb), isMain);
      if (glFx.length) applyGlEffects(layer, c, local, clipDuration(c));
      if (c.mask) {
        lc.save();
        lc.globalCompositeOperation = 'destination-in';
        lc.drawImage(this.maskCanvas(c.id, c.mask, w, h), 0, 0, w, h);
        lc.restore();
      }
      if (quad) {
        c2d.setTransform(1, 0, 0, 1, 0, 0);
        const out = warper().warp(layer, quad, W, H);
        if (out) c2d.drawImage(out, 0, 0);
      } else {
        this.neonUnder(c2d, c, t, layer, -pl.w / 2, -pl.h / 2, pl.w, pl.h);
        c2d.drawImage(layer, -pl.w / 2, -pl.h / 2, pl.w, pl.h);
      }
    } else {
      this.neonUnder(c2d, c, t, img, -pl.w / 2, -pl.h / 2, pl.w, pl.h);
      c2d.filter = colorFilter;
      c2d.drawImage(img, -pl.w / 2, -pl.h / 2, pl.w, pl.h);
    }
    c2d.restore();
    if (isMain) drawMainBars(c2d, c, W, H);
  }

  /** Корректирующий слой: всё, что уже нарисовано, — через цвет, кривые, эффекты и маску слоя; прозрачность — сила. */
  private drawAdjust(ctx: CanvasRenderingContext2D, c0: MediaClip, t: number): void {
    const c = adjustClipForRender(c0);
    const { W, H } = this;
    const local = t - c.start;
    const D = clipDuration(c);
    const ga = clipAnimAt(c, local, D);
    const alpha = Math.min(1, mediaPropsAt(c, t).opacity * ga.opacity);
    if (alpha <= 0.001) return;
    const layer = this.canvasFor(`${c.id}:adj`, W, H);
    const lc = layer.getContext('2d', { willReadFrequently: true })!;
    lc.save();
    lc.setTransform(1, 0, 0, 1, 0, 0);
    lc.globalCompositeOperation = 'copy';
    lc.filter = this.colorFilter(c.id);
    lc.drawImage(ctx.canvas, 0, 0, W, H);
    lc.restore();
    const cube = lutFor(c.grade?.lut?.path, this.readLut);
    if (gradeActive(c.grade, !!cube, c.color)) this.grader().apply(layer, c.grade ?? {}, cube, c.color);
    if (sortedEffects(c.effects).length) applyPixelEffects(layer, c, local, (l, key, tb) => this.grader().applyTable(l, key, tb), false);
    if (glEffectsOf(c.effects).length) applyGlEffects(layer, c, local, D);
    if (c.mask) {
      lc.save();
      lc.globalCompositeOperation = 'destination-in';
      lc.drawImage(this.maskCanvas(c.id, c.mask, W, H), 0, 0, W, H);
      lc.restore();
    }
    const g = fxGeometry(c.effects, local, D);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(W / 2 + g.dx * W, H / 2 + g.dy * H);
    if (g.drot) ctx.rotate((g.drot * Math.PI) / 180);
    if (g.scale !== 1) ctx.scale(g.scale, g.scale);
    ctx.drawImage(layer, -W / 2, -H / 2, W, H);
    ctx.restore();
  }

  /** 3D-фото: точки сдвигаются по глубине — та же функция, что даёт карты сдвига для экспорта. */
  private depthCache = new Map<string, Uint8Array>();
  private apply3d(layer: HTMLCanvasElement, p: Photo3d, u: number): void {
    const img = this.paintFor(p.depth);
    if (!img) return;
    const w = layer.width, h = layer.height;
    const key = `${p.depth}:${w}x${h}`;
    let depth = this.depthCache.get(key);
    if (!depth) {
      const dc = this.canvasFor('p3:depth', w, h).getContext('2d', { willReadFrequently: true })!;
      dc.globalCompositeOperation = 'copy';
      dc.drawImage(img, 0, 0, w, h);
      const px = dc.getImageData(0, 0, w, h).data;
      depth = new Uint8Array(w * h);
      for (let i = 0; i < depth.length; i++) depth[i] = px[i * 4];
      if (this.depthCache.size > 8) this.depthCache.clear();
      this.depthCache.set(key, depth);
    }
    const lc = layer.getContext('2d', { willReadFrequently: true })!;
    const src = lc.getImageData(0, 0, w, h);
    const dst = new ImageData(w, h);
    displaceRgba(src.data, dst.data, depth, w, h, motionAt(p.motion, p.amount, u), MAX_SHIFT * (w / Math.max(1, p.w)));
    lc.putImageData(dst, 0, 0);
  }

  /** Скрыть лица и номера: размытая (мозаика, плашка) копия слоя по маске — той же, что в экспорте. */
  private applyBlurs(layer: HTMLCanvasElement, c: MediaClip, srcT: number): void {
    const w = layer.width, h = layer.height;
    const short = Math.min(w, h);
    const lc = layer.getContext('2d')!;
    for (const g of blurGroups(c.blurs)) {
      const ms = maskSize(w, h);
      const bytes = blurMaskBytes(g.regions, srcT, ms.w, ms.h);
      let any = false;
      for (let i = 0; i < bytes.length; i++) if (bytes[i]) { any = true; break; }
      if (!any) continue;
      const mk = this.canvasFor(`${c.id}:bmask`, ms.w, ms.h);
      const img = new ImageData(ms.w, ms.h);
      for (let i = 0; i < bytes.length; i++) img.data[i * 4 + 3] = bytes[i];
      mk.getContext('2d')!.putImageData(img, 0, 0);
      const tmp = this.canvasFor(`${c.id}:blur`, w, h);
      const tc = tmp.getContext('2d')!;
      tc.save();
      tc.globalCompositeOperation = 'copy';
      if (g.style === 'pixel') {
        const B = Math.max(2, Math.round(short * mosaicBlock(g.strength)));
        const sw = Math.max(1, Math.round(w / B)), sh = Math.max(1, Math.round(h / B));
        const small = this.canvasFor(`${c.id}:bpix`, sw, sh);
        const sc = small.getContext('2d')!;
        sc.globalCompositeOperation = 'copy';
        sc.imageSmoothingEnabled = true;
        sc.imageSmoothingQuality = 'high';
        sc.drawImage(layer, 0, 0, sw, sh);
        tc.imageSmoothingEnabled = false;
        tc.drawImage(small, 0, 0, w, h);
      } else if (g.style === 'black') {
        tc.drawImage(layer, 0, 0);
        tc.globalCompositeOperation = 'source-in';
        tc.fillStyle = '#000';
        tc.fillRect(0, 0, w, h);
      } else {
        // boxblur в экспорте (радиус R, 2 прохода) ≈ гаусс с σ = R·√(2/3)
        tc.filter = `blur(${(short * blurRadius(g.strength) * 0.816).toFixed(1)}px)`;
        tc.drawImage(layer, 0, 0);
      }
      tc.restore();
      tc.save();
      tc.globalCompositeOperation = 'destination-in';
      tc.imageSmoothingEnabled = true;
      tc.drawImage(mk, 0, 0, w, h);
      tc.restore();
      lc.save();
      lc.globalCompositeOperation = 'source-over';
      lc.drawImage(tmp, 0, 0);
      lc.restore();
    }
  }

  /** Неоновый контур под вырезанным человеком: его силуэт цвета неона, размытый (сильнее на долю такта). */
  private neonUnder(c2d: CanvasRenderingContext2D, c: MediaClip, t: number, img: CanvasImageSource, x: number, y: number, w: number, h: number): void {
    const n = c.person?.layer ? c.person.neon : undefined;
    if (!n) return;
    const k = neonPulse(t, this.beats, n.pulse);
    const px = Math.max(1, n.width * unitScale(this.W, this.H));
    const sil = this.canvasFor(`${c.id}:neon`, Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
    const sc = sil.getContext('2d')!;
    sc.save();
    sc.globalCompositeOperation = 'copy';
    sc.drawImage(img, 0, 0, sil.width, sil.height);
    sc.globalCompositeOperation = 'source-in';
    sc.fillStyle = n.color;
    sc.fillRect(0, 0, sil.width, sil.height);
    sc.restore();
    c2d.save();
    c2d.filter = 'none';
    c2d.globalAlpha = Math.min(1, c2d.globalAlpha * Math.min(1, 0.55 + 0.45 * k));
    c2d.shadowColor = n.color;
    for (const r of [px * 0.6 * k, px * 1.6 * k]) {
      c2d.shadowBlur = r;
      c2d.drawImage(sil, x, y, w, h);
    }
    c2d.restore();
  }

  private graderInst: GradeProcessor | null = null;
  private grader(): GradeProcessor { this.graderInst ??= new GradeProcessor(); return this.graderInst; }
  // карты кисти хромакея: путь → картинка (грузится один раз); livePaint — карта, которую сейчас рисуют в окне ластика
  private paints = new Map<string, { img: HTMLImageElement; ready: boolean }>();
  livePaint: { clipId: string; canvas: HTMLCanvasElement; ver: number } | null = null;
  private paintFor(path: string): HTMLImageElement | null {
    let e = this.paints.get(path);
    if (!e) {
      const img = new Image();
      img.crossOrigin = 'anonymous'; // иначе картинку нельзя отдать видеокарте
      e = { img, ready: false };
      this.paints.set(path, e);
      const ent = e;
      img.onload = () => { ent.ready = true; this.dirty = true; };
      img.onerror = () => { ent.ready = true; this.dirty = true; };
      img.src = this.mediaUrl(path);
    }
    return e.ready && e.img.naturalWidth ? e.img : null;
  }
  /** Показать карту кисти, пока её рисуют (null — убрать). */
  setLivePaint(p: { clipId: string; canvas: HTMLCanvasElement; ver: number } | null): void { this.livePaint = p; this.dirty = true; }
  private paintsPending(): boolean {
    for (const e of this.paints.values()) if (!e.ready) return true;
    return false;
  }
  private keyerInst: ChromaKeyer | null = null;
  private keyer(): ChromaKeyer { this.keyerInst ??= new ChromaKeyer(); return this.keyerInst; }
  private canvases = new Map<string, HTMLCanvasElement>();
  private canvasFor(key: string, w: number, h: number): HTMLCanvasElement {
    let cv = this.canvases.get(key);
    if (!cv) { cv = document.createElement('canvas'); this.canvases.set(key, cv); }
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    return cv;
  }
  private maskKeys = new Map<string, string>();
  /** Маска считается той же функцией, что и PNG для экспорта; пересчёт — только при смене размера или формы. */
  private maskCanvas(id: string, m: Mask, w: number, h: number): HTMLCanvasElement {
    const mw = Math.max(1, Math.min(w, 960));
    const mh = Math.max(1, Math.round((h * mw) / w));
    const key = `${JSON.stringify(m)}:${mw}x${mh}`;
    const cv = this.canvasFor(`${id}:mask`, mw, mh);
    if (this.maskKeys.get(id) === key) return cv;
    const bytes = maskBytes(m, mw, mh);
    const img = new ImageData(mw, mh);
    for (let i = 0; i < bytes.length; i++) { img.data[i * 4 + 3] = bytes[i]; }
    cv.getContext('2d')!.putImageData(img, 0, 0);
    this.maskKeys.set(id, key);
    return cv;
  }

  /** Ждём загрузку и перемотку, чтобы не показать кадр из другого куска того же файла.
   * Ошибка загрузки одного слоя не должна замораживать остальные. */
  private framePending(clipId: string): boolean {
    const cur = this.media.get(`${clipId}:v`);
    if (!cur) return true;
    const e = !cur.ready && cur.fallback?.ready ? cur.fallback : cur;
    if (e.kind === 'image') {
      const img = e.el as HTMLImageElement;
      return !img.complete || (!e.ready && !!img.naturalWidth);
    }
    const v = e.el as HTMLVideoElement;
    return !v.error && (!e.ready || v.readyState < 2 || v.seeking || !v.videoWidth);
  }
  private holdSince = 0;
  private waitingFor?: string;
  private drewOnce = false;
  /** Сколько можно держать прошлый кадр, пока новый не готов (дальше — рисуем как есть, например без пропавшего файла). */
  private static readonly HOLD_MAX = 1500;

  /** Рисует кадр. false — кадр отложен: видео ещё не готово, на экране остаётся прошлый (вместо чёрного). */
  private render(t: number): boolean {
    const p = this.project!;
    const { ctx, W, H } = this;
    if (!W || !H) return true;
    // В быстрой нарезке следующий клип может начаться до готовности предыдущего.
    // Таймаут старого декодера не должен заставлять рисовать ещё пустой новый.
    const visible = this.index.frame(t, EPS);
    const waiting = this.drewOnce ? this.visibleClips(visible).find((id) => this.framePending(id)) : undefined;
    if (waiting) {
      const now = performance.now();
      if (waiting !== this.waitingFor) { this.waitingFor = waiting; this.holdSince = now; }
      if (now - this.holdSince < PreviewEngine.HOLD_MAX) return false;
    } else this.waitingFor = undefined;
    this.drewOnce = true;
    ctx.save();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    const act = visible.filter(x => x.track.kind === 'main');
    if (act.length >= 2) {
      const A = act[0].clip as MediaClip;
      const B = act[1].clip as MediaClip;
      const tr = A.transitionOut;
      const aA = act[0].asset;
      const aB = act[1].asset;
      const ca = this.layerA.getContext('2d')!;
      const cb = this.layerB.getContext('2d')!;
      if (aA) this.drawLayer(ca, A, aA, true, t);
      if (aB) this.drawLayer(cb, B, aB, true, t);
      if (tr) drawAnyTransition(ctx, tr.type, (t - B.start) / tr.duration, this.layerA, this.layerB, W, H, this.scratch, tr.params);
      else ctx.drawImage(this.layerB, 0, 0);
    } else if (act.length === 1) {
      const c = act[0].clip as MediaClip;
      const a = act[0].asset;
      if (a?.adjust) this.drawAdjust(ctx, c, t);
      else if (a) this.drawLayer(ctx, c, a, true, t);
    }
    for (const { track, clip: c, asset: a } of visible) {
      if (track.kind === 'main') continue;
      if (c.type === 'text') drawText(ctx, c, W, H, t - c.start);
      else if (a?.adjust) this.drawAdjust(ctx, c, t);
      else if (a && a.kind !== 'audio') this.drawLayer(ctx, c, a, false, t);
    }
    // Частицы рисуются поверх всех слоёв.
    for (const { track, clip: c } of visible) {
      if (track.kind === 'text' || c.type !== 'media') continue;
      const pe = particleEffects(c.effects);
      if (pe.length) drawParticles(ctx, pe, t - c.start, W, H);
    }
    // полоска прогресса
    const bar = p.settings.progress;
    if (bar) {
      const b = progressBox(W, H, bar, t, this.index.duration);
      ctx.fillStyle = bar.color;
      ctx.fillRect(b.x, b.y, b.w, b.h);
    }
    // свой логотип — поверх всего
    const lg = p.settings.logo;
    if (lg && this.logoImg?.complete && this.logoImg.naturalWidth) {
      const b = logoBox(W, H, lg);
      ctx.globalAlpha = Math.min(1, Math.max(0, lg.opacity));
      ctx.drawImage(this.logoImg, b.x, b.y, b.w, b.h);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    return true;
  }
}
