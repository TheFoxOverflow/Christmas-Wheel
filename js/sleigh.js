// Santa's sleigh with four pairs of reindeer. Art is authored in "units" facing right
// (a reindeer is ~50 units long, the whole team ~390) with the origin on the flight path.
(() => {
  'use strict';
  const TAU = Math.PI * 2, RAD = Math.PI / 180;
  const FRAMES = 24, COLS = 6, CELLS = FRAMES * 4;      // gallop frames x (near|far) x (right|left)
  const DW = 112, DH = 118, DX = 50, DY = 70;           // reindeer cell and its origin
  const SW = 150, SH = 112, SX = 68, SY = 70;           // sleigh cell and its origin
  const PAIR_GAP = 63, SLEIGH_GAP = 92, TEAM = 400;
  const MAX_DUST = 480;
  const { sin, cos, max, min, abs, floor, random, atan2 } = Math;
  const lerp = (a, b, k) => a + (b - a) * k;
  const rnd = (a, b) => a + (b - a) * random();
  const smooth = k => (k = max(0, min(1, k)), k * k * (3 - 2 * k));

  let w = 1, h = 1, U = 1, K = 0, wantK = 1, built = 0;
  let atlas, cell, mask, sled, sledMask, back, front, canopy, parcelBox;
  const noses = [];
  let flight = null, parcel = null, wait = 5;

  // ---------- helpers ----------
  function canvas(uw, uh, k = 1) {
    const c = document.createElement('canvas');
    c.width = Math.ceil(uw * k); c.height = Math.ceil(uh * k);
    return c.getContext('2d');
  }
  // Drawing an ImageBitmap costs far less CPU than drawing a canvas, which matters for hundreds of sprites.
  function freeze({ canvas: c }) {
    if (!window.OffscreenCanvas) return c;
    const o = new OffscreenCanvas(c.width, c.height);
    o.getContext('2d').drawImage(c, 0, 0);
    return o.transferToImageBitmap();
  }
  // Chain of tapered capsules through [x, y, r] points, all wound the same way so overlaps stay solid.
  function limb(c, pts, fill) {
    c.beginPath();
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0, r0] = pts[i], [x1, y1, r1] = pts[i + 1], a = atan2(y1 - y0, x1 - x0);
      c.moveTo(x0 + cos(a + TAU / 4) * r0, y0 + sin(a + TAU / 4) * r0);
      c.arc(x0, y0, r0, a + TAU / 4, a + TAU * .75);
      c.arc(x1, y1, r1, a - TAU / 4, a + TAU / 4);
      c.closePath();
    }
    c.fillStyle = fill; c.fill();
  }
  function blob(c, x, y, rx, ry, fill, rot = 0) {
    c.beginPath(); c.ellipse(x, y, rx, ry, rot, 0, TAU); c.fillStyle = fill; c.fill();
  }
  function shape(c, d, fill, stroke, lw) {
    const p = new Path2D(d);
    if (fill) { c.fillStyle = fill; c.fill(p); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(p); }
  }
  function grad(c, x0, y0, x1, y1, ...cols) {
    const g = c.createLinearGradient(x0, y0, x1, y1);
    cols.forEach((s, i) => g.addColorStop(i / (cols.length - 1), s));
    return g;
  }
  function glow(size, stops) {
    const c = canvas(size, size), r = size / 2, g = c.createRadialGradient(r, r, 0, r, r, r);
    stops.forEach(([o, s]) => g.addColorStop(o, s));
    c.fillStyle = g; c.fillRect(0, 0, size, size);
    return freeze(c);
  }
  // Night light in screen space: blue shade from below, cool rim on every edge facing the moon (upper left).
  function moonlight(c, m, k, rim = 1) {
    const { width: W, height: H } = c.canvas;
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.globalCompositeOperation = 'copy'; m.drawImage(c.canvas, 0, 0);
    m.globalCompositeOperation = 'destination-out'; m.drawImage(c.canvas, .75 * k * rim, 1.05 * k * rim);
    m.globalCompositeOperation = 'source-in'; m.fillStyle = '#d5e6ff'; m.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'source-atop';
    c.fillStyle = c.shade || (c.shade = grad(c, W * .35, 0, W * .65, H, 'rgba(120,160,255,.1)', 'rgba(24,44,110,.16)', 'rgba(12,26,78,.5)'));
    c.fillRect(0, 0, W, H);
    c.globalAlpha = .85; c.drawImage(m.canvas, 0, 0);
    c.restore();
  }

  // ---------- reindeer ----------
  function deer(c, p, far) {
    const coat = far ? ['#8d7a6c', '#5d4c44', '#8f8378'] : ['#b98a60', '#7d5539', '#c9b090'];
    const dark = far ? '#4a3d38' : '#623f2a', cream = far ? '#b5ab9f' : '#eadfcb';
    const red = far ? '#962a3e' : '#cf2c48', gold = far ? '#b98d3f' : '#f3c564';
    const ph = p * TAU;
    const step = (x, y, a, l) => [x + sin(a * RAD) * l, y + cos(a * RAD) * l];

    const foreLeg = (x, y, f, col) => {
      const s = sin(f), fold = max(0, cos(f)) ** 1.3;
      const a1 = 6 + 46 * s, a2 = a1 - 6 - 88 * fold, a3 = a2 + 14 - 34 * fold;
      const k = step(x, y, a1, 12.5), q = step(...k, a2, 12.5), e = step(...q, a3, 3.6);
      limb(c, [[x, y, 4.6], [...k, 2.2], [...q, 1.35]], col);
      limb(c, [[lerp(k[0], q[0], .45), lerp(k[1], q[1], .45), 1.75], [...q, 1.5]], cream);
      limb(c, [[...q, 1.45], [...e, 1.9]], '#2b2226');
    };
    const hindLeg = (x, y, f, col) => {
      const s = sin(f), fold = max(0, cos(f)) ** 1.2;
      const a1 = 14 + 34 * s, a2 = a1 - 40 - 44 * fold - 16 * s, a3 = a2 + 24 + 34 * fold + 8 * s, a4 = a3 + 10 - 40 * fold;
      const k = step(x, y, a1, 11.5), q = step(...k, a2, 11), r = step(...q, a3, 10.5), e = step(...r, a4, 3.4);
      limb(c, [[x, y, 7], [...k, 3.7], [...q, 1.9], [...r, 1.35]], col);
      limb(c, [[lerp(q[0], r[0], .4), lerp(q[1], r[1], .4), 1.7], [...r, 1.5]], cream);
      limb(c, [[...r, 1.45], [...e, 1.9]], '#2b2226');
    };

    c.save();
    c.translate(0, -1.6 * sin(ph + 1)); c.rotate(4.5 * RAD * sin(ph + 2.2));
    c.lineCap = c.lineJoin = 'round';
    hindLeg(-12, 0, ph - .75, dark);
    foreLeg(12, 4, ph + Math.PI - .7, dark);

    // tail, torso, thigh
    limb(c, [[-19, -5, 2.6], [-24.5, -8 + sin(ph) * 1.5, 1]], cream);
    const body = grad(c, -4, -11, 4, 11, coat[0], coat[1], coat[1], coat[2]);
    shape(c, 'M16-10C8-12 1-8-6-9C-14-10.5-21-7.5-21 0C-21 7-14 7.5-9 6.8C-1 7 5 11.5 13 10C20 8.5 21-1 16-10Z', body);
    hindLeg(-13.5, 0, ph, grad(c, -16, -8, -8, 14, coat[0], coat[1], coat[1]));
    foreLeg(12.5, 4.5, ph + Math.PI, grad(c, 8, -4, 16, 14, coat[1], coat[1], dark));

    // saddle cloth, girth, bells
    shape(c, 'M-7-9.2C-2-8.8 2-8.8 7-10.2L8-.5Q5.6 1.6 3.6 0Q1.2 2-1 .2Q-3.4 2-5.4 .2Z', red, gold, .9);
    shape(c, 'M1.2 1.2Q2.4 6 3.4 9.4', 0, gold, 1.5);
    blob(c, .8, -4.6, 1.5, 1.5, gold);

    // neck and head
    c.translate(14, -2); c.rotate((-3 + 7 * sin(ph + 3.4)) * RAD);
    const antler = (dx, col, lw) => {
      c.save(); c.translate(6.5 + dx, -24.5);
      shape(c, 'M0 0C-7-5-12-12-10-20C-9-25-4-28 1-29', 0, col, lw);
      shape(c, 'M-10-20C-13-22-15-25-14.5-29M-9.2-24C-10.5-27-10-30-8-33M-5-27.4C-5-30-4-32-1.5-33.5M-8-11C-11-12-14-13-16-16M-1-1C3-4 6-7 6.5-11M3.6-5C6-5.4 8-6.4 9.4-8.6', 0, col, lw * .68);
      c.restore();
    };
    antler(3.4, far ? '#7d6c5a' : '#a78b64', 1.7);
    shape(c, 'M-7-7C-2-11 1-18 5-24L14-18C11.5-11 11-3 8 8C2 11-7 4-7-7Z', grad(c, -4, -8, 11, -4, coat[1], coat[0], cream));
    c.beginPath();
    for (let i = 0; i < 9; i++) {                       // shaggy throat mane, blown back
      const y = -15 + i * 2.6, x = 12.4 - i * .5;
      c.moveTo(x, y); c.quadraticCurveTo(x - 1, y + 4, x - 5.5 + sin(ph + i) * .8, y + 6.5);
    }
    c.strokeStyle = cream; c.lineWidth = 1.7; c.stroke();
    shape(c, 'M-6 1.5Q3 3 9.5-3.6', 0, red, 3);
    for (let i = 0; i < 4; i++) blob(c, -3.6 + i * 3.9, 3.4 - i * i * .52, 1.35, 1.35, gold);

    c.translate(9.5, -21); c.rotate((20 + 5 * sin(ph + 4.6)) * RAD);
    shape(c, 'M-3-4C-7-5-11-8-12.5-7C-12-3.6-7-1.4-3-1.6Z', coat[1]);
    shape(c, 'M-4-4.4C0-7 5-5.4 9-2.8C13-2.2 16-1.2 16 1.2C16 4 12 4.4 9 3.9C5 5.2 1 6.8-3 5.2C-6.4 3-6.4-2-4-4.4Z', grad(c, -5, 0, 16, 1, coat[1], coat[1], cream));
    shape(c, 'M8.4-3Q9.6 .6 8.6 3.8M-2.6-4.8Q-1.4 1 .4 5.4M-.8 1.2L9 .8', 0, red, 1.1);
    blob(c, 4.2, -1.5, 1.05, 1.15, '#1a1318'); blob(c, 4.5, -1.9, .36, .36, '#fff');
    blob(c, 15.2, -.2, 1.7, 1.5, '#241a1f');
    const n = c.getTransform().transformPoint({ x: 15.4, y: -.2 });
    c.rotate(-20 * RAD); c.translate(-9.5, 21);
    antler(0, far ? '#a3917a' : '#ecd3a4', 2);
    c.restore();
    return n;
  }
  function buildCell(i) {
    const f = i % FRAMES, v = floor(i / FRAMES), left = v > 1, m = left ? -1 : 1;
    cell.setTransform(1, 0, 0, 1, 0, 0); cell.clearRect(0, 0, cell.canvas.width, cell.canvas.height);
    const ox = (left ? DW - DX : DX) * K, oy = DY * K;
    cell.setTransform(K * m, 0, 0, K, ox, oy);
    const n = deer(cell, f / FRAMES, v % 2);
    noses[i] = [(n.x - ox) / K, (n.y - oy) / K];
    moonlight(cell, mask, K, .6);
    const cw = cell.canvas.width, ch = cell.canvas.height;
    atlas[v].drawImage(cell.canvas, (f % COLS) * cw, floor(f / COLS) * ch);
  }

  // ---------- sleigh ----------
  function gift(c, x, y, s, rot, col, rib) {
    c.save(); c.translate(x, y); c.rotate(rot);
    c.fillStyle = col; c.fillRect(-s, -s, 2 * s, 2 * s);
    c.fillStyle = 'rgba(0,0,30,.22)'; c.fillRect(s * .35, -s, s * .65, 2 * s);
    c.fillStyle = rib; c.fillRect(-s * .22, -s, s * .44, 2 * s); c.fillRect(-s, -s * .3, 2 * s, s * .4);
    c.strokeStyle = rib; c.lineWidth = s * .28; c.beginPath();
    c.ellipse(-s * .45, -s * 1.3, s * .45, s * .26, .5, 0, TAU); c.ellipse(s * .45, -s * 1.3, s * .45, s * .26, -.5, 0, TAU); c.stroke();
    c.restore();
  }
  function drawBack(c) {
    c.lineCap = c.lineJoin = 'round';
    // far runner
    shape(c, 'M-42 27H42C54 27 61 20 59 12', 0, '#8a6530', 2);
    // presents and candy cane peeping out of the sack
    gift(c, -39, -40, 6.4, -.35, '#1FAE7A', '#ffe9b0');
    gift(c, -20, -44, 5.6, .3, '#6C8CFF', '#f4f7ff');
    shape(c, 'M-28-36L-31-55C-32-62-23-63-22.5-57', 0, '#fbf3ea', 3.2);
    c.setLineDash([2.6, 3.4]); shape(c, 'M-28-36L-31-55C-32-62-23-63-22.5-57', 0, '#d7304a', 3.2); c.setLineDash([]);
    gift(c, -29, -42, 6, .06, '#F5A02C', '#c22540');
    // sack
    shape(c, 'M-46-4C-52-18-47-33-37-37C-30-40-22-40-16-36C-8-30-7-14-11 0Z', grad(c, -46, -36, -10, 0, '#c99a62', '#99683c', '#62402c'));
    shape(c, 'M-38-36C-40-26-41-16-38-6M-29-38C-28-28-31-18-28-6M-20-36C-16-28-18-18-17-8', 0, 'rgba(60,32,24,.42)', 1.1);
    shape(c, 'M-40-34.5Q-29-39.5-15-34.5', 0, '#efd3a0', 3.4);
    shape(c, 'M-41-32.5Q-29-36.5-14-32', 0, '#c22a45', 1.5);
  }
  function drawFront(c) {
    c.lineCap = c.lineJoin = 'round';
    const gold = grad(c, -40, -26, 40, 32, '#ffe2a0', '#e8b04a', '#b9782c', '#ffd98a', '#c98a35');
    // runner with scroll, struts
    shape(c, 'M-50 25C-54 31-48 32-44 32H40C56 32 67 22 63 11C60 4 50 6 52 13C53 17 58 16 57.5 12.5', 0, gold, 2.6);
    shape(c, 'M-30 15C-37 20-24 25-31 31.5M0 17C-7 21 6 26-1 31.5M27 16C20 20 33 26 27 31.5', 0, gold, 2.1);
    shape(c, 'M-30 23H27', 0, gold, 1);
    // tub
    const tub = 'M-52-27C-45-29-40-24-39-17C-36-7-24-4-10-4.5C4-5 14 0 24-2C36-4 38-15 45-21C50-25 58-22 57-15.5C56-10 50-10 49-6C47 6 42 17 27 18H-28C-42 17-44 2-46-9C-47-16-49-20-54-20C-59-20-58-26-52-27Z';
    shape(c, tub, grad(c, -20, -26, 0, 20, '#ff5a6c', '#d02745', '#a31337', '#6d0c30'));
    c.save(); c.clip(new Path2D(tub));
    shape(c, 'M-60 10Q0 22 60 6V24H-60Z', '#164f42');
    shape(c, 'M-60 10Q0 22 60 6', 0, gold, 1.3);
    shape(c, 'M-40-10C-32 2-10 4 8 2C24 1 36 2 44-10', 0, 'rgba(255,190,190,.32)', 1.6);
    c.restore();
    // filigree: mirrored scrolls around a star
    for (const m of [1, -1]) {
      c.save(); c.translate(-1, 5.4); c.scale(m, 1);
      shape(c, 'M6 .5C12 5 19 4 20-.5C20.5-4 15.5-5 15-1.5C15 0 16.6 .8 17.4-.4M20 1C25 5 32 1 31-3C30.5-5.4 27-5 27.6-2.8M12 3C11-1 8-3 6.5-2.5', 0, gold, 1.05);
      blob(c, 24, 4.5, 1.5, .8, gold, -.4); blob(c, 10, 5.2, 1.5, .8, gold, .4);
      c.restore();
    }
    c.beginPath();
    for (let i = 0; i < 16; i++) {
      const r = i % 2 ? 1.5 : i % 4 ? 3.2 : 5, a = i * TAU / 16;
      c.lineTo(-1 + cos(a) * r, 5 + sin(a) * r);
    }
    c.fillStyle = '#ffe9b4'; c.fill();
    // gilded rim
    shape(c, tub, 0, gold, 1.7);
    shape(c, 'M-39-17C-36-7-24-4-10-4.5C4-5 14 0 24-2C36-4 38-15 45-21', 0, gold, 2.8);
    blob(c, -53, -23.5, 1.7, 1.7, '#ffe9b4'); blob(c, 52.5, -17, 1.9, 1.9, '#ffe9b4');
    // lantern on the prow
    shape(c, 'M57-17L61-19V-15', 0, gold, 1.2);
    shape(c, 'M58-13.5L61-16L64-13.5V-6H58Z', '#fff0b8', '#a56b28', 1);
  }
  function drawSanta(c, t) {
    const T = REDUCED ? t * .3 : t, fl = (k, o) => sin(T * k - o);
    const red = '#d92c46', deep = '#a3173a', fur = '#f6f3ee', mitt = '#1b5a49';
    c.lineCap = c.lineJoin = 'round';
    c.save(); c.translate(-1, -3 + fl(5, 0) * .5); c.rotate(.05 + fl(2.5, 1) * .02);
    // far arm with the reins
    limb(c, [[3, -21, 4], [11, -13, 3.6], [17, -14, 2.8]], deep);
    limb(c, [[17, -14.5, 3], [18, -14.5, 3]], '#cfd3dc'); blob(c, 21, -14.5, 2.9, 2.6, '#123f35');
    // coat
    shape(c, 'M-14 4C-17-12-12-25-2-27C8-27 13-12 12 4Z', santaCoat);
    shape(c, 'M4-26C8-18 10-8 10 3', 0, fur, 3.6);
    shape(c, 'M-15-5Q-2-1 12-5', 0, '#2a1c22', 3); c.fillStyle = '#f3c564'; c.fillRect(5.2, -5.6, 4.2, 4);
    // near arm: mostly waving, now and then back to the reins
    const up = smooth(sin(T * .8 + 1.2) * 2.2 + 1.3), a = fl(8.5, 0) * up;
    const e = [lerp(9, 15, up), lerp(-9, -21, up)], q = [lerp(17, 23.5 + a * 5.5, up), lerp(-12, -36.5 + abs(a), up)];
    limb(c, [[-1, -20, 5], [...e, 4], [...q, 3.2]], red);
    const d = atan2(q[1] - e[1], q[0] - e[0]);
    limb(c, [[q[0], q[1], 3.4], [q[0] + cos(d), q[1] + sin(d), 3.4]], fur);
    limb(c, [[q[0] + cos(d) * 3.6, q[1] + sin(d) * 3.6, 2.7], [q[0] + cos(d) * 7, q[1] + sin(d) * 7, 3]], mitt);
    limb(c, [[q[0] + cos(d) * 4, q[1] + sin(d) * 4, 1.4], [q[0] + cos(d + .9) * 7, q[1] + sin(d + .9) * 7, 1.2]], mitt);
    // head
    blob(c, 2.5, -34, 6.8, 7, '#f6c6a2');
    blob(c, 6, -31.8, 2, 1.5, '#e58877'); blob(c, 9.3, -33.3, 2, 1.7, '#e8947c');
    blob(c, 6, -35.3, .95, 1.2, '#22181c'); shape(c, 'M4-37.6Q6-38.9 7.8-37.4', 0, fur, 1.2);
    // beard: three wind-blown locks over a full base
    const b = fl(7, 0), b2 = fl(7, 1.1), b3 = fl(7, 2);
    limb(c, [[-2.5, -34, 2.6], [0, -28, 5.2], [-3 + b2 * .6, -21.5, 3.6], [-9 + b3, -17.5 + b2 * 1.5, .7]], '#dfe3ec');
    limb(c, [[4.5, -29.5, 4.2], [4 + b * .5, -23, 4.4], [.5 + b2, -17, 2.8], [-5 + b3 * 1.2, -13 + b3 * 1.4, .6]], fur);
    limb(c, [[6.5, -29, 2.6], [8 + b * .4, -24, 2.2], [6.5 + b2, -19 + b2 * .6, .6]], '#ffffff');
    limb(c, [[7.5, -30.6, 1.7], [3, -29.6, 1.5], [-.5, -30.8 + b * .4, .5]], '#ffffff');
    // hat
    const y = (o, a) => fl(6, o) * a;
    limb(c, [[1, -42, 5.8], [-1.5, -46.5, 5.2], [-7, -49.5 + y(.6, .8), 4], [-13, -48.5 + y(1.3, 1.7), 2.9], [-19, -46 + y(2, 2.8), 1.7]], red);
    limb(c, [[-2, -42, 2], [-7, -45.5 + y(.6, .8), 1.5], [-13, -46.6 + y(1.3, 1.7), .8]], deep);
    blob(c, -21.5, -45 + y(2.3, 3.2), 3.1, 3.1, fur);
    limb(c, [[-4.8, -39, 2.1], [2, -41.2, 2.3], [7.4, -41, 2]], fur);
    c.restore();
  }
  let santaCoat;
  function renderSled(dir, t) {
    const c = sled, W = c.canvas.width, H = c.canvas.height;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H);
    c.setTransform(dir * K, 0, 0, K, (dir > 0 ? SX : SW - SX) * K, SY * K);
    c.drawImage(back, -SX, -SY, SW, SH);
    drawSanta(c, t);
    c.drawImage(front, -SX, -SY, SW, SH);
    moonlight(c, sledMask, K);
  }

  function rebuild() {
    K = wantK; built = 0;
    cell = canvas(DW, DH, K); mask = canvas(DW, DH, K);
    atlas = [0, 1, 2, 3].map(() => canvas(cell.canvas.width * COLS, cell.canvas.height * FRAMES / COLS));
    sled = canvas(SW, SH, K); sledMask = canvas(SW, SH, K);
    santaCoat = grad(sled, -12, -26, 12, 4, '#ee4358', '#cf2844', '#8d1236');
    const part = fn => { const c = canvas(SW, SH, K); c.setTransform(K, 0, 0, K, SX * K, SY * K); fn(c); return freeze(c); };
    back = part(drawBack); front = part(drawFront);

    const pc = canvas(44, 34, K), pm = canvas(44, 34, K);
    pc.setTransform(K, 0, 0, K, 22 * K, 32 * K); pc.lineJoin = 'round';
    shape(pc, 'M-18-12L0 0L18-12M-9-10L0 0L9-10M0-10V0', 0, '#d9c7a0', .6);
    ['#d3304a', '#f6ead6', '#d3304a', '#f6ead6', '#d3304a'].forEach((col, i) => {
      const a = -18 + i * 7.2, b = a + 7.2;
      shape(pc, `M${a}-12C${a * 1.05}-23 ${a * .5}-30 0-30C${b * .5}-30 ${b * 1.05}-23 ${b}-12Q${(a + b) / 2}-9.5 ${a}-12Z`, col);
    });
    moonlight(pc, pm, K); canopy = freeze(pc);
    const gc = canvas(20, 22, K), gm = canvas(20, 22, K);
    gc.setTransform(K, 0, 0, K, 10 * K, 13 * K); gift(gc, 0, 0, 6, 0, '#1FAE7A', '#ffd98a');
    moonlight(gc, gm, K); parcelBox = freeze(gc);
  }

  // ---------- light sprites ----------
  const dot = glow(32, [[0, '#fff3c0'], [.2, 'rgba(255,208,96,.95)'], [.45, 'rgba(255,170,40,.35)'], [1, 'rgba(255,140,20,0)']]);
  const haze = glow(64, [[0, 'rgba(255,190,50,.6)'], [.4, 'rgba(255,160,20,.2)'], [1, 'rgba(255,140,0,0)']]);
  const redGlow = glow(64, [[0, 'rgba(255,90,70,.95)'], [.16, 'rgba(255,50,50,.6)'], [.5, 'rgba(255,30,50,.16)'], [1, 'rgba(255,20,40,0)']]);
  const spark = (() => {
    const c = canvas(48, 48); c.translate(24, 24); c.drawImage(dot, -9, -9, 18, 18);
    c.fillStyle = '#ffe49a';
    for (let i = 0; i < 4; i++) {
      c.rotate(TAU / 4); c.beginPath(); c.moveTo(0, -1.5); c.quadraticCurveTo(4, -.6, 23, 0); c.quadraticCurveTo(4, .6, 0, 1.5); c.fill();
    }
    return freeze(c);
  })();

  const lights = (() => {                                // one sheet (dot, spark, haze) so the GPU can batch the trail
    const c = canvas(192, 64);
    [dot, spark, haze].forEach((s, i) => c.drawImage(s, i * 64, 0, 64, 64));
    return freeze(c);
  })();

  // ---------- stardust ----------
  const dust = Array.from({ length: MAX_DUST }, () => ({ life: 0 }));
  let nextDust = 0, dustDebt = 0, alive = false;
  function emit(x, y, vx, vy, kind) {
    const d = dust[nextDust = (nextDust + 1) % MAX_DUST];
    d.x = x; d.y = y; d.vx = vx; d.vy = vy; d.kind = kind; d.ph = random() * TAU; d.tw = rnd(5, 13);
    d.life = d.max = kind === 2 ? rnd(2.5, 4) : rnd(1.8, 4.6);
    d.size = (kind === 2 ? rnd(26, 52) : kind === 1 ? rnd(12, 22) : rnd(3, 8.5)) * max(U, .8);
  }
  function drawDust(ctx, dt, t) {
    alive = false;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const drag = Math.exp(-.9 * dt), g = 13 * U * dt;
    for (const d of dust) {
      if (d.life <= 0) continue;
      alive = true; d.life -= dt;
      d.vx *= drag; d.vy = d.vy * drag + (d.kind === 2 ? 0 : g);
      d.x += (d.vx + sin(t * 1.7 + d.ph) * 7) * dt; d.y += d.vy * dt;
      const k = max(0, d.life / d.max), tw = REDUCED ? .7 : .5 + .5 * sin(t * d.tw + d.ph);
      const s = d.kind === 2 ? d.size * (1.7 - k * .7) : d.size * (.45 + .55 * k) * (d.kind ? .35 + .65 * tw : 1);
      ctx.globalAlpha = d.kind === 2 ? .3 * k * min(1, (1 - k) * 6) : min(1, k * 1.8) * (.25 + .75 * tw);
      if (ctx.globalAlpha > .04) ctx.drawImage(lights, d.kind * 64, 0, 64, 64, d.x - s / 2, d.y - s / 2, s, s);
    }
    ctx.restore();
  }

  // ---------- flight ----------
  function start() {
    while (built < CELLS) buildCell(built++);
    const big = rnd(.95, 1.08), small = rnd(.74, .9), grow = random() < .5;
    flight = {
      dir: random() < .5 ? 1 : -1, turns: rnd(.7, 1.6), phase: rnd(0, TAU), bend: random(), base: random(),
      s0: grow ? small : big, s1: grow ? big : small, s: 0, tick: 0, drop: random() < .6 ? rnd(.25, .75) : 9, stride: 0
    };
    wait = rnd(25, 40) * (REDUCED ? 2 : 1);
    trace(); flight.s = flight.lead;
  }
  // Samples the path with accumulated arc length so the units can follow it like a chain.
  function trace() {
    const f = flight, T = TEAM * U * 1.1 + 40, N = 160, lo = max(.1 * h, 54 * U), hi = max(lo, .36 * h);
    const A = min((hi - lo) / 2, .11 * w / f.turns) * lerp(.65, 1, f.bend), mid = lerp(lo + A, hi - A, f.base);
    const old = f.len ? f.s / f.len : 0;
    f.pts = []; let len = 0, px, py;
    for (let i = 0; i <= N; i++) {
      const k = i / N, x0 = lerp(-T, w + T, k), x = f.dir > 0 ? x0 : w - x0, y = mid + A * sin(x0 / w * Math.PI * f.turns + f.phase);
      if (i) len += Math.hypot(x - px, y - py);
      f.pts.push([len, px = x, py = y]);
      if (x0 <= 0) f.lead = len;
    }
    f.len = len; f.s = old * len;
  }
  function at(s, out) {
    const p = flight.pts;
    let a = 0, b = p.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; p[m][0] > s ? b = m : a = m; }
    const P = p[a], Q = p[b], k = (s - P[0]) / (Q[0] - P[0]), O = p[max(0, a - 1)], R = p[min(p.length - 1, b + 1)];
    out.x = lerp(P[1], Q[1], k); out.y = lerp(P[2], Q[2], k);
    const D = flight.dir, sa = (Q[2] - O[2]) / (Q[1] - O[1]), sb = (R[2] - P[2]) / (R[1] - P[1]);
    out.a = Math.atan(lerp(sa, sb, k));                 // slopes blended across samples: no visible kinks
    out.k = U * lerp(flight.s0, flight.s1, s / flight.len); out.d = D;
    return out;
  }
  const unit = Array.from({ length: 5 }, () => ({}));   // 0 = lead pair ... 3 = last pair, 4 = sleigh
  const loc = (u, x, y) => {
    x *= u.d * u.k; y *= u.k;
    const c = cos(u.a), s = sin(u.a);
    return [u.x + x * c - y * s, u.y + x * s + y * c];
  };
  function drawDeer(ctx, u, i, far, t) {
    // the far partner runs higher and a little ahead (behind in the lead pair, so the red nose stays clear)
    const p = (((flight.stride + i * .23 + (far ? .41 : 0)) % 1) + 1) % 1, f = floor(p * FRAMES);
    const v = far + (u.d < 0 ? 2 : 0), cw = cell.canvas.width, ch = cell.canvas.height, k = u.k * (far ? .94 : 1);
    const [x, y] = loc(u, far ? (i ? 10 : -13) : 0, (far ? -8 : 0) + 1.8 * sin(t * 2 + i * 1.3 + far * 2));
    ctx.save(); ctx.translate(x, y); ctx.rotate(u.a); ctx.scale(k, k);
    ctx.drawImage(atlas[v].canvas, (f % COLS) * cw, floor(f / COLS) * ch, cw, ch, -(u.d < 0 ? DW - DX : DX), -DY, cw / K, ch / K);
    if (!i && !far) {
      const [nx, ny] = noses[v * FRAMES + f], g = 46 + (REDUCED ? 0 : 7 * sin(t * 4));
      blob(ctx, nx, ny, 2.9, 2.7, '#ff3b36'); blob(ctx, nx - .8, ny - .9, .9, .8, '#ffe0d2');
      ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(redGlow, nx - g / 2, ny - g / 2, g, g);
    }
    ctx.restore();
  }
  function lines(ctx, far, t) {
    const o = far ? [10, -8] : [0, 0];
    ctx.lineCap = 'round';
    for (const [from, x, y, sag, lw, col] of [[[43.5, 8], 2, 3, 3.5, 1.2, far ? '#6e2438' : '#a82a43'], [[20, -17], 11, -8, 7, .8, far ? '#a87d45' : '#f0c983']]) {
      let [ax, ay] = loc(unit[4], ...from);
      ctx.beginPath(); ctx.moveTo(ax, ay);
      for (let i = 3; i >= 0; i--) {
        const u = unit[i], [bx, by] = loc(u, x + (far && !i ? -13 : o[0]), y + o[1] + 1.8 * sin(t * 2 + i * 1.3 + far * 2));
        ctx.quadraticCurveTo((ax + bx) / 2, (ay + by) / 2 + sag * u.k * (1.6 + .5 * sin(t * 6 + i * 1.7)), bx, by);
        ax = bx; ay = by;
      }
      ctx.strokeStyle = col; ctx.lineWidth = lw * unit[2].k; ctx.stroke();
    }
  }
  function drawTeam(ctx, dt, t) {
    const f = flight, slow = REDUCED ? .5 : 1, v = (w + 2 * TEAM * U) / 15 * slow;
    f.s += v * dt; f.stride += dt * 1.55 * slow;
    if (f.s >= f.len) { flight = null; return; }
    let s = f.s;
    for (let i = 0; i < 5; i++) {
      at(max(0, s), unit[i]);
      s -= (i < 3 ? PAIR_GAP : SLEIGH_GAP) * unit[i].k;
    }
    const sl = unit[4], vx = v * f.dir;

    for (dustDebt += dt * (REDUCED ? 16 : 120); dustDebt > 1; dustDebt--) {
      const r = random(), hoof = random() < .16, u = hoof ? unit[floor(random() * 4)] : sl;
      const [x, y] = hoof ? loc(u, rnd(-20, 20), 32) : loc(sl, rnd(-56, -34), rnd(6, 32));
      emit(x, y, vx * rnd(-.12, .3), rnd(-16, 12) * U, r < .14 ? 2 : r < .27 ? 1 : 0);
    }
    if (!parcel && sl.x * f.dir > (f.dir > 0 ? f.drop : f.drop - 1) * w) {
      const [x, y] = loc(sl, -46, -14);
      parcel = { x, y, vx: vx * .55, vy: -26 * U, age: 0, k: sl.k };
      f.drop = 9;
      if (!REDUCED) for (let i = 0; i < 26; i++) emit(x, y, vx * .4 + rnd(-50, 50) * U, rnd(-55, 30) * U, i % 4 ? 0 : 1);
    }

    for (let i = 0; i < 4; i++) drawDeer(ctx, unit[i], i, 1, t);
    lines(ctx, 1, t);
    if (f.tick++ % 2 === 0) renderSled(f.dir, t);        // 30 Hz is plenty for beard and wave
    const lamp = loc(sl, 60, -9), g = (REDUCED ? 62 : 62 + 5 * sin(t * 9) + 3 * sin(t * 23)) * sl.k;
    ctx.save(); ctx.translate(sl.x, sl.y); ctx.rotate(sl.a + (REDUCED ? 0 : .018 * sin(t * 2.3))); ctx.scale(sl.k, sl.k);
    ctx.drawImage(sled.canvas, -(f.dir > 0 ? SX : SW - SX), -SY, sled.canvas.width / K, sled.canvas.height / K);
    ctx.restore();
    ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(haze, lamp[0] - g / 2, lamp[1] - g / 2, g, g);
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 3; i >= 0; i--) drawDeer(ctx, unit[i], i, 0, t);
    lines(ctx, 0, t);
  }

  function drawParcel(ctx, dt, t) {
    const p = parcel, open = smooth((p.age - .55) / .8), sink = lerp(400, (REDUCED ? 22 : 30), open) * U;
    p.age += dt;
    p.vy = open ? lerp(p.vy, sink, 1 - Math.exp(-3 * dt)) : p.vy + 150 * U * dt;
    p.vx *= Math.exp(-(.5 + open) * dt);
    p.x += (p.vx + open * 9 * sin(p.age * .9)) * dt; p.y += p.vy * dt;
    if (p.y > .74 * h) { parcel = null; return; }
    ctx.save(); ctx.translate(p.x, p.y); ctx.scale(p.k * 1.05, p.k * 1.05);
    ctx.rotate((REDUCED ? .05 : .2) * sin(p.age * 1.7) * (open || 1));
    if (open) {
      ctx.save(); ctx.translate(0, -7); ctx.scale(lerp(.15, 1, open) * (1 + .04 * sin(p.age * 5)), lerp(.5, 1, open));
      ctx.drawImage(canopy, -22, -32, canopy.width / K, canopy.height / K); ctx.restore();
    }
    ctx.drawImage(parcelBox, -10, -13, parcelBox.width / K, parcelBox.height / K);
    ctx.restore();
  }

  window.Sleigh = {
    resize(nw, nh, dpr) {
      w = nw; h = nh;
      U = max(w * .31, min(w * .86, 340)) / TEAM;       // phones: the team fills most of the width
      wantK = min(4, U * min(dpr, 1.5) * 1.08);
      if (!K) rebuild();
      if (flight) trace();
    },
    draw(ctx, _w, _h, dt, t) {
      // sprites are rebuilt a few per frame, and only between flights
      if (!flight) {
        if (abs(wantK / K - 1) > .03) rebuild();
        for (let n = 2; n && built < CELLS; n--) buildCell(built++);
      }
      if ((wait -= dt) <= 0) this.fly();
      ctx.save();
      if (parcel) drawParcel(ctx, dt, t);
      if (alive || flight) drawDust(ctx, dt, t);
      if (flight) drawTeam(ctx, dt, t);
      ctx.restore();
    },
    fly() { if (!flight) start(); }
  };
})();
