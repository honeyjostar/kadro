import { describe, expect, it } from 'vitest';
import { parseOne } from '../../src/shared/commands';
import { checkBody, parseGlsl } from '../../src/shared/gl/glsl';
import { GL_EFFECT_SOURCES } from '../../src/shared/gl/effects';
import { MEMES, tensionFrom, TENSION_FX, TENSION_MAX } from '../../src/shared/memes';
import { newProject } from '../../src/shared/defaults';
import { addAsset, addToMain } from '../../src/shared/timeline';
import type { MediaAsset } from '../../src/shared/types';

describe('«Напряжение»', () => {
  it('шейдер — эффект Kadro с ползунками «Сердцебиение» и «Наезд»', () => {
    const src = GL_EFFECT_SOURCES.tension;
    expect(checkBody('effect', src)).toBeNull();
    const m = parseGlsl(src);
    expect(m.name).toBe('Напряжение');
    expect(m.params.map((p) => p.name)).toEqual(['heart', 'push']);
    expect(TENSION_FX.type).toBe('gl:tension');
  });

  it('темп сердца в шейдере и в звуке один: 66 ударов в минуту и +4 каждую секунду', () => {
    const src = GL_EFFECT_SOURCES.tension;
    expect(src).toContain('(66.0 * tc + 2.0 * tc * tc) / 60.0');
    const script = require('node:fs').readFileSync('scripts/make-memes.mjs', 'utf8') as string;
    expect(script).toContain('(66*min(t${C}13.5)+2*min(t${C}13.5)*min(t${C}13.5))/60');
  });

  it('мем: кусок от курсора до конца клипа, не дольше 12 с, — с эффектом', () => {
    expect(MEMES.find((m) => m.id === 'tension')?.sound).toBe('tension');
    const v = { id: 'v', kind: 'video', path: '/v/v.mp4', name: 'v.mp4', duration: 30, width: 1280, height: 720, fps: 30, hasAudio: true } as MediaAsset;
    const p = addToMain(addAsset(newProject(), v), 'v', 0).project;
    const id = p.tracks[0].clips[0].id;
    const r = tensionFrom(p, id, 2);
    if ('error' in r) throw new Error(r.error);
    const clips = r.project.tracks[0].clips as any[];
    expect(clips).toHaveLength(3);
    const mid = clips.find((c) => c.id === r.clipId);
    expect(mid.start).toBeCloseTo(2);
    expect(mid.out - mid.in).toBeCloseTo(TENSION_MAX);
    expect(mid.effects).toEqual([TENSION_FX]);
    expect(clips[0].effects ?? []).toHaveLength(0);
  });

  it('словами', () => {
    expect(parseOne('нагнети напряжение')).toEqual({ kind: 'tension' });
    expect(parseOne('добавь саспенс')).toEqual({ kind: 'tension' });
  });
});
