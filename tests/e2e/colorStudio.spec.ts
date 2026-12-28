import { expect, test } from '@playwright/test';
import type { MediaClip } from '../../src/shared/types';
import { act, importAt, launch, previewPixel, project, seekAndSettle, solidVideo, store, waitAssetsReady } from './kadro';

test('Color Studio — измерения, четыре варианта, отмена, повторное применение', async () => {
  test.setTimeout(120_000);
  const K = await launch();
  const { win } = K;
  const ui = (id: string) => win.getByTestId(id);
  const clip = async () => (await project(win)).tracks[0].clips[0] as MediaClip;
  const center = async () => ui('grade-preview').evaluate(el => {
    const canvas = el as HTMLCanvasElement;
    return [...canvas.getContext('2d')!.getImageData(canvas.width/2, canvas.height/2,1,1).data];
  });
  try {
    await act(win, 'newProjectAction','16:9');
    await importAt(win,[solidVideo('cs-gray.mp4','0x808080',3)],'main',0);
    await waitAssetsReady(win);
    const before = await clip();
    await store(win,'select',[before.id]);
    await ui('itab-color').click();
    await ui('color-studio-open').click();
    await ui('grade-preview').waitFor();
    await ui('grade-slot-A').click();
    const wheel = ui('wheel-midtones');
    const box = (await wheel.boundingBox())!;
    await wheel.click({position:{x:box.width*.93,y:box.height*.5}});
    await expect.poll(async () => { const p = await center(); return p[0]-p[2]; }).toBeGreaterThan(25);
    await ui('grade-skin').fill('0.45');
    await ui('grade-slot-B').click();
    await ui('level-midtones').fill('0.35');
    await ui('grade-slot-C').click();
    await ui('level-midtones').fill('-0.29');
    await ui('grade-slot-D').click();
    await ui('grade-split').click();
    await expect(ui('grade-source')).toBeVisible();
    await ui('grade-grid').click();
    for (const id of ['A','B','C','D']) await expect(ui('grade-image-'+id)).toBeVisible();
    await ui('grade-view-B').click();
    for (const s of ['parade','vector','wave']) {
      await ui('scope-'+s).click();
      await expect(ui('scope-canvas')).toHaveAttribute('width',s === 'vector' ? '192':'384');
    }
    await ui('grade-cancel').click();
    expect(await clip()).toEqual(before);
    await ui('color-studio-open').click();
    await ui('grade-slot-B').click();
    await ui('grade-apply').click();
    expect((await clip()).grade?.wheels?.midtones?.x).toBeGreaterThan(.7);
    expect((await clip()).grade?.skin).toBe(.45);
    await seekAndSettle(win,1);
    const px = await previewPixel(win,.5,.5);
    expect(px[0]-px[2]).toBeGreaterThan(25);
    await store(win,'undo');
    expect(await clip()).toEqual(before);
    expect(K.errors).toEqual([]);
  } finally { await K.app.close(); }
});
