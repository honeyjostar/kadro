// Окно «Нарезать в шортсы»: длинное видео (стрим, подкаст, влог) → распознавание речи → лучшие моменты
// с таймкодами → выбранные — отдельными вертикальными проектами с субтитрами «как у блогеров» и крючком сверху.
import { tx, uiLang } from '../../shared/i18n';
import { txj } from '../txj';
import { Check, Film, FolderOpen, Gamepad2, LockKeyhole, MessageSquareText, Scissors, Split, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BLOG_STYLES } from '../../shared/blogCaptions';
import { ALL_SHORTS, GOAL_REASON, SHORT_LENS, whyOf, type MomentPicker, type ShortGoal, type ShortLen, type ShortMoment } from '../../shared/shorts';
import { openingPlan, type OpeningChoice } from '../../shared/shortOpenings';
import { parseTimecode } from '../../shared/subtitles';
import type { MediaAsset } from '../../shared/types';
import { cancelJob, createGameShorts, createShorts, findGameShortMoments, findShortMoments, openRecent, shortsAsset, type ShortsStage } from '../actions';
import type { GameLayout } from '../../shared/gameClips';
import { api, getState, useStore } from '../store';
import { readTaste, rememberChoice, resetTaste } from '../shortsTaste';
import { fmtDur, fmtTime, plural } from '../util';
import { Progress, Toggle } from './controls';
import { ShortOpenings } from './ShortOpenings';
import './ShortsDialog.css';

type Phase = 'setup' | 'pick' | 'done';
const COUNTS = [3, 5, 10, 20, ALL_SHORTS];
const GOALS: { id: ShortGoal; label: string }[] = [
  { id: 'auto', label: tx('Авто') }, { id: 'qa', label: tx('Вопрос и ответ') },
  { id: 'tips', label: tx('По шагам') }, { id: 'emotion', label: tx('Эмоции') },
];
const base = (p: string) => p.split(/[\\/]/).pop() ?? p;
const nShorts = (n: number) => `${n} ${plural(n, tx('шортс'), tx('шортса'), tx('шортсов'))}`;
const nMoments = (n: number) => `${n} ${plural(n, tx('момент'), tx('момента'), tx('моментов'))}`;
/** «Где искать»: пусто — без границы, число — минуты (5 → 5:00), иначе «м:сс» или «ч:мм:сс»; undefined — не время. */
export function rangeTime(s: string): number | null | undefined {
  const v = s.trim().replace(/[.,]/g, ':');
  if (!v) return null;
  if (/^\d+$/.test(v)) return Number(v) * 60;
  return parseTimecode(v) ?? undefined;
}

