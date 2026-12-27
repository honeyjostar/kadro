// Из токенов распознавания (с таймкодами) — слова, из слов — строки субтитров.
import type { Cue } from './timeline';

import type { Word } from './types';
export type { Word };

/**
 * tokens/timestamps — как отдаёт sherpa-onnx (символы GigaAM или BPE-кусочки Parakeet,
 * начало слова — токен, начинающийся с пробела). offset — сдвиг сегмента, segEnd — конец сегмента.
 */
export function tokensToWords(tokens: string[], timestamps: number[], offset: number, segEnd: number): Word[] {
  const words: Word[] = [];
  let cur: Word | null = null;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i].replace(/▁/g, ' ');
    const ts = (timestamps[i] ?? 0) + offset;
    const startsWord = tok.startsWith(' ') || cur === null;
    const clean = tok.trim();
    if (startsWord && clean) {
      if (cur) words.push(cur);
      cur = { text: clean, start: ts, end: ts };
    } else if (clean && cur) {
      cur.text += clean;
      // знаки препинания у Parakeet приходят отдельным токеном уже на тишине — конец слова не двигают
      if (/[\p{L}\p{N}]/u.test(clean)) cur.end = ts;
    } else if (!clean && cur) {
      // пробел-токен: слово закончилось
      words.push(cur);
      cur = null;
    }
  }
  if (cur) words.push(cur);
  // конец слова — начало следующего (но не дальше чем +0.6 с от последней буквы), конец последнего — конец сегмента
  for (let i = 0; i < words.length; i++) {
    const next = words[i + 1];
    const hard = next ? next.start : segEnd;
    words[i].end = Math.min(hard, Math.max(words[i].end + 0.12, words[i].start + 0.12), words[i].end + 0.35);
    if (words[i].end <= words[i].start) words[i].end = words[i].start + 0.05;
  }
  return words;
}

export interface CueOptions {
  maxChars: number;   // символов в строке субтитра
  maxWords: number;
  maxDuration: number;
  pauseSplit: number; // пауза между словами, после которой — новый субтитр
}

export const CUE_DEFAULTS: CueOptions = { maxChars: 32, maxWords: 6, maxDuration: 3.2, pauseSplit: 0.45 };

const textOf = (ws: Word[]) => ws.map((w) => w.text).join(' ');

function fits(ws: Word[], o: CueOptions): boolean {
  return ws.length <= o.maxWords && textOf(ws).length <= o.maxChars && ws[ws.length - 1].end - ws[0].start <= o.maxDuration;
}

/** Длинную фразу делим на минимальное число ровных кусков (по длине текста), предпочитая место после запятой. */
function splitBalanced(ws: Word[], o: CueOptions): Word[][] {
  if (ws.length <= 1 || fits(ws, o)) return [ws];
  const n = ws.length;
  // Для каждого префикса сначала минимизируем число строк, затем стоимость.
  // Будущие строки зависят лишь от места разреза. Даже длинная речь без
  // пунктуации требует O(n × maxWords) операций и O(n) памяти.
  const rows = new Uint32Array(n + 1);
  const cost = new Float64Array(n + 1);
  const from = new Uint32Array(n + 1);
  const limit = Math.max(1, Math.floor(o.maxWords) || 1);
  for (let j = 1; j <= n; j++) {
    const last = ws[j - 1];
    const bonus = j < n && /[,;:—–-]$/.test(last.text) ? 120 : 0;
    let len = 0;
    rows[j] = j + 1;
    for (let i = j - 1; i >= Math.max(0, j - limit); i--) {
      len += ws[i].text.length;
      // Одиночное слово оставляем целым, даже если оно длиннее лимита.
      if (i < j - 1) {
        len++; // пробел
        if (len > o.maxChars) break;
        if (last.end - ws[i].start > o.maxDuration) continue;
      }
      const score = cost[i] + len * len - bonus;
      // При равенстве, как и раньше, выбираем самое раннее начало строки.
      if (rows[i] + 1 < rows[j] || (rows[i] + 1 === rows[j] && score <= cost[j])) {
        rows[j] = rows[i] + 1;
        cost[j] = score;
        from[j] = i;
      }
    }
  }
  const parts: Word[][] = [];
  for (let j = n; j > 0; j = from[j]) parts.push(ws.slice(from[j], j));
  return parts.reverse();
}

