/* Wheel: a backlit window star of folded translucent paper that decides who unwraps next. */
window.Wheel = (() => {
  const TAU = Math.PI * 2, TOP = -Math.PI / 2;
  const PEGS = 48, STEP = TAU / PEGS;
  const PAPER = 0.945, PEG_R = 0.972;
  // Peg angle relative to 12 o'clock at which it meets the clapper and at which the clapper slips off.
  const TOUCH = -0.03, SLIP = 0.032;
  const FONT = "'Grenze Gotisch', 'Grenze', serif";
  const mod = (a, n) => ((a % n) + n) % n;
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const smooth = (a, b, v) => { v = clamp((v - a) / (b - a)); return v * v * (3 - 2 * v); };
  const mk = (w, h = w) => {
    const c = document.createElement('canvas');
    c.width = Math.ceil(w); c.height = Math.ceil(h);
    return c;
  };

  let r = 0, px = 0;                       // radius in CSS px, face size in device px
  let segs = [], origin = 0;               // origin: wheel-local angle where the first sector starts
  let morph = null, dirty = true, blurDirty = true;
  let angle = 0, speed = 0, spin = null, win = null, drift = true;
  let bend = 0, bendV = 0, hubTurn = 0;
  let face, blur, spare, over, streak, peg, glow, mount;
  let papers = new Map(), letters = new Map();

  /* ---------- sectors ---------- */

  function sectorAt(local) {
    let x = mod(local - origin, TAU) / TAU;
    const live = segs.filter(s => s.share > 0);
    for (const s of live) {
      if (x < s.share) return { s, f: x / s.share };
      x -= s.share;
    }
    return { s: live[live.length - 1], f: 1 };
  }

  function layout() {
    let a = origin;
    for (const s of segs) { s.a0 = a; s.span = s.share * TAU; a += s.span; }
  }

  // Resizes sectors around the point under the pointer, so nobody else slides under it.
  function setShares(e) {
    const local = TOP - (spin ? spin.target : angle);
    const { s: held, f } = sectorAt(local);
    for (const s of segs) {
      s.share = s.from + (s.to - s.from) * e;
      s.radial = s.radial0 + (s.radial1 - s.radial0) * e;
    }
    let before = 0;
    for (const s of segs) { if (s === held) break; before += s.share; }
    origin = local - (before + f * held.share) * TAU;
    if (e >= 1) { segs = segs.filter(s => s.keep); morph = null; }
    layout();
    dirty = true;
  }

  function setSegments(list) {
    const old = segs;
    let to = list.map(x => Math.max(0, +x.weight || 0));
    const sum = a => a.reduce((p, q) => p + q, 0);
    // All gifts gone: keep the last picture instead of an empty disc.
    if (!sum(to)) to = list.map(x => (old.find(s => s.id === x.id) || { to: 0 }).to);
    if (!sum(to)) to = list.map(() => 1);
    const total = sum(to);
    segs = list.map((x, i) => {
      const prev = old.find(s => s.id === x.id);
      const from = prev ? prev.share : 0;
      return { id: x.id, name: String(x.name ?? ''), color: x.color, share: from, from, to: to[i] / total, radial: prev ? prev.radial : 0, keep: true };
    });
    old.forEach((s, i) => {
      if (s.share > 0 && !segs.some(n => n.id === s.id)) segs.splice(i, 0, { ...s, from: s.share, to: 0, keep: false });
    });
    segs.forEach(measure);
    morph = null;
    if (!old.length) {
      segs.forEach(s => { s.share = s.from = s.to; s.radial = s.radial1; });
      layout();
    } else {
      segs.forEach(s => { s.radial0 = s.share > 0 ? s.radial : s.radial1; });
      layout();
      if (segs.some(s => Math.abs(s.from - s.to) > 1e-6)) morph = { t: 0 };
      else segs.forEach(s => { s.radial = s.radial1; });
    }
    dirty = true;
  }

  /* ---------- names ---------- */

  const ruler = mk(1).getContext('2d');
  const graphemes = new Intl.Segmenter();

  function measure(s) {
    ruler.font = `600 100px ${FONT}`;
    s.glyphs = [...graphemes.segment(s.name)].map(g => g.segment);
    let prefix = '', x = 0;
    s.pos = s.glyphs.map(g => {
      prefix += g;
      const end = ruler.measureText(prefix).width / 100, mid = (x + end) / 2;
      x = end;
      return mid;
    });
    s.width = x || 1;
    const span = s.to * TAU;
    s.radial1 = radialSize(s, span) > arcSize(s, span) * 1.15 ? 1 : 0;
  }

  // Font sizes in units of r.
  const arcSize = (s, span) => Math.min(0.27, 0.66 * span * 0.84 / s.width);
  function radialSize(s, span) {
    const k = 2.1 * Math.tan(Math.min(span / 2, 1.4));
    return Math.min(0.27, 0.6 / s.width, k * 0.9 / (1 + k * s.width));
  }

  // Stroking blackletter outlines is slow, so each letter is rendered once, large, and scaled from then on.
  function letter(g) {
    if (letters.has(g)) return letters.get(g);
    const size = 0.27 * px / 2, w = Math.ceil(ruler.measureText(g).width / 100 * size + size * 0.7), h = Math.ceil(size * 1.9);
    const [halo, fill] = [0, 1].map(isFill => {
      const cv = mk(w, h), c = cv.getContext('2d');
      c.font = `600 ${size}px ${FONT}`;
      c.textAlign = 'center';
      c.lineJoin = 'round';
      if (isFill) { c.fillStyle = '#FFF6E0'; c.fillText(g, w / 2, size * 1.25); }
      else for (let i = 0; i < 7; i++) {
        c.lineWidth = size * (0.52 - 0.066 * i);
        c.strokeStyle = `rgba(16,6,30,${i < 6 ? 0.055 + 0.03 * i : 0.6})`;
        c.strokeText(g, w / 2, size * 1.25);
      }
      return cv;
    });
    const l = { halo, fill, w: w / size, h: h / size };
    letters.set(g, l);
    return l;
  }

  function drawName(c, s, R) {
    const mid = s.a0 + s.span / 2;
    const paint = (size, place) => {
      if (size < 2) return;
      for (const layer of ['halo', 'fill']) s.glyphs.forEach((g, i) => {
        const l = letter(g);
        c.save();
        place(s.pos[i] * size);
        c.drawImage(l[layer], -l.w * size / 2, -1.25 * size, l.w * size, l.h * size);
        c.restore();
      });
    };
    c.imageSmoothingQuality = 'high';
    // One orientation fades out before the other fades in.
    if (s.radial < 0.5) {
      const size = arcSize(s, s.span) * R, rad = 0.66 * R - size * 0.27;
      c.globalAlpha = 1 - 2 * s.radial;
      paint(size, x => {
        c.rotate(mid - TOP + (x - s.width * size / 2) / rad);
        c.translate(0, -rad);
      });
    }
    if (s.radial > 0.5) {
      const size = radialSize(s, s.span) * R;
      c.globalAlpha = 2 * s.radial - 1;
      paint(size, x => {
        c.rotate(mid);
        c.translate(0.9 * R - s.width * size + x, size * 0.27);
      });
    }
    c.globalAlpha = 1;
  }

  /* ---------- paper ---------- */

  // Red channel: optical density (paper layers). Green: light creases. Blue: shaded fold edges.
  function foldStar() {
    const c = mk(px).getContext('2d', { willReadFrequently: true }), R = px / 2;
    c.fillStyle = '#000';
    c.fillRect(0, 0, px, px);
    c.translate(R, R);
    c.globalCompositeOperation = 'lighter';
    const at = (rad, a) => [rad * R * Math.cos(a), rad * R * Math.sin(a)];
    const poly = (pts, layers) => {
      c.beginPath();
      pts.forEach(p => c.lineTo(...at(...p)));
      c.closePath();
      c.fillStyle = `rgb(${Math.round(layers * 14)},0,0)`;
      c.fill();
    };
    const line = (a, b, light, dark, w) => {
      c.beginPath();
      c.moveTo(...at(...a)); c.lineTo(...at(...b));
      c.strokeStyle = `rgb(0,${light},${dark})`;
      c.lineWidth = Math.max(0.7, w * R / 400);
      c.stroke();
    };
    const disc = (rad, layers) => {
      c.beginPath(); c.arc(0, 0, rad * R, 0, TAU);
      c.fillStyle = `rgb(${Math.round(layers * 14)},0,0)`;
      c.fill();
    };
    // One folded sheet: a kite with its flaps turned in twice towards the spine.
    const sheet = (a, tip, side, open, foot, layers) => {
      for (const m of [-1, 1]) {
        const s = [side, a + m * open];
        poly([[foot, a], s, [tip, a]], layers * (m > 0 ? 1.7 : 0.8));
        poly([[foot + (tip - foot) * 0.3, a], [side * 0.94, a + m * open * 0.52], [tip, a]], layers * 0.8);
        poly([[foot + (tip - foot) * 0.62, a], [side + (tip - side) * 0.52, a + m * open * 0.2], [tip, a]], layers * 0.8);
        line(s, [tip, a], 40, 120, 1.7);
        line([foot, a], s, 14, 50, 1.2);
        line([side * 0.94, a + m * open * 0.52], [tip, a], 20, 22, 0.9);
      }
      line([foot, a], [tip, a], 110, 0, 1.2);
    };
    disc(PAPER, 2.8);
    const N = 16, S = TAU / N;
    for (let i = 0; i < N; i++) {
      const a = TOP + i * S, b = a + S / 2;
      sheet(a, 0.9, 0.44, 0.62, 0.02, 0.9);
      sheet(b, 0.72, 0.36, 0.4, 0.1, 0.8);
      sheet(b, 0.94, 0.56, 0.3, 0.3, 0.75);
      sheet(a, 0.5, 0.27, 0.34, 0.1, 0.8);
      // Rim fans pointing inwards between the star tips.
      for (const m of [-1, 1]) {
        poly([[0.66, b], [0.86, b + m * S * 0.36], [0.95, b + m * S * 0.3], [0.95, b]], m > 0 ? 2.4 : 1.3);
        poly([[0.78, b], [0.95, b + m * S * 0.22], [0.95, b]], 1);
        line([0.66, b], [0.86, b + m * S * 0.36], 34, 60, 1.3);
        line([0.86, b + m * S * 0.36], [0.95, b + m * S * 0.3], 34, 40, 1.1);
        line([0.78, b], [0.95, b + m * S * 0.22], 24, 24, 0.9);
      }
      line([0.66, b], [0.95, b], 60, 0, 1);
    }
    // Paper fibres.
    c.lineCap = 'round';
    for (let i = 0; i < 1500; i++) {
      const a = Math.random() * TAU, q = Math.sqrt(Math.random()) * PAPER * R, d = Math.random() * TAU;
      const x = q * Math.cos(a), y = q * Math.sin(a), l = (0.012 + Math.random() * 0.035) * R;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + l * Math.cos(d), y + l * Math.sin(d), x + l * 1.7 * Math.cos(d + 0.6), y + l * 1.7 * Math.sin(d + 0.6));
      c.strokeStyle = i % 3 ? 'rgb(5,0,0)' : 'rgb(0,13,0)';
      c.lineWidth = Math.max(0.6, R / 500);
      c.stroke();
    }
    return c.getImageData(0, 0, px, px).data;
  }

  let foldData = null;

  // Beer-Lambert: every layer of paper filters the backlight again, so overlaps get richer, not greyer.
  function paper(color) {
    if (papers.has(color)) return papers.get(color);
    foldData = foldData || foldStar();
    const rgb = [1, 3, 5].map(i => Math.max(0.05, parseInt(color.slice(i, i + 2), 16) / 255));
    const peak = Math.max(...rgb);
    const lut = rgb.map(v => Float32Array.from({ length: 256 }, (_, d) => Math.exp((Math.log(v / peak ** 0.75) * 0.3 - 0.085) * d / 14)));
    const cv = mk(px), c = cv.getContext('2d'), img = c.createImageData(px, px), out = img.data, R = px / 2;
    const tone = Float32Array.from({ length: 1024 }, (_, i) => 255 * (1 - Math.exp(-1.9 * i / 256)));
    for (let y = 0, i = 0; y < px; y++) for (let x = 0; x < px; x++, i += 4) {
      const q = Math.hypot(x - R, y - R) / R;
      if (q > PAPER + 0.01) continue;
      const grain = 0.965 + Math.random() * 0.07;
      const light = (1.35 + 1.9 * Math.exp(-q * q * 5)) * grain * (1 - foldData[i + 2] / 420) * 256;
      const crease = foldData[i + 1] * 0.32;
      for (let k = 0; k < 3; k++) {
        out[i + k] = tone[Math.min(1023, light * lut[k][foldData[i]] | 0)] + crease * (0.45 + rgb[k] * 0.55);
      }
      out[i + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    c.globalCompositeOperation = 'destination-in';
    c.beginPath(); c.arc(R, R, PAPER * R, 0, TAU); c.fill();
    papers.set(color, cv);
    return cv;
  }

  /* ---------- face (rotates) ---------- */

  function wedge(c, R, a0, span) {
    c.beginPath();
    if (span < TAU - 1e-6) c.moveTo(0, 0);
    c.arc(0, 0, R, a0, a0 + span);
    c.closePath();
  }

  function drawPaper(c, R, live) {
    for (const s of live) {
      c.save();
      // Slight overlap: antialiased clip edges would otherwise let the landscape through.
      wedge(c, R, s.a0, Math.min(TAU, s.span + 0.004));
      c.clip();
      c.drawImage(paper(s.color), -R, -R, R * 2, R * 2);
      c.restore();
    }
    if (live.length > 1) for (const s of live) {
      c.save();
      c.rotate(s.a0);
      const lead = (w, style) => { c.fillStyle = style; c.fillRect(0, -w * R / 2, PAPER * R, w * R); };
      lead(0.026, 'rgba(24,8,20,.35)');
      lead(0.016, '#5A3410');
      lead(0.0115, '#E8B04A');
      lead(0.004, '#FFF0BC');
      c.restore();
    }
  }

  const visible = () => segs.filter(s => s.span > 1e-4);

  function renderFace() {
    const c = face.getContext('2d'), R = px / 2;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, px, px);
    c.translate(R, R);
    drawPaper(c, R, visible());
    for (const s of visible()) drawName(c, s, R);
    dirty = false;
    blurDirty = true;
  }

  // Motion blur: averages the paper (names would only smear it grey) with rotated copies of itself, 2^6 samples in 6 steps.
  function renderBlur() {
    const n = blur.width, h = n / 2;
    let a = blur, b = spare;
    const put = (dst, src, rot, alpha) => {
      const c = dst.getContext('2d');
      c.setTransform(1, 0, 0, 1, h, h);
      if (alpha === 1) c.clearRect(-h, -h, n, n);
      c.rotate(rot);
      c.globalAlpha = alpha;
      c.drawImage(src, -h, -h, n, n);
    };
    const first = a.getContext('2d');
    first.setTransform(1, 0, 0, 1, h, h);
    first.globalAlpha = 1;
    first.clearRect(-h, -h, n, n);
    drawPaper(first, h, visible());
    for (let d = 0.13; d > 0.003; d /= 2) {
      put(b, a, -d, 1);
      put(b, a, d, 0.5);
      [a, b] = [b, a];
    }
    [blur, spare] = [a, b];
    blurDirty = false;
  }

  /* ---------- static sprites ---------- */

  function gold(c, x, y) {
    const g = c.createConicGradient(-2.36, x, y);
    // Moon from the upper left, warm bounce from below.
    [[0, '#FFF3C4'], [0.07, '#F6CB6A'], [0.2, '#B97A24'], [0.33, '#7A4714'], [0.46, '#C98A30'], [0.53, '#F0B95A'], [0.62, '#8A5419'], [0.78, '#A86C20'], [0.92, '#F2C15C'], [1, '#FFF3C4']]
      .forEach(([o, col]) => g.addColorStop(o, col));
    return g;
  }

  function radialSprite(size, stops) {
    const cv = mk(size), c = cv.getContext('2d'), g = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    stops.forEach(([o, col]) => g.addColorStop(o, col));
    c.fillStyle = g;
    c.fillRect(0, 0, size, size);
    return cv;
  }

  function starPath(c, n, outer, inner) {
    c.beginPath();
    for (let i = 0; i < n * 2; i++) {
      const q = i % 2 ? inner : outer, a = TOP + i * Math.PI / n;
      c.lineTo(q * Math.cos(a), q * Math.sin(a));
    }
    c.closePath();
  }

  function resize(radius, dpr) {
    const size = Math.max(2, Math.ceil(radius * 2 * Math.min(dpr || 1, 1.5)));
    if (size === px && radius === r) return;
    r = radius; px = size;
    papers = new Map(); letters = new Map(); foldData = null;
    face = mk(px); blur = mk(px / 2); spare = mk(px / 2);
    dirty = true;
    const R = px / 2;
    const ring = (c, rad, w, style) => {
      c.beginPath(); c.arc(R, R, rad * R, 0, TAU);
      c.lineWidth = w * R; c.strokeStyle = style; c.stroke();
    };

    over = mk(px);
    let c = over.getContext('2d');
    c.beginPath(); c.arc(R, R, PAPER * R, 0, TAU);
    let g = c.createRadialGradient(R, R, R * 0.6, R, R, R * PAPER);
    g.addColorStop(0, 'rgba(14,6,34,0)'); g.addColorStop(0.8, 'rgba(14,6,34,.06)'); g.addColorStop(1, 'rgba(14,6,34,.36)');
    c.fillStyle = g; c.fill();
    g = c.createLinearGradient(R * 0.3, R * 0.3, R * 1.7, R * 1.7);
    g.addColorStop(0, 'rgba(210,228,255,.17)'); g.addColorStop(0.38, 'rgba(210,228,255,0)');
    g.addColorStop(0.65, 'rgba(12,6,40,0)'); g.addColorStop(1, 'rgba(12,6,40,.2)');
    c.fillStyle = g; c.fill();
    ring(c, 0.9715, 0.057, '#3A1F0A');
    ring(c, 0.9715, 0.049, gold(c, R, R));
    ring(c, 0.9715, 0.022, 'rgba(70,34,8,.55)');
    ring(c, 0.9835, 0.003, 'rgba(255,244,200,.75)');
    ring(c, 0.9595, 0.003, 'rgba(255,244,200,.55)');
    ring(c, 0.9475, 0.004, 'rgba(255,214,130,.9)');

    // Trails of light for the fast phase.
    streak = mk(px / 2);
    c = streak.getContext('2d');
    c.lineCap = 'butt';
    for (let i = 0; i < 26; i++) {
      const a = i * 2.399, len = 0.5 + (i * 0.37 % 1) * 1.3, rad = 0.34 + (i * 0.618 % 1) * 0.58;
      const tint = `rgba(255,${214 + i % 3 * 14},${150 + i % 4 * 25},`;
      g = c.createConicGradient(a, R / 2, R / 2);
      g.addColorStop(0, tint + '0)'); g.addColorStop(len / TAU * 0.6, tint + '.1)'); g.addColorStop(len / TAU * 0.93, tint + '.42)'); g.addColorStop(len / TAU, tint + '0)');
      c.beginPath();
      c.arc(R / 2, R / 2, rad * R / 2, a, a + len);
      c.strokeStyle = g;
      c.lineWidth = (0.003 + (i % 4) * 0.0025) * R;
      c.stroke();
    }

    glow = radialSprite(256, [[0, 'rgba(255,226,160,1)'], [0.18, 'rgba(255,206,122,.62)'], [0.45, 'rgba(255,176,86,.2)'], [0.75, 'rgba(255,150,70,.05)'], [1, 'rgba(255,140,60,0)']]);

    const pr = R * 0.0185, ps = Math.ceil(pr * 3.2);
    peg = mk(ps);
    c = peg.getContext('2d');
    c.fillStyle = 'rgba(20,8,10,.55)';
    c.beginPath(); c.arc(ps / 2 + pr * 0.25, ps / 2 + pr * 0.35, pr * 1.08, 0, TAU); c.fill();
    g = c.createRadialGradient(ps / 2 - pr * 0.4, ps / 2 - pr * 0.45, 0, ps / 2, ps / 2, pr);
    g.addColorStop(0, '#FFFFF0'); g.addColorStop(0.25, '#FFE9A6'); g.addColorStop(0.62, '#E8B04A'); g.addColorStop(1, '#7A4412');
    c.fillStyle = g;
    c.beginPath(); c.arc(ps / 2, ps / 2, pr, 0, TAU); c.fill();

    // Pointer mount: faceted gold star with a ruby.
    const mr = R * 0.125, ms = Math.ceil(mr * 2.4);
    mount = mk(ms);
    c = mount.getContext('2d');
    c.translate(ms / 2, ms / 2);
    c.save(); c.translate(mr * 0.05, mr * 0.09);
    starPath(c, 8, mr * 1.05, mr * 0.56); c.fillStyle = 'rgba(10,8,30,.45)'; c.fill();
    c.restore();
    for (let i = 0; i < 16; i++) {
      const a = TOP + (i >> 1) * TAU / 8, m = i % 2 ? 1 : -1, tip = (i >> 1) % 2 ? 0.76 : 1;
      const mid = a + m * TAU / 32;
      const lit = clamp(0.5 + 0.5 * Math.cos(mid + m * 1.1 + 2.36));
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(tip * mr * Math.cos(a), tip * mr * Math.sin(a));
      c.lineTo(0.46 * mr * Math.cos(a + m * TAU / 16), 0.46 * mr * Math.sin(a + m * TAU / 16));
      c.closePath();
      c.fillStyle = `rgb(${120 + 135 * lit | 0},${68 + 165 * lit | 0},${18 + 140 * lit ** 1.6 | 0})`;
      c.fill();
      c.strokeStyle = 'rgba(80,40,8,.5)'; c.lineWidth = Math.max(0.5, mr * 0.015); c.stroke();
    }
    c.beginPath(); c.arc(0, 0, mr * 0.27, 0, TAU); c.fillStyle = gold(c, 0, 0); c.fill();
    g = c.createRadialGradient(-mr * 0.07, -mr * 0.08, 0, 0, 0, mr * 0.2);
    g.addColorStop(0, '#FFC9C4'); g.addColorStop(0.25, '#F0425C'); g.addColorStop(1, '#6E0A24');
    c.beginPath(); c.arc(0, 0, mr * 0.2, 0, TAU); c.fillStyle = g; c.fill();
  }

  /* ---------- hub: Herrnhuter star, 26 spikes on a rhombicuboctahedron ---------- */

  const SPIKES = (() => {
    const q = 1 + Math.SQRT2, verts = [], out = [];
    for (const [a, b, c] of [[1, 1, q], [1, q, 1], [q, 1, 1]])
      for (let i = 0; i < 8; i++) verts.push([i & 1 ? a : -a, i & 2 ? b : -b, i & 4 ? c : -c]);
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) {
      const l = Math.hypot(x, y, z);
      if (!l) continue;
      const n = [x / l, y / l, z / l], best = Math.max(...verts.map(v => dot(v, n)));
      const ring = verts.filter(v => dot(v, n) > best - 1e-6);
      const u = ring[0].map((v, i) => v - n[i] * best), w = cross(n, u);
      ring.sort((p, s) => Math.atan2(dot(p, w), dot(p, u)) - Math.atan2(dot(s, w), dot(s, u)));
      const tip = ring.length === 3 ? 6.6 : 7.4;
      out.push({ base: ring.map(v => v.map(k => k / 7.4)), apex: n.map(k => k * tip / 7.4), ruby: ring.length === 3 });
    }
    return out;
  })();

  function drawHub(ctx, size) {
    const cy = Math.cos(hubTurn), sy = Math.sin(hubTurn), cx = Math.cos(0.38), sx = Math.sin(0.38);
    const turn = ([x, y, z]) => {
      const X = x * cy + z * sy, Z = z * cy - x * sy, Y = y * cx - Z * sx, D = y * sx + Z * cx, p = size / (1 - D * 0.16);
      return [X * p, Y * p, D];
    };
    const list = SPIKES.map(s => ({ apex: turn(s.apex), s })).filter(o => o.apex[2] > -0.62).sort((a, b) => a.apex[2] - b.apex[2]);
    ctx.lineWidth = size * 0.006;
    ctx.strokeStyle = 'rgba(150,70,16,.5)';
    ctx.lineJoin = 'round';
    for (const { apex: A, s } of list) {
      const b = s.base.map(turn);
      for (let i = 0; i < b.length; i++) {
        const P = b[i], Q = b[(i + 1) % b.length];
        const area = (Q[0] - P[0]) * (A[1] - P[1]) - (Q[1] - P[1]) * (A[0] - P[0]);
        if (area <= 0) continue;
        // Facets towards the upper left catch the moon, the rest keeps the lamp's warmth.
        const nx = (P[0] + Q[0]) / 2 - A[0] * 0.2, ny = (P[1] + Q[1]) / 2 - A[1] * 0.2;
        const lit = clamp(0.5 - (nx + ny) / (size * 0.42));
        const g = ctx.createLinearGradient((P[0] + Q[0]) / 2, (P[1] + Q[1]) / 2, A[0], A[1]);
        if (s.ruby) {
          g.addColorStop(0, `rgb(255,${150 + 70 * lit | 0},${90 + 70 * lit | 0})`);
          g.addColorStop(1, `rgb(${190 + 50 * lit | 0},${26 + 44 * lit | 0},${44 + 36 * lit | 0})`);
        } else {
          g.addColorStop(0, `rgb(255,${222 + 30 * lit | 0},${140 + 95 * lit | 0})`);
          g.addColorStop(1, `rgb(${236 + 19 * lit | 0},${142 + 92 * lit | 0},${40 + 130 * lit | 0})`);
        }
        ctx.beginPath();
        ctx.moveTo(P[0], P[1]); ctx.lineTo(Q[0], Q[1]); ctx.lineTo(A[0], A[1]);
        ctx.closePath();
        ctx.fillStyle = g;
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  /* ---------- motion ---------- */

  // At low speed every peg holds the wheel back a little. The warp is monotone, so its inverse
  // tells the easing curve where to end for the wheel to stop on the exact target.
  const GRIP = 0.62 * STEP / TAU;
  const grip = a => GRIP * Math.sin(TAU * (a - STEP / 2) / STEP);
  const ungrip = y => { let a = y; for (let i = 0; i < 48; i++) a = y - grip(a); return a; };

  function spinTo(id) {
    if (spin) return spin.promise;
    const s = segs.find(x => x.id === id);
    if (!s || !(s.to > 0)) return Promise.resolve();
    if (morph && !s.share) setShares(1);
    const calm = !!window.REDUCED, margin = Math.min(0.15 * s.span, 0.035);
    const lo = s.a0 + margin, hi = s.a0 + s.span - margin;
    let local = lo + Math.random() * (hi - lo);
    // Do not come to rest with the clapper bent over a peg if the sector has room beside it.
    const off = mod(TOP - local + STEP / 2, STEP) - STEP / 2;
    if (off > TOUCH && off < SLIP) {
      const free = [local + off - SLIP - 0.004, local + off - TOUCH + 0.004].filter(x => x > lo && x < hi);
      free.sort((a, b) => Math.abs(a - local) - Math.abs(b - local));
      if (free.length) local = free[0];
    }
    angle = mod(angle, TAU);
    const turns = calm ? 0 : 5 + Math.floor(Math.random() * 3);
    const target = angle + mod(TOP - local - angle, TAU) + turns * TAU;
    const T = calm ? 1.5 : 6.3 + Math.random() * 0.6;
    const past = calm ? 0 : Math.min(0.024, (local - s.a0) * 0.5);
    const from = ungrip(angle), to = ungrip(target), back = 0.24;
    const tw = 0.5, ta = 0.7, ts = 0.5, td = T - tw - ta - ts, P = 2.1;
    const vmax = calm ? 25 : (to + past - from + back) / (ta / 2 + td / (P + 1));
    const v0 = drift && !calm ? 0.05 : 0;
    const at = t => {
      if (calm) return from + (to - from) * (0.5 - 0.5 * Math.cos(Math.PI * t / T));
      if (t < tw) return from - back * (0.5 - 0.5 * Math.cos(Math.PI * t / tw)) + v0 * t * (1 - t / tw) ** 2;
      t -= tw;
      if (t < ta) return from - back + vmax * (t / 2 - ta / TAU * Math.sin(Math.PI * t / ta));
      t -= ta;
      if (t < td) return to + past - vmax * td / (P + 1) * (1 - t / td) ** (P + 1);
      return to + past * (0.5 + 0.5 * Math.cos(Math.PI * (t - td) / ts));
    };
    spin = { id, t: 0, T, at, target, vmax };
    drift = false;
    win = null;
    return spin.promise = new Promise(done => { spin.done = done; });
  }

  function step(dt) {
    if (morph) {
      morph.t += dt / (window.REDUCED ? 0.5 : 1.2);
      setShares(smooth(0, 1, morph.t));
    }
    const before = angle;
    if (spin) {
      spin.t += dt;
      if (spin.t >= spin.T) {
        angle = spin.target;
        speed = 0;
        win = { id: spin.id, t: 0 };
        const { done } = spin;
        spin = null;
        done();
      } else {
        const a = spin.at(spin.t);
        angle = a + grip(a);
        if (dt > 0) speed = clamp(Math.abs(angle - before) / dt / spin.vmax);
      }
    } else if (drift && !window.REDUCED) angle += 0.05 * dt;
    if (win && (win.t += dt) > 4.2) win = null;

    // Clapper: carried along by the peg that touches it, otherwise a damped spring.
    const move = angle - before, dir = move < 0 ? -1 : 1;
    const passed = Math.abs(Math.floor((angle - SLIP * dir) / STEP) - Math.floor((before - SLIP * dir) / STEP));
    const off = (mod(angle + STEP / 2, STEP) - STEP / 2) * dir;
    if (passed && spin) api.onTick?.(0.35 + 0.65 * Math.sqrt(speed));
    if (passed > 1 || (passed && speed > 0.35)) {
      bend = dir * (window.REDUCED ? 0.035 : 0.03 + 0.032 * Math.random());
      bendV = 0;
    } else if (off > TOUCH && off < SLIP && (bend * dir <= off - TOUCH)) {
      bend = dir * (off - TOUCH);
      bendV = 0;
    } else {
      const n = 4, h = dt / n;
      for (let i = 0; i < n; i++) { bendV += (-3600 * bend - 16 * bendV) * h; bend += bendV * h; }
    }
    hubTurn += dt * (window.REDUCED ? 0.05 : 0.28 + 2.4 * speed);
  }

  /* ---------- drawing ---------- */

  function draw(ctx, cx, cy, radius, dt, t) {
    if (!face) resize(radius, window.devicePixelRatio);
    step(dt);
    if (dirty) renderFace();
    const calm = window.REDUCED, R = radius, breath = calm ? 0.5 : 0.5 + 0.5 * Math.sin(t * 1.15);
    const sprite = (img, x, y, half, alpha) => { ctx.globalAlpha = alpha; ctx.drawImage(img, x - half, y - half, half * 2, half * 2); };
    ctx.save();
    ctx.translate(cx, cy);

    ctx.globalCompositeOperation = 'lighter';
    sprite(glow, 0, 0, R * 1.7, 0.5 + 0.12 * breath + 0.3 * speed);
    ctx.globalCompositeOperation = 'source-over';

    const smear = calm ? 0 : smooth(0.12, 0.45, speed);
    if (smear && blurDirty) renderBlur();
    ctx.save();
    ctx.rotate(angle);
    if (smear < 1) sprite(face, 0, 0, R, 1);
    if (smear) sprite(blur, 0, 0, R, smear);
    if (win) drawWin(ctx, R);
    ctx.restore();

    ctx.globalCompositeOperation = 'lighter';
    if (smear) {
      ctx.save();
      ctx.rotate(angle * 0.83);
      sprite(streak, 0, 0, R, smear * 0.85);
      ctx.restore();
    }
    // Sheen wandering over the paper, drawn towards the mouse.
    const m = window.POINTER || { x: 0, y: 0 }, sway = calm ? 0 : t * 0.31;
    sprite(glow, R * (-0.2 + 0.2 * Math.sin(sway) + 0.18 * m.x), R * (-0.24 + 0.16 * Math.cos(sway * 1.3) + 0.18 * m.y), R * 0.5, 0.2);
    ctx.globalCompositeOperation = 'source-over';
    sprite(over, 0, 0, R, 1);

    const ps = peg.width / px * R;
    for (let i = 0; i < PEGS; i++) {
      const a = angle + i * STEP;
      sprite(peg, R * PEG_R * Math.cos(a), R * PEG_R * Math.sin(a), ps, 1 - 0.55 * smear);
    }

    ctx.globalCompositeOperation = 'lighter';
    sprite(glow, 0, 0, R * (0.5 + 0.03 * breath), 0.3 + 0.12 * breath);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    drawHub(ctx, R * 0.3);
    ctx.globalCompositeOperation = 'lighter';
    sprite(glow, 0, 0, R * 0.26, 0.16 + 0.12 * breath + 0.3 * speed);
    ctx.restore();
  }

  function drawWin(ctx, R) {
    const s = segs.find(x => x.id === win.id);
    if (!s || s.span < 0.002) return;
    const hold = smooth(0, 0.35, win.t) * (1 - smooth(3, 4.2, win.t));
    const pulse = hold * (window.REDUCED ? 0.6 : 0.62 + 0.38 * Math.cos(win.t * 5.2));
    if (s.span < TAU - 0.01) {
      ctx.globalAlpha = 0.62 * hold;
      ctx.fillStyle = '#0A0C2C';
      wedge(ctx, R * PAPER, s.a0 + s.span, TAU - s.span);
      ctx.fill();
    }
    ctx.save();
    wedge(ctx, R * PAPER, s.a0, s.span);
    ctx.clip();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.42 * pulse;
    ctx.drawImage(face, -R, -R, R * 2, R * 2);
    ctx.globalAlpha = 0.55 * pulse;
    ctx.drawImage(glow, -R * 1.15, -R * 1.15, R * 2.3, R * 2.3);
    ctx.restore();
  }

  function drawPointer(ctx, cx, cy, radius, outer, t) {
    if (!mount) return;
    const R = radius, y0 = -outer + 0.03 * R, y1 = -0.95 * R, len = y1 - y0;
    const dx = bend * R * PEG_R, lift = -Math.abs(dx) * 0.18;
    ctx.save();
    ctx.translate(cx, cy);
    const tongue = (w0, w1) => {
      ctx.beginPath();
      ctx.moveTo(-w0, y0);
      ctx.bezierCurveTo(-w0 * 1.25, y0 + len * 0.4, dx * 0.45 - w1 * 1.5, y0 + len * 0.68, dx - w1, y1 + lift - w1);
      ctx.quadraticCurveTo(dx, y1 + lift + w1 * 1.3, dx + w1, y1 + lift - w1);
      ctx.bezierCurveTo(dx * 0.45 + w1 * 1.5, y0 + len * 0.68, w0 * 1.25, y0 + len * 0.4, w0, y0);
      ctx.closePath();
    };
    const w0 = 0.05 * R, w1 = 0.015 * R;
    ctx.save();
    ctx.translate(0.012 * R, 0.02 * R);
    tongue(w0 * 1.1, w1 * 1.3);
    ctx.fillStyle = 'rgba(8,6,28,.5)';
    ctx.fill();
    ctx.restore();
    const g = ctx.createLinearGradient(-w0, 0, w0, 0);
    g.addColorStop(0, '#8A5216'); g.addColorStop(0.3, '#FFEFB8'); g.addColorStop(0.55, '#E8B04A'); g.addColorStop(1, '#74420F');
    tongue(w0, w1);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 0.007 * R;
    ctx.strokeStyle = '#3E2008';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, y0);
    ctx.quadraticCurveTo(0, y0 + len * 0.55, dx * 0.94, y1 + lift - w1 * 2);
    ctx.lineWidth = 0.005 * R;
    ctx.strokeStyle = 'rgba(96,52,12,.7)';
    ctx.stroke();
    ctx.translate(0, y0);
    ctx.rotate(-bend * 1.4);
    const ms = mount.width / px * R;
    ctx.drawImage(mount, -ms, -ms, ms * 2, ms * 2);
    const tw = window.REDUCED ? 0.5 : 0.5 + 0.5 * Math.sin(t * 2.1);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.18 + 0.2 * tw;
    ctx.drawImage(glow, -ms * 1.5, -ms * 1.5, ms * 3, ms * 3);
    ctx.restore();
  }

  // Names measured before the webfont arrived have fallback widths.
  document.fonts?.load(`600 40px 'Grenze Gotisch'`).then(() => { letters = new Map(); segs.forEach(s => { measure(s); if (!morph) s.radial = s.radial1; }); dirty = true; }, () => {});

  const api = {
    resize, draw, drawPointer, setSegments, spinTo, onTick: null,
    get angle() { return angle; },
    get speed() { return speed; },
    get spinning() { return !!spin; },
  };
  return api;
})();