export function ShortsDialog() {
  const assets = useStore((s) => s.project.assets);
  const openedAs = useStore((s) => s.shortsOpen);
  // что в видео: разговор (моменты — по речи) или игра (по экшену: громко и много движения)
  const [mode, setMode] = useState<'talk' | 'game'>(openedAs === 'game' ? 'game' : 'talk');
  const [layout, setLayout] = useState<GameLayout>('blur');
  const game = mode === 'game';
  const videos = useMemo(() => assets.filter((a) => a.kind === 'video' && (game || a.hasAudio) && !a.derived && !a.missing).sort((a, b) => b.duration - a.duration), [assets, game]);
  const [src, setSrc] = useState<MediaAsset | null>(videos[0] ?? null);
  const [len, setLen] = useState<ShortLen>('mid');
  const [count, setCount] = useState(5);
  const [model, setModel] = useState<'ru' | 'multi'>(uiLang() === 'en' ? 'multi' : 'ru');
  const [style, setStyle] = useState(BLOG_STYLES[0].id);
  const [reframe, setReframe] = useState(true);
  // о чём и где искать, как собрать
  const [topic, setTopic] = useState('');
  const [fromS, setFromS] = useState('');
  const [toS, setToS] = useState('');
  const [tight, setTight] = useState(true);
  const [withTitle, setWithTitle] = useState(true);
  const from = rangeTime(fromS), to = rangeTime(toS);
  // что не так с «где искать» (пусто — всё хорошо)
  const span = (to ?? src?.duration ?? Infinity) - (from ?? 0);
  const rangeMsg = from === undefined || to === undefined ? tx('Не понял время. Пиши минуты (5) или «м:сс» (5:30).')
    : span < SHORT_LENS[len].min ? tx('Кусок короче шортса ({0}) — раздвинь «с» и «до».', SHORT_LENS[len].label)
    : '';
  const rangeBad = !!rangeMsg;
  const [phase, setPhase] = useState<Phase>('setup');
  const [moments, setMoments] = useState<ShortMoment[]>([]);
  const pickMoments = useRef<MomentPicker | null>(null);
  const [goal, setGoal] = useState<ShortGoal>('auto');
  const [editing, setEditing] = useState<ShortMoment | null>(null);
  const [starts, setStarts] = useState<Map<ShortMoment, OpeningChoice>>(new Map());
  const openButton = useRef<HTMLButtonElement | null>(null);
  // Карточка, расшифровка и сохранённый проект используют один и тот же вариант.
  // После смены цели проверяем, что выбранное начало не занял соседний шортс.
  const arranged = useMemo(() => moments.map((m) => {
    const saved = starts.get(m);
    if (!saved || !pickMoments.current) return { moment: m };
    const plan = openingPlan(pickMoments.current, m, moments, tight, saved);
    return { moment: plan.current.moment, letter: plan.current.letter, reveal: plan.reveal };
  }), [moments, starts, tight]);
  const closeOpenings = () => {
    setEditing(null);
    requestAnimationFrame(() => openButton.current?.focus({ preventScroll: true }));
  };
  // При смене цели ранг и даже набор моментов меняются. Запоминаем снятые галки по самим фрагментам.
  const [excluded, setExcluded] = useState<Set<ShortMoment>>(new Set());
  const chosen = new Set(moments.flatMap((m, i) => excluded.has(m) ? [] : [i]));
  const [taste, setTaste] = useState(readTaste);
  const [files, setFiles] = useState<string[]>([]);
  const [stage, setStage] = useState<ShortsStage | null>(null);
  const stopped = useRef(false);
  const job = useStore((s) => (stage?.jobId ? s.jobs[stage.jobId] : undefined));
  const busy = !!stage;
  const close = () => {
    if (editing) { closeOpenings(); return; }
    if (busy) { stopped.current = true; if (stage?.jobId) cancelJob(stage.jobId); return; }
    getState().setShortsOpen(false);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const pickFile = async () => {
    const paths = await api.pickMedia();
    const v = paths.find((p) => !/\.(png|jpe?g|webp|bmp|heic|gif|mp3|wav|m4a|aac|ogg|opus|flac|wma)$/i.test(p));
    if (!v) return;
    setStage({ label: tx('Открываю видео'), step: 0, steps: 1 });
    try { const a = await shortsAsset(v); if (a) setSrc(a); } finally { setStage(null); }
  };
  const find = async () => {
    if (!src) return;
    stopped.current = false;
    setStage({ label: tx('Готовлю'), step: 0, steps: 2 });
    try {
      const range = { from: from ?? undefined, to: to ?? undefined };
      pickMoments.current = null;
      const ms = game ? await findGameShortMoments(src, { len, count, ...range }, setStage)
        : await findShortMoments(src, { len, count, model, topic: topic.trim() || undefined, ...range, onAnalyzed: (pick) => { pickMoments.current = pick; } }, setStage);
      if (ms && ms.length && !stopped.current) {
        setGoal('auto');
        setStarts(new Map());
        setMoments(ms);
        setExcluded(new Set());
        setPhase('pick');
      }
    } finally { setStage(null); }
  };
  const make = async () => {
    if (!src) return;
    stopped.current = false;
    // учимся на выборе: что оставил, что снял (игры — по экшену, у них признаков речи нет)
    const results = arranged.map((o) => o.moment);
    if (!game) setTaste(rememberChoice(results, chosen));
    const list = results.filter((_, i) => chosen.has(i)).sort((a, b) => a.start - b.start);
    setStage({ label: tx('Собираю шортсы'), step: 0, steps: list.length });
    try {
      const out = game ? await createGameShorts(src, list, layout, setStage) : await createShorts(src, list, BLOG_STYLES.find((b) => b.id === style) ?? BLOG_STYLES[0], reframe, setStage, { tight, title: withTitle });
      if (out && !stopped.current) { pickMoments.current = null; setFiles(out); setPhase('done'); }
    } finally { setStage(null); }
  };
  const open = async (f: string) => { if (await openRecent(f)) getState().setShortsOpen(false); };
  const progress = stage ? Math.min(1, (stage.step - 1 + (job?.progress ?? 0)) / Math.max(1, stage.steps)) : 0;
  const mark = (list: ShortMoment[], keep: boolean) => setExcluded((prev) => {
    const next = new Set(prev);
    for (const m of list) { if (keep) next.delete(m); else next.add(m); }
    return next;
  });
  const changeGoal = (next: ShortGoal) => {
    if (!pickMoments.current || goal === next) return;
    setGoal(next);
    setMoments(pickMoments.current(next));
  };

  return (
    <div className="modal-back" onPointerDown={(e) => { if (e.target === e.currentTarget && !busy) close(); }}>
      {editing && src && pickMoments.current && (
        <ShortOpenings source={editing} moments={moments} pick={pickMoments.current} asset={src}
          selected={starts.get(editing)} style={BLOG_STYLES.find((b) => b.id === style) ?? BLOG_STYLES[0]}
          tight={tight} title={withTitle} reframe={reframe} cancel={closeOpenings}
          apply={(choice) => {
            const next = new Map(starts);
            if (choice) next.set(editing, choice); else next.delete(editing);
            setStarts(next);
            closeOpenings();
          }} />
      )}
      <div hidden={!!editing} className="modal auto-modal shorts-modal" role="dialog" aria-label={tx('Нарезать в шортсы')} data-testid="shorts-dialog">
        <div className="modal-head">
          <h3><Scissors size={17} />{tx('Нарезать в шортсы')}</h3>
          <button className="icon-btn" onClick={close} title={busy ? tx('Остановить') : tx('Закрыть')}><X size={17} /></button>
        </div>

        {phase === 'setup' && (
          <>
            <div className="seg shorts-mode" data-testid="shorts-mode">
              <button className={!game ? 'active' : ''} disabled={busy} onClick={() => setMode('talk')} data-testid="shorts-mode-talk"><MessageSquareText size={14} />{tx('Разговор')}</button>
              <button className={game ? 'active' : ''} disabled={busy} onClick={() => setMode('game')} data-testid="shorts-mode-game"><Gamepad2 size={14} />{tx('Игра')}</button>
            </div>
            {game
              ? <p className="hint auto-lead">{tx('Запись игры с PS5, Xbox или ПК → Kadro найдёт самые яркие моменты по экшену: где громко и где кадр резко меняется — погони, перестрелки, аварии. Речь не нужна.')}</p>
              : <p className="hint auto-lead">{tx('Стрим, подкаст или влог → Kadro послушает речь, найдёт самые цепляющие моменты и сделает из каждого вертикальный ролик: кадр следует за человеком, субтитры как у блогеров, заголовок-крючок сверху.')}</p>}
            <div className="section-title">{tx('Длинное видео')}</div>
            <div className="shorts-src" data-testid="shorts-src">
              {src ? <><Film size={15} /><span className="name" title={src.path}>{src.name}</span><span className="faint">{fmtDur(src.duration)}</span></>
                : <span className="hint">{tx('Выбери видео со звуком — минимум пара минут речи.')}</span>}
            </div>
            <div className="chips">
              {videos.filter((v) => v.id !== src?.id).slice(0, 4).map((v) => (
                <button key={v.id} disabled={busy} onClick={() => setSrc(v)} title={v.path}>{v.name} <span className="faint">{fmtDur(v.duration)}</span></button>
              ))}
              <button disabled={busy} onClick={() => void pickFile()} data-testid="shorts-pick"><FolderOpen size={12} />{tx('Выбрать файл…')}</button>
            </div>
            <div className="shorts-opts">
              <div>
                <div className="section-title">{tx('Длина шортса')}</div>
                <div className="chips">{(Object.keys(SHORT_LENS) as ShortLen[]).map((k) => <button key={k} className={len === k ? 'active' : ''} disabled={busy} onClick={() => setLen(k)} data-testid={`shorts-len-${k}`}>{SHORT_LENS[k].label}</button>)}</div>
                <div className="section-title">{tx('Сколько найти')}</div>
                <div className="chips">{COUNTS.map((n) => <button key={n} className={count === n ? 'active' : ''} disabled={busy} onClick={() => setCount(n)} data-testid={`shorts-count-${n === ALL_SHORTS ? 'all' : n}`}>{n === ALL_SHORTS ? tx('Все хорошие') : n}</button>)}</div>
                <p className="hint small">{tx('Без минут и кредитов: Kadro считает всё на твоём компьютере — нарезай сколько угодно видео любой длины.')}</p>
                {!game && <>
                <div className="section-title">{tx('Язык речи')}</div>
                <div className="chips">
                  <button className={model === 'ru' ? 'active' : ''} disabled={busy} onClick={() => setModel('ru')} data-testid="shorts-lang-ru">{tx('Русский')}</button>
                  <button className={model === 'multi' ? 'active' : ''} disabled={busy} onClick={() => setModel('multi')} data-testid="shorts-lang-multi">{tx('Английский и другие')}</button>
                </div>
                </>}
              </div>
              <div>
                {game ? <>
                  <div className="section-title">{tx('Раскладка 9:16')}</div>
                  <div className="chips">
                    <button className={layout === 'blur' ? 'active' : ''} disabled={busy} onClick={() => setLayout('blur')} data-testid="shorts-layout-blur">{tx('Игра целиком, фон размыт')}</button>
                    <button className={layout === 'fill' ? 'active' : ''} disabled={busy} onClick={() => setLayout('fill')} data-testid="shorts-layout-fill">{tx('Во весь экран')}</button>
                  </div>
                  <p className="hint small">{tx('Во весь экран края игры по бокам обрежутся — зато крупно, как в шортсах.')}</p>
                </> : <>
                <div className="section-title">{tx('Субтитры')}</div>
                <div className="chips">{BLOG_STYLES.map((b) => <button key={b.id} className={style === b.id ? 'active' : ''} disabled={busy} onClick={() => setStyle(b.id)} data-testid={`shorts-style-${b.id}`}>{b.label}</button>)}</div>
                <Toggle label={tx('Кадр следует за человеком')} hint={tx('Дольше: Kadro ищет человека в каждом шортсе')} on={reframe} onChange={setReframe} testId="shorts-reframe" />
                <Toggle label={tx('Убрать паузы и «э-э»')} hint={tx('Шортс идёт плотно, как у блогеров: паузы и заминки вырезаны, субтитры сдвигаются вместе с видео')} on={tight} onChange={setTight} testId="shorts-tight" />
                <Toggle label={tx('Заголовок-крючок сверху')} hint={tx('Первые слова момента крупно на первые 3 секунды')} on={withTitle} onChange={setWithTitle} testId="shorts-title" />
                </>}
              </div>
            </div>
            <div className="shorts-more">
              {!game && (
                <label className="shorts-topic">
                  <span className="section-title">{tx('О чём искать')} <span className="faint">{tx('— необязательно')}</span></span>
                  <input className="input" type="text" value={topic} disabled={busy} maxLength={200} onChange={(e) => setTopic(e.target.value)} data-testid="shorts-topic"
                    placeholder={tx('Например: деньги, ошибки новичков, Сербия')} />
                  <span className="hint small">{tx('Темы через запятую. Kadro возьмёт только моменты про них, а тема в первых словах — лучший крючок.')}</span>
                </label>
              )}
              <div className="shorts-range-box">
                <span className="section-title">{tx('Где искать')}</span>
                <div className="shorts-range">
                  <span>{tx('с')}</span>
                  <input className="input" type="text" inputMode="numeric" value={fromS} disabled={busy} onChange={(e) => setFromS(e.target.value)} placeholder="0:00" data-testid="shorts-from" aria-label={tx('С какой минуты')} />
                  <span>{tx('до')}</span>
                  <input className="input" type="text" inputMode="numeric" value={toS} disabled={busy} onChange={(e) => setToS(e.target.value)} placeholder={src ? fmtDur(src.duration) : tx('конца')} data-testid="shorts-to" aria-label={tx('До какой минуты')} />
                </div>
                <span className={`hint small ${rangeBad ? 'err' : ''}`} data-testid="shorts-range-hint">
                  {rangeMsg || tx('Пропусти заставку и «всем привет» в начале стрима. Минуты — числом: 5 = 5:00.')}
                </span>
              </div>
            </div>
          </>
        )}

        {phase === 'pick' && (
          <>
            <div className="shorts-pick-head">
              <p className="hint auto-lead">{txj('Нашёл {0}. Отметь, какие собрать, — каждый станет отдельным проектом в «Моих проектах».', nMoments(moments.length))}</p>
              {moments.length > 3 && (
                <button className="btn small ghost" disabled={busy} data-testid="shorts-all"
                  onClick={() => mark(moments, chosen.size !== moments.length)}>
                  {chosen.size === moments.length ? tx('Снять все') : tx('Отметить все')}
                </button>
              )}
            </div>
            {!game && (
              <div className="shorts-goal">
                <div className="chips" role="group" aria-label={tx('Цель нарезки')}>
                  <strong>{tx('Цель нарезки')}</strong>
                  {GOALS.map((g) => (
                    <button key={g.id} className={goal === g.id ? 'active' : ''} disabled={busy} onClick={() => changeGoal(g.id)}
                      aria-pressed={goal === g.id} data-testid={`shorts-goal-${g.id}`}>{g.label}</button>
                  ))}
                </div>
                <p className="hint small" aria-live="polite">
                  {goal !== 'auto' && !moments.some((m) => m.reasons.includes(GOAL_REASON[goal]))
                    ? tx('Совпадений нет. Показываю лучшие моменты по общему рейтингу.')
                    : tx('Меняй цель без повторного распознавания. Похожие дубли скрыты.')}
                </p>
              </div>
            )}
            <div key={goal} className="shorts-list" data-testid="shorts-list">
              {arranged.map(({ moment: m, letter, reveal }, i) => (
                <div key={`${moments[i].start}-${m.end}`} className={`shorts-item ${chosen.has(i) ? 'on' : ''}`} data-testid="shorts-item">
                  <input id={`shorts-check-${i}`} type="checkbox" checked={chosen.has(i)} disabled={busy} onChange={(e) => mark([moments[i]], e.target.checked)} />
                  <label className="shorts-rank" htmlFor={`shorts-check-${i}`}>{i + 1}</label>
                  <div className="shorts-body">
                    <label className="shorts-body" htmlFor={`shorts-check-${i}`}>
                      <b>{game ? m.title : `«${m.hook}»`}</b>
                      <span className="hint small">{fmtTime(m.start, 30)} – {fmtTime(m.end, 30)} · {fmtDur(m.end - m.start)}</span>
                      <span className="hint small shorts-why" data-testid="shorts-why">{tx('Почему: {0}', whyOf(m))}</span>
                    </label>
                    {!game && <details className="shorts-text" data-testid="shorts-text">
                      <summary>{tx('Расшифровка')}</summary>
                      {m.words.map((w) => w.text).join(' ')}
                    </details>}
                  </div>
                  {!game && <button type="button" className="btn small shorts-openings-btn" data-testid="shorts-compare"
                    disabled={busy} onClick={(e) => { openButton.current = e.currentTarget; setEditing(moments[i]); }}>
                    {reveal !== undefined ? <LockKeyhole size={13} /> : <Split size={13} />}
                    {letter ? tx('Начало {0}', letter) : tx('Три начала')}
                  </button>}
                </div>
              ))}
            </div>
            {!game && <Toggle label={tx('Кадр следует за человеком')} hint={tx('Дольше: Kadro ищет человека в каждом шортсе')} on={reframe} onChange={setReframe} />}
            {!game && (
              <p className="hint small shorts-taste" data-testid="shorts-taste">
                {taste.n ? tx('Учтён твой вкус: выборов — {0}.', taste.n) : tx('Сними галку с неудачных — Kadro запомнит твой вкус, и в следующий раз похожие будут ниже.')}
                {taste.n > 0 && <> <button className="link" disabled={busy} onClick={() => { resetTaste(); setTaste(readTaste()); }} data-testid="shorts-taste-reset">{tx('Сбросить')}</button></>}
              </p>
            )}
          </>
        )}

        {phase === 'done' && (
          <>
            <div className="done-line"><Check size={20} /><span>{txj('Готово: {0} в «Моих проектах»', nShorts(files.length))}</span></div>
            <div className="shorts-list" data-testid="shorts-done">
              {files.map((f) => (
                <div key={f} className="shorts-item on">
                  <Film size={15} />
                  <span className="shorts-body"><b>{base(f).replace(/\.kadro$/, '')}</b></span>
                  <button className="btn small" onClick={() => void open(f)} data-testid="shorts-open">{tx('Открыть')}</button>
                </div>
              ))}
            </div>
            <p className="hint small">{tx('Проекты лежат в «Документы → Kadro → Шортсы». Открой любой, поправь и экспортируй.')}</p>
          </>
        )}

        {stage && (<div className="auto-progress" data-testid="shorts-progress"><span>{stage.label}…</span><Progress value={progress} /></div>)}
        <div className="actions">
          {phase === 'pick' && !busy && <button className="btn ghost" onClick={() => { pickMoments.current = null; setPhase('setup'); }}>{tx('Назад')}</button>}
          <button className="btn" onClick={close}>{busy ? tx('Остановить') : tx('Закрыть')}</button>
          {phase === 'setup' && <button className="btn primary" disabled={busy || !src || rangeBad} onClick={() => void find()} data-testid="shorts-find"><Scissors size={15} />{tx('Найти моменты')}</button>}
          {phase === 'pick' && <button className="btn primary" disabled={busy || !chosen.size} onClick={() => void make()} data-testid="shorts-make">{txj('Собрать {0}', nShorts(chosen.size))}</button>}
          {phase === 'done' && files[0] && <button className="btn primary" onClick={() => void open(files[0])} data-testid="shorts-open-first">{tx('Открыть первый')}</button>}
        </div>
      </div>
    </div>
  );
}
