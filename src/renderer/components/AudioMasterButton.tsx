import { AudioLines } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { createPortal } from 'react-dom';
import { tx } from '../../shared/i18n';
import { getState } from '../store';

const AudioMaster = lazy(() => import('./AudioMaster'));

export function AudioMasterButton() {
  const [open,setOpen] = useState(false);
  return <>
    <button className="btn small block" data-testid="audio-master-open" disabled={open} onClick={()=>{
      const s = getState();
      if (s.recording) { s.toast(tx('Сначала останови запись голоса.')); return; }
      s.setPlaying(false);
      setOpen(true);
    }}><AudioLines size={16}/>Audio Master</button>
    {open && createPortal(<Suspense fallback={null}><AudioMaster close={()=>setOpen(false)} /></Suspense>, document.body)}
  </>;
}
