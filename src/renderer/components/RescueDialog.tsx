import { Check, Copy, HeartPulse, MoveRight, Palette, Replace, Sun, Timer, X } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { rescuePreview, rescueSources, type RescueIssue, type RescueReport } from '../../shared/directorRescue';
import { tx } from '../../shared/i18n';
import { recutEligible } from '../../shared/recut';
import { mainTrack } from '../../shared/timeline';
import { acceptRecut, recutMedia, type AutoStage } from '../actions';
import { getState, useStore } from '../store';
import { fmtDur, fmtTime } from '../util';
import { Progress } from './controls';
import { RecutPlayer } from './RecutPlayer';
import './RescueDialog.css';

const labels = {
  still: { title: tx('Мало движения'), Icon: Timer },
  repeat: { title: tx('Похожий план'), Icon: Copy },
  light: { title: tx('Скачок яркости'), Icon: Sun },
  color: { title: tx('Смена оттенка'), Icon: Palette },
};
const stamp = (t: number) => fmtTime(t) + '.' + Math.floor((t % 1) * 10);
function describe(issue: RescueIssue) {
  switch (issue.kind) {
    case 'still': return tx('Почти без движения в течение {0}. Плавный наезд на 7% сохранит длину плана и звук.', fmtDur(issue.duration));
    case 'repeat': return tx('Похожий план уже был на {0}. Сравни оба фрагмента перед заменой.', stamp(issue.first));
    case 'light': return tx('На склейке сильно меняется яркость. Проверь, подходит ли это для смены сцены.');
    case 'color': return tx('По обе стороны склейки сильно различаются оттенки. Возможно, так и задумано.');
  }
}

