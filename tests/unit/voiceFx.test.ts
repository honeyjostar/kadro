import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { parseOne } from '../../src/shared/commands';
import { clampPitch, pitchLabel, voiceChain, voiceChanged } from '../../src/shared/voiceFx';

/** Частота синуса по переходам через ноль: сгенерировать тон, пропустить через цепочку, посчитать. */
function freqAfter(chain: string[], f0 = 220): number {
  const af = [...chain, 'aresample=48000'].join(',');
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `sine=f=${f0}:d=2:sample_rate=48000`, '-af', af, '-f', 's16le', '-ac', '1', '-ar', '48000', '-'], { maxBuffer: 1 << 24 });
  const s = new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1).subarray(9600, 86400); // середина, без краёв
  let z = 0;
  for (let i = 1; i < s.length; i++) if ((s[i - 1] < 0) !== (s[i] < 0)) z++;
  return z / 2 / (s.length / 48000);
}

describe('тон и сила эффекта голоса', () => {
  it('тон в полутонах: +12 — октава вверх, −12 — вниз, +7 — квинта; тембр сохраняется', () => {
    expect(voiceChain('none', 0)).toEqual([]);
    expect(voiceChain('none', 12)[0]).toBe('rubberband=pitch=2:formant=preserved');
    expect(freqAfter(voiceChain('none', 12))).toBeCloseTo(440, -1);
    expect(freqAfter(voiceChain('none', -12))).toBeCloseTo(110, -1);
    expect(freqAfter(voiceChain('none', 7))).toBeCloseTo(220 * 2 ** (7 / 12), -1);
  });

  it('сила «Бурундука» и «Великана» — насколько сдвинут голос; 0% — без эффекта', () => {
    expect(voiceChain('chipmunk', 0, 1)).toEqual(['rubberband=pitch=1.6:formant=shifted']);
    expect(freqAfter(voiceChain('chipmunk', 0, 0.5))).toBeCloseTo(220 * Math.sqrt(1.6), -1);
    expect(voiceChain('deep', 0, 0)).toEqual([]);
  });

  it('сила остальных — доля обработанного звука; цепочка работает в FFmpeg', () => {
    const c = voiceChain('echo', 0, 0.4);
    expect(c[0]).toMatch(/^asplit=2\[vd\]\[vw\];\[vw\]aecho=.*amix=inputs=2:weights=0\.6 0\.4:normalize=0/);
    expect(freqAfter(c)).toBeCloseTo(220, -1);
    expect(voiceChain('radio', 3, 1)).toHaveLength(2);
  });

  it('границы и подписи', () => {
    expect(clampPitch(40)).toBe(12);
    expect(clampPitch(-3.4)).toBe(-3);
    expect(pitchLabel(3)).toBe('+3');
    expect(pitchLabel(-5)).toBe('−5');
    expect(voiceChanged('none', 0)).toBe(false);
    expect(voiceChanged('none', 2)).toBe(true);
    expect(voiceChanged('echo', 0)).toBe(true);
  });

  it('словами: «голос ниже на 3», «тон выше», громкость — отдельно', () => {
    expect(parseOne('голос ниже на 3')).toEqual({ kind: 'pitch', semis: -3 });
    expect(parseOne('сделай тон выше')).toEqual({ kind: 'pitch', semis: 3 });
    expect(parseOne('голос выше на 5 полутонов')).toEqual({ kind: 'pitch', semis: 5 });
    expect(parseOne('voice pitch down 2')).toEqual({ kind: 'pitch', semis: -2 });
    expect(parseOne('голос тише')).toEqual({ kind: 'voice', factor: 0.7 });
  });
});
