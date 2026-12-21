import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { applyMeaning, faceFocus, faceValue, frameMeaning, interestOf, meaningRate, yoloFaces, yoloFaceShare, type ClipPrompts } from '../../src/shared/meaning';
import type { Highlights } from '../../src/shared/autoEdit';

describe('что в кадре (CLIP)', () => {
  const p: ClipPrompts = { model: 't', scale: 100, pos: ['экшен'], neg: ['титры'], vec: [[1, 0, 0], [0, 1, 0]] };
  it('кадр ближе к «интересному» описанию — интересность к 1, к «мусору» — к 0; длина вектора не важна', () => {
    expect(interestOf([5, 0.1, 0], p)).toBeGreaterThan(0.99);
    expect(interestOf([0.1, 3, 0], p)).toBeLessThan(0.01);
    expect(interestOf([1, 1, 0], p)).toBeCloseTo(0.5, 2);
  });
  it('титры и логотипы — оценка вниз, обычные кадры — как были; всё «скучное» видео целиком не проседает', () => {
    const hl: Highlights = { step: 0.5, score: Array(40).fill(0.8), cuts: [] };
    // 20 с: 0–5 с титры (0.02), дальше обычное видео (0.4)
    const m = { step: 1, v: Array.from({ length: 20 }, (_, i) => (i < 5 ? 0.02 : 0.4)) };
    const r = applyMeaning(hl, m);
    expect(r.score[2]).toBeLessThan(0.45);
    expect(r.score[30]).toBe(0.8);
    expect(r.cuts).toBe(hl.cuts);
    // мультфильм или запись экрана: модель везде «не уверена» (0.05) — оценки не трогаем
    expect(applyMeaning(hl, { step: 1, v: Array(20).fill(0.05) }).score.every((s) => s > 0.75)).toBe(true);
    expect(applyMeaning(hl, null)).toBe(hl);
  });
  it('частота кадров для модели: короткое видео чаще, серия на 20 минут — раз в 4 с, слабый ПК — вдвое реже', () => {
    expect(meaningRate(60)).toBe(1);
    expect(meaningRate(1380)).toBe(0.25);
    expect(meaningRate(300, true)).toBe(0.25);
  });
  it('готовые описания: интересные и мусор, векторы 512 чисел единичной длины', () => {
    const j = JSON.parse(fs.readFileSync(path.join(__dirname, '../../resources/models/clip_prompts.json'), 'utf8')) as ClipPrompts;
    expect(j.vec).toHaveLength(j.pos.length + j.neg.length);
    expect(j.neg).toContain('white text credits on a dark background');
    for (const v of j.vec) { expect(v).toHaveLength(512); expect(Math.hypot(...v)).toBeCloseTo(1, 3); }
  });
  it('встроенные описания попадают в свою тему, у титров и логотипов все три оценки низкие', () => {
    const j = JSON.parse(fs.readFileSync(path.join(__dirname, '../../resources/models/clip_prompts.json'), 'utf8')) as ClipPrompts;
    const themes = ['action', 'people', 'people', 'action', 'scenic', 'people', 'action', 'action', 'people'] as const;
    expect(j.pos).toHaveLength(themes.length);
    for (const [i, vec] of j.vec.entries()) {
      const m = frameMeaning(vec, j);
      expect(m.action + m.people + m.scenic).toBeCloseTo(m.v, 2);
      if (i < themes.length) expect(m[themes[i]]).toBeGreaterThan(0.99);
      else expect(m.v).toBeLessThan(0.01);
    }
  });
  it('количество похожих описаний в теме не даёт ей преимущества', () => {
    const prompts = {
      model: 'test', scale: 100, neg: [],
      pos: ['a beautiful cinematic shot', 'a fight scene', 'a person laughing', 'an action scene with fast movement'],
      vec: [[1], [1], [1], [1]],
    };
    expect(frameMeaning([1], prompts)).toEqual({ v: 1, action: 0.333, people: 0.333, scenic: 0.333 });
  });
  it('координаты лица нормируются по видимой части кадра, без чёрных полей', () => {
    const person = { x: 480, y: 90, w: 70, h: 70, score: 0.8 };
    const pad = { x: 500, y: 500, w: 200, h: 200, score: 0.9 };
    expect(faceFocus([pad, person], 640, 360)).toEqual({ face: faceValue(70 / 360), cx: 0.75, cy: 0.25 });
    const anime = yoloFaces([90, 480, 120, 120, 0.9], 1, 0.35);
    expect(faceFocus([pad, ...anime], 360, 640)).toEqual({ face: 1, cx: 0.25, cy: 0.75 });
    expect(faceFocus([pad, ...anime], 640, 360)).toEqual({ face: 0, cx: 0.5, cy: 0.5 });
    const weak = yoloFaces([140, 180, 160, 160, 0.1], 1, 0.35);
    expect(faceFocus([person, ...weak], 640, 360).cx).toBe(0.75);
    expect(faceFocus([person, ...yoloFaces([180, 90, 120, 120, 0.8], 1, 0.35)], 640, 360).cx).toBeCloseTo(180 / 640);
  });
  it('офлайн без CLIP детектор сохраняет координаты, отсутствие лиц не меняет исходный рейтинг', () => {
    const hl: Highlights = { step: 0.5, score: [0.7, 0.9, 0.2, 0.6], cuts: [] };
    const m = { step: 1, v: [0.5, 0.5], face: [0, 0], cx: [0.5, 0.5], cy: [0.5, 0.5] };
    const out = applyMeaning(hl, m);
    expect(out.score).toEqual(hl.score);
    expect(out.meaning).toBe(m);
    expect(out.meaning?.action).toBeUndefined();
    expect(hl.meaning).toBeUndefined();
  });
  it('лица: самое крупное уверенное из выхода YOLO, общий план — 0, крупный план — 1; кадры с героем — выше кадров без него', () => {
    // 3 находки: мелкая уверенная, крупная неуверенная, средняя уверенная; картинка 640×360 в квадрате 640
    const n = 3;
    const out = new Float32Array(5 * n);
    const put = (i: number, w: number, h: number, c: number) => { out[2 * n + i] = w; out[3 * n + i] = h; out[4 * n + i] = c; };
    put(0, 20, 20, 0.9); put(1, 300, 300, 0.1); put(2, 120, 120, 0.8);
    expect(yoloFaceShare(out, n, 360, 0.35)).toBeCloseTo(120 / 360, 5);
    expect(yoloFaceShare(out, n, 360, 0.95)).toBe(0);
    expect(faceValue(0.03)).toBe(0);
    expect(faceValue(0.4)).toBe(1);
    const hl: Highlights = { step: 1, score: [1, 1, 1], cuts: [] };
    // чёткие кадры у потолка оценки: кадр с крупным лицом остаётся выше кадров без лица
    const r = applyMeaning(hl, { step: 1, v: [0.4, 0.4, 0.4], face: [0, 1, 0.5] });
    expect(r.score[1]).toBe(1);
    expect(r.score[0]).toBeCloseTo(0.82, 2);
    expect(r.score[2]).toBeGreaterThan(r.score[0]);
    // в видео нет крупных лиц — оценки не трогаем
    expect(applyMeaning(hl, { step: 1, v: [0.4, 0.4, 0.4], face: [0, 0.1, 0] }).score).toEqual([1, 1, 1]);
  });
});
