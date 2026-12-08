// Нарезка длинного видео (стрим, подкаст, влог) в шортсы: по распознанной речи ищем лучшие моменты —
// крючок в начале, цельные фразы, плотная речь, эмоции, громкость — и собираем из каждого вертикальный проект
// с субтитрами «как у блогеров» и заголовком-крючком. Чистые функции — тестируются без программы.
import { tx, uiLocale } from './i18n';
import { CAPTION_STYLE, newProject } from './defaults';
import { wordsToCues } from './captions';
import { BLOG_STYLES, applyBlogStyle, keywordScore, type BlogStyle } from './blogCaptions';
import { addAsset, addText, addToMain, setCaptions, updateClip } from './timeline';
import { cutTimeline, mergeRanges } from './textEdit';
import type { MediaAsset, Project, Word } from './types';

export interface Phrase { start: number; end: number; words: Word[]; text: string; /** конец предложения: знак или долгая пауза после */ ends: boolean }

export type ShortReason = 'hook' | 'question' | 'dense' | 'emotion' | 'loud' | 'numbers' | 'action' | 'peak' | 'topic';
export interface ShortMoment { start: number; end: number; score: number; hook: string; title: string; reasons: ShortReason[]; words: Word[]; /** слов в секунду и громкость к средней по видео — для «почему этот момент» */ wps?: number; loud?: number; /** признаки момента (порядок — SHORT_FEATURES): на них учится «вкус» */ f?: number[]; /** какие слова темы («о чём искать») есть в моменте */ topic?: string[] }

export type ShortLen = 'short' | 'mid' | 'long';
export const SHORT_LENS: Record<ShortLen, { min: number; max: number; label: string }> = {
  short: { min: 15, max: 35, label: tx('15–35 с') },
  mid: { min: 30, max: 60, label: tx('30–60 с') },
  long: { min: 45, max: 90, label: tx('45–90 с') },
};

/** «Все хорошие» — столько, сколько найдётся (до этого числа). Минут и кредитов нет: всё считает компьютер. */
export const ALL_SHORTS = 40;

/** Почему выбран момент — словами, с цифрами: начало, темп речи, громкость. */
export function whyOf(m: ShortMoment): string {
  const parts: string[] = [];
  if (m.topic?.length) parts.push(tx('про «{0}»', m.topic.join('», «')));
  if (m.reasons.includes('question')) parts.push(tx('начинается с вопроса'));
  else if (m.reasons.includes('hook')) parts.push(tx('цепляет с первых слов'));
  if (m.reasons.includes('dense') && m.wps) parts.push(tx('плотная речь — {0} слова в секунду', m.wps.toLocaleString(uiLocale(), { maximumFractionDigits: 1 })));
  if (m.reasons.includes('emotion')) parts.push(tx('эмоции и восклицания'));
  if (m.reasons.includes('numbers')) parts.push(tx('есть цифры — их досматривают'));
  if (m.reasons.includes('loud') && m.loud) parts.push(tx('громче обычного на {0}%', Math.round((m.loud - 1) * 100)));
  if (m.reasons.includes('action')) parts.push(tx('много движения'));
  if (m.reasons.includes('peak')) parts.push(tx('самый громкий миг'));
  if (!parts.length) parts.push(tx('цельная мысль от начала до конца'));
  return parts.join(', ');
}

export const REASON_LABEL: Record<ShortReason, string> = {
  hook: tx('цепляет с первых слов'), question: tx('вопрос в начале'), dense: tx('плотная речь'),
  emotion: tx('эмоции'), loud: tx('громче обычного'), numbers: tx('цифры'),
  action: tx('много движения'), peak: tx('самый громкий миг'), topic: tx('про твою тему'),
};

const norm = (w: string) => w.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}?!]/gu, '');
const QUESTION = /^(как|почему|зачем|что|чего|сколько|кто|где|когда|какой|какая|какое|какие|разве|неужели|how|why|what|who|when|where|which|is|are|do|does|can)$/;
const HOOK = /^(никогда|всегда|секрет|главн|самы|самое|ошибк|правд|лайфхак|топ|лучш|худш|запомни|смотри|представь|представьте|внимание|стоп|важн|запрещ|шок|реальн|никто|все|каждый|never|always|secret|mistake|best|worst|truth|stop|nobody|everyone|imagine|listen)/;
const INTENSE = /^(очень|реально|вообще|офигеть|жесть|капец|невероятн|безумн|огромн|дико|ужасн|обалде|класс|круто|вау|ого|ахах|хаха|ха|блин|amazing|crazy|insane|huge|wow|omg|literally|absolutely|incredible)/;
const MID_START = /^(и|а|но|или|потому|поэтому|то|так|ну|короче|типа|вот|э+|эм+|and|but|or|so|because|then|um+|uh+|well|okay)$/;
/** Слова-паразиты: много их — кусок вялый, его пролистнут. */
const FILLER = /^(ну|типа|короче|э+|эм+|мм+|ээм|блин|um+|uh+|uhm|erm|hmm+)$/;

