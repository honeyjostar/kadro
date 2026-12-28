import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ScanLine, SplitSquareHorizontal } from 'lucide-react';
import { aiCovers, videoInputFor } from '../../shared/ai';
import { tx } from '../../shared/i18n';
import { clipEnd, mainTrack, setTransition } from '../../shared/timeline';
import { motionTransition, sourceProject } from '../../shared/visionDirector';
import type { MediaAsset, MediaClip, Project, StabilizeMode } from '../../shared/types';
import { disableStab, recutMedia, runJob, stabilizeClip, type AutoStage } from '../actions';
import { api, getState, useStore } from '../store';
import { uidShort } from '../util';
import { RecutPlayer } from './RecutPlayer';
import { Progress, Slider } from './controls';
import './RecutDialog.css';

interface Sample { project: Project; original?: Project; from: number; to: number; label: string }
function Compare({sample,close,apply}:{sample:Sample;close:()=>void;apply:()=>void}) {
  const box=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{const el=box.current!;el.showModal();return ()=>el.close();},[]);
  return createPortal(<dialog ref={box} className="rc-dialog" data-testid="motion-dialog" onKeyDown={e=>e.stopPropagation()}
    onCancel={e=>{e.preventDefault();close();}} aria-label={sample.label}>
    <div className="rc-head"><SplitSquareHorizontal/><h3>{sample.label}</h3>
      {sample.original && <span className="rc-method">{tx('Слева исходник. Справа пробный фрагмент до 4 секунд.')}</span>}</div>
    <div style={{minHeight:0,padding:12}}><RecutPlayer project={sample.project} original={sample.original} from={sample.from} to={sample.to}/></div>
    <div className="rc-footer" style={{justifyContent:'flex-end'}}>
      <button className="btn" onClick={close}>{tx('Отмена')}</button>
      <button className="btn primary" data-testid="motion-apply" onClick={apply}>{tx('Применить')}</button>
    </div>
  </dialog>,document.body);
}

export function Stabilizer({clip,asset,busy}:{clip:MediaClip;asset:MediaAsset;busy:boolean}) {
  const [mode,setMode]=useState<StabilizeMode>(clip.stab?.mode??'walk');
  const [strength,setStrength]=useState(clip.stab?.strength??.5);
  const [sample,setSample]=useState<Sample|null>(null);
  const [working,setWorking]=useState(false);
  const task=useRef('');
  useLayoutEffect(()=>()=>{if(task.current)void api.cancelAi(task.current);},[]);
  const preview=async()=>{
    setWorking(true);
    getState().setPlaying(false);
    const input=videoInputFor(clip,'stab');
    const off=input?.offset??0;
    const start=Math.max(clip.in,Math.min(clip.out-4,clip.in+(getState().playhead-clip.start)*clip.speed-1));
    const end=Math.min(clip.out,start+4);
    task.current='stp_'+uidShort();
    try {
      const r=await runJob(tx('Стабилизирую'),{kind:'stab',jobId:task.current,preview:true,path:input?.path??asset.path,
        in:start-off,out:end-off,offset:off,mode,strength},clip.id);
      if(!r.ok||r.output?.kind!=='stab') {if(r.error) getState().toast(r.error,'err');return;}
      const p=sourceProject(asset,{in:start,out:end},asset.width===asset.height?'1:1':asset.width>asset.height?'16:9':'9:16');
      const c=mainTrack(p).clips[0] as MediaClip;
      c.enhance=clip.enhance;
      const original=structuredClone(p);
      c.stab={enabled:true,status:'ready',range:r.output.range,path:r.output.path};
      setSample({project:p,original,from:0,to:end-start,label:tx('Стабилизация')});
    } finally {task.current='';setWorking(false);}
  };
  const apply=()=>{setSample(null);void stabilizeClip(clip.id,strength,mode);};
  return <>
    {clip.stab?.enabled && <div className="status-line">{aiCovers(clip.stab,clip.in,clip.out)?tx('Готово — уже в превью и экспорте'):tx('Клип обрезали после обработки — запусти заново')}</div>}
    <select className="input" style={{width:'100%'}} value={mode} disabled={busy||working} data-testid="stab-mode"
      aria-label={tx('Режим стабилизации')} onChange={e=>setMode(e.target.value as StabilizeMode)}>
      <option value="pan">{tx('Панорама · сохранить движение')}</option>
      <option value="walk">{tx('Ходьба · ровная камера')}</option>
      <option value="action">{tx('Экшен · переменный зум')}</option>
    </select>
    <Slider label={tx('Сила')} min={0} max={1} step={.05} value={strength} format={v=>Math.round(v*100)+'%'} onChange={v=>{if(!working)setStrength(v);}}/>
    <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
      <button className="btn small" disabled={busy||working} data-testid="stab-test" onClick={()=>void preview()}>{tx('До / После')}</button>
      <button className="btn small" disabled={busy||working} data-testid="ai-stab" onClick={apply}>{tx('Стабилизировать')}</button>
      {clip.stab?.enabled && <button className="btn small" disabled={busy||working} onClick={()=>disableStab(clip.id)}>{tx('Выключить')}</button>}
    </div>
    {sample && <Compare sample={sample} close={()=>setSample(null)} apply={apply}/>}
  </>;
}

