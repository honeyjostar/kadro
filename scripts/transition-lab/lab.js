import {GlRunner} from '../../src/renderer/engine/gl';
import {parseGlsl} from '../../src/shared/gl/glsl';
const $=id=>document.getElementById(id);
const {demo,defs,symbols}=JSON.parse($('kit').textContent);
$('kit').remove();
const runner=new GlRunner();
const effects=defs.map(({file,src})=>({...parseGlsl(src),glsl:src,id:file,kind:'transition'}));
const values=effects.map(()=>({}));
const durations=[0.9,0.9,0.9];
const aspectButtons=[...document.querySelectorAll('.aspects button')];
const formats=[[1024,576],[504,896],[736,736]];
const clips=[$('clipA'),$('clipB')], picker=$('source');
const presets=[[0,1],[1,2],[2,3],[3,0]];
const titles=['Закат','Ночной город','Неон','Горы'];
let pair=[], loading=false, selected=0, compare=false, aspect=0, preset=0, fileIndex=0;
let playing=false, looping=true, rate=1, t=1.5, last=0, raf=0, toastTimer;
const maxTime=3;
const screen=$('display'), ctx=screen.getContext('2d',{alpha:false});
const layers=[0,1].map(()=>document.createElement('canvas'));
const mini=[0,1].map(()=>document.createElement('canvas'));
const clip=(x,l,h)=>Math.max(l,Math.min(x,h));
const fmt=x=>x.toFixed(2).replace('.',',');
const current=()=>effects[selected];
const icon=(x,k)=>{x.innerHTML=symbols[k]};
function toast(msg){
  $('toast').textContent=msg; $('toast').hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4200);
}
function fill(e){e.style.setProperty('--fill',(e.valueAsNumber-Number(e.min))/(Number(e.max)-Number(e.min))*100+'%')}
function paint(dest,el){
  const w=el.videoWidth||el.naturalWidth||el.width,h=el.videoHeight||el.naturalHeight||el.height;
  if(!w||!h||el.readyState<2)return;
  const scale=Math.max(dest.width/w,dest.height/h);
  const c=dest.getContext('2d',{alpha:false});
  c.fillStyle='#14131b';c.fillRect(0,0,dest.width,dest.height);
  c.drawImage(el,(dest.width-scale*w)/2,(dest.height-scale*h)/2,w*scale,h*scale);
}
function htmlVideo(spec) {
  const local=typeof spec==='object', url=local?URL.createObjectURL(spec):demo[spec];
  const video=!local||!spec.type.startsWith('image/');
  const el=video?document.createElement('video'):new Image();
  if(video){el.muted=true;el.playsInline=true;el.preload='auto'}
  const entry={el,video,url,local,name:local?spec.name:titles[spec]};
  return new Promise((resolve,reject)=>{
    const deadline=setTimeout(failed,16000);
    function failed(){
      clearTimeout(deadline);dispose(entry);
      reject(Error('Не удалось открыть файл. Выбери видео MP4 (H.264), WebM или фото JPEG / PNG.'));
    }
    function ready(){
      clearTimeout(deadline);
      if(video&&(!Number.isFinite(el.duration)||!el.videoWidth||!el.duration))return failed();
      el.onerror=el.onloadeddata=el.onload=null;
      resolve(entry);
    }
    el.onerror=failed;
    if(video)el.onloadeddata=ready;else el.onload=ready;
    el.src=url;
  });
}
function dispose({el,video,local,url}){
  el.onerror=el.onload=el.onloadeddata=el.onseeked=null;
  if(video){el.pause(); el.removeAttribute('src');el.load()}
  if(local)URL.revokeObjectURL(url);
}
function seekTime(entry,i){
  const start=(maxTime-durations[selected])/2;
  const at=i===0?t-maxTime+start+entry.el.duration:t-start;
  return clip(at,0,Math.max(0,entry.el.duration-0.034));
}
function sync(force=false){
  pair.forEach((v,i)=>{
    if(!v.video)return;
    const target=seekTime(v,i),e=v.el;
    const moving=playing&&target>0&&target<e.duration-0.034;
    if(!moving&&!e.paused)e.pause();
    const diff=Math.abs(target-e.currentTime);
    if(diff>(moving&&!force?0.11:0.004)&&(!e.seeking||force||!moving))e.currentTime=target;
    if(moving&&e.paused&&!e.seeking){
      e.playbackRate=rate;
      e.play().catch(()=>{});
    }
  });
}
function mkTile(i) {
  const tile=document.createElement('button'); tile.className='tile';tile.id='tile'+i;
  tile.innerHTML='<span class="snapshot"><canvas width="360" height="196"></canvas><kbd>'+(i+1)+'</kbd><span class="check">'+symbols.Check+'</span></span><strong></strong>';
  tile.querySelector('strong').textContent=effects[i].name;
  tile.onclick=()=>choose(i);
  $('tiles').append(tile);
  return tile;
}
const tiles=effects.map((_,i)=>mkTile(i));
function render(which,progress,w,h,src=layers){
  const done=runner.transition(effects[which],progress,src[0],src[1],w,h,values[which]);
  if(!done){
    $('busy').hidden=false;
    $('busy').textContent='Для просмотра нужен WebGL. Открой файл в Chrome или Edge с аппаратным ускорением.';
    return null;
  }
  return done;
}
function draw(thumbnails=false){
  if(pair.length!==2)return;
  const d=durations[selected];
  const p=clip((t-1.5)/d+0.5,0,1);
  pair.forEach((v,i)=>{if(!v.el.seeking)paint(layers[i],v.el)});
  const pic=compare||p===0||p===1 ? layers[p<0.5?0:1]:render(selected,p,screen.width,screen.height);
  if(pic)ctx.drawImage(pic,0,0,screen.width,screen.height);
  if(thumbnails){
    const sample=tiles[0].querySelector('canvas');
    const w=384,h=Math.max(80,Math.round(w*sample.clientHeight/Math.max(1,sample.clientWidth)));
    mini.forEach((canvas,i)=>{canvas.width=w;canvas.height=h;paint(canvas,layers[i])});
    tiles.forEach((tile,i)=>{
      const cv=tile.querySelector('canvas');
      cv.width=w;cv.height=h;
      const thumb=aspect===1 ? render(i,0.5,234,416):render(i,0.5,w,h,mini);
      if(thumb)paint(cv,thumb);
    });
  }
  $('scrub').value=String(t);fill($('scrub'));$('clock').textContent=fmt(t);
}
function showSources(){
  pair.forEach((v,i)=>{
    clips[i].querySelector('b').textContent=v.name;
    clips[i].title=(i?'Заменить второй клип · ':'Заменить первый клип · ')+v.name;
    paint(clips[i].querySelector('canvas'),v.el);
    if(v.video)v.el.onseeked=()=>{
      if(!playing&&pair.includes(v)) {
        const pos=pair.indexOf(v);
        paint(clips[pos].querySelector('canvas'),v.el);
        draw(true);
      }
    };
  });
}
function format(i){
  aspect=i;
  const [w,h]=formats[i];
  for(const canvas of [screen,...layers]){canvas.width=w;canvas.height=h}
  screen.style.setProperty('--ar',w/h);
  aspectButtons.forEach((b,j)=>b.setAttribute('aria-pressed',j===i));
  draw(true);
}
aspectButtons.forEach((b,i)=>b.onclick=()=>format(i));
function pause(){
  playing=false;last=0;cancelAnimationFrame(raf);
  pair.forEach(x=>{if(x.video)x.el.pause()});
  icon($('play'),'Play'); $('play').setAttribute('aria-label','Пуск'); $('play').title='Пуск · пробел';
}
function jump(x,thumbnails=false){
  t=clip(x,0,maxTime);sync(true);draw(thumbnails);
}
function run(now){
  if(!playing)return;
  if(now-last<30){raf=requestAnimationFrame(run);return}
  if(last)t+=Math.min(0.125,(now-last)/1000)*rate;
  last=now;
  if(t>=maxTime){
    if(!looping){pause();jump(maxTime);return}
    t%=maxTime;
  }
  sync();draw();raf=requestAnimationFrame(run);
}
function play(){
  if(loading||pair.length!==2||!runner.available)return;
  if(playing){pause();return}
  if(t>=maxTime-0.01)t=0;
  playing=true;last=0;
  icon($('play'),'Pause'); $('play').setAttribute('aria-label','Пауза');$('play').title='Пауза · пробел';
  raf=requestAnimationFrame(run);
}
async function loadPair(sources){
  if(loading)return;
  pause();loading=true;
  $('play').disabled=true;$('busy').textContent='Готовлю видео…';$('busy').hidden=false;
  const result=await Promise.allSettled(sources.map((source,i)=>source==null?pair[i]:htmlVideo(source)));
  const fail=result.find(x=>x.status==='rejected');
  loading=false;
  if(fail){
    result.forEach(o=>{if(o.status==='fulfilled'&&o.value&&!pair.includes(o.value))dispose(o.value)});
    $('busy').hidden=pair.length===2;$('play').disabled=pair.length!==2;
    if(pair.length)toast(fail.reason.message);else $('busy').textContent=fail.reason.message;return;
  }
  const next=result.map(x=>x.value);
  for(const v of pair)if(!next.includes(v))dispose(v);
  pair=next;
  $('busy').hidden=true;$('play').disabled=false;
  showSources();jump(1.5,true);
}
function chooseFiles(list,i) {
  const items=Array.from(list).slice(0,2);
  if(!items.length||loading)return;
  if(items.some(f=>!/^video\/|^image\/(png|jpe?g|webp|avif|bmp)$/i.test(f.type)&&!/\.(m4v|mp4|mov|webm|mkv|avi)$/i.test(f.name))){
    toast('Выбери видео или фото JPG, PNG, WebP, BMP или AVIF.');return;
  }
  if(items.length>1)loadPair(items);
  else {const args=pair.length===2?[null,null]:presets[preset].slice();args[i]=items[0];loadPair(args)}
}
clips.forEach((b,i)=>{
  b.onclick=()=>{fileIndex=i;picker.value='';picker.click()};
  b.ondragover=e=>{e.preventDefault();b.classList.add('hot')};
  b.ondragleave=()=>b.classList.remove('hot');
  b.ondrop=e=>{e.preventDefault();e.stopPropagation();b.classList.remove('hot');chooseFiles(e.dataTransfer.files,i)};
});
picker.onchange=()=>chooseFiles(picker.files,fileIndex);
window.ondragover=e=>e.preventDefault();
window.ondrop=e=>{e.preventDefault();chooseFiles(e.dataTransfer.files,0)};
$('examples').onclick=()=>{if(!loading){preset=(preset+1)%presets.length;loadPair(presets[preset])}};
$('swap').onclick=()=>{if(!loading&&pair.length===2){pause();pair.reverse();showSources();jump(1.5,true)}};
$('scrub').oninput=e=>{pause();jump(e.target.valueAsNumber)};
$('play').onclick=$('stage').onclick=play;
$('loop').onclick=()=>{$('loop').setAttribute('aria-pressed',looping=!looping)};
$('rate').onclick=()=>{
  rate=rate===1?0.5:rate===0.5?0.25:1;
  $('rate').textContent=String(rate).replace('.',',')+'×';
  pair.forEach(x=>{if(x.video)x.el.playbackRate=rate});
};
function mode(showCut){
  compare=showCut;
  $('save').disabled=compare;
  $('save').title=compare?'Для сохранения выбери один из трёх переходов':'';
  $('compare').setAttribute('aria-pressed',compare);
  tiles.forEach((x,i)=>x.setAttribute('aria-pressed',!compare&&i===selected));
  draw();
}
$('compare').onclick=()=>mode(!compare);
function tweak(){
  if(playing)pause();
  mode(false);
  if(Math.abs(t-1.5)>durations[selected]*0.43)t=1.5;
  jump(t,true);
}
function durationUI(){
  const v=durations[selected];
  $('seconds').textContent=fmt(v)+' с';
  $('duration').value=v;fill($('duration'));
  $('scrub').parentNode.style.setProperty('--gap',(50-50*v/maxTime)+'%');
}
$('duration').oninput=e=>{durations[selected]=e.target.valueAsNumber;durationUI();tweak()};
const hex=v=>'#'+v.map(x=>Math.round(x*255).toString(16).padStart(2,'0')).join('');
function makeControl(pr){
  const value=values[selected][pr.name]??pr.value;
  const row=document.createElement(pr.color?'div':'label');
  row.className='param';
  row.innerHTML='<span class="attributes"><span></span><output></output></span>';
  row.querySelector('span span').textContent=pr.label;
  const out=row.querySelector('output');
  const input=document.createElement('input');input.setAttribute('aria-label',pr.label);
  if(pr.color){
    const sw=document.createElement('div');sw.className='colors';
    const set=(s,change)=>{
      input.value=s;out.textContent=s.toUpperCase();
      for(const b of sw.querySelectorAll('button'))b.setAttribute('aria-pressed',s===b.title);
      if(change){values[selected][pr.name]=s.slice(1).match(/../g).map(x=>parseInt(x,16)/255);tweak()}
    };
    for(const s of [hex(pr.value),'#ff3e86','#20e5db','#6190ff','#cc6bff','#ffe28c']){
      const b=document.createElement('button');b.style.background=s;b.title=s;b.setAttribute('aria-label',s);
      b.onclick=()=>set(s,true);sw.append(b);
    }
    input.type='color';input.oninput=()=>set(input.value,true);sw.append(input);row.append(sw);set(hex(value),false);
  } else {
    input.type='range';input.min=pr.min;input.max=pr.max;input.step=pr.name==='flutes'?1:0.01;input.value=value;
    const update=()=>{out.textContent=pr.name==='flutes'?input.value:Math.round(100*input.valueAsNumber)+' %';fill(input)};
    input.oninput=()=>{values[selected][pr.name]=input.valueAsNumber;update();tweak()};
    row.append(input);update();
  }
  $('params').append(row);
}
function choose(i){
  selected=i;
  $('name').textContent=current().name;$('desc').textContent=current().description;
  $('params').replaceChildren();current().params.forEach(makeControl);
  durationUI();mode(false);
  if(!playing)jump(1.5,true);
}
$('reset').onclick=()=>{values[selected]={};durations[selected]=0.9;choose(selected);toast('Настройки перехода сброшены')};
$('save').onclick=()=>{
  let src=current().glsl, filename=current().id;
  const custom=values[selected];
  if(Object.keys(custom).length){
    const decimal=v=>Number.isInteger(v)?v.toFixed(1):String(Number(v.toFixed(5)));
    for(const [key,value] of Object.entries(custom)){
      const val=Array.isArray(value)?'vec3('+value.map(decimal).join(', ')+')':decimal(value);
      const re=new RegExp('(uniform (?:float|vec3) '+key+'; // = )[^\\r\\n]+');
      if(!re.test(src)){toast('Не удалось сохранить параметр');return}
      src=src.replace(re,(_,head)=>head+val);
    }
    let id=0;
    for(const ch of src)id=(Math.imul(id,31)+ch.charCodeAt(0))>>>0;
    const stamp=id.toString(36).toUpperCase().padStart(5,'0').slice(-5);
    filename=filename.slice(0,-5)+'-'+stamp+'.glsl';
    src=src.replace('// Name: '+current().name,'// Name: '+current().name+' · '+stamp);
  }
  const uri=URL.createObjectURL(new Blob([src],{type:'text/plain;charset=utf-8'}));
  const link=document.createElement('a');link.download=filename;link.href=uri;
  document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(uri),30000);
  toast('Перетащи '+filename+' в Kadro и задай '+fmt(durations[selected])+' с на стыке.');
};
$('how').onclick=()=>{pause();$('guide').showModal()};
$('ok').onclick=$('close').onclick=()=>$('guide').close();
document.onvisibilitychange=()=>{if(document.hidden)pause()};
let resizeWait;
window.onresize=()=>{clearTimeout(resizeWait);resizeWait=setTimeout(()=>draw(true),100)};
document.onkeydown=e=>{
  if($('guide').open||e.altKey||e.ctrlKey||e.metaKey||e.repeat||e.target.type==='color')return;
  if(e.code==='Space'){e.preventDefault();play()}
  else if(e.key==='0')mode(!compare);
  else if(['1','2','3'].includes(e.key))choose(Number(e.key)-1);
  else if(['ArrowLeft','ArrowRight'].includes(e.key)&&e.target.type!=='range'){
    e.preventDefault();pause();jump(t+(e.key==='ArrowRight'?1:-1)/30);
  }
};
format(0);choose(0);pause();loadPair(presets[0]);