/**
 * Основа слова для поиска темы: «деньги», «деньгах», «деньгами» → «деньг». Без словарей — первые ~70 % букв
 * (не меньше 4): русские окончания отсекаются, корень остаётся.
 */
export function stemOf(word: string): string {
  const w = norm(word).replace(/[?!]/g, '');
  return w.length <= 4 ? w : w.slice(0, Math.max(4, Math.ceil(w.length * 0.7)));
}

/** Тема «о чём искать»: через запятую — темы, внутри темы — слова (все должны встретиться). */
export function topicOf(text: string): { label: string; stems: string[] }[] {
  return text.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean)
    .map((label) => ({ label, stems: label.split(/\s+/).map(stemOf).filter((x) => x.length >= 2) }))
    .filter((t) => t.stems.length);
}

/** Какие темы есть в словах и сколько слов совпало; first — есть ли тема в первые 3 секунды. */
function topicHits(words: Word[], topics: { label: string; stems: string[] }[], start: number): { labels: string[]; n: number; first: boolean } {
  const ws = words.map((w) => ({ s: norm(w.text).replace(/[?!]/g, ''), t: w.start }));
  const has = (stem: string, early = false) => ws.some((w) => w.s.startsWith(stem) && (!early || w.t - start < 3));
  const labels = topics.filter((t) => t.stems.every((s) => has(s))).map((t) => t.label);
  const all = topics.filter((t) => labels.includes(t.label)).flatMap((t) => t.stems);
  const n = ws.filter((w) => all.some((s) => w.s.startsWith(s))).length;
  const first = topics.some((t) => labels.includes(t.label) && t.stems.some((s) => has(s, true)));
  return { labels, n, first };
}

/** Признаки момента — из них складывается оценка (веса BASE_W) и «вкус» человека (поправки к весам). */
export const SHORT_FEATURES = ['density', 'silence', 'hook', 'emotion', 'keys', 'numbers', 'complete', 'loud', 'length', 'filler', 'payoff'] as const;
const BASE_W = [1.3, -1.2, 1, 0.7, 0.5, 0.25, 1, 1, 1, -1.5, 0.6];
/** Поправка «вкуса» к весу признака — не больше этого: вкус уточняет, а не ломает нарезку. */
export const TASTE_MAX = 0.8;
const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * (b[i] ?? 0), 0);

/** Фразы: граница — пауза в речи или конец предложения. */
export function phrasesOf(words: Word[], gap = 0.55): Phrase[] {
  const out: Phrase[] = [];
  let buf: Word[] = [];
  const flush = (next?: Word) => {
    if (!buf.length) return;
    const last = buf[buf.length - 1];
    const ends = /[.!?…]$/.test(last.text) || !next || next.start - last.end >= 0.8;
    out.push({ start: buf[0].start, end: last.end, words: buf, text: buf.map((w) => w.text).join(' '), ends });
    buf = [];
  };
  words.forEach((w, i) => {
    if (buf.length && (w.start - buf[buf.length - 1].end >= gap || /[.!?…]$/.test(buf[buf.length - 1].text))) flush(w);
    buf.push(w);
    if (i === words.length - 1) flush();
  });
  return out;
}

/** Крючок — первая фраза (до 8 слов). */
function hookOf(ph: Phrase[]): string {
  const ws = ph[0].words.slice(0, 8).map((w) => w.text);
  return ws.join(' ').replace(/[,;:]$/, '');
}

/** Заголовок сверху: крючок без хвоста, заглавными, не длиннее ~40 знаков. */
export function titleOf(hook: string): string {
  let t = '';
  for (const w of hook.split(/\s+/)) {
    if ((t + ' ' + w).trim().length > 40) break;
    t = (t + ' ' + w).trim();
  }
  return (t || hook.slice(0, 40)).replace(/[.,;:…]+$/, '').toUpperCase();
}

interface ScoreCtx { loud?: (t0: number, t1: number) => number; target: number; /** поправки к весам признаков — «вкус» человека */ taste?: number[] }