export function MotionMatch({left,duration}:{left:MediaClip;duration:number}) {
  const [sample,setSample]=useState<Sample|null>(null);
  const [stage,setStage]=useState<AutoStage|null>(null);
  const task=useRef<AbortController|null>(null);
  const job=useStore(s=>stage?.jobId?s.jobs[stage.jobId]:undefined);
  useLayoutEffect(()=>()=>task.current?.abort(),[]);
  const preview=async()=>{
    const s=getState();
    const p=s.project;
    const main=mainTrack(p);
    const idx=main.clips.findIndex(c=>c.id===left.id);
    const b=main.clips[idx+1];
    if(idx<0||b?.type!=='media') return;
    s.setPlaying(false);
    const ac=new AbortController();task.current=ac;
    try {
      const sources=p.assets.filter(a=>[left.assetId,b.assetId].includes(a.id)&&a.kind==='video'&&!a.missing);
      const media=await recutMedia(sources,ac.signal,setStage,true);
      if (ac.signal.aborted) return;
      const hl=(c:MediaClip)=>media.find(m=>m.asset.id===c.assetId)?.hl;
      const tr=motionTransition(left,b,hl(left),hl(b),duration);
      const project=setTransition(p,left.id,tr);
      const q=mainTrack(project);
      setSample({project,from:Math.max(left.start,q.clips[idx+1].start-1.2),to:Math.min(clipEnd(b),clipEnd(q.clips[idx])+1.2),
        label:tr.type==='gl:KadroGlide'?tx('Панорама по движению'):tx('Наезд на движение')});
    } catch (e) { if(!ac.signal.aborted)s.toast(String(e),'err'); }
    finally {setStage(null);task.current=null;}
  };
  const apply=()=>{
    if(!sample) return;
    const c=mainTrack(sample.project).clips.find(c=>c.id===left.id);
    if(c?.type==='media'&&c.transitionOut)getState().commit(p=>setTransition(p,left.id,c.transitionOut!));
    setSample(null);
  };
  return <>
    <button className="btn small block" style={{marginBottom:8}} data-testid="motion-match"
      onClick={()=>stage?task.current?.abort():void preview()}><ScanLine size={15}/>{stage?tx('Остановить'):tx('Подобрать по движению')}</button>
    {stage && <Progress value={(stage.step+(job?.progress??0))/Math.max(1,stage.steps)}/>}
    {sample && <Compare sample={sample} close={()=>setSample(null)} apply={apply}/>}
  </>;
}
