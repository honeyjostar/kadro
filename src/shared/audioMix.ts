import { isMusic } from './duck';
import { trackSilent } from './timeline';
import type { MediaAsset, MediaClip, Project } from './types';

export type MixRole = NonNullable<MediaClip['mixRole']>;
export interface MasterRow { clip: MediaClip; asset: MediaAsset; role: MixRole; musicAllowed: boolean }
export interface MasterInput { id: string; path: string; from: number; to: number }
export interface Tone { bass: number; air: number }
export interface MasterOutput { id: string; path: string; correction: Tone; measured: boolean }

/** Роль хранится на клипе. Один и тот же файл может быть музыкой и интервью в разных местах. */
export function masterRows(p: Project): MasterRow[] {
  const sources = new Map(p.assets.map(a => [a.id, a]));
  const rows: MasterRow[] = [];
  for (const t of p.tracks) {
    if (t.locked || trackSilent(p, t)) continue;
    for (const c of t.clips) {
      if (c.type !== 'media' || c.muted || c.volume <= 0.02 || c.group || c.id.startsWith('sfx~')) continue;
      const asset = sources.get(c.assetId);
      if (!asset?.hasAudio || asset.missing || !asset.path || !(c.out > c.in)) continue;
      const role = c.mixRole ?? (isMusic(t, c, asset) ? 'music' : asset.voice || asset.kind === 'video' ? 'voice' : 'dry');
      // Не заменяем художественные эффекты голоса без явного выбора пользователя.
      const stylized = c.voice?.enabled && (c.voice.pitch || (c.voice.effect && !['studio','none'].includes(c.voice.effect)));
      rows.push({ clip: c, asset, role: stylized ? 'dry' : role, musicAllowed: t.kind === 'audio' });
    }
  }
  return rows.sort((a,b) => a.clip.start - b.clip.start);
}

export function masterInputs(rows: MasterRow[], choices: ReadonlyMap<string, MixRole>): MasterInput[] {
  return rows.filter(r => (choices.get(r.clip.id) ?? r.role) === 'voice')
    .map(({clip, asset}) => ({ id:clip.id, path:asset.path, from:clip.in, to:clip.out }));
}

/** Результат примерки — обычная обработка «Студийный голос» в каждом клипе. Склейки, затухания и исходники остаются. */
export function masterPreview(p: Project, choices: ReadonlyMap<string, MixRole>, outputs: MasterOutput[], level?: number): Project {
  const rows = masterRows(p);
  const roles = new Map(rows.map(r => [r.clip.id, choices.get(r.clip.id) ?? r.role]));
  const paths = new Map(outputs.map(o => [o.id,o.path]));
  if (!rows.some(r => roles.get(r.clip.id) === 'voice') ||
      rows.some(r => roles.get(r.clip.id) === 'voice' && !paths.get(r.clip.id))) return p;
  const settings = { ...p.settings };
  if (level === undefined) delete settings.masterDuck;
  else settings.masterDuck = level;
  const tracks = p.tracks.map(t => {
    const clips = t.clips.map(c => {
      const role = roles.get(c.id);
      if (!role || c.type !== 'media') return c;
      if (role !== 'voice') {
        if (role === c.mixRole || (!choices.has(c.id) && role === 'dry' && !c.mixRole)) return c;
        return { ...c, mixRole:role };
      }
      const voice: MediaClip['voice'] = {
        enabled:true, status:'ready', path:paths.get(c.id), range:[c.in,c.out],
        effect:'studio', withDenoise:c.denoise.enabled, pitch:0, mix:1,
      };
      return { ...c, voice, volume:1, mixRole:role };
    });
    return clips.some((c,i) => c !== t.clips[i]) ? { ...t, clips } : t;
  });
  return { ...p, settings, tracks };
}

function median(values: number[]) {
  values.sort((a,b) => a-b);
  const middle = Math.floor(values.length/2);
  return (values[middle] + values[Math.floor((values.length-1)/2)]) * .5;
}

/** Профиль 16 кГц моно после ФВЧ. Энергия низа и верха относительно середины на активных окнах по 50 мс.
 * Анализируем медиану, чтобы сильный одиночный взрыв или свист не изменил звук всего микрофона. */
export function measureTone(pcm: Int16Array): Tone | null {
  const bands: { low:number; mid:number; high:number; energy:number }[] = [];
  const lowAlpha = 1 - Math.exp(-2*Math.PI*320/16000);
  const midAlpha = 1 - Math.exp(-2*Math.PI*3200/16000);
  let bass = 0, body = 0, max = 0;
  for (let i=0; i+800 <= pcm.length; i+=800) {
    let low = 0, mid = 0, high = 0, energy = 0;
    for (let j=i;j<i+800;j++) {
      const s = pcm[j]/32768;
      bass += lowAlpha*(s-bass);
      body += midAlpha*(s-body);
      low += bass*bass;
      mid += (body-bass)**2;
      high += (s-body)**2;
      energy += s*s;
    }
    max = Math.max(max,energy);
    bands.push({low,mid,high,energy});
  }
  const active = bands.filter(b => b.energy > Math.max(0.002, max*.003) && b.mid > 1e-6);
  if (active.length < 4) return null;
  const relative = (key:'low'|'high') => median(active.map(b => 10*Math.log10((b[key]+1e-9)/b.mid)));
  return {bass:relative('low'), air:relative('high')};
}

export function toneCorrections(tones: (Tone|null)[]): Tone[] {
  const good = tones.filter((t):t is Tone => !!t);
  const target = good.length ? { bass:median(good.map(t=>t.bass)), air:median(good.map(t=>t.air)) } : null;
  const adjust = (db:number) => Math.round(Math.max(-3,Math.min(3,db*.7))*10)/10;
  return tones.map(t => t && target ? {bass:adjust(target.bass-t.bass),air:adjust(target.air-t.air)} : {bass:0,air:0});
}
