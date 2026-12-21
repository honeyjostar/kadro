import { useEffect, useMemo, useState } from 'react';
import { tx } from '../../shared/i18n';
import { chooseTake, takeOptions } from '../actions';
import { useSelected } from '../hooks';
import { api, useStore } from '../store';
import { fmtTime } from '../util';

const labels = {
  people: tx('Люди'), scenic: tx('Виды'), action: tx('Экшен'), auto: tx('Другой план'),
};

export function AutoTakes({ busy }: { busy: boolean }) {
  const selected = useSelected();
  const project = useStore((s) => s.project);
  const clip = selected?.track.kind === 'main' && selected.clip.type === 'media' ? selected.clip : null;
  const asset = selected?.asset;
  const takes = useMemo(() => clip && asset ? takeOptions(project, clip, asset) : null, [project, clip, asset]);
  const [images, setImages] = useState<(string | null)[]>([]);
  useEffect(() => {
    setImages([]);
    if (!clip || !asset || !takes?.length) return;
    let active = true;
    const items = takes.map(({ start }) => ({ path: asset.path, t: start + (clip.out - clip.in) / 2 }));
    const timer = setTimeout(() => {
      void api.grabFrames(items, 240).then((files) => { if (active) setImages(files); }).catch(() => undefined);
    }, 140);
    return () => { clearTimeout(timer); active = false; };
  }, [clip, asset, takes]);
  if (clip?.recutPinned) return <span className="hint small">{tx('Закреплено для режиссёрской правки')}</span>;
  if (!clip || !asset || !takes) return <span className="hint small">{tx('Выдели фрагмент авто-ролика, чтобы подобрать ему замену.')}</span>;
  if (!takes.length) return <span className="hint small">{tx('В исходнике нет свободного отрывка такой длины без склеек.')}</span>;
  return (
    <div className="auto-takes" data-testid="auto-takes">
      <b>{tx('Заменить только этот кадр')}</b>
      <span className="hint small">{tx('Склейки и ритм сохранятся. Отмена — Ctrl+Z.')}</span>
      <div>
        {takes.map(({ start, reason }, i) => (
          <button key={start} disabled={busy} onClick={() => chooseTake(clip, asset, start)}
            data-testid="auto-take" title={asset.name + ' · ' + fmtTime(start, asset.fps, true)}>
            <span>{images[i] && <img alt="" src={api.mediaUrl(images[i])} />}<time>{fmtTime(start)}</time></span>
            {labels[reason]}
          </button>
        ))}
      </div>
    </div>
  );
}
