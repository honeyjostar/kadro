// Голос: эффекты, тон и сила эффекта → цепочка фильтров FFmpeg. Чистая функция (её проверяют тесты), запускает
// main/ai/voice.ts.
import type { VoiceEffect } from './types';

export const VOICE_FILTERS: Record<Exclude<VoiceEffect, 'none' | 'tunnel'>, string> = {
  chipmunk: 'rubberband=pitch=1.6:formant=shifted',
  deep: 'rubberband=pitch=0.68:formant=shifted',
  robot: "afftfilt=real='hypot(re\\,im)*sin(0)':imag='hypot(re\\,im)*cos(0)':win_size=512:overlap=0.75,volume=7,alimiter=limit=0.95:level=0",
  echo: 'aecho=0.8:0.85:120|240:0.35|0.2',
  hall: 'aecho=0.8:0.9:40|70|110|170:0.4|0.32|0.25|0.18',
  radio: 'highpass=f=300,lowpass=f=3200,acompressor=threshold=0.1:ratio=6:attack=5:release=60,acrusher=bits=8:mix=0.15,volume=1.4',
  phone: 'highpass=f=400,lowpass=f=3400,volume=1.3',
  megaphone: 'highpass=f=600,lowpass=f=4500,acrusher=bits=6:mix=0.25,volume=1.6',
  // «Студийный голос»: тёплый низ, без бубнения, разборчивая середина, воздух сверху, мягче «с» и «ш»,
  // ровная громкость (компрессор + нормализация громкости как у YouTube), без перегруза. Шум и шипение —
  // нейросеть RNNoise перед цепочкой (main/ai/voice.ts).
  studio: 'bass=g=2:f=110:w=0.6,equalizer=f=280:t=q:w=1.2:g=-3,equalizer=f=3200:t=q:w=1:g=3,treble=g=2:f=9000,deesser=i=0.35,'
    + 'acompressor=threshold=0.1:ratio=3:attack=6:release=120:makeup=1.5,loudnorm=I=-16:TP=-1.5:LRA=7,alimiter=limit=0.95:level=0',
  // мем «Басс-буст»: низ задран, звук громче и с перегрузом (мягкое ограничение)
  bassboost: 'bass=g=16:f=70:w=0.7,volume=1.6,asoftclip=type=tanh,alimiter=limit=0.95:level=0',
};

/** Тон в полутонах: −12 (на октаву ниже) … +12 (на октаву выше). */
export const PITCH_MIN = -12;
export const PITCH_MAX = 12;
export const clampPitch = (st: number): number => Math.max(PITCH_MIN, Math.min(PITCH_MAX, Math.round(st)));
export const clampMix = (m: number): number => Math.max(0, Math.min(1, Math.round(m * 100) / 100));
/** Подпись тона: «+3», «−5», «0». */
export const pitchLabel = (st: number): string => (st > 0 ? `+${st}` : st < 0 ? `−${-st}` : '0');

const r4 = (v: number) => Math.round(v * 10000) / 10000;

/**
 * Мем «Напряжение»: «туннельный слух», как в кино — за первые 70 % куска свой звук клипа глохнет, будто через
 * стену (низ остаётся, верх уходит), и становится тише, чтобы сердце и гул звучали поверх. dur — длина куска, с.
 */
export function tunnelFilter(dur: number): string {
  const r = r4(Math.max(0.5, dur * 0.7));
  return `asplit=2[td][tw];[td]volume='max(0\\,1-t/${r})':eval=frame[tdd];`
    + `[tw]lowpass=f=380,lowpass=f=380,bass=g=4:f=90,volume='0.9*min(1\\,t/${r})':eval=frame[tww];`
    + '[tdd][tww]amix=inputs=2:normalize=0,volume=0.8,alimiter=limit=0.95:level=0';
}

/**
 * Цепочка фильтров голоса (без чистки шума — она перед цепочкой). pitch — тон в полутонах, тембр сохраняется
 * (голос не становится «бурундуком»); mix — сила эффекта 0…1: у «Бурундука» и «Великана» — насколько сдвинут голос,
 * у остальных — сколько обработанного звука подмешано к исходному. Пустой список — голос не меняется.
 * dur — длина куска (нужна «туннелю», который глохнет постепенно).
 */
export function voiceChain(effect: VoiceEffect, pitch = 0, mix = 1, dur = 0): string[] {
  const out: string[] = [];
  const st = clampPitch(pitch);
  const m = clampMix(mix);
  if (st !== 0) out.push(`rubberband=pitch=${r4(2 ** (st / 12))}:formant=preserved`);
  if (effect === 'none' || m === 0) return out;
  if (effect === 'tunnel') { out.push(tunnelFilter(dur)); return out; }
  if (effect === 'chipmunk' || effect === 'deep') {
    const base = effect === 'chipmunk' ? 1.6 : 0.68;
    out.push(`rubberband=pitch=${r4(base ** m)}:formant=shifted`);
    return out;
  }
  const f = VOICE_FILTERS[effect];
  if (m >= 1) { out.push(f); return out; }
  out.push(`asplit=2[vd][vw];[vw]${f}[vx];[vd][vx]amix=inputs=2:weights=${r4(1 - m)} ${r4(m)}:normalize=0,alimiter=limit=0.95:level=0`);
  return out;
}

/** Голос меняется хоть чем-то: эффект или тон. */
export const voiceChanged = (effect: VoiceEffect | undefined, pitch: number | undefined): boolean => (!!effect && effect !== 'none') || clampPitch(pitch ?? 0) !== 0;
