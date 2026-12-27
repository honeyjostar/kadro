import { describe, expect, it } from 'vitest';
import { openingPlan } from '../../src/shared/shortOpenings';
import { prepareMoments, shortProject, type ShortMoment } from '../../src/shared/shorts';
import { BLOG_STYLES, captionWords } from '../../src/shared/blogCaptions';
import { mainTrack } from '../../src/shared/timeline';
import type { MediaAsset, MediaClip, Word } from '../../src/shared/types';

const asset: MediaAsset = {
  id: 'a', kind: 'video', path: '/test/stream.mp4', previewPath: '/test/stream.mp4', name: 'stream.mp4', duration: 70, width: 1920, height: 1080,
  fps: 30, hasVideo: true, hasAudio: true, size: 1, rotation: 0, proxy: 'none',
};
function speech(lines: string[], offset = 0): Word[] {
  return lines.flatMap((line, i) => line.split(' ').map((text, j) => {
    const start = offset + 4 * i + j * 0.4;
    return { text, start, end: start + 0.36 };
  }));
}
const lines = [
  'Почему пропал звук на записи?',
  'Вот что я заметил.',
  'Микрофон был включён всю ночь.',
  'Вау какая мощная у нас система!',
  'Решение заняло всего 5 минут.',
  'Открой папку с проектами.',
  'Развязка оказалась совершенно неожиданной!',
];

describe('три начала с общим финалом', () => {
  it('показывает исходник и два настоящих входа, не пересчитывает звук, сохраняет все последующие слова', () => {
    let calls = 0;
    const words = speech(lines);
    const pick = prepareMoments(words, { min: 12, max: 30, count: 1, topic: 'развязка', loud: () => { calls++; return 1; } });
    const [source] = pick('qa');
    const before = calls;
    const { options } = openingPlan(pick, source, [source], false);
    expect(options.map((o) => o.letter)).toEqual(['A', 'B', 'C']);
    expect(options[0].moment.start).toBe(0);
    expect(options[0].moment.title).toBe(lines[0].toUpperCase());
    expect(new Set(options.map((o) => o.moment.start)).size).toBe(3);
    for (const o of options) {
      expect(o.moment.start).not.toBe(4); // «Вот…» — середина мысли
      expect(o.moment.end).toBe(source.end);
      expect(o.moment.words).toEqual(words.filter((w) => w.start >= o.moment.start));
      const saved = openingPlan(pick, source, [source], false, { start: o.moment.start }).current;
      const p = shortProject(asset, saved.moment, 1, BLOG_STYLES[0], { tight: false });
      const clip = mainTrack(p).clips[0] as MediaClip;
      expect(clip.in).toBeCloseTo(Math.max(0, o.moment.start - 0.25));
      expect(clip.out).toBeCloseTo(source.end + 0.25);
      expect(captionWords(p).map((w) => w.text)).toEqual(o.moment.words.map((w) => w.text));
    }
    expect(calls).toBe(before);
  });

  it('учитывает паузы и блокирует вариант, который вынес бы развязку в первые секунды', () => {
    const pick = prepareMoments(speech(lines), { min: 12, max: 30, count: 1, topic: 'развязка' });
    const [source] = pick('qa');
    const original = openingPlan(pick, source, [source], true);
    expect(original.boundaries.map((f) => f.start)).not.toContain(8);
    expect(original.boundaries.map((f) => f.start)).toContain(12);
    const alt = original.options[1];
    const guarded = openingPlan(pick, source, [source], true, { start: alt.moment.start, reveal: 12 });
    expect(guarded.reveal).toBe(12);
    expect(guarded.options[1].allowed).toBe(false);
    expect(guarded.current.letter).toBe('A');
    for (const style of BLOG_STYLES) {
      const project = shortProject(asset, guarded.current.moment, 1, style);
      const texts = project.tracks.flatMap((t) => t.clips).filter((c) => c.type === 'text');
      const reveal = texts.find((c) => /вау/i.test(c.text));
      expect(reveal?.start).toBeGreaterThan(5);
      expect(texts.filter((c) => c.role !== 'caption').map((c) => c.text)).toEqual([lines[0].toUpperCase()]);
    }
  });

  it('не перекрывает соседей и не выходит за диапазон времени, даже после смены списка', () => {
    const words = speech(lines, 20);
    const pick = prepareMoments(words, { min: 12, max: 30, count: 1, from: 20, to: 49, topic: 'развязка' });
    const [source] = pick('qa');
    const later = pick.openings(source, [source])[1];
    const prior = { ...source, start: 5, end: later.start - 1 } as ShortMoment;
    const withPrior = openingPlan(pick, later, [later, prior], false, { start: source.start });
    expect(withPrior.current.moment.start).toBe(later.start);
    expect(withPrior.options.every((o) => o.moment.start >= prior.end + 1)).toBe(true);
    expect(withPrior.options.every((o) => o.moment.start >= 20 && o.moment.end <= 49)).toBe(true);
  });

  it('не укорачивает длинную цитату перед отрицанием и не создаёт лишний заголовок', () => {
    const ws = speech(['Сначала предполагалось сократить расходы однако решение ещё не принято.']);
    const pick = prepareMoments(ws, { min: 1, max: 5, count: 1 });
    const [source] = pick('auto');
    const plan = openingPlan(pick, source, [source], true);
    expect(plan.options).toHaveLength(1);
    expect(plan.boundaries).toEqual([]);
    expect(plan.current.quote).toContain('не принято');
    expect(plan.current.moment.title).toBe('');
    const p = shortProject(asset, plan.current.moment, 1);
    expect(p.tracks.flatMap((t) => t.clips).some((c) => c.type === 'text' && c.role !== 'caption')).toBe(false);
    expect(captionWords(p).map((w) => w.text)).toEqual(ws.map((w) => w.text));
  });
});
