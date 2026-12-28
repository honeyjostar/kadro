import { useState } from 'react';
import { Blend, Frame, Layers3, Palette, Snowflake, Waves } from 'lucide-react';
import { tx } from '../../shared/i18n';
import { clipDuration, clipEnd, clipLocked, sourceTimeAt } from '../../shared/timeline';
import { spatialMaskSafe } from '../../shared/objectFx';
import {
  DEFAULT_FRAME, DEFAULT_TINT, DEFAULT_TRAIL, insertDepthTitle, revealLimit,
  revealOn, setMaskReveal, type RevealMode,
} from '../../shared/smartMask';
import type { MediaClip, ObjectFx } from '../../shared/types';
import { setObjectFx } from '../actions';
import { getState, useStore } from '../store';
import { ColorField, Seg, Slider, Toggle } from './controls';
import './SmartMaskTools.css';

const pct = (v: number) => Math.round(v * 100) + '%';
const seconds = (v: number) => tx('{0} с', v.toFixed(2));

/** Инструменты уже посчитанной маски. Открытие вкладки само по себе проект не меняет. */
export function SmartMaskTools({ clip, busy }: { clip: MediaClip; busy: boolean }) {
  const project = useStore(s => s.project);
  const locked = clipLocked(project, clip.id);
  const available = !busy && !locked;
  const fx = clip.objFx ?? {};
  const safe = spatialMaskSafe(clip);
  const reveal = revealOn(clip);
  const tools = [
    ['tint', tx('Цвет'), Palette, !!fx.tint],
    ['still', tx('Стоп-фон'), Snowflake, safe && !!fx.still],
    ['trail', tx('След'), Waves, safe && !!fx.trail],
    ['frame', tx('Рамка'), Frame, safe && !clip.mask && !!fx.frame],
    ['title', tx('Глубина'), Layers3, !!fx.front],
    ['reveal', tx('Переход'), Blend, safe && reveal],
  ] as const;
  type Tab = typeof tools[number][0];
  const [tab, setTab] = useState<Tab>(() => tools.find(t => t[3])?.[0] ?? 'tint');
  const [text, setText] = useState('');
  const maxReveal = revealLimit(project, clip.id);
  const duration = clip.transitionOut?.duration ?? 0.65;
  const fps = project.assets.find(a => a.id === clip.assetId)?.fps || project.settings.fps || 30;
  const last = Math.max(0, clip.out - clip.in - 1 / fps);
  const frameTime = (at: number) => clip.in + Math.min(last, Math.max(0, Math.round((at - clip.in) * fps) / fps));
  const set = (patch: Partial<ObjectFx>) => { if (available) setObjectFx(clip.id, patch); };
  const hold = () => {
    const s = getState();
    s.setPlaying(false);
    const at = frameTime(sourceTimeAt(clip, s.playhead));
    set({ still: { at } });
  };
  const changeReveal = (mode: RevealMode | null, seconds = duration, coalesce = false) => {
    if (!available) return;
    const s = getState();
    s.setPlaying(false);
    s.commit(p => setMaskReveal(p, clip.id, mode, seconds), coalesce ? 'mask-reveal-' + clip.id : undefined);
    if (mode) {
      const length = Math.min(maxReveal, seconds);
      s.setPlayhead(clipEnd(clip) - length * 0.40);
    }
  };
  const title = () => {
    if (!available) return;
    const s = getState();
    const r = insertDepthTitle(s.project, clip.id, text);
    if (!r.titleId) return;
    s.commit(() => r.project);
    s.setPlaying(false);
    if (s.playhead < clip.start || s.playhead >= clipEnd(clip)) s.setPlayhead(clip.start + clipDuration(clip) / 2);
    s.select([r.titleId]);
    s.toast(tx('Надпись на отдельной дорожке. Перетащи её между планами в плеере.'), 'ok');
  };
  return <section className="smart-mask" data-testid="smart-mask">
    <div className="section-title">{tx('Умная маска 2.0')}</div>
    <div className="smart-mask-grid">
      {tools.map(([id, name, Icon, on]) =>
        <button key={id} type="button" className={on ? 'enabled' : undefined} aria-pressed={tab === id}
          onClick={() => setTab(id)} data-testid={'mask-tab-' + id}>
          <Icon size={16} aria-hidden />{name}
        </button>)}
    </div>
    {!available ? <p className="hint small">{locked ? tx('Дорожка заблокирована') : tx('Веду объект по клипу…')}</p> :
    !safe && tab !== 'tint' && tab !== 'title' ? <p className="hint small">{tx('Движение и рамка приостановлены, пока включено скрытие лиц или объекта.')}</p> :
    tab === 'tint' ? <>
      <Toggle label={tx('Перекрасить объект')} hint={tx('Цвет меняется внутри маски. Тени и блики остаются.')}
        on={!!fx.tint} onChange={v => set({ tint: v ? { ...DEFAULT_TINT } : undefined })} testId="mask-tint" />
      {fx.tint && <>
        <ColorField label={tx('Новый цвет')} value={fx.tint.color} onChange={color => set({ tint: { ...fx.tint!, color } })} />
        <Slider label={tx('Сила')} min={0.05} max={1} value={fx.tint.amount} format={pct}
          onChange={amount => set({ tint: { ...fx.tint!, amount } })} testId="mask-tint-amount" />
      </>}
    </> : tab === 'still' ? <>
      <Toggle label={tx('Остановить фон')} hint={tx('Выбери пустой кадр фона, чтобы силуэт не двоился. Движение объекта и звук сохранятся.')}
        on={!!fx.still} onChange={v => v ? hold() : set({ still: undefined })} testId="mask-still" />
      {fx.still && <>
        <Slider label={tx('Кадр из клипа')} min={0} max={last} step={1 / fps}
          value={frameTime(fx.still.at) - clip.in} format={seconds}
          onChange={v => set({ still: { at: frameTime(v + clip.in) } })} testId="mask-still-at" />
        <button type="button" className="btn small block" onClick={hold} data-testid="mask-still-here">{tx('Взять фон у курсора')}</button>
      </>}
    </> : tab === 'trail' ? <>
      <Toggle label={tx('Неоновый след')} hint={tx('За движущимся предметом остаются его силуэты из предыдущих кадров.')}
        on={!!fx.trail} onChange={v => set({ trail: v ? { ...DEFAULT_TRAIL } : undefined })} testId="mask-trail" />
      {fx.trail && <>
        <ColorField label={tx('Цвет следа')} value={fx.trail.color} onChange={color => set({ trail: { ...fx.trail!, color } })} />
        <Slider label={tx('Шаг следа')} min={0.04} max={0.35} step={0.01} format={seconds}
          value={fx.trail.delay} onChange={delay => set({ trail: { ...fx.trail!, delay } })} testId="mask-trail-delay" />
        <Slider label={tx('Силуэты')} min={1} max={3} step={1} value={fx.trail.count} format={String}
          onChange={count => set({ trail: { ...fx.trail!, count } })} testId="mask-trail-count" />
        {clipDuration(clip) <= fx.trail.delay * fx.trail.count + 0.09 &&
          <p className="hint small">{tx('Короткий клип. Уменьши шаг следа, чтобы поместились все силуэты.')}</p>}
      </>}
    </> : tab === 'frame' ? <>
      {clip.mask ? <p className="hint small">{tx('Чтобы применить рамку, отключи обычную маску клипа.')}</p> : <>
        <Toggle label={tx('Выход за рамку')} hint={tx('Края фона скрыты, объект выходит за границы кадра.')}
          on={!!fx.frame} onChange={v => set({ frame: v ? { ...DEFAULT_FRAME } : undefined })} testId="mask-frame" />
        {fx.frame && <>
          <Seg value={fx.frame.edges} options={[{ value: 'bars', label: tx('Полосы') }, { value: 'sides', label: tx('По бокам') }, { value: 'all', label: tx('Везде') }]}
            onChange={edges => set({ frame: { ...fx.frame!, edges } })} testId="mask-edges" />
          <Slider label={tx('Отступ')} min={0.03} max={0.4} value={fx.frame.inset} format={pct}
            onChange={inset => set({ frame: { ...fx.frame!, inset } })} testId="mask-inset" />
        </>}
      </>}
    </> : tab === 'title' ? <>
      <p className="hint small">{tx('Выдели ближний предмет. Надпись появится за ним и перед остальными объектами.')}</p>
      <input className="input" type="text" maxLength={140} placeholder={tx('Текст между планами')} aria-label={tx('Текст между планами')}
        value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) title(); }}
        data-testid="mask-depth-input" />
      <button type="button" className="btn block" disabled={!text.trim()} onClick={title} data-testid="mask-depth-add">{tx('Вставить надпись')}</button>
    </> : maxReveal < 0.1 ? <p className="hint small">{tx('Нужны два соседних плана на основной дорожке. Выдели объект на первом.')}</p> : <>
      <Toggle label={tx('Переход через объект')} hint={tx('Фон сменится первым. Планы перекроются на длину перехода, ролик станет короче.')}
        on={reveal} onChange={v => changeReveal(v ? 'zoomout' : null)} testId="mask-reveal" />
      {reveal && <>
        <Seg<RevealMode> value={fx.reveal!.motion}
          options={[{ value: 'left', label: tx('Влево') }, { value: 'zoomout', label: tx('Наезд') }, { value: 'right', label: tx('Вправо') }]}
          onChange={motion => changeReveal(motion)} testId="mask-motion" />
        <Slider label={tx('Длительность')} min={0.1} max={maxReveal} step={0.01} format={seconds} value={duration}
          onChange={v => changeReveal(fx.reveal!.motion, v, true)} testId="mask-duration" />
        <button type="button" className="btn small block" onClick={() => {
          getState().setPlayhead(Math.max(clip.start, clipEnd(clip) - duration - 0.35));
          getState().setPlaying(true);
        }} data-testid="mask-preview">{tx('Посмотреть стык')}</button>
      </>}
    </>}
  </section>;
}
