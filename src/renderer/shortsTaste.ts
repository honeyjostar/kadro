// «Вкус» в нарезке шортсов: поправки к весам признаков момента. Хранится только на этом компьютере (localStorage):
// человек снимает галки с неудачных моментов — в следующий раз похожие будут ниже, удачные — выше.
import { learnTaste, NO_TASTE, SHORT_FEATURES, type ShortMoment, type ShortsTaste } from '../shared/shorts';

const KEY = 'kadro.shortsTaste';

export function readTaste(): ShortsTaste {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) ?? 'null') as ShortsTaste | null;
    if (t && Array.isArray(t.w) && t.w.length === SHORT_FEATURES.length && t.w.every((x) => Number.isFinite(x))) return t;
  } catch { /* хранилище недоступно — без вкуса */ }
  return NO_TASTE;
}

/** Учесть выбор: что из найденного человек оставил. */
export function rememberChoice(offered: ShortMoment[], kept: ReadonlySet<number>): ShortsTaste {
  const prev = readTaste();
  const next = learnTaste(prev, offered, kept);
  if (next === prev) return prev; // всё выбрано или всё снято — учиться не на чем
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* не сохранилось — не страшно */ }
  return next;
}

export function resetTaste(): void {
  try { localStorage.removeItem(KEY); } catch { /* нечего сбрасывать */ }
}
