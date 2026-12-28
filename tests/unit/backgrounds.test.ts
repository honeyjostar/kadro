import { describe, expect, it } from 'vitest';
import { BG_PRESETS, bgPreset } from '../../src/shared/backgrounds';
import { GL_EFFECT_SOURCES } from '../../src/shared/gl/effects';
import { parseGlsl } from '../../src/shared/gl/glsl';
import { SCENES } from '../../src/shared/gl/scene-library';

describe('живые фоны', () => {
  it('карточки ссылаются на существующие шейдеры, прежнее сияние сохраняет настройки', () => {
    expect(new Set(BG_PRESETS.map(b => b.id)).size).toBe(BG_PRESETS.length);
    for (const { id, effect } of BG_PRESETS) {
      expect(effect.type).toMatch(/^gl:bg_/);
      expect(GL_EFFECT_SOURCES[effect.type.slice(3)], id).toBeTruthy();
    }
    expect(bgPreset('aurora')?.effect.type).toBe('gl:bg_aurora');
    expect(bgPreset('aurora-pink')?.effect).toMatchObject({ type: 'gl:bg_aurora', params: { hue: 0.45 } });
  });

  it.each(['silk', 'aurora', 'glass', 'eclipse', 'coast', 'pulse'])('%s доступен бесплатно и по умолчанию совпадает со сценой сайта', key => {
    const card = bgPreset(`motion-${key}`)!;
    expect(card.reward).toBeFalsy();
    expect(card.effect).toEqual({ type: `gl:bg_motion_${key}`, amount: 1, params: {} });
    const src = GL_EFFECT_SOURCES[card.effect.type.slice(3)];
    expect(SCENES[key]).toMatch(/vec3\s+scene\s*\(/);
    expect(src).toContain(SCENES[key]);
    expect(parseGlsl(src).params).toMatchObject([
      { name: 'speed', type: 'float', value: 1, min: 0, max: 3 },
      { name: 'hue', type: 'float', value: 0, min: 0, max: 1 },
    ]);
  });
});