function scoreWindow(ph: Phrase[], c: ScoreCtx): { score: number; reasons: ShortReason[]; wps: number; loudRatio?: number; f: number[] } {
  const start = ph[0].start;
  const end = ph[ph.length - 1].end;
  const dur = Math.max(0.1, end - start);
  const words = ph.flatMap((p) => p.words);
  const reasons: ShortReason[] = [];
  // плотность речи: 2,8 слова в секунду — максимум
  const wps = words.length / dur;
  const density = Math.min(1, Math.max(0, (wps - 1.2) / 1.6));
  if (wps >= 2) reasons.push('dense');
  // паузы внутри — скучно
  let gaps = 0;
  for (let i = 1; i < words.length; i++) { const g = words[i].start - words[i - 1].end; if (g > 0.8) gaps += g; }
  const silence = gaps / dur;
  // крючок: первые 3 секунды
  const first = words.filter((w) => w.start - start < 3).map((w) => norm(w.text));
  let hook = 0;
  const firstText = ph[0].text;
  if (/\?/.test(firstText) || (first[0] && QUESTION.test(first[0].replace(/[?!]/g, '')))) { hook += 1; reasons.push('question'); }
  if (first.some((w) => HOOK.test(w))) { hook += 0.8; if (!reasons.includes('question')) reasons.push('hook'); }
  if (first.some((w) => /\d/.test(w))) hook += 0.5;
  if (first[0] && /^(ты|вы|you)$/.test(first[0])) hook += 0.3;
  if (first[0] && MID_START.test(first[0])) hook -= 0.7; // начало посреди мысли
  // эмоции и ключевые слова
  const excl = words.filter((w) => /!/.test(w.text)).length;
  const intense = words.filter((w) => INTENSE.test(norm(w.text))).length;
  const emotion = Math.min(1, ((excl + intense) / dur) * 6);
  if (emotion > 0.5) reasons.push('emotion');
  const nums = words.filter((w) => /\d/.test(w.text)).length;
  if (nums >= 2) reasons.push('numbers');
  const keys = Math.min(1, words.reduce((s, w) => s + keywordScore(w.text), 0) / words.length / 2.5);
  // цельность: кончается концом предложения
  const complete = (ph[ph.length - 1].ends ? 0.5 : -0.3);
  // громкость относительно всего видео
  let loud = 0;
  let loudRatio: number | undefined;
  if (c.loud) { loudRatio = c.loud(start, end); loud = Math.max(-0.4, Math.min(0.5, loudRatio - 1)); if (loud > 0.15) reasons.push('loud'); }
  // длина — ближе к середине выбранного диапазона
  const lenFit = -Math.abs(dur - c.target) / c.target * 0.4;
  // паразиты: «ну», «типа», «короче», «э-э»
  const filler = words.filter((w) => FILLER.test(norm(w.text))).length / Math.max(1, words.length);
  // развязка: шортс досматривают, если в конце — эмоция, восклицание или громче, чем в середине
  const tail = words.filter((w) => end - w.end < 3);
  let payoff = tail.some((w) => /!/.test(w.text) || INTENSE.test(norm(w.text))) ? 0.6 : 0;
  if (c.loud && loudRatio !== undefined && end - start > 6) { const lt = c.loud(Math.max(start, end - 3), end); if (lt > loudRatio * 1.15) payoff += 0.4; }
  const f = [density, silence, hook, emotion, keys, Math.min(nums, 3) / 3, complete, loud, lenFit, filler, Math.min(1, payoff)];
  const score = dot(BASE_W, f) + (c.taste ? dot(c.taste, f) : 0);
  return { score, reasons, wps, loudRatio, f };
}

/** Настройки поиска моментов. */
export interface FindOpts {
  min: number; max: number; count: number;
  /** громкость куска относительно средней по видео (1 — как обычно), если известна */
  loud?: (t0: number, t1: number) => number;
  taste?: number[];
  /** о чём искать: темы через запятую. Есть моменты про них — только они; нет — лучшие из всех */
  topic?: string;
  /** где искать, сек видео: пропустить начало стрима (заставку, «всем привет») и конец */
  from?: number; to?: number;
}

/**
 * Лучшие моменты: окна из целых фраз длиной min…max секунд, не пересекаются. Порядок — от лучшего.
 */
