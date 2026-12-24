/* Village: snow-covered German mountain village at dusk + foreground snowfield.
   Everything static is painted once into parallax layers; per frame only blits, bulbs, smoke and clock hands.
   All drawing uses "units": 1 unit = S css px, so a landscape viewport is always 900 units high. */
window.Village = (() => {
  const TAU = Math.PI * 2, { sin, cos, min, max, abs, floor, ceil, PI } = Math;
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

  let rnd;
  const seed = s => rnd = () => {
    s = s + 0x6D2B79F5 | 0;
    let q = Math.imul(s ^ s >>> 15, 1 | s);
    q = q + Math.imul(q ^ q >>> 7, 61 | q) ^ q;
    return ((q ^ q >>> 14) >>> 0) / 4294967296;
  };
  const R = (a, b) => a + (b - a) * rnd();
  const pick = a => a[floor(rnd() * a.length)];

  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t, o = 1) => {
    a = rgb(a); b = rgb(b);
    return `rgba(${a.map((v, i) => lerp(v, b[i], clamp(t, 0, 1)) | 0)},${o})`;
  };
  const rgba = (h, o) => mix(h, h, 0, o);

  let W, H, S, K, OV, G;              // units wide/high, css px per unit, device px per unit, overscan, current paint ctx
  let far, mid, town, front, firs, halo;
  let wins, dim, smokes, bulbs, lamps, clock, star, pyramid, glints, pond;
  let sprites = null, key = '', T = 0, tw = 0, en = 0;

  const groundY = x => H * (.725 + .012 * sin(x / W * 5.2 + .6));
  const trackY = x => H * (.665 + .008 * sin(x / W * 4));

  /* ---------- canvas helpers ---------- */
  const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: max(1, ceil(w)), height: max(1, ceil(h)) });
  function layer(y0, y1, q = 1) {
    const k = K * q, top = floor(y0 * k), ov = ceil(OV * k);
    const c = canvas(W * k + ov * 2, y1 * k - top);
    const g = c.getContext('2d', { willReadFrequently: true });   // thousands of strokes: CPU raster beats the GPU queue here
    g.setTransform(k, 0, 0, k, ov, -top);
    g.lineCap = g.lineJoin = 'round';
    return { c, g, x: -ov / k, y: top / k, w: c.width / k, h: c.height / k };
  }
  const upload = l => { const c = canvas(l.c.width, l.c.height); c.getContext('2d').drawImage(l.c, 0, 0); l.c = c; };
  const blit = (ctx, l, ox = 0) => ctx.drawImage(l.c, l.x + ox, l.y, l.w, l.h);

  function lin(x0, y0, x1, y1, ...stops) {
    const g = G.createLinearGradient(x0, y0, x1, y1);
    stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
    return g;
  }
  function poly(fill, ...p) {
    G.beginPath();
    for (let i = 0; i < p.length; i += 2) G.lineTo(p[i], p[i + 1]);
    G.closePath(); G.fillStyle = fill; G.fill();
  }
  const rect = (fill, x, y, w, h) => { G.fillStyle = fill; G.fillRect(x, y, w, h); };
  function line(col, lw, ...p) {
    G.beginPath();
    for (let i = 0; i < p.length; i += 2) G.lineTo(p[i], p[i + 1]);
    G.strokeStyle = col; G.lineWidth = lw; G.stroke();
  }
  function blob(x, y, rx, ry, col, a, op = 'source-over') {
    G.save(); G.globalCompositeOperation = op; G.translate(x, y); G.scale(rx, ry);
    const g = G.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, rgba(col, a)); g.addColorStop(.45, rgba(col, a * .42)); g.addColorStop(1, rgba(col, 0));
    G.fillStyle = g; G.fillRect(-1, -1, 2, 2); G.restore();
  }
  // continues the current path from (x1,y1) to (x2,y2) with soft hanging snow lumps
  function lumps(x1, y1, x2, y2, amp, n) {
    for (let i = 1; i <= n; i++) {
      const a = (i - .5) / n, b = i / n;
      G.quadraticCurveTo(lerp(x1, x2, a), lerp(y1, y2, a) + amp * R(.7, 2.1), lerp(x1, x2, b), lerp(y1, y2, b));
    }
  }
  function icicles(x1, y1, x2, y2, n, len) {
    for (let i = 0; i < n; i++) {
      const f = (i + R(.1, .9)) / n, x = lerp(x1, x2, f), y = lerp(y1, y2, f), l = len * R(.35, 1);
      poly(lin(0, y, 0, y + l, 'rgba(236,245,255,.95)', 'rgba(170,200,245,.35)'), x - .8, y, x + .8, y, x, y + l);
    }
  }
  function sprite(size, stops) {
    const c = canvas(size, size), g = c.getContext('2d'), r = size / 2, q = g.createRadialGradient(r, r, 0, r, r, r);
    stops.forEach(([o, col]) => q.addColorStop(o, col));
    g.fillStyle = q; g.fillRect(0, 0, size, size);
    return c;
  }
  const glow = col => sprite(64, [[0, '#fff'], [.06, mix(col, '#ffffff', .4)], [.18, rgba(col, .85)], [.4, rgba(col, .24)], [1, rgba(col, 0)]]);

  function makeSprites() {
    const g = canvas(32, 32), q = g.getContext('2d');
    q.translate(16, 16);
    for (let i = 0; i < 4; i++) {
      q.rotate(PI / 2);
      q.fillStyle = '#fff'; q.beginPath(); q.moveTo(0, -15); q.quadraticCurveTo(1, -1, 3, 0); q.lineTo(-3, 0); q.quadraticCurveTo(-1, -1, 0, -15); q.fill();
    }
    sprites = {
      bulbs: ['#FFC46B', '#FFE2A0', '#FF4A5E', '#3FE09A', '#7C9BFF', '#FFA02C'].map(glow),
      warm: sprite(128, [[0, 'rgba(255,205,130,.95)'], [.12, 'rgba(255,180,95,.5)'], [.4, 'rgba(255,150,70,.15)'], [1, 'rgba(255,140,60,0)']]),
      smoke: sprite(64, [[0, 'rgba(232,236,250,.95)'], [.5, 'rgba(206,214,242,.5)'], [1, 'rgba(180,195,232,0)']]),
      glint: g, star: herrnhuter(160)
    };
  }

  // Herrnhuter star: 26 spikes on a rhombicuboctahedron, painted back to front
  function herrnhuter(size) {
    const c = canvas(size, size), g = c.getContext('2d'), r = size * .47;
    g.translate(size / 2, size / 2);
    const turn = ([x, y, z]) => {
      const a = .34, b = .27, x1 = x * cos(a) + z * sin(a), z1 = z * cos(a) - x * sin(a);
      return [x1, y * cos(b) - z1 * sin(b), y * sin(b) + z1 * cos(b)];
    };
    const spikes = [];
    for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) {
      const n = abs(x) + abs(y) + abs(z); if (!n) continue;
      const l = Math.sqrt(n), d = [x / l, y / l, z / l];
      const up = abs(d[1]) > .9 ? [1, 0, 0] : [0, 1, 0];
      let u = [up[1] * d[2] - up[2] * d[1], up[2] * d[0] - up[0] * d[2], up[0] * d[1] - up[1] * d[0]];
      const ul = Math.hypot(...u); u = u.map(v => v / ul);
      const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
      const base = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([p, q]) => turn(d.map((e, i) => e * .36 + (u[i] * p + v[i] * q) * .15)));
      spikes.push({ tip: turn(d.map(e => e * (n === 1 ? 1 : .88))), base, red: n === 2 });
    }
    spikes.sort((a, b) => a.tip[2] - b.tip[2]);
    for (const { tip, base, red } of spikes) for (let i = 0; i < 4; i++) {
      const a = base[i], b = base[(i + 1) % 4];
      const e = [a[0] - tip[0], a[1] - tip[1], a[2] - tip[2]], f = [b[0] - tip[0], b[1] - tip[1], b[2] - tip[2]];
      let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
      const l = Math.hypot(...n), out = n[0] * tip[0] + n[1] * tip[1] + n[2] * tip[2] < 0 ? -1 : 1;
      n = n.map(v => v / l * out);
      if (n[2] < 0) continue;
      const sh = clamp(.45 - n[0] * .4 - n[1] * .45, 0, 1);
      const q = g.createRadialGradient(0, 0, r * .25, 0, 0, r);
      q.addColorStop(0, red ? '#FFD890' : '#FFFBE0');
      q.addColorStop(1, red ? mix('#C9281E', '#FF7A3C', sh) : mix('#F0A02E', '#FFF0B4', sh));
      g.fillStyle = q; g.beginPath();
      for (const p of [tip, a, b]) g.lineTo(p[0] * r, p[1] * r);
      g.closePath(); g.fill();
    }
    return c;
  }

  /* ---------- trees ---------- */
  function fir(x, y, h, wd, dark, lit, snow = 1) {
    rect('#2a2030', x - h * .018, y - h * .1, h * .036, h * .1);
    const n = max(6, h / 13 | 0);
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1), cy = y - h * (.09 + .83 * f), half = wd * h * .5 * (1 - f) ** .86 + h * .012, drop = h * (.105 - .055 * f);
      poly(rgba(dark, 1), x, cy - drop * 1.2, x + half * .8, cy + drop * .5, x, cy + drop * .9, x - half * .8, cy + drop * .5);
      const m = 7 + half / 1.5 | 0, tips = [];
      for (let k = 0; k <= m; k++) {
        const u = (k / m * 2 - 1) * R(.86, 1.08), ex = x + u * half, ey = cy + drop * (1 - .5 * abs(u)) * R(.75, 1.15);
        G.beginPath(); G.moveTo(x + u * half * .1, cy - drop * .7);
        G.quadraticCurveTo(x + u * half * .62, cy - drop * .15, ex, ey);
        G.strokeStyle = mix(dark, lit, .42 - u * .4 + R(-.22, .22)); G.lineWidth = max(.7, h * .011); G.stroke();
        tips.push([u, ex, ey]);
      }
      for (const [u, ex, ey] of tips) {
        if (rnd() > .62 * snow) continue;
        const a = R(.35, .6), sx = x + u * half * a, sy = cy - drop * (.55 - a * .75);
        G.beginPath(); G.moveTo(sx, sy); G.quadraticCurveTo(lerp(sx, ex, .55), lerp(sy, ey, .3), lerp(sx, ex, .9), lerp(sy, ey, .82));
        G.strokeStyle = mix('#F2F7FF', '#7F9CD2', .5 + u * .55 + R(-.12, .12)); G.lineWidth = max(.8, h * .0165) * R(.7, 1.25); G.stroke();
      }
    }
    line('#EEF4FF', max(.7, h * .012), x - h * .004, y - h * .97, x - h * .012, y - h * .93);
  }
  function tinyFir(x, y, h, col, snow, a) {
    const w = h * .23;
    for (let i = 0; i < 3; i++) {
      const b = y - h * .27 * i, s = 1 - i * .25;
      poly(col, x, b - h * .5, x + w * s, b, x - w * s, b);
      poly(rgba(snow, a), x, b - h * .5, x - w * s, b, x - w * s * .45, b - h * .05);
    }
  }
  function forest(f, x0, x1, step, hMin, hMax, col, snow, a) {
    const list = [];
    for (let x = x0; x < x1; x += step * R(.5, 1.5)) list.push([x, f(x) + R(0, hMax * .75), R(hMin, hMax)]);
    list.sort((p, q) => p[1] - q[1]).forEach(([x, y, h]) => tinyFir(x, y, h, mix(col, snow, R(0, .16)), snow, a));
  }

  /* ---------- buildings ---------- */
  function mark(x, y, w, h, arch) {       // remember a lit window in layer units, whatever transform is active
    const m = G.getTransform(), tx = (px, py) => [(m.a * px + m.c * py + m.e) / K + town.x, (m.b * px + m.d * py + m.f) / K + town.y];
    const [ax, ay] = tx(x, y), [bx, by] = tx(x + w, y + h);
    wins.push({ x: min(ax, bx), y: min(ay, by), w: abs(bx - ax), h: abs(by - ay), flat: !m.b && !arch });
  }
  function win(x, y, w, h, { shutter, arch, off } = {}) {
    if (shutter) for (const sx of [x - w * .56 - .6, x + w + .6]) {
      rect(shutter, sx, y - .4, w * .56, h + .8);
      for (let i = 1; i < 5; i++) rect('rgba(5,10,30,.28)', sx + .6, y + h * i / 5, w * .56 - 1.2, .5);
    }
    G.beginPath();
    if (arch) { G.moveTo(x, y + h); G.lineTo(x, y + w / 2); G.arc(x + w / 2, y + w / 2, w / 2, PI, 0); G.lineTo(x + w, y + h); G.closePath(); }
    else G.rect(x, y, w, h);
    G.strokeStyle = '#efe3d2'; G.lineWidth = 1.5; G.stroke();
    G.fillStyle = off ? '#22305c' : lin(0, y, 0, y + h, '#FFB851', '#FFE9A6', '#FF9F3F'); G.fill();
    if (!off) {
      blob(x + w * R(.3, .7), y + h * .55, w * .6, h * .55, '#FFFBE0', .8);
      if (!arch) { rect('rgba(214,96,52,.35)', x, y, w * .2, h * .8); rect('rgba(214,96,52,.35)', x + w * .8, y, w * .2, h * .8); }
      mark(x, y, w, h, arch);
    }
    rect('#54372e', x + w / 2 - .4, y, .8, h);
    rect('#54372e', x, y + h * .42, w, .8);
    G.beginPath(); G.moveTo(x - 1.6, y + h + 1.6); G.quadraticCurveTo(x + w / 2, y + h - 2.6, x + w + 1.6, y + h + 1.6); G.closePath();
    G.fillStyle = '#E3ECFB'; G.fill();
  }

  const WALLS = ['#CDBBA2', '#C99F6E', '#B98479', '#A9B0BE', '#D3C6B4', '#A97B52'];
  const SHUT = ['#2E6B50', '#8E2F3B', '#35588E', '#5A4030'];

  function house({ x, y, k = 1, w = 74, h = 58, g = 46, d = 40, s = 1, fl = 2, cols = 3, wall = pick(WALLS), shut = pick(SHUT), smoke, dormer = d > 34 }) {
    const x0 = s > 0 ? x : x - k * d;
    lamps = lamps.filter(([lx, ly]) => lx < x0 || lx > x0 + k * (w + d) || ly < y - k * (h + g * .5) || ly > y);   // glows this house hides
    G.save(); G.translate(x, y); G.scale(k, k);
    blob(w * .8, -1, w * .95, 9, '#1B2F66', .5);
    G.save(); G.translate(s > 0 ? 0 : w, 0); G.scale(s, 1);
    const wood = '#43291f', ov = 5, sl = g / (w / 2), ey = -h + ov * sl, moon = s < 0, fh = h / fl, cw = w / cols;

    // receding side wall
    poly(lin(0, -h, 0, 0, mix(wall, moon ? '#8FA6DC' : '#1A2550', moon ? .5 : .66), mix(wall, moon ? '#A9BFE8' : '#33457F', .55)), w, 0, w + d, -d * .1, w + d, -h, w, -h);
    G.save(); G.transform(1, -.1, 0, 1, w, 0);
    for (let i = 0; i <= 3; i++) rect(wood, d * i / 3 - (i === 3 ? 1.8 : 0), -h, 1.8, h);
    for (let f = 0; f <= fl; f++) rect(wood, 0, -fh * f - 1, d, 2);
    for (let f = 0; f < fl; f++) for (let i = 0; i < 3; i++) if (d > 26 && i !== 1 || rnd() < .4)
      win(d * (i + .5) / 3 - 2, -fh * (f + .82), min(6, d / 6), min(11, fh * .48), { off: rnd() < .25 });
    G.restore();

    // front with gable
    const facade = () => { G.beginPath(); G.moveTo(0, 0); G.lineTo(0, -h); G.lineTo(w / 2, -h - g); G.lineTo(w, -h); G.lineTo(w, 0); G.closePath(); };
    facade(); G.fillStyle = lin(0, -h - g, 0, 0, mix(wall, '#26356B', .62), mix(wall, '#4A5C98', .28), mix(wall, '#A5B6DE', .32)); G.fill();
    G.save(); G.clip();
    for (let f = 1; f < fl; f++) blob(w / 2, -fh * f, w * .8, 6, '#0E1838', .5);
    {
      const beam = (...p) => { line('rgba(12,14,40,.35)', 2.6, ...p.map((v, i) => i % 2 ? v + .9 : v)); line(wood, 2.1, ...p); };
      for (let f = 0; f <= fl; f++) beam(0, -fh * f - 1, w, -fh * f - 1);
      for (let c = 0; c <= cols; c++) beam(c * cw, 0, c * cw, -h);
      for (let f = 0; f < fl; f++) {
        beam(1, -fh * f, cw * .3, -fh * (f + 1)); beam(w - 1, -fh * f, w - cw * .3, -fh * (f + 1));
        if (f) for (let c = 0; c < cols; c++) { beam(c * cw, -fh * f, (c + 1) * cw, -fh * (f + .24)); beam(c * cw, -fh * (f + .24), (c + 1) * cw, -fh * f); }
      }
      beam(0, -h - g * .5, w, -h - g * .5);
      beam(w / 2, -h - g * .5, w / 2, -h - g);
      beam(w * .34, -h, w * .34, -h - g * .5); beam(w * .66, -h, w * .66, -h - g * .5);
      beam(w * .12, -h, w * .34, -h - g * .5); beam(w * .88, -h, w * .66, -h - g * .5);
      beam(w * .5, -h - g * .5, w * .36, -h - g * .8); beam(w * .5, -h - g * .5, w * .64, -h - g * .8);
    }
    // cool rim on the moon side, warm bounce from the street
    rect(lin(s > 0 ? 0 : w, 0, s > 0 ? w * .35 : w * .65, 0, 'rgba(176,205,255,.34)', 'rgba(176,205,255,0)'), 0, -h - g, w, h + g);
    blob(w / 2, 2, w * .7, h * .75, '#FF9A48', .34, 'lighter');
    G.restore();

    const ww = min(cw * .46, 11), wh = min(fh * .52, 14), door = cols >> 1;
    for (let f = 0; f < fl; f++) for (let c = 0; c < cols; c++) {
      const mx = (c + .5) * cw;
      if (!f && c === door) {
        const dw = min(cw * .62, 12), dh = min(fh * .74, 20);
        G.beginPath(); G.moveTo(mx - dw / 2, 0); G.lineTo(mx - dw / 2, -dh + 3); G.quadraticCurveTo(mx, -dh - 3, mx + dw / 2, -dh + 3); G.lineTo(mx + dw / 2, 0); G.closePath();
        G.fillStyle = lin(0, -dh, 0, 0, '#7B3A2A', '#4A2320'); G.fill(); G.strokeStyle = '#D8C6AE'; G.lineWidth = 1.2; G.stroke();
        G.beginPath(); G.arc(mx, -dh * .62, 2.6, 0, TAU); G.strokeStyle = '#2F7A50'; G.lineWidth = 1.5; G.stroke();
        rect('#E0334F', mx - .8, -dh * .62 + 2, 1.6, 1.6);
        rect('#D9E5FA', mx - dw * .8, -1.6, dw * 1.6, 2.4);
        blob(mx, -dh - 3, 13, 11, '#FFC46B', .85, 'lighter');
      } else win(mx - ww / 2, -fh * f - fh * (f ? .86 : .8), ww, wh, { shutter: cw > ww * 2.1 && shut, off: rnd() < .13 });
    }
    win(w / 2 - 3.8, -h - g * .4, 7.6, g * .27, { off: rnd() < .2 });

    // roof
    const ry = -h - g, bx = w / 2 + d, ex = w + ov;
    if (smoke !== undefined) {
      const cx = w / 2 + d * .55;
      rect(lin(cx - 4, 0, cx + 5, 0, ...(moon ? ['#4E3440', '#9A6A66'] : ['#9A6A66', '#4E3440'])), cx - 4, ry - 15, 9, 24);
      G.beginPath(); G.ellipse(cx + .5, ry - 15.5, 6, 3, 0, 0, TAU); G.fillStyle = '#EAF1FD'; G.fill();
      smokes.push({ x: x + k * (s > 0 ? cx : w - cx), y: y + k * (ry - 17), p: smoke });
    }
    const hi = moon ? '#F4F8FF' : '#BFD0F0', lo = moon ? '#B9CCF0' : '#7E98CC';
    poly('#4b2c2e', w / 2, ry, bx, ry, ex + d, ey + 1.5, ex, ey + 1.5);
    G.beginPath(); G.moveTo(ex, ey - 1); G.lineTo(w / 2, ry - 5); G.quadraticCurveTo(w / 2 + d / 2, ry - 3.4, bx, ry - 5); G.quadraticCurveTo(bx + 3, ry - 4, ex + d + 1, ey - 2);
    G.lineTo(ex + d + 1, ey); lumps(ex + d, ey, ex, ey, 2.6, max(3, d / 8 | 0)); G.closePath();
    G.fillStyle = lin(w / 2, ry, w / 2 + (ex - w / 2) * .55, ey + 4, hi, mix(hi, lo, .55), lo, mix(lo, '#5F7ABB', .3)); G.fill();
    G.save(); G.clip();
    for (let i = 0; i < 5; i++) { const q = R(.15, .85); blob(lerp(w / 2, ex, q) + d * R(.1, .9), lerp(ry, ey, q), R(8, 18), R(2, 5), rnd() < .5 ? '#FFFFFF' : '#5F7ABB', .2); }
    G.restore();
    if (dormer) {
      const dx = w / 2 + (ex - w / 2) * .52 + d * .5, dy = lerp(ry, ey, .66);
      blob(dx + 3, dy + 1, 12, 5, '#2B4282', .5);
      poly(mix(wall, '#3A4A86', .4), dx - 6, dy + 2, dx - 6, dy - 7, dx, dy - 13, dx + 6, dy - 7, dx + 6, dy + 2);
      win(dx - 2.8, dy - 6.5, 5.6, 6.5);
      G.beginPath(); G.moveTo(dx - 9, dy - 5.5); G.quadraticCurveTo(dx - 3, dy - 14, dx, dy - 17.5); G.quadraticCurveTo(dx + 3, dy - 14, dx + 9, dy - 5.5); G.lineTo(dx, dy - 12.5); G.closePath();
      G.fillStyle = '#EDF3FE'; G.fill();
    }
    icicles(ex + d, ey + 2, ex, ey + 2, d / 4.5 | 0, 8);
    line('#2d1a1c', 3, -ov, ey + 1.5, w / 2, ry, ex, ey + 1.5);
    for (const [q, left] of [[-1, s > 0], [1, s < 0]]) {
      const bxx = w / 2 + q * (w / 2 + ov + 2), by = ey + 1.6;
      G.beginPath(); G.moveTo(w / 2, ry - 7.5); G.quadraticCurveTo(w / 2 + q * 6, ry - 6, bxx - q * 4, by - 6.5); G.quadraticCurveTo(bxx + q * 2, by - 3, bxx, by + 1.2);
      lumps(bxx, by, w / 2, ry + .6, 1.5, 6); G.closePath();
      G.fillStyle = left ? lin(0, ry, 0, by, '#FFFFFF', '#D6E3FA') : lin(0, ry, 0, by, '#CFDCF6', '#93ABDB'); G.fill();
      icicles(bxx - q * 1, by + 1, bxx - q * w * .16, by + 1 - w * .16 * sl, 3, 7);
    }
    G.restore();
    // snow banked against the walls, broken by warm light from the door
    for (let i = 0; i < 5; i++) { const q = i / 4; if (abs(q - .5) > .2) blob(w * q, 1.5, w * .2, 5, '#D5E2F8', .9); }
    blob(w / 2, 9, w * .75, 13, '#FFA24E', .6, 'lighter');
    G.restore();
    lamps.push([x + k * w / 2, y - 6 * k, 46 * k, .3], [x + k * w / 2, y + 7 * k, 66 * k, .62, 13 * k]);
  }

  function church(x, y) {
    blob(x + 90, y, 130, 14, '#1B2F66', .5);
    G.save(); G.translate(x, y);
    // nave
    rect(lin(0, -48, 0, 0, '#6E7AAC', '#A3AED2'), 40, -48, 112, 48);
    poly('#5A679B', 152, 0, 168, -5, 168, -46, 152, -48);
    for (let i = 0; i < 4; i++) {
      const wx = 52 + i * 25;
      win(wx, -39, 11, 28, { arch: 1 });
      [['#E0334F', 0, 0], ['#6C8CFF', 1, 0], ['#1FAE7A', 0, 1], ['#E0334F', 1, 1]].forEach(([c, a, b]) => rect(rgba(c, .34), wx + 1 + a * 5, -32 + b * 10, 4, 9));
      poly(lin(0, -48, 0, 0, '#8995C2', '#B9C4E2'), wx + 16, 0, wx + 16, -40, wx + 20, -44, wx + 21, 0);
    }
    G.beginPath(); G.moveTo(36, -45); G.lineTo(38, -98); G.quadraticCurveTo(90, -95, 146, -98); G.quadraticCurveTo(152, -96, 174, -46);
    lumps(174, -46, 36, -45, 3, 13); G.closePath();
    G.fillStyle = lin(40, -100, 60, -42, '#F2F7FF', '#C6D6F4', '#94ACDC'); G.fill();
    poly('rgba(82,108,172,.5)', 146, -98, 174, -45, 156, -44);
    icicles(172, -44, 40, -43, 26, 9);
    // tower
    rect(lin(0, 0, 46, 0, '#DDE3F4', '#A7B0D4', '#6B78AE'), 0, -170, 46, 172);
    rect(lin(0, -60, 0, 0, 'rgba(255,170,90,0)', 'rgba(255,170,90,.22)'), 0, -60, 46, 62);
    for (let i = 0; i < 17; i++) for (const q of [0, 1]) rect('rgba(120,112,140,.5)', q ? 46 - (i % 2 ? 7 : 4) : 0, -170 + i * 10, i % 2 ? 7 : 4, 8);
    for (const cy of [-62, -124, -170]) {
      rect('#8C94BC', -2.5, cy, 51, 4); rect('rgba(20,30,80,.3)', 0, cy + 4, 46, 3);
      G.beginPath(); G.moveTo(-4, cy + 1); G.quadraticCurveTo(8, cy - 5, 23, cy - 3); G.quadraticCurveTo(40, cy - 5, 50, cy + 1); G.closePath(); G.fillStyle = '#EFF4FE'; G.fill();
    }
    icicles(-2, -165, 48, -165, 9, 9);
    win(8, -160, 11, 26, { arch: 1 }); win(27, -160, 11, 26, { arch: 1 });
    for (const lx of [8, 27]) for (let i = 0; i < 5; i++) rect('rgba(74,40,30,.7)', lx, -150 + i * 3.4, 11, 1);
    win(19, -48, 8, 20, { arch: 1 });
    // onion dome
    const onion = q => {
      G.moveTo(23, -174); G.lineTo(23 + 24 * q, -174); G.bezierCurveTo(23 + 25 * q, -180, 23 + 33 * q, -186, 23 + 30 * q, -199);
      G.bezierCurveTo(23 + 26 * q, -214, 23 + 9 * q, -217, 23 + 5 * q, -231); G.bezierCurveTo(23 + 3 * q, -240, 23 + 2 * q, -248, 23, -256);
    };
    G.beginPath(); onion(1); onion(-1); G.fillStyle = lin(-8, 0, 54, 0, '#4F8F8C', '#8CC9C0', '#347070', '#173746'); G.fill();
    G.save(); G.clip();
    for (const k of [-.8, -.45, -.1, .25, .6, .88]) {
      G.beginPath(); G.moveTo(23 + k * 24, -174); G.bezierCurveTo(23 + k * 33, -188, 23 + k * 30, -212, 23 + k * 5, -231);
      G.strokeStyle = 'rgba(14,48,60,.45)'; G.lineWidth = 1; G.stroke();
    }
    G.beginPath(); G.moveTo(-14, -194); G.bezierCurveTo(-6, -220, 14, -216, 19, -258); G.lineTo(30, -238); G.bezierCurveTo(30, -224, 48, -214, 51, -204);
    lumps(51, -204, -14, -192, 6, 6); G.closePath(); G.fillStyle = lin(-6, 0, 52, 0, '#FBFDFF', '#D9E5FA', '#8FA7D8'); G.fill();
    G.restore();
    G.beginPath(); G.arc(23, -258, 3.2, 0, TAU); G.fillStyle = '#F0BC58'; G.fill();
    line('#F6CD74', 1.7, 23, -260, 23, -279); line('#F6CD74', 1.7, 17.5, -272, 28.5, -272);
    // clock
    G.beginPath(); G.arc(23, -98, 15.5, 0, TAU); G.fillStyle = '#6A4B32'; G.fill();
    const q = G.createRadialGradient(23, -98, 1, 23, -98, 14); q.addColorStop(0, '#FFF9DC'); q.addColorStop(1, '#FFD27A');
    G.beginPath(); G.arc(23, -98, 13.6, 0, TAU); G.fillStyle = q; G.fill();
    for (let i = 0; i < 12; i++) { const a = i * PI / 6, l = i % 3 ? 1.8 : 3.2; line('#4A2C1C', i % 3 ? .9 : 1.5, 23 + sin(a) * 12.4, -98 - cos(a) * 12.4, 23 + sin(a) * (12.4 - l), -98 - cos(a) * (12.4 - l)); }
    G.restore();
    clock = { x: x + 23, y: y - 98 };
    lamps.push([x + 23, y - 98, 58, .85], [x + 23, y - 147, 40, .4]);
    blob(x + 100, y + 6, 90, 14, '#FFA24E', .4, 'lighter');
  }

  function stall(x, y, col) {
    const w = 50;
    blob(x + w / 2 + 6, y, 36, 6, '#1B2F66', .5);
    rect(lin(0, y - 34, 0, y, '#4A2A1E', '#7A4A2E'), x, y - 34, w, 34);
    rect(lin(0, y - 33, 0, y - 13, '#FFD98A', '#FFB04E'), x + 3, y - 32, w - 6, 19);
    mark(x + 3, y - 32, w - 6, 19);
    for (let i = 0; i < 9; i++) { const c = pick(['#E0334F', '#8A4A2A', '#1C6A4A', '#C9662A', '#6C8CFF']); G.beginPath(); G.arc(x + 7 + i * 4.5, y - 15.5, R(1.5, 2.4), 0, TAU); G.fillStyle = c; G.fill(); }
    for (let i = 0; i < 6; i++) { const hx = x + 8 + i * 7; line('#6b3b22', .5, hx, y - 32, hx, y - 28); G.beginPath(); G.arc(hx, y - 26.6, 1.7, 0, TAU); G.fillStyle = i % 2 ? '#C22F43' : '#9A5A2C'; G.fill(); }
    rect('#8A5636', x - 1, y - 13, w + 2, 2.6);
    for (let i = 1; i < 8; i++) rect('rgba(25,10,10,.4)', x + w * i / 8, y - 10, .8, 10);
    for (let i = 0; i < 8; i++) {
      const a = x - 4 + i * 7.25;
      G.beginPath(); G.moveTo(x + 2 + i * 5.75, y - 44); G.lineTo(x + 2 + (i + 1) * 5.75, y - 44); G.lineTo(a + 7.25, y - 33); G.arc(a + 3.6, y - 33, 3.6, 0, PI); G.closePath();
      G.fillStyle = i % 2 ? '#E9E2E4' : col; G.fill();
    }
    G.beginPath(); G.moveTo(x - 4, y - 38); G.quadraticCurveTo(x + 2, y - 53, x + 12, y - 52); G.quadraticCurveTo(x + w / 2, y - 55, x + w - 10, y - 52); G.quadraticCurveTo(x + w, y - 51, x + w + 4, y - 38);
    lumps(x + w + 4, y - 38, x - 4, y - 38, 1.8, 7); G.closePath(); G.fillStyle = lin(x, y - 54, x + w, y - 36, '#FFFFFF', '#CBDAF5', '#9DB4E0'); G.fill();
    lamps.push([x + w / 2, y + 7, 56, .85, 13]);
  }

  function lamp(x, y) {
    line('#1c2238', 1.7, x, y, x, y - 40); line('#1c2238', 3, x, y, x, y - 5);
    poly('#FFE7A8', x - 3.4, y - 50, x + 3.4, y - 50, x + 2.4, y - 41, x - 2.4, y - 41);
    line('#1c2238', .9, x - 3.6, y - 50, x - 2.4, y - 41, x + 2.4, y - 41, x + 3.6, y - 50);
    G.beginPath(); G.moveTo(x - 5.4, y - 49.6); G.quadraticCurveTo(x, y - 59, x + 5.4, y - 49.6); G.closePath(); G.fillStyle = '#F0F5FF'; G.fill();
    blob(x, y + 2, 40, 9, '#FFB05A', .7, 'lighter');
    lamps.push([x, y - 45, 44, .8], [x, y + 3, 52, .8, 11]);
  }

  function garland(x1, y1, x2, y2, sag, gap = 9) {
    G.beginPath(); G.moveTo(x1, y1); G.quadraticCurveTo((x1 + x2) / 2, (y1 + y2) / 2 + sag * 2, x2, y2);
    G.strokeStyle = 'rgba(16,24,56,.8)'; G.lineWidth = .8; G.stroke();
    const n = max(4, Math.hypot(x2 - x1, y2 - y1) / gap | 0);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      bulbs.push({ x: lerp(x1, x2, t), y: lerp(y1, y2, t) + sag * 4 * t * (1 - t) + 1.5, r: 6.5, c: i % 2, p: i * 1.3 + x1 });
    }
  }

  function xmasTree(x, y, h) {
    blob(x + 26, y, h * .42, 11, '#1B2F66', .55);
    fir(x, y, h, .74, '#092624', '#2C7A56', .34);
    const half = f => .37 * h * (1 - f) ** .86;
    for (let i = 0; i < 9; i++) {
      const f = .02 + i * .1, cy = y - h * (.13 + .8 * f), a = half(f) * .92, n = max(3, a / 4.6 | 0);
      for (let k = 0; k <= n; k++) {
        const u = k / n * 2 - 1, bx = x + u * a, by = cy + (1 - u * u) * h * .045 - u * a * .1;
        bulbs.push({ x: bx, y: by, r: R(8, 13), c: rnd() < .66 ? k % 2 : 2 + floor(rnd() * 4), p: rnd() * TAU });
        if (rnd() < .5) {
          const c = pick(['#E0334F', '#E8B04A', '#6C8CFF', '#E0334F']), qx = bx + R(-4, 4), qy = by + R(4, 9);
          G.beginPath(); G.arc(qx, qy, 2.5, 0, TAU); G.fillStyle = mix(c, '#0B1638', .18); G.fill();
          G.beginPath(); G.arc(qx - .8, qy - .9, .8, 0, TAU); G.fillStyle = '#fff'; G.fill();
        }
      }
    }
    [[-34, 13, 11, '#E0334F'], [-19, 10, 8, '#6C8CFF'], [12, 14, 12, '#1FAE7A'], [29, 11, 8, '#F5A02C']].forEach(([o, w, gh, c]) => {
      rect(lin(x + o, 0, x + o + w, 0, mix(c, '#ffffff', .2), mix(c, '#0B1638', .4)), x + o, y - gh + 3, w, gh);
      rect('#FFE3A0', x + o + w / 2 - 1, y - gh + 3, 2, gh); G.beginPath(); G.ellipse(x + o + w / 2, y - gh + 3, w / 2 + .6, 1.7, 0, 0, TAU); G.fillStyle = '#EEF4FF'; G.fill();
    });
    blob(x, y + 7, h * .42, 16, '#FFB45E', .85, 'lighter');
    lamps.push([x, y - h * .36, h * .56, .5], [x, y + 6, h * .62, .95, 20]);
    star = { x, y: y - h * 1.02, r: h * .1 };
  }

  // Erzgebirge Christmas pyramid; figures and vanes are animated in draw()
  function paintPyramid(x, y) {
    blob(x + 8, y, 46, 7, '#1B2F66', .5);
    const T3 = [[34, 0], [25, 30], [17, 56]];
    for (const [r, o] of T3) {
      rect(lin(x - r, 0, x + r, 0, '#B9713E', '#7A4426', '#45241B'), x - r, y - o - 6, r * 2, 6);
      G.beginPath(); G.ellipse(x, y - o - 6, r, r * .16, 0, 0, TAU); G.fillStyle = '#E9F0FC'; G.fill();
    }
    for (const q of [-1, 1]) line('#8A5230', 2, x + q * 31, y - 6, x + q * 22, y - 36, x + q * 14.5, y - 62, x + q * 3, y - 86);
    line('#5A3222', 1.6, x, y, x, y - 90);
    blob(x, y + 5, 52, 12, '#FFB05A', .85, 'lighter');
    for (const q of [-1, 1]) for (const [r, o] of T3) { rect('#F3E3C4', x + q * (r - 2) - 1, y - o - 12, 2, 6); bulbs.push({ x: x + q * (r - 2), y: y - o - 14, r: 10, c: 0, p: q + o }); }
    pyramid = { x, y, tiers: T3 };
    lamps.push([x, y - 40, 62, .5], [x, y + 5, 72, .8, 13]);
  }

  /* ---------- layers ---------- */
  function hills(f, y1, top, bottom) {
    G.beginPath(); G.moveTo(-OV * 2, y1);
    for (let x = -OV * 2; x <= W + OV * 2; x += 6) G.lineTo(x, f(x));
    G.lineTo(W + OV * 2, y1); G.closePath();
    G.fillStyle = lin(0, H * .5, 0, y1, top, bottom); G.fill();
  }
  function cottage(x, y, s) {
    G.save(); G.translate(x, y); G.scale(s, s);
    rect('#4A5684', 0, -9, 18, 9); poly('#5A6796', 0, -9, 6, -18, 12, -9);
    for (const wx of [3, 11, 14.5]) { rect('#FFC974', wx, -6.5, 2.2, 3); blob(wx + 1, -5, 6, 6, '#FFB05A', .5, 'lighter'); }
    poly('#8FA6DC', 5, -20, 16, -20, 21, -8.4, 13, -8.4); poly('#C0D0F2', -2, -8, 6, -21, 7, -18, 0, -7.4);
    G.restore();
  }

  function paintFar() {
    seed(11);
    const f = x => H * (.535 + .016 * sin(x * .0062 + 1) + .011 * sin(x * .0171));
    far = layer(H * .47, H * .67); G = far.g;
    hills(f, H * .67, '#6A86C4', '#7590CC');
    forest(f, -20, W + 20, 5, 9, 19, '#2C4A88', '#8FA9DC', .5);
    for (let i = 0; i < 5; i++) { const a = W * (i + R(.2, .8)) / 5; forest(x => f(x) + 12 + 10 * sin((x - a) * .03), a - 60, a + 60, 5, 8, 15, '#36558F', '#8FA9DC', .4); }
    rect(lin(0, H * .54, 0, H * .62, 'rgba(130,152,208,0)', 'rgba(142,162,214,.75)'), -OV * 2, H * .54, W + OV * 4, H * .13);

    const m = x => H * (.572 - .035 * (x / W * 2 - 1) ** 2 + .017 * sin(x * .0049 + 3.6) + .008 * sin(x * .0143 + 1));
    mid = layer(H * .5, H * .68); G = mid.g;
    hills(m, H * .68, '#8BA3DA', '#6B86C8');
    forest(m, -20, W + 20, 9, 16, 34, '#173059', '#9DB3E4', .6);
    for (let i = 0; i < W / 230; i++) { const a = 230 * i + R(20, 200); forest(x => m(x) + 24, a - 45, a + 45, 7, 14, 26, '#1C3863', '#9DB3E4', .6); }
    for (let i = 0; i < W / 150; i++) { const x = 150 * i + R(20, 120); cottage(x, m(x) + R(20, 34), R(.8, 1.15)); }
    rect(lin(0, H * .58, 0, H * .66, 'rgba(120,144,204,0)', 'rgba(130,152,212,.6)'), -OV * 2, H * .58, W + OV * 4, H * .1);
  }

  function paintTown() {
    seed(24);
    wins = []; smokes = []; bulbs = []; lamps = []; pyramid = null;
    const c = W / 2, ty = trackY, compact = W < 760, full = W >= 1000;
    const hill = x => ty(x) - 60 - 34 * (x / W * 2 - 1) ** 2 - 9 * sin(x * .011 + 1) - 6 * sin(x * .027);
    town = layer(H * .25, H * .705); G = town.g;
    forest(x => hill(x) + 2, -30, W + 30, 13, 34, 62, '#17344F', '#BCD0F2', .65);
    hills(hill, H * .705, '#AFC4EB', '#A5BBE6');
    for (let i = 0; i < W / 70; i++) { const x = i * 70 + R(0, 60); blob(x, hill(x) + R(8, 40), R(50, 110), R(5, 11), rnd() < .55 ? '#FFFFFF' : '#5E7CC2', .62); }

    const back = (x, o = {}) => house({ x, y: ty(x) - 50, w: 58, h: 44, g: 38, d: 30, cols: 3, ...o });
    const fore = (x, o = {}) => house({ x, y: ty(x) - 15, ...o });
    const high = (x, o = {}) => house({ x, y: hill(x) + 16, k: .72, w: 60, h: 44, g: 42, d: 32, ...o });
    if (compact) {
      back(W * .47, { wall: WALLS[3], s: -1, smoke: 1 });
      church(W * .1, ty(W * .1) - 56);
      back(W * .66, { wall: WALLS[1] });
      xmasTree(W - 92, ty(W) - 14, 226);
      fore(W * .1 - 22, { w: 72, wall: WALLS[4], d: 34, smoke: 4 });
      fore(W * .5 - 28, { w: 78, wall: WALLS[2], s: -1, d: 30, smoke: 7 });
      stall(W * .5 + 62, ty(W * .6) - 8, '#C22F43');
      garland(W * .1 + 47, ty(0) - 184, W * .5 + 11, ty(c) - 122, 14);
      garland(W * .5 + 11, ty(c) - 122, W - 110, ty(W) - 130, 12);
      lamp(W * .34, ty(W * .34) - 8);
    } else {
      high(66, { wall: WALLS[1], s: -1, smoke: 6 }); high(262, { wall: WALLS[3], s: -1 }); high(330, { wall: WALLS[4], smoke: 1 });
      high(W - 352, { wall: WALLS[4], s: -1, smoke: 2 }); high(W - 276, { wall: WALLS[5] }); high(W - 88, { wall: WALLS[0], s: -1 });
      church(122, ty(122) - 58);
      back(W - 400, { wall: WALLS[2], smoke: 3 });
      // fillers between the side groups and the square keep any aspect ratio populated
      const a = 366, b = full ? c - 262 : c - 30, n = max(0, (b - a) / 88 | 0);
      for (let i = 0; i < n; i++) {
        const x = a + (b - a) * (i + .5) / n - 30, o = { w: R(56, 68), d: R(24, 34), smoke: i % 2 ? undefined : i * 2.3 };
        back(x, { ...o, s: i % 2 ? 1 : -1 }); back(W - x - 60, { ...o, s: i % 2 ? -1 : 1 });
      }
      if (full) {
        back(c - 232, { wall: WALLS[4], smoke: 2 }); back(c + 158, { wall: WALLS[1], s: -1, smoke: 5 });
        house({ x: c - 148, y: ty(c) - 42, w: 88, h: 68, g: 60, d: 32, fl: 3, cols: 5, wall: WALLS[0], shut: SHUT[1], dormer: false, smoke: 9 }); high(c - 20, { wall: WALLS[5], s: -1 }); back(c + 66, { wall: WALLS[3], w: 66, h: 50, g: 44 });
        stall(c - 184, ty(c - 160) - 12, '#C22F43'); stall(c - 112, ty(c - 90) - 9, '#2E7A58');
        stall(c + 62, ty(c + 90) - 9, '#35588E'); stall(c + 134, ty(c + 160) - 12, '#C22F43');
        paintPyramid(c, ty(c) - 7);
        garland(c - 203, ty(c) - 138, c - 104, ty(c) - 176, 10); garland(c - 100, ty(c) - 176, c + 98, ty(c) - 146, 20); garland(c + 101, ty(c) - 146, c + 187, ty(c) - 138, 11);
        lamp(c - 206, ty(c - 206) - 8); lamp(c + 206, ty(c + 206) - 8);
      }
      fore(50, { k: 1.12, w: 78, wall: WALLS[4], d: 36, smoke: 0 });
      fore(222, { k: 1.22, w: 84, h: 62, g: 50, wall: WALLS[2], shut: SHUT[0], d: 40, s: 1, smoke: 4 });
      fore(W - 366, { k: 1.22, w: 82, h: 62, g: 50, wall: WALLS[0], shut: SHUT[1], s: -1, d: 34, smoke: 8 });
      fore(W - 108, { k: 1.1, w: 74, wall: WALLS[1], shut: SHUT[0], d: 34, smoke: 1.5 });
      xmasTree(W - 176, ty(W - 176) - 9, 262);
      garland(170, ty(145) - 184, 273, ty(273) - 158, 13); garland(94, ty(97) - 138, 121, ty(145) - 184, 5);
      garland(W - 316, ty(W - 316) - 158, W - 200, ty(W - 200) - 150, 13); garland(W - 150, ty(W - 150) - 150, W - 67, ty(W - 67) - 136, 9);
      lamp(204, ty(204) - 6); lamp(W - 246, ty(W - 246) - 6); lamp(368, ty(368) - 8); lamp(W - 392, ty(W - 392) - 8);
    }
    // big firs frame the edges behind the railway so the train passes in front of them
    const k = compact ? .72 : 1;
    fir(W + 6, ty(W) - 4, 300 * k, .5, '#0E2A38', '#33705F', .8); fir(W - 34 * k, ty(W) - 2, 190 * k, .52, '#0E2A38', '#33705F');
    fir(-4, ty(0) - 4, 310 * k, .5, '#0E2A38', '#33705F', .8); fir(34 * k, ty(0) - 2, 200 * k, .52, '#0E2A38', '#33705F');

    // windows hidden behind later buildings must not shine through: keep those whose pixels are still warm
    const iw = town.c.width, px = town.g.getImageData(0, 0, iw, town.c.height).data, k1 = iw / town.w;
    const seen = w => [[.12, .15], [.88, .15], [.12, .85], [.88, .85], [.3, .25], [.7, .7]].filter(([u, v]) => {
      const i = (floor((w.y + w.h * v - town.y) * k1) * iw + floor((w.x + w.w * u - town.x) * k1)) * 4;
      return px[i] > 185 && px[i] - px[i + 2] > 45;
    }).length;
    wins = wins.filter(w => (w.n = seen(w)) > 3);

    // half-resolution additive light layer, breathes with energy
    halo = layer(H * .25, H * .705, .5);
    halo.g.globalCompositeOperation = 'lighter';
    const spot = (x, y, r, al, ry = r) => { halo.g.globalAlpha = al; halo.g.drawImage(sprites.warm, x - r, y - ry, r * 2, ry * 2); };
    for (const w of wins) spot(w.x + w.w / 2, w.y + w.h / 2, 7 + max(w.w, w.h) * 1.35, .3);
    for (const [x, y, r, al, ry] of lamps) spot(x, y, r, ry ? al * .4 : al, ry);

    // dusk grade: multiply everything by moonlit blue except where warm light falls
    const dusk = layer(H * .25, H * .705), dg = dusk.g;
    dg.fillStyle = (G = dg, lin(0, H * .28, 0, H * .7, '#B9C4EC', '#93A1DA')); dg.fillRect(-OV * 2, 0, W + OV * 4, H);
    dg.globalCompositeOperation = 'destination-out';
    for (const w of wins) { dg.fillRect(w.x - .8, w.y - .8, w.w + 1.6, w.h + 1.6); }
    dg.globalAlpha = .8; for (const [x, y, r, , ry = r] of lamps) dg.drawImage(sprites.warm, x - r, y - ry, r * 2, ry * 2);
    dg.globalAlpha = 1; dg.beginPath(); dg.arc(clock.x, clock.y, 13.6, 0, TAU); dg.fill(); dg.setTransform(1, 0, 0, 1, 0, 0); dg.globalCompositeOperation = 'destination-in'; dg.drawImage(town.c, 0, 0);
    town.g.globalCompositeOperation = 'multiply'; blit(town.g, dusk);
    town.g.globalCompositeOperation = 'source-over'; G = town.g;
    for (const [x, y, r, al, ry] of lamps) if (ry) blob(x, y, r, ry, '#FFB970', al * .8);

    dim = wins.filter(w => w.flat && w.n === 6 && w.w < 14 && w.w > 5).sort(() => rnd() - .5).slice(0, 16)
      .map((w, i) => ({ ...w, v: i % 3 ? 1 : 0, on: i % 3 > 0, wait: R(2, 16) }));
  }

  function paintFront() {
    seed(7);
    front = layer(H * .64, H); G = front.g;
    const c = W / 2, ty = trackY, gy = groundY, bridge = min(150, W * .24), pw = min(230, W * .36);
    const curve = (f, y1, step = 6) => { G.beginPath(); G.moveTo(-OV * 2, y1); for (let x = -OV * 2; x <= W + OV * 2; x += step) G.lineTo(x, f(x)); G.lineTo(W + OV * 2, y1); G.closePath(); };

    // railway embankment
    curve(x => ty(x) - 3, H * .8); G.fillStyle = lin(0, H * .66, 0, H * .73, '#B4C5EC', '#6A85C8', '#7F98D3', '#8FA7DC'); G.fill();
    for (let x = -OV; x < W + OV; x += 7) { const y = ty(x); poly('#3d3444', x, y + .5, x + 3.6, y + .5, x + 4.4, y + 3.4, x - .8, y + 3.4); }
    for (const [o, col, lw] of [[3, '#2c2c44', 1.4], [2.4, '#C9D9F6', .6], [.5, '#2c2c44', 1.7], [-.3, '#E4EEFF', .7]]) {
      G.beginPath(); for (let x = -OV; x <= W + OV; x += 8) G.lineTo(x, ty(x) + o); G.strokeStyle = col; G.lineWidth = lw; G.stroke();
    }
    for (let x = -OV; x < W + OV; x += R(16, 44)) blob(x, ty(x) + R(4, 7), R(12, 26), 3, '#CBD9F6', .8);
    for (let x = 0; x < W; x += R(60, 130)) blob(x, ty(x) + R(18, 34), R(50, 90), 7, rnd() < .5 ? '#BCCDF2' : '#4F6DB4', .4);

    // stone viaduct
    const by = ty(c), n = W < 760 ? 4 : 6, aw = bridge * 2 / n;
    G.beginPath(); G.moveTo(c - bridge - 14, by + 5); G.lineTo(c + bridge + 14, by + 5); G.lineTo(c + bridge + 4, by + 34); G.lineTo(c - bridge - 4, by + 34); G.closePath();
    G.fillStyle = lin(0, by + 4, 0, by + 34, '#737CA8', '#465080'); G.fill();
    G.save(); G.clip();
    for (let r = 0; r < 8; r++) for (let x = c - bridge - 14 + (r % 2) * 5; x < c + bridge + 14; x += 10) { rect(mix('#878DB2', '#3A4371', R(0, .8), .55), x, by + 5 + r * 3.7, 9, 3); }
    for (let i = 0; i < n; i++) {
      const mx = c - bridge + aw * (i + .5), r = aw * .36;
      G.beginPath(); G.moveTo(mx - r, by + 36); G.lineTo(mx - r, by + 24); G.ellipse(mx, by + 24, r, 13, 0, PI, 0); G.lineTo(mx + r, by + 36); G.closePath();
      G.fillStyle = lin(0, by + 11, 0, by + 34, '#142250', '#2E4686', '#D9965E'); G.fill();
      G.strokeStyle = '#949DC6'; G.lineWidth = 1.8; G.stroke();
    }
    G.restore();
    G.beginPath(); G.moveTo(c - bridge - 18, by + 3.6); G.lineTo(c + bridge + 18, by + 3.6); lumps(c + bridge + 18, by + 4.5, c - bridge - 18, by + 4.5, 2, n * 5); G.fillStyle = '#EAF1FD'; G.fill();
    icicles(c - bridge, by + 6, c + bridge, by + 6, n * 6, 7);

    // frozen pond with the village mirrored and softened
    pond = { x: c, y: (by + 34 + gy(c)) / 2 + 2, w: pw, h: 15 };
    const rim = (x, y, a, b) => { G.beginPath(); for (let i = 0; i <= 60; i++) { const t = i / 60 * TAU, k = 1 + .045 * sin(t * 3 + 1) + .03 * sin(t * 5); G.lineTo(x + cos(t) * a * k, y + sin(t) * b * k); } G.closePath(); };
    rim(pond.x, pond.y - 1, pw + 7, pond.h + 3); G.fillStyle = '#E8F0FD'; G.fill();
    G.save(); rim(pond.x, pond.y, pw, pond.h); G.clip();
    rect(lin(0, pond.y - pond.h, 0, pond.y + pond.h, '#1C3474', '#34539C', '#5F7FC4'), c - pw * 1.1, pond.y - 20, pw * 2.2, 40);
    const soft = canvas(pw * .8, 40), sg = soft.getContext('2d');
    for (const src of [town, halo]) {
      const q = src.c.width / src.w;
      sg.globalCompositeOperation = src === halo ? 'lighter' : 'source-over';
      sg.save(); sg.translate(0, 40); sg.scale(1, -1);
      sg.drawImage(src.c, (c - pw * 1.1 - src.x) * q, (by - 128 - src.y) * q, pw * 2.2 * q, 122 * q, 0, 0, soft.width, 40); sg.restore();
    }
    G.globalAlpha = .6; G.drawImage(soft, c - pw * 1.1, pond.y - pond.h, pw * 2.2, pond.h * 2.1); G.globalAlpha = 1;
    for (let i = 0; i < 26; i++) { const x = c + R(-1, 1) * pw, y = pond.y + R(-.9, .9) * pond.h, l = R(8, 40); G.beginPath(); G.moveTo(x, y); G.quadraticCurveTo(x + l / 2, y + R(-2, 2), x + l, y + R(-1.5, 1.5)); G.strokeStyle = `rgba(230,241,255,${R(.12, .4)})`; G.lineWidth = R(.4, .9); G.stroke(); }
    blob(c - pw * .55, pond.y, pw * .4, pond.h, '#DCE9FF', .4);
    G.restore();

    // fence, reeds and shrubs in the hollow
    for (const [a, b] of [[60, c - pw - 34], [c + pw + 34, W - 60]]) {
      if (b - a < 60) continue;
      const fy = x => lerp(ty(x), gy(x), .74) + 2 * sin(x * .05);
      for (const o of [-9, -5]) { G.beginPath(); for (let x = a; x <= b; x += 6) G.lineTo(x, fy(x) + o); G.strokeStyle = '#4b3a48'; G.lineWidth = 1.4; G.stroke(); G.strokeStyle = '#EDF3FE'; G.lineWidth = .8; G.translate(0, -1.1); G.stroke(); G.translate(0, 1.1); }
      for (let x = a; x <= b; x += 17) { rect('#4b3a48', x - 1.1, fy(x) - 13, 2.4, 14); G.beginPath(); G.ellipse(x + .1, fy(x) - 13, 2.6, 1.9, 0, 0, TAU); G.fillStyle = '#F4F8FF'; G.fill(); }
    }
    for (const q of [-1, 1]) for (let i = 0; i < 9; i++) { const x = c + q * (pw + R(-8, 16)), y = pond.y + R(-6, 8), h = R(9, 18); line('#5d4a50', .8, x, y, x + R(-3, 3), y - h); rect('#7a5140', x - .9, y - h, 1.8, 4); }

    // calm foreground snowfield
    curve(gy, H + 2); G.fillStyle = lin(0, H * .715, 0, H, '#B3C4EA', '#D0DDF6', '#D3E0F7', '#C9D8F3', '#B7C8EA'); G.fill();
    G.save(); G.clip();
    const u = H / 900;
    for (let i = 0; i < 4; i++) {
      const base = H * (.768 + i * .062), am = 17 * u, ph = i * 2.6, q = x => base + am * sin(x / W * (4.6 - i * .5) + ph) + 5 * sin(x / W * 8 + ph * 2);
      curve(q, H + 2); G.fillStyle = lin(0, base - am, 0, base + 62 * u, 'rgba(246,250,255,.42)', 'rgba(232,240,253,.12)', 'rgba(232,240,253,0)'); G.fill();
    }
    blob(W * .12, H * .72, 260, 46, '#FFE3D0', .5); blob(W * .87, H * .715, 280, 50, '#FFE3D0', .5); blob(c, H * .72, 260, 34, '#FFE3D0', .4);
    blob(W * .3, H * .78, W * .4, 70, '#FFFFFF', .4); blob(W, H, W * .5, H * .16, '#9DB4E2', .4);
    for (let i = 0; i < W * .9; i++) rect(rnd() < .6 ? 'rgba(255,255,255,.55)' : 'rgba(120,148,205,.2)', R(-OV, W + OV), H * (.73 + .27 * rnd()), R(.5, 1.2), R(.5, .9));
    G.restore();
    G.beginPath(); for (let x = -OV; x <= W + OV; x += 6) G.lineTo(x, gy(x) + .6); G.strokeStyle = 'rgba(240,246,255,.85)'; G.lineWidth = 1.6; G.stroke();

    // young firs in the corners; tips stay below the rails
    firs = layer(H * .67, H * .86); G = firs.g;
    const z = W < 760 ? .72 : 1;
    for (const [e, q] of [[0, 1], [W, -1]]) for (const [x, y, h] of [[34, 22, 60], [4, 36, 88], [56, 38, 42]]) {
      const px = e + q * x * z, py = gy(e) + y * z;
      blob(px + 8, py, h * .5 * z, 6, '#7D98D0', .55); fir(px, py, h * z, .66, '#123440', '#3B7C66', 1.25); blob(px, py + 2, h * .26 * z, 4, '#EDF4FF', .95);
    }

    glints = Array.from({ length: Math.round(clamp(W / 26, 20, 70)) }, () => { const x = R(0, W); return { x, y: lerp(gy(x) + 5, H, rnd() ** 1.3), s: R(4, 10), p: R(0, TAU), v: R(.5, 1.3) }; });
  }

  /* ---------- per frame ---------- */
  function drawTown(ctx, dt) {
    const reduced = window.REDUCED;
    for (const w of dim) {
      if ((w.wait -= dt) < 0) { w.on = !w.on; w.wait = w.on ? 9 + Math.random() * 22 : 3 + Math.random() * 9; }
      w.v = clamp(w.v + (w.on ? dt : -dt) * (reduced ? .5 : 2.5), 0, 1);
      if (w.v === 1) continue;
      ctx.globalAlpha = 1 - w.v; ctx.fillStyle = '#25346a'; ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.fillStyle = '#54372e'; ctx.fillRect(w.x + w.w / 2 - .4, w.y, .8, w.h); ctx.fillRect(w.x, w.y + w.h * .42, w.w, .8);
    }
    ctx.globalAlpha = 1;

    if (pyramid) {
      const { x, y, tiers } = pyramid;
      tiers.forEach(([r, o], j) => {
        for (let i = 0; i < 6; i++) {
          const a = i * PI / 3 + T * (j % 2 ? -.55 : .55), z = cos(a), fx = x + sin(a) * r * .72, fy = y - o - 6 + z * r * .1, h = (13 - j * 2) * (1 + z * .08);
          ctx.fillStyle = z > 0 ? (i % 2 ? '#C93A44' : '#F0E2CC') : '#5b3a44';
          ctx.beginPath(); ctx.moveTo(fx - 2.4, fy); ctx.lineTo(fx, fy - h); ctx.lineTo(fx + 2.4, fy); ctx.fill();
          ctx.fillStyle = z > 0 ? '#F3C9A0' : '#7a5558'; ctx.fillRect(fx - 1.2, fy - h - .6, 2.4, 2.8);
        }
      });
      const vy = y - 91;
      for (let i = 0; i < 10; i++) {
        const a = i * TAU / 10 + T * .9, vx = x + cos(a) * 33, dy = vy + sin(a) * 6, q = sin(a) * 5;
        ctx.fillStyle = i % 2 ? '#D79A5E' : '#94582F';
        ctx.beginPath(); ctx.moveTo(x, vy); ctx.lineTo(vx - q, dy - 1.7); ctx.lineTo(vx + q, dy + 1.7); ctx.fill();
      }
      ctx.fillStyle = '#E8B04A'; ctx.beginPath(); ctx.arc(x, vy - 2, 2.6, 0, TAU); ctx.fill();
    }

    for (const s of smokes) for (let i = 0; i < 7; i++) {
      const a = (T * .075 + i / 7 + s.p * .13) % 1, r = 5 + a * 24;
      ctx.globalAlpha = .8 * min(1, a * 9) * (1 - a) ** 1.2;
      ctx.drawImage(sprites.smoke, s.x + a ** 1.5 * 46 + sin(a * 7 + s.p + T * .3) * 3.5 * a - r, s.y - a ** .8 * 66 - r * .8, r * 2, r * 1.6);
    }

    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = .6 + (reduced ? 0 : .04 * sin(T * 2.3) + .03 * sin(T * 5.9 + 1)) + .38 * en;
    blit(ctx, halo);
    const steady = reduced ? .25 : 1;
    for (const b of bulbs) {
      const q = .5 + .5 * sin(b.p + tw * (1.3 + b.c * .23)), v = 1 - steady * (1 - q * q) * .58;
      const r = b.r * (.8 + .3 * v + .35 * en);
      ctx.globalAlpha = min(1, v * (.86 + .3 * en));
      ctx.drawImage(sprites.bulbs[b.c], b.x - r, b.y - r, r * 2, r * 2);
    }
    const p = 1 + (reduced ? 0 : .05 * sin(T * 1.4)) + .25 * en, r = star.r * 4.4 * p;
    ctx.globalAlpha = min(1, .9 * p); ctx.drawImage(sprites.warm, star.x - r, star.y - r, r * 2, r * 2);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.drawImage(sprites.star, star.x - star.r, star.y - star.r, star.r * 2, star.r * 2);

    const now = new Date(), m = now.getMinutes() + now.getSeconds() / 60, hr = now.getHours() % 12 + m / 60;
    ctx.strokeStyle = '#2E1A14'; ctx.lineCap = 'round';
    for (const [a, l, lw] of [[hr / 12 * TAU, 6.8, 2], [m / 60 * TAU, 10.6, 1.3]]) {
      ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(clock.x - sin(a) * 1.6, clock.y + cos(a) * 1.6); ctx.lineTo(clock.x + sin(a) * l, clock.y - cos(a) * l); ctx.stroke();
    }
  }

  const api = {
    energy: 0,
    resize(w, h, dpr) {
      const id = [w, h, dpr].join(); if (id === key || !w || !h) return;
      key = id;
      S = h / 900 * clamp(w / h / .95, .8, 1); W = w / S; H = h / S; K = S * dpr; OV = 16;
      if (!sprites) makeSprites();
      paintFar(); paintTown(); paintFront();
      [far, mid, town, halo, front, firs].forEach(upload);
    },
    draw(ctx, w, h, dt) {
      if (!town) return;
      en += (api.energy - en) * min(1, dt * 3);
      T += dt * (window.REDUCED ? .25 : 1); tw += dt * (window.REDUCED ? .3 : 1.5 + en * 7);
      const px = window.REDUCED ? 0 : window.POINTER.x;
      ctx.save(); ctx.scale(S, S);
      blit(ctx, far, px * 11); blit(ctx, mid, px * 7);
      // the railway plane is the parallax pivot: other modules draw on it without offset
      ctx.save(); ctx.translate(px * 3, 0); blit(ctx, town); drawTown(ctx, dt); ctx.restore();
      blit(ctx, front);
      ctx.globalCompositeOperation = 'lighter';
      for (const g of glints) {
        const v = max(0, sin(g.p + T * g.v)) ** 14; if (v < .03) continue;
        const s = g.s * (.6 + .4 * v); ctx.globalAlpha = v * .95; ctx.drawImage(sprites.glint, g.x - s, g.y - s, s * 2, s * 2);
      }
      ctx.globalAlpha = .1 + .22 * en + (window.REDUCED ? 0 : .04 * sin(T * 1.7));
      for (const q of [-.5, 0, .5]) ctx.drawImage(sprites.warm, pond.x + q * pond.w - 34, pond.y - 13, 68, 26);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      blit(ctx, firs, -px * 5);
      ctx.restore();
    }
  };
  return api;
})();
