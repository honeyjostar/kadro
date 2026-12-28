import { describe, expect, it } from 'vitest';
import { needsLightCopy } from '../../src/shared/lightCopy';
import {
  editingBudget, FramePacer, importBudget, perfMode, previewLimits, type EditingHardware,
} from '../../src/shared/performance';
import { Queue } from '../../src/shared/queue';

const desktop: EditingHardware = {
  threads: 16, ramGb: 32, gpus: [
    { name: 'Radeon Graphics', vendor: 'amd', vramGb: 2 },
    { name: 'RTX', vendor: 'nvidia', vramGb: 8 },
  ],
};

describe('Профиль монтажа', () => {
  it('учитывает ограничение по памяти, числу потоков и графике', () => {
    expect(editingBudget('auto', { ...desktop, threads: 4 })).toMatchObject({ profile: 'eco', reason: 'cpu' });
    expect(editingBudget('auto', { ...desktop, ramGb: 8 })).toMatchObject({ profile: 'eco', reason: 'memory' });
    expect(editingBudget('auto', { ...desktop, threads: 8, gpus: [] })).toMatchObject({ profile: 'eco', reason: 'graphics' });
    expect(editingBudget('auto', { ...desktop, ramGb: 12 }).profile).toBe('balanced');
    expect(editingBudget('auto', { ...desktop, gpus: [] })).toMatchObject({ profile: 'balanced', reason: 'vram' });
    expect(editingBudget('auto', null)).toMatchObject({ profile: 'balanced', reason: 'unknown' });
  });
  it('смотрит все видеокарты, включая вторую в гибридной системе', () => {
    expect(editingBudget('auto', desktop)).toMatchObject({
      profile: 'full', recommended: 'full', previewCap: 1080, idle: 8, scans: 3, background: 3,
    });
  });
  it('сохраняет ручные настройки от 1.2, ограничивает число задач при любом профиле', () => {
    expect(editingBudget(perfMode('off'), { ...desktop, threads: 4 })).toMatchObject({ profile: 'full', background: 1, scans: 1 });
    expect(editingBudget(perfMode('on'), desktop)).toMatchObject({
      profile: 'eco', recommended: 'full', fps: 30, previewCap: 720, idle: 2, scans: 1, background: 1,
    });
    expect(editingBudget(perfMode('balanced'), desktop)).toMatchObject({ profile: 'balanced', previewCap: 900, scans: 2, background: 2 });
    expect([false, true, 'bad', 2, null].map(perfMode)).toEqual(Array(5).fill('auto'));
  });
  it('ручное качество переопределяет только размер кадра', () => {
    const budget = editingBudget('on', desktop);
    expect(previewLimits('auto', budget)).toMatchObject({ cap: 720, dpr: 1 });
    expect(previewLimits('high', budget)).toMatchObject({ cap: 1080, dpr: 2 });
    expect(previewLimits('low', editingBudget('off', desktop))).toMatchObject({ cap: 480, scale: 0.4 });
    expect(budget.fps).toBe(30);
  });
  it('прокси для тяжёлых 1080p и 4K в режиме экономии можно отключить', () => {
    expect(needsLightCopy('auto', 1920, 1080, 60, desktop, {}, true)).toBe(true);
    expect(needsLightCopy('auto', 1920, 1080, 30, desktop, {}, true)).toBe(false);
    expect(needsLightCopy('auto', 3840, 2160, 30, desktop, {}, true)).toBe(true);
    expect(needsLightCopy('off', 3840, 2160, 30, desktop, {}, true)).toBe(false);
    expect(needsLightCopy('auto', 3840, 2160, 30, desktop)).toBe(false);
  });
});

describe('Ограничение отрисовки', () => {
  it.each([[144, 30], [120, 24], [165, 60], [60, 30], [30, 60]])('дисплей %i Гц, лимит %i к/с без накопления ошибки', (hz, fps) => {
    const pacer = new FramePacer();
    let frames = 0;
    for (let i = 0; i < hz * 10; i++) if (pacer.due(i * 1000 / hz, fps, i === 0)) frames++;
    expect(frames).toBe(Math.min(hz, fps) * 10);
  });
  it('после долгой паузы не рисует кадры вдогонку, при перемотке не ждёт', () => {
    const pacer = new FramePacer();
    expect(pacer.due(12, 30, true)).toBe(true);
    expect(pacer.due(14, 30)).toBe(false);
    expect(pacer.due(16, 30, true)).toBe(true);
    expect(pacer.due(4000, 30)).toBe(true);
    expect(pacer.due(4017, 30)).toBe(false);
  });
});

describe('Фоновый импорт', () => {
  it('делит общий лимит между кодировщиками, освобождает ресурсы для плеера', () => {
    expect(importBudget('full', 16)).toEqual({ background: 3, perJob: 4 });
    expect(importBudget('balanced', 16)).toEqual({ background: 2, perJob: 4 });
    expect(importBudget('full', 16, true)).toEqual({ background: 1, perJob: 4 });
    expect(importBudget('eco', 4)).toEqual({ background: 1, perJob: 1 });
    expect(importBudget('full', 0)).toEqual({ background: 1, perJob: 1 });
  });
  it('снижает лимит без отмены процессов и сразу разбирает очередь при повышении', async () => {
    const q = new Queue(3);
    const started: number[] = [];
    const release: (() => void)[] = [];
    const job = (id: number, front = false) => q.run(() => new Promise<void>((resolve) => {
      started.push(id);
      release[id] = resolve;
    }), front);
    const pending = [job(0), job(1), job(2), job(3), job(4, true), job(5)];
    q.setLimit(1);
    release[0]();
    release[1]();
    await Promise.all(pending.slice(0, 2));
    expect(started).toEqual([0, 1, 2]);
    expect(q.size).toEqual({ running: 1, waiting: 3 });
    q.setLimit(3);
    await Promise.resolve();
    expect(started).toEqual([0, 1, 2, 4, 3]);
    release[2]();
    await pending[2];
    expect(started[5]).toBe(5);
    for (const id of [3, 4, 5]) release[id]();
    await Promise.all(pending);
    expect(q.size).toEqual({ running: 0, waiting: 0 });
  });
  it('после ошибки отдаёт свободное место следующей задаче', async () => {
    const q = new Queue(1);
    q.setLimit(0);
    const failed = q.run(async () => { throw new Error('test'); });
    const waiting = q.run(async () => 42);
    await expect(failed).rejects.toThrow('test');
    await expect(waiting).resolves.toBe(42);
    expect(q.size.running).toBe(0);
  });
});
