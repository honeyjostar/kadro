import { Pause, Play, Repeat, SkipBack, Volume2, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { tx } from '../../shared/i18n';
import { projectDuration } from '../../shared/timeline';
import type { Project } from '../../shared/types';
import { PreviewEngine } from '../engine/preview';
import { api, useStore } from '../store';
import { fmtTime } from '../util';
import './RecutPlayer.css';

/** У сравнения свои плеер и курсор. Просмотр версии не затрагивает проект и историю редактора. */
export function RecutPlayer({ project, from, to, cue }: { project: Project; from: number; to: number; cue?: { t: number } }) {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const defs = useRef<SVGDefsElement>(null);
  const engine = useRef<PreviewEngine | null>(null);
  const previousCue = useRef<typeof cue>(undefined);
  const lowEnd = useStore((s) => s.lowEnd);
  const { width, height, fps } = project.settings;
  const duration = useMemo(() => projectDuration(project), [project]);
  const start = Math.min(duration, Math.max(0, from));
  const end = Math.max(start, Math.min(duration, to));
  // Конец диапазона уже принадлежит следующему плану.
  const last = Math.max(start, end - 1 / fps);
  const [time, setTime] = useState(start);
  const [playing, setPlaying] = useState(false);
  const [repeat, setRepeat] = useState(true);
  const [muted, setMuted] = useState(false);

  useLayoutEffect(() => {
    const e = new PreviewEngine(canvas.current!, api.mediaUrl, api.readLut, false, defs.current);
    e.setAdaptive(true);
    engine.current = e;
    return () => { engine.current = null; previousCue.current = undefined; e.destroy(); };
  }, []);

  useLayoutEffect(() => {
    const el = stage.current!;
    const resize = () => {
      const dpr = lowEnd ? 1 : Math.min(2, window.devicePixelRatio || 1);
      const k = Math.min(el.clientWidth * dpr / width, el.clientHeight * dpr / height, (lowEnd ? 480 : 720) / Math.min(width, height));
      if (k > 0) engine.current?.setSize(width * k, height * k);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    resize();
    return () => observer.disconnect();
  }, [width, height, lowEnd]);

  // Смена версии оставляет тот же кадр на линейке. Смена выделения начинает показ заново.
  useLayoutEffect(() => {
    engine.current!.seek(start);
    setTime(start);
    if (end <= start) { engine.current!.pause(); setPlaying(false); }
  }, [start, end]);
  useLayoutEffect(() => { engine.current!.setProject(project); }, [project]);
  useLayoutEffect(() => { engine.current!.setMuted(muted); }, [muted]);
  useLayoutEffect(() => {
    const e = engine.current!;
    e.onTime = (t) => {
      if (t < end) { setTime(t); return; }
      if (repeat && end > start) {
        // Если диапазон дошёл до конца всего проекта, движок уже остановился.
        if (e.isPlaying) e.seek(start); else void e.play(start);
        setTime(start);
      } else {
        e.pause();
        e.seek(last);
        setTime(last);
        setPlaying(false);
      }
    };
  }, [start, end, last, repeat]);

  const toggle = useCallback(() => {
    const e = engine.current;
    if (!e || end <= start) return;
    if (playing) e.pause();
    else void e.play(e.time >= last ? start : e.time);
    setPlaying(!playing);
  }, [playing, start, end, last]);
  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      if (ev.code !== 'Space' || ev.altKey || ev.ctrlKey || ev.metaKey || ev.defaultPrevented) return;
      if (ev.target instanceof Element && ev.target.closest('input:not([type=range]), textarea, select, [contenteditable=true]')) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (!ev.repeat) toggle();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [toggle]);

  const seek = useCallback((t: number) => {
    const at = Math.max(start, Math.min(last, t));
    engine.current?.seek(at);
    setTime(at);
  }, [start, last]);
  // Клик по строке каждый раз даёт новый объект, даже если на неё нажали повторно.
  useLayoutEffect(() => {
    if (cue !== previousCue.current && cue && Number.isFinite(cue.t)) seek(cue.t);
    previousCue.current = cue;
  }, [cue, seek]);
  const stamp = (t: number) => fmtTime(t, fps, true).slice(end >= 3600 ? 0 : 3);
  const progress = last > start ? 100 * Math.max(0, Math.min(1, (time - start) / (last - start))) : 0;
  return (
    <div className="recut-player" data-testid="recut-player">
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true"><defs ref={defs} /></svg>
      <div className="recut-stage" ref={stage} onClick={toggle}>
        <canvas ref={canvas} />
      </div>
      <div className="recut-transport">
        <button type="button" onClick={() => seek(start)} title={tx('С начала')} aria-label={tx('С начала')}><SkipBack size={15} /></button>
        <button type="button" data-testid="recut-play" className="recut-play" disabled={end <= start}
          aria-pressed={playing} aria-label={tx('Пуск / пауза (пробел)')} title={tx('Пуск / пауза (пробел)')} onClick={toggle}>
          {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
        </button>
        <time data-testid="recut-time">{stamp(time)}</time>
        <input type="range" min={start} max={last} step="any" value={Math.min(last, time)} disabled={last <= start}
          aria-label={tx('Время')} aria-valuetext={stamp(time)} data-testid="recut-scrub"
          style={{ '--recut-progress': `${progress}%` } as CSSProperties}
          onChange={(ev) => seek(ev.currentTarget.valueAsNumber)}
          onKeyDown={(ev) => {
            if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
            ev.preventDefault();
            seek(time + (ev.key === 'ArrowLeft' ? -1 : 1) / fps);
          }} />
        <time className="recut-end">{stamp(end)}</time>
        <button type="button" data-testid="recut-loop" aria-pressed={repeat}
          title={tx('Зациклить')} aria-label={tx('Зациклить')} onClick={() => setRepeat(!repeat)}><Repeat size={16} /></button>
        <button type="button" data-testid="recut-mute" aria-pressed={muted} aria-label={tx('Выключить звук')}
          title={muted ? tx('Включить звук') : tx('Выключить звук')} onClick={() => setMuted(!muted)}>
          {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
        </button>
      </div>
    </div>
  );
}
