// Сайт Kadro: свежий установщик и звёзды с GitHub, появление блоков, главы с «прилипшим» кадром, плёнка шаблонов.
// старый адрес сайта (honeyjostar.github.io/kadro) — сразу на новый
if (location.hostname === 'honeyjostar.github.io') {
  location.replace(`https://kadro-editor.github.io${location.pathname.replace(/^\/kadro/, '') || '/'}${location.search}${location.hash}`);
}
(() => {
  const REPO = 'honeyjostar/kadro';
  const calm = () => document.documentElement.dataset.motion === 'off' ||
    (!document.documentElement.dataset.motion && matchMedia('(prefers-reduced-motion: reduce)').matches);

  // прямая ссылка на установщик последней версии и его размер; звёзды
  const mb = (b) => Math.round(b / 1048576);
  fetch(`https://api.github.com/repos/${REPO}/releases/latest`).then((r) => (r.ok ? r.json() : null)).then((rel) => {
    // полный установщик, не веб-установщик: маленький загрузчик без подписи антивирусы с ИИ-эвристикой считают
    // подозрительным (12 из 69 на VirusTotal против 1 из 53 у полного); имя без номера — если есть в выпуске
    const as = rel?.assets ?? [];
    const a = as.find((x) => x.name === 'Kadro-Setup.exe') ?? as.find((x) => /^Kadro-Setup-[\d.]+\.exe$/i.test(x.name));
    if (!a) return;
    if (/^v?\d+\.\d+\.\d+$/.test(rel.tag_name)) {
      document.querySelectorAll('[data-stable]').forEach(el => { el.textContent = rel.tag_name.replace(/^v/,''); });
    }
    document.querySelectorAll('[data-dl]').forEach((el) => { el.href = a.browser_download_url; });
    document.querySelectorAll('[data-size]').forEach((el) => { el.textContent = el.dataset.size.replace('{mb}', mb(a.size)); });
  }).catch(() => undefined);
  fetch(`https://api.github.com/repos/${REPO}`).then((r) => (r.ok ? r.json() : null)).then((repo) => {
    if (!repo) return;
    document.querySelectorAll('[data-stars]').forEach((el) => { el.textContent = el.dataset.stars.replace('{n}', repo.stargazers_count); });
  }).catch(() => undefined);

  // блоки появляются при прокрутке
  const rise = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); rise.unobserve(e.target); } }), { rootMargin: '0px 0px -12% 0px' });
  document.querySelectorAll('.rise').forEach((el) => rise.observe(el));

  // главы: какая глава посередине экрана — тот кадр и показываем
  const shots = [...document.querySelectorAll('.stage img')];
  const chapters = [...document.querySelectorAll('.chapter')];
  const pick = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    const i = chapters.indexOf(e.target);
    chapters.forEach((c, k) => c.classList.toggle('on', k === i));
    shots.forEach((s, k) => s.classList.toggle('on', k === i));
  }), { rootMargin: '-45% 0px -45% 0px' });
  chapters.forEach((c) => pick.observe(c));

  // ролики играют, только пока их видно
  const active = new Set();
  const toggle = v => {
    if (v.closest('.film')) v.controls = calm();
    if (active.has(v) && !document.hidden && !calm()) v.play().catch(() => undefined);
    else v.pause();
  };
  const play = new IntersectionObserver((es) => es.forEach((e) => {
    if (e.isIntersecting) active.add(e.target);
    else active.delete(e.target);
    toggle(e.target);
  }), { threshold: 0.15 });
  document.querySelectorAll('.film video, .bgrow video').forEach((el) => play.observe(el));
  for (const event of ['kadro-motion', 'visibilitychange']) document.addEventListener(event, () => active.forEach(toggle));
})();

