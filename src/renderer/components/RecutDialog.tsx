import { ArrowLeft, Blend, Check, ChevronRight, Clapperboard, Columns2, Film, Lock, Mountain, Pin, Play, ScanFace, Sparkles, X, Zap } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { tx } from '../../shared/i18n';
import { bridgeTrio, recutEligible, type RecutVariant } from '../../shared/recut';
import { mixRecut, withRecutPins } from '../../shared/recutSession';
import { clipEnd, mainTrack } from '../../shared/timeline';
import type { MediaAsset, MediaClip } from '../../shared/types';
import { acceptRecut, recutMedia, type AutoStage } from '../actions';
import { planRecut } from '../recutTask';
import { api, getState, useStore } from '../store';
import { fmtTime } from '../util';
import { Progress } from './controls';
import { RecutPlayer } from './RecutPlayer';
import './RecutDialog.css';

const themes = {
  people: { label: tx('Люди'), Icon: ScanFace },
  action: { label: tx('Экшен'), Icon: Zap },
  scenic: { label: tx('Виды'), Icon: Mountain },
  bridge: { label: tx('Связать сцены'), Icon: Blend },
};
const reasons = {
  color: tx('цвет и свет'), composition: tx('композиция'), motion: tx('движение'),
  contours: tx('контуры'), different: tx('слабое сходство'),
};
const letters = ['0', 'A', 'B', 'C'];
const stamp = (t: number) => fmtTime(t) + '.' + Math.floor(10 * (t % 1));
const thumb = (a: MediaAsset | undefined, t: number) => {
  if (!a || a.missing) return;
  if (a.kind === 'image') return a.previewPath || a.path;
  const n = a.thumbs?.length ?? 0;
  return a.thumbs?.[Math.min(n - 1, Math.floor(n * t / a.duration))];
};

