// Окно «Авто-ролик»: выбрать видео, фото и музыку, стиль, формат и длину — Kadro сам смонтирует ролик
// (лучшие куски видео, склейки в ритм музыки, переходы, цвет, надпись). Дальше его можно править как обычно.
import { tx } from '../../shared/i18n';
import { txj } from '../txj';
import { Film, FolderOpen, Image as ImageIcon, Mountain, Music, ScanFace, Sparkles, TriangleAlert, WandSparkles, X, Zap } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AUTO_STYLES, isFullLength, type AutoStyle, type AutoStyleDef } from '../../shared/autoEdit';

import type { AutoFocus } from '../../shared/director';
import type { AspectKey } from '../../shared/types';
import { buildAutoEdit, cancelAutoEdit, loadDemoFiles, type AutoStage } from '../actions';
import { api, getState, useStore } from '../store';
import { TELEGRAM_CHANNEL } from '../../shared/links';
import { Progress } from './controls';
import { PersonalCard, PersonalSettings, usePersonalStyle } from './PersonalStyle';

/** Длины первых кадров стиля (для полоски ритма на карточке). */
export function rhythmOf(s: AutoStyleDef): number[] {
  const out: number[] = [];
  for (let j = 0, sum = 0; sum < 12 && j < 24; j++) {
    const k = s.cut * s.pattern[j % s.pattern.length] * (j === 0 ? s.first : 1);
    out.push(k);
    sum += k;
  }
  return out;
}

