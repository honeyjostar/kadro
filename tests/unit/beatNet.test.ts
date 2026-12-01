import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { BN_FPS, BN_SR, chunkStarts, logMel, monoMean, refineGrid } from '../../src/shared/beatNet';

const fb = (() => { const b = fs.readFileSync(path.join(__dirname, '../../resources/models/beat_this_mel_fb.bin')); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); })();

describe('нейросеть ритма: подготовка', () => {
  it('стерео → моно средним; мел-фильтры [513 × 128]', () => {
    expect(Array.from(monoMean(new Float32Array([1, 0, 0.5, 0.5]), 2))).toEqual([0.5, 0.5]);
    expect(fb.length).toBe(513 * 128);
  });
  it('спектрограмма: 50 кадров в секунду, 128 полос; тон 440 Гц — в своей полосе, тишина — нули', () => {
    const x = new Float32Array(BN_SR * 2).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / BN_SR));
    const { data, frames } = logMel(x, fb);
    expect(frames).toBe(Math.floor(x.length / 441) + 1);
    const row = data.subarray(50 * 128, 51 * 128);
    const peak = row.indexOf(Math.max(...row));
    // полоса с наибольшей энергией: её центр у 440 Гц (мел-фильтр с наибольшим весом на бине 440 Гц)
    const bin = Math.round((440 * 1024) / BN_SR);
    const fbPeak = Array.from({ length: 128 }, (_, b) => fb[bin * 128 + b]).reduce((bi, v, b, a) => (v > a[bi] ? b : bi), 0);
    expect(Math.abs(peak - fbPeak)).toBeLessThanOrEqual(1);
    expect(logMel(new Float32Array(BN_SR), fb).data.every((v) => v === 0)).toBe(true);
  });
  it('окна по 300 кадров с полями 6: покрывают всю песню, последнее — вплотную к концу', () => {
    const s = chunkStarts(1000);
    expect(s[0]).toBe(-6);
    expect(s[1] - s[0]).toBe(288);
    expect(s[s.length - 1] + 300).toBe(1006);
    expect(chunkStarts(100)).toEqual([-6]);
  });
});

describe('нейросеть ритма: поправка нашей сетки', () => {
  // наша сетка: 120 BPM от 0.25 с; нейросеть слышит доли на 0.25 с позже (на «и»), а начало такта — на второй доле
  const beats = Array.from({ length: 40 }, (_, i) => 0.25 + i * 0.5);
  const T = 25 * BN_FPS;
  const logits = (at: (i: number) => boolean) => { const x = new Float32Array(T).fill(-6); for (let i = 0; i < 40; i++) if (at(i)) { const f = Math.round((0.5 + i * 0.5) * BN_FPS); for (let k = -1; k <= 1; k++) x[f + k] = k ? 2 : 6; } return x; };
  it('сетка сдвигается туда, где нейросеть уверена, и такт — по сильным долям', () => {
    const r = refineGrid(beats, logits(() => true), logits((i) => i % 4 === 1), 0);
    expect(r.shift).toBeCloseTo(0.25, 2);
    expect(r.beats[0]).toBeCloseTo(0.5, 3);
    expect(r.phase).toBe(1);
    expect(r.confident).toBe(true);
  });
  it('нейросеть ничего не слышит (тихо, речь) — всё как было', () => {
    const flat = new Float32Array(T).fill(-6);
    const r = refineGrid(beats, flat, flat, 2);
    expect(r.shift).toBe(0);
    expect(r.beats).toBe(beats);
    expect(r.phase).toBe(2);
    expect(r.confident).toBe(false);
  });
});
