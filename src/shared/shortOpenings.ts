// «Три начала». Режем только начало реплики, порядок фраз и конец остаются прежними.
import { phrasesOf, shortTiming, type MomentPicker, type ShortMoment } from './shorts';
import { mapTime } from './textEdit';

export const OPENING_SECONDS = 5;
export interface OpeningChoice { start: number; reveal?: number }
export interface ShortOpening {
  moment: ShortMoment;
  quote: string;
  letter: string;
  allowed: boolean;
}

// У субтитров есть упреждение 50 мс. Оставляем запас ещё в несколько кадров.
// Проверяем уже сжатую речь, иначе при удалении пауз ответ может попасть в начало.
function lateEnough(timing: ReturnType<typeof shortTiming>, reveal: number) {
  return mapTime(reveal - timing.t0, timing.cuts) >= OPENING_SECONDS + 0.15;
}

/** Привязываем защиту к исходной реплике, а не к позиции после монтажа.
 * Смена цели может занять место перед исходным отрывком. В этом случае
 * возвращаем исходное начало, сохраняя защиту и выбранный финал. */
export function openingPlan(pick: MomentPicker, source: ShortMoment, neighbours: ShortMoment[], tight: boolean, choice?: OpeningChoice) {
  const candidates = pick.openings(source, neighbours);
  const original = shortTiming(source, tight);
  const phrases = phrasesOf(source.words);
  const boundaries = phrases.filter((ph, i) => {
    if (!i || !lateEnough(original, ph.start)) return false;
    const prev = phrases[i - 1];
    // Подпись после границы должна начинаться новой строкой при любом стиле,
    // в том числе если расшифровка заканчивает фразу закрывающей кавычкой.
    return prev.end <= ph.start && (ph.start - prev.end > 0.5 || /[.!?…]$/.test(prev.text));
  });
  const reveal = boundaries.find((p) => p.start === choice?.reveal)?.start;
  const options = candidates.map((m, i): ShortOpening => {
    const first = (i ? phrasesOf(m.words) : phrases)[0];
    const quote = first.text.trim();
    const allowed = reveal === undefined || (first.end <= reveal && lateEnough(i ? shortTiming(m, tight) : original, reveal));
    // Не обрываем цитату на восьмом слове (в том числе перед отрицанием).
    // Длинная реплика остаётся в субтитрах без отдельной плашки.
    const title = first.ends && quote.length <= 40 && allowed ? quote.toUpperCase() : '';
    return { moment: { ...m, title }, quote, letter: 'ABC'[i], allowed };
  });
  const current = options.find((o) => o.allowed && o.moment.start === choice?.start) ?? options[0];
  return { options, boundaries, reveal, current };
}
