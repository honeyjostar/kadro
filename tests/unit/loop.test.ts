import { describe, expect, it } from 'vitest';
import { CAPTION_STYLE, newProject } from '../../src/shared/defaults';
import { LOOP_MAX, loopDur, makeLoop } from '../../src/shared/loop';
import { addAsset, addFree, addToMain, clipEnd, mainTrack, projectDuration, setCaptions, sourceTimeAt } from '../../src/shared/timeline';
import type { MediaAsset, MediaClip, Project, TextClip } from '../../src/shared/types';

function asset(id: string, kind: MediaAsset['kind'], duration: number): MediaAsset {
  return {
    id, kind, path: `/m/${id}`, previewPath: `/m/${id}`, name: id, duration, width: 1920, height: 1080, fps: 30,
    hasVideo: kind !== 'audio', hasAudio: kind !== 'image', size: 1, rotation: 0, proxy: 'none',
  };
}

/** Ролик: два видео подряд (6 + 4 с), музыка на всю длину, две надписи. */
function clip(): Project {
  let p = newProject('t');
  p = addAsset(p, asset('a', 'video', 20));
  p = addAsset(p, asset('b', 'video', 20));
  p = addAsset(p, asset('mus', 'audio', 60));
  p = addToMain(p, 'a', 0, { in: 2, out: 8 }).project;
  p = addToMain(p, 'b', 100, { in: 0, out: 4 }).project;
  p = addFree(p, 'mus', 0, { in: 5, out: 15 }).project;
  p = setCaptions(p, [{ start: 0, end: 1.2, text: 'привет всем', words: [{ text: 'привет', start: 0, end: 0.4 }, { text: 'всем', start: 0.6, end: 1.2 }] }, { start: 8.5, end: 10, text: 'пока' }], CAPTION_STYLE);
  return p;
}
/** Что видно и слышно на таймлайне в момент t: источник каждого медиаклипа (имя файла и время в нём). */
function at(p: Project, t: number) {
  return p.tracks.flatMap((tr) => tr.clips.filter((c): c is MediaClip => c.type === 'media' && t >= c.start - 1e-6 && t < clipEnd(c) - 1e-6)
    .map((c) => ({ track: tr.kind, asset: c.assetId, src: +sourceTimeAt(c, t).toFixed(3) })));
}

describe('бесконечный ролик', () => {
  it('последний кадр = первый кадр: начало проявляется поверх конца, ролик короче на время перетекания', () => {
    const p = clip();
    const r = makeLoop(p, 0.5);
    if ('error' in r) throw new Error(r.error);
    const q = r.project;
    expect(r.dur).toBe(0.5);
    expect(projectDuration(q)).toBe(9.5);
    // начало: первый клип с 2,5 с исходника (полсекунды ушли в конец)
    expect(at(q, 0)).toContainEqual({ track: 'main', asset: 'a', src: 2.5 });
    // конец: поверх последних 0,5 с проявляется начало исходного ролика — 2,0…2,5 с файла a
    const head = q.tracks.find((t) => t.id === r.trackId)!.clips[0] as MediaClip;
    expect(head.start).toBe(9);
    expect([head.in, head.out]).toEqual([2, 2.5]);
    expect(head.keyframes?.opacity?.map((k) => k.v)).toEqual([0, 1]);
    expect(head.fadeIn).toBe(0.5);
    // склейка цикла: в последний момент видна копия, и она показывает ровно то, с чего ролик начинается
    expect(sourceTimeAt(head, 9.5)).toBe(2.5);
    // дорожка цикла — сразу над основной (под надписями)
    expect(q.tracks.findIndex((t) => t.id === r.trackId)).toBe(q.tracks.indexOf(mainTrack(q)) + 1);
  });

  it('звук: музыка начинается позже на 0,5 с, её начало нарастает в конце, а конец затихает', () => {
    const r = makeLoop(clip(), 0.5);
    if ('error' in r) throw new Error(r.error);
    const music = r.project.tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.clips) as MediaClip[];
    const body = music.find((c) => c.start === 0)!;
    const tail = music.find((c) => c.start > 0)!;
    expect([body.in, clipEnd(body)]).toEqual([5.5, 9.5]);
    expect(body.fadeOut).toBe(0.5);
    expect([tail.start, tail.in, tail.out, tail.fadeIn]).toEqual([9, 5, 5.5, 0.5]);
    // основной клип, который доигрывает до конца, тоже затихает
    const last = mainTrack(r.project).clips.at(-1) as MediaClip;
    expect(clipEnd(last)).toBe(9.5);
    expect(last.fadeOut).toBe(0.5);
  });

  it('надписи сдвигаются, а не копируются: первая обрезана спереди без «влёта», слова — со своим временем', () => {
    const p = clip();
    const cap0 = p.tracks.flatMap((t) => t.clips).find((c): c is TextClip => c.type === 'text' && c.text === 'привет всем')!;
    expect(cap0.words?.length).toBeGreaterThan(0);
    const r = makeLoop(p, 0.5);
    if ('error' in r) throw new Error(r.error);
    const texts = r.project.tracks.flatMap((t) => t.clips).filter((c): c is TextClip => c.type === 'text');
    expect(texts).toHaveLength(2);
    const first = texts.find((c) => c.text === 'привет всем')!;
    expect([first.start, first.duration]).toEqual([0, 0.7]);
    expect(first.anim?.in).toBeUndefined();
    // «привет» звучало в первые 0,4 с — оно ушло в конец (в звук перетекания); «всем» — теперь с 0,1 с
    expect(first.words).toEqual([{ text: 'всем', start: 0.1, end: 0.7 }]);
    const lastCap = texts.find((c) => c.text === 'пока')!;
    expect(lastCap.start).toBe(8);
  });

  it('длина перетекания: не больше трети первого клипа и четверти ролика; без видео — понятная ошибка', () => {
    expect(loopDur(clip(), 5)).toBe(LOOP_MAX);
    let p = newProject('t');
    p = addAsset(p, asset('s', 'video', 10));
    p = addToMain(p, 's', 0, { in: 0, out: 0.9 }).project;
    p = addToMain(p, 's', 100, { in: 1, out: 9 }).project;
    expect(loopDur(p, 1)).toBe(0.3);
    const e = makeLoop(newProject('пусто'));
    expect('error' in e && e.error).toContain('видео');
  });

  it('повторный цикл тоже сходится: каждый раз ролик короче, а конец снова совпадает с началом', () => {
    const r1 = makeLoop(clip(), 0.5);
    if ('error' in r1) throw new Error(r1.error);
    const r2 = makeLoop(r1.project, 0.5);
    if ('error' in r2) throw new Error(r2.error);
    expect(projectDuration(r2.project)).toBe(9);
    const head = r2.project.tracks.find((t) => t.id === r2.trackId)!.clips[0] as MediaClip;
    expect(sourceTimeAt(head, 9)).toBe(3);
    expect(at(r2.project, 0)).toContainEqual({ track: 'main', asset: 'a', src: 3 });
  });
});
