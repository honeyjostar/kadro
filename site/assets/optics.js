// Kadro's cinema prime. Lathed barrel, independent focus rings and coated optics.
// Shared renderer for the cinema prime and the machined Kadro badge.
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

  // Geometry follows assets/logo.svg's 64-unit viewBox, centered on (32,32).
  // Use solid machined profiles, including the back faces exposed by disassembly.
  function emblem() {
    const verts=[], idx=[];
    const face=10, titanium=11, luminous=12, pearl=13, trim=14, board=15, rubber=16;
    function bevelRect(x,y,w,h,r) {
      const corners=[];
      for(let k=0;k<4;k++) {
        const a=k*Math.PI/2;
        const cx=x+(w/2-r)*(k===0||k===3?1:-1);
        const cy=y+(h/2-r)*(k<2?1:-1);
        corners.push([cx,cy,a,Math.PI/2]);
      }
      return corners;
    }
    function triangle() {
      // The play mark has three small fillets where the bevel meets the tips.
      const a=Math.atan2(16,8.5), r=1.05, u=r/Math.tan(a/2);
      return [[-6+r,-8.5+u,Math.PI,Math.PI-a],[10-r/Math.cos(a),0,-a,2*a],[-6+r,8.5-u,a,Math.PI-a]];
    }
    function solid(corners,r,back,front,b,g,mat,edge=trim,segments=12) {
      const ring=[];
      for (const [cx,cy,start,range] of corners) {
        for(let i=0;i<=segments;i++) {
          const a=start+range*i/segments;
          ring.push([cx,cy,Math.cos(a),Math.sin(a)]);
        }
      }
      function slice(rad,z,tilt,id) {
        const base=verts.length/10;
        const side=Math.cos(tilt);
        for(const [x,y,c,s] of ring) {
          const px=(x+c*rad)/30,py=(y+s*rad)/30;
          verts.push(px,py,z/30,c*side,s*side,Math.sin(tilt),px,py,id,g);
        }
        return base;
      }
      function join(a,b) {
        for(let i=0;i<ring.length;i++) {
          const j=(i+1)%ring.length;
          idx.push(a+i,a+j,b+j,a+i,b+j,b+i);
        }
      }
      for(const sign of [-1,1]) {
        const end=sign===1?front:back;
        const cap=slice(r-b,end,sign*Math.PI/2,mat);
        for(let i=1;i<ring.length-1;i++)idx.push(cap,cap+i,cap+i+1);
        let last=slice(r-b,end,sign*Math.PI/2,edge);
        for(let i=1;i<=5;i++) {
          const a=i*Math.PI/10;
          const next=slice(r-b+b*Math.sin(a),end-sign*b*(1-Math.cos(a)),sign*(Math.PI/2-a),edge);
          join(last,next);last=next;
        }
      }
      join(slice(r,back+b,0,edge),slice(r,front-b,0,edge));
    }
    function plate(side,z0,z1,b,g,mat,edge,x=0,y=0,r=(side-32)/2) {
      solid(bevelRect(x,y,side,side,r),r,z0,z1,b,g,mat,edge);
    }
    // Rear shell, board, light pipe, polished bezel and black ceramic.
    plate(59,-9.6,-5.75,1.42,-2.25,face,titanium);
    plate(58.5,-5.75,-5.28,.19,-2.25,rubber,trim);
    plate(57.6,-5.28,-4.9,.15,-2.25,rubber,rubber);
    plate(59,-4.9,-1.62,.67,-1.17,board,titanium);
    plate(58.4,-1.6,-1.13,.14,-1.17,board,trim);
    plate(58.9,-1.12,.36,.33,-.14,luminous,luminous);
    plate(59.3,.36,1.1,.29,.88,rubber,rubber);
    plate(60,1.1,5.25,1.22,.88,face,titanium);
    plate(58.95,5.24,5.78,.24,.88,rubber,trim);
    plate(58.2,5.77,7.36,.71,.88,face,titanium);
    // White strokes and play symbol. Spacing and aspect match the flat brand mark.
    for(const y of [17.75,-17.75]) {
      const outline=bevelRect(0,y,40,4.5,2.25);
      solid(outline,2.25,7.36,9.95,.58,.88,pearl,trim);
      const back=bevelRect(0,y,40,4.5,2.25);
      solid(back,2.25,-10.36,-9.58,.35,-2.25,pearl,titanium);
    }
    solid(triangle(),1.05,7.36,11.38,.82,2.18,pearl,trim);
    solid(triangle().map(([x,y,a,l])=>[-x,y,Math.PI-a,-l]),1.05,-10.47,-9.58,.38,-2.25,pearl,titanium);
    // Four countersunk fasteners visible on the inner plate.
    for(const x of [-18,18])for(const y of [-18,18]){
      plate(2.4,-1.62,-1.02,.16,-1.17,trim,titanium,x,y,1.2);
      plate(1.13,-1.02,-.99,.01,-1.17,rubber,rubber,x,y,.2);
    }
    return [new Float32Array(verts),new Uint16Array(idx)];
  }

  // Local anchors on the two meshes. Each streak is projected with its part
  // and depth tested so that obscured highlights disappear behind the body.
  function glints(logo) {
    const anchors=logo?[
      [-.82,.81,.241,.88],[.69,.91,.23,.88],[.97,-.53,.174,.88],
      [-.58,-.941,.17,.88],[-.58,.66,.33,.88],[.634,-.54,.33,.88],
      [.286,.018,.376,2.18],[-.78,.847,-.035,-1.17],[-.4,.967,.01,-.14]
    ]:[
      [-.66,.711,.765,2],[.947,-.23,.765,2],[.29,-.924,.767,2],
      [-.32,.39,.728,2],[.53,-.251,.706,2],[-.566,.69,.299,1],
      [.777,.305,.219,0],[-.72,.59,.133,-1]
    ];
    const v=[],idx=[];
    anchors.forEach(([x,y,z,g],i)=>{
      for(const [u,w] of [[-1,-1],[1,-1],[1,1],[-1,1]]) v.push(x,y,z,0,0,1,u,w,i,g);
      const k=i*4;
      idx.push(k,k+1,k+2,k,k+2,k+3);
    });
    return [new Float32Array(v),new Uint16Array(idx)];
  }

  const vertex=`
  attribute vec3 pos, normal;
  attribute vec4 info;
  uniform vec4 pose;
  uniform float logo;
  uniform vec4 motion;
  varying vec3 N, P;
  varying vec4 meta;
  mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,s,-s,c); }
  void main() {
    vec3 p=pos, n=normal;
    float g=info.w;
    float dial=motion.x;
    float theta=logo>.5 ? 0. : -.18 + (g < -1.5 ? -.12 : g < -.5 ? .52+dial : .53) + g*pose.z*.16;
    p.xy=rot(theta)*p.xy;
    n.xy=rot(theta)*n.xy;
    float dz=g + (g < -1.5 ? -.26 : g < -.5 ? -.16 : g > 1.5 ? -.29 : .04);
    if(logo>.5) {
      // Separate the four plates along their local axis. The two rails and
      // their glints share the front plate's group. Only Play tilts away.
      if(g>1.5) {
        float swing=-.88*pose.z;
        p.z-=.30;
        p.xz=rot(swing)*p.xz; n.xz=rot(swing)*n.xz;
        p.z+=.30;
      }
      p.z+=g*.69*pose.z;
    } else {
      p.z+=dz*.67*pose.z;
    }
    p.yz=rot(-pose.y)*p.yz; n.yz=rot(-pose.y)*n.yz;
    p.xz=rot(-pose.x)*p.xz; n.xz=rot(-pose.x)*n.xz;
    p.xy=rot(motion.y)*p.xy; n.xy=rot(motion.y)*n.xy;
    P=p; N=n; meta=info;
    float d=6.9-p.z;
    vec2 screen=p.xy*pose.w*vec2(motion.z,1.);
    #ifdef FLARE_PASS
      screen+=info.xy*vec2(motion.z,1.)*.245*pose.w/4.83*d;
      p.z+=.076;
    #endif
    gl_Position=vec4(screen, -1.25*p.z, d);
  }`;

  const shading=`
  precision highp float;
  varying vec3 N, P;
  varying vec4 meta;
  uniform vec4 motion;
  uniform vec3 hot, cold;
  float sq(float x) { return x*x; }
  float glow(float x,float s) { return exp(-sq(x/s)); }
  float fall(vec2 p,vec2 size){vec2 t=p/size;return exp(-dot(t,t));}
  float arc(float r, float rad, float spread, float c, float width) {
    return glow(r-rad,spread)*glow(c,width);
  }
  // Light rig: direction in the image plane, intensity, flare gain, finish.
  uniform vec4 rig;
  mat2 circle(float a) { return mat2(cos(a),sin(a),-sin(a),cos(a)); }
  `;

  // A flare quad must never run the opaque badge or lens material, even at grazing angles.
  const flareFragment=shading+`
  vec4 star(vec2 q,float index,vec3 n,vec3 eye) {
    vec2 k=vec2(cos(rig.x),sin(rig.x));
    float focus=dot(normalize(P.xy+vec2(.0001)),k);
    float alignment=glow(focus-1.,.115)+.7*glow(focus+.97,.1);
    float power=alignment*smoothstep(.03,.52,dot(n,eye))*rig.z*rig.y;
    power*=.83+.17*cos((index+32.)*14.+motion.w*3.);
    vec2 d=circle(.36)*q;
    float rad=length(q);
    float rays=fall(q,vec2(.73,.006))+.68*fall(q,vec2(.011,.29))+.51*fall(d,vec2(.016,.22));
    float glowA=.4*glow(rad,.27)+1.2*glow(rad,.075);
    float beam=(rays+glowA)*(1.-smoothstep(.65,1.,rad))*power;
    vec3 hue=mix(cold,hot,smoothstep(-.4,.4,focus));
    vec3 sparkle=mix(hue,vec3(1.),.76*glow(rad,.138));
    return vec4(sparkle,min(1.,beam));
  }
  void main() {
    if(dot(meta.xy,meta.xy)>=1.) discard;
    vec3 n=normalize(N), eye=normalize(vec3(0.,0.,6.9)-P);
    gl_FragColor=star(meta.xy,meta.z,n,eye);
  }`;

  const fragment=shading+`
  uniform vec4 pose;
  uniform float logo;
  uniform sampler2D letters;
  float grain(vec2 st) {
    vec3 p=fract(st.xyx*vec3(.1031,.103,.0973));
    p+=dot(p,p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
  }
  vec3 finish(vec3 rgb,vec2 uv,float line) {
    float fleck=grain(floor(uv*840.))-.5;
    vec3 pearl=vec3(.86,.91,1.);
    float edgeLight=glow(line+.53,.31);
    if(rig.w<.5) {
      // Carbon black with diffuse, almost colourless softboxes and a powder grain.
      float matte=.026+.055*edgeLight+.044*glow(line-.64,.65);
      return matte*pearl+.12*rgb+.022*fleck;
    }
    if(rig.w<1.5) {
      // Deep piano lacquer with two reflected strip lights and a sharp highlight.
      float band=.13*glow(line-.41,.18)+.21*glow(line+.53,.095);
      band+=.36*glow(line+.41,.018)+.19*glow(line-.56,.026);
      band+=.13*glow(line-.29,.04)*glow(uv.y-.28,.85);
      return (.008+band)*pearl+.16*rgb+fleck*.006;
    }
    float flow=line+.18*uv.y-.1*uv.x*uv.x;
    vec3 ink=mix(cold,hot,smoothstep(-.74,.65,flow));
    vec3 iris=mix(ink,vec3(.45,.115,.99),glow(flow+.02,.32)*.3);
    return .34*rgb+iris*(.39+.34*glow(flow-.46,.46)+.34*glow(flow+.71,.32))
      +pearl*(.115*glow(line-.62,.20)+.11*glow(line+.52,.035))+fleck*.013;
  }
  vec3 badge(vec2 uv,vec3 n,vec3 eye,float id) {
    vec2 k=vec2(cos(rig.x),sin(rig.x));
    vec3 L=normalize(vec3(k,.96));
    vec3 r=reflect(-eye,n);
    float rim=1.-abs(dot(n,eye));
    float facing=dot(n,L);
    vec2 p=circle(-rig.x)*P.xy;
    vec2 e=circle(-rig.x)*r.xy;
    float sweep=.68*p.x+.32*p.y+.49*e.x-.22*e.y;
    float strip=sweep-.13*sq(p.y);
    float v=.58*e.x+.68*e.y;
    vec3 shade=mix(cold,hot,smoothstep(-.8,.72,p.x+.23*e.y));
    float tint=rig.w<.5 ? .075 : rig.w<1.5 ? .19 : 1.;
    vec3 silver=vec3(.69,.75,.86);
    shade=mix(silver,shade,tint);
    // Broad softboxes and narrow strip lights reflected in milled bevels.
    vec3 metal=vec3(.069,.077,.105)+.16*max(facing,0.)+rim*.16;
    metal+=mix(silver,hot,tint)*(.7*glow(v-.55,.38)+.58*glow(e.y+.45,.15));
    metal+=mix(silver,cold,tint)*(.62*glow(v+.48,.24)+.61*glow(e.x+.38,.19));
    metal+=vec3(.96,.93,1.)*(.92*glow(v-.76,.091)+.72*glow(e.y+.67,.08)+.49*glow(v+.48,.046));
    metal*=.77+.22*cos(p.x*5.-e.x)+.22*glow(strip-.56,.18);
    float fine=grain(floor(uv*700.))-.5;
    if(id==11. || id==14.) {
      float strength=id==11. ? .78 : 1.18;
      strength*=rig.w<.5 ? .39 : rig.w<1.5 ? .68 : .86;
      return strength*metal+fine*.044 + shade*glow(abs(facing)-.72,.05)*.19;
    }
    if(id==13.) {
      vec3 pearl=vec3(.81,.825,.89)+.19*facing+.17*glow(strip-.59,.33);
      pearl+=.16*shade-.17*glow(strip+.22,.15);
      return pearl+fine*.017+metal*.07;
    }
    if(id==16.) return .025+metal*.13+fine*.045;
    // Signed distance to the brand outline, capsule strokes and play mark.
    vec2 b=abs(uv)-.53333;
    float edge=.46667-length(max(b,vec2(0.)))-min(0.,max(b.x,b.y));
    if(id==12.) {
      // Etched light guide. The inner Fresnel tracks become visible when opened.
      float radius=length(uv);
      float trace=glow(p.x-.71,.26)+glow(p.x+.56,.18);
      float power=.12+glow(edge-.025,.062)+.45*glow(edge-.114,.008);
      power+=.083*(1.+cos(147.*radius))*smoothstep(.26,.65,radius);
      power+=.56*glow(radius-.59,.015)+.25*glow(radius-.52,.003);
      float arrow=max(-uv.x-.20,abs(uv.y)*.882+.469*(uv.x-.333));
      power+=.86*glow(arrow,.018);
      return shade*power*(.97+.39*trace)+vec3(.017,.017,.041)+metal*.057;
    }
    if(id==15.) {
      vec2 grid=abs(uv);
      float side=max(grid.x,grid.y),minor=min(grid.x,grid.y);
      float wire=step(.85,fract(minor*25.))*step(.35,side)*step(minor,.34)*step(side,.76);
      float chip=1.-smoothstep(.297,.302,side);
      float pin=glow(side-.331,.029)*step(.45,fract(minor*25.));
      return .048+.10*metal+.13*shade+chip*(.035+metal*.19)
        +(.73*glow(side-.307,.005)+pin+.35*wire+glow(edge-.168,.008))*mix(shade,vec3(.73,.82,1.),.48);
    }
    vec3 body=vec3(.028,.028,.052)+.038*max(facing,0.);
    body+=shade*(.31*glow(edge-.043,.125)+.21*glow(strip-.86,.33)+.12*glow(sweep+.83,.38));
    body+=vec3(.82,.83,1.)*(.167*glow(strip-.81,.32)+.054*glow(strip-.82,.07));
    body+=.085*rim+.075*shade*glow(strip+.34,.23);
    body=finish(body,uv,strip);
    // Inset pinstripe and contact shadow beneath the solid white mark.
    body+=glow(edge-.078,.003)*shade*.37;
    vec2 u=uv+vec2(.014,.028);
    float rail=length(vec2(max(0.,abs(u.x)-.592),abs(u.y)-.592))-.075;
    // The rear plate carries a mirrored triangle so it reads forward from behind.
    bool rear=meta.w < -2.;
    if(rear) u.x=-u.x;
    float tri=max(-u.x-.2,abs(u.y)*.882+.469*(u.x-.333));
    float lift=rear ? 0. : smoothstep(0.,.26,pose.z);
    float contact=max(glow(max(0.,rail),.04),glow(max(0.,tri),.047)*(1.-lift));
    body*=1.-.84*contact;
    body+=shade*.11*max(glow(max(0.,rail),.095),glow(max(0.,tri),.12)*(1.-lift));
    // Expose the recessed socket directly beneath the lifted button.
    body*=1.-.62*(1.-smoothstep(-.01,.018,tri))*lift;
    body+=shade*.28*glow(tri,.008)*lift;
    return body;
  }
  vec3 glass(vec2 q,float r,vec3 V,float phase) {
    // Reflections of strip lights at different optical depths.
    q=circle(2.30383-rig.x)*q;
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
    if(logo>.5) {
      rgb=badge(meta.xy,n,eye,id);
    } else if(id>=8.){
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
      r.xy=circle(2.30383-rig.x)*r.xy;
      float side=dot(n,normalize(vec3(cos(rig.x),sin(rig.x),.42)));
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
      if(id<.5||id==4.) rgb=finish(rgb,vec2(meta.x*5.,P.z),stripe);
      rgb+=(noise-.5)*.021;
    }
    gl_FragColor=vec4(max(vec3(0.),rgb)*rig.y,1.);
  }`;

  function renderer(gl) {
    // Both programs read the same vertex layout, even when linked separately.
    const attributes=[['pos',3,0],['normal',3,12],['info',4,24]];
    function pass(vs,fs) {
      const program=gl.createProgram();
      function attach(type,source) {
        const shader=gl.createShader(type);
        gl.shaderSource(shader,source);
        gl.compileShader(shader);
        if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
        gl.attachShader(program,shader);
        gl.deleteShader(shader);
      }
      attach(gl.VERTEX_SHADER,vs);
      attach(gl.FRAGMENT_SHADER,fs);
      attributes.forEach(([name],loc)=>gl.bindAttribLocation(program,loc,name));
      gl.linkProgram(program);
      if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
      const uniform=name=>gl.getUniformLocation(program,name);
      const pose=uniform('pose'),motion=uniform('motion'),hot=uniform('hot'),cold=uniform('cold');
      const logo=uniform('logo'),rig=uniform('rig');
      return ({yaw,pitch,spread,turn,roll,time,lights,zoom,kind,lighting})=>{
        gl.useProgram(program);
        gl.uniform1f(logo,kind==='logo'?1:0);
        gl.uniform4fv(rig,lighting);
        gl.uniform4f(pose,yaw,pitch,spread,zoom);
        gl.uniform4f(motion,turn,roll,canvas.height/canvas.width,time);
        gl.uniform3fv(hot,lights[0]);
        gl.uniform3fv(cold,lights[1]);
      };
    }
    const useMaterial=pass(vertex,fragment);
    const useFlares=pass('#define FLARE_PASS\n'+vertex,flareFragment);
    // Each object and its highlights own a pair of immutable buffers.
    function upload([mesh,indices]) {
      function buffer(target,bytes) {
        const handle=gl.createBuffer();
        gl.bindBuffer(target,handle);
        gl.bufferData(target,bytes,gl.STATIC_DRAW);
        return handle;
      }
      const vertices=buffer(gl.ARRAY_BUFFER,mesh);
      const elements=buffer(gl.ELEMENT_ARRAY_BUFFER,indices);
      return ()=>{
        gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,elements);
        attributes.forEach(([,size,offset],loc)=>{
          gl.vertexAttribPointer(loc,size,gl.FLOAT,false,40,offset);
          gl.enableVertexAttribArray(loc);
        });
        gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0);
      };
    }
    const models={};
    function getMesh(kind) {
      if(!models[kind]) {
        const mark=kind==='logo';
        models[kind]={parts:upload(mark?emblem():barrel()),sparkles:upload(glints(mark))};
      }
      return models[kind];
    }
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,engravings());
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    const aniso=gl.getExtension('EXT_texture_filter_anisotropic');
    if(aniso) gl.texParameterf(gl.TEXTURE_2D,aniso.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    gl.enable(gl.DEPTH_TEST);
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    return params=>{
      const mesh=getMesh(params.kind);
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      useMaterial(params);
      mesh.parts();
      if(params.lighting[2]>0) {
        useFlares(params);
        gl.enable(gl.BLEND);
        gl.depthMask(false);
        mesh.sparkles();
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }
    };
  }

  const html=document.documentElement;
  const $=s=>document.querySelector(s);
  const scene=$('.optic-stage'), strip=$('.scrub'), seek=strip.querySelector('input');
  const label=$('.time-read'), explode=$('.dissect'), play=$('.motion-switch');
  const still=$('.optic-still');
  const lightSets=[
    [[1,.138,.395],[.15,.42,1]],
    [[.94,.97,1],[.31,.39,.66]],
    [[.11,.82,.99],[.23,.33,1]]
  ];
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(n,hi));
  const ease=(t,b,e)=>{const u=clamp((t-b)/(e-b),0,1); return u*u*(3-2*u);};
  const pad=x=>String(x).padStart(2,'0');
  let time=0, lights=0, playing=false, visible=false, frameId=0, prev=0;
  let yaw,pitch,spread,roll,dial;
  let anim,grab,draw,seen,first=true;
  let tiltX=0,tiltY=0,offsetX=0,offsetY=0;
  const lightPanel=$('#light-controls'),toggle=$('[data-light-panel]');
  const note=$('.art-note'), share=$('[data-share-art]'), save=$('[data-save-art]');
  const en=html.lang==='en';
  const finishes=['matte','gloss','gradient'];
  const settings=['light-angle','light-power','glint','art-spread'].map(id=>document.getElementById(id));
  let kind='logo',surface=2,noticeTimer;
  const initial=()=>kind==='logo'?-.49:-.66;
  const zoomFor=(open,mark=kind==='logo')=>mark?4.71/(1+open*.70):4.83/(1+open*.86);
  const sprite=new Image();
  function say(message,link) {
    clearTimeout(noticeTimer);
    note.hidden=false;
    note.textContent=message;
    if(link) {
      const field=document.createElement('input');
      field.readOnly=true;
      field.value=link;
      field.setAttribute('aria-label',message);
      note.append(field);
      field.select();
    }
    noticeTimer=setTimeout(()=>{note.hidden=true;},link?18000:2800);
  }
  function displayValue(input) {
    const value=input.value+input.dataset.unit;
    input.previousElementSibling.textContent=value;
    input.setAttribute('aria-valuetext',value);
  }
  function lightValues() {
    return [+settings[0].value*tau/360,+settings[1].value/100,+settings[2].value/100,surface];
  }
  function setSurface(i) {
    surface=i;
    lightPanel.querySelectorAll('[data-surface]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.surface===finishes[i])));
    update();
  }
  function openPanel(open) {
    lightPanel.hidden=!open;
    $('.cinema').classList.toggle('tuning',open);
    toggle.setAttribute('aria-expanded',String(open));
    if(open && matchMedia('(max-width:810px)').matches) {
      $('.model-bar').scrollIntoView({block:'start',behavior:reduced.matches?'instant':'smooth'});
    }
  }
  function setLight(i) {
    lights=i;
    $('.optics').dataset.light=String(i);
    box.querySelectorAll('[data-lamp]').forEach(x=>x.setAttribute('aria-pressed',String(Number(x.dataset.lamp)===i)));
    update();
  }
  function setObject(model) {
    kind=model;
    settings[3].parentElement.querySelector('span').textContent=kind==='logo' ? (en?'Layer separation':'Разборка по слоям') : (en?'Lens separation':'Разборка объектива');
    box.querySelectorAll('[data-object]').forEach(b=>{
      const active=b.dataset.object===model;
      b.setAttribute('aria-pressed',String(active));
      if(active)scene.setAttribute('aria-label',b.dataset.turn);
    });
    if(!draw)fallback();
  }
  function fallback() {
    draw=null;
    seen=false;
    toggle.disabled=true;
    save.disabled=true;
    box.classList.remove('ready');
    openPanel(false);
    still.style.cssText='';
    const file=kind==='logo'?'mark':'prime';
    still.src=box.dataset.skin+file+'.webp?v=ink';
    sprite.onload=()=>{seen=true;save.disabled=false;update();};
    sprite.src=box.dataset.skin+file+'-turn.webp?v='+(kind==='logo'?'layers':'ink');
    update();
  }
  function rebuild() {
    try {
      const gl=canvas.getContext('webgl',{alpha:true,antialias:true,premultipliedAlpha:true,powerPreference:'low-power'});
      draw=gl && renderer(gl);
    } catch (error) {
      console.warn('Kadro WebGL',error);
      draw=null;
    }
    if(!draw)fallback();
    else {
      toggle.disabled=false;
      save.disabled=false;
      scene.style.overflow='';
    }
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
  function paint() {
    draw({yaw:yaw+offsetX,pitch:pitch+offsetY,spread,turn:dial,roll,time:time*tau/18,lights:lightSets[lights],
      zoom:zoomFor(spread),kind,lighting:lightValues()});
  }
  function angleNow() {return Math.round((((yaw-initial())/tau)%1+1)%1*360)%360;}
  function spriteIndex() {return Math.round(angleNow()/15)%24+(spread>.49?24:0);}
  function render() {
    const t=Math.floor(time);
    if(draw) {
      paint();
      if(!box.classList.contains('ready'))box.classList.add('ready');
    } else if(seen) {
      const n=spriteIndex();
      still.style.objectFit='fill';
      still.style.width='800%';
      still.style.height='600%';
      still.style.maxWidth='none';
      still.style.transform='translate('+(-n%8*12.5)+'%,'+(-Math.floor(n/8)*100/6)+'%)';
      scene.style.overflow='hidden';
      if(still.src!==sprite.src) still.src=sprite.src;
    }
    scene.setAttribute('aria-valuenow',angleNow());
    if(+settings[3].value!==Math.round(spread*100)) {
      settings[3].value=Math.round(spread*100);
      displayValue(settings[3]);
    }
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
    const badge=kind==='logo';
    return {
      yaw:initial()+.84*ease(t,.35,4.7)-(badge ? 1.65:1.48)*ease(t,4.7,8.7)+(badge ? .81:.64)*ease(t,8.7,13)-tau*ease(t,13,17.92),
      pitch:(badge ? .235:.21)-.36*Math.sin(t*tau/18),
      spread:open,roll:(badge ? -.215:-.28)+.17*Math.sin(t*tau/9),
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
  function freezeView() {
    yaw+=offsetX;pitch+=offsetY;
    tiltX=tiltY=offsetX=offsetY=0;
    pause();
  }
  for(const b of box.querySelectorAll('[data-object]')) b.onclick=()=>{
    if(kind===b.dataset.object)return;
    const run=playing;
    freezeView();
    setObject(b.dataset.object);
    time=0;
    fromTimeline();
    if(run)setPlay(true,false);
  };
  toggle.onclick=()=>openPanel(lightPanel.hidden);
  function closePanel() {openPanel(false);toggle.focus({preventScroll:true});}
  $('[data-close-light]').onclick=closePanel;
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!lightPanel.hidden)closePanel();
  });
  for (const b of box.querySelectorAll('[data-lamp]')) b.onclick=()=>setLight(Number(b.dataset.lamp));
  for (const b of lightPanel.querySelectorAll('[data-surface]')) b.onclick=()=>setSurface(finishes.indexOf(b.dataset.surface));
  for(const [i,input] of settings.entries()) {
    displayValue(input);
    input.oninput=()=>{
      if(i===3) {
        freezeView();
        spread=+input.value/100;
      }
      displayValue(input);
      update();
    };
  }
  function applyRig(values) {
    values.forEach((v,i)=>{settings[i].value=v;displayValue(settings[i]);});
    update();
  }
  $('[data-art-default]').onclick=()=>{
    setLight(0);setSurface(2);applyRig([132,100,95]);turnTo(0);
  };
  $('[data-art-random]').onclick=()=>{
    const pick=n=>Math.floor(Math.random()*n);
    setLight((lights+1+pick(2))%3);
    setSurface((surface+1+pick(2))%3);
    applyRig([pick(360),82+pick(48),70+pick(110)]);
  };
  // Capture the exact camera, independent of screen DPR. Copy immediately
  // while the WebGL framebuffer is still valid, then restore the live view.
  save.onclick=async()=>{
    freezeView();
    const art=document.createElement('canvas');
    const w=canvas.width,h=canvas.height;
    const name='Kadro-'+kind+'-'+finishes[surface]+'.png';
    try {
      save.disabled=true;
      if(draw) {
        art.width=canvas.width=1560;
        art.height=canvas.height=1440;
        paint();
        art.getContext('2d').drawImage(canvas,0,0);
        canvas.width=w;canvas.height=h;
        render();
      } else {
        const n=spriteIndex();
        art.width=sprite.naturalWidth/8;
        art.height=sprite.naturalHeight/6;
        const c=art.getContext('2d'),filter=getComputedStyle(still).filter;
        if(filter!=='none')c.filter=filter;
        c.drawImage(sprite,(n%8)*art.width,Math.floor(n/8)*art.height,art.width,art.height,0,0,art.width,art.height);
      }
      const file=await new Promise(resolve=>art.toBlob(resolve,'image/png'));
      if(!file)throw Error('PNG');
      const a=document.createElement('a');
      a.href=URL.createObjectURL(file);
      a.download=name;
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      say((en?'Transparent PNG':'PNG без фона')+' · '+art.width+' × '+art.height);
    } catch {
      say(en?'Could not save this view':'Не удалось сохранить ракурс');
    } finally {
      if(draw&&canvas.width!==w){canvas.width=w;canvas.height=h;update();}
      save.disabled=false;
    }
  };
  // A shareable URL contains only bounded numeric scene parameters.
  share.onclick=async()=>{
    freezeView();
    const base=location.protocol==='file:'?'https://kadro-editor.github.io/'+(en?'en/':''):location.origin+location.pathname;
    const parts=[kind,lights,surface,...settings.slice(0,3).map(x=>Number(x.value)),
      ...[yaw%tau,pitch,spread,roll,dial%tau,time].map(x=>Math.round(x*10000)/10000)];
    const url=base+'#art='+parts.join(',');
    try {
      await navigator.clipboard.writeText(url);
      say(en?'Scene link copied':'Ссылка на сцену скопирована');
    } catch {
      say(en?'Copy the scene link':'Скопируй ссылку на сцену',url);
    }
  };
  function restoreScene() {
    if(!location.hash.startsWith('#art='))return;
    const [model,...values]=location.hash.slice(5,180).split(',');
    const v=values.map(Number);
    const limits=[[0,2],[0,2],[0,360],[25,175],[0,200],[-6.284,6.284],[-1.36,1.36],[0,1],[-1,1],[-6.284,6.284],[0,18]];
    if(!['lens','logo'].includes(model)||v.length!==limits.length||v.some((x,i)=>
      !values[i]||!Number.isFinite(x)||x<limits[i][0]||x>limits[i][1]||(i<5&&!Number.isInteger(x))))return;
    freezeView();
    setObject(model);setLight(v[0]);setSurface(v[1]);applyRig(v.slice(2,5));
    [yaw,pitch,spread,roll,dial,time]=v.slice(5);
    update();
  }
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
  fromTimeline();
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
  restoreScene();
  window.addEventListener('hashchange',restoreScene);
})();
