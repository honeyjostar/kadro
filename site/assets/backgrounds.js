// One WebGL context, one visible shader. The other five covers stay as local WebPs.
class KadroFrame {
  constructor() {
    this.canvas = document.createElement('canvas');
    const gl = this.gl = this.canvas.getContext('webgl', {
      antialias: false, alpha: false, depth: false, powerPreference: 'low-power'
    });
    if (!gl) throw Error('WebGL unavailable');
    this.programs = new Map();
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }
  compile(key) {
    const gl = this.gl, program = gl.createProgram();
    function attach(type, code) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    attach(gl.VERTEX_SHADER, `
      attribute vec2 point;
      varying vec2 uv0;
      void main(){ uv0=.5+.5*point; gl_Position=vec4(point,0.,1.); }`);
    attach(gl.FRAGMENT_SHADER, `
      precision highp float;
      varying vec2 uv0;
      uniform float clock;
      ${KadroScenes.SCENE_NOISE}
      ${KadroScenes.SCENES[key]}
      void main(){ gl_FragColor=vec4(scene(uv0,clock,9./16.),1.); }`);
    gl.bindAttribLocation(program, 0, 'point');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    this.programs.set(key, { program, clock: gl.getUniformLocation(program, 'clock') });
  }
  draw(key, time, width) {
    if (!this.programs.has(key)) this.compile(key);
    const { gl, canvas } = this;
    if (canvas.width !== width || canvas.height !== width * 16 / 9) {
      canvas.width = width;
      canvas.height = width * 16 / 9;
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
    const { program, clock } = this.programs.get(key);
    gl.useProgram(program);
    gl.uniform1f(clock, time);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

(() => {
  const box = document.getElementById('backgrounds');
  if (!box || !box.classList.contains('motion-gallery')) return;
  const $ = sel => box.querySelector(sel);
  const en = document.documentElement.lang === 'en';
  const deck = $('.motion-deck'), cards = Array.from(deck.children);
  const play = $('[data-bg-play]'), speed = $('[data-bg-speed]'), input = $('[data-bg-text]');
  const font = $('[data-bg-font]'), save = $('[data-bg-save]'), status = $('.cover-status');
  const label = document.createElement('canvas');
  label.width = 1080;
  label.height = 1920;
  label.className = 'cover-type';
  label.setAttribute('aria-hidden', 'true');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const enabled = () => document.documentElement.dataset.motion === 'on' ||
    (!document.documentElement.dataset.motion && !reduced.matches && !navigator.connection?.saveData);
  const rates = [1, 1.5, 2, .5];
  let index = 0, style = 0, rate = 0, time = 0, last = 0, frame = 0, player;
  let playing = enabled(), visible = false, drag = null, suppressClick = false;
  const current = () => cards[index];
  const running = () => playing && visible && !document.hidden && player;
  const key = () => current().dataset.scene;
  // The text layer is rendered only when its content changes, at export resolution.
  function typography() {
    const ctx = label.getContext('2d');
    ctx.clearRect(0, 0, label.width, label.height);
    const text = input.value.trim().replace(/\s+/gu, ' ');
    label.hidden = !text;
    if (!text) return;
    let size = 152, lines;
    do {
      ctx.font = ['800 ' + size + 'px Onest, sans-serif', 'italic ' + size + 'px Georgia, serif',
        'bold ' + size + 'px monospace'][style];
      lines = [''];
      for (const word of text.split(' ')) {
        const i = lines.length - 1;
        const line = (lines[i] + ' ' + word).trim();
        if (ctx.measureText(line).width <= 910) lines[i] = line;
        else lines.push(word);
      }
      if (lines.length <= 4 && lines.every(s => ctx.measureText(s).width <= 910)) break;
      size -= 4;
    } while (size >= 56);
    // Long unbroken handles and emoji must also stay inside the safe area.
    lines = lines.filter(Boolean);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = key() === 'glass' ? '#101228' : '#ffffff';
    ctx.shadowColor = key() === 'glass' ? '#ffffffaa' : '#070713ba';
    ctx.shadowBlur = 35;
    ctx.shadowOffsetY = 5;
    lines.forEach((s, i) => ctx.fillText(s, 540, 960 + (i - (lines.length - 1) / 2) * size * 1.1, 910));
  }
  input.addEventListener('input', () => { status.textContent = ''; typography(); });
  document.fonts.ready.then(typography);
  font.onclick = () => {
    style = (style + 1) % 3;
    font.dataset.font = String(style);
    status.textContent = '';
    typography();
    if (!input.value) input.focus();
  };

  function updateButtons() {
    const title = playing ? (en ? 'Pause background' : 'Остановить фон') :
      (en ? 'Play background' : 'Запустить фон');
    play.title = title;
    play.setAttribute('aria-label', title);
    play.setAttribute('aria-pressed', String(playing));
    speed.textContent = rates[rate] + '×';
    speed.setAttribute('aria-label', (en ? 'Speed ' : 'Скорость ') + speed.textContent);
  }
  function stop() {
    cancelAnimationFrame(frame);
    frame = last = 0;
  }
  function staticMode() {
    stop();
    player?.canvas.remove();
    player = null;
    play.disabled = speed.disabled = true;
  }
  function paint() {
    if (!player) return;
    const width = Math.min(540, Math.max(270, Math.round(current().clientWidth * devicePixelRatio / 9) * 9));
    try {
      player.draw(key(), time, width);
    } catch (e) {
      console.warn('Kadro scene', e);
      staticMode();
    }
  }
  function tick(now) {
    frame = 0;
    if (!running()) return;
    if (!last || now - last >= 32) {
      if (last) time += Math.min(.1, (now - last) / 1000) * rates[rate];
      last = now;
      paint();
    }
    if (running()) frame = requestAnimationFrame(tick);
  }
  function refresh() {
    stop();
    updateButtons();
    if (!visible || document.hidden) return;
    if (player === undefined) {
      try {
        player = new KadroFrame();
        player.canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); staticMode(); });
        player.canvas.addEventListener('webglcontextrestored', () => { player = undefined; refresh(); });
      } catch {
        staticMode();
      }
    }
    if (player) {
      current().append(player.canvas, label);
      paint();
    }
    if (running()) frame = requestAnimationFrame(tick);
  }
  function select(n) {
    index = (n + cards.length) % cards.length;
    time = 0;
    cards.forEach((card, i) => {
      const offset = (i - index + cards.length) % cards.length;
      card.dataset.slot = String(offset > 3 ? offset - cards.length : offset);
      card.tabIndex = i === index ? 0 : -1;
      card.setAttribute('aria-pressed', String(i === index));
    });
    box.style.setProperty('--halo', current().dataset.glow);
    $('.motion-name').textContent = current().getAttribute('aria-label');
    status.textContent = '';
    current().append(label);
    typography();
    refresh();
  }
  play.onclick = () => { playing = !playing; refresh(); };
  speed.onclick = () => { rate = (rate + 1) % rates.length; playing = true; refresh(); };
  for (const button of box.querySelectorAll('[data-step]')) {
    button.onclick = () => select(index + Number(button.dataset.step));
  }
  cards.forEach((card, i) => card.onclick = e => {
    if (e.detail && suppressClick) return;
    if (i !== index) select(i);
    else play.click();
  });
  deck.onkeydown = e => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    select(e.key === 'Home' ? 0 : e.key === 'End' ? cards.length - 1 : index + (e.key === 'ArrowRight' ? 1 : -1));
    current().focus({ preventScroll: true });
  };
  deck.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    suppressClick = false;
    // Keep the original target so a touch does not lose its implicit capture mid-swipe.
    e.target.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX };
  };
  deck.onpointermove = e => {
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    if (Math.abs(dx) < 6 && !suppressClick) return;
    suppressClick = true;
    deck.classList.add('is-dragging');
    deck.style.setProperty('--pull', Math.min(86, Math.max(-86, dx * .55)) + 'px');
  };
  deck.onpointerup = deck.onpointercancel = deck.onlostpointercapture = e => {
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    drag = null;
    deck.style.removeProperty('--pull');
    deck.classList.remove('is-dragging');
    if (e.type === 'pointerup' && Math.abs(dx) > 30) select(index - Math.sign(dx));
  };
  save.onclick = async () => {
    save.disabled = true;
    const out = document.createElement('canvas');
    out.width = label.width; out.height = label.height;
    const ctx = out.getContext('2d');
    const id = key();
    try {
      if (player) {
        player.draw(id, time, out.width);
        ctx.drawImage(player.canvas, 0, 0);
        paint();
      } else {
        const img = current().querySelector('img');
        await img.decode();
        if (id !== key()) return;
        ctx.drawImage(img, 0, 0, out.width, out.height);
      }
      ctx.drawImage(label, 0, 0);
      const blob = await new Promise(resolve => out.toBlob(resolve, 'image/png'));
      if (!blob) throw Error('PNG');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'Kadro-' + id + '.png';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      status.textContent = en ? 'Cover saved' : 'Обложка сохранена';
    } catch {
      status.textContent = en ? 'Could not save this cover' : 'Не удалось сохранить обложку';
    } finally { save.disabled = false; }
  };
  select(0);
  document.addEventListener('kadro-motion', () => { playing = enabled(); refresh(); });
  document.addEventListener('visibilitychange', refresh);
  new ResizeObserver(() => { if (visible) refresh(); }).observe(deck);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    refresh();
  }).observe(deck);
})();
