import { create } from 'zustand';
import { tx } from '../shared/i18n';
import {
  normalizeLayout, workspacePrefs, type WorkspaceLayout, type WorkspacePrefs, type WorkspaceProfile,
} from '../shared/workspace';
import { api, getState } from './store';

const key = 'kadro.workspace.v1';
function load(): WorkspacePrefs {
  try { return workspacePrefs(JSON.parse(localStorage.getItem(key) ?? 'null')); }
  catch { return workspacePrefs(null); }
}

export const useWorkspace = create<WorkspacePrefs>(() => load());

function write(next: Partial<WorkspacePrefs>) {
  try { localStorage.setItem(key, JSON.stringify({ ...useWorkspace.getState(), ...next })); }
  catch { getState().toast(tx('Не удалось сохранить рабочее место на этом компьютере'), 'err'); return false; }
  useWorkspace.setState(next);
  return true;
}

export function changeLayout(patch: Partial<WorkspaceLayout>, start = false) {
  const layout = normalizeLayout({ ...useWorkspace.getState().layout, ...patch });
  if (!write({ layout })) return false;
  const s = getState();
  if (start || layout.hidden.includes(s.leftTab)) s.setLeftTab(layout.order.find(tab => !layout.hidden.includes(tab)) ?? 'media');
  return true;
}

export function saveWorkspace(name: string) {
  const s = getState();
  const { layout, profiles } = useWorkspace.getState();
  const p: WorkspaceProfile = {
    name: name.trim(), layout, tab: s.leftTab, height: s.tlHeight, mode: s.uiMode, theme: s.themePref, wide: s.wide,
    scale: s.appearance.uiScale, accent: s.appearance.accent,
  };
  const existing = profiles.findIndex(it => it.name === p.name);
  const updated = existing === -1 ? [...profiles, p] : profiles.map((it, i) => i === existing ? p : it);
  const next = workspacePrefs({ layout, profiles: updated });
  return next.profiles.some(it => it.name === p.name) && write({ profiles: next.profiles });
}

export function removeWorkspace(name: string) {
  return write({ profiles: useWorkspace.getState().profiles.filter(p => p.name !== name) });
}

export async function activateWorkspace(profile: WorkspaceProfile) {
  const s = getState();
  if (s.appearance.accent !== profile.accent || s.appearance.uiScale !== profile.scale) {
    try {
      const result = await api.setAppearance({ accent: profile.accent, uiScale: profile.scale });
      if (!result.appearance) throw Error();
      s.setAppearance(result.appearance);
    } catch { s.toast(tx('Не удалось переключить оформление'), 'err'); return; }
  }
  if (!changeLayout(profile.layout)) return;
  if (s.themePref !== profile.theme) s.setThemePref(profile.theme);
  s.setUiMode(profile.mode);
  s.setWide(profile.wide);
  s.setTlHeight(profile.height);
  s.setLeftTab(profile.tab);
  s.toast(tx('Рабочее место «{0}»', profile.name), 'ok');
}
