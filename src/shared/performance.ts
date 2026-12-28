import type { HwInfo } from './hw';
import { strongPc, weakPc } from './lightCopy';
import { backgroundLimit } from './queue';

// on/off — сохранённый выбор «Режим для слабого ПК» в Kadro 1.2.
export type PerfMode = 'auto' | 'on' | 'balanced' | 'off';
export type PreviewQuality = 'auto' | 'high' | 'medium' | 'low';
export type EditingProfile = 'eco' | 'balanced' | 'full';
export type EditingHardware = Pick<HwInfo, 'threads' | 'ramGb' | 'gpus'>;
type Reason = 'unknown' | 'cpu' | 'memory' | 'graphics' | 'balanced' | 'vram' | 'powerful';

export function perfMode(value: unknown): PerfMode {
  return value === 'on' || value === 'off' || value === 'balanced' ? value : 'auto';
}

const presets = {
  eco:      { previewCap: 720,  dpr: 1,   fps: 30, idle: 2, parallel: 1 },
  balanced: { previewCap: 900,  dpr: 1.5, fps: 60, idle: 4, parallel: 2 },
  full:     { previewCap: 1080, dpr: 2,   fps: 60, idle: 8, parallel: 3 },
} as const;

function recommend(hw: EditingHardware | null): { profile: EditingProfile; reason: Reason } {
  if (!hw) return { profile: 'balanced', reason: 'unknown' };
  if (hw.threads <= 4) return { profile: 'eco', reason: 'cpu' };
  if (hw.ramGb > 0 && hw.ramGb <= 8) return { profile: 'eco', reason: 'memory' };
  if (weakPc(hw)) return { profile: 'eco', reason: 'graphics' };
  if (hw.threads < 12 || hw.ramGb < 16) return { profile: 'balanced', reason: 'balanced' };
  if (!strongPc(hw)) return { profile: 'balanced', reason: 'vram' };
  return { profile: 'full', reason: 'powerful' };
}

/** Общий бюджет на очередь импорта. Ограничиваем каждый кодировщик с учётом соседних задач. */
export function importBudget(profile: EditingProfile, threads: number, busy = false) {
  const count = Number.isFinite(threads) ? Math.max(1, Math.floor(threads)) : 1;
  const background = busy ? 1 : Math.min(presets[profile].parallel, backgroundLimit(count));
  const share = busy || profile === 'eco' ? 0.25 : profile === 'balanced' ? 0.5 : 0.75;
  const perJob = Math.max(1, Math.min(8, Math.floor(count * share / background)));
  return { background, perJob };
}

export function editingBudget(mode: PerfMode, hw: EditingHardware | null) {
  const { profile: recommended, reason } = recommend(hw);
  const profile: EditingProfile = mode === 'auto' ? recommended : mode === 'on' ? 'eco' : mode === 'off' ? 'full' : 'balanced';
  const preset = presets[profile];
  const threads = hw?.threads ?? 4;
  return {
    ...preset, profile, recommended, reason,
    ...importBudget(profile, threads),
    scans: Math.min(preset.parallel, threads <= 4 ? 1 : threads >= 12 ? 3 : 2),
  };
}
export type EditingBudget = ReturnType<typeof editingBudget>;

/** Ручной выбор размеров сохраняется при переключении профиля. */
export function previewLimits(quality: PreviewQuality, budget: EditingBudget) {
  if (quality === 'low') return { cap: 480, dpr: 2, scale: 0.4 };
  if (quality === 'medium') return { cap: 720, dpr: 2, scale: 0.6 };
  if (quality === 'high') return { cap: 1080, dpr: 2, scale: 1 };
  return { cap: budget.previewCap, dpr: budget.dpr, scale: 1 };
}

/** Дисплей может обновляться намного чаще таймлайна. Ведём срок следующего кадра
 * от предыдущего срока, а после долгой паузы не пытаемся нагнать пропущенное. */
export class FramePacer {
  private next = 0;
  due(now: number, fps: number, reset = false): boolean {
    const step = 1000 / fps;
    if (!reset && now + 0.5 < this.next) return false;
    this.next = (reset || now - this.next >= step ? now : this.next) + step;
    return true;
  }
}
