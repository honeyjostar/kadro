import { expect,test } from '@playwright/test';
import { existsSync } from 'node:fs';
import { importAt, launch, project, solidVideo, store } from './kadro';
import { CAPTION_STYLE } from '../../src/shared/defaults';
import { setCaptions } from '../../src/shared/timeline';
import { transcriptWords } from '../../src/shared/textEdit';
import type { MediaClip } from '../../src/shared/types';

test('Audio Master и лучший дубль — примерка, звук, склейка и отмена', async()=>{
  test.setTimeout(150_000);
  const K=await launch();
  const ui=(id:string)=>K.win.getByTestId(id);
  try {
    await importAt(K.win,[solidVideo('master-test.mp4','blue',7)],'main');
    const words=['Проверяем','новый','видеоредактор.'];
    const p=setCaptions(await project(K.win),[.5,2.5,4.5].map(start=>({
      start,end:start+1.2,text:words.join(' '),
      words:words.map((text,i)=>({text,start:start+i*.4,end:start+(i+1)*.4})),
    })), CAPTION_STYLE);
    await store(K.win,'replace',p,null);
    await ui('tab-audio').click();
    await ui('audio-master-open').click();
    await ui('master-level').selectOption('0.22');
    await ui('master-prepare').click();
    await expect(ui('master-after')).toHaveAttribute('aria-pressed','true',{timeout:45_000});
    await ui('master-before').click();
    await expect(ui('master-before')).toHaveAttribute('aria-pressed','true');
    await ui('master-after').click();
    expect((await project(K.win)).tracks).toEqual(p.tracks);
    await ui('master-apply').click();
    const mixed=await project(K.win);
    const voice=(mixed.tracks[0].clips[0] as MediaClip).voice;
    expect(voice?.effect).toBe('studio');
    expect(existsSync(voice!.path!)).toBe(true);
    expect(mixed.settings.masterDuck).toBe(.22);
    await store(K.win,'undo');
    expect((await project(K.win)).tracks).toEqual(p.tracks);
    await store(K.win,'setTextEditOpen',true);
    await ui('take-open').click();
    await expect(ui('take-play')).toHaveCount(3);
    await ui('take-play').first().click();
    await expect(ui('recut-play')).toHaveAttribute('aria-pressed','true');
    await ui('take-keep').click();
    await ui('take-preview').click();
    expect(transcriptWords(await project(K.win))).toHaveLength(9);
    await ui('take-apply').click();
    expect(transcriptWords(await project(K.win)).map(w=>w.text)).toEqual(words);
    await store(K.win,'undo');
    expect((await project(K.win)).tracks).toEqual(p.tracks);
    expect(K.errors).toEqual([]);
  } finally { await K.app.close(); }
});
