// Эффекты голоса: обработанный звук фрагмента (FLAC 48 кГц), одинаково звучит в превью и в экспорте.
import path from 'node:path';
import type { VoiceEffect } from '../../shared/types';
import { voiceChain } from '../../shared/voiceFx';
import { runFfmpeg } from '../ffrun';
import { RNNOISE_MODEL } from './models';

export { VOICE_FILTERS } from '../../shared/voiceFx';

/** Голос с эффектом, тоном (полутоны) и силой эффекта (0…1), при желании — с чисткой шума, для фрагмента [ss, ss+dur]. */
export async function processVoice(src: string, ss: number, dur: number, effect: VoiceEffect, withDenoise: boolean, out: string,
  onProgress?: (p: number) => void, signal?: AbortSignal, pitch = 0, mix = 1): Promise<void> {
  const model = RNNOISE_MODEL();
  const chain: string[] = [];
  if (withDenoise || effect === 'studio') chain.push('highpass=f=70', `arnndn=m=${path.basename(model)}:mix=${withDenoise ? 0.95 : 0.85}`);
  chain.push(...voiceChain(effect, pitch, mix, dur));
  chain.push('aresample=48000');
  await runFfmpeg([
    '-hide_banner', '-y', '-ss', String(ss), '-t', String(dur), '-i', src, '-vn',
    '-af', chain.join(','), '-ar', '48000', '-ac', '2', '-c:a', 'flac', '-progress', 'pipe:1', '-nostats', out,
  ], { cwd: path.dirname(model), duration: dur, onProgress, signal });
}
