import { cutTimeline, fillerIndices, mapTime, mergeRanges, transcriptWords, type TWord } from './textEdit';
import { clipEnd, mainTrack, MIN_CLIP, snapFrame, trackSilent } from './timeline';
import type { MediaAsset, MediaClip, Project } from './types';

export interface SpokenTake {
  start:number; end:number; first:number; last:number; text:string; tokens:string[];
  score:number; pauses:number; fillers:number; level:'quiet'|'hot'|'ok'|'unknown';
  source?: MediaClip;
}
export interface TakeGroup { takes:SpokenTake[]; best:number; exact:boolean; editable:boolean }
const tokenize = (s:string) => s.toLowerCase().replace(/ё/g,'е').match(/[\p{L}\p{N}]+/gu) ?? []; // i18n-data
const same = (a:string[],b:string[])=>a.length===b.length && a.every((t,i)=>t===b[i]);

/** Пропуски и оговорки. Сравнение только соседних фраз ограниченной длины. */
function similarity(a:string[],b:string[]) {
  const size = Math.max(a.length,b.length);
  if (size>64 || Math.min(a.length,b.length)<3 || Math.min(a.length,b.length)<size*.74) return 0;
  if (same(a,b)) return 1;
  const row = Array.from({length:b.length+1},(_,i)=>i);
  for (let i=0;i<a.length;i++) {
    let prev = row[0];
    row[0] = i+1;
    for (let j=0;j<b.length;j++) {
      const current = row[j+1];
      row[j+1] = Math.min(row[j]+1,current+1,prev+Number(a[i]!==b[j]));
      prev = current;
    }
  }
  return 1-row[b.length]/size;
}

function levelOf(clip: MediaClip, a:MediaAsset, start:number, end:number):SpokenTake['level'] {
  if (!a.peaks?.length || a.duration<=0) return 'unknown';
  const at = (time:number)=>(clip.in+(time-clip.start)*clip.speed)*a.peaks!.length/a.duration;
  const peaks = a.peaks.slice(Math.floor(at(start)),Math.ceil(at(end)));
  if (!peaks.length) return 'unknown';
  if (peaks.filter(x=>x>=.985).length/peaks.length >= .05) return 'hot';
  const high = peaks.sort((x,y)=>x-y)[Math.floor(peaks.length*.9)];
  return high<.035 ? 'quiet' : 'ok';
}

