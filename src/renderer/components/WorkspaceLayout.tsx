import { Columns3 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { tx } from '../../shared/i18n';
import { fittedPanels, PANEL_MAX, PANEL_MIN } from '../../shared/workspace';
import { activateWorkspace, changeLayout, useWorkspace } from '../workspace';
import { useMenu } from './Menu';
import './WorkspaceLayout.css';

export function useWorkspaceStyle(textEdit: boolean) {
  const layout = useWorkspace(s => s.layout);
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const resize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  const { left, right, rail } = fittedPanels(layout, width, textEdit);
  const style: Record<string, string> = {
    '--ws-left': left + 'px', '--ws-right': right + 'px', '--ws-rail': rail + 'px',
  };
  for (const [track, color] of Object.entries(layout.colors)) {
    style['--' + track] = color;
    style['--' + track + '-edge'] = 'color-mix(in srgb, ' + color + ' 64%, white)';
  }
  return { style, compact: layout.compact, icons: layout.icons, tinted: Object.keys(layout.colors).length > 0 };
}

export function WorkspaceHandle({ side }: { side: 'left' | 'right' }) {
  const value = useWorkspace(s => s.layout[side]);
  const start = useRef<{ pointerId: number; x: number; size: number } | null>(null);
  const sign = side === 'left' ? 1 : -1;
  const label = side === 'left' ? tx('Ширина левой панели') : tx('Ширина свойств');
  return <div role="separator" aria-orientation="vertical" aria-label={label} tabIndex={0}
    aria-valuemin={PANEL_MIN} aria-valuemax={PANEL_MAX} aria-valuenow={value}
    className={'ws-handle ws-' + side} data-testid={'ws-handle-' + side}
    title={tx('Потяни, чтобы изменить ширину. Двойной щелчок вернёт исходный размер.')}
    onPointerDown={(e) => {
      if (!e.isPrimary || e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      start.current = { pointerId: e.pointerId, x: e.clientX, size: value };
    }}
    onPointerMove={(e) => {
      const base = start.current;
      if (base && base.pointerId === e.pointerId) changeLayout({ [side]: base.size + (e.clientX - base.x) * sign });
    }}
    onLostPointerCapture={() => { start.current = null; }}
    onDoubleClick={() => changeLayout({ [side]: 300 })}
    onKeyDown={(e) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      changeLayout({ [side]: e.key === 'Home' ? PANEL_MIN : e.key === 'End' ? PANEL_MAX : value + sign * (e.key === 'ArrowRight' ? 8 : -8) });
    }}
  />;
}

export function WorkspaceSwitcher() {
  const profiles = useWorkspace(s => s.profiles);
  const menu = useMenu();
  if (!profiles.length) return null;
  return <>
    <button className="icon-btn" title={tx('Переключить рабочее место')} aria-haspopup="menu" data-testid="ws-switch"
      onClick={e => menu.open(e, profiles.map((profile, i) => ({
        label: profile.name, testId: 'ws-quick-' + i, onClick: () => void activateWorkspace(profile),
      })))}><Columns3 size={16} /></button>
    {menu.node}
  </>;
}
