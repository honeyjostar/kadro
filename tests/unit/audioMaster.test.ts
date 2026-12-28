import { describe,expect,it } from 'vitest';
import { masterInputs, masterPreview, masterRows, measureTone, toneCorrections, type MixRole } from '../../src/shared/audioMix';
import { CAPTION_STYLE,newProject } from '../../src/shared/defaults';
import { duckNow, isMusic, speechIntervals } from '../../src/shared/duck';
import { assembleTakes, spokenTakes, takeDefaults, takeRanges } from '../../src/shared/spokenTakes';
import { transcriptWords } from '../../src/shared/textEdit';
import { addAsset, addFree, addToMain, clipEnd, setCaptions } from '../../src/shared/timeline';
import { audioSource } from '../../src/shared/ai';
import type { MediaAsset, MediaClip } from '../../src/shared/types';

const video:MediaAsset={
  id:'v', path:'v.mp4',previewPath:'v.mp4', kind:'video',name:'v',duration:16,width:320,height:240,
  hasAudio:true,hasVideo:true,size:300,fps:30,proxy:'none',rotation:0,peaks:Array(640).fill(.25),
};
const speech=()=>addToMain(addAsset(newProject(),video),'v',0).project;
const music:MediaAsset={...video,id:'m',kind:'audio',path:'tone.wav',hasVideo:false};
const both=()=>addFree(addAsset(speech(),music),'m',0).project;
const repeated='Очень красивый кадр.';
function takes(lines:string[], step=2) {
  const cues=lines.map((text,k)=>{
    const start=k*step+.4, end=start+1.2;
    const tokens=text.split(' '), d=1.2/tokens.length;
    return {start,end,text,words:tokens.map((s,i)=>({text:s,start:start+i*d,end:start+(i+1)*d}))};
  });
  return setCaptions(speech(),cues,CAPTION_STYLE);
}

describe('Audio Master',()=>{
  it('normalizes each voice independently and preserves the original and the music',()=>{
    const p=both();
    const before=structuredClone(p);
    const rows=masterRows(p);
    const inputs=masterInputs(rows,new Map());
    expect(inputs).toHaveLength(1);
    expect(inputs[0].path).toBe('v.mp4');
    const draft=masterPreview(p,new Map(),[{id:inputs[0].id,path:'new.flac',measured:true,correction:{bass:0,air:0}}],.22);
    expect(duckNow(draft)).toEqual({on:true,level:.22});
    expect(audioSource(draft.tracks[0].clips[0] as MediaClip)).toEqual({path:'new.flac',offset:0});
    expect(isMusic(draft.tracks[1],draft.tracks[1].clips[0] as MediaClip,music)).toBe(true);
    expect(p).toEqual(before);
    expect(duckNow(p)).toEqual({on:true,level:.35});
  });
  it('allows a separate microphone and respects muted, locked and dry clips',()=>{
    const p=both();
    const videoClip=p.tracks[0].clips[0] as MediaClip, mic=p.tracks[1].clips[0] as MediaClip;
    const roles=new Map<string,MixRole>([[videoClip.id,'dry'],[mic.id,'voice']]);
    const q=masterPreview(p,roles,[{id:mic.id,path:'mic.flac',measured:false,correction:{bass:0,air:0}}],1);
    expect(masterInputs(masterRows(q),roles).map(i=>i.path)).toEqual(['tone.wav']);
    expect(duckNow(q).on).toBe(false);
    expect(speechIntervals(q)).toHaveLength(1);
    q.tracks[1].muted=true; q.tracks[0].locked=true;
    expect(masterRows(q)).toHaveLength(0);
    expect(speechIntervals(q)).toHaveLength(0);
  });
  it('never applies an incomplete batch',()=>{
    const p=both();
    expect(masterPreview(p,new Map(),[],.22)).toBe(p);
  });
  it('balances opposite tonal profiles, limits corrections and skips silence',()=>{
    const pcm = (f:number)=>Int16Array.from({length:16000},(_,i)=>Math.round(14000*Math.sin(i*2*Math.PI*f/16000)));
    const a=measureTone(pcm(180)),b=measureTone(pcm(3600));
    expect(measureTone(new Int16Array(16000))).toBe(null);
    const changes=toneCorrections([a,b,null]);
    expect(changes[0].bass).toBeLessThan(0);
    expect(changes[1].air).toBeLessThan(0);
    expect(changes[0].bass).toBeGreaterThanOrEqual(-3);
    expect(changes[2]).toEqual({bass:0,air:0});
  });
});

describe('Лучший дубль',()=>{
  it('finds A/B/C and prefers a clean take over fillers and loud peaks',()=>{
    const p=takes(['Ну очень красивый кадр.',repeated,repeated]);
    p.assets[0].peaks!.fill(1,4*40,6*40);
    const groups=spokenTakes(p);
    expect(groups).toHaveLength(1);
    expect(groups[0].takes).toHaveLength(3);
    expect(groups[0].takes[2].level).toBe('hot');
    expect(takeDefaults(groups)).toEqual([1]);
  });
  it('allows choosing each of three takes, trims captions and maps markers without changing the source',()=>{
    const p=takes([repeated,repeated,repeated,'Вот эта фраза останется.']);
    p.markers=[{id:'m',color:'pink',label:'end',t:9}];
    const before=structuredClone(p);
    const groups=spokenTakes(p);
    for(const n of [0,1,2]){
      const ranges=takeRanges(p,transcriptWords(p),groups,[n]);
      const draft=assembleTakes(p,ranges);
      expect(transcriptWords(draft).map(w=>w.text).join(' ')).toBe(repeated+' Вот эта фраза останется.');
      expect(draft.markers![0].t).toBeLessThan(9);
      expect(clipEnd(draft.tracks[0].clips.at(-1)!)).toBeLessThan(15);
      expect(p).toEqual(before);
    }
    expect(takeRanges(p,transcriptWords(p),groups,[-1])).toEqual([]);
  });
  it('leaves different meanings and locked sources for manual review',()=>{
    const p=takes(['Я буду это заказывать.','Я не буду это заказывать.']);
    expect(takeDefaults(spokenTakes(p))).toEqual([-1]);
    const q=takes([repeated,repeated]);
    q.tracks[0].locked=true;
    const groups=spokenTakes(q);
    expect(takeDefaults(groups)).toEqual([-1]);
    expect(takeRanges(q,transcriptWords(q),groups,[0])).toEqual([]);
  });
  it('ignores distant repetitions and single words',()=>{
    expect(spokenTakes(takes([repeated,repeated],8))).toHaveLength(0);
    expect(spokenTakes(takes(['да.','да.']))).toHaveLength(0);
  });
});