const VIDEO_EXT = /\.(mp4|mov|m4v|mkv|webm|avi|wmv|mts|m2ts|3gp|gif)$/i;
const IMAGE_EXT = /\.(png|jpe?g|webp|bmp|heic)$/i;
const AUDIO_EXT = /\.(mp3|wav|m4a|aac|ogg|opus|flac|wma)$/i;
const base = (p: string) => p.split(/[\\/]/).pop() ?? p;
const fmtDur = (s: number) => { const t = Math.round(s); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

const ASPECTS: { value: AspectKey; label: string; where: string }[] = [
  { value: '9:16', label: '9:16', where: 'TikTok, Reels, Shorts' },
  { value: '16:9', label: '16:9', where: 'YouTube' },
  { value: '1:1', label: '1:1', where: tx('пост') },
  { value: '4:5', label: '4:5', where: 'Instagram' },
];
const LENGTHS: { value: number | 'auto' | 'full' | 'song'; label: string; hint: string }[] = [
  { value: 'auto', label: tx('Клип'), hint: tx('Короткий клип под музыку из лучших мест — до 45 секунд') },
  { value: 15, label: tx('15 с'), hint: tx('Клип под музыку на 15 секунд') },
  { value: 30, label: tx('30 с'), hint: tx('Клип под музыку на 30 секунд') },
  { value: 60, label: tx('1 мин'), hint: tx('Клип под музыку на минуту') },
  { value: 'song', label: tx('Вся песня'), hint: tx('Клип под бит на всю песню: лучшие куски видео, склейки на долях от начала до конца трека') },
  { value: 180, label: tx('3 мин'), hint: tx('Ролик на 3 минуты: все файлы по порядку съёмки, лучшие куски каждого, звук видео остаётся') },
  { value: 600, label: tx('10 мин'), hint: tx('Ролик на 10 минут: все файлы по порядку съёмки, лучшие куски каждого, звук видео остаётся') },
  { value: 'full', label: tx('Весь материал'), hint: tx('Фильм из всего: каждый файл по порядку съёмки, из него — хорошие места без тряски и пустоты (примерно треть хорошего). Длина — от материала, до 30 минут') },
];
/** Столько файлов и больше — по умолчанию «Весь материал» (из 60 кусков клип на 40 секунд никому не нужен). */
const MANY_FILES = 8;
const FOCUS = [
  { id: 'auto', icon: Sparkles, label: tx('Авто'), hint: tx('В начале — герой или действие, на дропе — движение, в финале — реакция или красивый план.') },
  { id: 'people', icon: ScanFace, label: tx('Люди'), hint: tx('В приоритете лица и реакции. Подходит для влогов, интервью и эдитов с персонажами.') },
  { id: 'action', icon: Zap, label: tx('Экшен'), hint: tx('Больше действия и быстрых движений. Смаз и тряска снижают оценку кадра.') },
  { id: 'scenic', icon: Mountain, label: tx('Виды'), hint: tx('В приоритете спокойные общие планы. Подходит для путешествий и прогулок.') },
] as const;
const SOUNDS: { value: 'off' | 'quiet' | 'on'; label: string }[] = [
  { value: 'off', label: tx('Только музыка') }, { value: 'quiet', label: tx('Видео тихо под музыкой') }, { value: 'on', label: tx('Видео и музыка') },
];

export function AutoEditDialog() {
  const open = useStore((s) => s.autoOpen);
  const last = useStore((s) => s.autoLast);
  const projAspect = useStore((s) => s.project.settings.aspect);
  const assets = useStore((s) => s.project.assets);
  const demoBeat = useStore((s) => s.demo?.beat ?? null);
  const [files, setFiles] = useState<string[]>(open?.files ?? []);
  const [music, setMusic] = useState<string | null>(open?.music !== undefined ? open.music : last?.music ?? null);
  const personal = usePersonalStyle();
  const [style, setStyle] = useState<AutoStyle | 'personal'>(last?.personal && personal.profile ? 'personal' : last?.style ?? 'energy');
  const [aspect, setAspect] = useState<AspectKey>(open?.fresh ? last?.aspect ?? getState().defaultFormat ?? '9:16' : projAspect);
  const [length, setLengthRaw] = useState<number | 'auto' | 'full' | 'song'>(open?.length ?? last?.length ?? 'auto');
  const lengthTouched = useRef(false);
  const setLength = (l: number | 'auto' | 'full' | 'song') => { lengthTouched.current = true; setLengthRaw(l); if (isFullLength(l) && sound === 'off') setSound('quiet'); };
  const [title, setTitle] = useState(open?.fresh ? '' : last?.title ?? '');
  const [focus, setFocus] = useState<AutoFocus>(last?.focus ?? 'auto');
  const [followFaces, setFollowFaces] = useState(last?.followFaces !== false);
  const [peak, setPeak] = useState(last?.peak ?? false);
  const canPickPeak = !!music && typeof length === 'number' && !isFullLength(length);
  const [sound, setSound] = useState<'off' | 'quiet' | 'on'>(last?.videoSound ?? 'off');
  const [hook, setHook] = useState(last?.hook !== false);
  const [stage, setStage] = useState<AutoStage | null>(null);
  const [note, setNote] = useState('');
  const job = useStore((s) => (stage?.jobId ? s.jobs[stage.jobId] : undefined));

  useEffect(() => { void loadDemoFiles(); }, []);
  // много файлов — сразу «Весь материал» со звуком видео (если длину ещё не выбирали руками)
  useEffect(() => {
    if (lengthTouched.current || files.length < MANY_FILES || isFullLength(length)) return;
    setLengthRaw('full');
    setSound((s) => (s === 'off' ? 'quiet' : s));
  }, [files.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => { if (stage) cancelAutoEdit(); else getState().setAutoOpen(null); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  if (!open) return null;

  const library = assets.filter((a) => !a.derived && !a.missing && (a.kind === 'video' || a.kind === 'image'));
  const songs = assets.filter((a) => !a.derived && !a.missing && a.kind === 'audio');
  const musicChoices = [...new Set([...(demoBeat ? [demoBeat] : []), ...songs.map((a) => a.path), ...(music ? [music] : [])])];
  const add = (paths: string[]) => {
    const pics = paths.filter((p) => !AUDIO_EXT.test(p));
    const audio = paths.filter((p) => AUDIO_EXT.test(p));
    setFiles((cur) => [...cur, ...pics.filter((p) => !cur.includes(p))]);
    if (audio.length && !music) setMusic(audio[0]);
    setNote(audio.length > (music ? 0 : 1) ? tx('Звуковые файлы не идут в кадр — музыку выбери ниже.') : '');
  };
  const pick = async () => add(await api.pickMedia());
  const pickMusic = async () => { const p = await api.pickMusic(); if (p) setMusic(p); };
  const go = async () => {
    setNote('');
    setStage({ label: tx('Готовлю'), step: 0, steps: 1 });
    try {
      const r = await buildAutoEdit({ files, music, style: style === 'personal' ? 'clean' : style,
        personal: style === 'personal' ? personal.profile ?? undefined : undefined,
        aspect, length, title, videoSound: music ? sound : 'on', hook,
        focus, followFaces, peak: canPickPeak && peak }, { fresh: open.fresh, onStage: setStage });
      if (r) getState().setAutoOpen(null);
    } finally {
      setStage(null);
    }
  };
  const nameOf = (p: string) => (p === demoBeat ? tx('Демо-бит Kadro') : assets.find((a) => a.path === p)?.name ?? base(p));
  const songDur = music ? assets.find((a) => a.path === music)?.duration ?? 0 : 0;
  const progress = stage ? Math.min(1, (stage.step + (job?.progress ?? 0)) / Math.max(1, stage.steps)) : 0;
  const busy = !!stage;

  return (
    <div className="modal-back" onPointerDown={(e) => { if (e.target === e.currentTarget && !busy) close(); }}>
      <div className="modal auto-modal" role="dialog" aria-label={tx('Авто-ролик')} data-testid="auto-dialog">
        <div className="modal-head">
          <h3><WandSparkles size={17} />{tx('Авто-ролик')}</h3>
          <button className="icon-btn" onClick={close} title={busy ? tx('Остановить') : tx('Закрыть')}><X size={17} /></button>
        </div>
        <p className="hint auto-lead">{tx('Выбери, что показать. Kadro подберёт кадры и ритм, а после сборки можно заменить отдельный момент.')}</p>

        <div className="auto-body">
          <div className="auto-col">
            <div className="section-title">{isFullLength(length) ? tx('Видео и фото по порядку съёмки') : tx('Видео и фото')}</div>
            <div className="auto-files" data-testid="auto-files">
              {files.length === 0 && <div className="auto-empty">{tx('Добавь видео и фото, из которых собрать ролик.')}</div>}
              {files.map((f, i) => (
                <div key={f} className="auto-file" title={f} data-testid="auto-file">
                  {IMAGE_EXT.test(f) ? <ImageIcon size={14} /> : <Film size={14} />}
                  <span className="name">{i + 1}. {nameOf(f)}</span>
                  <button className="icon-btn" disabled={busy} title={tx('Убрать')} aria-label={tx('Убрать {0}', base(f))} onClick={() => setFiles(files.filter((x) => x !== f))}><X size={13} /></button>
                </div>
              ))}
            </div>
            <div className="row-btns auto-file-btns">
              <button className="btn" disabled={busy} onClick={() => void pick()} data-testid="auto-add-files"><FolderOpen size={14} />{tx('Добавить файлы…')}</button>
              {!open.fresh && library.length > 0 && (
                <button className="btn ghost" disabled={busy} onClick={() => add(library.map((a) => a.path))} data-testid="auto-from-library">{txj('Из медиатеки ({0})', library.length)}</button>
              )}
              {files.length > 0 && <button className="btn ghost" disabled={busy} onClick={() => setFiles([])}>{tx('Очистить')}</button>}
            </div>

            <div className="section-title">{tx('Какие кадры искать')}</div>
            <div className="auto-focus" role="group" aria-label={tx('Какие кадры искать')}>
              {FOCUS.map(({ id, icon: Icon, label, hint }) => (
                <button key={id} disabled={busy} title={hint} aria-pressed={focus === id} onClick={() => setFocus(id)} data-testid={`auto-focus-${id}`}>
                  <Icon size={15} />{label}
                </button>
              ))}
            </div>
            <p className="hint small auto-focus-hint">{FOCUS.find((x) => x.id === focus)?.hint}</p>
            <label className="auto-check">
              <input type="checkbox" checked={followFaces} disabled={busy} onChange={(e) => setFollowFaces(e.target.checked)} data-testid="auto-follow" />
              {tx('Удерживать лицо в кадре при обрезке')}
            </label>
            <div className="section-title">{tx('Музыка')}</div>
            <div className="chips auto-music">
              <button className={music === null ? 'active' : ''} disabled={busy} onClick={() => setMusic(null)} data-testid="auto-music-none">{tx('Без музыки')}</button>
              {musicChoices.map((p) => (
                <button key={p} className={music === p ? 'active' : ''} disabled={busy} onClick={() => setMusic(p)} title={p}
                  data-testid={p === demoBeat ? 'auto-music-demo' : 'auto-music-file'}><Music size={12} />{nameOf(p)}</button>
              ))}
              <button disabled={busy} onClick={() => void pickMusic()} data-testid="auto-music-pick"><FolderOpen size={12} />{tx('Выбрать…')}</button>
            </div>
            {music
              ? (<>
                {canPickPeak && <label className="auto-check">
                  <input type="checkbox" checked={peak} disabled={busy} onChange={(e) => setPeak(e.target.checked)} data-testid="auto-peak" />
                  {tx('Найти самый выразительный отрывок трека')}
                </label>}
                <div className="section-title">{tx('Звук из видео')}</div>
                <div className="chips">{SOUNDS.map((x) => <button key={x.value} className={sound === x.value ? 'active' : ''} disabled={busy} onClick={() => setSound(x.value)} data-testid={`auto-sound-${x.value}`}>{x.label}</button>)}</div>
              </>)
              : <p className="hint small">{tx('Без музыки склейки идут ровно по темпу стиля, звук видео остаётся.')}</p>}
          </div>

          <div className="auto-col">
            <div className="section-title">{tx('Стиль')}</div>
            <div className="auto-styles">
              {AUTO_STYLES.map((s) => (
                <button key={s.id} className={`auto-style ${style === s.id ? 'active' : ''}`} disabled={busy} onClick={() => setStyle(s.id)} data-testid={`auto-style-${s.id}`} title={s.hint}>
                  <span className="sw" style={{ background: s.swatch }}>
                    {/* ритм склеек стиля: ширина полоски — длина кадра */}
                    <span className="rhythm" aria-hidden>{rhythmOf(s).map((w, i) => <i key={i} style={{ flexGrow: w }} />)}</span>
                  </span>
                  <b>{s.label}</b>
                </button>
              ))}
              <PersonalCard active={style === 'personal'} busy={busy} profile={personal.profile} choose={() => setStyle('personal')} />
            </div>
            {style === 'personal' ? <PersonalSettings data={personal} busy={busy} />
              : <p className="hint small auto-style-hint" data-testid="auto-style-hint">{AUTO_STYLES.find((x) => x.id === style)?.hint}</p>}
            <div className="section-title">{tx('Формат')}</div>
            <div className="chips">{ASPECTS.map((x) => <button key={x.value} className={aspect === x.value ? 'active' : ''} disabled={busy} title={x.where} onClick={() => setAspect(x.value)} data-testid={`auto-aspect-${x.value.replace(':', '-')}`}>{x.label} <span className="faint">{x.where}</span></button>)}</div>
            <div className="section-title">{tx('Длина')}</div>
            <div className="chips">{LENGTHS.map((x) => <button key={String(x.value)} className={length === x.value ? 'active' : ''} disabled={busy || (x.value === 'song' && !music)} title={x.value === 'song' && !music ? tx('Сначала выбери музыку') : x.hint} onClick={() => setLength(x.value)} data-testid={`auto-len-${x.value}`}>{x.label}{x.value === 'song' && songDur ? <span className="faint"> {fmtDur(songDur)}</span> : null}</button>)}</div>
            {isFullLength(length) && (
              <label className="welcome-check auto-hook" data-testid="auto-hook">
                <input type="checkbox" checked={hook} disabled={busy} onChange={(e) => setHook(e.target.checked)} />
                <span>{tx('Начать с лучшего момента — 1–2 секунды самого яркого кадра, потом всё по порядку (так ролик не пролистывают)')}</span>
              </label>
            )}
            <p className="hint small" data-testid="auto-len-hint">{LENGTHS.find((x) => x.value === length)?.hint}
              {files.length >= MANY_FILES && !isFullLength(length) ? ' ' + tx('Файлов много ({0}) — для ролика из всего выбери «Весь материал».', files.length) : ''}
              {music && isFullLength(length) && files.length < MANY_FILES ? ' ' + tx('Это фильм по порядку, склеек в нём мало. Монтаж под бит на всю песню — «Вся песня».') : ''}</p>
            <div className="section-title">{tx('Надпись в начале')}</div>
            <input className="input auto-title" placeholder={tx('Например: Лето на море. Пусто — без надписи')} value={title} maxLength={60} disabled={busy}
              onChange={(e) => setTitle(e.target.value)} data-testid="auto-title" />
          </div>
        </div>

        {note && <div className="warn"><TriangleAlert size={15} /><span>{note}</span></div>}
        {!busy && files.length >= MANY_FILES && (
          <p className="hint small auto-guide">{tx('Как снимать, чтобы авто-ролик вышел лучше, и разборы монтажа — в канале Kadro.')}{' '}
            <button className="link" onClick={() => void api.openUrl(TELEGRAM_CHANNEL)} data-testid="auto-guide-tg">{tx('Открыть гайды')}</button></p>
        )}
        {open.fresh && !busy && <p className="hint small auto-fresh">{tx('Ролик откроется новым проектом. Текущий, если в нём есть несохранённое, останется в «Моих проектах».')}</p>}
        {stage && (<div className="auto-progress" data-testid="auto-progress"><span>{stage.label}…</span><Progress value={progress} /></div>)}
        <div className="actions">
          <button className="btn" onClick={close} data-testid="auto-cancel">{busy ? tx('Остановить') : tx('Отмена')}</button>
          <button className="btn primary" disabled={busy || !files.length || (style === 'personal' && !personal.profile)} onClick={() => void go()} data-testid="auto-build"><WandSparkles size={15} />{tx('Собрать ролик')}</button>
        </div>
      </div>
    </div>
  );
}
