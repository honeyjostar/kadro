import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { videoSource } from '../../shared/ai';
import { effectiveColor, isIdentity, svgFilterMarkup } from '../../shared/color';
import { scopeBins, vectorAt, SCOPE_H, SCOPE_W, type Look, type Scope } from '../../shared/colorStudio';
import { tx } from '../../shared/i18n';
import { sourceTimeAt } from '../../shared/timeline';
import type { MediaAsset, MediaClip } from '../../shared/types';
import { GradeProcessor, lutFor, onLutLoaded } from '../engine/grade';
import { api } from '../store';

// Плеер и Color Studio используют одну формулу и свои буферы. Один GL-контекст на все варианты.
let processor: GradeProcessor | undefined;
const readLut = (path: string) => api.readLut(path).catch(() => null);
type Frame = { path: string; seconds: number; image: HTMLImageElement | null };

/** Ползунок показывает реальный кадр клипа до его эффектов, титров и наложений. */
export function useColorFrame(clip: MediaClip, asset: MediaAsset, time: number) {
  const [frame, setFrame] = useState<Frame>();
  const processed = videoSource(clip);
  const still = asset.kind === 'image' && !processed;
  const path = processed?.path || (still ? asset.previewPath : asset.path) || asset.path;
  const at = Math.max(0, sourceTimeAt(clip,time) - (processed?.offset ?? 0));
  const seconds = still ? 0 : asset.loop && asset.duration ? at % asset.duration : at;
  const width = Math.max(64, Math.round(880*Math.min(1, (asset.width || 1)/(asset.height || 1))));
  useEffect(() => {
    let current = true;
    const timer = window.setTimeout(async () => {
      try {
        const file = still ? path : (await api.grabFrames([{ path, t:seconds }], width))[0];
        if (!file) throw new Error('Empty frame');
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.src = api.mediaUrl(file);
        await image.decode();
        if (current) setFrame({ path, seconds, image });
      } catch {
        if (current) setFrame({ path, seconds, image:null });
      }
    }, 110);
    return () => { current = false; clearTimeout(timer); };
  }, [path, seconds, still, width]);
  return frame?.path === path && frame.seconds === seconds ? frame.image : undefined;
}

