// Нейросеть ритма (Beat This!): если скачана, поправляет нашу сетку долей и начало такта. Без модели — пропуск.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { act, launch, MODELS, ROOT } from './kadro';

test('демо-бит: доли через ~0.53 с, нейросеть отработала, такт поправлен или подтверждён', async () => {
  test.skip(!fs.existsSync(path.join(MODELS, 'beat_this_final0.onnx')), 'нет модели ритма');
  test.setTimeout(120_000);
  const K = await launch();
  const file = path.join(ROOT, 'resources/demo/beat.m4a');
  const r = await act(K.win, 'runJob', 'Ищу ритм', { kind: 'beats', jobId: 'bt_net', path: file });
  expect(r.ok, r.error).toBe(true);
  const { beats, bpm, shape } = r.output;
  expect(bpm).toBeGreaterThan(105);
  expect(bpm).toBeLessThan(120);
  const iv = beats.slice(1).map((b: number, i: number) => b - beats[i]);
  expect(Math.max(...iv) - Math.min(...iv)).toBeLessThan(0.05); // сетка ровная
  expect(shape.phase).toBeGreaterThanOrEqual(0);
  await expect.poll(() => fs.readFileSync(path.join(K.data, 'kadro.log'), 'utf8')).toMatch(/beatnet beat\.m4a shift [-0-9.]+s phase \d->\d confident (true|false) in \d+ ms/);
  console.log(fs.readFileSync(path.join(K.data, 'kadro.log'), 'utf8').split('\n').filter((l) => l.includes('beatnet')).join('\n'), 'first beats', beats.slice(0, 5));
  expect(K.errors).toEqual([]);
  await K.app.close();
});
