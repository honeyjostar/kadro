// Нарезка в шортсы: поиск лучших моментов по речи и сборка вертикального проекта.
import { describe, expect, it } from 'vitest';
import { findMoments, learnTaste, loudnessFrom, NO_TASTE, phrasesOf, prepareMoments, shortProject, SHORT_FEATURES, TASTE_MAX, titleOf, whyOf } from '../../src/shared/shorts';
import { BLOG_STYLES } from '../../src/shared/blogCaptions';
import { mainTrack } from '../../src/shared/timeline';
import type { MediaAsset, MediaClip, TextClip, Word } from '../../src/shared/types';

/** Речь: фразы с заданным темпом (слов в секунду) и паузами между ними. */
function speech(parts: { at: number; text: string; wps?: number }[]): Word[] {
  const out: Word[] = [];
  for (const p of parts) {
    const step = 1 / (p.wps ?? 2.5);
    p.text.split(' ').forEach((w, i) => out.push({ text: w, start: p.at + i * step, end: p.at + i * step + step * 0.85 }));
  }
  return out;
}
const boring = (at: number, n = 6) => Array.from({ length: n }, (_, i) => ({ at: at + i * 6, text: 'ну вот так мы тут сидим.', wps: 1.1 }));

describe('фразы', () => {
  it('граница — пауза или знак конца предложения', () => {
    const ph = phrasesOf(speech([{ at: 0, text: 'Привет всем. Сегодня важный день' }, { at: 5, text: 'начнём' }]));
    expect(ph.map((p) => p.text)).toEqual(['Привет всем.', 'Сегодня важный день', 'начнём']);
    expect(ph[0].ends).toBe(true);
    expect(ph[1].ends).toBe(true); // пауза больше 0,8 с
  });
  it('заголовок — заглавными, до 40 знаков, без хвостовой запятой', () => {
    expect(titleOf('Почему никто не говорит про это,')).toBe('ПОЧЕМУ НИКТО НЕ ГОВОРИТ ПРО ЭТО');
    expect(titleOf('один два три четыре пять шесть семь восемь девять десять').length).toBeLessThanOrEqual(40);
  });
});

describe('лучшие моменты', () => {
  const good = [
    { at: 120, text: 'Почему никто не говорит что монтаж занимает 5 минут?' },
    { at: 124, text: 'Я покажу секрет который сэкономил мне 100 часов!' },
    { at: 128, text: 'Это реально работает и это просто огонь!' },
    { at: 132, text: 'Смотри как это делается за три шага.' },
    { at: 136, text: 'Первый шаг кидаешь клипы в программу.' },
    { at: 140, text: 'Второй шаг выбираешь музыку и стиль.' },
    { at: 144, text: 'Третий шаг жмёшь собрать и всё готово!' },
  ];
  const words = speech([...boring(0, 18), ...good, ...boring(160, 18)]);

  it('крючок, плотная речь и эмоции — выше скучного куска', () => {
    const ms = findMoments(words, { min: 15, max: 35, count: 3 });
    expect(ms.length).toBeGreaterThan(0);
    const best = ms[0];
    expect(best.start).toBeGreaterThanOrEqual(119.9);
    expect(best.start).toBeLessThan(121);
    expect(best.hook.startsWith('Почему никто')).toBe(true);
    expect(best.reasons).toContain('question');
    // заканчивается развязкой: плотная речь или эмоции
    expect(best.reasons.some((r) => r === 'dense' || r === 'emotion')).toBe(true);
    expect(best.title).toBe(titleOf(best.hook));
  });
  it('длина в заданных пределах, моменты не пересекаются', () => {
    for (const len of [{ min: 15, max: 35 }, { min: 30, max: 60 }]) {
      const ms = findMoments(words, { ...len, count: 5 });
      for (const m of ms) {
        expect(m.end - m.start).toBeGreaterThanOrEqual(len.min);
        expect(m.end - m.start).toBeLessThanOrEqual(len.max);
      }
      for (const a of ms) for (const b of ms) if (a !== b) expect(a.end <= b.start || b.end <= a.start).toBe(true);
    }
  });
  it('не начинает посреди фразы', () => {
    const ms = findMoments(words, { min: 15, max: 35, count: 5 });
    const ph = phrasesOf(words);
    for (const m of ms) expect(ph.some((p) => Math.abs(p.start - m.start) < 1e-6)).toBe(true);
  });
  it('громкость поднимает момент', () => {
    const flat = speech(boring(0, 40));
    const peaks = Array.from({ length: 240 }, (_, i) => (i >= 120 && i < 150 ? 0.9 : 0.3)); // 240 с, громко на 120–150 с
    const loud = loudnessFrom(peaks, 240)!;
    expect(loud(120, 150)).toBeGreaterThan(2);
    const ms = findMoments(flat, { min: 15, max: 35, count: 1, loud });
    expect(ms[0].start).toBeGreaterThanOrEqual(100);
    expect(ms[0].reasons).toContain('loud');
    expect(loudnessFrom([], 10)).toBeUndefined();
  });
  it('без речи — пусто', () => {
    expect(findMoments([], { min: 15, max: 35, count: 3 })).toEqual([]);
  });
});

