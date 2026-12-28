import { autoEdit, type AutoInput, type AutoMedia, type AutoStyle, type Highlights } from './autoEdit';
import { newMediaClip, newProject } from './defaults';
import { tx } from './i18n';
import { hasSceneIndex, sceneEdge } from './sceneMatch';
import { mainTrack } from './timeline';
import type { AspectKey, MediaAsset, MediaClip, Project, Transition } from './types';

export type Brief = {
  query: string; seconds?: number; aspect?: AspectKey;
  color: 'cool' | 'warm' | 'bw' | 'auto'; pacing: NonNullable<AutoInput['pacing']>;
  focus: NonNullable<AutoInput['focus']>; mute: boolean; silence: boolean; noFlash: boolean;
};

// Commands affect the edit. The visual description goes to the image/text encoder separately.
export function parseBrief(text: string): Brief {
  const t = text.trim().toLowerCase().replace(/ё/g,'е');
  const duration = /(\d{1,3})\s*(?:сек|с(?![а-я])|second|sec|s\b)/i.exec(t);
  const search = /(?:найди|покажи|find|show)\s+(?:(?:моменты|кадры|сцены|shots|scenes|moments)\s*[,]?\s*)?(?:(?:где|с|where|with)\s+)?([^.!?;\n]+)/i.exec(t);
  const query = search?.[1].split(/,?\s+(?:и )?(?:собери|смонтируй|сделай|make|cut|edit)\s/)[0].trim() ?? '';
  const off = /без переход|только склей|no transition|hard cuts only/.test(t);
  const noFlash = /без вспыш|без мерц|no flash/.test(t);
  const flash = !noFlash && /вспыш|flash/.test(t);
  return {
    query,
    seconds: duration ? Math.min(90,Math.max(5,Number(duration[1]))) : undefined,
    aspect: /9:16|вертикал|shorts|reels|vertical/.test(t) ? '9:16' : /16:9|горизонтал|landscape/.test(t) ? '16:9' : /1:1|квадрат|square/.test(t) ? '1:1' : undefined,
    color: /ч[ /-]?б|черно.бел|monochrome|black and white/.test(t) ? 'bw' : /холодн|cold|cool/.test(t) ? 'cool' : /тепл|золотист|warm/.test(t) ? 'warm' : 'auto',
    pacing: {
      slowIntro: /(?:начал|старт|вступлен|intro|start).{0,26}(?:медлен|плавн|спокойн|slow|gentle)|(?:медлен|плавн|спокойн|slow|gentle).{0,20}(?:начал|старт|вступлен|intro|start)/.test(t),
      fastCuts: /быстр|резк|динами|энерги|агрессив|fast|dynamic|punchy/.test(t),
      gentleEnding: /плавн.{0,18}(?:финал|конец|концов)|затух|fade out|soft ending|gentle end/.test(t),
      transitions: off ? 'off' : flash ? 'flash' : 'motion',
    },
    focus: /лиц[ао]|люд|портрет|faces?|people/.test(t) ? 'people' : /виды|пейзаж|scenic|landscape/.test(t) ? 'scenic' : /экшен|погон|action|спорт|динами/.test(t) ? 'action' : 'auto',
    mute: /без звука|без оригинал|mute|silent/.test(t),
    silence: /без звука|silent|mute all/.test(t), noFlash,
  };
}

export interface VisionHit { id: string; assetId: string; at: number; in: number; out: number; score: number }
export interface VisionIndex { asset: MediaAsset; scores: number[]; step: number }

export function visionHits(indices: VisionIndex[]): VisionHit[] {
  const rows: VisionHit[] = [];
  for (const {asset,scores,step} of indices) {
    if (!(step>0 && asset.duration > .2)) continue;
    const picked: VisionHit[] = [];
    const order = scores.map((score,i)=>({ score, at:i*step })).filter(x => Number.isFinite(x.score) && x.at < asset.duration)
      .sort((a,b)=>b.score-a.score);
    for (const {score,at} of order) {
      const start = Math.max(0,Math.min(asset.duration-5,at-2));
      const end = Math.min(asset.duration,start+5);
      if (picked.some(x=>x.in<end && x.out>start)) continue;
      picked.push({id:asset.id+'@'+at,assetId:asset.id,score,at,in:start,out:end});
      if (picked.length>=24) break;
    }
    rows.push(...picked);
  }
  return rows.sort((a,b)=>b.score-a.score).slice(0,60);
}

// Find the center of the strongest local change. Subtract the median change to
// ignore uniform exposure shifts. Fall back to the center on still shots.
function subject(hl: Highlights, clip: MediaClip, end: boolean) {
  const time = end ? clip.out : clip.in;
  const i = Math.max(0,Math.min(hl.score.length-1,end ? Math.ceil(time/hl.step)-1 : Math.floor(time/hl.step)));
  const j = i + (end ? -1 : 1);
  if (!hl.sig || j < 0 || j >= hl.score.length || j * hl.step < clip.in || j * hl.step >= clip.out) return null;
  const diff = Array.from({length:16},(_,k)=>Math.abs(hl.sig![16*i+k]-hl.sig![16*j+k]));
  const floor = [...diff].sort((a,b)=>a-b)[7];
  let x=0,y=0,total=0;
  diff.forEach((v,k)=>{
    const w = Math.max(0,v-floor-2)**2;
    x += (k%4+.5)*w; y += (Math.floor(k/4)+.5)*w; total+=w;
  });
  return total>25 ? {x:x/(4*total),y:y/(4*total)} : null;
}

