import { Check, ChevronLeft, ChevronRight, CirclePlus, Palette, RotateCcw, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { changeWheel, cleanGrade, parseGallery, SLOTS, ZERO, type Gallery, type Look } from '../../shared/colorStudio';
import { TONES, type Tone, type Wheel } from '../../shared/grade';
import { tx } from '../../shared/i18n';
import { clipEnd, updateClip } from '../../shared/timeline';
import type { MediaAsset, MediaClip } from '../../shared/types';
import { getState } from '../store';
import { fmtTime } from '../util';
import { ColorScopes, GradeFrame, useColorFrame } from './ColorStudioPreview';
import './ColorStudio.css';

const STORE = 'kadro.colorStudio.v1';
const names: Record<Tone, string> = { shadows:tx('Тени'), midtones:tx('Полутона'), highlights:tx('Света') };
type Mode = 'single' | 'split' | 'grid';
function loadGallery() {
  try { return parseGallery(localStorage.getItem(STORE)); }
  catch { return parseGallery(null); }
}
const equal = (a: Look | null, b: Look) => a === b || JSON.stringify(a) === JSON.stringify(b);
const signed = (v: number) => (v > 0 ? '+' : '') + Math.round(100*v);

function ColorWheel({ tone, value, change }: { tone: Tone; value: Wheel; change: (v: Wheel) => void }) {
  const panel = useRef<HTMLButtonElement>(null);
  const position = (x: number, y: number) => {
    const rect = panel.current!.getBoundingClientRect();
    change({ ...value, x: (x - rect.left)*2/rect.width-1, y:(y - rect.top)*2/rect.height-1 });
  };
  return <section className="cs-dial">
    <div><b>{names[tone]}</b>
      <button className="icon-btn" disabled={!value.l && !value.x && !value.y} title={tx('Сбросить круг')}
        aria-label={tx('Сбросить круг') + ' · ' + names[tone]} onClick={() => change(ZERO)}><RotateCcw size={12}/></button>
    </div>
    <button className="cs-wheel" ref={panel} data-testid={'wheel-'+tone} aria-label={names[tone]}
      title={tx('Тяни точку или используй стрелки. Двойной щелчок вернёт цвет в центр.')}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        position(e.clientX,e.clientY);
      }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) position(e.clientX,e.clientY); }}
      onDoubleClick={() => change({ ...value,x:0,y:0 })}
      onKeyDown={(e) => {
        const d = e.shiftKey ? .1 : .025;
        const x = e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0;
        const y = e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0;
        if (x || y) {
          e.preventDefault();
          change({ ...value,x:value.x+x,y:value.y+y });
        }
        if (e.key === 'Home') change({...value,x:0,y:0});
      }}>
      <i style={{left:(value.x+1)*50+'%', top:(value.y+1)*50+'%'}} />
    </button>
    <input type="range" min={-1} max={1} step=".01" className="slider" value={value.l} data-testid={'level-'+tone}
      aria-label={tx('Яркость') + ' · ' + names[tone]} onChange={(e) => change({...value,l:e.currentTarget.valueAsNumber})}
      onDoubleClick={() => change({...value,l:0})}/>
    <output>{signed(value.l)}</output>
  </section>;
}

