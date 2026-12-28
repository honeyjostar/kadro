import { Check, Clapperboard, Film, FolderPlus, Play, Save, ScanSearch, Sparkles, X } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { tx } from '../../shared/i18n';
import { projectDuration } from '../../shared/timeline';
import { directorVersions, parseBrief, sourceProject, visionHits, type VisionHit, type VisionIndex } from '../../shared/visionDirector';
import type { AspectKey, MediaAsset } from '../../shared/types';
import { addAssetToTimeline, importPaths, recutMedia, replaceProject, runJob, type AutoStage } from '../actions';
import { api, getState, useStore } from '../store';
import { fmtTime, uidShort } from '../util';
import { RecutPlayer } from './RecutPlayer';
import { Progress } from './controls';
import './RecutDialog.css';
import './VisionStudio.css';

const examples = [
  tx('В начале медленно, потом резкие склейки под бит. Холодные цвета, вспышки и плавный финал.'),
  tx('Тёплый пейзаж, плавное начало, без вспышек, горизонтально.'),
  tx('Динамичный вертикальный ролик на 15 секунд, без переходов.'),
];

export default function VisionStudio({director,close}:{director:boolean;close:()=>void}) {
  const assets = useStore(s=>s.project.assets);
  const pictures = useMemo(()=>assets.filter(a=>!a.derived && !a.missing && (a.kind==='image'||(a.kind==='video' && a.duration>.2))),[assets]);
  const songs = assets.filter(a=>!a.derived && !a.missing && a.kind==='audio');
  const [query,setQuery]=useState('');
  const [prompt,setPrompt]=useState('');
  const [length,setLength]=useState(15);
  const [aspect,setAspect]=useState(()=>getState().project.settings.aspect);
  const [music,setMusic]=useState('');
  const [exclude,setExclude]=useState<string[]>([]);
  const [rows,setRows]=useState<VisionHit[]>([]);
  const [enabled,setEnabled]=useState<Set<string>>(new Set());
  const [item,setItem]=useState(0);
  const [versions,setVersions]=useState<ReturnType<typeof directorVersions>>([]);
  const [index,setIndex]=useState(0);
  const [stage,setStage]=useState<AutoStage|null>(null);
  const [note,setNote]=useState('');
  const [saving,setSaving]=useState(false);
  const ref=useRef<HTMLDialogElement>(null);
  const task=useRef<AbortController|null>(null);
  const job=useStore(s=>stage?.jobId?s.jobs[stage.jobId]:undefined);
  const brief=parseBrief(prompt);
  const term=query.trim()||brief.query;
  const pool=pictures.filter(a=>!exclude.includes(a.id));
  const videos=pool.filter(a=>a.kind==='video');
  const selected=rows[item];
  const version=versions[index];
  const view=useMemo(()=>{
    const a=selected && pictures.find(a=>a.id===selected.assetId);
    return a ? sourceProject(a,selected,a.width===a.height?'1:1':a.width>a.height?'16:9':'9:16') : undefined;
  },[selected,pictures]);
  const show=version?.project??view;
  const currentId=useRef('');
  const abort=()=>task.current?.abort();
  useLayoutEffect(()=>{
    const el=ref.current!;
    el.showModal();
    return ()=>{task.current?.abort();el.close();};
  },[]);
  const exit=()=>{if (!saving) {abort();close();}};
  const reset=()=>{
    setVersions([]);setIndex(0);setRows([]);setItem(0);setEnabled(new Set());setNote('');
  };
  const changePrompt=(s:string)=>{
    const next=parseBrief(s);
    if (next.query!==brief.query) reset();
    setPrompt(s);
    if (next.seconds) setLength(next.seconds);
    if (next.aspect) setAspect(next.aspect);
  };
  const add=async()=>{
    setSaving(true);
    try {
      const paths=(await api.pickMedia()).filter(p=>!/[.](srt|vtt)$/i.test(p) && !assets.some(a=>a.path===p));
      if (!paths.length) return;
      const ids=await importPaths(paths);
      const song=getState().project.assets.find(a=>ids.includes(a.id)&&a.kind==='audio');
      if (song) setMusic(song.id);
      reset();
    } finally {setSaving(false);}
  };
  const scan=async(build:boolean)=>{
    if (task.current) return;
    const ac=new AbortController();
    task.current=ac;
    const {signal}=ac;
    const cancel=()=>{ if (currentId.current) void api.cancelAi(currentId.current); };
    signal.addEventListener('abort',cancel);
    const start=(label:string,step=0,steps=1)=>{
      const jobId='vs_'+uidShort();
      currentId.current=jobId;
      setStage({jobId,label,step,steps});
      return jobId;
    };
    setNote('');
    try {
      let matches=rows.filter(h=>enabled.has(h.id));
      if (term && (!rows.length||!build)) {
        const list:VisionIndex[]=[];
        for (const [i,a] of videos.entries()) {
          const label=tx('Ищу в {0} · {1}/{2}',a.name,i+1,videos.length);
          const r=await runJob(label,{kind:'vision',jobId:start(label,i,videos.length),path:a.path,
            query:term,duration:a.duration,light:getState().lowEnd});
          if (signal.aborted) return;
          if (!r.ok||r.output?.kind!=='vision') throw Error(r.error||tx('Не удалось прочитать кадры'));
          list.push({asset:a,step:r.output.step,scores:r.output.scores});
        }
        const found=visionHits(list);
        if (!found.length) throw Error(tx('Нужны описание и видео'));
        const best=found[0].score;
        matches=found.filter(h=>h.score>=best-.035).slice(0,Math.max(3,Math.ceil(length/2)));
        setRows(found);setItem(0);setEnabled(new Set(matches.map(h=>h.id)));
      }
      if (!build) return;
      const picked=term ? pool.filter(a=>matches.some(h=>h.assetId===a.id)) : pool;
      if (!picked.length) throw Error(tx('Выбери хотя бы один момент'));
      let song:MediaAsset|null=songs.find(a=>a.id===music)??null;
      if (song && !song.beats?.length) {
        const label=tx('Ищу ритм музыки');
        const r=await runJob(label,{kind:'beats',path:song.path,jobId:start(label)});
        if (signal.aborted) return;
        if (r.ok && r.output?.kind==='beats') song={...song,beats:r.output.beats,bpm:r.output.bpm,shape:r.output.shape};
      }
      currentId.current='';
      const media=await recutMedia(picked.filter(a=>a.kind==='video'),signal,setStage,true);
      if (signal.aborted) return;
      const withPhotos=picked.map(asset=>media.find(m=>m.asset.id===asset.id)??{asset});
      const result=directorVersions(withPhotos,song,brief,length,aspect,term?matches:undefined,Date.now()>>>0);
      setIndex(0);setVersions(result);
      if (song && !result[0].summary.onBeats) setNote(tx('Ритм не определён. Использован темп стиля.'));
    } catch (e) {
      if (!signal.aborted) setNote(e instanceof Error?e.message:String(e));
    } finally {
      signal.removeEventListener('abort',cancel);
      currentId.current='';task.current=null;setStage(null);
    }
  };
  const keep=async(open:boolean)=>{
    if (!version||saving) return;
    setSaving(true);
    try {
      if (open) { await replaceProject(version.project);close(); }
      else if (await api.saveProject(version.project,null)) setNote(tx('Проект {0} сохранён',version.name));
    } catch(e) {setNote(e instanceof Error?e.message:String(e));} finally {setSaving(false);}
  };
  const append=()=>{
    if (selected && addAssetToTimeline(selected.assetId,'main',projectDuration(getState().project),{in:selected.in,out:selected.out})) close();
  };
  const chips=[
    brief.pacing.slowIntro && tx('Медленный старт'),brief.pacing.fastCuts && tx('Быстрые склейки'),
    brief.color==='cool'?tx('Холодный'):brief.color==='warm'?tx('Тёплый'):brief.color==='bw'?tx('Ч/б'):null,
    brief.pacing.transitions==='flash'?tx('Вспышки'):brief.pacing.transitions==='off'?tx('Без переходов'):tx('По движению'),
    brief.pacing.gentleEnding && tx('Плавный финал'),brief.silence ? tx('Без звука') : brief.mute && tx('Без оригинального звука'),
  ].filter(Boolean);
  return createPortal(<dialog className="rc-dialog vision-studio" ref={ref} data-testid="vision-studio"
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();exit();}} aria-label="Kadro Vision">
    <div className="rc-head"><span className="rc-logo"><ScanSearch size={20}/></span>
      <h3>Kadro Vision</h3><span className="rc-method">{tx('Режиссёр по команде')}</span>
      <button className="icon-btn" onClick={exit} disabled={saving} aria-label={tx('Закрыть')}><X size={17}/></button>
    </div>
    <div className="rc-body">
      <fieldset disabled={!!stage||!!version||saving} className="vs-form">
        <div className="vs-row"><b>{tx('Исходники')} · {pool.length}</b><button className="btn small" onClick={()=>void add()}><FolderPlus size={14}/>{tx('Добавить')}</button></div>
        {!!pictures.length && <details><summary>{tx('Выбрать файлы')}</summary>
          {pictures.map(a=><label key={a.id} className="vs-file"><input type="checkbox" checked={!exclude.includes(a.id)} onChange={()=>{
            setExclude(x=>x.includes(a.id)?x.filter(id=>id!==a.id):[...x,a.id]);reset();
          }}/>{a.name}</label>)}</details>}
        <label>{tx('Что найти в видео')}<input className="input" data-testid="vision-query" value={query} maxLength={300}
          autoFocus={!director} placeholder={brief.query || tx('Например, город ночью')} onChange={e=>{setQuery(e.target.value);reset();}}
          onKeyDown={e=>{if(e.key==='Enter'&&term&&videos.length) void scan(false);}}/></label>
        <button className="btn block" data-testid="vision-search" disabled={!videos.length||!term} onClick={()=>void scan(false)}><ScanSearch size={15}/>{tx('Найти моменты')}</button>
        <p className="hint small">{tx('Первый поиск скачает модели до 227 МБ. Кадры и запрос остаются на компьютере.')}</p>
        <label>{tx('Как смонтировать')}<textarea className="input" value={prompt} maxLength={600} autoFocus={director} data-testid="director-prompt"
          onChange={e=>changePrompt(e.target.value)} placeholder={examples[0]}/></label>
        <div className="vs-presets">{[tx('Под бит'),tx('Кино'),tx('Шортс')].map((x,i)=><button key={x} className="btn small" onClick={()=>changePrompt(examples[i])}>{x}</button>)}</div>
        <div className="vs-flags">{chips.map(x=><span key={String(x)}>{x}</span>)}</div>
        <div className="vs-row">
          <label>{tx('Длина, с')}<input className="input" type="number" value={length||''} min={5} max={90} data-testid="director-length"
            onChange={e=>setLength(Math.trunc(Number(e.target.value)))}/></label>
          <label>{tx('Формат')}<select className="input" value={aspect} onChange={e=>setAspect(e.target.value as AspectKey)}>
            {['9:16','16:9','1:1','4:5','3:4','4:3','21:9'].map(a=><option key={a}>{a}</option>)}</select></label>
        </div>
        <label>{tx('Музыка')}<select className="input" value={music} onChange={e=>setMusic(e.target.value)} data-testid="director-song">
          <option value="">{tx('Без музыки')}</option>
          {songs.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        {!music && <p className="hint small">{tx('Для склеек под бит добавь аудиофайл через «Добавить».')}</p>}
      </fieldset>
      <div className="vs-view">
        {show ? <div className="rc-screen"><RecutPlayer key={version?.name??selected?.id} project={show} from={0} to={projectDuration(show)} /></div> :
          <div className="vs-empty"><Clapperboard size={36}/>
            <h3>{pictures.length?tx('Какой момент ты ищешь?'):tx('Добавь видео или фото')}</h3>
            <p>{tx('Найди кадры по описанию или сразу собери три версии из выбранных файлов. Сравни их перед открытием нового проекта.')}</p>
            {!pictures.length && <button className="btn primary" disabled={saving} onClick={()=>void add()}><FolderPlus size={15}/>{tx('Добавить файлы')}</button>}
          </div>}
        {version ? <div className="vs-versions">{versions.map((v,i)=>
          <button key={v.name} data-testid="director-version" className={index===i?'on':''} onClick={()=>setIndex(i)} aria-pressed={index===i}>
            <strong><Play size={12}/>{v.name}</strong><small>{tx('{0} склеек',v.summary.cuts)} · {fmtTime(v.summary.duration)}{v.summary.onBeats?' · ♫':''}</small></button>)}</div>
          : rows.length>0 && <>
            <div className="vs-row"><b>{tx('Лучшие совпадения')} · {enabled.size}/{rows.length}</b>
              <button className="btn small" onClick={()=>setEnabled(new Set(enabled.size===rows.length?[]:rows.map(x=>x.id)))}>{enabled.size===rows.length?tx('Снять все'):tx('Выбрать все')}</button></div>
            <div className="vs-matches">{rows.map((h,i)=>{
              const a=pictures.find(a=>a.id===h.assetId);
              if (!a) return null;
              const thumb=a.thumbs?.[Math.min((a.thumbs?.length??1)-1,Math.floor(h.at/a.duration*(a.thumbs?.length??1)))];
              return <div key={h.id} className={i===item?'on':''}>
                <input type="checkbox" aria-label={a.name+' '+fmtTime(h.at)} checked={enabled.has(h.id)} onChange={()=>setEnabled(prev=>{
                  const next=new Set(prev);if(next.has(h.id)) next.delete(h.id);else next.add(h.id);return next;
                })}/>
                <button data-testid="vision-hit" onClick={()=>setItem(i)}>
                  {thumb?<img alt="" src={api.mediaUrl(thumb)}/>:<Film size={19}/>}<span>{a.name}</span><time>{fmtTime(h.in)} – {fmtTime(h.out)}</time>
                </button></div>;
            })}</div>
          </>}
      </div>
    </div>
    <div className="rc-footer" aria-live="polite">
      <div className="vs-status">{stage?<>{job?.label||stage.label}<Progress value={(stage.step+(job?.progress??0))/Math.max(1,stage.steps)}/></>:
        note || (version?.summary.repeated ? tx('Мало материала, в этой версии есть повторы.') :
          version?tx('Каждая версия открывается отдельным проектом.'):length<5||length>90?tx('Выбери длину от 5 до 90 секунд.'):tx('В монтаж попадут отмеченные фрагменты.'))}</div>
      {stage?<button className="btn" onClick={abort}>{tx('Остановить')}</button>:version?<>
        <button className="btn" disabled={saving} onClick={()=>{setVersions([]);setNote('');}}>{tx('К настройкам')}</button>
        <button className="btn" disabled={saving} data-testid="director-save" onClick={()=>void keep(false)}><Save size={15}/>{tx('Сохранить как…')}</button>
        <button className="btn primary" disabled={saving} data-testid="director-apply" onClick={()=>void keep(true)}><Check size={15}/>{tx('Открыть проект')}</button>
      </>:<>
        {selected && <button className="btn" disabled={saving} onClick={append} data-testid="vision-append">{tx('В конец ролика')}</button>}
        <button className="btn primary" data-testid="director-build" disabled={saving||!pool.length||length<5||length>90||!!term&&(!videos.length||!!rows.length&&!enabled.size)}
          onClick={()=>void scan(true)}><Sparkles size={15}/>{tx('Собрать три версии')}</button>
      </>}
    </div>
  </dialog>,document.body);
}