export function findMoments(words: Word[], o: FindOpts): ShortMoment[] {
  const lo = o.from ?? -Infinity, hi = o.to ?? Infinity;
  const ph = phrasesOf(words).filter((p) => p.start >= lo - 0.01 && p.end <= hi + 0.01);
  const topics = o.topic ? topicOf(o.topic) : [];
  const target = (o.min + o.max) / 2;
  const cands: ShortMoment[] = [];
  for (let i = 0; i < ph.length; i++) {
    // начинать с начала предложения, а не с середины
    if (i > 0 && !ph[i - 1].ends && ph[i].start - ph[i - 1].end < 0.6) continue;
    for (let j = i; j < ph.length; j++) {
      const dur = ph[j].end - ph[i].start;
      if (dur > o.max) break;
      if (dur < o.min) continue;
      const win = ph.slice(i, j + 1);
      const { score, reasons, wps, loudRatio, f } = scoreWindow(win, { loud: o.loud, target, taste: o.taste });
      const hook = hookOf(win);
      const ws = win.flatMap((p) => p.words);
      let s = score;
      let topic: string[] | undefined;
      if (topics.length) {
        // про тему — выше; тема в первые 3 секунды — это и есть крючок
        const h = topicHits(ws, topics, win[0].start);
        if (h.labels.length) { topic = h.labels; s += 0.9 * Math.min(1, h.n / 3) + (h.first ? 0.6 : 0); reasons.push('topic'); }
      }
      cands.push({ start: win[0].start, end: win[win.length - 1].end, score: s, reasons, hook, title: titleOf(hook), words: ws, wps: Math.round(wps * 10) / 10, ...(loudRatio !== undefined ? { loud: Math.round(loudRatio * 100) / 100 } : {}), f, ...(topic ? { topic } : {}) });
    }
  }
  // тема задана и про неё что-то есть — только эти моменты (нет ничего — лучшие из всех, а окно скажет об этом)
  if (topics.length && cands.some((c) => c.topic)) for (let i = cands.length - 1; i >= 0; i--) if (!cands[i].topic) cands.splice(i, 1);
  cands.sort((a, b) => b.score - a.score);
  const picked: ShortMoment[] = [];
  // «все хорошие»: без лимита по числу, но не хуже половины лучшего (и не скучные — с положительной оценкой)
  const floor = o.count >= ALL_SHORTS && cands.length ? Math.max(0.2, cands[0].score * 0.5) : -Infinity;
  for (const m of cands) {
    if (picked.length >= o.count) break;
    if (m.score < floor) break;
    if (picked.some((p) => m.start < p.end + 1 && p.start < m.end + 1)) continue;
    picked.push(m);
  }
  return picked;
}

/** «Вкус»: поправки к весам признаков и сколько раз человек выбирал. */
export interface ShortsTaste { w: number[]; n: number }
export const NO_TASTE: ShortsTaste = { w: SHORT_FEATURES.map(() => 0), n: 0 };

/**
 * Учимся на выборе: из найденных моментов человек оставил одни и снял галку с других. Поправки к весам сдвигаются
 * к признакам оставленных (средние признаки «взял» минус «не взял»), шаг уменьшается с опытом, каждая поправка —
 * не больше TASTE_MAX. Всё выбрано или всё снято — сигнала нет, вкус не меняется.
 */
export function learnTaste(t: ShortsTaste, offered: ShortMoment[], kept: ReadonlySet<number>): ShortsTaste {
  const withF = offered.map((m, i) => ({ f: m.f, keep: kept.has(i) })).filter((x): x is { f: number[]; keep: boolean } => !!x.f);
  const yes = withF.filter((x) => x.keep);
  const no = withF.filter((x) => !x.keep);
  if (!yes.length || !no.length) return t;
  const mean = (xs: { f: number[] }[], k: number) => xs.reduce((s, x) => s + x.f[k], 0) / xs.length;
  const lr = 0.35 / (1 + t.n * 0.15);
  const w = SHORT_FEATURES.map((_, k) => {
    const prev = t.w[k] ?? 0;
    const step = lr * (mean(yes, k) - mean(no, k));
    return Math.max(-TASTE_MAX, Math.min(TASTE_MAX, Math.round((prev + step) * 1000) / 1000));
  });
  return { w, n: t.n + 1 };
}