/** Анализ подсказок опирается на текст и пики. Смысловую замену слов всегда проверяет человек. */
export function spokenTakes(p: Project, words=transcriptWords(p)): TakeGroup[] {
  const main = mainTrack(p);
  const assets = new Map(p.assets.map(a=>[a.id,a]));
  const fillers = new Set(fillerIndices(words));
  const terms = words.map(w=>tokenize(w.text));
  const lines:SpokenTake[] = [];
  let cursor = 0;
  function add(first:number,last:number) {
    const start = words[first].start, end = words[last].end;
    while (cursor<main.clips.length && clipEnd(main.clips[cursor])<=start) cursor++;
    const c = main.clips[cursor], prev = main.clips[cursor-1];
    let level:SpokenTake['level']='unknown', source:MediaClip|undefined;
    if (c?.type==='media' && c.start<=start && clipEnd(c)>=end) {
      const asset = assets.get(c.assetId);
      if (asset?.hasAudio && !asset.missing && !c.muted && c.volume>0 && !trackSilent(p,main)) {
        level = levelOf(c,asset,start,end);
        if (!c.group && !c.recutPinned && !c.transitionOut && !(prev?.type==='media' && prev.transitionOut)) source = c;
      }
    }
    const tokens:string[]=[];
    let extra=0, pauses=0, overlap=false;
    for (let i=first;i<=last;i++) {
      if (fillers.has(i)) extra++; else tokens.push(...terms[i]);
      if (i>first) {
        pauses+=Math.max(0,words[i].start-words[i-1].end-.18);
        if (words[i-1].end > words[i].start+.05) overlap=true;
      }
    }
    const penalty = extra*13+Math.min(22,pauses*32)+(level==='quiet'?19:level==='hot'?22:0);
    lines.push({first,last,start,end,tokens,source:overlap?undefined:source,level,pauses,fillers:extra,
      score:Math.max(0,100-penalty),text:words.slice(first,last+1).map(w=>w.text).join(' ')});
  }
  let first = 0;
  for (let i=1;i<=words.length;i++) {
    const prev = words[i-1];
    // В расшифровках без пунктуации помогает повтор первых двух слов через короткую паузу.
    const gap = words[i] ? words[i].start-prev.end : Infinity;
    const restart = i-first>=3 && gap>=.14 && terms[first]?.length && terms[first+1]?.length &&
      terms[i]?.[0]===terms[first][0] && terms[i+1]?.[0]===terms[first+1][0];
    if (i===words.length || /[.!?…]["»”)]*\s*$/.test(prev.text) || gap>=.62 || restart || i-first>=48) {
      add(first,i-1); first=i;
    }
  }
  const groups:TakeGroup[]=[];
  const locked = p.tracks.some(t=>t.locked && t.clips.length);
  for (let i=0;i<lines.length;i++) {
    const lead=lines[i];
    if (lead.tokens.length<3 || new Set(lead.tokens).size<3) continue;
    const takes = [lead];
    while (i+1<lines.length) {
      const next = lines[i+1], last=takes[takes.length-1];
      const gap = next.start-last.end;
      const match = similarity(lead.tokens,next.tokens);
      if (gap<0 || gap>6 || match<.75) break;
      takes.push({...next,score:Math.max(0,next.score-(1-match)*25)});
      i++;
    }
    if (takes.length<2) continue;
    const best = takes.reduce((winner,t,k)=> t.score >= takes[winner].score ? k : winner,0);
    const exact = takes.every(t=>same(t.tokens,lead.tokens));
    const end = takes[takes.length-1].end;
    // Отдельно записанный голос не режется при правке основной дорожки.
    const external = p.tracks.some(t=>t!==main && !trackSilent(p,t) && t.clips.some(c=>
      c.type==='media' && !c.muted && c.start<end && clipEnd(c)>lead.start &&
      (c.mixRole==='voice' || assets.get(c.assetId)?.voice || (t.kind==='video' && assets.get(c.assetId)?.hasAudio))));
    const editable = !locked && !external && takes.every(t=>!!t.source) &&
      (words[lead.first-1]?.end ?? 0)<=lead.start && (words[takes[takes.length-1].last+1]?.start ?? Infinity)>=end;
    groups.push({takes,best,exact,editable});
  }
  return groups;
}

export const takeDefaults = (groups:TakeGroup[])=>groups.map(g=>g.exact && g.editable ? g.best : -1);

/** Убираем дубль с частью пауз. Границы — по кадрам исходника, внутри одного клипа. */
export function takeRanges(p:Project, words:TWord[], groups:TakeGroup[], picks:number[]):[number,number][] {
  const ranges:[number,number][]=[];
  for (const [i,g] of groups.entries()) {
    if (!g.editable || !g.takes[picks[i]]) continue;
    for (const [k,t] of g.takes.entries()) {
      if (k===picks[i] || !t.source) continue;
      const c=t.source, prev=words[t.first-1], next=words[t.last+1];
      const snap=(time:number)=>c.start+(snapFrame(c.in+(time-c.start)*c.speed,p.settings.fps)-c.in)/c.speed;
      let a=Math.max(c.start,snap(prev ? (prev.end+t.start)/2 : t.start-.12));
      let b=Math.min(clipEnd(c),snap(next ? (next.start+t.end)/2 : t.end+.12));
      if (a-c.start<MIN_CLIP) a=c.start;
      if (clipEnd(c)-b<MIN_CLIP) b=clipEnd(c);
      if ((prev && a < prev.end-1e-4) || (next && b>next.start+1e-4) || a>=b) return [];
      ranges.push([a,b]);
    }
  }
  return mergeRanges(ranges);
}

export function assembleTakes(p:Project,ranges:[number,number][]) {
  if (!ranges.length) return p;
  const draft=cutTimeline(p,ranges);
  if (p.markers?.length) draft.markers=p.markers.map(m=>({...m,t:mapTime(m.t,ranges)}));
  return draft;
}