// «Покрути сам»: вкладки и кнопки меняют настоящий ролик Kadro; фильтры — ползунок «до / после»
(() => {
  const box = document.querySelector('.try');
  if (!box) return;
  const base = box.dataset.base;
  const video = box.querySelector('.device video');
  const ba = box.querySelector('.ba');
  const top = box.querySelector('.ba-top');
  const range = box.querySelector('.ba-range');
  const sound = box.querySelector('.sound');
  const tabs = [...box.querySelectorAll('[role=tab]')];
  let visible = false;
  const setSound = (on) => { video.muted = !on; sound.textContent = on ? sound.dataset.off : sound.dataset.on; };
  const show = (kind, id) => {
    if (kind === 'filt') {
      video.pause(); video.hidden = true; ba.hidden = false; sound.hidden = true;
      top.src = `${base}/filt/${id}.webp`;
      return;
    }
    ba.hidden = true; video.hidden = false;
    sound.hidden = kind !== 'meme';
    if (kind !== 'meme') setSound(false);
    video.poster = `${base}/${kind}/${id}.jpg`;
    video.innerHTML = `<source src="${base}/${kind}/${id}.webm" type="video/webm"><source src="${base}/${kind}/${id}.mp4" type="video/mp4">`;
    video.load();
    video.play().catch(() => undefined); // показ — по нажатию человека, ролик точно на экране
  };
  tabs.forEach((t) => t.addEventListener('click', () => {
    tabs.forEach((x) => x.setAttribute('aria-selected', String(x === t)));
    box.querySelectorAll('.pane').forEach((p) => { p.hidden = p.id !== `pane-${t.dataset.tab}`; });
    const first = box.querySelector(`#pane-${t.dataset.tab} .opt`);
    first?.click();
  }));
  box.querySelectorAll('.opt').forEach((b) => b.addEventListener('click', () => {
    b.parentElement.querySelectorAll('.opt').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    show(b.dataset.kind, b.dataset.id);
  }));
  range.addEventListener('input', () => { ba.style.setProperty('--cut', `${range.value}%`); });
  sound.addEventListener('click', () => setSound(video.muted));
  function autoPreview() {
    const motion = document.documentElement.dataset.motion;
    if (visible && !document.hidden && !video.hidden && (motion === 'on' || (!motion && !matchMedia('(prefers-reduced-motion: reduce)').matches))) video.play().catch(() => undefined);
    else video.pause();
  }
  for (const event of ['kadro-motion', 'visibilitychange']) document.addEventListener(event, autoPreview);
  new IntersectionObserver((es) => es.forEach((e) => {
    visible = e.isIntersecting;
    autoPreview();
  }), { threshold: 0.3 }).observe(video.parentElement);
})();

// После скачивания даём ссылку на опубликованные контрольные суммы установщиков.
(() => {
  const btns = [...document.querySelectorAll('[data-dl]')];
  if (!btns.length) return;
  const en = document.documentElement.lang === 'en';
  const T = en ? {
    title: 'Kadro is downloading',
    s1: 'Find <b>Kadro-Setup</b> in your browser’s downloads.',
    s2: 'Check the file against <a href="https://github.com/honeyjostar/kadro/releases/latest/download/SHA256SUMS.txt">SHA256SUMS.txt</a> from the official release.',
    s3: 'If the checksum differs or Windows flags the file, stop and check the download source before installing.',
    again: 'Download didn’t start?', direct: 'Direct link', help: 'Questions?', close: 'Close',
  } : {
    title: 'Kadro скачивается',
    s1: 'Найди <b>Kadro-Setup</b> в загрузках браузера.',
    s2: 'Сверь контрольную сумму файла со списком <a href="https://github.com/honeyjostar/kadro/releases/latest/download/SHA256SUMS.txt">SHA256SUMS.txt</a> на странице выпуска.',
    s3: 'Если сумма отличается или Windows показывает предупреждение, отложи установку и проверь источник загрузки.',
    again: 'Загрузка не началась?', direct: 'Прямая ссылка', help: 'Вопросы?', close: 'Закрыть',
  };
  let box = null;
  const close = () => { if (box) box.hidden = true; };
  const open = (href) => {
    if (!box) {
      box = document.createElement('aside');
      box.className = 'after-dl';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-labelledby', 'after-dl-title');
      box.innerHTML = `<button class="x" type="button" aria-label="${T.close}">×</button>
        <h2 id="after-dl-title">${T.title}</h2>
        <ol><li>${T.s1}</li><li>${T.s2}</li><li>${T.s3}</li></ol>
        <p class="more">${T.again} <a class="direct" href="">${T.direct}</a> · ${T.help} <a href="https://t.me/kadroOffical">Telegram</a></p>`;
      box.querySelector('.x').addEventListener('click', close);
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
      document.body.append(box);
    }
    box.querySelector('.direct').href = href;
    box.hidden = false;
    box.querySelector('.x').focus({ preventScroll: true });
  };
  // загрузку не трогаем: ссылка ведёт на файл как обычно, окно — рядом
  btns.forEach((b) => b.addEventListener('click', () => setTimeout(() => open(b.href), 0)));
})();

// приглашение от друга: ?ref=КОД — показываем, что ввести в Kadro
(() => {
  const ref = new URLSearchParams(location.search).get('ref');
  if (!ref || !/^[A-Z0-9]{6}$/i.test(ref)) return;
  const bar = document.createElement('div');
  bar.className = 'ref-bar';
  bar.setAttribute('role', 'status');
  const en = document.documentElement.lang === 'en';
  bar.innerHTML = en
    ? `A friend invited you. Install Kadro and enter the code <b>KADRO-${ref.toUpperCase()}</b> in Settings → Friends to unlock the Creator pack.`
    : `Тебя пригласил друг. Установи Kadro и введи код <b>KADRO-${ref.toUpperCase()}</b> в «Настройки» → «Друзья» — откроется «Набор создателя».`;
  document.body.prepend(bar);
})();