/** Настройки на черновике. Применение ко всему клипу — один шаг истории. */
export function ColorStudio({ clip, asset, close }: { clip: MediaClip; asset: MediaAsset; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [base] = useState<Look>(() => ({ color:clip.color, grade:clip.grade }));
  const [draft,setDraft] = useState<Look>(base);
  const [slots,setSlots] = useState(loadGallery);
  const [mode,setMode] = useState<Mode>('single');
  const [pending,setPending] = useState<number>();
  const [failed,setFailed] = useState(false);
  const [pixels,setPixels] = useState<ImageData | null>(null);
  const fps = asset.fps || getState().project.settings.fps;
  const last = Math.max(clip.start,clipEnd(clip)-1/(fps*clip.speed));
  const [time,setTime] = useState(() => {
    const head = getState().playhead;
    return head >= clip.start && head < clipEnd(clip) ? Math.min(last,head) : (clip.start+last)/2;
  });
  const image = useColorFrame(clip,asset,time);
  useEffect(() => {
    getState().setPlaying(false);
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const count = slots.filter(Boolean).length;
  const selected = slots.findIndex(slot => equal(slot,draft));
  const changed = !equal(base,draft);
  const edit = (next: Look) => {
    setPending(undefined);
    if (mode === 'grid') setMode('single');
    setDraft(next);
  };
  const save = (next: Gallery) => {
    setPending(undefined);
    try {
      localStorage.setItem(STORE, JSON.stringify(next));
      setFailed(false);
      setSlots(next);
      if (mode === 'grid' && (next.filter(Boolean).length<2 || !next.some(slot=>equal(slot,draft)))) setMode('single');
    } catch { setFailed(true); }
  };
  const apply = () => {
    if (!changed) return;
    getState().commit(p => updateClip(p,clip.id,{color:draft.color,grade:draft.grade}));
    close();
  };
  const select = (i: number) => {
    setPending(undefined);
    const saved = slots[i];
    if (saved) setDraft(saved);
    else save(slots.map((slot,j) => i===j ? draft : slot));
  };
  const step = (direction: number) => setTime(t => Math.max(clip.start,Math.min(last,t+direction/(fps*clip.speed))));
  const protect = draft.grade?.skin ?? 0;
  const toggle = (m: Mode) => {
    setPending(undefined);
    setMode(m);
  };

  return <dialog ref={ref} data-testid="color-studio" className="cs-dialog" aria-label="Color Studio"
    onKeyDown={(e) => e.stopPropagation()} onCancel={(e) => {e.preventDefault(); close();}}>
    <header>
      <span className="cs-icon"><Palette size={20}/></span>
      <h3>Color Studio</h3><span className="ellipsis">{asset.name}</span>
      <button className="icon-btn" onClick={close} aria-label={tx('Закрыть')}><X size={18}/></button>
    </header>
    <div className="cs-body">
      <section className="cs-monitor">
        <div className="cs-toolbar">
          <div className="seg">
            <button type="button" className={mode==='single'?'active':''} onClick={() => toggle('single')} data-testid="grade-single">{tx('Кадр')}</button>
            <button type="button" className={mode==='split'?'active':''} onClick={() => toggle('split')} data-testid="grade-split">{tx('До / После')}</button>
            <button type="button" className={mode==='grid'?'active':''} onClick={() => toggle('grid')} disabled={count<2}
              title={count<2 ? tx('Сохрани хотя бы два варианта') : undefined} data-testid="grade-grid">{tx('Сравнить')} · {count}</button>
          </div>
          <button type="button" className="btn small ghost" onClick={() => edit(base)} disabled={!changed} data-testid="grade-revert">
            <RotateCcw size={13}/>{tx('Вернуть цвет клипа')}
          </button>
        </div>
        <div className={'cs-images cs-'+mode+(count>2?' cs-quad':'')+(image && image.naturalWidth>image.naturalHeight?' cs-landscape':'')}>
          {!image ? <span role="status">{image === null ? tx('Не удалось открыть кадр. Проверь файл или выбери другой момент.') : tx('Открываю кадр…')}</span> :
            mode === 'grid' ? slots.map((slot,i) => slot &&
              <button type="button" key={i} className="cs-frame" aria-pressed={i===selected} onClick={() => select(i)} data-testid={'grade-view-'+SLOTS[i]}>
                <GradeFrame image={image} look={slot} id={'grade-image-'+SLOTS[i]} measure={i===selected?setPixels:undefined} />
                <b>{SLOTS[i]}{i===selected && <Check size={14}/>}</b>
              </button>) :
              <>
                {mode==='split' && <div className="cs-frame">
                  <GradeFrame image={image} id="grade-source"/>
                  <b>{tx('Исходник')}</b>
                </div>}
                <div className="cs-frame">
                  <GradeFrame image={image} look={draft} id="grade-preview" measure={setPixels}/>
                  {mode==='split' && <b>{tx('После')}</b>}
                </div>
              </>}
        </div>
        {asset.kind === 'video' && <div className="cs-seek">
          <button className="icon-btn" onClick={() => step(-1)} disabled={time<=clip.start} aria-label={tx('Предыдущий кадр')}><ChevronLeft size={17}/></button>
          <input type="range" className="slider" min={clip.start} max={last} step="any" value={time} aria-label={tx('Кадр')} data-testid="grade-seek"
            onChange={(e)=>setTime(e.currentTarget.valueAsNumber)}/>
          <button className="icon-btn" onClick={() => step(1)} disabled={time>=last} aria-label={tx('Следующий кадр')}><ChevronRight size={17}/></button>
          <time>{fmtTime(time, getState().project.settings.fps,true)}</time>
        </div>}
        <div className="cs-gallery">
          <div className="cs-gallery-head">
            <b>{tx('Галерея цвета')}</b>
            <span>{tx('На этом компьютере')}</span>
          </div>
          <div className="cs-slots">
            {slots.map((s,i) => <div key={i} className={i===selected ? 'cs-picked':''}>
              <button type="button" onClick={() => select(i)} data-testid={'grade-slot-'+SLOTS[i]} aria-pressed={i===selected}
                disabled={!s && selected>=0}
                title={s ? tx('Использовать вариант {0}',SLOTS[i]) : tx('Сохранить цвет в {0}', SLOTS[i])}>
                <span>{SLOTS[i]}</span>{s ? i===selected ? <Check size={16}/> : tx('Взять') : <CirclePlus size={16}/>}
              </button>
              {s && <button className="icon-btn" onClick={() => setPending(i)} title={tx('Очистить ячейку')}
                aria-label={tx('Удалить вариант {0}',SLOTS[i])} data-testid={'grade-remove-'+SLOTS[i]}><Trash2 size={13}/></button>}
            </div>)}
          </div>
          {pending !== undefined ? <div className="cs-confirm">
            <span>{tx('Удалить вариант {0}?', SLOTS[pending])}</span>
            <button type="button" className="btn small" onClick={() => save(slots.map((s,i) => pending===i ? null : s))}>{tx('Удалить')}</button>
            <button type="button" className="btn small ghost" onClick={() => setPending(undefined)}>{tx('Отмена')}</button>
          </div> : failed ? <p role="alert">{tx('Не удалось записать галерею. Проверь место на диске.')}</p> :
          <p>{mode==='grid' ? tx('Нажми на кадр, чтобы выбрать цвет и проверить его на графике.')
            : count === SLOTS.length ? tx('Для нового цвета освободи одну ячейку. Удаление из галереи не меняет проект.')
              : tx('Плюс сохранит цвет, фильтр, кривые, HSL и ссылку на LUT для других клипов.')}</p>}
        </div>
      </section>
      <section className="cs-controls">
        <div className="cs-row">
          <b>{tx('Цветовые круги')}</b>
          <button type="button" className="btn ghost small" disabled={!draft.grade?.wheels}
            onClick={() => edit({...draft,grade:cleanGrade({...draft.grade,wheels:undefined})})} data-testid="grade-clear-wheels">
            <RotateCcw size={12}/>{tx('Сбросить круги')}
          </button>
        </div>
        <div className="cs-wheels">
          {TONES.map(tone => <ColorWheel key={tone} tone={tone} value={draft.grade?.wheels?.[tone] ?? ZERO}
            change={v => edit({...draft, grade:changeWheel(draft.grade,tone,v)})}/>)}
        </div>
        <label className="cs-protect">
          <span>{tx('Защита оттенков кожи')}</span><output>{Math.round(100*protect)}%</output>
          <input type="range" className="slider" min={0} max={1} step=".01" value={protect} data-testid="grade-skin"
            onChange={(e)=>edit({...draft,grade:cleanGrade({...draft.grade,skin:e.currentTarget.valueAsNumber})})} />
        </label>
        <p>{tx('Сохраняет тёплые оттенки при обработке кругами, кривыми, HSL и LUT. Похожие цвета фона тоже защищены.')}</p>
        <ColorScopes pixels={image && (mode!=='grid'||selected>=0) ? pixels : null}/>
      </section>
    </div>
    <footer>
      <span>{tx('Предпросмотр цвета одного клипа без эффектов и наложений.')}</span>
      <button className="btn" onClick={close} data-testid="grade-cancel">{tx('Отмена')}</button>
      <button className="btn primary" onClick={apply} disabled={!changed || !image || (mode==='grid' && selected<0)}
        data-testid="grade-apply"><Check size={15}/>{tx('Применить')}</button>
    </footer>
  </dialog>;
}
