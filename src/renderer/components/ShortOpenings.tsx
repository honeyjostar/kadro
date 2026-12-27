import { useMemo, useState } from 'react';
import { Check, LockKeyhole, Split, X } from 'lucide-react';
import { tx } from '../../shared/i18n';
import type { BlogStyle } from '../../shared/blogCaptions';
import { OPENING_SECONDS, openingPlan, type OpeningChoice } from '../../shared/shortOpenings';
import { phrasesOf, shortProject, type MomentPicker, type ShortMoment } from '../../shared/shorts';
import { projectDuration } from '../../shared/timeline';
import type { MediaAsset } from '../../shared/types';
import { fmtDur, fmtTime } from '../util';
import { RecutPlayer } from './RecutPlayer';

interface Props {
  source: ShortMoment;
  moments: ShortMoment[];
  pick: MomentPicker;
  selected?: OpeningChoice;
  asset: MediaAsset;
  style: BlogStyle;
  tight: boolean;
  title: boolean;
  reframe: boolean;
  cancel: () => void;
  apply: (choice?: OpeningChoice) => void;
}

export function ShortOpenings({ source, moments, pick, selected, asset, style, tight, title, reframe, cancel, apply }: Props) {
  const [draft, setDraft] = useState(selected);
  const [full, setFull] = useState(false);
  const { current, options, boundaries, reveal } = useMemo(() =>
    openingPlan(pick, source, moments, tight, draft), [pick, source, moments, tight, draft]);
  const m = current.moment;
  const preview = useMemo(() => shortProject(asset, m, 1, style, { tight, title }), [asset, m, style, tight, title]);
  const duration = projectDuration(preview);
  const sourcePhrases = phrasesOf(options.reduce((a, b) => a.moment.start < b.moment.start ? a : b).moment.words);
  const at = sourcePhrases.findIndex((ph) => ph.start === m.start);
  const choose = (i: number) => {
    const o = options[i];
    if (o?.allowed && o !== current) setDraft({ start: o.moment.start, reveal });
  };
  return (
    <div className="modal auto-modal openings-modal" role="dialog" aria-label={tx('Три начала')} data-testid="shorts-openings"
      onKeyDown={(e) => {
        if (e.target instanceof HTMLSelectElement || e.altKey || e.ctrlKey || e.metaKey || !/^[123]$/.test(e.key)) return;
        e.preventDefault();
        choose(Number(e.key) - 1);
      }}>
      <div className="modal-head">
        <h3><Split size={17} />{tx('Три начала')}</h3>
        <button type="button" className="icon-btn" onClick={cancel} aria-label={tx('Закрыть')}><X size={17} /></button>
      </div>
      <p className="hint auto-lead">{tx('Конец зафиксирован на {0}. Сравни начала клавишами 1, 2 и 3. Пробел запускает просмотр.', fmtTime(source.end))}</p>
      <div className="openings-layout">
        <div className="openings-left">
          <div className="seg">
            <button type="button" className={!full ? 'active' : ''} aria-pressed={!full} onClick={() => setFull(false)}>{tx('Первые 5 с')}</button>
            <button type="button" className={full ? 'active' : ''} aria-pressed={full} onClick={() => setFull(true)} data-testid="shorts-full">{tx('Весь шортс')}</button>
          </div>
          <div className="openings-preview">
            <RecutPlayer key={m.start} project={preview} from={0} to={full ? duration : Math.min(OPENING_SECONDS, duration)} />
          </div>
          {reframe && <span className="hint small">{tx('Кадрирование по лицу применится при сборке.')}</span>}
        </div>
        <div className="openings-side">
          <div className="openings-cards" role="group" aria-label={tx('Три начала')}>
            {options.map((o, i) => (
              <button type="button" key={o.letter} className="opening-option" data-testid={`shorts-opening-${o.letter}`}
                aria-pressed={o === current} autoFocus={o === current} disabled={!o.allowed} onClick={() => choose(i)}
                title={o.allowed ? o.quote : tx('Развязка попадёт в первые 5 секунд')}>
                <span className="opening-letter">{o.letter}</span>
                <span className="opening-summary">
                  <small>{fmtTime(o.moment.start)} · {i === 0 ? tx('Оригинал') :
                    o.moment.start < source.start ? tx('Больше контекста') : tx('Ближе к сути')}</small>
                  <span>{o.quote}</span>
                </span>
                {o === current ? <Check size={16} /> : !o.allowed ? <LockKeyhole size={15} /> : <kbd>{i + 1}</kbd>}
              </button>
            ))}
          </div>
          {options.length < 3 && <p className="hint small">{tx('Показаны все разные начала, которые подходят по теме и длительности.')}</p>}
          <div className="openings-guard">
            <label htmlFor="opening-reveal"><LockKeyhole size={13} />{tx('Развязка начинается с…')}</label>
            <select id="opening-reveal" className="input" value={reveal ?? ''} disabled={!boundaries.length}
              data-testid="shorts-reveal" onChange={(e) => setDraft({ start: m.start, reveal: e.target.value ? Number(e.target.value) : undefined })}>
              <option value="">{tx('Без ограничения')}</option>
              {boundaries.map((ph) => <option key={ph.start} value={ph.start}>{fmtTime(ph.start)} · {ph.text.slice(0, 60)}{ph.text.length > 60 ? '…' : ''}</option>)}
            </select>
            <p className="hint small">{boundaries.length
              ? tx('Выбери фразу, чтобы она и всё после неё остались за пределами первых 5 секунд и заголовка. Паузы учтены.')
              : tx('После первых 5 секунд нет отдельной фразы для защиты.')}</p>
          </div>
          <div aria-live="polite" className="opening-info">
            <b>{current.letter} · {fmtDur(duration)}</b>
            {title && <span className="hint small" data-testid="shorts-opening-title">{m.title
              ? tx('Заголовок — {0}', m.title) : tx('Заголовок скрыт, чтобы не обрезать цитату.')}</span>}
            {draft && draft.start !== m.start && <span className="hint small">{tx('Выбрано исходное начало, чтобы сохранить развязку.')}</span>}
          </div>
          <details className="shorts-text" data-testid="shorts-context">
            <summary>{tx('Проверить реплику в контексте')}</summary>
            {at > 0 && <span className="hint">{sourcePhrases[at - 1].text} </span>}
            <strong>{current.quote}</strong> {sourcePhrases[at + 1]?.text}
          </details>
        </div>
      </div>
      <div className="actions">
        {selected && <button type="button" className="btn ghost" onClick={() => apply()} data-testid="shorts-opening-reset">{tx('Сбросить')}</button>}
        <button type="button" className="btn" onClick={cancel}>{tx('Назад')}</button>
        <button type="button" className="btn primary" data-testid="shorts-opening-apply"
          onClick={() => apply({ start: m.start, reveal })}>{tx('Выбрать начало {0}', current.letter)}</button>
      </div>
    </div>
  );
}
