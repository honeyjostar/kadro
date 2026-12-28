// Circular filmstrip. Only the frame at the gate needs a running decoder.
(() => {
  const section = document.getElementById('templates');
  const reel = section?.querySelector('.reel');
  if (!reel) return;
  const html = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const allowMotion = () => html.dataset.motion !== 'off' && (html.dataset.motion === 'on' || !reduced.matches);
  const en = html.lang === 'en';
  const labels = en
    ? ['Previous template', 'Play preview', 'Pause preview', 'Next template', 'Template previews', 'Drag or use the arrow keys to browse.']
    : ['Предыдущий шаблон', 'Воспроизвести пример', 'Приостановить пример', 'Следующий шаблон', 'Примеры шаблонов', 'Листай перетаскиванием или стрелками.'];

  // The static marquee includes a second copy for wrapping without JavaScript.
  const posters = new Set();
  const cards = [...reel.querySelectorAll('figure')].filter(f => {
    const poster = f.querySelector('video').poster;
    if (posters.has(poster)) { f.remove(); return false; }
    posters.add(poster);
    return true;
  });
  const count = cards.length;
  if (count < 3) return;
  // Give the first view a varied sequence instead of three identical skyline posters.
  const montage = cards.findIndex(f => f.querySelector('video').poster.endsWith('/collage.jpg'));
  if (montage !== -1) cards.push(...cards.splice(montage, 1));
  const films = cards.map(f => f.querySelector('video'));
  const names = cards.map(f => f.querySelector('figcaption').textContent);
  const bar = document.createElement('div');
  bar.className = 'film-transport';
  bar.innerHTML = `
    <button type="button" class="film-prev">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><path d="M14.5 6 8.5 12l6 6"/></svg>
    </button>
    <button type="button" class="film-toggle">
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path class="film-play" d="M7 4.5q0-1.6 1.5-.7l12 7.3q1.5.9 0 1.8l-12 7.3q-1.5.9-1.5-.7z"/><path class="film-pause" d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>
      <svg viewBox="0 0 64 64" class="film-dial" aria-hidden="true"><circle cx="32" cy="32" r="30" fill="none" stroke="currentColor" stroke-width="2.5" pathLength="100" stroke-dasharray="0 100"/></svg>
    </button>
    <button type="button" class="film-next">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><path d="m9.5 6 6 6-6 6"/></svg>
    </button>
    <span class="sr" role="status"></span>`;
  reel.after(bar);
  const [prev, toggle, next] = bar.querySelectorAll('button');
  const dial = bar.querySelector('circle');
  const status = bar.querySelector('[role=status]');
  prev.setAttribute('aria-label', labels[0]);
  next.setAttribute('aria-label', labels[3]);
  reel.setAttribute('role', 'group');
  reel.tabIndex = 0;
  reel.classList.add('projector');

  let position = 0, target = 0, selected = 0;
  let visible = false, auto = allowMotion(), play = auto;
  let drag = null, frame = 0, last = 0;
  const wrap = n => ((n % count) + count) % count;
  const distance = (n, from) => wrap(n - from + count/2) - count/2;
  const name = () => labels[4] + '. ' + names[selected] + '. ' + labels[5];

  // Positions are relative to the width of one frame, so resizing needs no reflow loop.
  function draw() {
    cards.forEach((card, i) => {
      const d = distance(i, position);
      const n = Math.abs(d);
      if (n >= 5) { card.hidden = true; return; }
      card.hidden = false;
      const t = Math.min(1, n);
      const offset = Math.sign(d) * (t * .98 + Math.max(0, n-1) * .83 - Math.max(0, n-2) * .08);
      const tilt = Math.sign(d) * (22 * t + 5 * Math.max(0, n-1));
      const scale = 1 - t * .1 - Math.max(0, n-1) * .075;
      card.style.transform = `translate(${offset*100-50}%,${n*1.6}%) perspective(1000px) rotateY(${tilt}deg) scale(${scale})`;
      card.style.opacity = Math.max(0, 1 - n * .17 - Math.max(0, n - 4) * .15);
      card.style.zIndex = 100 - Math.round(n * 10);
    });
  }
  function settle(now) {
    frame = 0;
    const jump = !visible || document.hidden || !allowMotion();
    const dt = last ? Math.min(70, now - last) : 16;
    last = now;
    position += (target - position) * (1 - Math.exp(-dt / 90));
    if (jump || Math.abs(target-position) < .001) position = target;
    else frame = requestAnimationFrame(settle);
    draw();
  }
  function pauseAnimation() {
    cancelAnimationFrame(frame);
    frame = last = 0;
  }
  function playback() {
    const video = films[selected];
    const active = visible && !document.hidden && play;
    toggle.classList.toggle('playing', active);
    toggle.setAttribute('aria-label', labels[active ? 2 : 1]);
    if (!active) { video.pause(); return; }
    video.play().catch(e => {
      if (video === films[selected] && e.name !== 'AbortError') {
        play = auto = false;
        playback();
      }
    });
  }
  function select(index, manual = true) {
    if (manual) auto = false;
    target = Math.round(index);
    const current = wrap(target);
    if (current !== selected) {
      cards[selected].classList.remove('current');
      films[selected].pause();
      selected = current;
      if (films[selected].readyState) films[selected].currentTime = 0;
      dial.setAttribute('stroke-dasharray', '0 100');
      if (manual) status.textContent = names[selected];
    }
    reel.setAttribute('aria-label', name());
    cards[selected].classList.add('current');
    if (!frame) { last = 0; settle(performance.now()); }
    playback();
  }
  films.forEach((v, i) => {
    v.loop = false;
    v.addEventListener('ended', () => {
      if (i !== selected || !visible || !play || document.hidden) return;
      if (auto && !drag && !section.contains(document.activeElement)) select(target+1, false);
      else { v.currentTime = 0; playback(); }
    });
    v.addEventListener('timeupdate', () => {
      if (i === selected && v.duration) dial.setAttribute('stroke-dasharray', (v.currentTime * 100 / v.duration) + ' 100');
    });
  });

  function togglePlay() { auto = false; play = !play; playback(); }
  prev.addEventListener('click', () => select(target - 1));
  next.addEventListener('click', () => select(target + 1));
  toggle.addEventListener('click', togglePlay);
  section.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey || ![reel,prev,toggle,next].includes(e.target)) return;
    if (e.key === 'ArrowLeft') select(target - 1);
    else if (e.key === 'ArrowRight') select(target + 1);
    else if (e.key === 'Home') select(target + distance(0, target));
    else if (e.key === 'End') select(target + distance(count - 1, target));
    else if (e.target === reel && (e.key === ' ' || e.key === 'Enter')) togglePlay();
    else return;
    e.preventDefault();
  });

  reel.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !e.isPrimary || drag) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, width: cards[selected].offsetWidth,
      hit: cards.indexOf(e.target.closest('figure')), moving: false };
    reel.setPointerCapture(e.pointerId);
  });
  reel.addEventListener('pointermove', e => {
    if (e.pointerId !== drag?.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moving) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
      if (Math.abs(dx) < Math.abs(dy)) { drag = null; reel.releasePointerCapture(e.pointerId); return; }
      drag.moving = true;
      drag.start = position;
      pauseAnimation();
      reel.classList.add('dragging');
    }
    position = drag.start - dx / drag.width;
    draw();
  });
  function release(e) {
    if (e.pointerId !== drag?.id) return;
    const { moving, hit, start } = drag;
    drag = null;
    reel.classList.remove('dragging');
    if (moving) {
      const delta = position - start;
      const n = Math.abs(delta) > .16 ? Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta))) : 0;
      select(Math.round(start) + n);
    } else if (e.type === 'pointerup' && hit >= 0) {
      if (hit === selected) togglePlay();
      else select(target + distance(hit, target));
    }
  }
  reel.addEventListener('pointerup', release);
  reel.addEventListener('lostpointercapture', release);
  reel.addEventListener('pointercancel', release);
  const preference = () => {
    play = auto = allowMotion();
    playback();
  };
  new MutationObserver(preference).observe(html, { attributes:true, attributeFilter:['data-motion'] });
  reduced.addEventListener('change', preference);
  document.addEventListener('visibilitychange', playback);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting && entry.intersectionRatio >= .25;
    playback();
  }, { threshold: [0, .25] }).observe(reel);
  select(0, false);
})();
