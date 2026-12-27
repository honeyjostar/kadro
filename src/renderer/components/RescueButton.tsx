import { HeartPulse } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { createPortal } from 'react-dom';
import { tx } from '../../shared/i18n';
import { getState } from '../store';

const RescueDialog = lazy(() => import('./RescueDialog'));

export function RescueButton({ busy }: { busy: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    <button className="btn small" disabled={busy || open} data-testid="rescue-open" onClick={() => {
      const s = getState();
      if (s.recording) { s.toast(tx('Сначала останови запись голоса.')); return; }
      s.setPlaying(false);
      setOpen(true);
    }}><HeartPulse size={15} />{tx('Спасатель монтажа')}</button>
    {open && createPortal(<Suspense fallback={null}><RescueDialog close={() => setOpen(false)} /></Suspense>, document.body)}
  </>;
}