export default function RescueDialog({ close }: { close: () => void }) {
  const [original] = useState(() => getState().project);
  const dialog = useRef<HTMLDialogElement>(null);
  const [stage, setStage] = useState<AutoStage>({ label: tx('Сравниваю сцены'), step: 0, steps: 1 });
  const [report, setReport] = useState<RescueReport>();
  const [failed, setFailed] = useState(false);
  const [index, setIndex] = useState(0);
  const [trial, setTrial] = useState(false);
  const [showFirst, setShowFirst] = useState(false);
  const job = useStore((s) => stage.jobId ? s.jobs[stage.jobId] : undefined);
  const stale = useStore((s) => s.project.tracks !== original.tracks || s.project.settings !== original.settings);
  const issue = report?.issues[index];
  const clip = issue && mainTrack(original).clips.find((c) => c.id === issue.id);
  const editable = clip?.type === 'media' && recutEligible(original, clip);
  const preview = useMemo(() => issue ? rescuePreview(original, issue) : original, [original, issue]);
  const target = showFirst && issue?.kind === 'repeat' ? issue.first : issue?.at ?? 0;
  const cue = useMemo(() => ({ t: target + (trial && issue?.kind === 'still' ? issue.duration * 0.8 : 0.1) }), [target, trial, issue]);

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const ctrl = new AbortController();
    let worker: Worker | undefined;
    const fail = () => { if (!ctrl.signal.aborted) setFailed(true); worker?.terminate(); };
    void recutMedia(rescueSources(original), ctrl.signal, setStage, true).then((media) => {
      if (ctrl.signal.aborted) return;
      setStage({ label: tx('Сравниваю сцены'), step: 0, steps: 1 });
      worker = new Worker(new URL('../directorRescueWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<RescueReport>) => {
        worker?.terminate();
        if (!ctrl.signal.aborted) setReport(data);
      };
      worker.onerror = worker.onmessageerror = fail;
      worker.postMessage({ project: original, media });
    }).catch(fail);
    return () => { ctrl.abort(); worker?.terminate(); node.close(); };
  }, [original]);

  const jump = (replace = false) => {
    if (!issue || stale) return;
    const s = getState();
    s.setPlaying(false);
    s.select([issue.id]);
    s.setPlayhead(issue.at);
    close();
    if (replace) s.setRecutOpen(true);
  };
  const apply = () => {
    if (!trial || stale || preview === original) return;
    if (!acceptRecut(original, preview)) { setFailed(true); return; }
    jump();
    getState().toast(tx('Правка применена. Ctrl+Z вернёт исходный вариант.'), 'ok');
  };
  const busy = !report && !failed && !stale;
  const empty = failed || stale || !issue;
  return <dialog ref={dialog} className="rescue-dialog" data-testid="rescue-dialog" aria-label={tx('Спасатель монтажа')}
    onCancel={(e) => { e.preventDefault(); close(); }} onKeyDown={(e) => e.stopPropagation()}
    onDrop={(e) => { e.preventDefault(); e.stopPropagation(); }}>
    <header>
      <HeartPulse size={22} />
      <div><h3>{tx('Спасатель монтажа')}</h3>
        <span>{tx('Основная дорожка · движение, повторы и цвет на склейках')}</span></div>
      <button className="icon-btn" onClick={close} aria-label={tx('Закрыть')}><X size={18}/></button>
    </header>
    {empty ? <div className="rescue-empty" role="status" data-testid="rescue-status">
      {busy ? <>
        <HeartPulse size={35} />
        <b>{tx('Смотрю видео {0} из {1}', stage.step + 1, stage.steps)}</b>
        <span>{stage.label}</span>
        <Progress value={(stage.step + (job?.progress ?? 0)) / Math.max(1, stage.steps)} />
      </> : <>
        <b>{stale ? tx('Монтаж изменился. Открой проверку заново.') : failed ? tx('Проверку выполнить не удалось.') :
          !report?.scanned ? tx('Добавь доступное видео на видимую основную дорожку.') :
          report.scanned === report.pinned ? tx('Все проверенные планы закреплены.') : tx('В проверенных планах замечаний нет.')}</b>
        <span>{tx('Фотографии, группы, обработанные копии и недоступные видео пропускаются.')}</span>
      </>}
    </div> : <div className="rescue-body">
      <div className="rescue-list">
        <b>{tx('Стоит проверить · {0}', report!.issues.length)}</b>
        {report!.issues.map((row, i) => {
          const { Icon, title } = labels[row.kind];
          return <button key={row.id + row.kind} data-testid={'rescue-' + row.kind} aria-pressed={i === index}
            onClick={() => { setIndex(i); setTrial(false); setShowFirst(false); }}>
            <Icon size={16} /><span>{title}</span><time>{stamp(row.at)}</time>
          </button>;
        })}
      </div>
      <div className="rescue-review">
        <div className="rescue-note"><b>{labels[issue.kind].title}</b><span>{describe(issue)}</span></div>
        <RecutPlayer project={trial ? preview : original} original={trial ? original : undefined} cue={cue}
          from={Math.max(0, target - 1)} to={target + (issue.kind === 'still' ? issue.duration + 0.5 : 2)} />
        <div className="rescue-actions">
          {issue.kind === 'repeat' && <button className="btn small" data-testid="rescue-earlier" aria-pressed={showFirst}
            onClick={() => setShowFirst(!showFirst)}>{showFirst ? tx('Показать повтор') : tx('Показать первый план')}</button>}
          {preview !== original && <button className="btn small" data-testid="rescue-preview" aria-pressed={trial}
            onClick={() => setTrial(!trial)}>{trial ? tx('Только оригинал') : issue.kind === 'still' ? tx('Примерить наезд') : tx('Смягчить перепад')}</button>}
          {trial ? <button className="btn small primary" data-testid="rescue-apply" onClick={apply}><Check size={14}/>{tx('Применить')}</button> :
            editable ? <button className="btn small" data-testid="rescue-replace" onClick={() => jump(true)}><Replace size={14} />{tx('Подобрать замену')}</button> :
              <span>{tx('План защищён от правки.')}</span>}
        </div>
      </div>
    </div>}
    <footer>
      <div role="status">{report && !failed && !stale && tx('Проверено · {0}    Закреплено · {1}    Пропущено · {2}', report.scanned, report.pinned, report.skipped)}</div>
      {!empty && <button className="btn" onClick={() => jump()} data-testid="rescue-jump"><MoveRight size={15}/>{tx('К месту на таймлайне')}</button>}
      <button className="btn" onClick={close} data-testid="rescue-close">{busy ? tx('Остановить') : tx('Закрыть')}</button>
    </footer>
  </dialog>;
}
