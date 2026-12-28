import { ArrowDown, ArrowUp, Columns3, Eye, EyeOff, RotateCcw, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { tx } from '../../shared/i18n';
import {
  moveTab, PANEL_MAX, PANEL_MIN, PROFILE_LIMIT, TRACK_COLORS, WORKSPACE_TABS,
  workspacePreset, type WorkspacePreset,
} from '../../shared/workspace';
import { getState, useStore } from '../store';
import { activateWorkspace, changeLayout, removeWorkspace, saveWorkspace, useWorkspace } from '../workspace';
import { Slider, Toggle } from './controls';
import { TABS } from './LeftPanel';
import './WorkspaceSettings.css';

export function SettingsJump() {
  const title = tx('Перейти к разделу');
  return <select className="input ws-jump" aria-label={title} data-testid="settings-jump" value=""
    onChange={e => {
      const field = e.currentTarget;
      const section = field.closest('.settings-modal')?.querySelector('[data-testid="' + field.value + '"]');
      section?.scrollIntoView({ block: 'start' });
    }}>
    <option value="" disabled>{title}</option>
    <option value="lang">{tx('Язык и оформление')}</option>
    <option value="ws-settings">{tx('Рабочее место')}</option>
    <option value="duck-sec">{tx('Звук')}</option>
    <option value="plugins">{tx('Плагины')}</option>
    <option value="hw">{tx('Компьютер')}</option>
    <option value="perf-sec">{tx('Производительность')}</option>
    <option value="models">{tx('Модели ИИ')}</option>
    <option value="cache">{tx('Кэш')}</option>
    <option value="help">{tx('Помощь')}</option>
  </select>;
}

function Profiles() {
  const profiles = useWorkspace(s => s.profiles);
  const [name, setName] = useState('');
  const [deleting, setDeleting] = useState('');
  const current = name.trim();
  const exists = profiles.some(p => p.name === current);
  const full = !exists && profiles.length >= PROFILE_LIMIT;
  return <>
    <form className="ws-save" onSubmit={e => {
      e.preventDefault();
      if (current && !full && saveWorkspace(current)) {
        setName('');
        setDeleting('');
        getState().toast(tx('Профиль «{0}» сохранён', current), 'ok');
      }
    }}>
      <input className="input" value={name} onChange={e => setName(e.target.value)} maxLength={32}
        aria-label={tx('Имя профиля')} placeholder={tx('Имя профиля')} data-testid="ws-name" />
      <button className="btn primary" type="submit" disabled={!current || full} data-testid="ws-save">
        <Save size={14} />{exists ? tx('Обновить профиль') : tx('Сохранить профиль')}
      </button>
    </form>
    <p className="hint">{full ? tx('Достигнут лимит в {0} профилей. Обнови один из них или удали ненужный.', PROFILE_LIMIT)
      : tx('Профиль запомнит раскладку, режим, тему, акцент и масштаб на этом компьютере. Переключай профили рядом с шестерёнкой.')}</p>
    {profiles.length > 0 && <div className="ws-profiles">
      {profiles.map((p, i) => <div key={p.name} className="ws-profile">
        <button className="btn small" title={tx('Применить профиль «{0}»', p.name)} data-testid={'ws-profile-' + i}
          onClick={() => { setDeleting(''); setName(p.name); void activateWorkspace(p); }}><span>{p.name}</span></button>
        {deleting === p.name ? <>
          <button className="btn small danger" onClick={() => {
            if (removeWorkspace(p.name) && current === p.name) setName('');
            setDeleting('');
          }} data-testid={'ws-confirm-' + i}>{tx('Удалить')}</button>
          <button className="btn small ghost" onClick={() => setDeleting('')}>{tx('Отмена')}</button>
        </> : <button className="icon-btn" title={tx('Удалить профиль «{0}»', p.name)}
          onClick={() => setDeleting(p.name)} data-testid={'ws-delete-' + i}><Trash2 size={14} /></button>}
      </div>)}
    </div>}
  </>;
}

function Panels() {
  const layout = useWorkspace(s => s.layout);
  const height = useStore(s => s.tlHeight);
  return <details>
    <summary data-testid="ws-panels">{tx('Размеры и плотность')}</summary>
    <div className="ws-sizes">
      <Slider label={tx('Ширина левой панели')} min={PANEL_MIN} max={PANEL_MAX} step={1} format={String} testId="ws-left"
        value={layout.left} onChange={left => changeLayout({ left })} onReset={() => changeLayout({ left: 300 })} />
      <Slider label={tx('Ширина свойств')} min={PANEL_MIN} max={PANEL_MAX} step={1} format={String} testId="ws-right"
        value={layout.right} onChange={right => changeLayout({ right })} onReset={() => changeLayout({ right: 300 })} />
      <Slider label={tx('Высота таймлайна')} min={180} max={560} step={1} format={String} testId="ws-height"
        value={height} onChange={v => getState().setTlHeight(v)} onReset={() => getState().setTlHeight(300)} />
      <Toggle label={tx('Компактные панели')} on={layout.compact} onChange={compact => changeLayout({ compact })} testId="ws-compact" />
    </div>
    <p className="hint">{tx('Потяни границу панели в редакторе. Двойной щелчок вернёт исходный размер. В узком окне панели сожмутся автоматически.')}</p>
  </details>;
}

function Sections() {
  const { order, hidden, icons } = useWorkspace(s => s.layout);
  const simple = useStore(s => s.uiMode === 'simple');
  return <details>
    <summary data-testid="ws-sections">{tx('Порядок и видимость разделов')}</summary>
    {simple && <p className="hint">{tx('Боковое меню появится в режиме «Про».')}</p>}
    <Toggle label={tx('Только значки')} on={icons} onChange={v => changeLayout({ icons: v })} testId="ws-icons" />
    <div className="ws-list">
      {order.map((id, i) => {
        const { label, icon } = TABS.find(t => t.id === id)!;
        const off = hidden.includes(id);
        const visibility = off ? tx('Показать раздел «{0}»', label) : tx('Скрыть раздел «{0}»', label);
        return <div key={id} className="ws-item" data-hidden={off}>
          <span>{icon}{label}</span>
          <button className="icon-btn" title={tx('Поднять «{0}» выше', label)} disabled={!i} data-testid={'ws-up-' + id}
            onClick={() => changeLayout({ order: moveTab(order, id, -1) })}><ArrowUp size={15} /></button>
          <button className="icon-btn" title={tx('Опустить «{0}» ниже', label)} disabled={i === order.length - 1} data-testid={'ws-down-' + id}
            onClick={() => changeLayout({ order: moveTab(order, id, 1) })}><ArrowDown size={15} /></button>
          <button className="icon-btn" disabled={id === 'media'} title={id === 'media' ? tx('Медиа всегда под рукой') : visibility}
            data-testid={'ws-hide-' + id} onClick={() => changeLayout({ hidden: off ? hidden.filter(t => t !== id) : [...hidden, id] })}>
            {off ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </div>;
      })}
    </div>
    <button className="btn ghost small" onClick={() => changeLayout({ hidden: [], order: [...WORKSPACE_TABS], icons: false })}>
      <RotateCcw size={13} />{tx('Вернуть все разделы')}
    </button>
  </details>;
}

function TrackPalette() {
  const colors = useWorkspace(s => s.layout.colors);
  const defaults = getComputedStyle(document.documentElement);
  const labels = { video: tx('Видео'), overlay: tx('Наложение'), audio: tx('Аудио'), textclip: tx('Текст'), caption: tx('Субтитры') };
  return <details>
    <summary data-testid="ws-colors">{tx('Цвета дорожек')}</summary>
    <div className="ws-colors">
      {TRACK_COLORS.map(id => {
        const base = defaults.getPropertyValue('--' + id).trim();
        return <label key={id}>
          <input type="color" data-testid={'ws-color-' + id} value={colors[id] ?? (/^#[a-f\d]{6}$/i.test(base) ? base : '#555555')}
            onChange={e => changeLayout({ colors: { ...colors, [id]: e.currentTarget.value } })} />
          {labels[id]}
        </label>;
      })}
    </div>
    <button className="btn ghost small" onClick={() => changeLayout({ colors: {} })} data-testid="ws-color-reset">
      <RotateCcw size={13} />{tx('Взять цвета из темы')}
    </button>
  </details>;
}

export function WorkspaceSettings() {
  const presets: [WorkspacePreset, string][] = [
    ['classic', tx('Классика')], ['shorts', tx('Шортсы')], ['grading', tx('Цвет')], ['sound', tx('Звук')],
  ];
  return <section className="settings-sec ws-settings" data-testid="ws-settings">
    <b><Columns3 size={14} />{tx('Рабочее место')}</b>
    <div className="ws-presets">
      {presets.map(([id, label]) => <button key={id} className={'ws-preset ws-' + id} data-testid={'ws-preset-' + id} onClick={() => {
        const preset = workspacePreset(id);
        const s = getState();
        if (!changeLayout({ ...preset.layout, colors: useWorkspace.getState().layout.colors }, true)) return;
        s.setWide(false);
        s.setTlHeight(preset.height);
        s.toast(tx('Раскладка «{0}» применена', label), 'ok');
      }}>
        <span aria-hidden="true"><i /><i /><i /><i /></span>{label}
      </button>)}
    </div>
    <Panels />
    <Sections />
    <TrackPalette />
    <Profiles />
  </section>;
}
