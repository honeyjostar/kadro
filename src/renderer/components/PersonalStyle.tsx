import { Fingerprint, Plus, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { FILTER_PRESETS } from '../../shared/color';
import { TRANSITIONS } from '../../shared/defaults';
import { tx, uiLocale } from '../../shared/i18n';
import {
  combineStyles, parseStyleHistory, personalCut, rememberStyle, sampleStyle,
  STYLE_HISTORY, type PersonalStyle,
} from '../../shared/personalStyle';
import { glDef } from '../glRegistry';
import { getState, useStore } from '../store';
import './PersonalStyle.css';

const KEY = 'kadro.personalStyle.v1';

function loadHistory(): PersonalStyle[] {
  try { return parseStyleHistory(JSON.parse(localStorage.getItem(KEY) ?? '[]')); }
  catch { return []; }
}

export function usePersonalStyle() {
  const [history, setHistory] = useState(loadHistory);
  const profile = useMemo(() => combineStyles(history), [history]);
  function save(next: PersonalStyle[]) {
    try {
      if (next.length) localStorage.setItem(KEY, JSON.stringify(next));
      else localStorage.removeItem(KEY);
    } catch { return false; }
    setHistory(next);
    const last = getState().autoLast;
    if (!next.length && last?.personal) getState().setAutoLast({ ...last, personal: undefined });
    return true;
  }
  return { history, profile, save };
}

export function PersonalCard({ active, busy, profile, choose }: {
  active: boolean; busy: boolean; profile: PersonalStyle | null; choose: () => void;
}) {
  return (
    <button className={`auto-style personal-card ${active ? 'active' : ''}`} type="button" aria-pressed={active}
      onClick={choose} disabled={busy} data-testid="auto-style-personal" title={tx('Ритм, цвет и переходы из твоих проектов')}>
      <span className="sw" aria-hidden>
        <Fingerprint size={19} />
        {profile && <span className="rhythm">{profile.seconds.map((d, i) => <i key={i} style={{ flexGrow: d }} />)}</span>}
      </span>
      <b>{tx('Мой стиль')}</b>
    </button>
  );
}

function description(profile: PersonalStyle, n: number): string {
  const sec = personalCut(profile).toLocaleString(uiLocale(), { maximumFractionDigits: 2 });
  const color = profile.color.preset === 'none' ? tx('Без фильтра') : FILTER_PRESETS.find((f) => f.id === profile.color.preset)?.label;
  const trans = profile.transitions.map((id) => TRANSITIONS.find((t) => t.type === id)?.label ?? glDef(id)?.name ?? id.slice(3));
  return [tx('Примеров — {0}', n), tx('План ≈ {0} с', sec), color, trans.join(', ') || tx('Прямые склейки')].join(' · ');
}

export function PersonalSettings({ data, busy }: { data: ReturnType<typeof usePersonalStyle>; busy: boolean }) {
  const { profile, history, save } = data;
  const project = useStore((s) => s.project);
  const sample = useMemo(() => sampleStyle(project), [project]);
  const [confirm, setConfirm] = useState(false);
  const [failed, setFailed] = useState(false);
  const known = sample && history.some((s) => JSON.stringify(s) === JSON.stringify(sample));
  const update = (next: PersonalStyle[]) => { setFailed(!save(next)); setConfirm(false); };
  return (
    <div className="personal-settings" data-testid="personal-settings">
      {profile && <div role="status" data-testid="personal-summary">{description(profile, history.length)}</div>}
      {confirm ? (
        <div className="personal-actions">
          <span>{tx('Удалить все примеры стиля?')}</span>
          <button type="button" className="btn small" disabled={busy} onClick={() => update([])} data-testid="personal-confirm">{tx('Удалить')}</button>
          <button type="button" className="btn small ghost" disabled={busy} onClick={() => setConfirm(false)}>{tx('Отмена')}</button>
        </div>
      ) : (
        <>
          <div className="hint small">{sample
            ? tx('Kadro запомнит ритм, основной фильтр, цвет и встроенные переходы. На компьютере останутся только настройки последних {0} примеров.', STYLE_HISTORY)
            : profile ? tx('Выбери файлы и собирай ролик. Для нового примера открой проект с двумя или более планами.')
              : tx('Открой проект с двумя или более планами на основной дорожке. Здесь можно запомнить его ритм, цвет и переходы.')}</div>
          <div className="personal-actions">
            {sample && <button type="button" className="btn small" disabled={busy || !!known}
              onClick={() => update(rememberStyle(history, sample))} data-testid="personal-learn">
              {!known && <Plus size={14} />}{known ? tx('Монтаж уже учтён') : tx('Запомнить текущий монтаж')}
            </button>}
            {profile && <button type="button" className="btn small ghost" disabled={busy}
              onClick={() => setConfirm(true)} data-testid="personal-reset"><RotateCcw size={13} />{tx('Сбросить')}</button>}
          </div>
        </>
      )}
      {failed && <div className="hint err" role="alert">{tx('Не удалось изменить стиль. Проверь место на диске.')}</div>}
    </div>
  );
}