describe('проект шортса', () => {
  const asset: MediaAsset = {
    id: 'a1', kind: 'video', path: '/v/stream.mp4', previewPath: '/v/stream.mp4', name: 'stream.mp4', duration: 3600, width: 1920, height: 1080,
    fps: 30, hasVideo: true, hasAudio: true, size: 1, rotation: 0, proxy: 'none',
  };
  it('запас по краям не захватывает соседние слова даже без пауз', () => {
    const ws = speech([{ at: 2, text: 'Предыдущий сюжет. Что делать дальше? Просто сохрани этот файл. Следующий сюжет.' }]);
    const m = findMoments(ws, { min: 2.7, max: 3, count: 1, goal: 'qa' })[0];
    expect(m.reasons).toContain('answer');
    const clip = mainTrack(shortProject(asset, m, 1)).clips[0] as MediaClip;
    expect(clip.in).toBeCloseTo(ws[1].end, 3);
    expect(clip.out).toBeCloseTo(ws[9].start, 3);
  });
  it('9:16, кусок видео на весь кадр, субтитры от начала куска, крючок сверху', () => {
    const words = speech([{ at: 600, text: 'Почему никто не говорит про это? Сейчас расскажу всё по порядку!' }]);
    const m = findMoments(words, { min: 3, max: 35, count: 1 })[0];
    const p = shortProject(asset, m, 2, BLOG_STYLES[1]);
    expect(p.name.startsWith('Шортс 2 — Почему никто')).toBe(true);
    expect(p.settings.aspect).toBe('9:16');
    const main = mainTrack(p).clips[0] as MediaClip;
    expect(main.in).toBeCloseTo(m.start - 0.25, 3);
    expect(main.out).toBeCloseTo(m.end + 0.25, 3);
    expect(main.fit).toBe('cover');
    const texts = p.tracks.flatMap((t) => t.clips).filter((c): c is TextClip => c.type === 'text');
    const caps = texts.filter((c) => c.role === 'caption');
    expect(caps.length).toBeGreaterThan(1);
    expect(Math.abs(caps[0].start - 0.25)).toBeLessThan(0.1);
    expect(caps[0].style.font).toBe(BLOG_STYLES[1].style.font);
    const title = texts.find((c) => c.role !== 'caption')!;
    expect(title.text).toBe(m.title);
    expect(title.y).toBe(0.2);
    expect(title.start).toBe(0);
  });
});

