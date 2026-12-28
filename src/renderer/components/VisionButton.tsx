import { Clapperboard, ScanSearch } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { tx } from '../../shared/i18n';
import { getState } from '../store';

const VisionStudio = lazy(() => import('./VisionStudio'));

export function VisionButton({ director = false }: {director?: boolean}) {
  const [open,setOpen]=useState(false);
  return <>
    <button className="btn small block" style={{marginBottom:8}} data-testid={director?'director-open':'vision-open'}
      onClick={()=>{ getState().setPlaying(false); setOpen(true); }}>
      {director ? <Clapperboard size={15}/> : <ScanSearch size={15}/>}
      {director ? tx('Режиссёр по команде') : tx('Kadro Vision · Найти кадр')}
    </button>
    {open && <Suspense fallback={null}><VisionStudio director={director} close={()=>setOpen(false)} /></Suspense>}
  </>;
}
