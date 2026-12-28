// «Выделить объект» поверх плеера: навёл на видео — объект под курсором обводится (нейросеть смотрит на кадр один
// раз, дальше маска считается за доли секунды), кликнул — выбран. Shift+клик — добавить часть, Alt+клик или правая
// кнопка — убрать лишнее, колёсико — часть или целиком. Дальше — что с ним сделать: подсветить, затемнить всё
// вокруг, оставить цвет только ему, размыть фон, спрятать за него текст или вынести отдельным клипом.
import { tx } from '../../shared/i18n';
import { Droplets, Grid2X2, Layers, Moon, Palette, Sparkles, Type, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { activeClipsAt, sourceTimeAt } from '../../shared/timeline';
import { MASK_N, maskContour, smoothMask, type ObjPoint } from '../../shared/segment';
import { DIM_DEFAULT, GLOW_DEFAULT, OBJ_BLUR_DEFAULT, OBJ_HIDE_DEFAULT } from '../../shared/objectFx';
import { DEFAULT_TINT } from '../../shared/smartMask';
import type { MediaClip, ObjectFx, Project } from '../../shared/types';
import { cutObjectToLayer, objectBlocked, segFrameAt, segMaskAt, selectObject } from '../actions';
import { getState, useStore } from '../store';
import { boxOf, inside, toLocal, type Box } from './stageBox';

interface Frame { clipId: string; source: number; key: string }
interface Pick { clipId: string; source: number; points: ObjPoint[]; mask: Uint8Array; level: number | null }

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Видеоклип под точкой окна (верхний видимый). */
function clipUnder(p: Project, T: number, x: number, y: number, W: number, H: number): { clip: MediaClip; box: Box } | null {
  const act = activeClipsAt(p, T)
    .filter((a) => a.clip.type === 'media' && a.track.kind !== 'audio' && !a.track.hidden)
    .sort((a, b) => p.tracks.indexOf(b.track) - p.tracks.indexOf(a.track));
  for (const a of act) {
    const b = boxOf(p, a.clip, W, H, T);
    if (b && inside(b, x, y)) return objectBlocked(p, a.clip) ? null : { clip: a.clip as MediaClip, box: b };
  }
  return null;
}

/** Маска на холст: заливка внутри и контур по краю. */
function drawMask(c2d: CanvasRenderingContext2D, raw: Uint8Array, w: number, h: number, style: 'pick' | 'hover', accent: string): void {
  const mask = smoothMask(raw); // как будет в готовом видео: край гладкий
  const tile = document.createElement('canvas');
  tile.width = MASK_N; tile.height = MASK_N;
  const tc = tile.getContext('2d')!;
  const img = tc.createImageData(MASK_N, MASK_N);
  const [r, g, b] = style === 'pick' ? hexRgb(accent) : [255, 255, 255];
  const a = style === 'pick' ? 0.3 : 0.16;
  for (let i = 0; i < MASK_N * MASK_N; i++) {
    const v = mask[i] / 255;
    img.data[i * 4] = r; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = Math.round(255 * a * Math.max(0, Math.min(1, (v - 0.3) / 0.4)));
  }
  tc.putImageData(img, 0, 0);
  c2d.imageSmoothingEnabled = true;
  c2d.drawImage(tile, 0, 0, w, h);
  const seg = maskContour(mask);
  c2d.beginPath();
  for (let i = 0; i < seg.length; i += 4) { c2d.moveTo(seg[i] * w, seg[i + 1] * h); c2d.lineTo(seg[i + 2] * w, seg[i + 3] * h); }
  c2d.lineCap = 'round';
  if (style === 'pick') {
    c2d.save();
    c2d.shadowColor = accent; c2d.shadowBlur = 10;
    c2d.strokeStyle = accent; c2d.lineWidth = 3.5; c2d.stroke();
    c2d.restore();
    c2d.strokeStyle = '#ffffff'; c2d.lineWidth = 1.6; c2d.stroke();
  } else {
    c2d.setLineDash([6, 4]);
    c2d.strokeStyle = 'rgba(255,255,255,0.95)'; c2d.lineWidth = 1.6; c2d.stroke();
    c2d.setLineDash([]);
  }
}

function hexRgb(h: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
  const n = m ? parseInt(m[1], 16) : 0xff3d7f;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function ObjectPicker({ dispW, dispH }: { dispW: number; dispH: number }) {
  const on = useStore((s) => s.objTool);
  const project = useStore((s) => s.project);
  const playhead = useStore((s) => s.playhead);
  // первый раз: нейросеть выделения скачивается — показываем, сколько осталось, а не «смотрю на кадр»
  const prep = useStore((s) => Object.values(s.jobs).find((j) => j.id.startsWith('sp_')));
  const cut = useStore((s) => Object.values(s.jobs).find((j) => j.id.startsWith('oc_')));
  const [frame, setFrame] = useState<Frame | null>(null);
  const [looking, setLooking] = useState(false);
  const [hover, setHover] = useState<Uint8Array | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [running, setRunning] = useState(false);
  const [noVideo, setNoVideo] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const embedding = useRef<string | null>(null); // какой кадр сейчас смотрит нейросеть
  const latest = useRef<{ pts: ObjPoint[]; key: string } | null>(null);
  const inflight = useRef(false);
  const frameRef = useRef<Frame | null>(null);
  frameRef.current = frame;

  // бегунок сдвинулся или инструмент закрыли — прежний кадр и выбор уже не про то, что на экране
  useEffect(() => { setFrame(null); setHover(null); setPick(null); setLooking(false); embedding.current = null; latest.current = null; }, [playhead, on]);
  const away = useRef(false); // курсор ушёл с плеера — запоздалый ответ нейросети уже не рисуем

  const accent = useMemo(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ff3d7f', [on]);

  // рамка клипа, на котором выбираем (кадр уже смотрели)
  const target = useMemo(() => {
    const id = pick?.clipId ?? frame?.clipId;
    if (!id || !dispW) return null;
    const act = activeClipsAt(project, playhead).find((a) => a.clip.id === id);
    if (!act) return null;
    const b = boxOf(project, act.clip, dispW, dispH, playhead);
    return b ? { box: b, clip: act.clip as MediaClip } : null;
  }, [project, playhead, pick, frame, dispW, dispH]);

  // рисуем выбор и то, что под курсором
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || !target) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(target.box.w)), h = Math.max(1, Math.round(target.box.h));
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    const c2d = cv.getContext('2d')!;
    c2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    c2d.clearRect(0, 0, w, h);
    if (pick) drawMask(c2d, pick.mask, w, h, 'pick', accent);
    if (hover) drawMask(c2d, hover, w, h, 'hover', accent);
    cv.dataset.mask = pick ? 'pick' : hover ? 'hover' : '';
  }, [target, pick, hover, accent]);

  /** Маска под курсором: один запрос за раз, последний — свежий. */
  const pump = async () => {
    if (inflight.current) return;
    const job = latest.current;
    if (!job) return;
    inflight.current = true;
    latest.current = null;
    const r = await segMaskAt(job.key, job.pts).catch(() => null);
    inflight.current = false;
    if (frameRef.current?.key === job.key) {
      if (r) setHover(r.present && !away.current ? r.mask : null);
      else { setFrame(null); embedding.current = null; } // кадр забыт — посмотрим ещё раз
    }
    if (latest.current) void pump();
  };

  /** Кадр под курсором ещё не смотрели — смотрим (один раз на кадр). */
  const ensureFrame = (clip: MediaClip): Frame | null => {
    const source = r3(sourceTimeAt(clip, getState().playhead));
    const f = frameRef.current;
    if (f && f.clipId === clip.id && f.source === source) return f;
    const tag = `${clip.id}@${source}`;
    if (embedding.current === tag) return null;
    embedding.current = tag;
    setLooking(true);
    void segFrameAt(clip.id, source).then((key) => {
      if (embedding.current !== tag) return;
      setLooking(false);
      if (!key) { embedding.current = null; return; }
      setFrame({ clipId: clip.id, source, key });
    });
    return null;
  };

  const pointsFor = (u: number, v: number, e: { shiftKey: boolean; altKey: boolean }, base: Pick | null): ObjPoint[] => {
    const pt = { x: Math.max(0, Math.min(1, u)), y: Math.max(0, Math.min(1, v)) };
    if (base && e.shiftKey) return [...base.points, { ...pt, label: 1 }];
    if (base && e.altKey) return [...base.points, { ...pt, label: 0 }];
    return [{ ...pt, label: 1 }];
  };

  const local = (e: React.PointerEvent | React.WheelEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onMove = (e: React.PointerEvent) => {
    away.current = false;
    if (running) return;
    const { x, y } = local(e);
    const p = getState().project;
    const under = clipUnder(p, getState().playhead, x, y, dispW, dispH);
    setNoVideo(!under);
    if (!under) { setHover(null); return; }
    const f = ensureFrame(under.clip);
    if (!f) return;
    const { u, v } = toLocal(under.box, x, y);
    if (u < 0 || v < 0 || u > 1 || v > 1) { setHover(null); return; }
    latest.current = { key: f.key, pts: pointsFor(u, v, e, pick?.clipId === f.clipId ? pick : null) };
    void pump();
  };

  const choose = async (e: React.PointerEvent, negative: boolean) => {
    if (running) return;
    e.preventDefault();
    e.stopPropagation();
    const { x, y } = local(e);
    const p = getState().project;
    const under = clipUnder(p, getState().playhead, x, y, dispW, dispH);
    if (!under) { getState().toast(tx('Под курсором нет видео')); return; }
    const f = ensureFrame(under.clip);
    if (!f) return; // нейросеть ещё смотрит на кадр
    const { u, v } = toLocal(under.box, x, y);
    const base = pick?.clipId === f.clipId ? pick : null;
    const pts = negative && base ? pointsFor(u, v, { shiftKey: false, altKey: true }, base) : pointsFor(u, v, e, base);
    const level = base && pts.length > 1 ? null : base?.level ?? null;
    const r = await segMaskAt(f.key, pts, level);
    if (!r || !r.present) { getState().toast(tx('Здесь объект не нашёлся — кликни по самому предмету')); return; }
    setPick({ clipId: f.clipId, source: f.source, points: pts, mask: r.mask, level });
    setHover(null);
  };

  const onWheel = async (e: React.WheelEvent) => {
    if (!pick || !frame || running) return;
    e.preventDefault();
    const cur = pick.level ?? 1;
    const level = Math.max(0, Math.min(2, cur + (e.deltaY < 0 ? 1 : -1)));
    if (level === pick.level) return;
    const r = await segMaskAt(frame.key, pick.points, level);
    if (r) setPick({ ...pick, level, mask: r.mask });
  };

  const act = async (fx: ObjectFx | 'layer') => {
    if (!pick || running) return;
    setRunning(true);
    try {
      const ok = fx === 'layer'
        ? !!(await cutObjectToLayer(pick.clipId, pick.source, pick.points, pick.level))
        : await selectObject(pick.clipId, pick.source, pick.points, pick.level, fx);
      if (ok) {
        getState().setObjTool(false);
        if (fx !== 'layer' && fx.tint) {
          getState().setLeftTab('ai');
          requestAnimationFrame(() => document.querySelector('.smart-mask')?.scrollIntoView({ block: 'nearest' }));
        }
      }
    } finally { setRunning(false); }
  };

  // Esc — закрыть (сначала — снять выбор)
  useEffect(() => {
    if (!on) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      if (pick) setPick(null); else getState().setObjTool(false);
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [on, pick]);

  if (!on) return null;
  const b = target?.box;
  return (
    <div className={`obj-pick ${looking ? 'looking' : ''}`} data-testid="obj-pick"
      onPointerMove={onMove} onPointerLeave={() => { away.current = true; latest.current = null; setHover(null); }}
      onPointerDown={(e) => { if (e.button === 0) void choose(e, false); else if (e.button === 2) void choose(e, true); }}
      onContextMenu={(e) => e.preventDefault()} onWheel={(e) => void onWheel(e)}>
      {b && (
        <canvas ref={canvasRef} className="obj-mask" data-testid="obj-mask"
          style={{ left: b.cx - b.w / 2, top: b.cy - b.h / 2, width: b.w, height: b.h, transform: b.rot ? `rotate(${b.rot}deg)` : undefined }} />
      )}
      <span className="stage-chip obj-chip" data-testid="obj-chip">
        {running ? (cut ? `${tx('Kadro ведёт объект по всему клипу…')} ${Math.round(cut.progress * 100)}%` : tx('Kadro ведёт объект по всему клипу…'))
          : prep ? `${tx('Скачиваю нейросеть выделения (один раз)…')} ${Math.round(prep.progress * 100)}%`
          : looking ? tx('Смотрю на кадр…')
          : pick ? tx('Shift+клик — добавить, Alt+клик — убрать, колёсико — часть или целиком. Esc — отмена')
          : noVideo ? tx('Наведи на видео')
          : tx('Наведи на предмет и кликни. Esc — выйти')}
      </span>
      {pick && (
        <div className="obj-bar" data-testid="obj-bar" onPointerDown={(e) => e.stopPropagation()} onPointerMove={(e) => e.stopPropagation()}>
          <button className="btn primary" disabled={running} onClick={() => void act({ tint: { ...DEFAULT_TINT } })} data-testid="obj-smart" title={tx('Перекрасить объект и открыть настройки умной маски')}><Palette size={14} />{tx('Умная маска 2.0')}</button>
          <button className="btn" disabled={running} onClick={() => void act({ glow: { ...GLOW_DEFAULT } })} data-testid="obj-glow" title={tx('Светящийся контур вокруг объекта')}><Sparkles size={14} />{tx('Подсветить')}</button>
          <button className="btn" disabled={running} onClick={() => void act({ dim: DIM_DEFAULT })} data-testid="obj-dim" title={tx('Всё вокруг объекта темнее — как луч прожектора')}><Moon size={14} />{tx('Затемнить')}</button>
          <button className="btn" disabled={running} onClick={() => void act({ mono: true })} data-testid="obj-mono" title={tx('Всё вокруг — чёрно-белое, цвет только у объекта')}><Palette size={14} />{tx('Цвет только ему')}</button>
          <button className="btn" disabled={running} onClick={() => void act({ blur: OBJ_BLUR_DEFAULT })} data-testid="obj-blur" title={tx('Фон за объектом размыт')}><Droplets size={14} />{tx('Размыть фон')}</button>
          <button className="btn" disabled={running} onClick={() => void act({ pixelate: OBJ_HIDE_DEFAULT, objectBlur: undefined })} data-testid="obj-hide" title={tx('Проверь весь ролик вручную, особенно края и переходы. Маска может пропустить детали или целые кадры.')}><Grid2X2 size={14} />{tx('Скрыть объект')}</button>
          <button className="btn" disabled={running} onClick={() => void act({ front: true })} data-testid="obj-front" title={tx('Надписи — за объектом, субтитры — всё равно сверху')}><Type size={14} />{tx('Текст за ним')}</button>
          <button className="btn" disabled={running} onClick={() => void act('layer')} data-testid="obj-layer" title={tx('Объект — отдельным клипом на дорожке выше: двигать, увеличивать, добавлять эффекты')}><Layers size={14} />{tx('Отдельно')}</button>
          <button className="icon-btn" disabled={running} onClick={() => setPick(null)} title={tx('Снять выбор (Esc)')} data-testid="obj-clear"><X size={14} /></button>
        </div>
      )}
    </div>
  );
}
