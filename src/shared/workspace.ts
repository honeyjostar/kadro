// Настройки монтажной хранятся отдельно от проекта. Профиль — снимок, а не
// ссылка на текущую раскладку: после экспериментов к нему можно вернуться.
import { normalizeAppearance, type AccentId } from './appearance';
import type { ThemePref } from './ipc';
import type { UiMode } from './uiMode';

export const WORKSPACE_TABS = ['media', 'audio', 'text', 'gifs', 'captions', 'effects', 'transitions', 'filters', 'ai', 'templates', '3d'] as const;
export type WorkspaceTab = typeof WORKSPACE_TABS[number];
export const TRACK_COLORS = ['video', 'overlay', 'audio', 'textclip', 'caption'] as const;
type TrackColor = typeof TRACK_COLORS[number];
export const PANEL_MIN = 288;
export const PANEL_MAX = 520;
export const PROFILE_LIMIT = 10;

export interface WorkspaceLayout {
  left: number;
  right: number;
  compact: boolean;
  icons: boolean;
  order: WorkspaceTab[];
  hidden: WorkspaceTab[];
  colors: Partial<Record<TrackColor, string>>;
}

export interface WorkspaceProfile {
  name: string;
  layout: WorkspaceLayout;
  tab: WorkspaceTab;
  height: number;
  theme: ThemePref;
  accent: AccentId;
  scale: number;
  mode: UiMode;
  wide: boolean;
}

export interface WorkspacePrefs {
  layout: WorkspaceLayout;
  profiles: WorkspaceProfile[];
}

const bounded = (n: unknown, min: number, max: number) =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : 300;

const validTabs = (arr: unknown) => Array.isArray(arr)
  ? [...new Set(arr.filter((id): id is WorkspaceTab => WORKSPACE_TABS.includes(id)))] : [];

/** Новые вкладки остаются видимыми даже в сохранённых раскладках старых версий. */
export function normalizeLayout(value: Partial<WorkspaceLayout> | null = {}): WorkspaceLayout {
  const x = value ?? {};
  const old = validTabs(x.order);
  const order = [...old, ...WORKSPACE_TABS.filter(id => !old.includes(id))];
  const colors: WorkspaceLayout['colors'] = {};
  for (const id of TRACK_COLORS) {
    const color = x.colors?.[id];
    if (typeof color === 'string' && /^#[a-f\d]{6}$/i.test(color)) colors[id] = color;
  }
  return {
    left: bounded(x.left, PANEL_MIN, PANEL_MAX), right: bounded(x.right, PANEL_MIN, PANEL_MAX),
    compact: x.compact === true, icons: x.icons === true,
    order, hidden: validTabs(x.hidden).filter(id => id !== 'media'), colors,
  };
}

export function workspacePrefs(value: Partial<WorkspacePrefs> | null): WorkspacePrefs {
  const profiles: WorkspaceProfile[] = [];
  if (Array.isArray(value?.profiles)) {
    for (const p of value.profiles) {
      if (typeof p?.name !== 'string') continue;
      const name = p.name.trim().slice(0, 32);
      if (!name || profiles.some(it => it.name === name)) continue;
      const { accent, uiScale } = normalizeAppearance({ accent: p.accent, uiScale: p.scale });
      const layout = normalizeLayout(p.layout);
      const visible = layout.order.filter(id => !layout.hidden.includes(id));
      profiles.push({
        name, layout, tab: visible.includes(p.tab) ? p.tab : visible[0], height: bounded(p.height, 180, 560),
        theme: p.theme === 'light' || p.theme === 'system' ? p.theme : 'dark',
        mode: p.mode === 'simple' ? 'simple' : 'pro', wide: p.wide === true, accent, scale: uiScale,
      });
      if (profiles.length === PROFILE_LIMIT) break;
    }
  }
  return { layout: normalizeLayout(value?.layout), profiles };
}

export function moveTab(order: WorkspaceTab[], tab: WorkspaceTab, delta: -1 | 1) {
  const i = order.indexOf(tab);
  if (i < 0 || !order[i + delta]) return order;
  const next = [...order];
  [next[i], next[i + delta]] = [next[i + delta], next[i]];
  return next;
}

/** Профиль большого экрана не должен перекрывать плеер на ноутбуке. */
export function fittedPanels(layout: WorkspaceLayout, width: number, textEdit: boolean) {
  const left = textEdit ? Math.max(420, layout.left) : layout.left;
  const rail = layout.icons ? 46 : 64;
  const room = Math.max(0, width - rail - 310 - 2 * PANEL_MIN);
  const ratio = Math.min(1, room / Math.max(1, left + layout.right - 2 * PANEL_MIN));
  return {
    left: PANEL_MIN + Math.floor((left - PANEL_MIN) * ratio),
    right: PANEL_MIN + Math.floor((layout.right - PANEL_MIN) * ratio),
    rail,
  };
}

export type WorkspacePreset = 'classic' | 'shorts' | 'grading' | 'sound';
export function workspacePreset(id: WorkspacePreset) {
  if (id === 'shorts') return { height: 212, layout: normalizeLayout({
    compact: true, order: ['media', 'templates', 'captions', 'text', 'ai', 'audio'], hidden: ['3d'],
  }) };
  if (id === 'grading') return { height: 210, layout: normalizeLayout({
    left: 288, right: 388, icons: true, order: ['media', 'filters', 'effects', 'ai', 'transitions'],
    hidden: ['3d', 'gifs', 'audio', 'templates', 'text', 'captions'],
  }) };
  if (id === 'sound') return { height: 400, layout: normalizeLayout({
    left: 350, compact: true, order: ['audio', 'media', 'captions', 'ai'], hidden: ['3d', 'gifs', 'effects', 'filters'],
  }) };
  return { height: 300, layout: normalizeLayout() };
}
