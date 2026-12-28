import { Columns3, Grid2x2, PanelsTopLeft, Rows3, Save, X } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { tx } from '../../shared/i18n';
import { framePlan, frameProject, insertFrames, type Arrangement, type FramePlan } from '../../shared/multiframe';
import type { MediaAsset } from '../../shared/types';
import { projectDuration } from '../../shared/timeline';
import { getState } from '../store';
import { RecutPlayer } from './RecutPlayer';
import { Slider } from './controls';
import './RecutDialog.css';
import './VisionStudio.css';

const modes=[
  ['focus',Grid2x2,tx('Сетка')],['columns',Columns3,tx('Столбцы')],['rows',Rows3,tx('Ряды')],['inset',PanelsTopLeft,tx('Врезка')],
] as const;
const key='kadro.frame-plan.v1';
function load() {
  try {return framePlan(JSON.parse(localStorage.getItem(key)??'null'));} catch {return framePlan();}
}
const pct=(v:number)=>Math.round(v*100)+'%';
export default function MultiFrame({assets,close}:{assets:MediaAsset[];close:()=>void}) {
  const box=useRef<HTMLDialogElement>(null);
  const [files,setFiles]=useState(assets);
  const [aspect]=useState(()=>getState().project.settings.aspect);
  const [at]=useState(()=>getState().playhead);
  const [plan,setPlan]=useState(load);
  const [saved,setSaved]=useState(false);
  const [cell,setCell]=useState(0);
  const [voice,setVoice]=useState(()=>files.find(a=>a.hasAudio)?.id??'');
  const limit=Math.min(...files.filter(a=>a.kind==='video').map(a=>a.duration),120);
  const [seconds,setSeconds]=useState(Math.min(5,limit));
  const draft=useMemo(()=>frameProject(files,plan,aspect,seconds,files.findIndex(a=>a.id===voice)),[files,plan,aspect,seconds,voice]);
  const crop=plan.crops[cell];
  const change=(patch:Partial<FramePlan>)=>{setPlan({...plan,...patch});setSaved(false);};
  const move=(prop:'x'|'y'|'zoom',v:number)=>change({crops:plan.crops.map((c,i)=>i===cell?{...c,[prop]:v}:c)});
  useLayoutEffect(()=>{
    const dialog=box.current!;dialog.showModal();
    return ()=>dialog.close();
  },[]);
  const apply=()=>{
    const s=getState();
    if (s.project.settings.aspect!==aspect) return;
    s.commit(p=>insertFrames(p,draft,at));
    s.select(draft.tracks.map(t=>t.clips[0].id));
    s.setPlayhead(at);close();
  };
  return createPortal(<dialog className="rc-dialog vision-studio" ref={box} data-testid="multiframe"
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();close();}} aria-label={tx('Мультикадр')}>
    <div className="rc-head"><span className="rc-logo"><Grid2x2 size={20}/></span><h3>{tx('Мультикадр')}</h3>
      <span className="rc-method">{tx('Каждое окно станет отдельным слоем')}</span>
      <button className="icon-btn" onClick={close} aria-label={tx('Закрыть')}><X size={17}/></button>
    </div>
    <div className="rc-body">
      <div className="vs-form">
        <div className="vs-row"><b>{tx('Раскладка')}</b><button className="btn small" onClick={()=>change(framePlan())}>{tx('Сбросить')}</button></div>
        <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:6,marginBottom:15}}>
          {modes.map(([id,Icon,label])=><button key={id} className={'btn small '+(plan.mode===id?'primary':'')} data-testid={'grid-'+id}
            aria-pressed={plan.mode===id} onClick={()=>change({mode:id as Arrangement})}><Icon size={15}/>{label}</button>)}
        </div>
        <Slider label={tx('Первое окно')} value={plan.split} min={.25} max={.75} step={.01} format={pct} onChange={split=>change({split})} testId="grid-split"/>
        <Slider label={tx('Зазор')} value={plan.gap} min={0} max={.03} step={.001} format={v=>(v*100).toFixed(1)+'%'} onChange={gap=>change({gap})}/>
        <div style={{display:'grid',gap:5,marginBlock:12}}>
          {files.map((a,i)=><button className={'btn small '+(cell===i?'primary':'')} key={a.id} onClick={()=>setCell(i)} data-testid="grid-cell">
            <span style={{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{i+1} · {a.name}</span>
          </button>)}
          <button className="btn small" onClick={()=>{
            const order=[...files],to=(cell+1)%files.length;
            [order[cell],order[to]]=[order[to],order[cell]];
            setFiles(order);setCell(to);
          }}>{tx('Поменять со следующим')}</button>
        </div>
        <Slider label={tx('Масштаб')} min={1} max={1.8} step={.01} value={crop.zoom} onChange={v=>move('zoom',v)} format={pct} testId="grid-zoom"/>
        <Slider label={tx('Центр по X')} min={0} max={1} step={.01} value={crop.x} onChange={v=>move('x',v)} format={pct}/>
        <Slider label={tx('Центр по Y')} min={0} max={1} step={.01} value={crop.y} onChange={v=>move('y',v)} format={pct}/>
        <Slider label={tx('Длительность')} min={Math.min(.2,limit)} max={limit} step={.1} value={seconds} onChange={setSeconds} format={v=>tx('{0} с',v.toFixed(1))}/>
        <label>{tx('Источник звука')}<select className="input" value={voice} onChange={e=>setVoice(e.target.value)}>
          <option value="">{tx('Без звука')}</option>
          {files.filter(a=>a.hasAudio).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
        </select></label>
      </div>
      <div className="vs-view"><RecutPlayer project={draft} from={0} to={projectDuration(draft)}/></div>
    </div>
    <div className="rc-footer">
      <span className="vs-status">{saved?tx('Раскладка сохранена без исходных файлов'):tx('Длина ограничена самым коротким видео. Звук других дорожек сохранится.')}</span>
      <button className="btn" onClick={()=>{try {localStorage.setItem(key,JSON.stringify(plan));setSaved(true);} catch {getState().toast(tx('Не удалось сохранить раскладку'),'err');}}}><Save size={15}/>{tx('Запомнить раскладку')}</button>
      <button className="btn primary" data-testid="grid-apply" onClick={apply}>{tx('Вставить у курсора')}</button>
    </div>
  </dialog>,document.body);
}
