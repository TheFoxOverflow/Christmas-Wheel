(() => {
  const TAU = Math.PI * 2;
  const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, k) => a + (b - a) * k;
  const smooth = (a, b, v) => { v = clamp((v - a) / (b - a)); return v * v * (3 - 2 * v); };
  const rgba = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const mix = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));
  const rng = s => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

  const table = Float32Array.from({ length: 256 }, ((r) => () => r() * 2 - 1)(rng(77)));
  const noise = x => {
    const i = Math.floor(x), f = x - i, a = table[i & 255];
    return a + (table[(i + 1) & 255] - a) * f * f * (3 - 2 * f);
  };

  const sprite = (w, h, dpr, paint) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w * dpr)); c.height = Math.max(1, Math.ceil(h * dpr));
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    paint(g);
    return c;
  };
  const radial = stops => sprite(128, 128, 1, g => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    stops.forEach(([o, c, a]) => r.addColorStop(o, rgba(c, a)));
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  });
  const WARM = [255, 176, 84];
  const HALO = radial([[0, [255, 206, 128], .62], [.12, [255, 190, 104], .42], [.3, WARM, .2], [.6, [255, 160, 74], .06], [1, [255, 150, 70], 0]]);
  const BLOOM = radial([[0, [255, 236, 180], .9], [.25, [255, 196, 96], .5], [.6, [255, 150, 50], .12], [1, [255, 130, 40], 0]]);
  const PUFF = radial([[0, [214, 224, 244], .5], [.5, [206, 218, 240], .2], [1, [200, 212, 238], 0]]);

  /* ---------- flame: a small per-pixel flame, evaluated row by row ---------- */
  const FW = 76, FH = 112, FBOX = 1.75;               // buffer covers FBOX nominal flame heights
  const flameC = document.createElement('canvas');
  flameC.width = FW; flameC.height = FH;
  const flameG = flameC.getContext('2d', { willReadFrequently: true });
  const flameI = flameG.createImageData(FW, FH), px = flameI.data;
  const PROFILE = Float32Array.from({ length: 129 }, (_, i) => {
    const v = i / 128;
    return Math.pow(v + .035, .52) * Math.pow(1 - v, .86) / .418;
  });
  const HEAT = [];
  for (let i = 0; i < 256; i++) {
    const k = i / 255, a = [255, 104, 16], b = [255, 170, 46], c = [255, 216, 108], d = [255, 248, 214];
    HEAT.push(...(k < .3 ? mix(a, b, k / .3) : k < .62 ? mix(b, c, (k - .3) / .32) : mix(c, d, (k - .62) / .38)));
  }
  function paintFlame(f) {
    px.fill(0);
    const cell = FBOX / FH;
    for (let j = 0; j < FH; j++) {
      const v = (FH - 1 - j) * cell / f.len;
      if (v >= 1) continue;
      const half = PROFILE[v * 128 | 0] * f.wid * (1 + f.act * .3 * v * noise(v * 3.1 - f.t * 7 + f.ph)) / cell;
      if (half < .3) continue;
      const c = FW / 2 + (f.bend * Math.pow(v, 1.55) + f.sway * v * v * noise(v * 1.7 - f.t * 3.4 + f.ph * 3)) / cell;
      const up = smooth(.1, .46, v), dark = 1 - smooth(.06, .4, v), blue = 1 - smooth(.03, .25, v);
      const soft = 1 / (.3 + .4 * v), cool = 1 - .42 * v * v;
      const x1 = Math.min(FW - 1, Math.ceil(c + half));
      for (let x = Math.max(0, Math.floor(c - half)); x <= x1; x++) {
        const d = Math.abs(x + .5 - c) / half;
        if (d >= 1) continue;
        const core = 1 - d * d;
        let a = (1 - d) * soft; a = a >= 1 ? 1 : a * a * (3 - 2 * a);
        const h = Math.min(255, core * (.34 + .82 * up) * cool * 255 | 0) * 3;
        const z = dark * core * core, b = blue * (.35 + .65 * d);
        const o = (j * FW + x) * 4;
        px[o] = lerp(lerp(HEAT[h], 176, z * .75), 58, b);
        px[o + 1] = lerp(lerp(HEAT[h + 1], 84, z * .75), 112, b);
        px[o + 2] = lerp(lerp(HEAT[h + 2], 30, z * .75), 255, b);
        px[o + 3] = 255 * a * (1 - .5 * z) * (1 - .3 * blue) * f.alpha;
      }
    }
    flameG.putImageData(flameI, 0, 0);
  }

  /* ---------- static art ---------- */
  function twig(g, x, y, ang, len, r) {
    const bend = (r() - .5) * .5, pts = [];
    let px = x, py = y;
    for (let i = 0; i <= 26; i++) {
      const a = ang + bend * i / 26;
      pts.push([px, py, a]);
      px += Math.cos(a) * len / 26; py += Math.sin(a) * len / 26;
    }
    g.lineCap = 'round';
    g.strokeStyle = '#4a3524'; g.lineWidth = Math.max(1, len * .03);
    g.beginPath(); pts.forEach(p => g.lineTo(p[0], p[1])); g.stroke();
    [['#0d2b26', 1.12, 1.5], ['#1C4A3A', 1, 1.2], ['#3a7a5c', .86, .8], ['#7fb394', .6, .5]].forEach(([col, k, lw], pass) => {
      g.strokeStyle = col; g.lineWidth = lw * clamp(len / 56, .6, 1.3);
      g.beginPath();
      pts.forEach(([ax, ay, a], i) => {
        const l = len * .24 * k * (1 - .55 * Math.pow(i / 26, 2));
        for (const s of [-1, 1]) {
          if (pass === 3 && r() < .55) continue;
          const q = a + s * (.55 + r() * .4) * (1 - .4 * i / 26), ll = l * (.75 + r() * .4);
          g.moveTo(ax, ay);
          g.quadraticCurveTo(ax + Math.cos(q) * ll * .5, ay + Math.sin(q) * ll * .5, ax + Math.cos(q - s * .22) * ll, ay + Math.sin(q - s * .22) * ll);
        }
      });
      g.stroke();
    });
    g.fillStyle = 'rgba(240,246,255,.92)';
    for (let i = 3; i < 26; i += 1 + r() * 4 | 0) {
      const p = pts[i], q = len * (.025 + r() * .035);
      g.beginPath(); g.ellipse(p[0] + (r() - .5) * len * .12, p[1] - len * .05, q * 1.7, q, p[2], 0, TAU); g.fill();
    }
  }
  function berry(g, x, y, q) {
    const s = g.createRadialGradient(x - q * .35, y - q * .4, q * .1, x, y, q);
    s.addColorStop(0, '#ff8f86'); s.addColorStop(.35, '#d8203a'); s.addColorStop(1, '#6b0820');
    g.fillStyle = 'rgba(30,50,90,.3)'; g.beginPath(); g.ellipse(x + q * .3, y + q * .75, q * 1.05, q * .5, 0, 0, TAU); g.fill();
    g.fillStyle = s; g.beginPath(); g.arc(x, y, q, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(x - q * .35, y - q * .38, q * .2, 0, TAU); g.fill();
    g.fillStyle = '#f4f8ff'; g.beginPath(); g.ellipse(x + q * .1, y - q * .78, q * .62, q * .3, .1, 0, TAU); g.fill();
  }

  function create(canvas, { color = '#E0334F', phase = 0 } = {}) {
    const ctx = canvas.getContext('2d');
    const seed = Math.round(phase * 1000) + 11, ph = phase * 7.3 + 3;
    const C = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
    const lum = (C[0] * .3 + C[1] * .59 + C[2] * .11) / 255;
    const deep = mix(C.map(v => v * .4), [16, 18, 62], .32);
    const wax = mix(C, deep, .26 + lum * .2);
    const pale = mix(C, [236, 240, 255], .42);
    const hot = C.map((v, i) => Math.min(255, v * 1.2 + [74, 36, -18][i]));
    const blaze = mix(hot, [255, 218, 140], .55);

    let w = 0, h = 0, dpr = 1, cw, ry, cx, baseY, stub, band, step, FL, S = {}, rect = null, rectAge = 1;
    let gifts = 0, max = 1, shown = 0, shownV = 0, bandNow = 0, bandV = 0, burn = null;
    let lit = false, flame = 0, flameV = 0, heat = 0, ember = 0, flash = 0, bend = 0, bendV = 0, gustiness = 0;
    let smokeT = 0, smokeAcc = 0, smoke = [], sparks = [], dripWait = 2, lastX = -9999, lastY = -9999, still = false;

    // Drips sit in fixed runs around the rim; those near the front stay short so they never cover the digits.
    const r0 = rng(seed);
    const drips = [-.91, -.7, -.42, .5, .74, .9].map(x => {
      const side = Math.abs(x) > .6;
      return { x: x + (r0() - .5) * .07, wid: side ? .075 + r0() * .06 : .07, len: side ? .12 + Math.pow(r0(), 1.6) * 1.1 : .02 + r0() * .06, max: side ? 1.7 : .12, bead: -1, goal: 0, speed: 0 };
    });

    function digits() {
      if (!w) return;
      const top = max * band + stub, H = top + ry * 2 + 4;
      step = [1, 2, 5, 10].find(k => k * band >= 11) || 10;
      const room = band * step;
      S.digitsH = H;
      S.digits = sprite(cw, H, dpr, g => {
        const y = v => H - ry - 2 - v + ry;           // front of the cylinder at height v above the base
        const ink = rgba(mix(deep, [30, 8, 10], .4), .85);
        const gold = (a, b) => { const q = g.createLinearGradient(0, a, 0, b); q.addColorStop(0, '#fff3c4'); q.addColorStop(.45, '#f3c25c'); q.addColorStop(1, '#c98a28'); return q; };
        g.textAlign = 'center'; g.lineJoin = 'round';
        // One size for all numbers: the font's old-style figures differ in height.
        g.font = "600 100px 'Grenze Gotisch', serif";
        const eight = g.measureText('8'), widest = g.measureText(max > 9 ? '20' : '8').width;
        const f = 100 * Math.min(Math.min(cw * .6, room * .74) / (eight.actualBoundingBoxAscent + eight.actualBoundingBoxDescent), cw * .64 / widest);
        g.font = `600 ${f}px 'Grenze Gotisch', serif`;
        for (let i = step; i <= max; i += step) {
          const m = y(stub + (i - step / 2) * band), b = g.measureText(i), up = b.actualBoundingBoxAscent, dn = b.actualBoundingBoxDescent, by = m + (up - dn) / 2;
          g.strokeStyle = ink; g.lineWidth = Math.max(1.4, f * .05); g.strokeText(i, cw / 2, by + f * .015);
          g.fillStyle = gold(by - up, by + dn); g.fillText(i, cw / 2, by);
          if (room >= 17 && i < max) {
            const q = g.createLinearGradient(0, 0, cw, 0);
            [[0, .15], [.3, .95], [.55, .7], [1, .12]].forEach(([o, a]) => q.addColorStop(o, `rgba(246,204,112,${a})`));
            g.strokeStyle = q; g.lineWidth = Math.max(.8, cw * .016);
            g.beginPath(); g.ellipse(cw / 2, y(stub + i * band) - ry, cw / 2, ry, 0, 0, Math.PI); g.stroke();
          }
        }
      });
      still = false;
    }

    function resize() {
      const w1 = canvas.clientWidth, h1 = canvas.clientHeight, d1 = Math.min(window.devicePixelRatio || 1, 1.5);
      rectAge = 1;
      if (!w1 || !h1) { w = 0; return; }
      if (w1 === w && h1 === h && d1 === dpr) return;
      w = w1; h = h1; dpr = d1;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      cw = Math.min(w * .43, h * .2); ry = cw * .13; cx = w / 2; FL = cw * 1.08;
      baseY = h - cw * .6; stub = cw * .42;
      layout(); bandNow = band; bandV = 0;
      const r = rng(seed), mk = (a, b, f) => sprite(a, b, dpr, f);

      const bodyH = baseY + 10;
      S.bodyH = bodyH;
      S.body = mk(cw, bodyH, g => {
        let q = g.createLinearGradient(0, 0, cw, 0);
        [[0, mix(wax, pale, .45)], [.045, mix(wax, deep, .4)], [.17, mix(wax, pale, .16)], [.25, mix(wax, pale, .42)], [.34, mix(wax, pale, .14)], [.56, mix(wax, deep, .28)], [.82, mix(wax, deep, .78)], [.96, mix(deep, [8, 10, 40], .3)], [1, mix(wax, deep, .5)]].forEach(([o, c]) => q.addColorStop(o, rgba(c)));
        g.fillStyle = q; g.fillRect(0, 0, cw, bodyH);
        for (let i = 0; i < 90; i++) {               // cloudy wax
          const x = r() * cw, y = r() * bodyH, R = cw * (.06 + r() * .24), l = r() < .5;
          q = g.createRadialGradient(x, y, 0, x, y, R);
          q.addColorStop(0, rgba(l ? pale : deep, .1)); q.addColorStop(1, rgba(l ? pale : deep, 0));
          g.fillStyle = q; g.fillRect(x - R, y - R, R * 2, R * 2);
        }
        for (let i = 0; i < 150; i++) { g.fillStyle = rgba(r() < .6 ? pale : deep, .05 + r() * .12); g.fillRect(r() * cw, r() * bodyH, .8, .8 + r() * 1.6); }
        q = g.createLinearGradient(0, bodyH - cw * .7, 0, bodyH);  // sky-blue bounce from the snow
        q.addColorStop(0, 'rgba(176,200,240,0)'); q.addColorStop(1, 'rgba(176,200,240,.24)');
        g.fillStyle = q; g.fillRect(0, 0, cw, bodyH);
      });

      S.glowH = cw * 3.4;
      S.glow = mk(cw, S.glowH, g => {
        const q = g.createLinearGradient(0, 0, 0, S.glowH);
        [[0, mix(blaze, [255, 250, 226], .3), 1], [.06, blaze, 1], [.16, mix(blaze, hot, .7), .95], [.28, hot, .8], [.46, mix(hot, C, .5), .46], [.7, C, .16], [1, C, 0]].forEach(([o, c, a]) => q.addColorStop(o, rgba(c, a)));
        g.fillStyle = q; g.fillRect(0, 0, cw, S.glowH);
        const e = g.createLinearGradient(0, 0, cw, 0);
        [[0, .55], [.14, .84], [.42, 1], [.72, .86], [.94, .52], [1, .7]].forEach(([o, a]) => e.addColorStop(o, `rgba(0,0,0,${a})`));
        g.globalCompositeOperation = 'destination-in'; g.fillStyle = e; g.fillRect(0, 0, cw, S.glowH);
      });

      // Cap: rim, bowl and pool. Drawn once solid, once molten; the two are cross-faded.
      const pad = cw * .16, rimJ = Array.from({ length: 40 }, () => r());
      S.pad = pad; S.capH = ry * 2 + pad * 2;
      const cap = molten => mk(cw + pad * 2, S.capH, g => {
        const X = cw / 2 + pad, Y = ry + pad;
        const ring = (k, lift, j) => {
          g.beginPath();
          for (let i = 0; i <= 80; i++) {
            const a = i / 80 * TAU, n = Math.sin(a * 2 + seed) * .5 + Math.sin(a * 3 + seed * 2.1) * .32 + Math.sin(a * 7 + seed) * .16 + .5;
            const back = Math.pow(Math.max(0, -Math.sin(a)), .8);
            g.lineTo(X + Math.cos(a) * cw / 2 * k * (1 + (j ? rimJ[i % 40] * .006 : 0)), Y + Math.sin(a) * ry * k - lift * n * back * 1.15 + (Math.sin(a) > 0 ? lift * .22 * Math.sin(a) * Math.sin(a * 5 + seed) : 0));
          }
          g.closePath();
        };
        const L = cw * .085;
        let q = g.createLinearGradient(pad, 0, pad + cw, 0);
        if (molten) { q.addColorStop(0, rgba(hot)); q.addColorStop(.4, rgba(mix(blaze, [255, 250, 226], .35))); q.addColorStop(1, rgba(mix(hot, C, .35))); }
        else { q.addColorStop(0, rgba(mix(C, pale, .85))); q.addColorStop(.45, rgba(mix(wax, pale, .5))); q.addColorStop(1, rgba(mix(wax, deep, .4))); }
        ring(1, L, 1); g.fillStyle = q; g.fill();
        g.strokeStyle = rgba(molten ? blaze : pale, molten ? .9 : .5); g.lineWidth = Math.max(.7, cw * .014); g.stroke();
        ring(.86, L * .45); g.save(); g.clip();
        q = g.createLinearGradient(0, Y - ry, 0, Y + ry);
        if (molten) { q.addColorStop(0, rgba(mix(hot, C, .25))); q.addColorStop(.5, rgba(hot)); q.addColorStop(1, rgba(blaze)); }
        else { q.addColorStop(0, rgba(mix(wax, deep, .75))); q.addColorStop(.55, rgba(mix(wax, deep, .3))); q.addColorStop(1, rgba(mix(wax, pale, .22))); }
        g.fillStyle = q; g.fillRect(0, 0, cw + pad * 2, S.capH);
        if (molten) {
          q = g.createRadialGradient(0, 0, 0, 0, 0, 1);
          q.addColorStop(0, 'rgba(255,250,222,.95)'); q.addColorStop(.3, 'rgba(255,226,146,.7)'); q.addColorStop(1, 'rgba(255,190,90,0)');
          g.save(); g.translate(X, Y + ry * .2); g.scale(cw * .4, ry * .85); g.fillStyle = q; g.fillRect(-1, -1, 2, 2); g.restore();
          g.strokeStyle = 'rgba(255,255,244,.85)'; g.lineWidth = Math.max(.8, cw * .018); g.lineCap = 'round';
          g.beginPath(); g.ellipse(X, Y + ry * .08, cw * .33, ry * .56, 0, .5, 1.15); g.stroke();
          g.beginPath(); g.ellipse(X, Y + ry * .08, cw * .35, ry * .6, 0, 3.5, 3.9); g.stroke();
        } else {
          g.fillStyle = 'rgba(8,8,26,.35)'; g.beginPath(); g.ellipse(X, Y, cw * .07, ry * .28, 0, 0, TAU); g.fill();
          g.strokeStyle = rgba(pale, .4); g.lineWidth = 1;
          g.beginPath(); g.ellipse(X, Y + ry * .1, cw * .32, ry * .58, 0, .4, 1.5); g.stroke();
        }
        g.restore();
      });
      S.cap = cap(false); S.capHot = cap(true);

      // Drip: a stretchable run (upper part) ending in a bead (lower part).
      S.dw = cw * .3; S.runH = cw * .4; S.beadH = cw * .26;
      const drip = isHot => mk(S.dw, S.runH + S.beadH, g => {
        const X = S.dw / 2, a = S.dw * .19, b = S.dw * .27, Y = S.runH, E = S.runH + S.beadH - S.dw * .12;
        const shape = () => {
          g.beginPath(); g.moveTo(X, 0);
          g.bezierCurveTo(X - b, 0, X - a * 1.1, Y * .4, X - a, Y);
          g.bezierCurveTo(X - b, Y + S.beadH * .35, X - b, E, X, E);
          g.bezierCurveTo(X + b, E, X + b, Y + S.beadH * .35, X + a, Y);
          g.bezierCurveTo(X + a * 1.1, Y * .4, X + b, 0, X, 0); g.closePath();
        };
        if (!isHot) { g.save(); g.translate(S.dw * .07, S.dw * .06); shape(); g.fillStyle = rgba(deep, .42); g.fill(); g.restore(); }
        const q = g.createLinearGradient(X - b, 0, X + b, 0), P = isHot ? [blaze, hot, mix(hot, C, .5)] : [mix(C, pale, .75), mix(wax, C, .6), mix(wax, deep, .55)];
        q.addColorStop(.05, rgba(P[0])); q.addColorStop(.45, rgba(P[1])); q.addColorStop(1, rgba(P[2]));
        shape(); g.fillStyle = q; g.fill();
        g.strokeStyle = isHot ? 'rgba(255,252,232,.85)' : 'rgba(240,246,255,.55)'; g.lineWidth = S.dw * .06; g.lineCap = 'round';
        g.beginPath(); g.moveTo(X - b * .42, Y + S.beadH * .22); g.quadraticCurveTo(X - b * .62, Y + S.beadH * .45, X - b * .3, E - S.dw * .14); g.stroke();
      });
      S.drip = drip(false); S.dripHot = drip(true);
      S.bead = mk(S.dw, S.beadH, g => {
        const q = g.createRadialGradient(-.15, .1, .05, 0, 0, 1);
        q.addColorStop(0, 'rgba(255,250,226,1)'); q.addColorStop(.35, rgba(blaze, .95)); q.addColorStop(.75, rgba(hot, .8)); q.addColorStop(1, rgba(hot, 0));
        g.translate(S.dw / 2, S.beadH * .5); g.scale(S.dw * .32, S.beadH * .5); g.fillStyle = q; g.beginPath(); g.arc(0, 0, 1, 0, TAU); g.fill();
      });

      // Snow mound (behind the candle) and the snow lip with fir and berries (in front of it).
      S.moundY = baseY - cw * .5; const mh = h - S.moundY, by = baseY - S.moundY;
      const bell = (x, s) => Math.exp(-Math.pow((x - cx) / (w * s), 2));
      const fade = g => {
        g.globalCompositeOperation = 'destination-in';
        let q = g.createLinearGradient(0, by + cw * .16, 0, mh); q.addColorStop(0, '#000'); q.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = q; g.fillRect(0, 0, w, mh);
        q = g.createLinearGradient(0, 0, w, 0); [[0, 0], [.2, 1], [.8, 1], [1, 0]].forEach(([o, a]) => q.addColorStop(o, `rgba(0,0,0,${a})`));
        g.fillStyle = q; g.fillRect(0, 0, w, mh);
      };
      const snowFill = g => {
        const q = g.createLinearGradient(w * .1, by - cw * .3, w * .8, mh);
        q.addColorStop(0, '#f1f6ff'); q.addColorStop(.45, '#dbe6f8'); q.addColorStop(1, '#c3d3ee');
        return q;
      };
      S.back = mk(w, mh, g => {
        g.beginPath(); g.moveTo(0, mh);
        for (let x = 0; x <= w; x += 2) g.lineTo(x, by + cw * .34 - cw * .5 * bell(x - cw * .1, .31) + noise(x * .05 + ph) * cw * .02);
        g.lineTo(w, mh); g.closePath(); g.fillStyle = snowFill(g); g.fill();
        g.globalCompositeOperation = 'source-atop';
        const q = g.createRadialGradient(0, 0, 0, 0, 0, 1);
        q.addColorStop(0, 'rgba(66,92,150,.62)'); q.addColorStop(.5, 'rgba(84,112,170,.32)'); q.addColorStop(1, 'rgba(100,130,190,0)');
        g.save(); g.translate(cx + cw * .42, by + ry * 1.1); g.rotate(.12); g.scale(cw * .95, cw * .24); g.fillStyle = q; g.fillRect(-1, -1, 2, 2); g.restore();
        fade(g);
      });
      const side = seed % 2 ? 1 : -1;
      S.front = mk(w, mh, g => {
        const lip = x => { const u = (x - cx) / (cw * .5); return by + ry * (.62 - .75 * Math.min(1.6, u * u)) + noise(x * .13 + ph * 2) * cw * .03 + Math.pow(Math.max(0, Math.abs(u) - .95), 1.5) * cw * .5; };
        g.save();
        g.beginPath(); g.moveTo(cx - cw * .85, mh);
        for (let x = cx - cw * .85; x <= cx + cw * .85; x += 1.5) g.lineTo(x, lip(x));
        g.lineTo(cx + cw * .85, mh); g.closePath();
        g.fillStyle = snowFill(g); g.fill();
        g.globalCompositeOperation = 'source-atop';
        g.lineWidth = cw * .05; g.strokeStyle = 'rgba(255,255,255,.75)';
        g.beginPath(); for (let x = cx - cw * .85; x <= cx + cw * .85; x += 1.5) g.lineTo(x, lip(x) + cw * .02); g.stroke();
        g.globalCompositeOperation = 'destination-in';
        const q = g.createLinearGradient(cx - cw * .85, 0, cx + cw * .85, 0);
        [[0, 0], [.2, 1], [.8, 1], [1, 0]].forEach(([o, a]) => q.addColorStop(o, `rgba(0,0,0,${a})`));
        g.fillStyle = q; g.fillRect(0, 0, w, mh);
        fade(g);
        g.restore();
        const sh = g.createRadialGradient(0, 0, 0, 0, 0, 1);
        sh.addColorStop(0, 'rgba(58,84,140,.5)'); sh.addColorStop(1, 'rgba(90,120,180,0)');
        g.save(); g.translate(cx - side * cw * .22, by + ry * 1.75); g.scale(cw * .85, cw * .17); g.fillStyle = sh; g.fillRect(-1, -1, 2, 2); g.restore();
        const X = cx - side * cw * .16, Y = by + ry * 1.35;
        const at = side > 0 ? a => Math.PI - a : a => a;
        twig(g, X, Y, at(-.38), cw * .62, r);
        twig(g, X + side * cw * .1, Y + cw * .03, at(Math.PI + .2), cw * .5, r);
        twig(g, X, Y + cw * .02, at(.1), cw * .72, r);
        const b = cw * .062;
        berry(g, X + side * cw * .02, Y - b * .9, b); berry(g, X - side * b * 1.9, Y - b * .1, b * .92); berry(g, X + side * b * .9, Y + b * .75, b * 1.05);
        if (r() < .6) berry(g, X - side * cw * .42, Y + b * .4, b * .8);
      });
      const tint = (src, y, a) => mk(w, mh, g => {
        g.drawImage(src, 0, 0, w, mh);
        g.globalCompositeOperation = 'source-in';
        const q = g.createRadialGradient(0, 0, 0, 0, 0, 1);
        q.addColorStop(0, `rgba(255,196,104,${a})`); q.addColorStop(.45, `rgba(255,204,126,${a * .6})`); q.addColorStop(1, 'rgba(255,214,150,0)');
        g.translate(cx, y); g.scale(w * .5, cw * .85); g.fillStyle = q; g.fillRect(-1, -2, 2, 4);
      });
      S.mh = mh; S.backLit = tint(S.back, by, 1); S.frontLit = tint(S.front, by - ry, .72);
      digits();
    }

    function layout() {
      band = Math.min(cw * 1.2, (baseY - cw * 1.62 - stub) / max);
    }

    function setGifts(n, m) {
      m = Math.max(1, m, n);
      if (n < gifts && lit) burn = { k: 0, from: shown, to: n };
      else if (n !== gifts) burn = null;
      gifts = n;
      if (m !== max) { max = m; if (w) { layout(); digits(); } }
      if (!w) { shown = n; }
      still = false;
    }
    function light() {
      if (lit || !gifts) return;
      lit = true; still = false; smokeT = 0; flash = 1; flameV = 0;
      if (w && !window.REDUCED) for (let i = 0; i < 12; i++) {
        const a = -Math.PI / 2 + (Math.random() - .5) * 2.6, v = cw * (1 + Math.random() * 2);
        sparks.push({ x: 0, y: 0, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: .3 + Math.random() * .4 });
      }
    }
    function extinguish() {
      if (!lit) return;
      lit = false; still = false; ember = 1; smokeT = 2.6;
    }

    function startDrip(speed) {
      const d = drips[Math.random() * drips.length | 0];
      if (d.bead >= 0) return;
      d.bead = 0; d.speed = speed * (.7 + Math.random() * .6); d.goal = Math.min(d.max, d.len + .1 + Math.random() * .5);
    }

    function advance(dt, t) {
      const calm = window.REDUCED;
      const wasTall = shown * bandNow;
      let melt = 0;
      if (burn) {
        burn.k = Math.min(1, burn.k + dt / 1.5);
        const k = burn.k;
        shown = lerp(burn.from, burn.to, k * k * k * (k * (k * 6 - 15) + 10)); shownV = 0;
        melt = Math.sin(Math.PI * Math.pow(k, .8));
        if (Math.random() < dt * 9) startDrip(1.5);
        if (k === 1) { burn = null; if (!gifts) extinguish(); }
      } else {
        shownV += ((gifts - shown) * 170 - shownV * (calm ? 26 : 13)) * dt; shown += shownV * dt;
      }
      bandV += ((band - bandNow) * 170 - bandV * (calm ? 26 : 15)) * dt; bandNow += bandV * dt;
      const sank = (wasTall - shown * bandNow) / cw;
      if (burn) for (const d of drips) d.len = Math.max(.05, d.len - Math.max(0, sank) * .8);

      flameV += (((lit ? 1 : 0) - flame) * (lit ? 90 : 260) - flameV * (lit ? 11 : 34)) * dt;
      flame = Math.max(0, flame + flameV * dt); if (!lit && flame < .02) flame = flameV = 0;
      heat += ((lit ? 1 : 0) - heat) * (1 - Math.exp(-dt * (lit ? 1.3 : .8)));
      ember = lit ? 1 : Math.max(0, ember - dt / 4.5);
      flash = Math.max(0, flash - dt * 2.6);

      if (lit && !calm && (dripWait -= dt) < 0) { startDrip(.16); dripWait = 3 + Math.random() * 6; }
      for (const d of drips) if (d.bead >= 0) {
        d.bead += d.speed * dt * (d.bead < d.len ? 1.6 : clamp((d.goal - d.bead) * 4, .12, 1));
        if (d.bead > d.len) d.len = d.bead;
        if (d.bead >= d.goal || !lit && heat < .3) d.bead = -1;
      }

      // Wind from the cursor: only its movement counts, not its presence.
      const P = window.POINTER, fy = baseY - stub - shown * bandNow - FL * .5;
      let push = 0;
      if (P && rect && P.px > -999 && lastX > -999 && dt > 0 && !calm) {
        const X = rect.left + cx * rect.width / w, Y = rect.top + fy * rect.height / h, R = cw * 1.9;
        const d2 = ((P.px - X) ** 2 + (P.py - Y) ** 2) / (R * R);
        if (d2 < 6) {
          const vx = clamp((P.px - lastX) / dt / cw, -30, 30), vy = clamp((P.py - lastY) / dt / cw, -30, 30), near = Math.exp(-d2);
          push = near * (vx * 2.6 + Math.abs(vy) * .8 * Math.sign(X - P.px || 1));
          gustiness = Math.min(1, gustiness + near * Math.hypot(vx, vy) * dt * .5);
        }
      }
      if (P) { lastX = P.px; lastY = P.py; }
      gustiness *= Math.exp(-dt * 1.7);
      bendV += (push - bend * 120 - bendV * 8) * dt; bend = clamp(bend + bendV * dt, -.55, .55);

      if (smokeT > 0 && flame < .4) {
        smokeT -= dt; smokeAcc += dt * 55;
        for (; smokeAcc >= 1; smokeAcc--) smoke.push({ age: smokeAcc / 55, born: t, k: Math.min(1, smokeT / 1.6) });
      }
      for (const s of smoke) s.age += dt;
      while (smoke.length && smoke[0].age > 2.8) smoke.shift();
      for (const s of sparks) { s.age += dt; s.vy += cw * 7 * dt; s.x += s.vx * dt; s.y += s.vy * dt; }
      sparks = sparks.filter(s => s.age < s.life);

      still = !lit && !flame && !ember && !smoke.length && !sparks.length && heat < .004
        && Math.abs(gifts - shown) + Math.abs(shownV) + Math.abs(band - bandNow) + Math.abs(bandV) < .01;
      return melt;
    }

    function drawDigits(top, bodyH, melt) {
      const sc = bandNow / band, x0 = cx - cw / 2, H = S.digitsH;
      // Texture is anchored at the base; squash above the stub follows the elastic band height.
      const mapY = v => baseY + ry - v * (v > 0 ? sc : 1);
      const texY = v => (H - 2 - v) * dpr;
      const whole = stub + (gifts - gifts % step) * band;            // a number that has lost part of its bands is gone
      const visible = Math.min(burn ? stub + max * band : whole, (stub + shown * bandNow) / sc);
      const meltBand = melt > .01 ? Math.max(0, visible - whole) : 0;   // only what will be gone
      const put = (hi, lo, sx, sw, sag) => {
        const a = mapY(hi), b = mapY(lo) + sag;
        ctx.drawImage(S.digits, sx * dpr, texY(hi), sw * dpr, Math.max(1, texY(lo) - texY(hi)), x0 + sx, a, sw, b - a);
      };
      if (visible <= 0) return;
      put(visible - meltBand, 0, 0, cw, 0);
      if (meltBand) {
        ctx.globalAlpha = 1 - .55 * melt;
        for (let x = 0; x < cw; x += 1.5) put(visible, visible - meltBand, x, Math.min(1.5, cw - x), melt * cw * (.1 + .16 * (1 + noise(x / cw * 9 + ph))));
        ctx.globalAlpha = 1;
      }
    }

    function frame(dt, t) {
      if ((rectAge += dt) > .5) {
        rectAge = 0; rect = canvas.getBoundingClientRect();
        resize();
      }
      if (!w || still) return;
      const melt = advance(dt, t), calm = window.REDUCED ? .12 : 1;
      const bodyH = Math.max(stub * .7, stub + shown * bandNow), top = baseY - bodyH, x0 = cx - cw / 2;

      const restless = clamp(.22 + .55 * Math.max(0, noise(t * .35 + ph)) + gustiness * .9 + melt * .5) * calm;
      const flick = noise(t * 2.1 + ph) * .07 * calm + noise(t * 9.5 + ph * 2) * .15 * restless;
      const glow = Math.min(1.25, flame * (.86 + flick * 1.5 + melt * .25 - Math.abs(bend) * .25)) + flash * .3;
      const tall = 1 - clamp(bodyH / (baseY - cw * 1.62));
      const lean = bend + noise(t * .9 + ph * 4) * .05 * calm;

      const img = (s, x, y, a, b, alpha) => { if (alpha > .004) { ctx.globalAlpha = Math.min(1, alpha); ctx.drawImage(s, x, y, a, b); } };
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
      const fy = top - cw * .02, R = w * .5;
      if (glow > 0) { const q = R * (.94 + flick * .3); img(HALO, cx + lean * cw * .15 - q, Math.max(0, fy - FL * .5 - q), q * 2, q * 2, glow * .95); }
      img(S.back, 0, S.moundY, w, S.mh, 1);
      img(S.backLit, 0, S.moundY, w, S.mh, glow * (.5 + .5 * tall));

      ctx.globalAlpha = 1;
      ctx.drawImage(S.body, 0, (S.bodyH - bodyH - 8) * dpr, cw * dpr, (bodyH + 8) * dpr, x0, top, cw, bodyH + 8);
      const gh = Math.min(S.glowH, bodyH + 8), sub = Math.min(1, glow * .5 + heat * .5);
      if (sub > .004) { ctx.globalAlpha = sub * Math.max(heat, .3); ctx.drawImage(S.glow, 0, 0, cw * dpr, gh * dpr, x0, top, cw, gh); ctx.globalAlpha = 1; }
      drawDigits(top, bodyH, melt);

      for (const d of drips) {
        const len = Math.min(d.len * cw, bodyH - cw * .05), sw = S.dw * d.wid / .13, x = cx + d.x * cw / 2 - sw / 2, y = top + ry * Math.sqrt(Math.max(0, 1 - d.x * d.x)) - cw * .03;
        const bh = S.beadH * Math.min(1, d.wid / .13), run = Math.max(1, len + cw * .03);
        const part = (s, a) => {
          if (a < .004) return;
          ctx.globalAlpha = a;
          ctx.drawImage(s, 0, 0, s.width, S.runH * dpr, x, y, sw, run);
          ctx.drawImage(s, 0, S.runH * dpr, s.width, S.beadH * dpr, x, y + run, sw, bh);
        };
        part(S.drip, 1);
        part(S.dripHot, sub * heat * clamp(1.05 - d.len * .55, .12, 1));
        if (d.bead >= 0) { ctx.globalAlpha = Math.min(1, heat + .2); const p = Math.min(d.bead * cw, len); ctx.drawImage(S.bead, x, y + p, sw, bh); }
      }

      const cs = 1 + melt * .18, capY = top - ry - S.pad;
      img(S.cap, x0 - S.pad, capY, cw + S.pad * 2, S.capH, 1);
      img(S.capHot, x0 - S.pad, top - (ry + S.pad) * cs, cw + S.pad * 2, S.capH * cs, sub * Math.min(1, heat * 1.6));
      img(S.front, 0, S.moundY, w, S.mh, 1);
      img(S.frontLit, 0, S.moundY, w, S.mh, glow * (.45 + .55 * tall));
      ctx.globalAlpha = 1;

      // Wick
      const wl = cw * .17, wx = cx + cw * .035, wy = top - wl * .92;
      ctx.lineCap = 'round'; ctx.strokeStyle = '#1a1216'; ctx.lineWidth = Math.max(1.3, cw * .038);
      ctx.beginPath(); ctx.moveTo(cx, top + ry * .15); ctx.quadraticCurveTo(cx - cw * .015, top - wl * .5, wx, wy); ctx.stroke();
      if (ember > 0) {
        const e = ember * (lit ? 1 : .75 + .25 * noise(t * 5));
        ctx.strokeStyle = `rgba(255,${100 + 90 * e | 0},50,${e})`; ctx.lineWidth *= .8;
        ctx.beginPath(); ctx.moveTo(wx - cw * .008, wy + wl * .16); ctx.lineTo(wx, wy); ctx.stroke();
        if (!lit) { const q = cw * .16 * e; img(BLOOM, wx - q, wy - q, q * 2, q * 2, e); }
      }

      if (flame > .01) {
        const f = Math.min(flame, 1.3);
        paintFlame({
          len: Math.min(FBOX * .97, (.34 + .66 * f) * (1 + flick * 1.1 + melt * .34 + flash * .15) * (1 - Math.min(.3, bend * bend * .9)) * (f < .3 ? f / .3 : 1)),
          wid: .168 * (.4 + .6 * f) * (1 - flick * .5 + melt * .12), bend: lean, sway: .05 * calm + .24 * restless,
          act: restless, t, ph, alpha: Math.min(1, f * 1.6)
        });
        const bw = FL * FBOX * FW / FH, bh = FL * FBOX, by = top - cw * .015;
        const q = FL * (.62 + flick * .3);
        img(BLOOM, cx + lean * FL * .3 - q * .8, by - FL * .5 - q, q * 1.6, q * 2, f * .5);
        img(flameC, cx - bw / 2, by - bh, bw, bh, 1);
        // the lit wick shows faintly through the dark zone
        ctx.globalAlpha = .55; ctx.strokeStyle = '#2a120c'; ctx.lineWidth = Math.max(1, cw * .028);
        ctx.beginPath(); ctx.moveTo(cx, top); ctx.quadraticCurveTo(cx - cw * .015, top - wl * .5, wx, wy); ctx.stroke();
        ctx.globalAlpha = 1; ctx.fillStyle = '#ff9a4a'; ctx.beginPath(); ctx.arc(wx, wy, cw * .017, 0, TAU); ctx.fill();
      }
      if (flash > 0) { const q = cw * (.3 + .5 * (1 - flash)); img(BLOOM, wx - q, wy - q, q * 2, q * 2, flash); }
      ctx.fillStyle = '#ffd98c';
      for (const s of sparks) { ctx.globalAlpha = 1 - s.age / s.life; ctx.beginPath(); ctx.arc(wx + s.x, wy + s.y, cw * .016, 0, TAU); ctx.fill(); }

      for (const s of smoke) {                          // two strands that wind around each other
        const a = s.age, y = wy - cw * (a * 1.05 - a * a * .1);
        const alpha = s.k * smooth(0, .12, a) * Math.pow(1 - a / 2.8, 1.4) * smooth(2, cw * .7, y);
        if (alpha < .01) continue;
        const wob = Math.min(1, a * .9), size = cw * (.035 + a * .085);
        for (const side of [-1, 1]) {
          const x = wx + cw * calm * wob * (noise(s.born * 2 + a * .5 + ph) * .3 + side * (.03 + a * .075) * Math.sin(s.born * 4.6 + a * .8));
          ctx.globalAlpha = alpha * .52; ctx.drawImage(PUFF, x - size, y - size, size * 2, size * 2);
        }
      }
      ctx.globalAlpha = 1;
    }

    document.fonts.load("600 20px 'Grenze Gotisch'").then(digits, () => {});
    resize();
    return { resize, frame, setGifts, light, extinguish };
  }

  window.Candles = { create };
})();