describe('цели нарезки и цельность реплик', () => {
  const ws = speech([
    { at: 0, text: 'Почему в кадре темно? Камере нужно больше света от окна.' },
    { at: 20, text: 'Сначала выбери дорожку для музыки. Затем нажми на кнопку записи.' },
    { at: 40, text: 'Вау это просто невероятно! Я вообще не ожидал такого поворота!' },
    { at: 60, text: 'Почему тогда такие настройки вообще есть в меню этой камеры?' },
  ]);
  it('переставляет варианты по цели без пересчёта звука, показывает причину, при смене цели помнит фрагмент', () => {
    let runs = 0;
    const pick = prepareMoments(ws, { min: 3, max: 6, count: 2, loud: () => { runs++; return 1; } });
    const analyzed = runs;
    expect(analyzed).toBeGreaterThan(0);
    const qa = pick('qa')[0];
    expect(qa.start).toBe(0);
    expect(whyOf(qa)).toContain('пояснение');
    expect(qa.words.at(-1)?.text).toBe('окна.');
    expect(pick('tips')[0].start).toBe(20);
    expect(whyOf(pick('tips')[0])).toContain('пошаговые');
    expect(pick('emotion')[0].start).toBe(40);
    expect(pick('qa')[0]).toBe(qa);
    expect(runs).toBe(analyzed);
  });
  it('тема и диапазон важнее цели, вопрос без ответа не помечается как пара', () => {
    const m = findMoments(ws, { min: 3, max: 6, count: 3, goal: 'qa', topic: 'настройки', from: 15 });
    expect(m).toHaveLength(1);
    expect(m[0].start).toBe(60);
    expect(m[0].reasons).toContain('question');
    expect(m[0].reasons).not.toContain('answer');
  });
  it('заканчивает перед следующим вопросом и распознаёт знаки перед кавычкой', () => {
    const words = speech([{ at: 0, text: '«How does this work?» Each clip starts on the beat. What about lighting?' }]);
    const m = findMoments(words, { min: 3, max: 6, count: 1, goal: 'qa' })[0];
    expect(m.reasons).toContain('answer');
    expect(m.words.at(-1)?.text).toBe('beat.');
  });
  it('замечает объяснение без пунктуации и не принимает одну команду за последовательность шагов', () => {
    const words = speech([{ at: 0, text: 'почему фон получается темным потому что свет падает только на лицо' },
      { at: 20, text: 'Для начала сначала нажми на большую кнопку в середине экрана.' }]);
    const [qa, one] = findMoments(words, { min: 3, max: 6, count: 2, goal: 'qa' });
    expect(qa.reasons).toContain('answer');
    expect(one.reasons).not.toContain('steps');
  });
  it('из двух похожих дублей оставляет более выразительный, но сохраняет изменившуюся цифру', () => {
    const take = 'Открой окно настроек проекта и установи частоту кадров 25 затем сохрани изменения и проверь плавность движения';
    const words = speech([
      { at: 0, text: take + '.' },
      { at: 20, text: take.replace('и установи', 'и сразу установи') + '!' },
      { at: 40, text: take.replace('25', '60') + '.' },
    ]);
    const ms = findMoments(words, { min: 5, max: 8, count: 3, loud: (a) => a === 20 ? 1.5 : 1 });
    expect(ms.map((m) => m.start)).toEqual([20, 40]);
  });
  it('не возвращает повторный дубль со сдвигом на несколько фраз', () => {
    const text = 'Почему никто не говорит как сделать красивую фотографию? Сначала проверь линзы камеры и вытри их салфеткой. Потом найди хороший свет рядом с окном. Выбери необычный ракурс для своей фотосессии. Попроси модель встать рядом с креслом. Отойди немного назад чтобы показать интерьер. Проверь что тени действительно достаточно светлые. Вот и всё теперь снимаем итоговый портрет!';
    const words = speech([{ at: 0, text }, { at: 100, text }]);
    expect(findMoments(words, { min: 15, max: 35, count: 3 })).toHaveLength(1);
  });
  it('не склеивает разные темы через длинную тишину ради попадания в длину', () => {
    expect(findMoments(ws, { min: 15, max: 30, count: 3 })).toEqual([]);
  });
  it('для сплошной речи без пунктуации находит внутреннюю паузу и сохраняет слова целиком', () => {
    const words = speech([
      { at: 0, text: 'монтаж видео начинается с выбора материала '.repeat(9).trim() },
      { at: 22, text: 'затем переходим к следующему этапу работы '.repeat(9).trim() },
    ]);
    expect(phrasesOf(words)).toHaveLength(1);
    const m = findMoments(words, { min: 15, max: 35, count: 1 })[0];
    expect(m.end - m.start).toBeCloseTo(21.54, 2);
    expect(m.words).toHaveLength(54);
    expect([0, 22]).toContain(m.start);
  });
});