/** Ни один просмотр и ни одно временное закрепление не изменяет проект до подтверждения. */
export function RecutDialog() {
  const [original] = useState(() => getState().project);
  const originalMain = mainTrack(original);
  const [rows] = useState(() => originalMain.clips.filter((c): c is MediaClip => c.type === 'media'));
  const [pins, setPins] = useState(() => new Set(rows.filter((c) => c.recutPinned).map((c) => c.id)));
  const [selected, setSelected] = useState(() => {
    const sel = getState().selection;
    const ids = rows.filter((c) => sel.includes(c.id)).map((c) => c.id);
    return new Set(ids.length ? ids : rows.map((c) => c.id));
  });
  const [bridge, setBridge] = useState(() => !!getState().recutBridge);
  const [middle, setMiddle] = useState(() => {
    if (selected.size === 1) return [...selected][0];
    const inside = rows.slice(1, -1);
    return inside.find((row) => selected.has(row.id) && bridgeTrio(original, row.id))?.id
      ?? inside.find((row) => bridgeTrio(original, row.id))?.id ?? inside[0]?.id ?? '';
  });
  const [other, setOther] = useState(false);
  const [follow, setFollow] = useState(() => getState().autoLast?.followFaces !== false);
  const [versions, setVersions] = useState<RecutVariant[]>([]);
  const [index, setIndex] = useState(0);
  const [split, setSplit] = useState(false);
  const [mix, setMix] = useState<Map<string, number> | null>(null);
  const [stage, setStage] = useState<AutoStage | null>(null);
  const [note, setNote] = useState('');
  const [cue, setCue] = useState<{ t: number; play?: boolean }>();
  const task = useRef<AbortController | null>(null);
  const anchor = useRef<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const liveAssets = useStore((s) => s.project.assets);
  const job = useStore((s) => stage?.jobId ? s.jobs[stage.jobId] : undefined);
  const assets = useMemo(() => new Map(liveAssets.map((a) => [a.id, a])), [liveAssets]);
  const videos = useMemo(() => original.assets.filter((a) => a.kind === 'video' && a.hasVideo && !a.missing && !a.loop && !a.derived && !a.adjust), [original]);
  const base = useMemo(() => withRecutPins(original, pins), [original, pins]);
  const eligible = useMemo(() => new Set(mainTrack(base).clips.filter((c) => c.type === 'media' && recutEligible(base, c)).map((c) => c.id)), [base]);
  const trio = useMemo(() => bridge && bridgeTrio(base, middle) || undefined, [base, middle, bridge]);
  const targets = useMemo(() => bridge ? (trio ? [trio.b] : []) : rows.filter((c) => selected.has(c.id) && eligible.has(c.id)), [rows, eligible, selected, bridge, trio]);
  const canMixSources = videos.length > 1 && targets.some((c) => c.muted || !c.volume || !assets.get(c.assetId)?.hasAudio);
  const audible = targets.some((c) => !c.muted && c.volume > 0 && assets.get(c.assetId)?.hasAudio);
  const comparing = versions.length > 0;
  const busy = !!stage;
  const changedPins = base !== original;
  const mixed = useMemo(() => mix && mixRecut(base, versions, mix), [base, versions, mix]);
  const active = index < 0 ? mixed : versions[index - 1];
  const preview = active?.project ?? base;
  const shots = useMemo(() => mainTrack(preview).clips.filter((c): c is MediaClip => c.type === 'media'), [preview]);
  const changed = useMemo(() => new Set(active?.changed), [active]);
  const showSplit = comparing && split && changed.size > 0;
  const choices = useMemo(() => versions.map((v) => new Set(v.changed)), [versions]);
  const conflicts = index < 0 ? mixed?.conflicts : null;
  const from = trio ? Math.max(trio.a.start, trio.b.start - 1) : targets[0]?.start ?? 0;
  const last = targets.at(-1) ?? rows.at(-1);
  const to = trio ? Math.min(clipEnd(trio.c), clipEnd(trio.b) + 1) : last ? clipEnd(last) : 0;
  const match = versions[index - 1]?.match;
  const close = () => { task.current?.abort(); getState().setRecutOpen(false); };
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    list.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
    return () => { task.current?.abort(); el.close(); };
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!comparing || e.ctrlKey || e.altKey || e.metaKey || e.target instanceof HTMLSelectElement) return;
      if (/^[0-3]$/.test(e.key) && Number(e.key) <= versions.length) { e.preventDefault(); setIndex(Number(e.key)); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [comparing, versions.length]);

  const togglePin = (id: string) => {
    const next = new Set(pins);
    if (next.has(id)) next.delete(id); else next.add(id);
    setPins(next);
    setNote('');
  };
  const toggle = (i: number, shift: boolean) => {
    const id = rows[i].id;
    if (bridge) { setMiddle(id); setNote(''); return; }
    const next = new Set(selected);
    if (shift && anchor.current !== null) {
      next.clear();
      for (let k = Math.min(anchor.current, i); k <= Math.max(anchor.current, i); k++) next.add(rows[k].id);
    } else {
      if (next.has(id)) next.delete(id); else next.add(id);
      anchor.current = i;
    }
    setSelected(next);
    setNote('');
  };
  const make = async () => {
    if (task.current || !targets.length) return;
    const ctrl = new AbortController();
    task.current = ctrl;
    setNote('');
    setStage({ step: 0, steps: 1, label: tx('Подбираю планы') });
    const wanted = new Set(targets.map((c) => c.assetId));
    const otherSources = bridge || (other && canMixSources);
    try {
      const media = await recutMedia(videos.filter((a) => otherSources || wanted.has(a.id)), ctrl.signal, setStage, bridge);
      if (ctrl.signal.aborted) return;
      setStage({ step: 1, steps: 1, label: tx('Сравниваю варианты') });
      const result = await planRecut({ project: base, ids: targets.map((c) => c.id), media, bridge, otherSources, followFaces: follow }, ctrl.signal);
      if (ctrl.signal.aborted) return;
      if (!result.length) {
        if (trio && [trio.a, trio.c].some((c) => !media.find((m) => m.asset.id === c.assetId)?.hl?.edges?.length)) {
          setNote(tx('Не удалось прочитать соседний план. Проверь исходники.'));
          return;
        }
        setNote(media.some((m) => m.hl) ? tx('Нет свободных отрывков нужной длины. Попробуй более короткий план или добавь видео в медиатеку.') : tx('Не удалось проанализировать видео. Проверь доступ к исходникам.'));
        return;
      }
      setVersions(result);
      setIndex(1);
      const first = rows.find((c) => result[0].changed.includes(c.id));
      if (trio) setCue({ t: from });
      else if (first) setCue({ t: first.start + Math.min(0.35, (clipEnd(first) - first.start) / 2) });
      if (media.some((m) => !m.hl)) setNote(tx('Часть файлов не удалось прочитать. Показаны доступные замены.'));
    } catch (e) {
      if (!ctrl.signal.aborted) setNote(tx('Не получилось собрать ролик: {0}', e instanceof Error ? e.message : String(e)));
    } finally {
      if (task.current === ctrl) { task.current = null; setStage(null); }
    }
  };
  const back = () => { setVersions([]); setIndex(0); setMix(null); setNote(''); };
  const jump = (c: MediaClip) => setCue({ t: c.start + Math.min(0.35, (clipEnd(c) - c.start) / 2) });
  const pick = (c: MediaClip, n: number) => {
    const next = index < 0 && mix ? new Map(mix) : new Map([...changed].map((id) => [id, index]));
    next.set(c.id, n);
    setMix(next);
    setIndex(-1);
    jump(c);
  };
  const apply = () => {
    if (busy || conflicts?.size || preview === original) return;
    if (!acceptRecut(original, preview)) {
      setNote(tx('Во время сравнения проект изменился. Открой правку заново.'));
      return;
    }
    const s = getState();
    const first = rows.find((c) => changed.has(c.id));
    if (first) { s.select([...changed]); s.setPlayhead(first.start); }
    s.toast(changed.size ? tx('Заменено планов — {0}. Отмена — Ctrl+Z.', changed.size) : tx('Закрепления сохранены.'), 'ok');
    close();
  };
  const warning = conflicts?.size ? tx('В выделенных строках повторяется один и тот же отрывок. Выбери другую версию для одной из них.')
    : note || (originalMain.locked ? tx('Сними замок с основной дорожки.')
      : bridge && !trio ? tx('Выбери незакреплённое видео без звука между двумя видео на видимой дорожке. Маски и трекинг защищены.')
      : !targets.length ? tx('Выбери незакреплённое видео без маски, трекинга и обработки исходника.') : '');
  return (
    <dialog className="rc-dialog" ref={dialog} onCancel={(e) => { e.preventDefault(); close(); }} data-testid="recut-dialog" aria-label={tx('Режиссёрская правка')}>
      <header className="rc-head">
        <span className="rc-logo"><Clapperboard size={20} /></span>
        <h3>{tx('Режиссёрская правка')}</h3>
        <span className="rc-method">{tx('Склейки, музыка и титры сохранятся')}</span>
        <button className="icon-btn" onClick={close} title={tx('Закрыть')}><X size={18}/></button>
      </header>
      <div className="rc-body">
        <div className="rc-left">
          {!comparing && <div className="rc-modes" role="group" aria-label={tx('Режим правки')}>
            <button type="button" className="btn small" disabled={busy} aria-pressed={!bridge} onClick={() => { setBridge(false); setNote(''); }}>{tx('Заменить планы')}</button>
            <button type="button" className="btn small" disabled={busy} data-testid="bridge-mode" aria-pressed={bridge}
              onClick={() => { setBridge(true); setNote(''); if (targets.length === 1) setMiddle(targets[0].id); }}><Blend size={14}/>{tx('Связать сцены')}</button>
          </div>}
          <div className="rc-tools">
            <b>{bridge ? (comparing ? tx('Сравни склейки') : tx('Выбери средний план')) : comparing ? tx('Собери свою версию') : tx('Какие планы заменить?')}</b>
            {!comparing && !bridge && <button className="link" disabled={busy} data-testid="recut-all" onClick={() => {
              setSelected(targets.length && targets.length === eligible.size ? new Set() : new Set(rows.map((c) => c.id)));
              anchor.current = null; setNote('');
            }}>{targets.length && targets.length === eligible.size ? tx('Снять все') : tx('Все')}</button>}
            {comparing && <button className="link" onClick={back} data-testid="recut-back"><ArrowLeft size={12}/>{tx('К выбору')}</button>}
          </div>
          <div className="rc-hint">{bridge ? tx('Меняется только средний план. Ищем в видео проекта совпадения по движению, контурам, свету и цвету.') : comparing ? tx('Выбери версию для каждого плана. 0 — оригинал.') : tx('Shift выделяет диапазон. Булавка защищает план от замены.')}</div>
          <div className="rc-rows" ref={list}>
            {rows.map((row, i) => {
              const c = shots[i], a = assets.get(c.assetId);
              const pinned = pins.has(c.id);
              const allowed = eligible.has(c.id);
              const on = bridge ? middle === c.id : allowed && selected.has(c.id);
              const img = thumb(a, (c.in + c.out) / 2);
              const patchable = !bridge && comparing && choices.some((v) => v.has(c.id));
              const version = index < 0 ? mix?.get(c.id) ?? 0 : changed.has(c.id) ? index : 0;
              return <div key={c.id} className={'rc-row' + ((comparing ? changed.has(c.id) : on) ? ' rc-on' : '') + (conflicts?.has(c.id) ? ' rc-conflict' : '')}>
                <button className="rc-shot" data-testid="recut-shot" aria-pressed={comparing ? changed.has(c.id) : on}
                  disabled={busy || (comparing ? !on : !allowed || (bridge && (!i || i === rows.length - 1)))} title={a?.name}
                  onClick={(e) => comparing ? jump(c) : toggle(i, e.shiftKey)}>
                  <span className="rc-cover">{img ? <img src={api.mediaUrl(img)} loading="lazy" alt="" /> : <Film size={16} />}
                    {!comparing && on && <i><Check strokeWidth={3} size={11}/></i>}
                    {comparing && on && <i><Play size={9} fill="currentColor"/></i>}
                  </span>
                  <span className="rc-desc"><b>{a?.name ?? tx('Нет файла')}</b><time>{stamp(row.start)} <ChevronRight size={10}/> {stamp(clipEnd(row))}</time></span>
                </button>
                {patchable ? <select data-testid="recut-pick" aria-label={tx('Версия плана {0}', i + 1)} value={version} onChange={(e) => pick(c, Number(e.target.value))}>
                  <option value={0}>0</option>
                  {versions.map((v, j) => choices[j].has(c.id) && <option key={j} value={j + 1}>{letters[j + 1]}</option>)}
                </select> : !comparing ? <button className={'icon-btn rc-pin' + (pinned ? ' pinned' : '')} data-testid="recut-pin"
                    disabled={busy || originalMain.locked} aria-pressed={pinned} title={pinned ? tx('Снять закрепление') : tx('Закрепить при пересборке')} onClick={() => togglePin(c.id)}>
                    <Pin size={15} fill={pinned ? 'currentColor' : 'none'} />
                  </button> : pinned ? <Pin size={14} className="rc-fixed" /> : <Lock size={13} className="rc-skip" />}
              </div>;
            })}
          </div>
          {trio && <div className="rc-joins">
            <button type="button" className="btn small" data-testid="bridge-in" disabled={busy}
              onClick={() => setCue({ t: Math.max(from, trio.b.start - .65), play: true })}>
              <Play size={13}/>{tx('Склейка 1')}{match && <span>{reasons[match.left]}</span>}
            </button>
            <button type="button" className="btn small" data-testid="bridge-out" disabled={busy}
              onClick={() => setCue({ t: Math.max(trio.b.start, trio.c.start - .65), play: true })}>
              <Play size={13}/>{tx('Склейка 2')}{match && <span>{reasons[match.right]}</span>}
            </button>
          </div>}
          {!bridge && !comparing && <div className="rc-options">
            {canMixSources && <label><input disabled={busy} data-testid="recut-other" type="checkbox" checked={other} onChange={(e) => { setOther(e.target.checked); setNote(''); }}/>
              {tx('Для немых планов брать и другие видео проекта')}</label>}
            <label><input disabled={busy} data-testid="recut-follow" type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)}/>{tx('Удерживать лицо в кадре при обрезке')}</label>
          </div>}
        </div>
        <div className="rc-view">
          <div className="rc-view-top"><b>{index < 0 ? tx('Сравнение') : index && bridge ? tx('Связать сцены') : index ? tx('Приоритет — {0}', themes[versions[index - 1].focus].label) : tx('Оригинал')}</b>
            {mix && <button className={'btn small' + (index < 0 ? ' primary' : '')} data-testid="recut-custom" onClick={() => setIndex(-1)}>{tx('Своя версия')}</button>}
            {comparing && <button className="btn small rc-compare" data-testid="recut-compare" disabled={!changed.size}
              title={tx('Слева оригинал, справа выбранная версия. Звук только у выбранной версии.')}
              aria-pressed={showSplit} onClick={() => setSplit(!split)}><Columns2 size={14} />{tx('До / После')}</button>}
            <time>{stamp(from)} — {stamp(to)}</time>
          </div>
          <div className="rc-screen"><RecutPlayer project={preview} original={showSplit ? base : undefined}
            changed={comparing ? changed : undefined} from={from} to={to} cue={cue} /></div>
          {comparing && <div className="rc-cards">
            <button type="button" className="rc-card" aria-pressed={index === 0} onClick={() => setIndex(0)} data-testid="recut-original"><Film size={17} /><span><b>{tx('Оригинал')}</b><small>{tx('До правки')}</small></span><kbd>0</kbd></button>
            {versions.map((v, i) => {
              const { Icon, label } = themes[v.focus];
              const replacement = bridge && mainTrack(v.project).clips.find((c): c is MediaClip => c.type === 'media' && c.id === middle);
              return <button key={i} type="button" className="rc-card" aria-pressed={index === i + 1} data-testid="recut-version" onClick={() => setIndex(i + 1)}>
                <Icon size={17} /><span><b>{letters[i + 1]} · {replacement ? stamp(replacement.in) : label}</b><small>{replacement ? assets.get(replacement.assetId)?.name : tx('Замен — {0}', v.changed.length)}</small></span><kbd>{i + 1}</kbd>
              </button>;
            })}
          </div>}
        </div>
      </div>
      <footer className="rc-footer">
        <div className="rc-report" role="status">
          {stage ? <><span>{stage.label}</span><Progress value={(stage.step + (job?.progress ?? 0)) / Math.max(1, stage.steps)} /></> :
            warning ? <span className="rc-warning">{warning}</span> :
            <><b>{comparing ? tx('Заменено планов — {0} из {1}', changed.size, targets.length) : tx('Выбрано планов — {0}', targets.length)}</b>
              <span>{audible ? tx('Вместе с видео меняется его звук. Проверь субтитры.') : comparing ? tx('Клавиши 0–3 переключают версии. Пробел запускает просмотр.') : tx('До трёх версий из свободных отрывков видео.')}</span></>}
        </div>
        {busy ? <button className="btn" onClick={() => task.current?.abort()}>{tx('Остановить')}</button> : <>
          <button className="btn" onClick={close} data-testid="recut-cancel">{tx('Отмена')}</button>
          {changedPins && !changed.size && <button className="btn" onClick={apply} data-testid="recut-save-pins">{tx('Сохранить закрепления')}</button>}
          {!comparing ? <button className="btn primary" disabled={!targets.length} data-testid="recut-build" onClick={() => void make()}><Sparkles size={15}/>{bridge ? tx('Связать сцены') : tx('Создать варианты')}</button>
            : <button className="btn primary" disabled={!changed.size || !!conflicts?.size} data-testid="recut-apply" onClick={apply}><Check size={16}/>{tx('Применить')}</button>}
        </>}
      </footer>
    </dialog>
  );
}
