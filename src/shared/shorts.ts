// Нарезка длинного видео (стрим, подкаст, влог) в шортсы: по распознанной речи ищем лучшие моменты —
// крючок в начале, цельные фразы, плотная речь, эмоции, громкость — и собираем из каждого вертикальный проект
// с субтитрами «как у блогеров» и заголовком-крючком. Чистые функции — тестируются без программы.
import { tx, uiLocale } from './i18n';
import { CAPTION_STYLE, newProject } from './defaults';
import { wordsToCues } from './captions';
import { BLOG_STYLES, applyBlogStyle, keywordScore, type BlogStyle } from './blogCaptions';
import blogWords from './blogWords.json';
import { addAsset, addText, addToMain, setCaptions, updateClip } from './timeline';
import { cutTimeline, mergeRanges } from './textEdit';
import type { MediaAsset, Project, Word } from './types';

export interface Phrase { start: number; end: number; words: Word[]; text: string; /** конец предложения: знак или долгая пауза после */ ends: boolean }

export type ShortGoal = 'auto' | 'qa' | 'tips' | 'emotion';
export type ShortReason = 'hook' | 'question' | 'answer' | 'steps' | 'dense' | 'emotion' | 'loud' | 'numbers' | 'action' | 'peak' | 'topic';
export interface ShortMoment {
  start: number; end: number; score: number; hook: string; title: string; reasons: ShortReason[]; words: Word[];
  /** Сколько тишины можно оставить с краёв, не захватив слова соседней реплики. */
  padding?: [number, number];
  /** Слов в секунду и громкость к средней по видео — для «почему этот момент». */
  wps?: number; loud?: number;
  /** Признаки момента (порядок — SHORT_FEATURES): на них учится «вкус». */
  f?: number[];
  /** Какие слова темы («о чём искать») есть в моменте. */
  topic?: string[];
}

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
  if (m.reasons.includes('answer')) parts.push(tx('следом идёт пояснение'));
  if (m.reasons.includes('steps')) parts.push(tx('есть пошаговые действия'));
  if (m.reasons.includes('dense') && m.wps) parts.push(tx('плотная речь — {0} слова в секунду', m.wps.toLocaleString(uiLocale(), { maximumFractionDigits: 1 })));
  if (m.reasons.includes('emotion')) parts.push(tx('эмоции и восклицания'));
  if (m.reasons.includes('numbers')) parts.push(tx('есть цифры — их досматривают'));
  if (m.reasons.includes('loud') && m.loud) parts.push(tx('громче обычного на {0}%', Math.round((m.loud - 1) * 100)));
  if (m.reasons.includes('action')) parts.push(tx('много движения'));
  if (m.reasons.includes('peak')) parts.push(tx('самый громкий миг'));
  if (!parts.length) parts.push(tx('подходит по длительности'));
  return parts.join(', ');
}

export const REASON_LABEL: Record<ShortReason, string> = {
  hook: tx('цепляет с первых слов'), question: tx('вопрос в начале'), dense: tx('плотная речь'),
  answer: tx('вопрос с пояснением'), steps: tx('пошаговые действия'),
  emotion: tx('эмоции'), loud: tx('громче обычного'), numbers: tx('цифры'),
  action: tx('много движения'), peak: tx('самый громкий миг'), topic: tx('про твою тему'),
};