describe('без лимитов и с объяснением', () => {
  it('«все хорошие»: больше 8, но скучные куски не попадают; у каждого — «почему» словами', async () => {
    const { ALL_SHORTS, whyOf } = await import('../../src/shared/shorts');
    // 12 сильных кусков по 40 с через скучные вставки
    const parts: { at: number; text: string; wps?: number }[] = [];
    for (let k = 0; k < 12; k++) {
      const at = k * 80;
      parts.push(
        { at, text: `Почему ${k + 2} минуты монтажа экономят 100 часов?` },
        { at: at + 4, text: 'Я покажу секрет который реально работает!' },
        { at: at + 8, text: 'Это просто огонь и это очень быстро!' },
        { at: at + 12, text: 'Смотри как это делается за три шага.' },
        { at: at + 16, text: 'Кидаешь клипы выбираешь стиль и жмёшь собрать!' },
        ...boring(at + 22, 9),
      );
    }
    const words = speech(parts);
    const all = findMoments(words, { min: 15, max: 35, count: ALL_SHORTS });
    expect(all.length).toBeGreaterThan(8);
    expect(all.length).toBeLessThanOrEqual(14);
    // скучные куски не попали
    expect(all.every((m) => m.reasons.length > 0)).toBe(true);
    const why = whyOf(all[0]);
    expect(why).toContain('начинается с вопроса');
    expect(all.every((m) => whyOf(m).length > 5)).toBe(true);
    const fake = { start: 0, end: 20, score: 1, hook: '', title: '', words: [], reasons: ['dense', 'loud'] as ('dense' | 'loud')[], wps: 2.64, loud: 1.32 };
    expect(whyOf(fake)).toBe('плотная речь — 2,6 слова в секунду, громче обычного на 32%');
  });
});

describe('нарезка: паразиты, развязка, вкус человека', () => {
  // фраза из слов с равным темпом: 2,5 слова в секунду
  const say = (t0: number, text: string, wps = 2.5): Word[] => text.split(' ').map((w, i) => ({ text: w, start: t0 + i / wps, end: t0 + i / wps + 0.3 }));
  const clean = 'Сегодня покажу как монтировать ролики быстро и без лишних денег на программы для монтажа.';
  const vague = 'Ну типа короче э монтировать ну ролики типа быстро э короче ну без денег типа э вот.';
  it('слова-паразиты опускают момент ниже такого же чистого', () => {
    const words = [...say(0, (clean + ' ').repeat(4).trim()), ...say(100, (vague + ' ').repeat(4).trim())];
    const ms = findMoments(words, { min: 15, max: 35, count: 2 });
    expect(ms[0].start).toBeLessThan(50);
    expect(ms[0].f![SHORT_FEATURES.indexOf('filler')]).toBe(0);
    expect(ms[1].f![SHORT_FEATURES.indexOf('filler')]).toBeGreaterThan(0.3);
  });
  it('концовка с развязкой (восклицание, эмоция) — выше, чем обрыв на ровном месте', () => {
    const flat = (clean + ' ').repeat(4).trim();
    const punch = (clean + ' ').repeat(3).trim() + ' И это реально работает, вообще невероятно!';
    const words = [...say(0, flat), ...say(100, punch)];
    const ms = findMoments(words, { min: 15, max: 35, count: 2 });
    expect(ms[0].start).toBeGreaterThanOrEqual(100);
    expect(ms[0].f![SHORT_FEATURES.indexOf('payoff')]).toBeGreaterThan(0);
  });
  it('вкус: человек снимает галку с моментов без цифр — в следующий раз моменты с цифрами выше', () => {
    const f = (numbers: number, density: number) => SHORT_FEATURES.map((k) => (k === 'numbers' ? numbers : k === 'density' ? density : 0));
    const offered = [0, 1, 2, 3].map((i) => ({ start: i * 40, end: i * 40 + 20, score: 1, hook: '', title: '', reasons: [], words: [], f: f(i % 2 ? 1 : 0, i % 2 ? 0.4 : 0.9) }));
    let t = NO_TASTE;
    for (let k = 0; k < 6; k++) t = learnTaste(t, offered, new Set([1, 3]));
    expect(t.n).toBe(6);
    expect(t.w[SHORT_FEATURES.indexOf('numbers')]).toBeGreaterThan(0.3);
    expect(t.w[SHORT_FEATURES.indexOf('density')]).toBeLessThan(0);
    for (const x of t.w) expect(Math.abs(x)).toBeLessThanOrEqual(TASTE_MAX);
    // всё выбрано — сигнала нет
    expect(learnTaste(t, offered, new Set([0, 1, 2, 3]))).toBe(t);
    // с поправками момент с цифрами обгоняет плотный без цифр
    const num = 'Мы долго проверяли разные варианты и вышло так: в 2025 году 3 из 5 роликов набрали 100 тысяч, а 2 по 500 тысяч.';
    const words = [...say(0, (clean + ' ').repeat(4).trim(), 2.8), ...say(100, (num + ' ').repeat(4).trim(), 1.6)];
    const plain = findMoments(words, { min: 15, max: 35, count: 1 })[0];
    const tuned = findMoments(words, { min: 15, max: 35, count: 1, taste: t.w })[0];
    expect(plain.start).toBeLessThan(50);
    expect(tuned.start).toBeGreaterThanOrEqual(100);
  });
});


