// Импорт медиа: анализ файла (ffprobe), прокси для превью, миниатюры, форма волны.
import { tx } from '../shared/i18n';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { MediaAsset, MediaKind } from '../shared/types';
import { uid } from '../shared/defaults';
import { cacheDir, ffprobePath } from './bins';
import { backgroundThreads, ffmpegToBuffer, runFfmpeg } from './ffrun';

const execFileP = promisify(execFile);

export const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.jfif', '.webp', '.bmp', '.gif', '.tif', '.tiff', '.heic', '.heif', '.avif'];
export const VIDEO_EXT = ['.mp4', '.mov', '.m4v', '.mkv', '.webm', '.avi', '.wmv', '.flv', '.f4v', '.3gp', '.3g2', '.mts', '.m2ts', '.ts', '.mpg', '.mpeg', '.m2v', '.vob', '.mxf', '.dv', '.asf', '.divx', '.ogv'];
export const AUDIO_EXT = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.flac', '.wma', '.aiff', '.aif', '.amr', '.ac3', '.mka', '.weba'];
/** Всё, что Kadro открывает как видео, фото или звук (без точки — для окон выбора файла). */
export const MEDIA_EXT = [...VIDEO_EXT, ...IMAGE_EXT, ...AUDIO_EXT].map((e) => e.slice(1));

interface ProbeStream {
  codec_type: string; codec_name?: string; width?: number; height?: number; pix_fmt?: string;
  avg_frame_rate?: string; r_frame_rate?: string; duration?: string; nb_frames?: string;
  tags?: Record<string, string>; side_data_list?: { rotation?: number }[]; disposition?: { attached_pic?: number };
}

export interface ProbeResult {
  format: string;
  duration: number;
  size: number;
  video?: ProbeStream;
  audio?: ProbeStream;
}

export async function probe(file: string): Promise<ProbeResult> {
  const { stdout } = await execFileP(ffprobePath(), ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file],
    { windowsHide: true, maxBuffer: 16 << 20 });
  const j = JSON.parse(stdout);
  const streams: ProbeStream[] = j.streams ?? [];
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audio = streams.find((s) => s.codec_type === 'audio');
  return {
    format: j.format?.format_name ?? '',
    duration: Number(j.format?.duration ?? video?.duration ?? audio?.duration ?? 0) || 0,
    size: Number(j.format?.size ?? 0) || 0,
    video, audio,
  };
}

function parseRate(r?: string): number {
  if (!r) return 0;
  const [a, b] = r.split('/').map(Number);
  return b ? a / b : a || 0;
}

function rotationOf(v?: ProbeStream): number {
  if (!v) return 0;
  const sd = v.side_data_list?.find((x) => typeof x.rotation === 'number');
  const r = sd?.rotation ?? (v.tags?.rotate ? Number(v.tags.rotate) : 0);
  return ((Math.round(r) % 360) + 360) % 360;
}

/** Сколько кадров в GIF (без декодирования — по пакетам). */
async function gifFrames(file: string): Promise<number> {
  try {
    const { stdout } = await execFileP(ffprobePath(), ['-v', 'error', '-select_streams', 'v:0', '-count_packets',
      '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', file], { windowsHide: true });
    return Number.parseInt(stdout.trim(), 10) || 1;
  } catch {
    return 1;
  }
}

export function kindOf(file: string, pr: ProbeResult, frames = 1): MediaKind {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.gif' && frames > 1 && pr.duration > 0.04) return 'video'; // анимированный GIF играет как видео
  if (IMAGE_EXT.includes(ext)) return 'image';
  if (pr.video && ['png', 'mjpeg', 'bmp', 'webp', 'tiff'].includes(pr.video.codec_name ?? '') && (pr.duration < 0.05 || pr.video.nb_frames === '1')) return 'image';
  if (!pr.video) return 'audio';
  return 'video';
}

const PLAYABLE_V = ['h264', 'vp8', 'vp9', 'av1'];
const PLAYABLE_A = ['aac', 'mp3', 'opus', 'vorbis', 'flac', 'pcm_s16le', 'pcm_f32le', 'pcm_s24le', 'pcm_u8'];
const OK_PIX = ['yuv420p', 'yuvj420p', 'nv12'];