const norm = (w: string) => w.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}?!]/gu, '');
const QUESTION = /^(как|почему|зачем|что|чего|сколько|кто|где|когда|какой|какая|какое|какие|разве|неужели|how|why|what|who|when|where|which|is|are|do|does|can)$/;
const HOOK = /^(никогда|всегда|секрет|главн|самы|самое|ошибк|правд|лайфхак|топ|лучш|худш|запомни|смотри|представь|представьте|внимание|стоп|важн|запрещ|шок|реальн|никто|все|каждый|never|always|secret|mistake|best|worst|truth|stop|nobody|everyone|imagine|listen)/;
const INTENSE = /^(очень|реально|вообще|офигеть|жесть|капец|невероятн|безумн|огромн|дико|ужасн|обалде|класс|круто|вау|ого|ахах|хаха|ха$|блин|amazing|crazy|insane|huge|wow|omg|literally|absolutely|incredible)/;
const MID_START = /^(и|а|но|или|потому|поэтому|то|так|ну|короче|типа|вот|э+|эм+|and|but|or|so|because|then|um+|uh+|well|okay)$/;
/** Слова-паразиты: много их — кусок вялый, его пролистнут. */
const FILLER = /^(ну|типа|короче|э+|эм+|мм+|ээм|блин|um+|uh+|uhm|erm|hmm+)$/;
const STEP = /^(сначала|сперва|затем|далее|напоследок|наконец|вопервых|вовторых|втретьих|first|second|then|next|finally)$/;
const COMMAND = /^(открой|выбери|нажми|введи|поставь|проверь|запусти|включи|выключи|добавь|перенеси|сохрани|сделай|попробуй)(те)?$|^(click|select|open|press|enter|choose|drag|enable|disable|save|check|add)$/;
const UNFINISHED = /^(и|или|но|чтобы|потому|если|хотя|поэтому|без|для|из|на|под|при|про|от|к|в|с|не|and|or|but|so|because|if|to|of|for|the|a|an|with|without|in)$/;
const END = /[.!?…]["'»”)]*$/;
const plain = (s: string) => norm(s).replace(/[?!]/g, '');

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
    const ends = END.test(last.text) || !next || next.start - last.end >= 0.8;
    out.push({ start: buf[0].start, end: last.end, words: buf, text: buf.map((w) => w.text).join(' '), ends });
    buf = [];
  };
  words.forEach((w, i) => {
    if (buf.length && (w.start - buf[buf.length - 1].end >= gap || END.test(buf[buf.length - 1].text))) flush(w);
    buf.push(w);
    if (i === words.length - 1) flush();
  });
  return out;
}

/** GigaAM может вернуть сплошную речь без пунктуации. Только если фраза не влезает
 * целиком, ищем внутри неё передышку, запятую или начало следующего шага. */
function splitLong(p: Phrase, min: number, max: number): Phrase[] {
  const dur = p.end - p.start;
  if (dur <= max || p.words.length < 2) return [p];
  const margin = Math.min(min, dur * 0.42);
  let at = 0, best = -Infinity;
  for (let i = 1; i < p.words.length; i++) {
    const a = p.words[i - 1], b = p.words[i];
    if (a.end - p.start < margin || p.end - b.start < margin) continue;
    const balance = Math.abs((a.end + b.start) - (p.start + p.end)) / dur;
    if (balance > 0.4) continue;
    const strength = b.start - a.end + (/[,;:—]$/.test(a.text) ? 0.35 : 0)
      + (STEP.test(plain(b.text)) ? 0.35 : 0) - (UNFINISHED.test(plain(a.text)) ? 1 : 0) - balance;
    if (strength > best) { best = strength; at = i; }
  }
  if (!at) return [p];
  const part = (ws: Word[], ends: boolean) => splitLong({
    start: ws[0].start, end: ws[ws.length - 1].end, text: ws.map((w) => w.text).join(' '), words: ws, ends,
  }, min, max);
  return [...part(p.words.slice(0, at), false), ...part(p.words.slice(at), p.ends)];
}

function isQuestion(p: Phrase): boolean {
  return p.text.includes('?') || (!END.test(p.text) && QUESTION.test(plain(p.words[0].text)));
}

function hasSteps(tokens: string[]): boolean {
  const signs = new Set<string>(), commands = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    const w = tokens[i];
    if (COMMAND.test(w)) commands.add(w);
    if (STEP.test(w) || (/^(первый|второй|третий|четвертый)$/.test(w) && /^шаг$/.test(tokens[i + 1]))) signs.add(w);
    if (signs.size >= 2 || commands.size >= 2) return true;
  }
  return false;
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

interface ScoreCtx {
  loud?: (t0: number, t1: number) => number; target: number; taste?: number[];
  /** Одно слово участвует во многих окнах. Словарь и нормализация нужны один раз. */
  stats: Map<Word, { token: string; key: number }>;
}

