(() => {
  const $ = s => document.querySelector(s);
  const COLORS = ['#E0334F', '#F5A02C', '#1FAE7A', '#6C8CFF', '#F06BB0', '#22B4C6', '#9A4FD8', '#A9B7CF'];   // one per person, so also the maximum
  const TEXT = {
    de: {
      title: 'Weihnachtsrad: Wer packt als Nächstes aus?', h1: 'Wer packt als Nächstes aus?',
      intro: 'Tragt eure Namen ein und wie viele Geschenke jeder hat. Mit jedem Geschenk brennt die Kerze ein Stück herunter.',
      setup: 'Rad aufgehen lassen', play: 'Rad drehen', done: 'Neue Runde', edit: 'Namen ändern', next: 'Weiter', soundOff: 'Ton aus', soundOn: 'Ton an',
      twoNames: 'Tragt mindestens zwei Namen ein.', noGifts: 'Mindestens eine Person braucht noch ein Geschenk.',
      gifts: n => n === 1 ? 'Geschenk' : 'Geschenke', left: (n, g) => `noch ${n}<span> ${g}</span>`, none: '<span>alles </span>ausgepackt',
      verdict: 'darf als Nächstes auspacken!', after: (n, g) => `Danach liegen noch ${n} ${g} für dich bereit.`, last: 'Das ist dein letztes Geschenk.',
      add: 'Name hinzufügen', name: i => `Name ${i}`, nameOf: i => `Name von Person ${i}`, giftsOf: i => `Geschenke von Person ${i}`,
      less: i => `Person ${i}: ein Geschenk weniger`, more: i => `Person ${i}: ein Geschenk mehr`, remove: i => `Person ${i} entfernen`,
      greeting: ['Frohe', 'Weihnachten'], other: 'English',
    },
    en: {
      title: 'Christmas wheel: who unwraps next?', h1: 'Who unwraps next?',
      intro: 'Enter your names and how many presents each of you has. Every present burns the candle down a little.',
      setup: 'Let the wheel rise', play: 'Spin the wheel', done: 'New round', edit: 'Edit names', next: 'Continue', soundOff: 'Sound off', soundOn: 'Sound on',
      twoNames: 'Enter at least two names.', noGifts: 'At least one person needs a present.',
      gifts: n => n === 1 ? 'present' : 'presents', left: (n, g) => `${n}<span> ${g}</span> left`, none: '<span>all </span>unwrapped',
      verdict: 'gets to unwrap next!', after: (n, g) => `After this, ${n} more ${g} ${n === 1 ? 'is' : 'are'} waiting for you.`, last: 'This is your last present.',
      add: 'Add a name', name: i => `Name ${i}`, nameOf: i => `Name of person ${i}`, giftsOf: i => `Presents of person ${i}`,
      less: i => `Person ${i}: one present fewer`, more: i => `Person ${i}: one present more`, remove: i => `Remove person ${i}`,
      greeting: ['Merry', 'Christmas'], other: 'Deutsch',
    },
  };
  let lang = 'de';
  try { if (localStorage.getItem('weihnachtsrad-lang') === 'en') lang = 'en'; } catch {}
  let L = TEXT[lang];
  const MAX = 24, KEY = 'weihnachtsrad-2';
  try { localStorage.removeItem('weihnachtsrad-familie'); } catch {}   // older version stored prefilled names
  const body = document.body, stage = $('#stage'), form = $('#form'), go = $('#go'), goText = $('#go span');
  const reveal = $('#reveal'), wheelCv = $('#wheel'), villageCv = $('#village');
  const wctx = wheelCv.getContext('2d'), vctx = villageCv.getContext('2d');
  const wait = ms => new Promise(r => setTimeout(r, ms));

  let phase = 'setup', wheelOn = false, lamps = 0, geo;
  let people = [], nextId = 0;

  /* ---------- rules ---------- */
  const active = () => people.filter(p => p.name);
  const total = () => active().reduce((s, p) => s + p.count, 0);

  // Every remaining gift is one ticket, so everyone tends to finish at about the same time.
  function pick(list, ticket) {
    for (const p of list) if ((ticket -= p.count) < 0) return p;
  }
  console.assert([0, 1, 2, 3].map(t => pick([{ count: 1 }, { count: 0 }, { count: 3 }], t).count).join() === '1,3,3,3', 'pick()');

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ phase: phase === 'setup' ? 'setup' : 'play', people: people.map(({ name, count, color }) => ({ name, count, color })) })); } catch {}
  }
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      s.people.slice(0, COLORS.length).forEach(p => addPerson(String(p.name).slice(0, 16), clamp(p.count), p.color));
      return s.phase;
    } catch {}
    if (!people.length) for (let i = 0; i < 4; i++) addPerson();
  }
  const clamp = v => Math.min(MAX, Math.max(0, Math.round(+v) || 0));

  /* ---------- candles + inputs ---------- */
  function addPerson(name = '', count = 3, color) {
    const free = COLORS.filter(c => !people.some(p => p.color === c));
    if (!free.includes(color)) color = free[0];
    const id = nextId++, p = { id, name, count, color };
    const el = $('#person').content.firstElementChild.cloneNode(true);
    $('#add').before(el);
    const nameEl = el.querySelector('.name'), num = el.querySelector('.num');
    people.push(Object.assign(p, { el, nameEl, numEl: num, candle: Candles.create(el.querySelector('canvas'), { color, phase: id * 1.7 }) }));
    nameEl.value = name; num.value = count;
    nameEl.oninput = () => { p.name = nameEl.value.trim(); $('#hint').textContent = ''; syncCandle(p); save(); };
    const setCount = v => { p.count = clamp(v); people.forEach(syncCandle); save(); };
    num.oninput = () => setCount(num.value);
    num.onchange = () => { num.value = p.count; };
    el.querySelectorAll('[data-step]').forEach(b => {
      b.onclick = () => { setCount(p.count + +b.dataset.step); num.value = p.count; };
    });
    el.querySelector('.remove').onclick = () => {
      const box = el.querySelector('canvas').getBoundingClientRect();
      Snow.burst(box.x + box.width / 2, box.bottom - 30);
      if (p.lit) Sound.puff();
      removePerson(p); arrange(); people.forEach(syncCandle); save();
      $('#add').focus({ preventScroll: true });
    };
    return p;
  }
  function removePerson(p) {
    people = people.filter(q => q !== p);
    p.el.remove();
  }
  $('#add').onclick = () => {
    const p = addPerson();
    arrange(); people.forEach(syncCandle); save();
    p.nameEl.focus();
  };

  // Half of the candles go left of the wheel, half right.
  function arrange() {
    const n = people.length, left = Math.ceil(n / 2), list = $('#people');
    list.style.setProperty('--l', left);
    list.style.setProperty('--r', n - left);
    list.classList.toggle('few', n <= 2);
    list.classList.toggle('full', n === COLORS.length);
    people.forEach((p, i) => {
      p.el.style.gridColumn = i < left ? i + 1 : i + 2;
      p.nameEl.placeholder = L.name(i + 1);
      const label = (sel, text) => p.el.querySelector(sel).setAttribute('aria-label', text);
      label('.name', L.nameOf(i + 1));
      label('.num', L.giftsOf(i + 1));
      label('[data-step="-1"]', L.less(i + 1));
      label('[data-step="1"]', L.more(i + 1));
      label('.remove', L.remove(i + 1));
    });
    if (geo) {
      Life.arrange(left, n - left);
      layoutLedges();
    }
  }
  const resume = load();
  arrange();

  let tallest = 1;
  function syncCandle(p) {
    if (phase === 'setup') tallest = Math.max(1, ...people.map(q => q.count));
    p.candle.setGifts(p.count, tallest);
    const burn = !!p.name && p.count > 0;
    if (burn !== !!p.lit) {
      if (burn) { p.candle.light(); Sound.ignite(); }
      else if (p.count) { p.candle.extinguish(); Sound.puff(); }
      else setTimeout(() => Sound.puff(), 1500);   // burns down to 0 and goes out by itself
      p.lit = burn;
    }
    p.el.querySelector('.who').textContent = p.name;
    p.el.querySelector('.rest').innerHTML = p.count ? L.left(p.count, L.gifts(p.count)) : L.none;
  }
  function syncAll() {
    people.forEach(syncCandle);
    Wheel.setSegments(active().map(p => ({ id: p.id, name: p.name, color: p.color, weight: p.count })));
  }

  /* ---------- phases ---------- */
  function setPhase(next) {
    phase = body.dataset.phase = next;
    goText.textContent = L[next] ?? L.play;
    save();
    setTimeout(layoutLedges, 1500);
  }

  // The wheel rises like a small moon behind the village, then flies towards the viewer.
  // Queued, so "Namen ändern" followed by a quick restart cannot overlap.
  let moving = Promise.resolve();
  const moveWheel = up => moving = moving.then(() => glide(up));
  async function glide(up) {
    wheelOn = true;
    wheelCv.style.visibility = 'visible';
    const far = `translateY(${innerHeight * .42}px) scale(.26)`, sky = `translateY(${innerHeight * -.2}px) scale(.3)`;
    const fly = (from, to, ms, easing) => wheelCv.animate([{ transform: from }, { transform: to }], { duration: REDUCED ? 1 : ms, easing, fill: 'forwards' }).finished;
    const behind = b => b ? villageCv.before(wheelCv) : form.before(wheelCv);
    if (up) {
      behind(true);
      await fly(far, sky, 2300, 'cubic-bezier(.2,.6,.3,1)');
      behind(false);
      await fly(sky, 'none', 1300, 'cubic-bezier(.6,0,.2,1)');
    } else {
      await fly('none', sky, 1000, 'cubic-bezier(.6,0,.2,1)');
      behind(true);
      await fly(sky, far, 1600, 'cubic-bezier(.6,0,.8,.4)');
      wheelOn = false;
      wheelCv.style.visibility = 'hidden';
    }
  }

  async function start() {
    const hint = active().length < 2 ? L.twoNames : !total() ? L.noGifts : '';
    $('#hint').textContent = hint;
    if (hint) { people.find(p => !p.name)?.nameEl.focus(); return; }
    people.filter(p => !p.name).forEach(removePerson);   // empty fields do not play
    arrange(); people.forEach(syncCandle);
    document.activeElement?.blur();
    setPhase('rise');
    syncAll();
    Snow.shake();
    await moveWheel(true);
    setPhase('play');
    go.focus({ preventScroll: true });
  }

  async function spin() {
    const ticket = Math.floor(crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32 * total());
    const winner = pick(active(), ticket);
    setPhase('spin');
    Snow.shake(); Snow.gust(Math.random() < .5 ? -1 : 1);
    Sound.spin();
    await Wheel.spinTo(winner.id);
    winner.count--;
    save();
    await jump(winner);
    await showWinner(winner);
    syncAll();
    if (total()) { setPhase('play'); go.focus({ preventScroll: true }); }
    else finale();
  }

  // The winning candle hops for joy while the wheel gives a little bounce.
  async function jump(p) {
    if (REDUCED) return wait(900);
    const cv = p.el.querySelector('canvas'), box = cv.getBoundingClientRect(), hop = innerHeight * .07;
    const land = () => Snow.burst(box.x + box.width / 2, box.bottom - 14);
    wheelCv.animate([{ scale: 1 }, { scale: 1.06 }, { scale: 1 }], { duration: 600, easing: 'ease-in-out' });
    cv.style.transformOrigin = '50% 96%';
    for (const [k, lean] of [[.7, -5], [1.3, 6], [1, -3]]) {
      await cv.animate([
        { transform: 'scale(1.12, .86)', easing: 'cubic-bezier(.2,.7,.4,1)' },
        { transform: `translateY(${-hop * k}px) rotate(${lean}deg) scale(.95, 1.07)`, offset: .5, easing: 'cubic-bezier(.6,0,.8,.3)' },
        { transform: 'scale(1.12, .86)' }], { duration: 430 }).finished;
      land();
    }
    await cv.animate([{ transform: 'scale(1.12, .86)' }, { transform: 'scale(.97, 1.04)' }, { transform: 'none' }], 260).finished;
  }

  async function showWinner(p) {
    const h = $('#winner');
    h.setAttribute('aria-label', p.name);
    h.replaceChildren(...[...p.name].map((c, i) => {
      if (c === ' ') return ' ';
      const s = document.createElement('span');
      s.textContent = c; s.ariaHidden = true;
      s.style.cssText = `--i:${i};--turn:${i % 2 ? 200 : -200}deg`;
      return s;
    }));
    reveal.style.setProperty('--c', p.color);
    h.classList.toggle('long', p.name.length > 8);
    $('#left').textContent = p.count ? L.after(p.count, L.gifts(p.count)) : L.last;
    reveal.classList.add('open');
    stage.inert = true;
    Sound.drum();
    await Gift.open(p.color);
    Sound.reveal();
    reveal.classList.add('named');
    Life.cheer();
    Party.play(p.color);
    Fx.confetti(innerWidth * .5, innerHeight * .6, p.color);
    setTimeout(() => { Fx.confetti(innerWidth * .12, innerHeight * .75, p.color); Fx.confetti(innerWidth * .88, innerHeight * .75, p.color); }, 450);
    $('#next').focus({ preventScroll: true });
    await new Promise(r => { $('#next').onclick = r; });
    reveal.classList.remove('named');
    Party.stop();
    await Gift.close();
    reveal.classList.remove('open');
    stage.inert = false;
  }

  async function finale() {
    setPhase('rise');
    await wait(REDUCED ? 0 : 1800);          // let the last candle burn out first
    await moveWheel(false);
    setPhase('done');
    Fx.finale(); Sound.finale(); Sleigh.fly(); Life.cheer();
    go.focus({ preventScroll: true });
  }

  form.onsubmit = e => {
    e.preventDefault();
    if (phase === 'setup') start();
    else if (phase === 'play') spin();
    else if (phase === 'done') { Fx.stop(); people.forEach(p => { p.count = 3; }); toSetup(); }
  };
  wheelCv.onclick = e => { if (phase === 'play' && Math.hypot(e.offsetX - geo.S / 2, e.offsetY - geo.S / 2) < geo.R) spin(); };
  $('#edit').onclick = () => { moveWheel(false); toSetup(); };
  function toSetup() {
    setPhase('setup');
    people.forEach(p => { p.numEl.value = p.count; });
    syncAll();
  }

  /* ---------- language ---------- */
  function applyLang() {
    document.documentElement.lang = lang;
    document.title = L.title;
    for (const [sel, text] of [['h1', L.h1], ['#intro p', L.intro], ['#edit', L.edit], ['#next span', L.next], ['#verdict', L.verdict], ['#lang', L.other], ['#hint', ''], ['#mute', muted ? L.soundOn : L.soundOff]]) $(sel).textContent = text;
    $('#add').setAttribute('aria-label', L.add);
    goText.textContent = L[phase] ?? L.play;
    Fx.setText(L.greeting);
    arrange();
    people.forEach(syncCandle);
  }
  $('#lang').onclick = () => {
    lang = lang === 'de' ? 'en' : 'de';
    L = TEXT[lang];
    try { localStorage.setItem('weihnachtsrad-lang', lang); } catch {}
    applyLang();
  };

  /* ---------- sound ---------- */
  let muted = false;
  $('#mute').onclick = e => {
    muted = !muted;
    Sound.setMuted(muted);
    e.currentTarget.textContent = muted ? L.soundOn : L.soundOff;
  };
  for (const ev of ['pointerdown', 'click', 'keydown']) addEventListener(ev, () => Sound.unlock());   // iOS only allows audio from click, and may suspend it again
  Wheel.onTick = s => Sound.tick(s);

  /* ---------- pointer ---------- */
  addEventListener('pointermove', e => { POINTER.px = e.clientX; POINTER.py = e.clientY; });
  document.documentElement.addEventListener('pointerleave', () => { POINTER.px = POINTER.py = -9999; });
  for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, e => { if (e.pointerType === 'touch') POINTER.px = POINTER.py = -9999; });
  addEventListener('pointerdown', e => { if (!e.target.closest('button, input, #wheel, #reveal')) Snow.burst(e.clientX, e.clientY); });

  /* ---------- layout + loop ---------- */
  function layoutLedges() {
    Snow.setLedges([...document.querySelectorAll('.name, #go')].map(el => el.getBoundingClientRect()).filter(r => r.width).map(r => ({ x: r.x, y: r.y, w: r.width })));
  }
  $('#people').onscroll = layoutLedges;
  function resize() {
    const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio, 1.5);
    const portrait = h > w;
    const R = portrait ? Math.min(w * .43, h * .235) : Math.min(h * .37, w * .235);
    const S = Math.round(R * 2.8), cy = h * (portrait ? .315 : .435);
    geo = { w, h, dpr, S, r: R / 1.2, R };
    villageCv.width = w * dpr; villageCv.height = h * dpr;
    wheelCv.width = wheelCv.height = S * dpr;
    Object.assign(wheelCv.style, { width: S + 'px', height: S + 'px', left: (w - S) / 2 + 'px', top: cy - S / 2 + 'px' });
    for (const m of [Sleigh, Village, Life, Party]) m.resize(w, h, dpr);
    Wheel.resize(geo.r, dpr); Wreath.resize(geo.r, R, dpr);
    for (const m of [Sky, Snow, Gift, Fx]) m.resize();
    people.forEach(p => p.candle.resize());
    arrange();
  }
  let resizeTimer;
  addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resize, 150); });

  let last = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, .05), t = now / 1000;
    last = now;
    const { w, h, dpr, S, r, R } = geo, k = 1 - Math.exp(-dt * 4), on = POINTER.px > -9999;
    POINTER.x += ((on ? POINTER.px / w * 2 - 1 : 0) - POINTER.x) * k;
    POINTER.y += ((on ? POINTER.py / h * 2 - 1 : 0) - POINTER.y) * k;
    const energy = phase === 'done' || reveal.classList.contains('named') ? 1 : Wheel.speed;
    lamps += (energy - lamps) * k;
    Sky.energy = Village.energy = lamps; Wreath.energy = energy;

    Sky.frame(dt, t);
    vctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    vctx.clearRect(0, 0, w, h);
    Sleigh.draw(vctx, w, h, dt, t);
    Village.draw(vctx, w, h, dt, t);
    Life.draw(vctx, w, h, dt, t);
    const covered = reveal.classList.contains('named');   // barely visible behind the winner, so save the GPU
    if (wheelOn && !covered) {
      wctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      wctx.clearRect(0, 0, S, S);
      Wheel.draw(wctx, S / 2, S / 2, r, dt, t);
      Wreath.draw(wctx, S / 2, S / 2, r, R, dt, t);
      Wheel.drawPointer(wctx, S / 2, S / 2, r, R, t);
    }
    if (!covered) for (const p of people) p.candle.frame(dt, t);
    Party.frame(dt, t);
    Snow.frame(dt, t);
    Gift.frame(dt, t);
    Fx.frame(dt, t);
  }

  document.fonts.load('600 40px "Grenze Gotisch"').catch(() => {}).then(() => {
    Sky.init($('#sky')); Snow.init($('#snow')); Party.init($('#party')); Gift.init($('#gift')); Fx.init($('#fx'));
    resize();
    applyLang();
    toSetup();
    if (resume === 'play' && active().length > 1 && total()) start();
    requestAnimationFrame(now => { last = now; frame(now); });
  });
})();