/** Что нужно сделать, чтобы файл играл в плеере Chromium. */
export function proxyPlan(kind: MediaKind, pr: ProbeResult, file: string): 'none' | 'audio' | 'video' {
  const ext = path.extname(file).toLowerCase();
  if (kind === 'image') {
    return ['.heic', '.tif', '.tiff'].includes(ext) ? 'video' : 'none';
  }
  if (kind === 'audio') {
    return pr.audio && PLAYABLE_A.includes(pr.audio.codec_name ?? '') && !['.wma', '.aiff', '.aif'].includes(ext) ? 'none' : 'audio';
  }
  if (ext === '.gif') return 'video'; // плеер Chromium не играет GIF как видео — делаем WebM с прозрачностью
  const v = pr.video!;
  const vOk = PLAYABLE_V.includes(v.codec_name ?? '') && (v.codec_name !== 'h264' || OK_PIX.includes(v.pix_fmt ?? ''));
  const aOk = !pr.audio || PLAYABLE_A.includes(pr.audio.codec_name ?? '');
  const containerOk = /mov|mp4|webm|matroska/.test(pr.format) && !['.avi', '.wmv', '.flv', '.f4v', '.mts', '.m2ts', '.ts', '.mpg', '.mpeg', '.m2v', '.vob', '.mxf', '.dv', '.asf', '.divx'].includes(ext);
  return vOk && aOk && containerOk ? 'none' : 'video';
}

/** Нужна ли лёгкая копия большому видео (2K/4K) — правило задаёт main.ts по настройке и железу. */
type LightRule = (w: number, h: number, fps: number, src: { codec?: string; mbps?: number }) => boolean | Promise<boolean>;
let lightCopyRule: LightRule = () => false;
export function setLightCopyRule(fn: LightRule): void { lightCopyRule = fn; }

