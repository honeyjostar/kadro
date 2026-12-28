// Browser-only preview. File inputs and frame buffers never leave this page.
(() => {
  const box = document.querySelector('.lab');
  if (!box) return;
  const $ = id => document.getElementById(id);
  const t = (ru, en) => document.documentElement.lang === 'en' ? en : ru;
  const notice = box.querySelector('.notice');
  const poster = document.querySelector('.vista');
  const canvas = $('screen');
  const ctx = canvas.getContext('2d');
  const surface = box.querySelector('.surface');
  const divider = box.querySelector('.divider');
  const slider = $('compare-slider');
  const original = document.createElement('canvas').getContext('2d', {willReadFrequently:true});
  const result = document.createElement('canvas').getContext('2d');
  const title = $('caption');
  const cutPanel = box.querySelector('[data-panel="cut"]');
  const samplePhoto = new Image();
  let photo = samplePhoto, effect = 'slide', cutFrame = 0;
  const mix = $('mix'), duration = $('duration');
  const playCut = $('preview-cut');
  const toggle = $('key-on');
  const play = $('play');
  const seek = $('seek');
  const press = (node, on) => node.setAttribute('aria-pressed', String(on));
  function choose(group, value) {
    document.querySelectorAll('[data-' + group + ']').forEach(b => press(b, b.dataset[group] === value));
  }
  document.querySelectorAll('[data-grade]').forEach(b => b.onclick = () => {
    choose('grade', b.dataset.grade);
    document.querySelector('.summit').dataset.look = b.dataset.grade;
  });
  document.querySelector('a.watch').onclick = () => document.querySelector('.tour video').play().catch(() => {});

  const shots = document.querySelectorAll('[data-shot]');
  function showShot(id) {
    choose('shot', id);
    shots.forEach(b => $(b.getAttribute('aria-controls')).hidden = b.dataset.shot !== id);
  }
  shots.forEach(b => b.onclick = () => showShot(b.dataset.shot));
  showShot('vision');
  document.querySelector('.shot-controls').hidden = false;

  // b, c, s, w correspond to the basic presets in src/shared/color.ts.
  const presets = {
    vivid:[1.02,1.1,1.35,0], warm:[1.03,1.02,1.08,.45], cool:[1,1.05,1,-.45],
    drama:[.95,1.35,.8,0], film:[1.05,.9,.85,.18], bw:[1.02,1.15,0,0]
  };
  let look = 'vivid', font = 'bold', firstTitle = true;
  let source = null, video = null, background = poster, backing = null;
  let frame = null, lastTime = -1;
  const clamp = x => Math.min(255, Math.max(0, x));
  const levels = new Float32Array(256);

  function grade(pixels, swatch) {
    const [b,c,s,w] = presets[swatch || look];
    const k = swatch ? 1 : $('power').value / 100;
    const gain = (1 + (b-1)*k) * $('light').value / 100;
    const contrast = 1 + (c-1)*k, saturation = 1 + (s-1)*k;
    const red = 1 + .14*w*k, green = 1 + .03*w*k, blue = 1 - .16*w*k;
    for (let i=0; i<256; i++) levels[i] = clamp((clamp(i*gain) - 127.5) * contrast + 127.5);

    const target = parseInt($('target').value.slice(1),16);
    const kr = target >> 16, kg = target >> 8 & 255, kb = target & 255;
    const radius = 3 + $('tolerance').value * 3;
    const cutoff = radius*radius, feather = .45*cutoff;
    const bg = !swatch && toggle.checked && backing;
    for (let i=0; i<pixels.length; i+=4) {
      const r = pixels[i], g = pixels[i+1], b = pixels[i+2];
      const y = .213*levels[r] + .715*levels[g] + .072*levels[b];
      const R = clamp(clamp(y+(levels[r]-y)*saturation)*red);
      const G = clamp(clamp(y+(levels[g]-y)*saturation)*green);
      const B = clamp(clamp(y+(levels[b]-y)*saturation)*blue);
      // Key against the ungraded colour, feathering only the edge of the mask.
      if (bg) {
        const d = (r-kr)**2 + (g-kg)**2 + (b-kb)**2;
        const alpha = Math.min(1, Math.max(0, 1 + (d-cutoff)/feather)) * pixels[i+3]/255;
        pixels[i] = bg[i] + (R-bg[i])*alpha;
        pixels[i+1] = bg[i+1] + (G-bg[i+1])*alpha;
        pixels[i+2] = bg[i+2] + (B-bg[i+2])*alpha;
        pixels[i+3] = 255;
      } else {
        pixels[i] = R; pixels[i+1] = G; pixels[i+2] = B;
      }
    }
  }

  // Sample the current footage when it opens or stops. Avoid six extra renders per video frame.
  const swatches = Array.from(box.querySelectorAll('[data-look]'), b => {
    const preview = document.createElement('canvas');
    preview.width = 180; preview.height = 78;
    preview.setAttribute('aria-hidden','true');
    b.prepend(preview);
    return {ctx:preview.getContext('2d',{willReadFrequently:true}), id:b.dataset.look};
  });
  function updateSwatches() {
    if (!source || (video && video.readyState < 2)) return;
    const raw = original.canvas;
    const scale = Math.max(180/raw.width,78/raw.height);
    const w = raw.width*scale, h = raw.height*scale;
    for (const swatch of swatches) {
      const {ctx,id} = swatch;
      ctx.clearRect(0,0,180,78);
      ctx.drawImage(raw,(180-w)/2,(78-h)/2,w,h);
      const pixels = ctx.getImageData(0,0,180,78);
      grade(pixels.data,id);
      ctx.putImageData(pixels,0,0);
    }
  }
  function drawTitle(w, h) {
    const text = title.value.trim();
    const showCheck = !!(text && guide.value);
    if (safeTitle.hidden === showCheck) safeTitle.hidden = !showCheck;
    if (!text) return;
    result.save();
    const bold = font === 'bold', bar = font === 'bar';
    const size = Math.min(h*.10, w*.105);
    const face = (bold ? '900 ' : bar ? '600 ' : '400 ') + size + 'px system-ui, sans-serif';
    result.font = face;
    if (!bold && !bar) result.letterSpacing = size*.09 + 'px';
    const textWidth = result.measureText(text).width;
    const scale = Math.min(1, w*.86 / Math.max(1, textWidth));
    if (showCheck) {
      const boxWidth = textWidth + size*(bar ? .82 : .33);
      checkTitle(.5 + scale*boxWidth/(2*w), scale*size*.8/h);
    }
    result.translate(w/2,h*$('pos').value/100);
    result.scale(scale,scale);
    result.textAlign = 'center';
    result.textBaseline = 'middle';
    if (bar) {
      const width = textWidth + size*.82;
      result.fillStyle = '#0a0a11e8';
      result.fillRect(-width/2,-size*.73,width,size*1.46);
    } else {
      result.shadowColor = '#080813';
      result.shadowBlur = size*.15;
      result.shadowOffsetY = size*.05;
    }
    if (bold) {
      result.lineJoin = 'round';
      result.strokeStyle = '#101015';
      result.lineWidth = size*.13;
      result.strokeText(text,0,0);
    }
    result.fillStyle = bold ? '#ffeb59' : '#fff';
    result.fillText(text,0,0);
    result.restore();
  }

  // The transition belongs to its panel. Other tools keep working on the first clip.
  function drawTransition(w,h) {
    if (cutPanel.hidden || !photo.naturalWidth || mix.value === '0') return;
    const progress = mix.value / 100;
    const amount = progress*progress*(3-2*progress);
    const fit = Math.max(w/photo.naturalWidth,h/photo.naturalHeight);
    const width = photo.naturalWidth*fit, height = photo.naturalHeight*fit;
    result.save();
    if (effect === 'fade') result.globalAlpha = amount;
    else if (effect === 'circle') {
      result.beginPath();
      result.arc(w/2,h/2,amount*Math.hypot(w,h)/2,0,Math.PI*2);
      result.clip();
    } else {
      const offset = Math.round(amount*w);
      result.drawImage(result.canvas,-offset,0);
      result.translate(w-offset,0);
      result.beginPath();
      result.rect(0,0,w,h);
      result.clip();
    }
    result.drawImage(photo,(w-width)/2,(h-height)*(photo === samplePhoto ? .04 : .5),width,height);
    result.restore();
  }
  function stopCut() {
    cancelAnimationFrame(cutFrame);
    cutFrame = 0;
    playCut.textContent = t('Проиграть','Play transition');
  }
  playCut.onclick = () => {
    if (cutFrame) return stopCut();
    video?.pause();
    playCut.textContent = t('Пауза','Pause');
    const start = performance.now(), length = Number(duration.value)*1000;
    function tick(now) {
      mix.value = Math.min(100,Math.max(0,Math.round((now-start)*100/length)));
      showValues();
      draw();
      if (mix.value === '100') stopCut();
      else cutFrame = requestAnimationFrame(tick);
    }
    tick(start);
  };
  box.querySelectorAll('[data-fx]').forEach(b => b.onclick = () => {
    effect = b.dataset.fx;
    choose('fx',effect);
    stopCut();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      mix.value = 50;
      showValues();
      draw();
    } else playCut.click();
  });
  // Match the approximate 9:16 UI footprints in src/shared/safezones.ts.
  // Top strip, right rail (left, top, height), caption start and bottom menu.
  const footprints = {
    shorts:[.07,.85,.45,.45,.78,.08], tiktok:[.08,.86,.36,.50,.78,.07],
    reels:[.12,.84,.55,.38,.70,.07], vk:[.09,.84,.45,.42,.76,.08],
    rutube:[.08,.85,.50,.38,.78,.08], dzen:[.08,.85,.48,.40,.77,.08]
  };
  const pan = $('pan'), guide = $('guide');
  const safeTitle = $('safe-title'), titlePosition = $('pos');
  let suggestedPosition;
  function checkTitle(right, halfHeight) {
    const [top,rail,railStart,,caption] = footprints[guide.value];
    // Wide titles must clear the side buttons as well as the caption.
    const last = right + .01 > rail ? railStart : caption;
    const position = Number(titlePosition.value);
    suggestedPosition = Math.max(Math.ceil((top+halfHeight+.01)*100),
      Math.min(Math.floor((last-halfHeight-.01)*100), position));
    const clear = suggestedPosition === position;
    if (safeTitle.disabled === clear) return;
    safeTitle.disabled = clear;
    safeTitle.textContent = clear
      ? t('✓ Титр в свободной зоне','✓ Title clear of guides')
      : t('Сдвинуть титр в свободную зону','Move title clear of guides');
  }
  safeTitle.onclick = () => {
    titlePosition.value = suggestedPosition;
    titlePosition.oninput();
  };
  let ratio = 'source', crop = null, drag = null;

  function frameSource() {
    if (!source) return;
    const w = source.videoWidth || source.naturalWidth || source.width;
    const h = source.videoHeight || source.naturalHeight || source.height;
    const [across, down] = ratio.split(':').map(Number);
    const aspect = ratio === 'source' ? w/h : across/down;
    const cw = Math.min(w,h*aspect), ch = Math.min(h,w/aspect);
    const scale = Math.min(1,960/Math.max(cw,ch));
    crop = {w:cw, h:ch, dx:w-cw, dy:h-ch};
    for (const c of [canvas, original.canvas, result.canvas]) {
      c.width = Math.max(1,Math.round(cw*scale));
      c.height = Math.max(1,Math.round(ch*scale));
    }
    $('dimensions').value = canvas.width + ' × ' + canvas.height;
    // The sample snowboarder is on the right. Personal media starts centered.
    pan.value = source === poster && crop.dx > 1 ? 90 : 50;
    $('pan-val').value = pan.value + '%';
    $('crop-axis').textContent = crop.dx > 1 ? t('По горизонтали','Horizontal') : t('По вертикали','Vertical');
    $('crop-line').hidden = Math.max(crop.dx,crop.dy) <= 1;
    $('zone-line').hidden = !nearPortrait(aspect);
    $('framing').hidden = $('zone-line').hidden && $('crop-line').hidden;
    surface.classList.toggle('portrait', aspect < .85);
    canvas.classList.toggle('movable', !$('crop-line').hidden);
    if ($('zone-line').hidden) guide.value = '';
    box.querySelector('.guide-note').hidden = !guide.value;
    updateBackground();
    draw();
    updateSwatches();
  }
  function nearPortrait(aspect) {
    return Math.abs(aspect - 9/16) < .02;
  }
  function drawGuides(w,h) {
    const footprint = footprints[guide.value];
    if (!footprint) return;
    const [top,x,y,height,caption,bottom] = footprint;
    ctx.save();
    ctx.fillStyle = 'rgba(255,32,104,.34)';
    ctx.strokeStyle = 'rgba(255,252,253,.85)';
    ctx.lineWidth = Math.max(1,w/260);
    ctx.setLineDash([w*.018,w*.012]);
    for (const [left,up,width,tall] of [
      [0,0,1,top], [x,y,1-x,height], [0,caption,x,1-caption-bottom], [0,1-bottom,1,bottom]
    ]) {
      ctx.fillRect(w*left,h*up,w*width,h*tall);
      ctx.strokeRect(w*left,h*up,w*width,h*tall);
    }
    ctx.restore();
  }
  box.querySelectorAll('[data-ratio]').forEach(button => button.onclick = () => {
    stopCut();
    ratio = button.dataset.ratio;
    choose('ratio',ratio);
    frameSource();
  });
  guide.onchange = () => {
    box.querySelector('.guide-note').hidden = !guide.value;
    draw();
  };
  pan.oninput = () => {
    $('pan-val').value = Math.round(pan.value) + '%';
    draw();
  };
  pan.onchange = updateSwatches;
  canvas.onpointerdown = e => {
    if (!crop || !e.isPrimary || e.button !== 0 || !slider.hidden || $('crop-line').hidden) return;
    const horizontal = crop.dx > 1;
    const distance = horizontal ? crop.dx / crop.w * canvas.clientWidth : crop.dy / crop.h * canvas.clientHeight;
    drag = {id:e.pointerId,x:e.clientX,y:e.clientY,horizontal,distance,value:Number(pan.value)};
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = e => {
    if (!drag || drag.id !== e.pointerId || !drag.distance) return;
    const delta = drag.horizontal ? e.clientX-drag.x : e.clientY-drag.y;
    pan.value = drag.value - 100 * delta / drag.distance;
    pan.oninput();
  };
  canvas.onlostpointercapture = () => {
    drag = null;
    updateSwatches();
  };

  // Comparison and guides belong to the monitor. The PNG uses the clean result.
  function present() {
    const {width:w, height:h} = canvas;
    ctx.clearRect(0,0,w,h);
    ctx.drawImage(result.canvas,0,0);
    if (!slider.hidden) {
      const fraction = slider.value / 100;
      const cut = Math.round(w * fraction);
      divider.style.left = (canvas.offsetLeft + canvas.clientWidth * fraction) + 'px';
      slider.style.left = canvas.offsetLeft + 'px';
      slider.style.width = canvas.clientWidth + 'px';
      ctx.clearRect(0,0,cut,h);
      if (cut) ctx.drawImage(original.canvas,0,0,cut,h,0,0,cut,h);
    }
    drawGuides(w,h);
  }
  function draw() {
    if (!source || (video && video.readyState < 2)) return;
    const {width:w,height:h} = canvas;
    original.clearRect(0,0,w,h);
    const fraction = pan.value / 100;
    original.drawImage(source,crop.dx*fraction,crop.dy*fraction,crop.w,crop.h,0,0,w,h);
    const image = original.getImageData(0,0,w,h);
    grade(image.data);
    result.putImageData(image,0,0);
    drawTransition(w,h);
    drawTitle(w,h);
    present();
  }
  function updateBackground() {
    backing = null;
    if (!background.naturalWidth || !source) return;
    const {width:w,height:h} = canvas;
    const scale = Math.max(w/background.naturalWidth,h/background.naturalHeight);
    const x = background.naturalWidth*scale, y = background.naturalHeight*scale;
    original.clearRect(0,0,w,h);
    original.drawImage(background,(w-x)/2,(h-y)/2,x,y);
    backing = original.getImageData(0,0,w,h).data;
  }
  function cancelPlayback() {
    if (frame === null) return;
    if (video?.cancelVideoFrameCallback) video.cancelVideoFrameCallback(frame);
    else cancelAnimationFrame(frame);
    frame = null;
  }
  function playback() {
    frame = null;
    if (!video || video.paused) return;
    if (video.currentTime !== lastTime) { lastTime = video.currentTime; draw(); }
    // Run the pixel pass on decoded frames, not on every refresh of a fast display.
    frame = video.requestVideoFrameCallback
      ? video.requestVideoFrameCallback(playback)
      : requestAnimationFrame(playback);
  }
  function stopMovie(movie) {
    movie.pause();
    movie.removeAttribute('src');
    movie.load();
  }
  function setSource(media) {
    stopCut();
    cancelPlayback();
    const previousUrl = source?.src;
    if (video) {
      video.onplay = video.onpause = video.ontimeupdate = video.onseeked = null;
      stopMovie(video);
    }
    if (previousUrl?.startsWith('blob:')) URL.revokeObjectURL(previousUrl);
    source = media;
    video = media instanceof HTMLVideoElement ? media : null;
    box.querySelector('.transport').hidden = !video;
    if (video) {
      seek.max = video.duration;
      video.ontimeupdate = () => {
        const time = Math.floor(video.currentTime);
        seek.value = video.currentTime;
        $('clock').textContent = Math.floor(time/60) + ':' + String(time%60).padStart(2,'0');
      };
      video.onseeked = () => { draw(); updateSwatches(); };
      video.onplay = () => {
        play.textContent = t('Пауза','Pause');
        cancelPlayback();
        playback();
      };
      video.onpause = () => {
        play.textContent = t('Пуск','Play');
        cancelPlayback();
        draw();
        updateSwatches();
      };
      video.ontimeupdate();
      play.textContent = t('Пуск','Play');
      lastTime = -1;
    }
    notice.textContent = '';
    $('save').disabled = false;
    frameSource();
  }
  // Track replacements independently. A slow decoder must never overwrite a later choice.
  const pending = {source:0, background:0, second:0};
  async function loadFile(file, kind = 'source') {
    if (!file) return;
    const token = ++pending[kind];
    const current = () => token === pending[kind];
    const movie = kind === 'source' && /^video\//.test(file.type);
    const media = movie ? document.createElement('video') : new Image();
    const url = URL.createObjectURL(file);
    notice.textContent = t('Открываю файл…','Opening file…');
    try {
      if (movie) {
        media.muted = media.playsInline = media.loop = true;
        media.preload = 'auto';
        await new Promise((resolve, reject) => {
          media.onloadeddata = resolve;
          media.onerror = reject;
          media.src = url;
        });
        media.onerror = media.onloadeddata = null;
        if (!media.videoWidth || !isFinite(media.duration)) throw new Error('Unsupported video');
      } else {
        if (!/^image\/(png|jpeg|webp|avif)$/.test(file.type)) throw new Error('Unsupported image');
        media.src = url;
        await media.decode();
      }
      if (!current()) return;
      if (kind === 'second') {
        stopCut();
        if (photo !== samplePhoto) URL.revokeObjectURL(photo.src);
        photo = media;
        mix.value = 50;
        showValues();
        notice.textContent = '';
        draw();
      } else if (kind === 'background') {
        if (background !== poster) URL.revokeObjectURL(background.src);
        background = media;
        updateBackground();
        toggle.checked = true;
        notice.textContent = '';
        draw();
      } else {
        setSource(media);
      }
    } catch {
      if (current()) notice.textContent = kind !== 'source'
        ? t('Выбери фото в формате JPG, PNG, WebP или AVIF.','Choose a JPG, PNG, WebP or AVIF photo.')
        : t('Браузер не открыл этот файл. Попробуй MP4 (H.264), WebM, JPG или PNG.','Unsupported file. Try MP4 (H.264), WebM, JPG or PNG.');
    } finally {
      if (media !== source && media !== background && media !== photo) {
        if (movie) stopMovie(media);
        URL.revokeObjectURL(url);
      }
    }
  }
  function pick(button, input, kind) {
    $(button).onclick = () => $(input).click();
    $(input).onchange = e => {
      loadFile(e.target.files[0],kind);
      e.target.value = '';
    };
  }
  pick('open','source','source');
  pick('backdrop','back-file','background');
  pick('second','second-file','second');
  box.ondragover = e => { e.preventDefault(); box.classList.add('drag'); };
  box.ondragleave = e => { if (!box.contains(e.relatedTarget)) box.classList.remove('drag'); };
  box.ondrop = e => {
    e.preventDefault();
    box.classList.remove('drag');
    loadFile(e.dataTransfer.files[0]);
  };
  play.onclick = () => {
    stopCut();
    if (video.paused) video.play().catch(() => { notice.textContent = t('Не удалось запустить видео.','Could not play this video.'); });
    else video.pause();
  };
  seek.oninput = () => { video.pause(); video.currentTime = Number(seek.value); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) video?.pause(); });
  new IntersectionObserver(entries => {
    if (!entries[0].isIntersecting) { video?.pause(); stopCut(); }
  }).observe(surface);
  new ResizeObserver(present).observe(surface);

  function compare(active) {
    slider.hidden = divider.hidden = !active;
    press($('split'), active);
    present();
  }
  $('split').onclick = () => compare(slider.hidden);
  slider.oninput = present;
  box.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => {
    stopCut();
    const tool = b.dataset.tool;
    choose('tool',tool);
    box.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== tool; });
    if (tool === 'title' && firstTitle) {
      firstTitle = false;
      title.value = title.placeholder;
    }
    if (tool === 'cut') {
      if (!samplePhoto.src) {
        samplePhoto.onload = draw;
        samplePhoto.src = box.dataset.assets + '/demo/filt/none.webp';
      }
      if (mix.value === '100') mix.value = 50;
      showValues();
    }
    draw();
  });
  box.querySelectorAll('[data-look]').forEach(b => b.onclick = () => {
    look = b.dataset.look;
    choose('look',look);
    draw();
  });
  box.querySelectorAll('[data-text]').forEach(b => b.onclick = () => {
    font = b.dataset.text;
    choose('text',font);
    draw();
  });
  const ranges = ['power','light','pos','tolerance','mix'];
  function showValues() {
    for (const id of ranges) $(id+'-val').value = $(id).value + '%';
    $('duration-val').value = duration.value + t(' с',' s');
  }
  for (const id of [...ranges,'target','key-on','caption','duration']) {
    $(id).oninput = () => {
      stopCut();
      showValues();
      draw();
      if (id === 'light') updateSwatches();
    };
  }
  $('clear-title').onclick = () => { title.value = ''; draw(); };
  $('reset').onclick = () => {
    for (const id of [...ranges,'target','caption','compare-slider','duration']) $(id).value = $(id).defaultValue;
    toggle.checked = false;
    firstTitle = true;
    look = 'vivid'; font = 'bold';
    choose('look',look); choose('text',font);
    pending.background++;
    pending.second++;
    if (photo !== samplePhoto) URL.revokeObjectURL(photo.src);
    photo = samplePhoto;
    effect = 'slide';
    choose('fx',effect);
    if (background !== poster) URL.revokeObjectURL(background.src);
    background = poster;
    notice.textContent = '';
    ratio = 'source';
    guide.value = '';
    choose('ratio',ratio);
    frameSource();
    showValues();
    compare(false);
    box.querySelector('[data-tool="color"]').click();
  };
  $('green-demo').onclick = () => {
    const sample = document.createElement('canvas');
    sample.width = 960; sample.height = 540;
    const g = sample.getContext('2d');
    g.fillStyle = '#00ff00';
    g.fillRect(0,0,960,540);
    g.drawImage(document.querySelector('.nav .brand img'),375,135,210,210);
    g.font = 'bold 58px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillStyle = 'white';
    g.fillText('Kadro',480,412);
    pending.source++;
    $('target').value = '#00ff00';
    toggle.checked = true;
    setSource(sample);
    slider.value = 37;
    compare(true);
  };
  function demo() {
    pending.source++;
    if (poster.naturalWidth) setSource(poster);
  }
  $('demo').onclick = () => { $('reset').click(); demo(); };
  $('save').onclick = () => {
    stopCut();
    video?.pause();
    draw();
    result.canvas.toBlob(blob => {
      if (!blob) { notice.textContent = t('Не удалось сохранить кадр.','Could not save frame.'); return; }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'Kadro-' + result.canvas.width + 'x' + result.canvas.height + '.png';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href),30000);
    },'image/png');
  };
  $('save').disabled = true;
  if (poster.naturalWidth) demo();
  else poster.addEventListener('load', () => {
    if (!source && !pending.source) demo();
    else if (background === poster) { updateBackground(); draw(); }
  },{once:true});
})();
