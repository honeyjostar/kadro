import { RotateCcw } from 'lucide-react';
import type { ReactNode } from 'react';
import { tx, txData } from '../../shared/i18n';
import { setTransition } from '../../shared/timeline';
import type { MediaClip } from '../../shared/types';
import { glDef } from '../glRegistry';
import { useStore } from '../store';
import { ColorField, Slider } from './controls';

const rgbToHex = (rgb: number[]) =>
  '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const hexToRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** У переходов Kadro и плагинов показываем поля, описанные в GLSL через @range и @color. */
export function TransitionParams({ clip, preview }: { clip: MediaClip; preview: ReactNode }) {
  const commit = useStore((s) => s.commit);
  const tr = clip.transitionOut;
  const def = glDef(tr?.type);
  if (!tr || !def) return null;
  const fields = def.params.filter((p) =>
    (p.type === 'float' && p.min !== undefined && p.max !== undefined && p.min < p.max) ||
    (p.type === 'vec3' && p.color));
  if (!fields.length) return null;

  // Сброс сохраняет длительность и скрытые параметры плагина. Каждая ручка имеет свой ключ истории.
  const change = (name?: string, value?: number | number[]) => {
    const params = { ...tr.params };
    if (!name) for (const p of fields) delete params[p.name];
    else if (value === undefined) delete params[name];
    else params[name] = value;
    const next = { ...tr, params: Object.keys(params).length ? params : undefined };
    commit((p) => setTransition(p, clip.id, next), name && value !== undefined ? `trp-${clip.id}-${tr.type}-${name}` : undefined);
  };
  return (
    <div className="ai-card fx-gl" data-testid="tr-params">
      <div className="field-row">
        <div style={{ width: 82, flexShrink: 0 }}>{preview}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h4 style={{ overflowWrap: 'anywhere' }}>{def.name}</h4>
          <button className="btn small ghost" data-testid="tr-reset" onClick={() => change()}
            disabled={!fields.some((p) => tr.params?.[p.name] !== undefined)}>
            <RotateCcw size={12} />{tx('Сбросить')}
          </button>
        </div>
      </div>
      {fields.map(({ name, label, type, min, max, value }) => {
        const title = txData(label) ?? name;
        const current = tr.params?.[name] ?? value;
        if (type === 'vec3' && Array.isArray(current) && current.length === 3) {
          return <ColorField key={name} label={title} value={rgbToHex(current)} onChange={(v) => change(name, hexToRgb(v))} />;
        }
        if (typeof current !== 'number' || min === undefined || max === undefined) return null;
        const count = (tr.type === 'gl:KadroGlass' && name === 'flutes') || (tr.type === 'gl:KadroBlocks' && name === 'columns');
        const digits = count ? 0 : Math.max(0, Math.min(6, Math.ceil(-Math.log10((max - min) / 100))));
        return <Slider key={name} label={title} min={min} max={max} step={10 ** -digits} value={current}
          format={(v) => v.toFixed(digits)} testId={`tr-param-${name}`} onChange={(v) => change(name, v)}
          onReset={() => change(name)} />;
      })}
    </div>
  );
}
