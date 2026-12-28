import path from 'node:path';
import fs from 'node:fs';
import { test,expect } from '@playwright/test';
import { launch,importAt,ROOT,MODELS,project,store } from './kadro';
import type { MediaClip } from '../../src/shared/types';

test('Vision — поиск и три версии, ручной переход и стабилизация',async()=>{
  test.setTimeout(180000);
  const K=await launch();
  const ui=(id:string)=>K.win.getByTestId(id);
  const shot=async(name:string)=>{
    if (!process.env.KADRO_TEST_SHOTS) return;
    const uri=await K.app.evaluate(async ({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toDataURL());
    fs.writeFileSync(path.join(ROOT,'out',name+'.png'),Buffer.from(uri.split(',')[1],'base64'));
  };
  try {
    await importAt(K.win,['city','ocean','sunset','mountains','synth'].map(n=>path.join(ROOT,'resources/demo',n+'.mp4')),'main');
    const before=await project(K.win);
    await ui('vision-open').click();
    if(['vision-vocab.txt','vision-text.onnx','vision-dense.safetensors','clip_vit_b32_vision_q8.onnx'].every(f=>fs.existsSync(path.join(MODELS,f)))) {
      await ui('vision-query').fill('город ночью');
      await ui('vision-search').click();
      await expect(ui('vision-hit').first()).toContainText('city.mp4',{timeout:45000});
      await ui('vision-hit').first().click();
      await shot('VisionSearch');
      await ui('vision-query').fill('');
    }
    await ui('director-prompt').fill('В начале медленно, потом резкие склейки на 12 секунд. Холодные цвета, плавный финал, горизонтально');
    await expect(ui('director-length')).toHaveValue('12');
    await ui('director-build').click();
    await expect(ui('director-version')).toHaveCount(3,{timeout:45000});
    await ui('director-version').last().click();
    await ui('director-version').first().click();
    await ui('recut-play').click();
    await expect(ui('recut-play')).toHaveAttribute('aria-pressed','true');
    await K.win.waitForTimeout(750);
    await shot('VisionDirector');
    expect((await project(K.win)).tracks).toEqual(before.tracks);
    // Simulate an unwritable drafts folder in the isolated test profile.
    const drafts=path.join(K.data,'drafts');
    const previous=drafts+'-previous';
    if (fs.existsSync(drafts)) fs.renameSync(drafts,previous);
    fs.writeFileSync(drafts,'blocked');
    try {
      await ui('director-apply').click();
      await expect(ui('vision-studio')).toContainText('Не удалось записать черновик');
      expect((await project(K.win)).tracks).toEqual(before.tracks);
    } finally {
      fs.unlinkSync(drafts);
      if (fs.existsSync(previous)) fs.renameSync(previous,drafts);
    }
    await ui('director-apply').click();
    await ui('vision-studio').waitFor({state:'hidden'});
    expect(fs.readdirSync(drafts).some(n=>n.endsWith('.kadro'))).toBe(true);
    const result=await project(K.win);
    expect(result.settings.aspect).toBe('16:9');
    const clips=result.tracks[0].clips as MediaClip[];
    expect(clips.every(c=>c.color.preset==='cool')).toBe(true);
    expect(clips.length).toBeGreaterThan(1);
    await store(K.win,'select',[clips[0].id]);
    await ui('tab-transitions').click();
    await ui('motion-match').click();
    await ui('motion-apply').click({timeout:30000});
    await ui('tab-ai').click();
    await ui('stab-mode').selectOption('pan');
    await ui('stab-test').click();
    await ui('recut-divider').waitFor({timeout:40000});
    await ui('motion-apply').click();
    await expect.poll(async()=>((await project(K.win)).tracks[0].clips[0] as MediaClip).stab?.mode,{timeout:40000}).toBe('pan');
    await store(K.win,'undo');
    expect(((await project(K.win)).tracks[0].clips[0] as MediaClip).stab).toBeUndefined();
    expect(K.errors).toEqual([]);
  } finally {await K.app.close();}
});
