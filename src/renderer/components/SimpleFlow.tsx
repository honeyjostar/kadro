// Простой режим: один понятный путь — видео → песня → монтаж под бит → сохранить. Вкладок, полос и панели свойств
// нет; всё остальное — в режиме «Про» (переключатель вверху окна) и в поиске Ctrl+K.
import { Check, Download, Film, Music, RefreshCw, Square, WandSparkles } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { AUTO_STYLES, type AutoStyle } from '../../shared/autoEdit';
import { tx } from '../../shared/i18n';
import type { AspectKey, MediaAsset } from '../../shared/types';
import { buildAutoEdit, cancelAutoEdit, importPaths, type AutoStage } from '../actions';
import { api, getState, useStore } from '../store';
import { Progress } from './controls';
import { RescueButton } from './RescueButton';
import { VisionButton } from './VisionButton';

const fmt = (s: number) => { const t = Math.round(s); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
/** Стили, которые понятны без объяснений. */
const STYLES: AutoStyle[] = ['energy', 'smooth', 'cinema', 'glitch', 'pixel'];
const ASPECTS: { value: AspectKey; label: string }[] = [
  { value: '9:16', label: '9:16' }, { value: '16:9', label: '16:9' }, { value: '1:1', label: '1:1' },
];

export function SimpleFlow() {
  const project = useStore((s) => s.project);
  const last = useStore((s) => s.autoLast);
  const pinned = project.tracks[0]?.clips.some((c) => c.type === 'media' && c.recutPinned);
  const [style, setStyle] = useState<AutoStyle>(last?.style && STYLES.includes(last.style) ? last.style : 'energy');
  const [aspect, setAspect] = useState<AspectKey>(project.settings.aspect);
  const [stage, setStage] = useState<AutoStage | null>(null);
  const [made, setMade] = useState(false);
  const job = useStore((s) => (stage?.jobId ? s.jobs[stage.jobId] : undefined));

  const onTimeline = new Set(project.tracks.flatMap((t) => t.clips).flatMap((c) => (c.type === 'media' ? [c.assetId] : [])));
  const usable = (a: MediaAsset) => !a.derived && !a.missing;
  const videos = project.assets.filter((a) => usable(a) && (a.kind === 'video' || a.kind === 'image'));
  const song = project.assets.find((a) => usable(a) && a.kind === 'audio' && onTimeline.has(a.id)) ?? null;
  const busy = !!stage;
  const progress = stage ? Math.min(1, (stage.step + (job?.progress ?? 0)) / Math.max(1, stage.steps)) : 0;

  const addVideo = async () => { const ps = await api.pickMedia(); if (ps.length) { await importPaths(ps, { mode: 'main' }); setMade(false); } };
  const addSong = async () => { const p = await api.pickMusic(); if (p) { await importPaths([p], { mode: 'auto', at: 0 }); setMade(false); } };
  const make = async () => {
    setStage({ label: tx('Готовлю'), step: 0, steps: 1 });
    try {
      const r = await buildAutoEdit({
        files: videos.map((a) => a.path), music: song?.path ?? null, style, aspect, length: song ? 'song' : 'auto', title: '',
        videoSound: song ? 'off' : 'on', hook: false,
      }, { fresh: false, onStage: setStage });
      if (r) setMade(true); // итог и «не нравится — Ctrl+Z» сообщает сам авто-ролик
    } finally {
      setStage(null);
    }
  };

  const step = (n: number, done: boolean, title: string, body: ReactNode, testId: string) => (
    <section className={`sf-step ${done ? 'done' : ''}`} data-testid={testId}>
      <div className="sf-num">{done ? <Check size={15} /> : n}</div>
      <div className="sf-body"><h4>{title}</h4>{body}</div>
    </section>
  );

  return (
    <aside className="panel simple-flow" data-testid="simple-flow">
      <div className="sf-head" title={tx('Все инструменты — в режиме «Про» вверху окна.')}><h3>{tx('Ролик за 4 шага')}</h3></div>
      {step(1, videos.length > 0, tx('Видео'), (<>
        {videos.length > 0 && <p className="sf-what">{videos.length === 1 ? `${videos[0].name} · ${fmt(videos[0].duration)}` : tx('Файлов: {0}', videos.length)}</p>}
        <button className={`btn ${videos.length ? '' : 'primary'}`} disabled={busy} onClick={() => void addVideo()} data-testid="sf-add-video"><Film size={15} />{videos.length ? tx('Добавить ещё') : tx('Добавить видео')}</button>
      </>), 'sf-video')}
      {step(2, !!song, tx('Песня'), (<>
        {song ? <p className="sf-what">{song.name} · {fmt(song.duration)}</p> : videos.length > 0 && <p className="hint small">{tx('Склейки встанут на доли песни. Можно и без неё.')}</p>}
        <button className={`btn ${videos.length && !song ? 'primary' : ''}`} disabled={busy} onClick={() => void addSong()} data-testid="sf-add-song"><Music size={15} />{song ? tx('Другая песня') : tx('Добавить песню')}</button>
      </>), 'sf-song')}
      {step(3, made, tx('Монтаж'), (<>
        {videos.length > 0 && !made && <p className="hint small">{song ? tx('Kadro возьмёт лучшие куски видео и поставит склейки на доли — на всю песню.') : tx('Kadro возьмёт лучшие куски видео и смонтирует клип.')}</p>}
        <div className="sf-opts">
          <select className="input" value={style} disabled={busy} onChange={(e) => setStyle(e.target.value as AutoStyle)} aria-label={tx('Стиль')} data-testid="sf-style">
            {STYLES.map((id) => <option key={id} value={id}>{AUTO_STYLES.find((s) => s.id === id)?.label}</option>)}
          </select>
          <select className="input" value={aspect} disabled={busy} onChange={(e) => setAspect(e.target.value as AspectKey)} aria-label={tx('Формат')} data-testid="sf-aspect">
            {ASPECTS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </select>
        </div>
        {!pinned && (stage
          ? (<div className="sf-progress" data-testid="sf-progress"><span>{stage.label}…</span><Progress value={progress} />
            <button className="btn small" onClick={() => cancelAutoEdit()}><Square size={12} />{tx('Остановить')}</button></div>)
          : (<button className={`btn ${videos.length && !made ? 'primary' : ''}`} disabled={!videos.length} onClick={() => void make()} data-testid="sf-make">
            {made ? <RefreshCw size={15} /> : <WandSparkles size={15} />}{made ? tx('Другой вариант') : song ? tx('Смонтировать под бит') : tx('Смонтировать')}</button>))}
        {project.tracks[0]?.clips.length > 0 && !busy && <button className="btn recut-launch" data-testid="recut-open" onClick={() => getState().setRecutOpen(true)}>
          <WandSparkles size={15} />{tx('Режиссёрская правка')}<span>1.3</span>
        </button>}
        <VisionButton director />
        {project.tracks[0]?.clips.length > 0 && <RescueButton busy={busy} />}
      </>), 'sf-edit')}
      {step(4, false, tx('Сохранить'), (
        <button className={`btn ${made ? 'primary' : ''}`} disabled={busy || !project.tracks.some((t) => t.clips.length)} onClick={() => getState().setExportOpen(true)} data-testid="sf-export"><Download size={15} />{tx('Сохранить видео')}</button>
      ), 'sf-save')}
    </aside>
  );
}
