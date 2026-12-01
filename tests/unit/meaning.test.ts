import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { applyMeaning, interestOf, meaningRate, type ClipPrompts } from '../../src/shared/meaning';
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
});