export function motionTransition(a: MediaClip, b: MediaClip, ha: Highlights | null | undefined, hb: Highlights | null | undefined, duration: number): Transition {
  const edge = (clip: MediaClip, hl: Highlights | null | undefined, end: boolean) =>
    hl && hasSceneIndex(hl) ? sceneEdge(hl,clip.in,clip.out,clip.speed,end,duration) : null;
  const left=edge(a,ha,true),right=edge(b,hb,false);
  const dx=(left?.x??0)+(right?.x??0),dy=(left?.y??0)+(right?.y??0);
  const speed = Math.hypot(dx,dy);
  if (speed>.045) {
    return { type:'gl:KadroGlide', duration, params:{heading:Math.round(Math.atan2(-dy,dx)*180/Math.PI),shutter:Math.min(.95,.38+speed)} };
  }
  const pos = (ha && subject(ha,a,true)) || (hb && subject(hb,b,false)) || {x:.5,y:.5};
  return { type:'gl:KadroFocus', duration, params:{aimX:pos.x,aimY:1-pos.y,push:.58} };
}

export function sourceProject(a: MediaAsset, range: { in: number; out: number }, aspect: AspectKey) {
  const p = newProject(a.name,aspect);
  p.assets=[a];
  mainTrack(p).clips=[{...newMediaClip(a),in:range.in,out:range.out}];
  return p;
}

export const DIRECTOR_CUTS = [
  {name:'Cinematic',style:'cinema'}, {name:'Dynamic',style:'energy'}, {name:'Viral',style:'glitch'},
] as const satisfies readonly {name:string; style:AutoStyle}[];

function sliceMatch(m: AutoMedia, hit: VisionHit): AutoMedia {
  const asset={...m.asset,id:hit.id,duration:hit.out-hit.in};
  const h=m.hl;
  if (!h) return {asset};
  const lo = Math.floor(hit.in/h.step), hi = Math.ceil(hit.out/h.step);
  const scores = h.score.slice(lo,hi).map((s,i)=>s*.6+.4*Math.exp(-Math.abs(i*h.step + hit.in-hit.at)));
  return {asset,hl:{step:h.step,score:scores,act:h.act?.slice(lo,hi),lum:h.lum?.slice(lo,hi),sig:h.sig?.slice(lo*16,hi*16),
    cuts:h.cuts.filter(t=>t>hit.in && t<hit.out).map(t=>t-hit.in)}};
}

export function directorVersions(media: AutoMedia[], music: MediaAsset | null, brief: Brief, length: number, aspect: AspectKey,
  hits?: VisionHit[], seed=101) {
  const sources = new Map(media.map(m=>[m.asset.id,m]));
  const ranges = new Map(hits?.map(h=>[h.id,h]));
  const pool = hits ? hits.filter(h=>sources.has(h.assetId)).map(h=>sliceMatch(sources.get(h.assetId)!,h)) : media;
  if (!pool.length) throw Error(tx('Выбери хотя бы один момент'));
  return DIRECTOR_CUTS.map(({name,style},i)=>{
    const base=newProject('Kadro · '+name,aspect);
    const {project,summary}=autoEdit(base,{
      media:pool, music, style, aspect, length, seed:seed+i, title:'', videoSound:music?'off':'on',
      focus:brief.focus, peak:true, pacing:brief.pacing, followFaces:true,
    });
    const main=mainTrack(project);
    if (brief.silence) {
      for (const track of project.tracks) if (track.kind==='audio') {
        for (const c of track.clips) if (c.type==='media') c.muted=true;
      }
    }
    const clips=main.clips as MediaClip[];
    for (const c of clips) {
      const h=ranges.get(c.assetId);
      if (h) {
        c.assetId=h.assetId; c.in+=h.in; c.out=Math.min(h.out,c.out+h.in);
        for (const keys of Object.values(c.keyframes??{})) for (const key of keys ?? []) key.t+=h.in;
      }
      if (brief.color!=='auto') {
        c.color.preset=brief.color;
        c.color.presetAmount=brief.color==='bw'?1:.86;
      }
      if (brief.mute) c.muted=true;
      if (brief.noFlash) c.effects=c.effects?.filter(e=>!['strobe','flicker','bwflash','colorpulse','flash','glitch'].includes(e.type));
    }
    if (hits) {
      const ids=new Set(clips.map(c=>c.assetId));
      project.assets=media.filter(m=>ids.has(m.asset.id)).map(m=>structuredClone(m.asset));
      if (music) project.assets.push(structuredClone(music));
    }
    if (brief.pacing.transitions==='motion') clips.slice(0,-1).forEach((a,j)=>{
      const b=clips[j+1];
      if (a.transitionOut) a.transitionOut=motionTransition(a,b,sources.get(a.assetId)?.hl,sources.get(b.assetId)?.hl,a.transitionOut.duration);
    });
    if (brief.pacing.gentleEnding && clips.length) {
      const tail=clips[clips.length-1];
      const dur=Math.min(1.2,(tail.out-tail.in)/tail.speed*.48);
      tail.anim={...tail.anim,out:{type:'fade',dur}};
      tail.fadeOut=dur;
      const audio=project.tracks.find(t=>t.kind==='audio')?.clips.at(-1);
      if (audio?.type==='media') audio.fadeOut=Math.min(1.5,(audio.out-audio.in)*.4);
    }
    return {name,project,summary};
  });
}
