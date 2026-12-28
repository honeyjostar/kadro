import { newMediaClip, newProject, newTrack } from './defaults';
import { orientedSize } from './geometry';
import { tx } from './i18n';
import { DEFAULT_MASK } from './mask';
import { edit, mainTrack } from './timeline';
import type { AspectKey, MediaAsset, Project } from './types';

export type Arrangement = 'columns'|'rows'|'focus'|'inset';
export type CropPoint = { x:number; y:number; zoom:number };
export type FramePlan = { mode:Arrangement; split:number; gap:number; crops:CropPoint[] };
export function framePlan(raw?:Partial<FramePlan> | null):FramePlan {
  const valid = (v:number|undefined,f:number,lo:number,hi:number)=>typeof v==='number'&&Number.isFinite(v)?Math.max(lo,Math.min(hi,v)):f;
  return {
    mode:raw?.mode && ['columns','rows','focus','inset'].includes(raw.mode)?raw.mode:'focus',
    split:valid(raw?.split,.55,.25,.75),
    gap:valid(raw?.gap,.008,0,.03),
    crops:Array.from({length:4},(_,i)=>{
      const p=raw?.crops?.[i];
      return {x:valid(p?.x,.5,0,1),y:valid(p?.y,.5,0,1),zoom:valid(p?.zoom,1,1,1.8)};
    }),
  };
}

export function cells(count:number,{mode,split:s}:FramePlan) {
  const box=(x:number,y:number,w:number,h:number)=>({x,y,w,h});
  return Array.from({length:count},(_,i)=>{
    const part=(1-s)/(count-1), pos=i?s+(i-1)*part:0;
    if (mode==='columns') return box(pos,0,i?part:s,1);
    if (mode==='rows') return box(0,pos,1,i?part:s);
    if (mode==='inset') {
      const width=Math.min(.48,(1-s)*.8),height=Math.min(width,.88/(count-1));
      return i?box(.96-width,.96-i*height-(i-1)*.025,width,height):box(0,0,1,1);
    }
    if (count===4) return box(i%2?s:0,i<2?0:.5,i%2?1-s:s,.5);
    return i?box(s,(i-1)/(count-1),1-s,1/(count-1)):box(0,0,s,1);
  });
}

export function frameProject(assets: MediaAsset[], plan: FramePlan, aspect: AspectKey, length:number, audio:number) {
  if (assets.length<2||assets.length>4) throw Error(tx('Выбери от двух до четырёх видео или фото'));
  const p=newProject(tx('Мультикадр'),aspect);
  p.assets=assets;
  const {width:W,height:H}=p.settings;
  const duration=Math.min(length,...assets.map(a=>a.kind==='image'?Infinity:a.duration));
  const gap=Math.min(W,H)*plan.gap;
  cells(assets.length,plan).forEach(({x,y,w,h},i)=>{
    const a=assets[i], c=newMediaClip(a);
    const {w:sw,h:sh}=orientedSize(a.width,a.height,a.rotation);
    const crop=plan.crops[i];
    const tw=W*w-gap,th=H*h-gap;
    const k=Math.max(tw/sw,th/sh)*crop.zoom;
    const dx=(k*sw-tw)*(.5-crop.x),dy=(k*sh-th)*(.5-crop.y);
    c.out=duration;c.muted=i!==audio;
    c.transform.scale=k/Math.min(W/sw,H/sh);
    c.transform.x=x+w/2-.5+dx/W;
    c.transform.y=y+h/2-.5+dy/H;
    c.mask={...DEFAULT_MASK,shape:'rect',x:-dx/(k*sw),y:-dy/(k*sh),w:tw/(k*sw),h:th/(k*sh),feather:0};
    const track=i?newTrack('video',tx('Окно {0}',i+1)):mainTrack(p);
    track.clips.push(c);
    if(i)p.tracks.push(track);
  });
  return p;
}

/** Preserve existing edits including locked tracks and their timing. */
export function insertFrames(p:Project, draft:Project, at:number) {
  if(p.settings.aspect!==draft.settings.aspect || draft.assets.some(a=>!p.assets.some(b=>a.id===b.id&&!b.missing))) return p;
  return edit(p,d=>{
    const main=mainTrack(d);
    const empty=!main.clips.length&&!main.locked&&at===0;
    draft.tracks.forEach((t,i)=>{
      const clip=structuredClone(t.clips[0]);
      clip.start=at;
      if (!i && empty) main.clips.push(clip);
      else d.tracks.push({...newTrack('video',tx('Окно {0}',i+1)),clips:[clip]});
    });
  });
}