function scoreWindow(ph: Phrase[], words: Word[], c: ScoreCtx): { score: number; reasons: ShortReason[]; wps: number; loudRatio?: number; f: number[] } {
  const start = ph[0].start;
  const end = ph[ph.length - 1].end;
  const dur = Math.max(0.1, end - start);
  const tokens = words.map((w) => c.stats.get(w)!.token);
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
  const first = tokens.filter((_, i) => words[i].start - start < 3);
  let hook = 0;
  let inlineAnswer = false;
  if (isQuestion(ph[0])) {
    hook += 1;
    reasons.push('question');
    const reply = ph[1];
    // В быстрой речи без пунктуации ответ может начинаться сразу после вопроса.
    inlineAnswer = !END.test(ph[0].text) && ph[0].words.some((_, i) =>
      i >= 3 && i + 3 < ph[0].words.length && /^(потому|поскольку|ответ|because)$/.test(tokens[i]));
    if (inlineAnswer || (reply && reply.start - ph[0].end <= 4 && !isQuestion(reply) && reply.words.length >= 3 && reply.ends)) {
      reasons.push('answer');
    }
  }
  if (hasSteps(tokens)) reasons.push('steps');
  if (first.some((w) => HOOK.test(w))) { hook += 0.8; if (!reasons.includes('question')) reasons.push('hook'); }
  if (first.some((w) => /\d/.test(w))) hook += 0.5;
  if (first[0] && /^(ты|вы|you)$/.test(first[0])) hook += 0.3;
  if (first[0] && MID_START.test(first[0])) hook -= 0.7; // начало посреди мысли
  // эмоции и ключевые слова
  const excl = words.filter((w) => /!/.test(w.text)).length;
  const intense = tokens.filter((w) => INTENSE.test(w)).length;
  const emotion = Math.min(1, ((excl + intense) / dur) * 6);
  if (emotion > 0.5) reasons.push('emotion');
  const nums = words.filter((w) => /\d/.test(w.text)).length;
  if (nums >= 2) reasons.push('numbers');
  const keys = Math.min(1, words.reduce((s, w) => s + c.stats.get(w)!.key, 0) / words.length / 2.5);
  // Не заканчивать подводкой к новой мысли или вопросом, оставив ответ за кадром.
  const last = ph[ph.length - 1];
  const open = (isQuestion(last) && !(ph.length === 1 && inlineAnswer)) || /[,:;—]$/.test(last.text) || UNFINISHED.test(tokens[tokens.length - 1]);
  const complete = open ? -0.9 : last.ends ? 0.5 : -0.3;
  // громкость относительно всего видео
  let loud = 0;
  let loudRatio: number | undefined;
  if (c.loud) { loudRatio = c.loud(start, end); loud = Math.max(-0.4, Math.min(0.5, loudRatio - 1)); if (loud > 0.15) reasons.push('loud'); }
  // длина — ближе к середине выбранного диапазона
  const lenFit = -Math.abs(dur - c.target) / c.target * 0.4;
  // паразиты: «ну», «типа», «короче», «э-э»
  const filler = tokens.filter((w) => FILLER.test(w)).length / Math.max(1, words.length);
  // развязка: шортс досматривают, если в конце — эмоция, восклицание или громче, чем в середине
  const tail = words.filter((w) => end - w.end < 3);
  let payoff = tail.some((w) => /!/.test(w.text) || INTENSE.test(norm(w.text))) ? 0.6 : 0;
  if (c.loud && loudRatio !== undefined && end - start > 6) { const lt = c.loud(Math.max(start, end - 3), end); if (lt > loudRatio * 1.15) payoff += 0.4; }
  const f = [density, silence, hook, emotion, keys, Math.min(nums, 3) / 3, complete, loud, lenFit, filler, Math.min(1, payoff)];
  const score = dot(BASE_W, f) + (c.taste ? dot(c.taste, f) : 0) + (reasons.includes('answer') ? 0.35 : 0);
  return { score, reasons, wps, loudRatio, f };
}

/** Настройки поиска моментов. */
export interface FindOpts {
  min: number; max: number; count: number;
  goal?: ShortGoal;
  /** громкость куска относительно средней по видео (1 — как обычно), если известна */
  loud?: (t0: number, t1: number) => number;
  taste?: number[];
  /** о чём искать: темы через запятую. Есть моменты про них — только они; нет — лучшие из всех */
  topic?: string;
  /** где искать, сек видео: пропустить начало стрима (заставку, «всем привет») и конец */
  from?: number; to?: number;
}

// Повторные дубли могут быть записаны в разных концах файла. Сравниваем соседние
// пары значимых слов, сохраняя различия в цифрах, отрицаниях и начале вопроса.
const STOP = new Set(blogWords.stop);
function fingerprint(m: ShortMoment) {
  const tokens = m.words.map((w) => plain(w.text));
  const facts = tokens.filter((t) => /\d/.test(t) || /^(не|нет|нельзя|без|no|not|never|without|один|два|три|четыре|пять|one|two|three|four|five)$/.test(t)).join(' ');
  const content = tokens.filter((t) => t && !STOP.has(t) && !FILLER.test(t) && !QUESTION.test(t)).map(stemOf);
  const pairs = new Set(content.slice(1).map((w, i) => content[i] + ' ' + w));
  return { facts, pairs, lead: new Set(content.slice(0, 5)) };
}
type Print = ReturnType<typeof fingerprint>;

