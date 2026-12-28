import { tx } from '../../shared/i18n';
import { Activity, FolderOpen, FilePlus2, House, Keyboard, Monitor, Moon, Package, Save, Search, Settings, Sun, Upload } from 'lucide-react';
import type { ThemePref } from '../../shared/ipc';
import type { ReactNode } from 'react';
import { newProjectAction, openProject, packProjectAction, saveProject } from '../actions';
import { renameProject } from '../../shared/timeline';
import { getState, useStore } from '../store';
import { LogoMark } from './Home';
import { WorkspaceSwitcher } from './WorkspaceLayout';
import { onWindows, Seg } from './controls';

export const THEMES: Record<ThemePref, { label: string; short: string; icon: ReactNode; next: ThemePref }> = {
  dark: { label: tx('Тёмная тема'), short: tx('Тёмная'), icon: <Moon size={15} />, next: 'light' },
  light: { label: tx('Светлая тема'), short: tx('Светлая'), icon: <Sun size={15} />, next: 'system' },
  system: onWindows()
    ? { label: tx('Тема как в Windows'), short: tx('Как в Windows'), icon: <Monitor size={15} />, next: 'dark' }
    : { label: tx('Тема как в системе'), short: tx('Как в системе'), icon: <Monitor size={15} />, next: 'dark' },
};

export function TopBar() {
  const name = useStore((s) => s.project.name);
  const dirty = useStore((s) => s.dirty);
  const path = useStore((s) => s.projectPath);
  const commit = useStore((s) => s.commit);
  const setExportOpen = useStore((s) => s.setExportOpen);
  const setHome = useStore((s) => s.setHome);
  const themePref = useStore((s) => s.themePref);
  const setThemePref = useStore((s) => s.setThemePref);
  const th = THEMES[themePref];
  const uiMode = useStore((s) => s.uiMode);
  const monOpen = useStore((s) => s.monOpen);
  return (
    <header className="topbar">
      <button className="logo logo-btn" onClick={() => setHome(true)} title={tx('Главный экран: новый проект, мои проекты, демо, шаблоны')}><LogoMark />Kadro</button>
      <button className="btn ghost small" onClick={() => setHome(true)} data-testid="home-open-btn"><House size={14} />{tx('Главная')}</button>
      <input
        className="project-name" value={name} aria-label={tx('Название проекта')} data-testid="project-name"
        onChange={(e) => commit((p) => renameProject(p, e.target.value), 'rename')}
      />
      <span className="saved-state">{dirty ? (path ? tx('Есть несохранённые изменения') : tx('Черновик сохраняется автоматически')) : path ? tx('Сохранено') : ''}</span>
      <div className="spacer" />
      <div className="mode-switch" title={tx('Простой режим — только главное. «Про» — все инструменты: ключевые кадры, маски, кривые, группы, маркеры')}>
        <Seg value={uiMode} onChange={(v) => getState().setUiMode(v)} testId="ui-mode"
          options={[{ value: 'simple', label: tx('Простой') }, { value: 'pro', label: tx('Про') }]} />
      </div>
      <button className="btn ghost small search-btn" title={tx('Поиск по всему: эффекты, переходы, фильтры, команды (Ctrl+K)')} onClick={() => getState().setSearchOpen(true)} data-testid="topbar-search"><Search size={14} />{tx('Поиск')}<kbd>Ctrl+K</kbd></button>
      <button className="btn ghost small" title={onWindows() ? tx('{0}. Нажми, чтобы переключить: тёмная → светлая → как в Windows', th.label) : tx('{0}. Нажми, чтобы переключить: тёмная → светлая → как в системе', th.label)}
        onClick={() => setThemePref(th.next)} data-testid="theme-btn">{th.icon}<span className="tb-label">{th.short}</span></button>
      <WorkspaceSwitcher />
      <button className="icon-btn" title={tx('Настройки: тема, цвет акцента, значок программы, размер интерфейса, своё оформление')} onClick={() => getState().setSettingsOpen(true)} data-testid="topbar-settings"><Settings size={16} /></button>
      <button className={`icon-btn ${monOpen ? 'on' : ''}`} title={tx('Нагрузка ПК: процессор, память, видеокарта и температуры — и что из дел Kadro грузит сильнее')} onClick={() => getState().setMonOpen(!monOpen)} data-testid="topbar-sysmon" aria-pressed={monOpen}><Activity size={16} /></button>
      <button className="icon-btn" title={tx('Горячие клавиши (F1)')} onClick={() => getState().setKeysOpen(true)} data-testid="topbar-keys"><Keyboard size={16} /></button>
      <button className="btn ghost small" title={tx('Новый пустой проект. Текущий не пропадёт — он останется в «Моих проектах»')} onClick={() => void newProjectAction()}><FilePlus2 size={15} /><span className="tb-label">{tx('Новый')}</span></button>
      <button className="btn ghost small" title={tx('Открыть проект .kadro или добавить видео, фото, звук')} onClick={() => void openProject()}><FolderOpen size={15} /><span className="tb-label">{tx('Открыть')}</span></button>
      <button className="btn ghost small" title={tx('Сохранить проект (Ctrl+S)')} onClick={() => void saveProject()}><Save size={15} /><span className="tb-label">{tx('Сохранить')}</span></button>
      <button className="icon-btn" title={tx('Собрать проект в папку: проект, видео, музыка, шрифты и плагины вместе — чтобы открыть на другом компьютере')} onClick={() => void packProjectAction()} data-testid="topbar-pack"><Package size={16} /></button>
      <button className="btn primary" data-testid="export-open" onClick={() => setExportOpen(true)}><Upload size={15} />{tx('Экспорт')}</button>
    </header>
  );
}