export async function analyze(file: string): Promise<{ asset: MediaAsset; plan: 'none' | 'audio' | 'video' }> {
  const pr = await probe(file);
  const isGif = path.extname(file).toLowerCase() === '.gif';
  const kind = kindOf(file, pr, isGif ? await gifFrames(file) : 1);
  if (kind !== 'audio' && !pr.video) throw new Error(tx('В файле нет картинки'));
  if (kind === 'audio' && !pr.audio) throw new Error(tx('В файле нет звука'));
  const rot = rotationOf(pr.video);
  let w = pr.video?.width ?? 0;
  let h = pr.video?.height ?? 0;
  if (rot === 90 || rot === 270) [w, h] = [h, w]; // ffmpeg и плеер поворачивают кадр сами
  let plan = proxyPlan(kind, pr, file);
  const fps0 = parseRate(pr.video?.avg_frame_rate) || parseRate(pr.video?.r_frame_rate) || 30;
  // 2K/4K на слабом компьютере: плеер играет лёгкую копию 720p, экспорт — оригинал
  const mbps = pr.duration > 0 ? (pr.size * 8) / pr.duration / 1e6 : 0;
  const tags = Object.fromEntries(Object.entries(pr.video?.tags ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  // видео с прозрачностью (группы, 3D, лого) — без лёгкой копии: копия в MP4 потеряла бы прозрачность
  const alpha = kind === 'video' && ['vp8', 'vp9'].includes(pr.video?.codec_name ?? '') && tags.alpha_mode === '1';
  if (plan === 'none' && kind === 'video' && !isGif && !alpha && (await lightCopyRule(w, h, fps0, { codec: pr.video?.codec_name, mbps }))) plan = 'video';
  const asset: MediaAsset = {
    id: uid('asset'),
    kind,
    path: file,
    previewPath: file,
    name: path.basename(file),
    duration: kind === 'image' ? 0 : pr.duration,
    width: w,
    height: h,
    fps: parseRate(pr.video?.avg_frame_rate) || parseRate(pr.video?.r_frame_rate) || 30,
    hasVideo: kind !== 'audio',
    hasAudio: kind !== 'image' && !!pr.audio,
    videoCodec: pr.video?.codec_name,
    audioCodec: pr.audio?.codec_name,
    size: pr.size || fs.statSync(file).size,
    rotation: rot,
    proxy: plan === 'none' ? 'none' : 'pending',
  };
  if (alpha) asset.alpha = true;
  if (kind === 'video' && isGif) asset.loop = true;
  return { asset, plan };
}

function fileKey(file: string): string {
  const st = fs.statSync(file);
  return crypto.createHash('sha1').update(`${file}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 16);
}

/** Прокси для превью: H.264 до 720p по короткой стороне, частые ключевые кадры (быстрая перемотка). */
export async function makeProxy(asset: MediaAsset, plan: 'audio' | 'video', onProgress?: (p: number) => void, signal?: AbortSignal): Promise<string> {
  const key = fileKey(asset.path);
  if (asset.kind === 'image') {
    const out = path.join(cacheDir('proxy'), `${key}.png`);
    if (!fs.existsSync(out)) await runFfmpeg(['-hide_banner', '-y', '-i', asset.path, '-frames:v', '1', out], { signal, low: true });
    return out;
  }
  if (plan === 'audio') {
    const out = path.join(cacheDir('proxy'), `${key}.m4a`);
    if (fs.existsSync(out)) return out;
    const tmp = out + '.part.m4a';
    await runFfmpeg(['-hide_banner', '-y', '-i', asset.path, '-vn', '-c:a', 'aac', '-b:a', '192k', '-progress', 'pipe:1', '-nostats', tmp],
      { duration: asset.duration, onProgress, signal, low: true });
    fs.renameSync(tmp, out);
    return out;
  }
  if (path.extname(asset.path).toLowerCase() === '.gif') {
    // анимированный GIF: VP9 с прозрачностью, те же размеры и время кадров, что у оригинала
    const gout = path.join(cacheDir('proxy'), `${key}.webm`);
    if (fs.existsSync(gout)) return gout;
    const gtmp = gout + '.part.webm';
    await runFfmpeg([
      '-hide_banner', '-y', '-i', asset.path, '-map', '0:v:0', '-an',
      '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '28', '-deadline', 'good', '-cpu-used', '4',
      '-row-mt', '1', '-auto-alt-ref', '0', '-g', '15', '-threads', backgroundThreads(), '-progress', 'pipe:1', '-nostats', gtmp,
    ], { duration: asset.duration, onProgress, signal, low: true });
    fs.renameSync(gtmp, gout);
    return gout;
  }
  const out = path.join(cacheDir('proxy'), `${key}.mp4`);
  if (fs.existsSync(out)) return out;
  const tmp = out + '.part.mp4';
  const short = Math.min(asset.width, asset.height);
  const scale = short > 720 ? (asset.width < asset.height ? 'scale=720:-2' : 'scale=-2:720') : 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
  // серия, запись стрима, фильм: копия быстрее (чуть крупнее файл) — иначе плеер ждёт её минутами
  const long = asset.duration > LONG_VIDEO;
  const args = (hw: boolean) => [
    '-hide_banner', '-y', '-filter_threads', backgroundThreads(), ...(hw ? ['-hwaccel', 'auto'] : []),
    '-threads', backgroundThreads(), '-i', asset.path, '-map', '0:v:0', '-map', '0:a:0?',
    '-vf', `${scale},format=yuv420p`, '-c:v', 'libx264', '-preset', long ? 'superfast' : 'veryfast',
    // копию только смотрят в плеере: лёгкая для декодирования — превью не дёргается на слабом компьютере
    '-tune', 'fastdecode', '-crf', '23', '-g', '15', '-threads', backgroundThreads(),
    '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', tmp,
  ];
  // HEVC и 10 бит (аниме, телефоны, камеры) декодирует видеокарта — в разы быстрее; не вышло — процессором
  const hw = proxyHwDecode();
  try {
    await runFfmpeg(args(hw), { duration: asset.duration, onProgress, signal, low: true });
  } catch (e) {
    if (!hw || signal?.aborted) throw e;
    await runFfmpeg(args(false), { duration: asset.duration, onProgress, signal, low: true });
  }
  fs.renameSync(tmp, out);
  return out;
}
/** Видео длиннее этого (сек) — «длинное»: копия для плеера быстрее, миниатюры — по ключевым кадрам. */
export const LONG_VIDEO = 600;
/** Декодировать копию для плеера видеокартой: на Windows, если не выключено (KADRO_NO_HWDEC=1). */
export const proxyHwDecode = (): boolean => process.platform === 'win32' && process.env.KADRO_NO_HWDEC !== '1';

/** Обложка проекта для экрана проектов: кадр высотой 360 px (миниатюры таймлайна для неё слишком мелкие). */
export async function makeCover(asset: MediaAsset, t: number): Promise<string> {
  const out = path.join(cacheDir('covers'), `${fileKey(asset.path)}_${Math.round(t * 10)}.jpg`);
  if (fs.existsSync(out)) return out;
  const src = asset.kind === 'image' ? asset.path : asset.previewPath || asset.path;
  await runFfmpeg(['-hide_banner', '-y', '-filter_threads', backgroundThreads(), '-threads', backgroundThreads(),
    ...(asset.kind === 'image' ? [] : ['-ss', t.toFixed(2)]), '-i', src, '-frames:v', '1',
    '-vf', 'scale=-2:360:flags=bicubic', '-q:v', '4', out], { low: true });
  return out;
}
/** Путь обложки, если она уже сделана (без запуска ffmpeg). */
export function coverIfReady(asset: MediaAsset, t: number): string | undefined {
  try {
    const out = path.join(cacheDir('covers'), `${fileKey(asset.path)}_${Math.round(t * 10)}.jpg`);
    return fs.existsSync(out) ? out : undefined;
  } catch { return undefined; }
}

/** Миниатюры для таймлайна: count кадров равномерно по длительности, высота 80px. */
export async function makeThumbs(asset: MediaAsset, count?: number): Promise<string[]> {
  const key = fileKey(asset.path);
  const dir = cacheDir(path.join('thumbs', key));
  if (asset.kind === 'image') {
    const out = path.join(dir, 't0.jpg');
    if (!fs.existsSync(out)) await runFfmpeg(['-hide_banner', '-y', '-i', asset.path, '-vf', 'scale=-2:80', '-frames:v', '1', out], { low: true });
    return [out];
  }
  const n = count ?? Math.max(4, Math.min(60, Math.ceil(asset.duration / 2)));
  const list: string[] = [];
  const src = asset.previewPath || asset.path;
  // миниатюры редкие (каждая — на несколько секунд видео): берём ближайший ключевой кадр — декодируется один кадр,
  // а не до 10 секунд HEVC от ключевого кадра (у серии на 23 минуты это минута работы процессора)
  const keyOnly = asset.duration / n > 4;
  for (let i = 0; i < n; i++) {
    const t = Math.min(asset.duration - 0.05, (asset.duration * (i + 0.5)) / n);
    const out = path.join(dir, `t${i}.jpg`);
    if (!fs.existsSync(out)) {
      try {
        await runFfmpeg(['-hide_banner', '-y', '-filter_threads', backgroundThreads(), '-threads', backgroundThreads(),
          ...(keyOnly ? ['-noaccurate_seek', '-skip_frame', 'nokey'] : []), '-ss', String(Math.max(0, t)), '-i', src, '-frames:v', '1', '-vf', 'scale=-2:80', '-q:v', '5', out], { low: true });
      } catch {
        continue;
      }
    }
    if (fs.existsSync(out)) list.push(out);
  }
  return list;
}

/** Форма волны: пики 0..1, по ~40 точек на секунду (не больше 4000). */
export async function makePeaks(asset: MediaAsset): Promise<number[]> {
  if (!asset.hasAudio || asset.duration <= 0) return [];
  const key = fileKey(asset.path);
  const cache = path.join(cacheDir('peaks'), `${key}.json`);
  if (fs.existsSync(cache)) {
    try { return JSON.parse(fs.readFileSync(cache, 'utf8')); } catch { /* пересчитаем */ }
  }
  const rate = 4000;
  const pcm = await ffmpegToBuffer(['-hide_banner', '-v', 'error', '-i', asset.path, '-vn', '-ac', '1', '-ar', String(rate), '-f', 's16le', '-'], undefined, true);
  const samples = Math.floor(pcm.length / 2);
  const n = Math.max(1, Math.min(4000, Math.round(asset.duration * 40)));
  const per = Math.max(1, Math.floor(samples / n));
  const peaks: number[] = [];
  for (let i = 0; i < n; i++) {
    let m = 0;
    const end = Math.min(samples, (i + 1) * per);
    for (let j = i * per; j < end; j++) {
      const v = Math.abs(pcm.readInt16LE(j * 2));
      if (v > m) m = v;
    }
    peaks.push(Math.round((m / 32768) * 1000) / 1000);
  }
  fs.writeFileSync(cache, JSON.stringify(peaks));
  return peaks;
}