function similarTake(a: Print, b: Print): boolean {
  if (a.facts !== b.facts || Math.min(a.pairs.size, b.pairs.size) < 4) return false;
  const overlap = (x: Set<string>, y: Set<string>) => {
    let common = 0;
    for (const w of x) if (y.has(w)) common++;
    return 2 * common / (x.size + y.size);
  };
  return overlap(a.lead, b.lead) >= 0.6 && overlap(a.pairs, b.pairs) >= 0.8;
}

export const GOAL_REASON = { qa: 'answer', tips: 'steps', emotion: 'emotion' } as const;
export interface MomentPicker {
  (goal: ShortGoal): ShortMoment[];
  /** Уже оценённые окна с общим финалом, включая исходное. */
  openings(source: ShortMoment, neighbours: ShortMoment[]): ShortMoment[];
}

/** Смена цели работает с теми же окнами: заново слушать видео и считать признаки не нужно. */
export function prepareMoments(words: Word[], o: FindOpts): MomentPicker {
  const lo = o.from ?? -Infinity, hi = o.to ?? Infinity;
  const ph = phrasesOf(words).flatMap((p) => splitLong(p, o.min, o.max));
  const topics = o.topic ? topicOf(o.topic) : [];
  const stats: ScoreCtx['stats'] = new Map();
  for (const w of words) stats.set(w, { token: plain(w.text), key: keywordScore(w.text) });
  const ctx = { loud: o.loud, target: (o.min + o.max) / 2, taste: o.taste, stats };
  const cands: ShortMoment[] = [];
  for (let i = 0; i < ph.length; i++) {
    if (ph[i].start < lo - 0.01) continue;
    if (ph[i].start >= hi) break;
    for (let j = i; j < ph.length; j++) {
      const dur = ph[j].end - ph[i].start;
      if (dur > o.max || ph[j].end > hi + 0.01) break;
      // Не соединяем два сюжета через длинную тишину ради нужного хронометража.
      if (j > i && ph[j].start - ph[j - 1].end > 6) break;
      if (dur < o.min) continue;
      const win = ph.slice(i, j + 1);
      const ws = win.flatMap((p) => p.words);
      const { score, reasons, wps, loudRatio, f } = scoreWindow(win, ws, ctx);
      const hook = hookOf(win);
      let s = score;
      if (i > 0 && !ph[i - 1].ends) s -= 0.45;
      let topic: string[] | undefined;
      if (topics.length) {
        const h = topicHits(ws, topics, win[0].start);
        if (h.labels.length) { topic = h.labels; s += 0.9 * Math.min(1, h.n / 3) + (h.first ? 0.6 : 0); reasons.push('topic'); }
      }
      const start = ph[i].start, end = ph[j].end;
      const before = Math.max(0, Math.min(PAD, start - lo, start - (ph[i - 1]?.end ?? -Infinity)));
      const after = Math.max(0, Math.min(PAD, hi - end, (ph[j + 1]?.start ?? Infinity) - end));
      cands.push({ start, end, padding: [before, after], score: s, reasons, hook, title: titleOf(hook),
        words: ws, wps: Math.round(wps * 10) / 10, ...(loudRatio !== undefined ? { loud: Math.round(loudRatio * 100) / 100 } : {}),
        f, ...(topic ? { topic } : {}) });
    }
  }
  const ranked = cands.some((m) => m.topic) ? cands.filter((m) => m.topic) : cands;
  ranked.sort((a, b) => b.score - a.score);
  // «Все хорошие» — не хуже половины лучшего и с положительной оценкой.
  const floor = o.count >= ALL_SHORTS && ranked.length ? Math.max(0.2, ranked[0].score * 0.5) : -Infinity;
  const eligible = ranked.filter((m) => m.score >= floor);
  const pick = (goal: ShortGoal) => {
    const match = (m: ShortMoment) => goal !== 'auto' && m.reasons.includes(GOAL_REASON[goal]);
    const order = goal === 'auto' ? eligible : [...eligible.filter(match), ...eligible.filter((m) => !match(m))];
    const picked: ShortMoment[] = [];
    const prints: Print[] = [];
    const repeats: ShortMoment[] = [];
    for (const m of order) {
      if (picked.length >= o.count) break;
      if (picked.some((p) => m.start < p.end + 1 && p.start < m.end + 1)) continue;
      // Иначе вместо отброшенного дубля в список вернётся его же середина без первых фраз.
      if (repeats.some((p) => Math.min(p.end, m.end) - Math.max(p.start, m.start) >= (m.end - m.start) * 0.6)) continue;
      const current = fingerprint(m);
      if (prints.some((p) => similarTake(current, p))) { repeats.push(m); continue; }
      picked.push(m);
      prints.push(current);
    }
    return picked;
  };
  // При обычном отборе пересекающиеся окна отбрасываются. Для сравнения
  // начал, наоборот, нужен ровно тот же финал и та же последовательность слов.
  const cleanStarts = new Set(ph.filter((p, i) => {
    const prev = ph[i - 1];
    if (prev && (!prev.ends || prev.end > p.start || UNFINISHED.test(plain(prev.words.at(-1)!.text)))) return false;
    return p.ends && !MID_START.test(plain(p.words[0].text)) && !UNFINISHED.test(plain(p.words.at(-1)!.text));
  }).map((p) => p.start));
  const openings = (source: ShortMoment, neighbours: ShortMoment[]) => {
    // Не заимствуем материал предыдущего шортса, даже если его временно сняли с отбора.
    const after = neighbours.reduce((a, m) => m.end < source.start ? Math.max(a, m.end + 1) : a, -Infinity);
    const pool = ranked.filter((m) => m.end === source.end && m.start >= after && cleanStarts.has(m.start)
      && Math.abs(m.start - source.start) <= 15 && m.words.at(-1) === source.words.at(-1));
    const kind = (m: ShortMoment) => m.reasons.find((r) => ['question', 'hook', 'emotion', 'numbers'].includes(r));
    const chosen = [source];
    // Сначала пробуем разные типы вступления. Повтор одного дубля не считаем вариантом.
    for (const diverse of [true, false]) for (const m of pool) {
      if (chosen.length >= 3) return chosen;
      if (diverse && chosen.some((c) => kind(c) === kind(m))) continue;
      if (chosen.some((c) => Math.abs(c.start - m.start) < 0.8 || plain(c.hook) === plain(m.hook))) continue;
      chosen.push(m);
    }
    return chosen;
  };
  return Object.assign(pick, { openings });
}

