import { describe, expect, it } from 'vitest';
import {
  fittedPanels, moveTab, normalizeLayout, PANEL_MAX, PANEL_MIN, PROFILE_LIMIT, WORKSPACE_TABS,
  workspacePrefs, workspacePreset, type WorkspaceProfile,
} from '../../src/shared/workspace';

describe('рабочее место', () => {
  it('восстанавливает структуру после обновления и не даёт спрятать медиа', () => {
    const saved = normalizeLayout({
      order: ['audio', 'audio', 'old' as never, 'text'],
      hidden: ['media', 'audio', 'audio', 'old' as never], left: -500, right: 1200,
      colors: { audio: '#48AB52', video: 'invalid' },
    });
    expect(saved.order.slice(0, 3)).toEqual(['audio', 'text', 'media']);
    expect([...saved.order].sort()).toEqual([...WORKSPACE_TABS].sort());
    expect(saved).toMatchObject({ hidden: ['audio'], left: PANEL_MIN, right: PANEL_MAX });
    expect(saved.colors).toEqual({ audio: '#48AB52' });
    expect(normalizeLayout(null)).toEqual(workspacePreset('classic').layout);
  });

  it('перемещает раздел, не меняя сохранённую раскладку', () => {
    const { order } = normalizeLayout();
    const moved = moveTab(order, 'media', 1);
    expect(moved.slice(0, 2)).toEqual(['audio', 'media']);
    expect(moveTab(moved, 'audio', -1)).toEqual(moved);
    expect(moveTab(moved, 'audio', 1)).toEqual(order);
    expect(moveTab(order, '3d', 1)).toEqual(order);
    expect(order).toEqual(WORKSPACE_TABS);
  });

  it('не принимает пустые и повторные имена, ограничивает число профилей и исправляет поля', () => {
    const profile: WorkspaceProfile = {
      name: ' Звук ', ...workspacePreset('sound'), mode: 'simple', theme: 'light', scale: 1.1,
      wide: true, accent: 'violet', tab: 'gifs',
    };
    const profiles = [
      { ...profile, name: ' ' }, profile, { ...profile, name: 'Звук', height: 100 },
      ...Array.from({ length: 20 }, (_, i) => ({ ...profile, name: String(i), height: 610, scale: -1 })),
    ];
    const saved = workspacePrefs({ profiles });
    expect(saved.profiles).toHaveLength(PROFILE_LIMIT);
    expect(saved.profiles[0]).toEqual({ ...profile, name: 'Звук', tab: 'audio' });
    expect(saved.profiles[1]).toMatchObject({ name: '0', height: 560, scale: 1 });
    profile.layout.hidden.length = 0;
    expect(saved.profiles[0].layout.hidden).toContain('gifs');
    expect(workspacePrefs(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    expect(workspacePrefs(null)).toEqual({ layout: normalizeLayout(), profiles: [] });
  });

  it('оставляет место для плеера и не затирает размеры большого экрана', () => {
    const layout = normalizeLayout({ left: 500, right: 390 });
    const fit = fittedPanels(layout, 1024, false);
    expect(fit.left).toBeGreaterThan(fit.right);
    expect(1024 - fit.left - fit.right - fit.rail).toBeGreaterThanOrEqual(310);
    expect(fittedPanels(layout, 1600, false)).toEqual({ left: 500, right: 390, rail: 64 });
    expect(fittedPanels(normalizeLayout({ icons: true }), 1400, true)).toEqual({ left: 420, right: 300, rail: 46 });
  });

  it('даёт разные отправные точки для звука, коротких роликов и цвета', () => {
    expect(workspacePreset('sound').layout.order[0]).toBe('audio');
    expect(workspacePreset('grading').layout.order[1]).toBe('filters');
    expect(workspacePreset('shorts').layout.order[2]).toBe('captions');
    expect(workspacePreset('sound').height).toBeGreaterThan(workspacePreset('shorts').height);
  });
});
