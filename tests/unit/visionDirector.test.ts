import { describe, expect, it } from 'vitest';
import { newMediaClip, newProject } from '../../src/shared/defaults';
import { framePlan, frameProject, insertFrames } from '../../src/shared/multiframe';
import type { MediaAsset, MediaClip } from '../../src/shared/types';
import { directorVersions, motionTransition, parseBrief, visionHits } from '../../src/shared/visionDirector';

function asset(id:string):MediaAsset {
  return {id,kind:'video',name:id,path:id,previewPath:id,duration:31,width:1920,height:1080,fps:30,
    hasVideo:true,hasAudio:true,size:1,rotation:0,proxy:'none'};
}

describe('Kadro Vision',()=>{
  it('отделяет описание от параметров и соблюдает запрет на вспышки',()=>{
    const b=parseBrief('Найди кадры с ночным городом и собери вертикальный клип на 12 с. Без вспышек, плавный финал, без оригинала.');
    expect(b).toMatchObject({query:'ночным городом',seconds:12,aspect:'9:16',noFlash:true,silence:false,mute:true,pacing:{gentleEnding:true,transitions:'motion'}});
    expect(parseBrief('Fast cuts, 120 seconds, warm, hard cuts only')).toMatchObject({seconds:90,color:'warm',pacing:{fastCuts:true,transitions:'off'}});
  });
  it('совпадения не перекрываются, дубли одного исходника сохраняют реальное время и ссылки',()=>{
    const a=asset('test'), music={...asset('song'),kind:'audio' as const,hasVideo:false};
    const scores=Array.from({length:31},(_,i)=>i===14?1:i===16?.99:i===25?.9:.1);
    const hits=visionHits([{asset:a,scores,step:1}]).slice(0,2);
    expect(hits.map(h=>h.at)).toEqual([14,25]);
    const brief=parseBrief('Без звука, без вспышек. Холодный цвет. Плавный финал');
    const edits=directorVersions([{asset:a}],music,brief,9,'9:16',hits);
    expect(edits.length).toBe(3);
    for(const {project:p} of edits){
      expect(p.assets.map(v=>v.id)).toEqual(['test','song']);
      const clips=p.tracks[0].clips as MediaClip[];
      expect(clips.length).toBeGreaterThan(1);
      expect(clips.every(c=>c.assetId==='test'&&c.color.preset==='cool'&&hits.some(h=>h.in<=c.in&&c.in<c.out&&c.out<=h.out))).toBe(true);
      expect(clips.at(-1)?.anim?.out?.type).toBe('fade');
      expect(p.tracks.every(t=>t.clips.every(c=>c.type!=='media'||c.muted))).toBe(true);
    }
    expect(a.duration).toBe(31);
  });
  it('в статичном кадре наезд по центру, локальное движение меняет точку наезда',()=>{
    const c=newMediaClip(asset('a'));
    const sig=Array(32).fill(0);
    sig[16]=100;c.out=2;
    expect(motionTransition(c,c,null,null,.3).params).toMatchObject({aimX:.5,aimY:.5});
    expect(motionTransition(c,c,{score:[1,1],cuts:[],step:1,sig},null,.3).params).toMatchObject({aimX:.125,aimY:.875});
  });
});

it('раскладка не меняет занятую или заблокированную дорожку и не уходит за границы данных',()=>{
  const plan=framePlan({gap:NaN,split:2,crops:[{x:0,y:-1,zoom:4}]});
  expect(plan).toMatchObject({gap:.008,split:.75});
  expect(plan.crops[0]).toEqual({x:0,y:0,zoom:1.8});
  const p=newProject(),a=asset('a'),b=asset('b');
  p.assets=[a,b];p.tracks[0].locked=true;
  const draft=frameProject(p.assets,plan,'9:16',45,1);
  const added=insertFrames(p,draft,2);
  expect(added.tracks[0]).toEqual(p.tracks[0]);
  expect(added.tracks.slice(1).map(t=>t.clips[0].start)).toEqual([2,2]);
  expect(added.tracks[1].clips[0]).toMatchObject({out:31,muted:true});
  expect(insertFrames(newProject(),draft,0).tracks.length).toBe(1);
});