export function wordsToCues(words: Word[], o: CueOptions = CUE_DEFAULTS): Cue[] {
  // 1) фразы: граница — пауза в речи или конец предложения
  const phrases: Word[][] = [];
  let buf: Word[] = [];
  for (const w of words) {
    if (buf.length) {
      const last = buf[buf.length - 1];
      if (w.start - last.end > o.pauseSplit || /[.!?…]$/.test(last.text)) { phrases.push(buf); buf = []; }
    }
    buf.push(w);
  }
  if (buf.length) phrases.push(buf);
  // 2) длинные фразы — на ровные куски
  const cues: Cue[] = phrases.flatMap((ph) => splitBalanced(ph, o)).map((g) => ({ start: g[0].start, end: g[g.length - 1].end, text: textOf(g), words: g.map((w) => ({ ...w })) }));
  // небольшой «хвост», чтобы субтитр не исчезал раньше голоса, но без наложения на следующий
  for (const c of cues) c.start = Math.max(0, c.start - 0.05);
  for (let i = 0; i < cues.length; i++) {
    const next = cues[i + 1];
    const tail = cues[i].end + 0.25;
    cues[i].end = next ? Math.max(cues[i].start + 0.05, Math.min(tail, next.start)) : tail;
  }
  return cues.filter((c) => c.text.trim().length > 0);
}

/** Если модель выдаёт только строчные буквы — делаем заглавной первую букву каждой фразы. */
export function capitalizeSegments(words: Word[], segmentStarts: Set<number>): Word[] {
  const hasUpper = words.some((w) => /[A-ZА-ЯЁ]/.test(w.text));
  if (hasUpper) return words;
  return words.map((w, i) => (segmentStarts.has(i) ? { ...w, text: w.text.charAt(0).toUpperCase() + w.text.slice(1) } : w));
}

/** Речь → отрезки, которые оставить (для «убрать паузы»). Время — в секундах исходника. */
export function speechToKeepRanges(
  speech: [number, number][], clipIn: number, clipOut: number, pad = 0.15, mergeGap = 0.35, padEnd = pad,
): [number, number][] {
  const padded = speech
    .map(([a, b]) => [Math.max(clipIn, a - pad), Math.min(clipOut, b + padEnd)] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  for (const r of padded) {
    const last = out[out.length - 1];
    if (last && r[0] - last[1] <= mergeGap) last[1] = Math.max(last[1], r[1]);
    else out.push([...r] as [number, number]);
  }
  return out;
}

/**
 * Тексту субтитра — слова со временем. Если число слов не изменилось — сохраняем тайминги,
 * иначе распределяем время по длине слов в тех же границах.
 */
export function retimeWords(text: string, old: Word[] | undefined): Word[] | undefined {
  if (!old?.length) return old;
  const toks = text.split(/\s+/).filter(Boolean);
  if (!toks.length) return [];
  if (toks.length === old.length) return old.map((w, i) => ({ ...w, text: toks[i] })); // ключевые слова и эмодзи остаются
  const a = old[0].start;
  const b = old[old.length - 1].end;
  const total = toks.reduce((n, t) => n + t.length + 1, 0);
  let pos = a;
  return toks.map((t) => {
    const d = ((t.length + 1) / total) * (b - a);
    const w = { text: t, start: Math.round(pos * 1e6) / 1e6, end: Math.round((pos + d) * 1e6) / 1e6 };
    pos += d;
    return w;
  });
}
