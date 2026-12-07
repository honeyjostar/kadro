import { tx } from '../../shared/i18n';
import { txj } from '../txj';
import { Camera, Fullscreen, Maximize2, Minimize2, Pause, Play, SkipBack, SkipForward, Upload } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { placeOnCanvas, stretchedSize } from '../../shared/geometry';
import { mediaPropsAt } from '../../shared/anim';
import { textBounds } from '../../shared/textRender';
import { propValue, writeProps } from '../animEdit';
import { activeClipsAt, projectDuration, updateClip } from '../../shared/timeline';
import type { Clip, MediaClip, Project, TextClip } from '../../shared/types';
import { followObject, hideObject, pickAndImport, PLAY_SPEEDS, saveFrame } from '../actions';
import { boxAt } from '../../shared/blur';
import { mediaKeyTime } from '../../shared/anim';
import { PreviewEngine } from '../engine/preview';
import { api, getState, useStore, type PreviewQuality } from '../store';

const PREVIEW_SCALE: Record<PreviewQuality, number> = { auto: 1, high: 1, medium: 0.6, low: 0.4 };
const PREVIEW_CAP: Record<PreviewQuality, number> = { auto: 1080, high: 1080, medium: 720, low: 480 };
import { fmtTime } from '../util';
import { FormatMenu } from './FormatMenu';
import { PLATFORMS, SAFE_ZONES, isVertical, type Platform } from '../../shared/safezones';

interface Box { id: string; cx: number; cy: number; w: number; h: number; rot: number; kind: 'media' | 'text'; pin?: number[] }

const measure = document.createElement('canvas').getContext('2d')!;

/** Рамка клипа в координатах окна просмотра в момент t (с учётом анимации). */
function boxOf(p: Project, c: Clip, W: number, H: number, t: number): Box | null {
  if (c.type === 'text') {
    const b = textBounds(measure, c, W, H, t - c.start);
    return { id: c.id, cx: b.cx, cy: b.cy, w: b.w, h: b.h, rot: b.rotation, kind: 'text' };
  }
  const a = p.assets.find((x) => x.id === c.assetId);
  if (!a || a.kind === 'audio') return null;
  if (c.pin) {
    // «Углы»: рамка — по четырём точкам
    const xs = [c.pin[0], c.pin[2], c.pin[4], c.pin[6]].map((v) => v * W);
    const ys = [c.pin[1], c.pin[3], c.pin[5], c.pin[7]].map((v) => v * H);
    const x0 = Math.min(...xs); const x1 = Math.max(...xs); const y0 = Math.min(...ys); const y1 = Math.max(...ys);
    return { id: c.id, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, rot: 0, kind: 'media', pin: c.pin };
  }
  const mp = mediaPropsAt(c, t);
  const ss = stretchedSize(a.width, a.height, c.stretch);
  const pl = placeOnCanvas(W, H, ss.w, ss.h, c.fit, { x: mp.x, y: mp.y, scale: mp.scale, rotation: mp.rotation });
  return { id: c.id, cx: pl.cx, cy: pl.cy, w: pl.w, h: pl.h, rot: pl.rotation, kind: 'media' };
}

function inside(b: Box, x: number, y: number): boolean {
  const r = (-b.rot * Math.PI) / 180;
  const dx = x - b.cx;
  const dy = y - b.cy;
  const lx = dx * Math.cos(r) - dy * Math.sin(r);
  const ly = dx * Math.sin(r) + dy * Math.cos(r);
  return Math.abs(lx) <= b.w / 2 && Math.abs(ly) <= b.h / 2;
}

// окно плеера — для полноэкранного режима по клавише F и из поиска
let fsTarget: HTMLElement | null = null;
/** Плеер на весь экран; уже на весь экран — обратно. */
export function togglePlayerFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  else void fsTarget?.requestFullscreen().catch(() => undefined);
}

