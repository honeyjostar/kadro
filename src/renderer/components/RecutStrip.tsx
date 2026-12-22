import { ChevronLeft, ChevronRight, Film, Pin } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { tx } from '../../shared/i18n';
import { recutStrip, replacementAt, stripIndex, stripPage, type StripShot } from '../../shared/recutStrip';
import type { Project } from '../../shared/types';
import { api } from '../store';
import { fmtTime } from '../util';
import './RecutStrip.css';

interface Props {
  project: Project;
  changed: ReadonlySet<string>;
  from: number;
  to: number;
  time: number;
  seek: (t: number) => void;
}

const middle = (s: StripShot) => (s.start + s.end) / 2;

export function RecutStrip({ project, changed, from, to, time, seek }: Props) {
  const { shots, replacements } = useMemo(() => recutStrip(project, changed, from, to), [project, changed, from, to]);
  const lane = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(520);
  const visible = shots.length > 0;
  useLayoutEffect(() => {
    const el = lane.current;
    if (!el) return;
    const resize = () => { if (el.clientWidth > 0) setWidth(el.clientWidth); };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    resize();
    return () => observer.disconnect();
  }, [visible]);

  const current = stripIndex(shots, time);
  const size = Math.max(1, Math.min(16, Math.floor(width / 42)));
  const page = Math.max(0, Math.floor(current / size));
  const items = useMemo(() => stripPage(shots, page, size, width), [shots, page, size, width]);
  const fps = project.settings.fps;
  // Перерисовываем плитки при смене плана или страницы. На каждом кадре двигается только курсор.
  const buttons = useMemo(() => items.map(({ shot, span, frames }, i) => {
    const pinned = !!shot.clip.recutPinned;
    const status = pinned ? tx('Закреплено для режиссёрской правки') : shot.changed ? tx('Новый план') : tx('Оригинал');
    const label = [status, shot.asset?.name, fmtTime(shot.start, fps, true)].filter(Boolean).join(' · ');
    return <button key={shot.clip.id} type="button" className="recut-segment"
      aria-label={label} title={label} aria-current={page * size + i === current}
      data-testid="recut-segment" data-changed={shot.changed} data-pinned={pinned}
      style={{ width: span * 100 + '%' }} onClick={() => seek(middle(shot))}>
      <span>{frames.length ? frames.map((f, j) => <img key={j} src={api.mediaUrl(f)} draggable={false} alt="" />) : <Film size={14} />}</span>
      {pinned && <Pin aria-hidden size={13} fill="currentColor" />}
    </button>;
  }), [items, current, page, size, seek, fps]);

  if (!visible) return null;
  const item = items[current - page * size];
  const p = (time - item.shot.start) / (item.shot.end - item.shot.start);
  const cursor = item.start + item.span * Math.min(1, Math.max(0, p));
  const skip = (dir: -1 | 1) => {
    const target = replacementAt(replacements, time, dir);
    if (target) seek(middle(target));
  };
  return <div className="recut-strip" role="group" aria-label={tx('Лента замен')} data-testid="recut-strip">
    <button className="recut-hop" type="button" data-testid="recut-prev" disabled={!replacements.length} onClick={() => skip(-1)}
      title={tx('Предыдущая замена')} aria-label={tx('Предыдущая замена')}><ChevronLeft size={17} /></button>
    <div className="recut-lane" ref={lane}>
      {buttons}
      <span className="recut-cursor" aria-hidden style={{ left: cursor * 100 + '%' }} />
    </div>
    <button className="recut-hop" type="button" data-testid="recut-next" disabled={!replacements.length} onClick={() => skip(1)}
      title={tx('Следующая замена')} aria-label={tx('Следующая замена')}><ChevronRight size={17} /></button>
  </div>;
}