/** Громкость по форме волны (peaks 0…1 на всю длину файла): средняя куска / средняя всего файла. */
export function loudnessFrom(peaks: number[] | undefined, duration: number): ((t0: number, t1: number) => number) | undefined {
  if (!peaks?.length || duration <= 0) return undefined;
  const mean = peaks.reduce((s, v) => s + v, 0) / peaks.length;
  if (mean <= 1e-4) return undefined;
  return (t0, t1) => {
    const a = Math.max(0, Math.floor((t0 / duration) * peaks.length));
    const b = Math.min(peaks.length, Math.max(a + 1, Math.ceil((t1 / duration) * peaks.length)));
    let s = 0;
    for (let i = a; i < b; i++) s += peaks[i];
    return s / (b - a) / mean;
  };
}

/** Небольшой запас по краям, чтобы первое и последнее слово не обрезались. */
const PAD = 0.25;

/** Звуки-заминки: «э-э», «м-м», «хм» — их вырезаем, а слова вроде «ну» и «короче» оставляем (без них ломается фраза). */
const HESITATION = /^(э+|м+|э+м+|хм+|uh+|um+|uhm|erm|hmm+)$/;

/**
 * Что вырезать из шортса, чтобы он шёл плотно, как у блогеров: паузы между словами длиннее gap (от паузы остаётся
 * чуть-чуть, чтобы склейка не съела звук) и «э-э», «м-м». Время — от начала шортса; начало и конец не трогаем.
 */
export function tightCuts(words: { text: string; start: number; end: number }[], gap = 0.5): [number, number][] {
  const out: [number, number][] = [];
  const ws = words.filter((w) => w.end > w.start);
  // заминки — вместе с паузой вокруг
  const keep = ws.filter((w) => !HESITATION.test(norm(w.text)));
  for (const w of ws) {
    if (!HESITATION.test(norm(w.text))) continue;
    const prev = [...keep].reverse().find((k) => k.end <= w.start + 1e-6);
    const next = keep.find((k) => k.start >= w.end - 1e-6);
    if (!prev || !next) continue; // в начале и в конце не режем
    out.push([prev.end + 0.12, next.start - 0.1]);
  }
  for (let i = 1; i < keep.length; i++) {
    const a = keep[i - 1].end + 0.15, b = keep[i].start - 0.12;
    if (keep[i].start - keep[i - 1].end >= gap && b - a > 0.1) out.push([a, b]);
  }
  return mergeRanges(out.filter(([a, b]) => b - a > 0.08).map(([a, b]) => [Math.round(a * 1000) / 1000, Math.round(b * 1000) / 1000]));
}

/** Как собрать шортс: плотно (без пауз и «э-э») и с заголовком-крючком сверху — по умолчанию оба. */
export interface ShortOpts { tight?: boolean; title?: boolean }

/**
 * Вертикальный проект из момента: кусок видео на весь кадр, субтитры «как у блогеров», заголовок-крючок сверху
 * первые 3 секунды, паузы и «э-э» вырезаны. Имя проекта — «Шортс N — крючок».
 */
export function shortProject(asset: MediaAsset, m: ShortMoment, n: number, style: BlogStyle = BLOG_STYLES[0], opts: ShortOpts = {}): Project {
  const name = tx('Шортс {0} — {1}', n, m.hook.length > 40 ? `${m.hook.slice(0, 40).trim()}…` : m.hook);
  const t0 = Math.max(0, m.start - PAD);
  const t1 = Math.min(asset.duration || m.end + PAD, m.end + PAD);
  let p = newProject(name, '9:16');
  p = addAsset(p, asset);
  const r = addToMain(p, asset.id, 0, { in: t0, out: t1 });
  p = updateClip(r.project, r.clipId, { fit: 'cover' });
  // субтитры: слова момента, время — от начала куска
  const words = m.words.map((w) => ({ text: w.text, start: Math.max(0, w.start - t0), end: Math.max(0, w.end - t0) }));
  p = setCaptions(p, wordsToCues(words), CAPTION_STYLE, 0.6);
  p = applyBlogStyle(p, style, true);
  // заголовок-крючок
  if (opts.title !== false) {
    const title = addText(p, 0, m.title, { font: 'Montserrat', bold: true, uppercase: true, size: 64, color: '#ffffff', bgColor: '#ff3d7f', bgOpacity: 1, strokeWidth: 0, shadow: false });
    p = updateClip(title.project, title.clipId, { duration: Math.min(3, t1 - t0), y: 0.2, anim: { in: { type: 'pop', dur: 0.25 }, out: { type: 'fade', dur: 0.2 } } });
  }
  // плотно: паузы и «э-э» — долой (видео, субтитры и заголовок сдвигаются вместе)
  if (opts.tight !== false) p = cutTimeline(p, tightCuts(words));
  return p;
}
