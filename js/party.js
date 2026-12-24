// Extra show around the winner: ice crystal, garland, comets, plus a different guest act per draw.
window.Party = (() => {
  const TAU = Math.PI * 2, { sin, cos, abs, min, max, PI } = Math;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const ease = x => 1 - (1 - min(1, max(0, x))) ** 3;
  let ctx, W = 0, H = 0, D = 1, on = false, age = 0, fade = 0, color, glow = {}, arms = [], act, actors = [], deck = [];

  const circle = (x, y, r, f) => { ctx.fillStyle = f; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); };
  const oval = (x, y, a, b, f, rot = 0) => { ctx.fillStyle = f; ctx.beginPath(); ctx.ellipse(x, y, a, b, rot, 0, TAU); ctx.fill(); };
  const shape = (f, d) => { ctx.fillStyle = f; ctx.beginPath(); d(); ctx.fill(); };
  const line = (c, w, ...p) => { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]); ctx.stroke(); };
  const at = (x, y, s, rot, draw) => { ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(s, s); draw(); ctx.restore(); };
  function mix(hex, to, k) {
    const a = parseInt(hex.slice(1), 16), b = parseInt(to.slice(1), 16);
    return `rgb(${[16, 8, 0].map(s => Math.round((a >> s & 255) * (1 - k) + (b >> s & 255) * k)).join()})`;
  }
  function sprite(c) {
    if (glow[c]) return glow[c];
    const s = document.createElement('canvas'); s.width = s.height = 64;
    const g = s.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, '#fff'); r.addColorStop(.18, c); r.addColorStop(.45, c + '55'); r.addColorStop(1, c + '00');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    return glow[c] = s;
  }
  const shine = (c, x, y, r, a) => { ctx.globalAlpha = a * fade; ctx.drawImage(sprite(c), x - r, y - r, r * 2, r * 2); };

  /* ---------- characters, about 100 units high, origin at the feet ---------- */
  function gnome(t, up) {
    const lean = sin(t * 5) * 9;
    for (const s of [-1, 1]) {
      oval(s * 13, -4, 13, 7, '#4a2c20');
      line('#7c8fb8', 11, s * 22, -38, s * (36 + up * 4), -48 - up * 30);
      circle(s * (37 + up * 4), -52 - up * 31, 8, '#f3c9a5');
    }
    shape('#5d70a0', () => { ctx.moveTo(-27, -6); ctx.quadraticCurveTo(-32, -58, 0, -60); ctx.quadraticCurveTo(32, -58, 27, -6); ctx.closePath(); });
    shape('#f4f7ff', () => { ctx.moveTo(-25, -58); ctx.quadraticCurveTo(-29, -26, lean * .4, -8); ctx.quadraticCurveTo(29, -26, 25, -58); ctx.closePath(); });
    for (let i = -1; i < 2; i++) line('#c9d6ee', 2, i * 9, -44, i * 6 + lean * .3, -22);
    const hat = ctx.createLinearGradient(-28, 0, 28, 0);
    hat.addColorStop(0, mix(color, '#ffffff', .3)); hat.addColorStop(1, mix(color, '#0b1638', .4));
    shape(hat, () => { ctx.moveTo(-31, -56); ctx.quadraticCurveTo(-15, -92, lean * 1.4, -126); ctx.quadraticCurveTo(17, -92, 31, -56); ctx.quadraticCurveTo(0, -68, -31, -56); });
    circle(lean * 1.5, -128, 8, '#fff');
    circle(0, -54, 9, '#eeb08c'); circle(-3, -57, 3, '#ffe0cc');
  }
  function cookie(t) {
    const s = sin(t * 6), dough = '#a9622f', ice = '#fff3da';
    const limbs = [[-12, -52, -40, -62 - s * 20], [12, -52, 40, -62 + s * 20], [-10, -30, -19 - s * 7, -8 - max(0, s) * 12], [10, -30, 19 - s * 7, -8 - max(0, -s) * 12]];
    for (const l of limbs) line('#7b421c', 25, ...l);
    for (const l of limbs) line(dough, 21, ...l);
    oval(0, -42, 20, 25, dough); circle(0, -84, 25, '#7b421c'); circle(0, -84, 23, dough);
    for (const [x1, y1, x2, y2] of limbs) {
      const n = Math.hypot(x2 - x1, y2 - y1), nx = -(y2 - y1) / n * 8, ny = (x2 - x1) / n * 8;
      line(ice, 3, x2 - nx, y2 - ny, x2 - nx * .3 + 2, y2 - ny * .3 + 3, x2 + nx * .3 - 2, y2 + ny * .3 - 3, x2 + nx, y2 + ny);
    }
    for (const y of [-55, -42, -29]) circle(0, y, 4, color);
    circle(-9, -89, 3.4, ice); circle(9, -89, 3.4, ice);
    ctx.strokeStyle = ice; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, -84, 13, .35, PI - .35); ctx.stroke();
    circle(-15, -80, 4, '#e98a76'); circle(15, -80, 4, '#e98a76');
  }
  function penguin(t) {                      // lies on its belly, head to the right
    const flap = sin(t * 14) * .35;
    oval(-52, -10, 13, 5, '#f5a02c', .3 + flap * .4); oval(-50, -20, 13, 5, '#f5a02c', -.2 - flap * .4);
    oval(-6, -23, 48, 23, '#1b2850'); oval(0, -15, 43, 14, '#f4f7ff');
    oval(-8, -36, 25, 7, '#2b3b70', -.5 + flap);
    circle(44, -36, 19, '#1b2850'); oval(49, -33, 13, 13, '#f4f7ff');
    shape('#f5a02c', () => { ctx.moveTo(60, -38); ctx.lineTo(76, -32); ctx.lineTo(60, -28); });
    circle(52, -39, 3.4, '#0b1638'); circle(53, -40, 1.2, '#fff');
    line(color, 8, 28, -45, 32, -24);
    line(color, 6, 27, -45, 16, -50 + flap * 8, 4, -47 - flap * 10, -8, -52 + flap * 14);
  }
  function parcel(t) {
    for (let i = 0; i < 6; i++) shape(i % 2 ? '#fff3da' : color, () => { const a = PI + i * PI / 6; ctx.moveTo(0, -122); ctx.arc(0, -92, 46, a, a + PI / 6); ctx.closePath(); });
    for (const x of [-44, -16, 16, 44]) line('#fff3daaa', 1.5, x, -92, x * .35, -36);
    ctx.fillStyle = mix(color, '#0b1638', .15); ctx.fillRect(-19, -36, 38, 34);
    ctx.fillStyle = mix(color, '#ffffff', .25); ctx.fillRect(-19, -36, 38, 7);
    ctx.fillStyle = '#E8B04A'; ctx.fillRect(-4, -36, 8, 34);
    oval(-8, -40, 9, 5, '#E8B04A', .5); oval(8, -40, 9, 5, '#E8B04A', -.5);
  }
  function bell(sw) {
    line('#1C4A3A', 7, 0, -20, 0, 12);
    circle(sin(sw * 1.6) * -20, 106, 11, '#9c6a1c');
    const g = ctx.createLinearGradient(-50, 0, 50, 0);
    g.addColorStop(0, '#a87420'); g.addColorStop(.3, '#fff0b8'); g.addColorStop(.55, '#E8B04A'); g.addColorStop(1, '#8a5a14');
    shape(g, () => { ctx.moveTo(-54, 98); ctx.bezierCurveTo(-32, 78, -42, 10, 0, 10); ctx.bezierCurveTo(42, 10, 32, 78, 54, 98); ctx.quadraticCurveTo(0, 112, -54, 98); });
    line('#8a5a1499', 3, -39, 78, 0, 84, 39, 78);
    for (const s of [-1, 1]) {
      shape('#A5162F', () => { ctx.moveTo(0, 10); ctx.bezierCurveTo(s * 22, -18, s * 54, -12, s * 42, 10); ctx.bezierCurveTo(s * 50, 28, s * 20, 28, 0, 10); });
      line('#c5233f', 9, 0, 12, s * 16, 44);
    }
    circle(0, 10, 8, '#c5233f');
  }

  /* ---------- acts: make() creates the actors, draw(actor, t, a) shows one; a = seconds since its start ---------- */
  const unit = () => min(H, W * 1.1) / 100;
  const sides = n => Array.from({ length: n }, (_, i) => { const k = (i >> 1) / max(1, n / 2 - 1), x = W < 700 ? .09 + k * .17 : .05 + k * .17; return i % 2 ? 1 - x : x; });
  const ACTS = {
    gnomes: { make: () => sides(W < 700 ? 4 : 6).map((x, i) => ({ x, delay: i * .14, ph: i * 1.3 })), draw(o, t, a) {
      const hop = abs(sin(a * 4.2 + o.ph)), sq = 1 + (hop < .18 ? (.18 - hop) * .7 : 0);
      at(o.x * W, H * (1.01 + .28 * (1 - ease(a * 2))) - hop * H * .055, unit() * .17, sin(a * 4.2 + o.ph) * .06, () => { ctx.scale(sq, 1 / sq); gnome(t + o.ph, hop); });
    } },
    cookies: { make: () => sides(W < 700 ? 4 : 6).map((x, i) => ({ x, delay: i * .12, ph: 0 })), draw(o, t, a) {
      const step = sin(a * 3) * W * .012, turn = a % 5 < .6 ? cos(a % 5 / .6 * TAU) : 1;
      at(o.x * W + step, H * (.985 + .28 * (1 - ease(a * 2))) - abs(sin(a * 6)) * H * .025, unit() * .19, sin(a * 3) * .1, () => { ctx.scale(turn, 1); cookie(a); });
    } },
    penguins: { make: () => Array.from({ length: 6 }, (_, i) => ({ dir: i % 2 ? -1 : 1, y: rnd(.83, .97), v: rnd(.3, .42), delay: i * .55, trick: i % 3 === 1 })).sort((a, b) => a.y - b.y), draw(o, t, a) {
      const p = a * o.v % 1.7 - .2, x = (o.dir > 0 ? p : 1 - p) * W, s = unit() * .17 * (.6 + (o.y - .8) * 2.4);
      const jump = o.trick ? max(0, sin((p - .3) * PI / .4)) * (p > .3 && p < .7) : 0;
      for (let i = 1; i < 9; i++) circle(x - o.dir * (55 + i * 13) * s, o.y * H - abs(sin(i * 2.3 + t * 9)) * 16 * s, (9 - i) * .9 * s, `rgba(230,239,251,${.75 - i * .08})`);
      at(x, o.y * H - jump * H * .14, s, 0, () => { ctx.scale(o.dir, 1); ctx.translate(0, -25); ctx.rotate(-jump * .4 + sin(t * 5 + o.y * 40) * .05); ctx.translate(0, 25); penguin(t + o.y * 9); });
    } },
    parcels: { make: () => Array.from({ length: 10 }, (_, i) => ({ x: i % 2 ? rnd(.76, .96) : rnd(.04, .24), v: rnd(.1, .16), s: rnd(.1, .19), delay: i * .45, ph: rnd(0, 6) })), draw(o, t, a) {
      const y = a * o.v % 1.4 - .05, sw = sin(t * 1.7 + o.ph);
      at(o.x * W + sw * W * .018, y * H, unit() * o.s, sw * -.2, () => parcel(t));
    } },
    bells: { make: () => (W < 700 ? [.13, .87] : [.1, .24, .76, .9]).map((x, i) => ({ x, delay: i * .1, s: abs(x - .5) > .35 ? 1 : .72, dir: i % 2 ? -1 : 1 })), draw(o, t, a) {
      const sw = sin(a * 4.4) * .5 * o.dir * (.35 + .65 * Math.exp(-a * .12));
      at(o.x * W, H * (.09 - .45 * (1 - ease(a * 1.6))), unit() * .23 * o.s * (W < 700 ? .8 : 1), sw, () => bell(sw));
    } },
    snowballs: { make: () => Array.from({ length: 9 }, (_, i) => ({ x: i % 2 ? rnd(.78, .95) : rnd(.05, .22), y: rnd(.2, .72), s: rnd(5, 9), delay: i * .55, blobs: Array.from({ length: 22 }, (_, k) => { const d = rnd(.75, 1.7); return [k / 22 * TAU + rnd(-.15, .15), d, d < 1.1 ? rnd(.25, .4) : rnd(.04, .13)]; }) })), draw(o, t, a) {
      a %= 5.5;
      const r = o.s * unit(), x = o.x * W, y = o.y * H, fly = a / .5;
      if (fly < 1) return circle(W / 2 + (x - W / 2) * fly, H * 1.05 + (y - H * 1.05) * fly - sin(fly * PI) * H * .2, r * (.15 + fly * .55), '#f4f8ff');
      const k = ease((a - .5) * 7), slide = max(0, a - 1.4) ** 2 * H * .012;
      ctx.globalAlpha = fade * max(0, min(1, (5.3 - a) / 1.6));
      for (const [an, d, s] of o.blobs) { oval(x + cos(an) * r * d * k, y + sin(an) * r * d * k + slide * (1 + s), r * s, r * s * (1 + slide / r * .6), '#e6eefc'); }
      circle(x, y + slide, r * k, '#e6eefc'); oval(x - r * .15, y - r * .2 + slide, r * .7 * k, r * .6 * k, '#f3f7ff', .4);
    } },
  };

  /* ---------- always there ---------- */
  function crystal(t) {
    const R = min(W, H) * .56, g = ease(age / 2.6);
    ctx.save(); ctx.translate(W / 2, H * .62); ctx.rotate(t * .05);
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const ca = cos(k * PI / 3), sa = sin(k * PI / 3), P = (m, x, y) => ctx[m](x * ca - y * sa, x * sa + y * ca);
      P('moveTo', 0, 0); P('lineTo', R * g, 0);
      for (const b of arms) {
        const l = b.len * R * min(1, max(0, (g - b.d) * 4));
        if (l) for (const s of [-1, 1]) {
          const x = b.d * R, ex = x + l * cos(b.a), ey = s * l * sin(b.a);
          P('moveTo', x, 0); P('lineTo', ex, ey);
          if (b.fork) { P('moveTo', x + (ex - x) * .6, ey * .6); P('lineTo', x + (ex - x) * .6 + l * .3, ey * .6); }
        }
      }
    }
    ctx.globalAlpha = .22 * fade; ctx.strokeStyle = color; ctx.lineWidth = R * .03; ctx.stroke();
    ctx.globalAlpha = .5 * fade; ctx.strokeStyle = '#E6EFFB'; ctx.lineWidth = max(1.2, R * .005); ctx.stroke();
    ctx.restore();
  }
  function garland(t) {
    const n = W < 700 ? 15 : 31, swags = W < 700 ? 2 : 4;
    const P = u => [u * W, H * (.012 + .055 * abs(sin(u * swags * PI))) - (1 - ease(age * 1.5)) * H * .12];
    ctx.globalAlpha = fade; ctx.strokeStyle = '#1C4A3A'; ctx.lineWidth = 3; ctx.beginPath();
    for (let i = 0; i <= 80; i++) ctx.lineTo(...P(i / 80));
    ctx.stroke();
    for (let i = 0; i < n; i++) {
      const u = (i + .5) / n, [x, y] = P(u), lit = age - .4 - abs(u - .5) * 2.4;
      const c = [color, '#FFC46B', '#E6EFFB'][i % 3];
      ctx.globalAlpha = fade; oval(x, y + 6, 4, 6.5, lit > 0 ? c : '#33406b');
      if (lit > 0) shine(c, x, y + 6, 24 + 26 * Math.exp(-lit * 4), .55 + .4 * (REDUCED ? .5 : sin(t * 3 + i * 1.9)));
    }
  }
  function comets(t) {
    const R = min(W, H);
    for (const s of [0, PI]) for (let i = 26; i >= 0; i--) {
      const a = (age - i * .028) * 2.3 + s, grow = ease(age / 1.5);
      const x = W / 2 + cos(a) * R * .44 * grow, y = H * .64 + sin(a) * R * .13 * grow - sin(a * .5) * R * .07;
      shine(i % 2 ? '#FFC46B' : color, x, y, R * (.034 - i * .0011), (1 - i / 27) * .85);
    }
  }

  return {
    init(canvas) { ctx = canvas.getContext('2d'); },
    resize(w, h, dpr) { W = w; H = h; D = dpr; ctx.canvas.width = w * dpr; ctx.canvas.height = h * dpr; if (on) actors = ACTS[act].make(); },
    play(c) {
      color = c; on = true; age = 0; fade = 1;
      arms = Array.from({ length: 7 }, (_, i) => ({ d: .16 + i * .115 + rnd(-.03, .03), len: rnd(.1, .3) * (1 - i * .08), a: PI / 3, fork: Math.random() < .5 }));
      if (!deck.length) deck = Object.keys(ACTS).sort(() => Math.random() - .5);   // every act once before any repeats
      act = deck.pop(); actors = ACTS[act].make();
    },
    stop() { on = false; },
    get act() { return act; },
    frame(dt, t) {
      if (!on && !fade) return;
      age += dt; if (!on) fade = max(0, fade - dt * 2.5);
      ctx.setTransform(D, 0, 0, D, 0, 0); ctx.clearRect(0, 0, W, H);
      if (!fade) return;
      ctx.lineCap = ctx.lineJoin = 'round';
      crystal(REDUCED ? 0 : t); garland(t);
      if (REDUCED) return;
      ctx.globalCompositeOperation = 'lighter'; comets(t); ctx.globalCompositeOperation = 'source-over';
      for (const o of actors) { const a = age - .5 - o.delay; if (a > 0) { ctx.globalAlpha = fade; ACTS[act].draw(o, t, a); } }
    },
  };
})();
