import path from 'node:path';
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { launch, importAt, ROOT, project, store } from './kadro';
import type { MediaClip } from '../../src/shared/types';

test('Несколько окон и инструменты готовой маски с отменой',async()=>{
  const K=await launch();
  const ui=(id:string)=>K.win.getByTestId(id);
  const demo=(n:string)=>path.join(ROOT,'resources/demo',n);
  try {
    await importAt(K.win,['city.mp4','ocean.mp4','mountains.mp4'].map(demo),'main');
    const before=await project(K.win);
    await ui('multiframe-open').click();
    await expect(ui('grid-cell')).toHaveCount(3);
    await ui('grid-columns').click();
    await ui('grid-cell').last().click();
    await ui('grid-focus').click();
    if (process.env.KADRO_TEST_SHOTS) {
      await K.win.waitForTimeout(600);
      const uri=await K.app.evaluate(async ({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toDataURL());
      fs.writeFileSync(path.join(ROOT,'out','MultiFrame.png'),Buffer.from(uri.split(',')[1],'base64'));
    }
    await ui('grid-apply').click();
    const result=await project(K.win);
    expect(result.tracks.length).toBe(before.tracks.length+3);
    expect(result.tracks.slice(-3).every(t=>(t.clips[0] as MediaClip).mask?.shape==='rect')).toBe(true);
    await store(K.win,'undo');
    expect((await project(K.win)).tracks).toEqual(before.tracks);
    const c=before.tracks[0].clips[0] as MediaClip;
    c.in=0;c.out=2;
    c.object={enabled:true,status:'ready',at:1,range:[0,2],path:demo('kadro-spin.webm'),points:[]};
    await store(K.win,'replace',before,null);
    await store(K.win,'select',[c.id]);
    await ui('tab-ai').click();
    await ui('mask-tab-tint').click();
    await ui('mask-tint').click();
    const fx=async()=>((await project(K.win)).tracks[0].clips[0] as MediaClip).objFx;
    expect((await fx())?.tint).toBeTruthy();
    await ui('mask-tab-still').click();
    await ui('mask-still').click();
    expect((await fx())?.still).toBeTruthy();
    await ui('mask-tab-title').click();
    await ui('mask-depth-input').fill('Kadro');
    await ui('mask-depth-add').click();
    expect((await fx())?.front).toBeTruthy();
    await store(K.win,'undo');
    expect((await fx())?.front).toBeFalsy();
    expect(K.errors).toEqual([]);
  } finally {await K.app.close();}
});
