// Kadro's cinema prime. Lathed barrel, independent focus rings and coated optics.
// One indexed mesh, one procedurally typeset atlas, one draw per rendered frame.
(() => {
  const box = document.querySelector('.prime');
  if (!box) return;
  const canvas = box.querySelector('canvas');
  const tau = Math.PI * 2;

  function engravings() {
    const atlas = document.createElement('canvas');
    atlas.width = 2048;
    atlas.height = 1024;
    const c = atlas.getContext('2d');
    const ink = '#f6f7fa', pink = '#ff6591';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    function text(t, x, y, size, color = ink, bold = 500) {
      c.font = bold + ' ' + size + 'px Arial, sans-serif';
      c.fillStyle = color;
      c.save();
      c.translate(x,y);
      const face=y<256;
      c.scale(face ? .76 : .93,face ? 2.93 : 2.13);
      c.fillText(t, 0, 0);
      c.restore();
    }
    function bar(x,y,w,h,color = ink) {
      c.fillStyle = color;
      c.fillRect(x-w/2,y,w,h);
    }
    // Annular nameplate. The polar seam is hidden between the words.
    text('Kadro', 120, 128, 83, ink, 700);
    text('C I N E   P R I M E', 480, 128, 49, ink, 600);
    text('●', 791, 131, 43, pink);
    text('3 5 m m    /    T 1 . 4', 1130, 128, 54, ink, 600);
    text('Ø 8 2', 1630, 130, 48, ink, 600);
    text('●', 1860, 130, 43, pink);
    for(const x of [287,914,1441,1770]) {
      c.beginPath(); c.ellipse(x,128,9,38,0,0,tau);
      c.fillStyle='#07070c'; c.fill();
      c.strokeStyle='#7d7a89'; c.lineWidth=1.6; c.stroke();
      bar(x,128,12,7,'#5e6069');
    }
    for (let i=0; i<160; i++) {
      const x = i * 2048 / 160;
      const h = i%10 === 0 ? 54 : i%5 === 0 ? 34 : 19;
      bar(x, 492-h, i%5 ? 2 : 4, h, i%10 ? '#dadbe4' : ink);
      if (i%10 === 0) text(['∞','30','15','10','8','6','5','4','3','2.5','2','1.8','1.5','1.2','1','0.8'][i/10], x || 19, 362, 47);
    }
    for (let i=0; i<64; i++) {
      const x = i*32;
      bar(x, 540, i%4 ? 2 : 4, i%4 ? 19 : 42);
      if (!(i%4)) text(['1.4','2','2.8','4','5.6','8','11','16'][(i/4)%8], x||26, 669, 54);
    }
    for (let i=0; i<4; i++) {
      const x = 512*i;
      text('Kadro',x+162,899,86,ink,700);
      text('35',x+371,903,103,pink,700);
      bar(x+480,785,7,212,pink);
    }
    return atlas;
  }

  function barrel() {
    const data=[], indices=[];
    // Surface coordinates: radius and optical axis. The lens faces +Z.
    // Elevation normals are flat at the milled edges and smooth around each ring.
    const S = 120;
    function band(group, material, a, b) {
      const first=data.length/10;
      const dr=b[0]-a[0], dz=b[1]-a[1], h=Math.hypot(dr,dz);
      for (let i=0; i<=S; i++) {
        const angle=tau*i/S, x=Math.cos(angle), y=Math.sin(angle);
        for (const [r,z,v=0] of [a,b]) {
          data.push(r*x,r*y,z, x*dz/h,y*dz/h,-dr/h, .25-i/S,v,material,group);
        }
        const k=first+i*2;
        if(i<S) indices.push(k,k+2,k+1,k+1,k+2,k+3);
      }
    }
    function profile(g,m,...p) {
      for (let j=1; j<p.length; j++) band(g,m,p[j-1],p[j]);
    }
    function collar(g,m,r,inner,z0,z1,b=.008) {
      profile(g,m,[inner,z0],[r-b,z0],[r,z0+b],[r,z1-b],[r-b,z1],[inner,z1],[inner,z0]);
    }
    function crystal(g,r,z,depth) {
      // Spherical lens with a polished metal retaining rim.
      const surface=[];
      for(let j=0;j<=14;j++) {
        const t=1-j/14;
        surface.push([r*t,z+depth*(1-t*t),t]);
      }
      profile(g,8,...surface);
      profile(g,9,[0,z-.045,0],[r,z,1]);
      collar(g,5,r+.025,r-.003,z-.014,z+.017,.005);
    }
    // Rear bayonet and engraved aperture ring
    collar(-2,5,.698,.46,-.99,-.92);
    collar(-2,0,.775,.47,-.925,-.81);
    collar(-2,4,.79,.51,-.89,-.82);
    collar(-2,0,.825,.50,-.812,-.563);
    band(-2,3,[.827,-.798,0],[.827,-.58,1]);
    collar(-2,6,.841,.814,-.58,-.555,.004);
    collar(-2,5,.838,.55,-.54,-.523,.004);
    crystal(-2,.459,-.835,.09);
    // Focus scale, fluted outer rubber, barrel branding
    collar(-1,0,.88,.53,-.51,-.28);
    band(-1,2,[.882,-.494,0],[.882,-.30,1]);
    collar(-1,4,.919,.54,-.283,-.14);
    collar(-1,5,.914,.54,-.139,-.125,.003);
    collar(-1,0,.904,.54,-.12,.096);
    band(-1,7,[.906,-.107,0],[.906,.085,1]);
    collar(-1,0,.931,.54,.093,.132);
    collar(-1,0,.94,.54,.132,.159,.004);
    collar(-1,6,.946,.928,.132,.155,.004);
    crystal(-1,.54,.06,.062);
    // Separated inner elements
    collar(0,0,.84,.608,.159,.219);
    collar(0,5,.855,.61,.189,.207,.004);
    crystal(0,.61,.205,.08);
    collar(1,0,.895,.648,.247,.296);
    crystal(1,.648,.268,.093);
    // The front element, geared ring, fine threads and bevels
    collar(2,0,.949,.69,.306,.72);
    collar(2,4,.995,.78,.316,.581);
    collar(2,5,.991,.77,.588,.602,.003);
    collar(2,0,.999,.79,.611,.691);
    collar(2,6,1.001,.984,.661,.682,.004);
    collar(2,5,.994,.82,.698,.722,.005);
    profile(2,0,[.995,.718],[.995,.748],[.977,.766],[.96,.766],[.95,.752]);
    band(2,1,[.95,.752,0],[.79,.742,1]);
    profile(2,5,[.79,.742],[.785,.741],[.78,.736]);
    for(let i=0;i<6;i++) {
      const r=.78-i*.011,z=.736-i*.014;
      profile(2,0,[r,z],[r-.009,z-.004],[r-.011,z-.014]);
    }
    crystal(2,.702,.645,.085);
    if(data.length/10>65535) throw new RangeError('Lens mesh too large');
    return [new Float32Array(data),new Uint16Array(indices)];
  }

  const vertex=`
  attribute vec3 pos, normal;
  attribute vec4 info;
  uniform vec4 pose;
  uniform vec4 motion;
  varying vec3 N, P;
  varying vec4 meta;
  mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,s,-s,c); }
  void main() {
    vec3 p=pos, n=normal;
    float g=info.w;
    float dial=motion.x;
    float theta = -.18 + (g < -1.5 ? -.12 : g < -.5 ? .52+dial : .53);
    theta += g * pose.z * .16;
    p.xy=rot(theta)*p.xy;
    n.xy=rot(theta)*n.xy;
    p.z += (g + (g < -1.5 ? -.26 : g < -.5 ? -.16 : g > 1.5 ? -.29 : .04)) * pose.z * .67;
    p.yz=rot(-pose.y)*p.yz; n.yz=rot(-pose.y)*n.yz;
    p.xz=rot(-pose.x)*p.xz; n.xz=rot(-pose.x)*n.xz;
    p.xy=rot(motion.y)*p.xy; n.xy=rot(motion.y)*n.xy;
    P=p; N=n; meta=info;
    float d=6.9-p.z;
    vec2 screen=p.xy*pose.w*vec2(motion.z,1.);
    gl_Position=vec4(screen, -1.25*p.z, d);
  }`;

  const fragment=`
  precision highp float;
  varying vec3 N, P;
  varying vec4 meta;
  uniform sampler2D letters;
  uniform vec4 motion;
  uniform vec3 hot, cold;
  float sq(float x) { return x*x; }
  float glow(float x,float s) { return exp(-sq(x/s)); }
  float fall(vec2 p,vec2 size){vec2 t=p/size;return exp(-dot(t,t));}
  float arc(float r, float rad, float spread, float c, float width) {
    return glow(r-rad,spread)*glow(c,width);
  }
  vec3 glass(vec2 q,float r,vec3 V,float phase) {
    // Reflections of strip lights at different optical depths.
    vec2 shift=V.xy*.28+vec2(.065*cos(phase),.056*sin(phase));
    vec2 d=q+shift;
    float a=atan(d.y,d.x),t=length(d);
    float turn=motion.x*1.35;
    float blades=cos(mod(a+turn+.314159,.628318)-.314159);
    float iris=.31+.076*sin(turn*3.);
    float f=fract((a+turn+1.6*t)*1.59155);
    float rays=.18+.82*pow(abs(cos(a+.64)),4.);
    vec3 col=vec3(.014,.012,.032);
    vec3 blue=mix(cold,vec3(.04,.04,.5),.44);
    vec3 rim=mix(blue,hot,smoothstep(-.8,.8,d.y-d.x));
    col+= (.05+.1*f)*rim*smoothstep(iris-.008,iris+.002,blades*t);
    col+= .13*rim*glow(blades*t-iris,.009);
    col+= .14*blue*glow(t-.37,.07);
    col+=(.085*glow(t-.59,.02)+.095*glow(t-.64,.042)+.17*glow(t-.72,.008))*rim;
    col+= (.40*glow(t-.79,.051)+.14*glow(t-.87,.006))*rays*rim;
    col+= hot*(.49*arc(r,.95,.031, q.y-.26,.38)+.57*arc(r,.93,.12,q.x+.55,.26));
    col+= cold*(.83*arc(r,.989,.02, q.y+.32,.42)+.47*arc(t,.77,.05,d.x-.54,.32));
    col+= mix(hot,cold,.55)*.17*glow(r-.98,.02);
    // Wide magenta key and cool fill, reflected in the convex element.
    vec2 u=q+shift*2.7;
    vec2 st=vec2(.82*u.x+.572*u.y,-.572*u.x+.82*u.y);
    float h=st.y-.61+.37*sq(st.x);
    col+=hot*(.46*fall(vec2(st.x,h),vec2(.76,.19))+.62*fall(vec2(st.x+.27,h),vec2(.30,.064)));
    col+=vec3(1.,.83,.78)*.88*fall(vec2(st.x+.27,h-.012),vec2(.18,.023));
    col+=vec3(.75,.49,.93)*.4*fall(vec2(st.x+.1,h+.20),vec2(.26,.021));
    float low=st.y+.66-.26*sq(st.x);
    col+=cold*(.65*fall(vec2(st.x,low),vec2(.72,.12))+.83*fall(vec2(st.x-.28,low),vec2(.32,.048)));
    col+=vec3(.56,.93,1.)*.95*fall(vec2(st.x-.3,low+.014),vec2(.18,.017));
    col+= cold*.42*fall(st-vec2(-.42,-.22),vec2(.072,.25));
    col+= .3*hot*fall(u+vec2(.72,.04),vec2(.17,.55));
    col+= .17*blue*fall(u-vec2(.29,.12),vec2(.44,.67));
    // Optical ghosts travel in the opposite direction to the front reflection.
    vec2 glint=q-shift*1.6;
    col+=mix(cold,hot,.3)*.51*fall(glint-vec2(.08,.14),vec2(.09,.053));
    col+=vec3(.87,.86,1.)*.91*fall(glint-vec2(.08,.16),vec2(.047,.021));
    col+=.36*hot*fall(glint+vec2(.085,.18),vec2(.105,.066));
    col+=.37*cold*fall(glint+vec2(.22,.31),vec2(.043,.027));
    col+= vec3(.6,.52,.9)*.58*arc(t,.943,.006, d.x-.15,.72);
    col+= hot*.47*arc(t,.577,.008, d.y-.19,.18);
    col+= cold*.42*arc(t,.635,.003, d.y+.22,.31);
    col+=.4*cold*fall(glint+vec2(.53,.19),vec2(.065,.024));
    return col*(1.-smoothstep(.96,1.02,r));
  }
  void main() {
    vec3 n=normalize(N), eye=normalize(vec3(0.,0.,6.9)-P);
    if(dot(n,eye)<0.) n=-n;
    float id=floor(meta.z+.5);
    float angle=(.25-meta.x)*6.2831853;
    vec2 circ=vec2(cos(angle),sin(angle));
    vec3 rgb;
    if(id>=8.){
      float lensAngle=(2.-meta.w)*.81;
      vec2 uv=mat2(cos(lensAngle),sin(lensAngle),-sin(lensAngle),cos(lensAngle))*circ;
      rgb=glass(uv*meta.y,meta.y,eye,motion.w+meta.w*.52);
      if(meta.w<1.5) rgb*=.73;
      if(id>8.5)rgb=rgb.bgr*.79;
    } else {
      float rib=0.;
      if(id==4.){
        float wave=angle*142.;
        rib=cos(wave);
        n=normalize(n+.17*sin(wave)*normalize(vec3(-n.y,n.x,.01)));
      }
      vec3 r=reflect(-eye,n);
      float side=dot(n,normalize(vec3(-.48,.8,.42)));
      float back=dot(n,normalize(vec3(.48,-.4,-.78)));
      float edge=pow(1.-abs(dot(n,eye)),2.);
      float stripe=dot(r,vec3(.39,.90,.2));
      float key=.50*glow(stripe-.65,.32)+1.4*glow(stripe-.78,.043);
      float fill=glow(r.x+r.z*.45+.32,.11);
      float top=glow(n.y-.93,.15);
      vec3 spec=mix(vec3(.76,.8,1.),cold,.41)*key+vec3(.61,.65,.76)*top;
      spec+=hot*(glow(r.y-r.x*.45+.71,.16)+.45*glow(r.y+.65,.32));
      spec+=cold*(.82*fill+.57*glow(r.y-.03,.09));
      float light=.063+.094*max(0.,side)+.10*max(0.,back);
      float noise=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.54);
      rgb=vec3(.95,.969,1.08)*light + .122*spec + edge*(.12+.14*spec);
      if(id==4.) rgb=rgb*(.62+.34*rib)+.029*max(side,0.);
      if(id==5.) rgb=.12+spec*.48+edge*.34;
      if(id==6.) rgb=hot*(.69+.22*key+.14*edge)+spec*.255;
      if(id==1. || id==2. || id==3. || id==7.) {
        float row=(id==1.?0.:id==2.?1.:id==3.?2.:3.);
        vec4 glyph=texture2D(letters, vec2(meta.x,(row+.015+meta.y*.97)*.25));
        if(id==1.) rgb=rgb*(.61+.12*circ.y)+.11*glow(circ.y-.80,.26);
        rgb=mix(rgb,glyph.rgb*(.82+.13*side)+.1*spec,glyph.a);
      }
      rgb+=(noise-.5)*.021;
    }
    gl_FragColor=vec4(rgb,1.);
  }`;

  function renderer(gl) {
    const program=gl.createProgram();
    function attach(type,source) {
      const shader=gl.createShader(type);
      gl.shaderSource(shader,source);
      gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);
      gl.deleteShader(shader);
    }
    attach(gl.VERTEX_SHADER,vertex);
    attach(gl.FRAGMENT_SHADER,fragment);
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const [mesh,idx]=barrel();
    function bind(type,data) {
      gl.bindBuffer(type,gl.createBuffer());
      gl.bufferData(type,data,gl.STATIC_DRAW);
    }
    bind(gl.ARRAY_BUFFER,mesh);
    bind(gl.ELEMENT_ARRAY_BUFFER,idx);
    for(const [name,size,offset] of [['pos',3,0],['normal',3,12],['info',4,24]]) {
      const loc=gl.getAttribLocation(program,name);
      gl.vertexAttribPointer(loc,size,gl.FLOAT,false,40,offset);
      gl.enableVertexAttribArray(loc);
    }
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,engravings());
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    const aniso=gl.getExtension('EXT_texture_filter_anisotropic');
    if(aniso) gl.texParameterf(gl.TEXTURE_2D,aniso.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    gl.enable(gl.DEPTH_TEST);
    const uniform=name=>gl.getUniformLocation(program,name);
    const pose=uniform('pose'),motion=uniform('motion'),hot=uniform('hot'),cold=uniform('cold');
    return ({yaw,pitch,spread,turn,roll,time,lights,zoom})=>{
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      gl.uniform4f(pose,yaw,pitch,spread,zoom);
      gl.uniform4f(motion,turn,roll,canvas.height/canvas.width,time);
      gl.uniform3fv(hot,lights[0]);
      gl.uniform3fv(cold,lights[1]);
      gl.drawElements(gl.TRIANGLES,idx.length,gl.UNSIGNED_SHORT,0);
    };
  }

  const html=document.documentElement;
  const $=s=>document.querySelector(s);
  const scene=$('.optic-stage'), strip=$('.scrub'), seek=strip.querySelector('input');
  const label=$('.time-read'), explode=$('.dissect'), play=$('.motion-switch');
  const still=$('.optic-still');
  const lightSets=[
    [[1,.138,.395],[.15,.42,1]],
    [[1,.24,.055],[1,.68,.18]],
    [[.11,.82,.99],[.23,.33,1]]
  ];
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(n,hi));
  const ease=(t,b,e)=>{const u=clamp((t-b)/(e-b),0,1); return u*u*(3-2*u);};
  const pad=x=>String(x).padStart(2,'0');
  const start=-.66;
  let time=0, lights=0, playing=false, visible=false, frameId=0, prev=0;
  let yaw=start, pitch=.21, spread=0, roll=-.28, dial=0;
  let anim,grab,draw,seen,first=true;
  let tiltX=0,tiltY=0,offsetX=0,offsetY=0;
  const sprite=new Image();
  function fallback() {
    draw=null;
    box.classList.remove('ready');
    sprite.onload=()=>{ seen=true; update(); };
    sprite.src=box.dataset.skin+'prime-turn.webp';
    update();
  }
  function rebuild() {
    try {
      const gl=canvas.getContext('webgl',{alpha:true,antialias:true,premultipliedAlpha:false,powerPreference:'low-power'});
      draw=gl && renderer(gl);
    } catch (error) {
      console.warn('Kadro WebGL',error);
      draw=null;
    }
    // The same mesh baked to a small turntable. Fetch only on fallback.
    if(!draw) fallback();
    resize();
  }
  function resize() {
    const dpr=Math.min(devicePixelRatio||1,1.65);
    const w=clamp(Math.round(scene.clientWidth*dpr),320,1170);
    if(w!==canvas.width) {
      canvas.width=w; canvas.height=Math.round(w*12/13);
    }
    update();
  }
  function render() {
    const angle=Math.round((((yaw-start)/tau)%1+1)%1*360)%360;
    const t=Math.floor(time);
    const z=4.83/(1+spread*.86);
    if(draw) {
      draw({yaw:yaw+offsetX,pitch:pitch+offsetY,spread,turn:dial,roll,time:time*tau/18,lights:lightSets[lights],zoom:z});
      if(!box.classList.contains('ready'))box.classList.add('ready');
    } else if(seen) {
      const n=(Math.round(angle/15)%24)+(spread>.49?24:0);
      still.style.objectFit='fill';
      still.style.width='800%';
      still.style.height='600%';
      still.style.maxWidth='none';
      still.style.transform='translate('+(-n%8*12.5)+'%,'+(-Math.floor(n/8)*100/6)+'%)';
      scene.style.overflow='hidden';
      if(still.src!==sprite.src) still.src=sprite.src;
    }
    scene.setAttribute('aria-valuenow',angle);
    const pressed=String(spread>.5);
    if(pressed!==explode.getAttribute('aria-pressed')){
      explode.setAttribute('aria-pressed',pressed);
      explode.querySelector('span').textContent=pressed==='true'?explode.dataset.join:explode.dataset.split;
    }
    seek.value=Math.round(time*100);
    const stamp='00:'+pad(t)+':'+pad(Math.floor((time-t)*30));
    if(stamp!==label.textContent) label.textContent=stamp;
    seek.setAttribute('aria-valuetext',stamp);
    strip.style.setProperty('--played',(time*100/18)+'%');
  }
  function poseAt(t) {
    const open=ease(t,5.6,8)-ease(t,10.4,12.6);
    return {
      yaw:start+.84*ease(t,.35,4.7)-1.48*ease(t,4.7,8.7)+.64*ease(t,8.7,13)-tau*ease(t,13,17.92),
      pitch:.21-.36*Math.sin(t*tau/18),
      spread:open,roll:-.28+.17*Math.sin(t*tau/9),
      dial:.88*Math.sin(t*tau/18)
    };
  }
  function fromTimeline() {
    ({yaw,pitch,spread,roll,dial}=poseAt(time));
  }
  function update() {
    if(!frameId && visible && !document.hidden) frameId=requestAnimationFrame(loop);
  }
  function loop(now) {
    frameId=0;
    if(document.hidden||!visible) return;
    if(prev && now-prev < (draw ? 1000/40 : 1000/18)) {update();return;}
    const dt=prev?Math.min(.1,(now-prev)/1000):0;
    prev=now;
    if(anim) {
      const k=ease(now,anim.begin,anim.end), a=anim.a,b=anim.b;
      yaw=a.yaw+(b.yaw-a.yaw)*k;
      pitch=a.pitch+(b.pitch-a.pitch)*k;
      spread=a.spread+(b.spread-a.spread)*k;
      roll=a.roll+(b.roll-a.roll)*k;
      dial=a.dial+(b.dial-a.dial)*k;
      if(k===1)anim=null;
    } else if(playing) {
      time=(time+dt)%18;
      fromTimeline();
    }
    offsetX=playing ? .85*offsetX+.15*tiltX : 0;
    offsetY=playing ? .85*offsetY+.15*tiltY : 0;
    render();
    if(playing||anim) update();
  }
  function setPlay(on,global=true) {
    playing=on;
    prev=0;
    const key=playing?'on':'off';
    if(global && html.dataset.motion!==key) {
      html.dataset.motion=key;
      document.dispatchEvent(new Event('kadro-motion'));
    }
    play.title=on?play.dataset.pause:play.dataset.run;
    play.classList.toggle('paused',!on);
    play.setAttribute('aria-label',play.title);
    if(!first && on && !reduced.matches) move(poseAt(time),470);
    first=false;
    update();
  }
  function move(b,duration=720) {
    const a={yaw,pitch,spread,roll,dial};
    a.yaw+=tau*Math.round((b.yaw-yaw)/tau);
    if(reduced.matches) {
      ({yaw,pitch,spread,roll,dial}=b);
      anim=null;
    } else anim={begin:performance.now(),end:performance.now()+duration,a,b};
    update();
  }
  const pause=()=>{setPlay(false,false);anim=null;};
  play.onclick=()=>setPlay(!playing);
  seek.oninput=()=>{pause();time=Number(seek.value)/100;fromTimeline();update();};
  function turnTo(t) {pause();time=t;move(poseAt(t));}
  explode.onclick=()=>turnTo(spread>.5?0:8.7);
  $('.reframe').onclick=()=>turnTo(0);
  for (const b of box.querySelectorAll('[data-lamp]')) b.onclick=()=>{
    lights=Number(b.dataset.lamp);
    $('.optics').dataset.light=String(lights);
    box.querySelectorAll('[data-lamp]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
    update();
  };
  scene.onpointerdown=e=>{
    if(!e.isPrimary || e.button!==0) return;
    grab={x:e.clientX,y:e.clientY,id:e.pointerId};
    scene.setPointerCapture(e.pointerId);
  };
  scene.onpointerleave=()=>{tiltX=0;tiltY=0;};
  scene.onpointermove=e=>{
    if(!grab && e.pointerType==='mouse' && playing && !reduced.matches) {
      const rect=scene.getBoundingClientRect();
      tiltX=((e.clientX-rect.left)/rect.width-.5)*.37;
      tiltY=(.5-(e.clientY-rect.top)/rect.height)*.26;
    }
    if(!grab||e.pointerId!==grab.id)return;
    const dx=e.clientX-grab.x,dy=e.clientY-grab.y;
    if(!grab.a) {
      if(Math.hypot(dx,dy)<4)return;
      yaw+=offsetX; pitch+=offsetY;
      tiltX=tiltY=0;
      pause();grab.a={yaw,pitch,dial};
    }
    yaw=grab.a.yaw+dx*6.4/scene.clientWidth;
    pitch=clamp(grab.a.pitch-dy*3.3/scene.clientHeight,-1.35,1.35);
    dial=grab.a.dial+dx*.004;
    update();
  };
  scene.onlostpointercapture=scene.onpointerup=scene.onpointercancel=e=>{
    if(grab?.id===e.pointerId) grab=null;
  };
  scene.onkeydown=e=>{
    const d=e.shiftKey ? .55 : .14;
    if(!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp','Home','End',' ','Enter'].includes(e.key))return;
    e.preventDefault();
    if(e.key==='Home')return turnTo(0);
    if(e.key==='End')return turnTo(8.7);
    if(e.key===' '||e.key==='Enter')return explode.click();
    pause();
    if(e.key==='ArrowLeft')yaw-=d;
    if(e.key==='ArrowRight')yaw+=d;
    if(e.key==='ArrowUp')pitch=Math.min(1.35,pitch+d);
    if(e.key==='ArrowDown')pitch=Math.max(-1.35,pitch-d);
    update();
  };
  const enabled=()=>!reduced.matches&&!navigator.connection?.saveData;
  reduced.addEventListener('change',()=>setPlay(enabled()));
  setPlay(enabled());
  new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;prev=0;
    if(visible)update();
  }).observe(scene);
  document.addEventListener('visibilitychange',()=>{prev=0;update();});
  canvas.addEventListener('webglcontextlost',e=>{
    e.preventDefault(); fallback();
  });
  canvas.addEventListener('webglcontextrestored',rebuild);
  new ResizeObserver(resize).observe(scene);
  rebuild();
})();