export function GradeFrame({ image, look, id, measure }: {
  image: HTMLImageElement; look?: Look; id: string; measure?: (pixels: ImageData) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [loaded, setLoaded] = useState(0);
  const scale = Math.min(1, 880/Math.max(image.naturalWidth,image.naturalHeight));
  const w = Math.max(1, Math.round(image.naturalWidth*scale)), h = Math.max(1, Math.round(image.naturalHeight*scale));
  const basic = look && effectiveColor(look.color);
  const markup = basic && !isIdentity(basic) ? svgFilterMarkup(id, basic) : '';
  const path = look?.grade?.lut?.path;
  const cube = lutFor(path, readLut);
  useLayoutEffect(() => onLutLoaded(() => setLoaded(n => n+1)), []);
  useLayoutEffect(() => {
    const layer = canvas.current!;
    const ctx = layer.getContext('2d',{willReadFrequently:true})!;
    ctx.clearRect(0,0,w,h);
    ctx.filter = markup ? 'url(#' + id + ')' : 'none';
    ctx.drawImage(image, 0,0,w,h);
    ctx.filter = 'none';
    if (look) {
      processor ??= new GradeProcessor();
      processor.apply(layer, look.grade ?? {}, cube, look.color);
    }
    if (measure) measure(ctx.getImageData(0,0,w,h));
  }, [w,h,image,look,cube,id,markup,measure,loaded]);
  return <>
    {markup && <svg width="0" height="0" aria-hidden><defs dangerouslySetInnerHTML={{__html:markup}} /></svg>}
    <canvas ref={canvas} width={w} height={h} data-testid={id}/>
    {path && !cube && <span className="cs-no-lut">{tx('Просмотр без LUT')}</span>}
  </>;
}

const targets: [number, number, number, string][] = [
  [191,0,0,'R'],[191,191,0,'Y'],[0,191,0,'G'],[0,191,191,'C'],[0,0,191,'B'],[191,0,191,'M']
];
const rgbColors = [[255,99,104],[103,232,145],[101,165,255]];
const waveColor = [180,225,249], vectorColor = [118,255,194];
const labels: Record<Scope,string> = { wave:'Waveform', parade:'RGB Parade', vector:tx('Векторскоп') };

function drawScope(ctx: CanvasRenderingContext2D, pixels: ImageData, mode: Scope) {
  const vector = mode === 'vector';
  const w = vector ? SCOPE_H : SCOPE_W;
  const h = SCOPE_H;
  const bins = scopeBins(mode,pixels.data,pixels.width);
  const field = ctx.createImageData(w,h);
  for (let i=0; i<bins.length; i++) {
    if (!bins[i]) continue;
    const color = mode === 'wave' ? waveColor : vector ? vectorColor : rgbColors[Math.floor((i%w)*3/w)];
    field.data.set(color,i*4);
    field.data[i*4+3] = Math.min(255,47 + Math.log2(bins[i])*33);
  }
  ctx.putImageData(field,0,0);
  ctx.strokeStyle = '#d1d6e840';
  ctx.fillStyle = '#d1d6e8';
  ctx.lineWidth = 1;
  ctx.font = '10px monospace';
  if (!vector) {
    ctx.beginPath();
    for (let i=0; i<=4; i++) {
      const y = Math.floor((h-1)*i/4) + .5;
      ctx.moveTo(0,y); ctx.lineTo(w,y);
      ctx.fillText(String(100 - i*25),3,Math.max(11,y-3));
    }
    if (mode === 'parade') {
      for (let i=1;i<3;i++) {
        const x = w*i/3+.5;
        ctx.moveTo(x,0); ctx.lineTo(x,h);
      }
    }
    ctx.stroke();
    return;
  }
  const m = h/2;
  for (const radius of [m*.33,m*.66,m-1]) {
    ctx.beginPath(); ctx.arc(m,m,radius,0,2*Math.PI); ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(0,m); ctx.lineTo(w,m); ctx.moveTo(m,0); ctx.lineTo(m,h); ctx.stroke();
  ctx.strokeStyle = '#e8b17fa3';
  ctx.beginPath(); ctx.moveTo(m,m); ctx.lineTo(m*.39,m*.21); ctx.stroke();
  ctx.textAlign = 'center';
  for (const [r,g,b,label] of targets) {
    const [x,y] = vectorAt(r,g,b);
    ctx.strokeStyle = 'rgb(' + [r+55,g+55,b+55].join(',') + ')';
    ctx.strokeRect(x-4,y-4,8,8);
    ctx.fillText(label,x,y>m ? y+14 : y-8);
  }
}

export function ColorScopes({pixels}: {pixels: ImageData | null}) {
  const [mode,setMode] = useState<Scope>('wave');
  const chart = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = chart.current!.getContext('2d')!;
    if (pixels) drawScope(ctx,pixels,mode);
    else ctx.clearRect(0,0,SCOPE_W,SCOPE_H);
  },[mode,pixels]);
  return <section className="cs-scopes">
    <div className="seg">
      {(['wave','parade','vector'] as Scope[]).map(k =>
        <button type="button" className={k === mode ? 'active' : ''} aria-pressed={k === mode}
          key={k} data-testid={'scope-'+k} onClick={() => setMode(k)}>{labels[k]}</button>)}
    </div>
    <div className="cs-chart">
      <canvas ref={chart} width={mode === 'vector' ? SCOPE_H : SCOPE_W} height={SCOPE_H}
        aria-label={labels[mode]} data-testid="scope-canvas" />
    </div>
    <p>{mode === 'wave' ? tx('Яркость по ширине кадра, от чёрного до белого.')
      : mode === 'parade' ? tx('Слева направо — красный, зелёный, синий.')
      : tx('В центре серый. Линия отмечает направление оттенков кожи.')}</p>
  </section>;
}