export function Player() {
  const project = useStore((s) => s.project);
  const playing = useStore((s) => s.playing);
  const playRate = useStore((s) => s.playRate);
  const playSpeed = useStore((s) => s.playSpeed);
  const playhead = useStore((s) => s.playhead);
  const selection = useStore((s) => s.selection);
  const recording = useStore((s) => s.recording);
  const safeZone = useStore((s) => s.safeZone);
  const wide = useStore((s) => s.wide);
  const vertical = useStore((s) => isVertical(s.project.settings.width, s.project.settings.height));
  const areaRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => { fsTarget = wrapRef.current; return () => { if (fsTarget === wrapRef.current) fsTarget = null; }; }, []);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<PreviewEngine | null>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const [guides, setGuides] = useState<{ v: boolean; h: boolean }>({ v: false, h: false });
  const [fontsTick, setFontsTick] = useState(0);
  const { width: PW, height: PH } = project.settings;
  const duration = projectDuration(project);

  // движок превью живёт всё время работы окна
  useEffect(() => {
    const eng = new PreviewEngine(canvasRef.current!, api.mediaUrl, api.readLut);
    engineRef.current = eng;
    (window as unknown as { __kadroEngine: PreviewEngine }).__kadroEngine = eng;
    eng.onTime = (t) => getState().setPlayhead(t);
    eng.onEnded = () => getState().setPlaying(false);
    eng.setProject(getState().project);
    eng.seek(getState().playhead);
    const unsub = useStore.subscribe((s, prev) => {
      if (s.project !== prev.project) eng.setProject(s.project);
      if (s.playRate !== prev.playRate) eng.setRate(s.playRate);
      if (s.playing !== prev.playing) {
        if (s.playing) {
          if (projectDuration(s.project) <= 0) queueMicrotask(() => getState().setPlaying(false));
          else void eng.play(s.playhead);
        } else eng.pause();
      }
      if (s.playhead !== prev.playhead && Math.abs(s.playhead - eng.time) > 1e-3) eng.seek(s.playhead);
      if (s.recording !== prev.recording) eng.setMuted(!!s.recording?.muted);
    });
    document.fonts.addEventListener('loadingdone', () => { setFontsTick((n) => n + 1); eng.setProject(getState().project); });
    return () => { unsub(); eng.destroy(); };
  }, []);

  useLayoutEffect(() => {
    const el = areaRef.current!;
    const ro = new ResizeObserver(() => setArea({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setArea({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // размер кадра в окне: вписываем пропорции проекта
  const k = PW / PH;
  const availW = Math.max(40, area.w - 28);
  const availH = Math.max(40, area.h - 28);
  const dispW = Math.floor(Math.min(availW, availH * k));
  const dispH = Math.floor(dispW / k);

  // качество превью: холст плеера считается в меньшем размере и растягивается — быстрее на слабом компьютере
  const quality = useStore((s) => s.previewQuality);
  const lowEnd = useStore((s) => s.lowEnd);
  useEffect(() => {
    // слабый ПК: без «ретины» (×2 пикселей) и не больше 720p в «Авто» — кадр считается в 2–4 раза быстрее
    const dpr = lowEnd ? 1 : Math.min(2, window.devicePixelRatio || 1);
    const k = PREVIEW_SCALE[quality];
    let cw = dispW * dpr * k;
    let ch = dispH * dpr * k;
    const short = Math.min(cw, ch);
    const cap = lowEnd && quality === 'auto' ? 720 : PREVIEW_CAP[quality];
    if (short > cap) { cw = (cw * cap) / short; ch = (ch * cap) / short; }
    engineRef.current?.setAdaptive(quality === 'auto');
    engineRef.current?.setSize(cw, ch);
  }, [dispW, dispH, quality, lowEnd]);

  // рамка выделенного клипа, если он виден в текущий момент
  const box = useMemo(() => {
    void fontsTick;
    if (selection.length !== 1 || !dispW) return null;
    const act = activeClipsAt(project, playhead).find((x) => x.clip.id === selection[0]);
    if (!act || act.track.kind === 'audio') return null;
    return boxOf(project, act.clip, dispW, dispH, playhead);
  }, [project, playhead, selection, dispW, dispH, fontsTick]);

  // «Скрыть»: рамки областей и обводка предмета мышью
  const blurShow = useStore((s) => s.blurShow);
  const blurDraw = useStore((s) => s.blurDraw);
  const followDraw = useStore((s) => s.followDraw);
  const [drawRect, setDrawRect] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const hideAt = useMemo(() => {
    const id = blurDraw ?? blurShow;
    if (!id || !dispW) return null;
    const act = activeClipsAt(project, playhead).find((x) => x.clip.id === id);
    if (!act || act.clip.type !== 'media') return null;
    const b = boxOf(project, act.clip, dispW, dispH, playhead);
    return b ? { b, clip: act.clip } : null;
  }, [project, playhead, blurShow, blurDraw, dispW, dispH]);
  /** Точка окна просмотра → доли кадра клипа (с учётом поворота рамки). */
  const toLocal = (b: Box, x: number, y: number) => {
    const r = (-b.rot * Math.PI) / 180;
    const dx = x - b.cx, dy = y - b.cy;
    return { u: (dx * Math.cos(r) - dy * Math.sin(r)) / b.w + 0.5, v: (dx * Math.sin(r) + dy * Math.cos(r)) / b.h + 0.5 };
  };
  /** «Следовать за объектом»: рамка на холсте → видео под ней → трекер. */
  const startFollowDraw = (e: React.PointerEvent) => {
    if (e.button !== 0 || !followDraw) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = wrapRef.current!.getBoundingClientRect();
    const x0 = e.clientX - rect.left, y0 = e.clientY - rect.top;
    setDrawRect({ x0, y0, x1: x0, y1: y0 });
    const fd = followDraw;
    const move = (ev: PointerEvent) => setDrawRect({ x0, y0, x1: ev.clientX - rect.left, y1: ev.clientY - rect.top });
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDrawRect(null);
      const x1 = ev.clientX - rect.left, y1 = ev.clientY - rect.top;
      if (Math.abs(x1 - x0) < 6 || Math.abs(y1 - y0) < 6) return;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      const p = getState().project;
      const T = getState().playhead;
      const under = activeClipsAt(p, T)
        .filter((a) => a.clip.id !== fd.id && a.clip.type === 'media' && a.track.kind !== 'audio' && !a.track.hidden && p.assets.find((x) => x.id === (a.clip as MediaClip).assetId)?.kind === 'video')
        .sort((a, b) => p.tracks.indexOf(b.track) - p.tracks.indexOf(a.track))
        .find((a) => { const b = boxOf(p, a.clip, dispW, dispH, T); return !!b && inside(b, cx, cy); });
      getState().setFollowDraw(null);
      if (!under) { getState().toast(tx('Под рамкой нет видео — обведи объект на видео')); return; }
      void followObject(fd.id, under.clip.id, { x: cx / dispW, y: cy / dispH, w: Math.abs(x1 - x0) / dispW, h: Math.abs(y1 - y0) / dispH }, fd.scale);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const startBlurDraw = (e: React.PointerEvent) => {
    if (e.button !== 0 || !hideAt) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = wrapRef.current!.getBoundingClientRect();
    const x0 = e.clientX - rect.left, y0 = e.clientY - rect.top;
    setDrawRect({ x0, y0, x1: x0, y1: y0 });
    const move = (ev: PointerEvent) => setDrawRect({ x0, y0, x1: ev.clientX - rect.left, y1: ev.clientY - rect.top });
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDrawRect(null);
      const x1 = ev.clientX - rect.left, y1 = ev.clientY - rect.top;
      if (Math.abs(x1 - x0) < 6 || Math.abs(y1 - y0) < 6) return;
      const pts = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => toLocal(hideAt.b, x, y));
      const us = pts.map((q) => q.u), vs = pts.map((q) => q.v);
      const u0 = Math.max(0, Math.min(...us)), u1 = Math.min(1, Math.max(...us));
      const v0 = Math.max(0, Math.min(...vs)), v1 = Math.min(1, Math.max(...vs));
      if (u1 - u0 < 0.005 || v1 - v0 < 0.005) return;
      getState().setBlurDraw(null);
      void hideObject(hideAt.clip.id, { x: (u0 + u1) / 2, y: (v0 + v1) / 2, w: u1 - u0, h: v1 - v0 });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const selectAt = (x: number, y: number) => {
    const p = getState().project;
    const act = activeClipsAt(p, getState().playhead);
    const ordered = [...act].filter((a) => a.track.kind !== 'audio' && !a.track.hidden)
      .sort((a, b) => p.tracks.indexOf(b.track) - p.tracks.indexOf(a.track));
    for (const a of ordered) {
      const b = boxOf(p, a.clip, dispW, dispH, getState().playhead);
      if (b && inside(b, x, y)) { getState().select([a.clip.id]); return a.clip; }
    }
    getState().select([]);
    return null;
  };

  /** Перетаскивание: move — сдвиг, scale — угол рамки, rotate — поворот. */
  const startDrag = (e: React.PointerEvent, mode: 'move' | 'scale' | 'rotate' | 'stretchX' | 'stretchY', clipArg?: Clip) => {
    const p0 = getState().project;
    const id = clipArg?.id ?? selection[0];
    const f = p0.tracks.flatMap((t) => t.clips).find((c) => c.id === id);
    if (!f) return;
    e.stopPropagation();
    e.preventDefault();
    getState().setPlaying(false);
    const rect = wrapRef.current!.getBoundingClientRect();
    const ph = getState().playhead;
    const b0 = boxOf(p0, f, dispW, dispH, ph);
    if (!b0) return;
    const x0 = e.clientX - rect.left;
    const y0 = e.clientY - rect.top;
    const d0 = Math.max(4, Math.hypot(x0 - b0.cx, y0 - b0.cy));
    const a0 = Math.atan2(y0 - b0.cy, x0 - b0.cx);
    const key = `${mode}-${id}-${Date.now()}`;
    let moved = false;
    const move = (ev: PointerEvent) => {
      const x = ev.clientX - rect.left;
      const y = ev.clientY - rect.top;
      if (!moved && Math.hypot(x - x0, y - y0) < 2) return;
      moved = true;
      if (mode === 'move' && f.type === 'media' && f.pin) {
        // «Углы»: двигаем все четыре точки вместе
        const dx = (x - x0) / dispW;
        const dy = (y - y0) / dispH;
        const pin = f.pin.map((v, i) => Math.round((v + (i % 2 ? dy : dx)) * 1e4) / 1e4) as MediaClip['pin'];
        getState().commit((p) => updateClip(p, id, { pin }), key);
      } else if (mode === 'move') {
        let cx = (b0.cx + (x - x0)) / dispW;
        let cy = (b0.cy + (y - y0)) / dispH;
        const snapV = Math.abs(cx - 0.5) < 0.012;
        const snapH = Math.abs(cy - 0.5) < 0.012;
        if (snapV) cx = 0.5;
        if (snapH) cy = 0.5;
        setGuides({ v: snapV, h: snapH });
        // у текста x, y — центр в долях холста, у видео — смещение центра от середины
        const vals = f.type === 'text' ? { x: cx, y: cy } : { x: cx - 0.5, y: cy - 0.5 };
        getState().commit((p) => writeProps(p, f, vals, ph), key);
      } else if (mode === 'scale') {
        const r = Math.hypot(x - b0.cx, y - b0.cy) / d0;
        if (f.type === 'text' && !(f.keyframes?.scale?.length)) {
          const size = Math.round(Math.min(400, Math.max(8, f.style.size * r)));
          getState().commit((p) => updateClip(p, id, { style: { ...f.style, size } } as Partial<TextClip>), key);
        } else {
          const scale = Math.min(10, Math.max(0.05, propValue(f, 'scale', ph) * r));
          getState().commit((p) => writeProps(p, f, { scale: Math.round(scale * 1000) / 1000 }, ph), key);
        }
      } else if ((mode === 'stretchX' || mode === 'stretchY') && f.type === 'media') {
        // боковая ручка: растянуть по ширине или высоте (в осях рамки, центр на месте)
        const r = (b0.rot * Math.PI) / 180;
        const dx = x - b0.cx; const dy = y - b0.cy;
        const along = mode === 'stretchX' ? Math.abs(dx * Math.cos(r) + dy * Math.sin(r)) / Math.max(4, b0.w / 2) : Math.abs(-dx * Math.sin(r) + dy * Math.cos(r)) / Math.max(4, b0.h / 2);
        const s0 = f.stretch ?? { x: 1, y: 1 };
        const v = Math.round(Math.min(5, Math.max(0.1, (mode === 'stretchX' ? s0.x : s0.y) * along)) * 1000) / 1000;
        const next = mode === 'stretchX' ? { x: v, y: s0.y } : { x: s0.x, y: v };
        getState().commit((p) => updateClip(p, id, { stretch: next }), key);
      } else if (mode === 'rotate') {
        let deg = propValue(f, 'rotation', ph) + ((Math.atan2(y - b0.cy, x - b0.cx) - a0) * 180) / Math.PI;
        deg = ((deg + 540) % 360) - 180;
        const near = Math.round(deg / 90) * 90;
        if (Math.abs(deg - near) < 4) deg = near;
        getState().commit((p) => writeProps(p, f, { rotation: Math.round(deg * 10) / 10 }, ph), key);
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setGuides({ v: false, h: false });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** «Углы»: тянем одну из четырёх точек. */
  const startPinDrag = (e: React.PointerEvent, corner: number) => {
    const c0 = getState().project.tracks.flatMap((t) => t.clips).find((c) => c.id === selection[0]);
    if (!c0 || c0.type !== 'media' || !c0.pin) return;
    e.stopPropagation();
    e.preventDefault();
    getState().setPlaying(false);
    const rect = wrapRef.current!.getBoundingClientRect();
    const key = `pin-${c0.id}-${Date.now()}`;
    const move = (ev: PointerEvent) => {
      const cur = getState().project.tracks.flatMap((t) => t.clips).find((c) => c.id === c0.id);
      if (!cur || cur.type !== 'media' || !cur.pin) return;
      const pin = [...cur.pin] as NonNullable<MediaClip['pin']>;
      pin[corner * 2] = Math.round(((ev.clientX - rect.left) / dispW) * 1e4) / 1e4;
      pin[corner * 2 + 1] = Math.round(((ev.clientY - rect.top) / dispH) * 1e4) / 1e4;
      getState().commit((p) => updateClip(p, c0.id, { pin }), key);
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onStageDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const rect = wrapRef.current!.getBoundingClientRect();
    const hit = selectAt(e.clientX - rect.left, e.clientY - rect.top);
    if (hit) startDrag(e, 'move', hit);
  };

  const toggle = () => { if (duration > 0) getState().setPlaying(!getState().playing); };
  const fps = project.settings.fps;
  const pending = project.assets.some((a) => a.proxy === 'pending');
  const empty = duration <= 0;

  return (
    <section className="stage">
      <div className="stage-area" ref={areaRef}>
        {playing && playRate !== 1 && (
          <span className="play-rate" data-testid="play-rate" title={tx('J / K / L — назад, пауза, вперёд')}>{playRate < 0 ? `◀ ${-playRate}×` : `${playRate}×`}</span>
        )}
        <div className="canvas-wrap" ref={wrapRef} style={{ width: dispW, height: dispH }} onPointerDown={onStageDown}
          onDoubleClick={() => { if (box?.kind === 'text') window.dispatchEvent(new CustomEvent('kadro:edit-text')); }}>
          <canvas ref={canvasRef} data-testid="preview" />
          {safeZone && vertical && (
            <div className="safe-zones" data-testid="safe-zones" aria-hidden>
              {SAFE_ZONES[safeZone].map((z) => (
                <div key={z.label} className="safe-zone" title={z.label} style={{ left: `${z.x * 100}%`, top: `${z.y * 100}%`, width: `${z.w * 100}%`, height: `${z.h * 100}%` }}>
                  <span>{z.short}</span>
                </div>
              ))}
            </div>
          )}
          {guides.v && <div className="guide v" />}
          {guides.h && <div className="guide h" />}
          {box?.pin && (
            <>
              <svg className="pin-outline" width={dispW} height={dispH} aria-hidden>
                <polygon points={[0, 1, 3, 2].map((i) => `${box.pin![i * 2] * dispW},${box.pin![i * 2 + 1] * dispH}`).join(' ')} />
              </svg>
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="pin-handle" style={{ left: box.pin![i * 2] * dispW, top: box.pin![i * 2 + 1] * dispH }}
                  onPointerDown={(e) => startPinDrag(e, i)} title={tx('Тяни угол картинки')} data-testid={`pin-${i}`} />
              ))}
            </>
          )}
          {box && !box.pin && !blurDraw && !followDraw && (
            <div className="sel-box" style={{ left: box.cx - box.w / 2, top: box.cy - box.h / 2, width: box.w, height: box.h, transform: box.rot ? `rotate(${box.rot}deg)` : undefined }}
              onPointerDown={(e) => startDrag(e, 'move')} data-testid="sel-box">
              {(['nw', 'ne', 'sw', 'se'] as const).map((c) => (
                <div key={c} className={`sel-handle ${c}`} onPointerDown={(e) => startDrag(e, 'scale')} title={tx('Тяни, чтобы изменить размер')} />
              ))}
              {box.kind === 'media' && (['e', 'w', 'n', 's'] as const).map((c) => (
                <div key={c} className={`sel-edge ${c}`} onPointerDown={(e) => startDrag(e, c === 'e' || c === 'w' ? 'stretchX' : 'stretchY')}
                  title={c === 'e' || c === 'w' ? tx('Тяни, чтобы растянуть по ширине') : tx('Тяни, чтобы растянуть по высоте')} data-testid={`edge-${c}`} />
              ))}
              <div className="sel-rotate" onPointerDown={(e) => startDrag(e, 'rotate')} title={tx('Тяни, чтобы повернуть')} />
            </div>
          )}
          {hideAt && !playing && (hideAt.clip.blurs ?? []).map((r) => {
            const bx = boxAt(r, mediaKeyTime(hideAt.clip, playhead));
            if (!bx) return null;
            const b = hideAt.b;
            const lx = (bx.x - 0.5) * b.w, ly = (bx.y - 0.5) * b.h;
            const a = (b.rot * Math.PI) / 180;
            const cx = b.cx + lx * Math.cos(a) - ly * Math.sin(a), cy = b.cy + lx * Math.sin(a) + ly * Math.cos(a);
            const w = bx.w * b.w, h = bx.h * b.h;
            return <div key={r.id} className={`blur-outline ${r.shape === 'rect' ? 'rect' : 'oval'} ${r.off ? 'off' : ''}`} data-testid="blur-outline"
              style={{ left: cx - w / 2, top: cy - h / 2, width: w, height: h, transform: b.rot ? `rotate(${b.rot}deg)` : undefined }} />;
          })}
          {(blurDraw || followDraw) && (
            <div className="blur-draw" onPointerDown={followDraw ? startFollowDraw : startBlurDraw} data-testid="blur-draw">
              {blurDraw && !hideAt && <span className="stage-chip">{tx('Поставь бегунок на этот клип, чтобы обвести предмет')}</span>}
              {followDraw && <span className="stage-chip">{tx('Обведи объект, за которым ехать. Esc — отмена')}</span>}
              {drawRect && (
                <div className="blur-draw-rect" style={{ left: Math.min(drawRect.x0, drawRect.x1), top: Math.min(drawRect.y0, drawRect.y1), width: Math.abs(drawRect.x1 - drawRect.x0), height: Math.abs(drawRect.y1 - drawRect.y0) }} />
              )}
            </div>
          )}
          {empty && (
            <div className="empty-stage">
              <h2>{tx('Начни с видео')}</h2>
              <p>{tx('Перетащи файлы в окно или нажми кнопку. Kadro понимает MP4, MOV, MKV, фото и музыку.')}</p>
              <div className="row-btns">
                <button className="btn primary" onClick={() => void pickAndImport({ mode: 'auto', at: 0 })} data-testid="empty-import"><Upload size={15} />{tx('Добавить файлы')}</button>
                <button className="btn" onClick={() => getState().setHome(true)} data-testid="empty-home">{tx('Демо и шаблоны')}</button>
              </div>
            </div>
          )}
        </div>
        {pending && <div className="stage-chip">{tx('Готовлю превью для тяжёлого видео…')}</div>}
        {safeZone && !vertical && !pending && !recording && <div className="stage-chip">{txj('Зоны {0} показываются для вертикального кадра 9:16', PLATFORMS.find((x) => x.id === safeZone)!.label)}</div>}
        {recording && <div className="stage-chip rec" data-testid="rec-chip"><span className="rec-dot blink" />{txj('Идёт запись голоса{0}', recording.muted ? tx(' · звук проекта выключен') : '')}</div>}
      </div>
      <div className="transport">
        <div className="transport-left">
          <div className="timecode" data-testid="timecode"><b>{fmtTime(playhead, fps, true)}</b> / {fmtTime(duration, fps, true)}</div>
          <select className="input aspect-select quality-select" value={quality} data-testid="preview-quality"
            title={tx('Качество превью в плеере. «Авто» само уменьшает картинку при воспроизведении, если компьютер не успевает; на экспорт не влияет')}
            onChange={(e) => getState().setPreviewQuality(e.target.value as PreviewQuality)}>
            <option value="auto">{tx('Превью: авто')}</option>
            <option value="high">{tx('Превью: высокое')}</option>
            <option value="medium">{tx('Превью: среднее')}</option>
            <option value="low">{tx('Превью: быстрое')}</option>
          </select>
          <select className="input aspect-select speed-select" value={playSpeed} data-testid="play-speed"
            title={tx('Скорость воспроизведения в плеере: медленнее — разглядеть момент, быстрее — пробежать длинное видео. Shift+< / Shift+>. На экспорт не влияет')}
            onChange={(e) => getState().setPlaySpeed(Number(e.target.value))}>
            {PLAY_SPEEDS.map((x) => <option key={x} value={x}>{x === 1 ? tx('Скорость: 1×') : `${x}×`}</option>)}
          </select>
        </div>
        <div className="transport-center">
          <button className="icon-btn" title={tx('В начало (Home)')} onClick={() => { getState().setPlaying(false); getState().setPlayhead(0); }}><SkipBack size={17} /></button>
          <button className="play-btn" onClick={toggle} title={tx('Пуск / пауза (пробел)')} data-testid="play">{playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" style={{ marginLeft: 2 }} />}</button>
          <button className="icon-btn" title={tx('В конец (End)')} onClick={() => { getState().setPlaying(false); getState().setPlayhead(duration); }}><SkipForward size={17} /></button>
        </div>
        <div className="transport-right">
          <select className="input aspect-select zone-select" value={safeZone ?? ''} data-testid="safe-zone"
            title={tx('Показать, где кнопки и подписи TikTok, Reels или Shorts закроют видео')}
            onChange={(e) => getState().setSafeZone((e.target.value || null) as Platform | null)}>
            <option value="">{tx('Зоны: нет')}</option>
            {PLATFORMS.map((x) => <option key={x.id} value={x.id}>{txj('Зоны {0}', x.label)}</option>)}
          </select>
          <FormatMenu />
          <button className="icon-btn" title={tx('Сохранить кадр картинкой (Shift+E)')} onClick={() => void saveFrame()} disabled={duration <= 0} data-testid="save-frame"><Camera size={16} /></button>
          <button className={`icon-btn ${wide ? 'on' : ''}`} onClick={() => getState().setWide(!wide)} data-testid="player-wide" aria-pressed={wide}
            title={wide ? tx('Обычный вид: вернуть боковые панели и таймлайн (Ctrl+\\)') : tx('Большой плеер: спрятать боковые панели и ужать таймлайн (Ctrl+\\)')}>{wide ? <Minimize2 size={16} /> : <Fullscreen size={16} />}</button>
          <button className="icon-btn" title={tx('Во весь экран (F)')} onClick={() => togglePlayerFullscreen()} data-testid="player-fullscreen"><Maximize2 size={16} /></button>
        </div>
      </div>
    </section>
  );
}