describe('настройки нарезки: о чём, где, плотно', () => {
  const say = (t0: number, text: string, wps = 2.5): Word[] => text.split(' ').map((w, i) => ({ text: w, start: t0 + i / wps, end: t0 + i / wps + 0.3 }));
  const story = (t0: number, s: string) => say(t0, `Почему никто не говорит про ${s}? Я покажу секрет который реально работает! Смотри как это делается за три шага. Первый шаг очень простой и быстрый. Второй шаг ещё проще и это просто огонь! Третий шаг жмёшь собрать и всё готово за минуту!`);
  const words = [...story(0, 'монтаж роликов'), ...story(100, 'деньги на ютубе и о том где их брать'), ...say(130, 'И о деньгах скажу ещё: в деньгах не главное.'), ...story(300, 'музыку в шортсах')];

  it('тема: только моменты про неё, в любой форме слова; «почему» называет тему', async () => {
    const { whyOf, stemOf } = await import('../../src/shared/shorts');
    expect(stemOf('деньгах')).toBe(stemOf('деньгами').slice(0, stemOf('деньгах').length));
    const ms = findMoments(words, { min: 15, max: 35, count: 5, topic: 'деньги' });
    expect(ms.length).toBeGreaterThan(0);
    for (const m of ms) { expect(m.topic).toEqual(['деньги']); expect(m.start).toBeGreaterThanOrEqual(99); expect(m.start).toBeLessThan(150); }
    expect(ms[0].reasons).toContain('topic');
    expect(whyOf(ms[0]).startsWith('про «деньги»')).toBe(true);
    // тема из двух слов — оба должны встретиться
    expect(findMoments(words, { min: 15, max: 35, count: 5, topic: 'деньги ютуб' }).every((m) => m.topic)).toBe(true);
  });

  it('про тему ничего нет — лучшие моменты из всех, без пометки темы', () => {
    const ms = findMoments(words, { min: 15, max: 35, count: 3, topic: 'кошки, Сербия' });
    expect(ms.length).toBeGreaterThan(1);
    expect(ms.every((m) => !m.topic)).toBe(true);
  });

  it('где искать: моменты только внутри куска', () => {
    const ms = findMoments(words, { min: 15, max: 35, count: 5, from: 200 });
    expect(ms.length).toBeGreaterThan(0);
    expect(ms.every((m) => m.start >= 200)).toBe(true);
    const early = findMoments(words, { min: 15, max: 35, count: 5, to: 60 });
    expect(early.every((m) => m.end <= 60)).toBe(true);
  });

  it('паузы длиннее полсекунды и «э-э» вырезаются, от паузы остаётся чуть-чуть; начало и конец не трогаем', async () => {
    const { tightCuts } = await import('../../src/shared/shorts');
    const ws = [
      { text: 'э', start: 0.2, end: 0.5 }, // в начале — не режем
      { text: 'Сегодня', start: 0.6, end: 1.0 }, { text: 'покажу', start: 1.05, end: 1.4 },
      { text: 'э-э', start: 1.6, end: 2.1 },
      { text: 'монтаж', start: 2.3, end: 2.7 },
      { text: 'быстро', start: 4.2, end: 4.6 }, // пауза 1,5 с
      { text: 'вот', start: 4.7, end: 4.9 }, // короткая — не трогаем
    ];
    const cuts = tightCuts(ws);
    expect(cuts).toHaveLength(2);
    // «э-э» с паузами вокруг: от «покажу» + 0,12 до «монтаж» − 0,1
    expect(cuts[0][0]).toBeCloseTo(1.52, 2);
    expect(cuts[0][1]).toBeCloseTo(2.2, 2);
    // долгая пауза: остаётся 0,15 + 0,12 с
    expect(cuts[1][0]).toBeCloseTo(2.85, 2);
    expect(cuts[1][1]).toBeCloseTo(4.08, 2);
    expect(tightCuts([{ text: 'один', start: 0, end: 0.4 }, { text: 'два', start: 0.6, end: 1 }])).toEqual([]);
  });

  it('шортс собирается плотным: куски видео подряд, субтитры за ними; без заголовка — по желанию', () => {
    const asset = { id: 'a1', kind: 'video', path: '/v/stream.mp4', previewPath: '/v/stream.mp4', name: 'stream.mp4', duration: 3600, width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 1, rotation: 0, proxy: 'none' } as MediaAsset;
    const ws = [...say(600, 'Почему никто не говорит про это?'), ...say(604, 'Сейчас расскажу всё по порядку!'), ...say(611, 'И это реально работает!')];
    const m = findMoments(ws, { min: 12, max: 35, count: 1 })[0];
    expect(m.words.map((w) => w.text).join(' ')).toContain('работает');
    const loose = shortProject(asset, m, 1, BLOG_STYLES[0], { tight: false });
    const tight = shortProject(asset, m, 1, BLOG_STYLES[0]);
    const len = (p: typeof tight) => mainTrack(p).clips.reduce((s, c) => s + (c.type === 'media' ? c.out - c.in : 0), 0);
    expect(mainTrack(loose).clips).toHaveLength(1);
    expect(mainTrack(tight).clips.length).toBeGreaterThan(1);
    expect(len(loose) - len(tight)).toBeGreaterThan(3);
    // куски — подряд, без дыр
    const cs = mainTrack(tight).clips;
    for (let i = 1; i < cs.length; i++) expect(cs[i].start).toBeCloseTo(cs[i - 1].start + (cs[i - 1].type === 'media' ? (cs[i - 1] as MediaClip).out - (cs[i - 1] as MediaClip).in : 0), 2);
    // последнее слово субтитров — до конца видео
    const caps = tight.tracks.flatMap((t) => t.clips).filter((c): c is TextClip => c.type === 'text' && c.role === 'caption');
    const lastEnd = Math.max(...caps.map((c) => c.start + c.duration));
    expect(lastEnd).toBeLessThanOrEqual(len(tight) + 0.05);
    expect(caps.map((c) => c.text).join(' ')).toContain('работает');
    const noTitle = shortProject(asset, m, 1, BLOG_STYLES[0], { title: false });
    expect(noTitle.tracks.flatMap((t) => t.clips).some((c) => c.type === 'text' && c.role !== 'caption')).toBe(false);
  });
});
