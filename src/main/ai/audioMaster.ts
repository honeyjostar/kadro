import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { measureTone, toneCorrections, type MasterInput, type MasterOutput, type Tone } from '../../shared/audioMix';
import { tx } from '../../shared/i18n';
import { VOICE_FILTERS } from '../../shared/voiceFx';
import { cacheDir } from '../bins';
import { ffmpegToBuffer, runFfmpeg } from '../ffrun';
import { RNNOISE_MODEL } from './models';

async function readProfile(clip: MasterInput, signal: AbortSignal) {
  const duration = clip.to-clip.from;
  const seconds = Math.min(duration,15);
  const position = clip.from + (duration-seconds)*.5;
  const data = await ffmpegToBuffer(['-hide_banner','-v','error','-ss',String(position),'-t',String(seconds),'-i',clip.path,
    '-map','0:a:0','-vn','-af','highpass=f=70','-ac','1','-ar','16000','-f','s16le','-'],signal,true);
  return measureTone(new Int16Array(data.buffer, data.byteOffset, Math.floor(data.byteLength/2)));
}

/** Каждый обработанный фрагмент остаётся отдельной дорожкой FLAC. Неполную пакетную операцию отбрасываем. */
export async function masterAudio(clips: MasterInput[], progress: (fraction:number,label:string)=>void, signal:AbortSignal): Promise<MasterOutput[]> {
  const stop = () => { if (signal.aborted) throw new Error(tx('Отменено')); };
  const key = (clip: MasterInput) => JSON.stringify([clip.path,clip.from,clip.to]);
  const unique = [...new Map(clips.map(c => [key(c),c])).values()];
  const profiles: (Tone|null)[] = [];
  for (const clip of unique) {
    stop();
    if (!(Number.isFinite(clip.from) && Number.isFinite(clip.to) && clip.from >= 0 && clip.to > clip.from))
      throw new Error(tx('Неверные границы звукового фрагмента.'));
    progress(.12*profiles.length/unique.length, tx('Сравниваю микрофоны'));
    profiles.push(await readProfile(clip,signal));
  }
  const eq = toneCorrections(profiles);
  const files: string[] = [];
  const rendered = new Map<string,Omit<MasterOutput,'id'>>();
  const model = RNNOISE_MODEL();
  const total = unique.reduce((sum,c)=>sum+c.to-c.from,0);
  let done = 0;
  try {
    for (const [i,c] of unique.entries()) {
      stop();
      const duration = c.to-c.from;
      const correction = eq[i];
      const out = path.join(cacheDir('ai'),'master_'+randomUUID()+'.flac');
      const stage = tx('Сведение голоса · {0} из {1}', i+1,unique.length);
      const report = (f:number)=>progress(.12+.88*(done+f*duration)/total,stage);
      report(0);
      const samples = Math.max(1,Math.round(duration*48000));
      const chain = ['aresample=48000', 'highpass=f=70', 'arnndn=m='+path.basename(model)+':mix=0.85',
        'bass=g='+correction.bass+':f=210:w=.7', 'treble=g='+correction.air+':f=4200:w=.7',
        // loudnorm округляет фрагменты на границах окон. Время в FLAC должно совпадать с таймлайном.
        VOICE_FILTERS.studio, 'aresample=48000', 'apad=whole_len='+samples, 'atrim=end_sample='+samples,'asetpts=N/SR/TB'];
      files.push(out);
      await runFfmpeg(['-hide_banner','-y','-ss',String(c.from),'-t',String(duration),'-i',c.path,
        '-map','0:a:0','-vn','-af',chain.join(','),'-ar','48000','-ac','2','-c:a','flac','-progress','pipe:1','-nostats',out],
        { cwd:path.dirname(model),duration,signal,onProgress:report,low:true });
      done += duration;
      rendered.set(key(c),{path:out,correction,measured:!!profiles[i]});
    }
    stop();
    return clips.map(c=>({id:c.id,...rendered.get(key(c))!}));
  } catch (e) {
    for (const file of files) { try { fs.rmSync(file,{force:true}); } catch { /* очистка кэша удалит остаток */ } }
    throw e;
  }
}
