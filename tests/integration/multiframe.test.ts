import path from 'node:path';
import { expect, it } from 'vitest';
import { framePlan, frameProject } from '../../src/shared/multiframe';
import { assetFromFile, makeSolid, near, pixelAt, runExport, tmpDir, zeroCrossFreq } from '../helpers/media';

it('Мультикадр — границы не смещаются при панорамировании, экспортирует звук выбранного окна',()=>{
  const dir=tmpDir('grid');
  const media=['red','blue'].map((color,i)=>{
    const file=path.join(dir,color+'.mp4');
    makeSolid(file,color,2,320,180,30,i?880:440);
    return assetFromFile(color,file,'video');
  });
  const plan=framePlan({mode:'columns',split:.6,gap:0,crops:[{x:1,y:0,zoom:1.6},{x:0,y:.5,zoom:1.1}]});
  const p=frameProject(media,plan,'16:9',2,1);
  const out=path.join(dir,'result.mp4');
  runExport(p,out,{width:320,height:180,fps:30});
  for(const x of [6,175,185,200,312]){
    expect(near(pixelAt(out,.8,x,80),x<192?[254,0,0]:[0,0,254]),'x = '+x).toBe(true);
  }
  expect(zeroCrossFreq(out,.1,1.8)).toBeCloseTo(880,-1);
});
