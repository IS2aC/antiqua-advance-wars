// Comportement de la landing : langue, menu, peuples, troupes, galerie, FAQ, partage.
(() => {
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const TEXTS = window.TEXTS;

  // Couleurs d'équipe des peuples (rampe des sprites du jeu).
  const COLORS = {
    koush: '#3A73D1',
    carthage: '#D13A2E',
    almoravides: '#2EAE4E',
    ashanti: '#D1A72E',
    dahomey: '#8A3FC4',
    sosso: '#D9711E',
  };
  const UNIT_TYPES = ['fantassin', 'lancier', 'archers', 'cavalerie', 'char', 'catapulte'];
  const REEL = ['combat-face', 'combat-charge', 'combat-sonnes'];

  const saved = localStorage.getItem('alk-lang');
  let lang =
    saved && TEXTS[saved] ? saved : navigator.language?.startsWith('fr') === false ? 'en' : 'fr';
  let people = 'koush';
  let t = TEXTS[lang];

  const icon = (id) => `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;
  const esc = (s) =>
    String(s).replace(
      /[&<>"]/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
    );

  // ——— Rendu des listes ———
  function accordion(el, items) {
    el.innerHTML = items
      .map(
        (i) => `<details><summary>${esc(i.t)}${icon('plus')}</summary><p>${esc(i.d)}</p></details>`,
      )
      .join('');
  }

  function renderCrests() {
    $('#crests').innerHTML = t.peoples
      .map(
        (p) =>
          `<button type="button" role="tab" id="tab-${p.id}" data-id="${p.id}" aria-selected="${p.id === people}" tabindex="${p.id === people ? 0 : -1}" aria-controls="people-card" aria-label="${esc(p.name)}"><img src="assets/peuples/${p.id}-ecusson.webp" alt="" width="203" height="237" loading="lazy"></button>`,
      )
      .join('');
  }

  function showPeople(id, focus = false) {
    people = id;
    const p = t.peoples.find((x) => x.id === id) ?? t.peoples[0];
    const section = $('#peuples');
    section.style.setProperty('--people', COLORS[id]);
    $$('#crests button').forEach((b) => {
      const on = b.dataset.id === id;
      b.setAttribute('aria-selected', on);
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    });
    $('#people-card').setAttribute('aria-labelledby', `tab-${id}`);
    $('#people-card').innerHTML =
      `<h3>${esc(p.name)}</h3><p class="traits">${esc(p.traits)}</p><p>${esc(p.text)}</p><p class="leader"><b>${esc(t.leaderLabel)}</b>${esc(p.leader)}</p>`;
    const img = $('#leader-img');
    const src = `assets/peuples/${id}-roi.webp`;
    if (!img.src.endsWith(src)) {
      img.classList.add('fading');
      const next = new Image();
      next.onload = next.onerror = () => {
        img.src = src;
        img.alt = p.leader;
        img.classList.remove('fading');
      };
      next.src = src;
    } else img.alt = p.leader;
    renderUnits();
  }

  function renderUnits() {
    $('#units').innerHTML = t.troops
      .map(
        (u, i) =>
          `<li><span class="sprite"><img src="assets/units/${people}-${UNIT_TYPES[i]}.png" width="32" height="32" alt="" loading="lazy"></span><h3>${esc(u.name)}</h3><p>${esc(u.role)}</p><dl><div><dt>${esc(t.cost)}</dt><dd>${esc(u.cost)}</dd></div><div><dt>${esc(t.move)}</dt><dd>${u.move}</dd></div><div><dt>${esc(t.range)}</dt><dd>${esc(u.range)}</dd></div></dl></li>`,
      )
      .join('');
  }

  function renderShots() {
    $('#shots').innerHTML = t.shots
      .map(
        (s, i) =>
          `<button type="button" data-i="${i}"><img src="assets/shots/${s.src}.webp" width="1300" height="800" alt="" loading="lazy"><span>${esc(s.t)}${icon('full')}</span></button>`,
      )
      .join('');
  }

  function renderModes() {
    $('#modes-list').innerHTML = t.modes
      .map((m) => `<li><h3>${esc(m.t)}</h3><p>${esc(m.d)}</p></li>`)
      .join('');
  }

  // ——— Langue ———
  function applyLang(next) {
    lang = next;
    t = TEXTS[lang];
    document.documentElement.lang = lang;
    localStorage.setItem('alk-lang', lang);
    $$('[data-t]').forEach((el) => {
      const v = t[el.dataset.t];
      if (typeof v === 'string') el.textContent = v;
    });
    $('#lang-btn b').textContent = lang.toUpperCase();
    $('#lang-btn').setAttribute('aria-label', t.lang);
    $('#burger').setAttribute('aria-label', t.menu);
    $('#reel').setAttribute('aria-label', t.reelOpen);
    $$('.close').forEach((b) => b.setAttribute('aria-label', t.close));
    $('#viewer .prev').setAttribute('aria-label', t.prev);
    $('#viewer .next').setAttribute('aria-label', t.next);
    $$('#lang-list button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.lang === lang));
    accordion($('#topics'), t.topics);
    accordion(
      $('#faqs'),
      t.faqs.map((f) => ({ t: f.q, d: f.a })),
    );
    renderCrests();
    renderShots();
    renderModes();
    showPeople(people);
  }

  const langBtn = $('#lang-btn');
  const langList = $('#lang-list');
  langBtn.addEventListener('click', () => {
    const open = langList.hidden;
    langList.hidden = !open;
    langBtn.setAttribute('aria-expanded', open);
  });
  langList.addEventListener('click', (e) => {
    const b = e.target.closest('[data-lang]');
    if (!b) return;
    applyLang(b.dataset.lang);
    langList.hidden = true;
    langBtn.setAttribute('aria-expanded', false);
    langBtn.focus();
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.lang') && !langList.hidden) {
      langList.hidden = true;
      langBtn.setAttribute('aria-expanded', false);
    }
  });

  // ——— Peuples : onglets au clic et aux flèches ———
  $('#crests').addEventListener('click', (e) => {
    const b = e.target.closest('[data-id]');
    if (b) showPeople(b.dataset.id);
  });
  $('#crests').addEventListener('keydown', (e) => {
    const ids = t.peoples.map((p) => p.id);
    const i = ids.indexOf(people);
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (step) {
      e.preventDefault();
      showPeople(ids[(i + step + ids.length) % ids.length], true);
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      showPeople(ids[e.key === 'Home' ? 0 : ids.length - 1], true);
    }
  });

  // ——— En-tête, menu, section courante ———
  const header = $('#top');
  const nav = $('#nav');
  const burger = $('#burger');
  const onScroll = () => header.classList.toggle('solid', window.scrollY > 40);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const closeMenu = () => {
    nav.classList.remove('open');
    burger.setAttribute('aria-expanded', false);
  };
  burger.addEventListener('click', () => {
    const open = !nav.classList.contains('open');
    nav.classList.toggle('open', open);
    burger.setAttribute('aria-expanded', open);
  });
  nav.addEventListener('click', (e) => e.target.closest('a') && closeMenu());
  document.addEventListener('keydown', (e) => e.key === 'Escape' && closeMenu());

  const links = $$('#nav a');
  const spy = new IntersectionObserver(
    (entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        links.forEach((a) => {
          const on = a.getAttribute('href') === `#${en.target.id}`;
          a.classList.toggle('current', on);
          if (on) a.setAttribute('aria-current', 'location');
          else a.removeAttribute('aria-current');
        });
      }
    },
    { rootMargin: '-45% 0px -50% 0px' },
  );
  links.forEach((a) => {
    const s = $(a.getAttribute('href'));
    if (s) spy.observe(s);
  });

  // Apparition douce des titres et blocs au défilement.
  const reveal = new IntersectionObserver(
    (entries) => {
      for (const en of entries)
        if (en.isIntersecting) {
          en.target.classList.add('seen');
          reveal.unobserve(en.target);
        }
    },
    { rootMargin: '0px 0px -10% 0px' },
  );
  $$(
    '.section .heading, .feature, .peoples-copy, .peoples-art, .units, .shots, .mode-list, .join > *',
  ).forEach((el) => {
    el.classList.add('reveal');
    reveal.observe(el);
  });

  // ——— Galerie ———
  const viewer = $('#viewer');
  let current = 0;
  function openShot(i) {
    current = (i + t.shots.length) % t.shots.length;
    const s = t.shots[current];
    $('img', viewer).src = `assets/shots/${s.src}.webp`;
    $('img', viewer).alt = s.t;
    $('figcaption', viewer).textContent = s.t;
    if (!viewer.open) viewer.showModal();
  }
  $('#shots').addEventListener('click', (e) => {
    const b = e.target.closest('[data-i]');
    if (b) openShot(Number(b.dataset.i));
  });
  $('.prev', viewer).addEventListener('click', () => openShot(current - 1));
  $('.next', viewer).addEventListener('click', () => openShot(current + 1));
  viewer.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') openShot(current - 1);
    if (e.key === 'ArrowRight') openShot(current + 1);
  });

  // Glisser du doigt dans la visionneuse.
  let touchX = null;
  viewer.addEventListener('touchstart', (e) => (touchX = e.touches[0].clientX), { passive: true });
  viewer.addEventListener('touchend', (e) => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    if (Math.abs(dx) > 50) openShot(current + (dx < 0 ? 1 : -1));
    touchX = null;
  });

  // ——— Fenêtres : fermeture par le bouton ou en touchant le fond ———
  for (const d of $$('dialog')) {
    $('.close', d).addEventListener('click', () => d.close());
    d.addEventListener('click', (e) => e.target === d && d.close());
  }

  // ——— Images de combat qui défilent dans « Le jeu » ———
  const reelImg = $('#reel img');
  const dots = $$('.dots i');
  let reelIndex = 0;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  dots[0]?.classList.add('on');
  if (!reduced)
    setInterval(() => {
      if (document.hidden) return;
      reelIndex = (reelIndex + 1) % REEL.length;
      reelImg.style.opacity = '0';
      setTimeout(() => {
        reelImg.src = `assets/shots/${REEL[reelIndex]}.webp`;
        reelImg.style.opacity = '1';
        dots.forEach((d, i) => d.classList.toggle('on', i === reelIndex));
      }, 450);
    }, 4200);
  $('#reel').addEventListener('click', () =>
    openShot(t.shots.findIndex((s) => s.src === REEL[reelIndex])),
  );

  // ——— Crédits et partage ———
  $('#about').addEventListener('click', () => {
    $('#notice .notice-body').innerHTML = t.aboutHtml;
    $('#notice').showModal();
  });
  $('#share').addEventListener('click', async () => {
    const data = { title: document.title, url: location.href.split('#')[0] };
    try {
      if (navigator.share) await navigator.share(data);
      else {
        await navigator.clipboard.writeText(data.url);
        const label = $('#share span');
        label.textContent = t.shared;
        setTimeout(() => (label.textContent = t.share), 2000);
      }
    } catch {
      /* partage annulé */
    }
  });

  applyLang(lang);
})();