/**
 * Лучшие моменты: окна из целых фраз длиной min…max секунд, не пересекаются. Порядок — от лучшего.
 */
export function findMoments(words: Word[], o: FindOpts): ShortMoment[] {
  return prepareMoments(words, o)(o.goal ?? 'auto');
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

/** Одно преобразование времени для защиты развязки, предпросмотра и сборки. */
export function shortTiming(m: ShortMoment, tight: boolean) {
  const t0 = Math.max(0, m.start - (m.padding?.[0] ?? PAD));
  const words = m.words.map((w) => ({ text: w.text, start: Math.max(0, w.start - t0), end: Math.max(0, w.end - t0) }));
  return { t0, words, cuts: tight ? tightCuts(words) : [] };
}

/**
 * Вертикальный проект из момента: кусок видео на весь кадр, субтитры «как у блогеров», заголовок-крючок сверху
 * первые 3 секунды, паузы и «э-э» вырезаны. Имя проекта — «Шортс N — крючок».
 */
export function shortProject(asset: MediaAsset, m: ShortMoment, n: number, style: BlogStyle = BLOG_STYLES[0], opts: ShortOpts = {}): Project {
  const name = tx('Шортс {0} — {1}', n, m.hook.length > 40 ? `${m.hook.slice(0, 40).trim()}…` : m.hook);
  const { t0, words, cuts } = shortTiming(m, opts.tight !== false);
  const t1 = Math.min(asset.duration || m.end + PAD, m.end + (m.padding?.[1] ?? PAD));
  let p = newProject(name, '9:16');
  p = addAsset(p, asset);
  const r = addToMain(p, asset.id, 0, { in: t0, out: t1 });
  p = updateClip(r.project, r.clipId, { fit: 'cover' });
  // субтитры: слова момента, время — от начала куска
  p = setCaptions(p, wordsToCues(words), CAPTION_STYLE, 0.6);
  p = applyBlogStyle(p, style, true);
  // заголовок-крючок
  if (opts.title !== false && m.title) {
    const title = addText(p, 0, m.title, { font: 'Montserrat', bold: true, uppercase: true, size: 64, color: '#ffffff', bgColor: '#ff3d7f', bgOpacity: 1, strokeWidth: 0, shadow: false });
    p = updateClip(title.project, title.clipId, { duration: Math.min(3, t1 - t0), y: 0.2, anim: { in: { type: 'pop', dur: 0.25 }, out: { type: 'fade', dur: 0.2 } } });
  }
  // плотно: паузы и «э-э» — долой (видео, субтитры и заголовок сдвигаются вместе)
  if (cuts.length) p = cutTimeline(p, cuts);
  return p;
}
