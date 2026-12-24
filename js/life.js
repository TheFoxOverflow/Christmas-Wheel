window.Life = (() => {
  const { sin, cos, min, max, abs, PI, atan2, hypot, exp, acos, random } = Math, TAU = PI * 2;
  const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, u) => a + (b - a) * u;
  const ease = u => (u = clamp(u), u * u * (3 - 2 * u));
  const damp = (a, b, k, dt) => a + (b - a) * (1 - exp(-k * dt));
  const rnd = (a, b) => a + random() * (b - a);
  // eased keyframes: [t0, v0, t1, v1, ...]
  const kf = (t, k) => {
    for (let i = 2; i < k.length; i += 2) if (t < k[i]) return lerp(k[i - 1], k[i + 1], ease((t - k[i - 2]) / (k[i] - k[i - 2])));
    return k[k.length - 1];
  };

  let W = 0, H = 0, DPR = 1, phone = false, cheerT = 99, frame = 0, lastDt = 0, fresh = 1;
  const ground = x => H * (0.725 + 0.012 * sin(x / W * 5.2 + 0.6));
  // Candles per side of the wheel (set by the page), spread evenly over the room beside it.
  let sides = [2, 2];
  const room = () => H > W ? W / 2 : (W - min(.8 * H, .52 * W)) / 2;   // portrait: wheel above, candles across the full width
  // First free gap from the edge: x = its centre, g = distance between the candles around it.
  const gap = k => k < 2 ? { x: room() / 4 - 10, g: room() / 2 + 20 } : { x: room() / k, g: room() / k };
  const track = x => H * (0.665 + 0.008 * sin(x / W * 4));

  /* ---------- drawing helpers ---------- */
  const mk = (w, h, s, fn) => {
    const c = document.createElement('canvas');
    c.width = Math.ceil(w * s); c.height = Math.ceil(h * s);
    const g = c.getContext('2d'); g.scale(s, s); fn(g);
    return { c, w: c.width / s, h: c.height / s };
  };
  const put = (g, s, ox, oy) => g.drawImage(s.c, -ox, -oy, s.w, s.h);
  const lin = (g, x0, y0, x1, y1, ...st) => {
    const r = g.createLinearGradient(x0, y0, x1, y1);
    for (let i = 0; i < st.length; i += 2) r.addColorStop(st[i], st[i + 1]);
    return r;
  };
  const rad = (g, x0, y0, r0, x1, y1, r1, ...st) => {
    const r = g.createRadialGradient(x0, y0, r0, x1, y1, r1);
    for (let i = 0; i < st.length; i += 2) r.addColorStop(st[i], st[i + 1]);
    return r;
  };
  const rr = (g, x, y, w, h, r, f) => { g.fillStyle = f; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
  const dot = (g, x, y, r, f, ry = r, a = 0) => { g.fillStyle = f; g.beginPath(); g.ellipse(x, y, r, ry, a, 0, TAU); g.fill(); };
  const line = (g, w, col, ...p) => {
    g.lineWidth = w; g.strokeStyle = col; g.beginPath(); g.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    g.stroke();
  };
  // adds a tapered capsule to the current path
  const taper = (g, x1, y1, r1, x2, y2, r2) => {
    const a = atan2(y2 - y1, x2 - x1), q = PI / 2;
    g.moveTo(x1 + cos(a + q) * r1, y1 + sin(a + q) * r1);
    g.arc(x1, y1, r1, a + q, a + 3 * q); g.arc(x2, y2, r2, a - q, a + q); g.closePath();
  };
  // two-bone IK: [kneeX, kneeY, footX, footY]
  const ik = (x1, y1, x2, y2, l1, l2, s) => {
    const a = atan2(y2 - y1, x2 - x1), d = clamp(hypot(x2 - x1, y2 - y1), abs(l1 - l2) + 1e-3, (l1 + l2) * 0.999);
    const b = a + s * acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
    return [x1 + cos(b) * l1, y1 + sin(b) * l1, x1 + cos(a) * d, y1 + sin(a) * d];
  };
  const seeded = s => () => (s = (s * 16807) % 2147483647) / 2147483647;

  /* A stage is a small offscreen the character is drawn into, so that real rim light
     (silhouette minus shifted silhouette) and a cast shadow can be derived from it. */
  const makeStage = (w, h, ox, oy, S, rim) => {
    const k = S * DPR, cv = (a, b) => { const c = document.createElement('canvas'); c.width = Math.ceil(a); c.height = Math.ceil(b); return c.getContext('2d'); };
    const pw = Math.ceil(w * k), ph = Math.ceil(h * k);
    return { a: cv(pw, ph), b: cv(pw * 2, ph), c: cv(pw / 4, ph / 4), pw, ph, k, ox: ox * k, oy: oy * k, rim: max(1, rim * k) };
  };
  const begin = s => {
    const g = s.a; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, s.pw, s.ph);
    g.setTransform(s.k, 0, 0, s.k, s.ox, s.oy); g.lineCap = g.lineJoin = 'round';
    return g;
  };
  const COOL = 'rgba(214,230,255,.85)', WARM = 'rgba(255,176,98,.8)';
  // warm: +1 village light from the right, -1 from the left. below: px of ground above the stage origin (cuts what is under the snow)
  // stale: the stage was not redrawn this frame, reuse the composited layers
  const show = (ctx, s, x, y, warm, below = -1e9, shadow = 0.3, stale = false) => {
    const { b, c, pw, ph, rim: o } = s, A = s.a.canvas, d = 1 / DPR;
    const cut = clamp(s.oy - below * DPR, 1, ph);
    if (shadow) {
      if (!stale) {
        c.globalCompositeOperation = 'copy'; c.drawImage(A, 0, 0, c.canvas.width, c.canvas.height);
        c.globalCompositeOperation = 'source-atop'; c.fillStyle = '#27407F'; c.fillRect(0, 0, pw, ph);
      }
      ctx.save(); ctx.translate(x, y); ctx.transform(1, 0, -0.42, phone ? -0.12 : -0.26, 0, 0); ctx.globalAlpha = shadow;
      ctx.drawImage(c.canvas, 0, 0, c.canvas.width, cut / 4, -s.ox * d, -s.oy * d, pw * d, cut * d);
      ctx.restore();
    }
    if (!stale) {
      b.globalCompositeOperation = 'source-over'; b.clearRect(0, 0, pw * 2, ph);
      b.drawImage(A, 0, 0); b.drawImage(A, pw, 0);
      b.globalCompositeOperation = 'destination-out'; b.drawImage(A, o, o * 1.1); b.drawImage(A, pw - warm * o, o * 0.4);
      b.globalCompositeOperation = 'source-atop';
      b.fillStyle = COOL; b.fillRect(0, 0, pw, ph); b.fillStyle = WARM; b.fillRect(pw, 0, pw, ph);
    }
    const X = x - s.ox * d, Y = y - s.oy * d;
    ctx.drawImage(A, 0, 0, pw, cut, X, Y, pw * d, cut * d);
    ctx.drawImage(b.canvas, 0, 0, pw, cut, X, Y, pw * d, cut * d);
    ctx.drawImage(b.canvas, pw, 0, pw, cut, X, Y, pw * d, cut * d);
  };

  /* ---------- shared sprites and particles ---------- */
  let glow, blob, puffs, steam = [], flakes = [];
  const buildShared = () => {
    if (glow) return;
    glow = mk(1, 1, 96, g => { g.fillStyle = rad(g, .5, .5, 0, .5, .5, .5, 0, 'rgba(255,205,125,.9)', .25, 'rgba(255,175,85,.38)', 1, 'rgba(255,140,60,0)'); g.fillRect(0, 0, 1, 1); });
    blob = mk(1, 1, 64, g => { g.fillStyle = rad(g, .5, .5, 0, .5, .5, .5, 0, 'rgba(34,56,118,.75)', .5, 'rgba(34,56,118,.32)', 1, 'rgba(34,56,118,0)'); g.fillRect(0, 0, 1, 1); });
    puffs = [3, 11, 29].map(seed => mk(1, 1, 96, g => {
      const R = seeded(seed);
      for (let i = 0; i < 26; i++) {
        const a = R() * TAU, q = R() * .27, r = .1 + R() * .12, x = .5 + cos(a) * q, y = .5 + sin(a) * q;
        const m = clamp((x + y - .55) / .9), col = `${lerp(246, 138, m) | 0},${lerp(249, 160, m) | 0},${lerp(255, 214, m) | 0}`;
        g.fillStyle = rad(g, x - r * .25, y - r * .3, 0, x, y, r, 0, `rgba(${col},.5)`, .55, `rgba(${col},.26)`, 1, `rgba(${col},0)`);
        g.fillRect(x - r, y - r, 2 * r, 2 * r);
      }
    }));
  };
  const puff = (x, y, vx, vy, r, r1, life, a) => { if (steam.length < 130) steam.push({ x, y, vx, vy, r, r1, life, a, t: 0, rot: rnd(-.6, .6), s: puffs[random() * 3 | 0] }); };
  const drawSteam = (ctx, dt) => {
    steam = steam.filter(p => (p.t += dt) < p.life);
    const drag = exp(-1.9 * dt);
    for (const p of steam) {
      p.vx = p.vx * drag + H * .0012 * (1 - drag); p.vy = p.vy * drag - H * .008 * (1 - drag);
      p.x += p.vx * dt; p.y += p.vy * dt;
      const u = p.t / p.life, r = lerp(p.r, p.r1, 1 - (1 - u) ** 2.4), c = cos(p.rot + u) * r, s = sin(p.rot + u) * r;
      ctx.save(); ctx.globalAlpha = p.a * min(1, p.t * 9) * (1 - u) ** 1.5;
      ctx.transform(c * 2, s * 2, -s * 2, c * 2, p.x, p.y);
      ctx.drawImage(p.s.c, -.5, -.5, 1, 1); ctx.restore();
    }
  };
  const spray = (x, y, n, sp, spread = 1, dir = 0) => {
    for (let i = 0; i < n && flakes.length < 160; i++) {
      const a = -PI / 2 + dir + rnd(-1, 1) * spread, v = sp * rnd(.35, 1);
      flakes.push({ x: x + rnd(-1, 1) * sp * .03, y, vx: cos(a) * v, vy: sin(a) * v, r: rnd(.0007, .0024) * H, t: rnd(.5, 1.1) });
    }
  };
  const drawFlakes = (ctx, dt) => {
    flakes = flakes.filter(f => (f.t -= dt) > 0 && f.y < ground(f.x) + H * .04);
    if (!flakes.length) return;
    ctx.fillStyle = 'rgba(244,249,255,.95)'; ctx.beginPath();
    for (const f of flakes) {
      f.vy += H * .9 * dt; f.x += f.vx * dt; f.y += f.vy * dt;
      const r = f.r * min(1, f.t * 4); ctx.moveTo(f.x + r, f.y); ctx.arc(f.x, f.y, r, 0, TAU);
    }
    ctx.fill();
  };

  /* ---------- train (unit U = height, y = 0 at the rail) ---------- */
  const T = { on: false, wait: 2.5, x: 0, dir: 1, roll: 0, chuff: 0, whistle: 0 };
  let U = 30, car = {}, wheel, small, beam;
  const CARS = [['loco', 2.3], ['tender', 1.15], ['red', 2.3], ['green', 2.3], ['flat', 2]];
  let trainLen = 0;
  for (const c of CARS) { c[2] = trainLen + c[1] / 2; trainLen += c[1] + .1; }

  const snowCap = (g, x0, x1, y, d) => {
    g.fillStyle = lin(g, 0, y - d, 0, y + d * .7, 0, '#F5F9FF', 1, '#A9BFE6'); g.beginPath(); g.moveTo(x0, y + d * .3);
    g.bezierCurveTo(x0, y - d * .9, x0 + .1, y - d, x0 + .2, y - d); g.lineTo(x1 - .2, y - d);
    g.bezierCurveTo(x1 - .1, y - d, x1, y - d * .9, x1, y + d * .3);
    for (let n = Math.round((x1 - x0) / .16), i = n - 1; i >= 0; i--) {
      const a = lerp(x0, x1, i / n), b = lerp(x0, x1, (i + 1) / n);
      g.quadraticCurveTo((a + b) / 2, y + d * (i % 3 ? .75 : 1.3), a, y + d * .2);
    }
    g.fill();
  };
  const garland = (g, x0, x1, y, n) => {
    const R = seeded(n * 7 + 3), cols = ['#FF5468', '#FFC04D', '#43E0A0', '#8FA8FF'], st = (x1 - x0) / n;
    const at = x => y + .055 * sin(((x - x0) / st % 1) * PI);
    for (let x = x0; x < x1; x += .02) line(g, .018, R() < .5 ? '#1F5A45' : '#2F7A5B', x, at(x), x + R() * .06 - .03, at(x) + R() * .07 - .035);
    for (let i = 0, x = x0 + .04; x < x1; x += st / 3, i++) {
      g.globalAlpha = .45; dot(g, x, at(x) + .015, .05, cols[i % 4]); g.globalAlpha = 1; dot(g, x, at(x) + .015, .02, '#FFF6DC');
    }
  };
  const buildTrain = () => {
    U = H * .035; const s = U * DPR * 1.5, car_ = (len, fn) => mk(len + .3, 1.3, s, g => { g.translate(len / 2 + .15, 1.2); g.lineCap = g.lineJoin = 'round'; fn(g); });
    const spoked = (r, n, w) => mk(2 * r + .04, 2 * r + .04, s, g => {
      g.translate(r + .02, r + .02); g.lineCap = 'round';
      for (let i = 0; i < n; i++) line(g, w, '#C8283C', 0, 0, cos(i / n * TAU) * r * .85, sin(i / n * TAU) * r * .85);
      g.lineWidth = r * .2; g.strokeStyle = '#D8354A'; g.beginPath(); g.arc(0, 0, r * .83, 0, TAU); g.stroke();
      g.lineWidth = r * .13; g.strokeStyle = '#B9C6E6'; g.beginPath(); g.arc(0, 0, r * .95, 0, TAU); g.stroke();
      dot(g, 0, 0, r * .24, '#E0C070');
      if (n > 8) { g.fillStyle = '#A81F33'; g.beginPath(); g.arc(0, 0, r * .75, PI * .72, PI * 1.28); g.fill(); }
    });
    wheel = spoked(.21, 12, .016); small = spoked(.105, 6, .02);
    beam = mk(4, 1.4, s / 2, g => {
            g.fillStyle = rad(g, 0, .7, 0, 0, .7, 4, 0, 'rgba(255,226,160,.16)', .35, 'rgba(255,205,130,.05)', .95, 'rgba(255,190,110,0)');
      for (let i = 1; i <= 8; i++) { g.beginPath(); g.moveTo(0, .7 - .01 * i); g.lineTo(4, .7 - .085 * i); g.lineTo(4, .7 + .085 * i); g.lineTo(0, .7 + .01 * i); g.fill(); }
    });
    car.loco = car_(2.3, g => {
      rr(g, -1.08, -.37, 2.18, .09, .02, '#9C2132'); rr(g, -1.08, -.37, 2.18, .025, .01, '#E05A62');
      const boiler = lin(g, 0, -.78, 0, -.36, 0, '#5D74B4', .14, '#A9BDEB', .27, '#33447C', .7, '#121A3C', .93, '#0E1330', 1, '#7A4430');
      rr(g, -.42, -.77, 1.16, .4, .03, boiler); rr(g, .68, -.79, .36, .43, .03, lin(g, 0, -.79, 0, -.36, 0, '#4B5F9C', .14, '#8397CC', .28, '#222C55', 1, '#0B1028'));
      g.fillStyle = '#2A3664'; g.beginPath(); g.ellipse(1.04, -.575, .05, .2, 0, -PI / 2, PI / 2); g.fill();
      for (const x of [-.16, .16, .48, .69]) line(g, .018, '#D9AE55', x, -.765, x, -.38);
      // chimney, domes
      g.fillStyle = lin(g, .74, 0, .96, 0, 0, '#7E94CC', .3, '#2B3868', 1, '#0C1230');
      g.beginPath(); g.moveTo(.79, -.78); g.lineTo(.77, -1.02); g.lineTo(.93, -1.02); g.lineTo(.91, -.78); g.fill(); rr(g, .745, -1.07, .21, .06, .02, '#D9AE55');
      const dome = lin(g, 0, -.98, 0, -.76, 0, '#FFE7A8', .5, '#D39E3E', 1, '#7A5320');
      g.fillStyle = dome; g.beginPath(); g.roundRect(.22, -.94, .2, .19, [.1, .1, .01, .01]); g.fill();
      rr(g, -.1, -.88, .13, .13, [.06, .06, .01, .01], '#2B3868'); line(g, .02, '#E9C678', .06, -.77, .06, -.92);
      // cab
      rr(g, -1.04, -1, .63, .66, .03, lin(g, 0, -1, 0, -.34, 0, '#3A4C86', .4, '#1D2750', 1, '#10173A'));
      rr(g, -.93, -.88, .38, .27, .04, lin(g, 0, -.88, 0, -.6, 0, '#FFE9B0', 1, '#FF9C3F'));
      g.fillStyle = '#3B2230'; g.beginPath(); g.arc(-.72, -.73, .055, 0, TAU); g.rect(-.8, -.68, .16, .07); g.rect(-.785, -.8, .13, .035); g.rect(-.68, -.775, .07, .018); g.fill();
      g.strokeStyle = '#D9AE55'; g.lineWidth = .016; g.beginPath(); g.roundRect(-.93, -.88, .38, .27, .04); g.stroke(); g.strokeRect(-1, -.54, .55, .15);
      rr(g, -1.12, -1.06, .8, .07, .03, '#1A2348'); snowCap(g, -1.12, -.32, -1.07, .055);
      snowCap(g, .25, .4, -.93, .025);
      garland(g, -.4, .7, -.66, 4);
      rr(g, .56, -.36, .4, .18, .03, lin(g, 0, -.36, 0, -.18, 0, '#6C82BC', .3, '#222C55', 1, '#0E1430')); line(g, .015, '#D9AE55', .62, -.35, .62, -.19); line(g, .015, '#D9AE55', .9, -.35, .9, -.19);
      rr(g, 1.06, -.39, .06, .16, .01, '#C8283C'); rr(g, 1.12, -.34, .07, .05, .01, '#B9C6E6');
      rr(g, .98, -.93, .1, .13, .02, '#D9AE55'); dot(g, 1.08, -.865, .045, '#FFF7DA', .055);
    });
    car.tender = car_(1.15, g => {
      rr(g, -.56, -.33, 1.12, .07, .02, '#9C2132');
      g.fillStyle = '#0D1230'; g.beginPath(); g.moveTo(-.5, -.68); const R = seeded(5);
      for (let x = -.5; x <= .5; x += .08) g.lineTo(x, -.76 - R() * .09); g.lineTo(.5, -.68); g.fill();
      for (let i = 0; i < 9; i++) dot(g, -.42 + i * .1, -.76 - R() * .04, .022, '#DDE8FF', .012);
      rr(g, -.55, -.72, 1.1, .4, .03, lin(g, 0, -.72, 0, -.32, 0, '#6E84BE', .12, '#34457C', .5, '#1A2348', 1, '#10173A'));
      g.strokeStyle = '#D9AE55'; g.lineWidth = .016; g.strokeRect(-.48, -.64, .96, .24); garland(g, -.5, .5, -.71, 3);
    });
    const coach = (hi, mid, lo) => g => {
      rr(g, -1.12, -.28, 2.24, .07, .02, '#161C38'); rr(g, -.5, -.22, 1, .08, .02, '#0E1329');
      rr(g, -1.12, -.86, 2.24, .6, .04, lin(g, 0, -.86, 0, -.26, 0, hi, .3, mid, 1, lo));
      rr(g, -1.12, -.52, 2.24, .022, 0, '#E3B95E'); rr(g, -1.12, -.8, 2.24, .016, 0, '#E3B95E');
      const R = seeded(mid.charCodeAt(2) + 9);
      for (let i = 0; i < 7; i++) {
        const x = -1.01 + i * .295;
        g.fillStyle = rad(g, x + .12, -.65, 0, x + .12, -.65, .26, 0, 'rgba(255,190,95,.75)', 1, 'rgba(255,170,80,0)'); g.fillRect(x - .16, -.92, .56, .56);
        rr(g, x, -.76, .235, .21, .035, lin(g, 0, -.76, 0, -.55, 0, '#FFF1C2', .6, '#FFC463', 1, '#F58F35'));
        if (R() < .75) { const px = x + .07 + R() * .1; g.fillStyle = '#6A3430'; g.beginPath(); g.arc(px, -.64, .035, 0, TAU); g.moveTo(px - .06, -.555); g.ellipse(px, -.555, .06, .055, 0, PI, TAU); g.fill(); }
        line(g, .012, '#7A4A2A', x + .118, -.76, x + .118, -.55);
      }
      for (let i = 0; i < 6; i++) rr(g, -.95 + i * .33, -.45, .25, .13, .02, 'rgba(255,220,160,.1)');
      rr(g, -1.17, -.93, 2.34, .09, .045, '#1A2146'); snowCap(g, -1.17, 1.17, -.94, .065);
      garland(g, -1.1, 1.1, -.86, 7);
    };
    car.red = car_(2.3, coach('#D8465A', '#A32237', '#5A1530')); car.green = car_(2.3, coach('#3C9A78', '#1D6650', '#123A40'));
    car.flat = car_(2, g => {
      rr(g, -1, -.3, 2, .08, .02, lin(g, 0, -.3, 0, -.22, 0, '#B98556', 1, '#4B2F2E'));
      const box = (x, y, w, h, c, d, rib) => {
        rr(g, x, y - h, w, h, .015, lin(g, x, 0, x + w, 0, 0, c, 1, d)); rr(g, x - .015, y - h, w + .03, .055, .01, c);
        g.fillStyle = 'rgba(255,255,255,.28)'; g.fillRect(x, y - h, w, .018);
        g.fillStyle = rib; g.fillRect(x + w * .42, y - h, w * .16, h);
        g.lineWidth = .025; g.strokeStyle = rib; g.beginPath(); g.ellipse(x + w * .5 - .05, y - h - .03, .05, .028, .5, 0, TAU); g.ellipse(x + w * .5 + .05, y - h - .03, .05, .028, -.5, 0, TAU); g.stroke();
      };
      box(-.93, -.3, .36, .3, '#E0334F', '#8A1A3A', '#FFD98A'); box(-.52, -.3, .42, .36, '#6C8CFF', '#3A4DA8', '#F4F7FF'); box(-.06, -.3, .32, .27, '#F5A02C', '#A85A1E', '#C8283C');
      box(-.8, -.65, .28, .2, '#1FAE7A', '#0F6250', '#FFE3A0'); box(-.3, -.71, .24, .18, '#E0334F', '#8A1A3A', '#F4F7FF');
      rr(g, .56, -.4, .08, .1, 0, '#6A4030');
      for (let i = 0; i < 3; i++) {
        const y = -.38 - i * .19, w = .28 - i * .07;
        g.fillStyle = lin(g, .6 - w, 0, .6 + w, 0, 0, '#3F9270', 1, '#123F38'); g.beginPath(); g.moveTo(.6, y - .3); g.quadraticCurveTo(.6 - w * .4, y - .1, .6 - w, y); g.quadraticCurveTo(.6, y + .06, .6 + w, y); g.quadraticCurveTo(.6 + w * .4, y - .1, .6, y - .3); g.fill();
        line(g, .03, '#E9F2FF', .6 - w * .9, y - .015, .6 - w * .45, y - .1);
        for (let k = -1; k < 2; k++) { g.globalAlpha = .4; dot(g, .6 + k * w * .55, y - .02, .05, '#FFC46B'); g.globalAlpha = 1; dot(g, .6 + k * w * .55, y - .02, .02, '#FFF3CE'); }
      }
      dot(g, .6, -1.07, .045, '#FFE08A'); rr(g, -1.02, -.36, .05, .07, .01, '#5A1530'); dot(g, -1.02, -.33, .035, '#FF4A4A');
    });
  };
  const drawTrain = (ctx, dt, t) => {
    const still = window.REDUCED;
    if (!T.on) {
      if ((T.wait -= dt) > 0) return;
      T.on = true; T.dir = random() < .5 ? 1 : -1; T.x = T.dir > 0 ? -1.4 * U : W + 1.4 * U; T.wait = 30;
      if (still) { T.dir = 1; T.x = phone ? W * .8 : W * .3; }
    }
    const v = still ? 0 : max(W * .055, H * .1), d = T.dir;
    T.wait -= dt; T.x += v * d * dt; T.roll += v * dt / (.21 * U);
    if ((T.x - (trainLen + 1) * U * d) * d > (d > 0 ? W : 0)) { T.on = false; T.wait = max(4, T.wait); }
    const at = (x, half) => { const y0 = track(x - half), y1 = track(x + half); return [(y0 + y1) / 2, atan2(y1 - y0, half * 2)]; };

    const [ly, la] = at(T.x, .8 * U), px = (u, v_) => T.x + (cos(la) * u * d - sin(la) * v_) * U, py = (u, v_) => ly + (sin(la) * u * d + cos(la) * v_) * U;
    if ((T.chuff -= dt) < 0) { T.chuff = still ? .7 : .11; puff(px(.85, -1.1), py(.85, -1.1), v * d * .62 + rnd(-4, 4), -U * rnd(2, 2.7), U * .17, U * rnd(.65, 1.05), rnd(4, 6.5), .95); }
    if (random() < dt * 5) puff(px(.75, -.12), py(.75, -.12), v * d * .4, -U * .1, U * .06, U * .35, 1.4, .5);
    if ((T.whistle -= dt) > 0 && (T.whistle > 1.9 || T.whistle < 1.4)) for (let i = 0; i < 2; i++) puff(px(.06, -.95), py(.06, -.95), v * d + rnd(-.5, .5) * U, -U * rnd(6, 9), U * .07, U * .55, 1.5, .85);
    drawSteam(ctx, dt);

    for (let i = CARS.length - 1; i >= 0; i--) {
      const [name, len, off] = CARS[i], x = T.x - (off - CARS[0][2]) * U * d;
      if (x < -2 * U || x > W + 2 * U) continue;
      const [y, a] = at(x, len * .35 * U), lit = name === 'red' || name === 'green';
      ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.scale(U * d, U);
      ctx.globalAlpha = .55; ctx.drawImage(blob.c, -len * .58, -.13, len * 1.16, .3); ctx.globalAlpha = 1;
      if (lit || !i) {
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = i ? .5 : .35 + .1 * sin(t * 13) * sin(t * 7.3);
        if (lit) ctx.drawImage(glow.c, -1.4, -.35, 2.8, .8);
        else { ctx.drawImage(glow.c, -1, -.42, .9, .6); ctx.globalAlpha = .6; put(ctx, beam, -1.06, 1.565); ctx.drawImage(glow.c, .73, -1.215, .7, .7); }
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      }
      if (i < CARS.length - 1) line(ctx, .04, '#0E1329', -len / 2 - .1, -.27, -len / 2 + .1, -.27);
      const bob = still ? 0 : .012 * sin(T.roll * .8 + i * 1.9), spin = (sp, wx, r, k) => { ctx.save(); ctx.translate(wx, -r); ctx.rotate(T.roll * k); put(ctx, sp, r + .02, r + .02); ctx.restore(); };
      if (i) for (const wx of i === 1 ? [-.36, -.1, .16, .4] : [-len * .38, -len * .27, len * .27, len * .38]) spin(small, wx, .105, 2);
      else for (const wx of [.62, .92]) spin(small, wx, .105, 2);
      put(ctx, car[name], len / 2 + .15, 1.2 + bob);
      if (!i) {
        for (const wx of [-.78, -.32, .14]) spin(wheel, wx, .21, 1);
        const cx = cos(T.roll) * .1, cy = -.21 + sin(T.roll) * .1, hx = sqrtRod(cx, cy);
        ctx.lineCap = 'round';
        line(ctx, .03, '#8F9FC8', hx, -.25, .62, -.25); line(ctx, .05, '#5F6F9E', -.32 + cx, cy, hx, -.25); line(ctx, .022, '#EAF1FF', -.32 + cx, cy - .008, hx, -.258);
        line(ctx, .055, '#6E7EAC', -.78 + cx, cy, .14 + cx, cy); line(ctx, .025, '#F2F6FF', -.78 + cx, cy - .01, .14 + cx, cy - .01);
        for (const wx of [-.78, -.32, .14]) dot(ctx, wx + cx, cy, .035, '#E8C878');
        rr(ctx, hx - .04, -.29, .08, .08, .01, '#C9D5F2');
      }
      ctx.restore();
    }
  };
  // crosshead x for a main rod of length .72 driven by the middle wheel
  const sqrtRod = (cx, cy) => -.32 + cx + Math.sqrt(.72 * .72 - (cy + .25) ** 2);

  /* ---------- snowman (unit S, y = 0 at the snow) ---------- */
  const M = { lx: .3, ly: 0, blink: 3, wave: 9, hatV: 0, hatS: 0, top: [0, 0, 0] };
  let mS = 100, mX = 0, mY = 0, mStage, ball = {}, hat, mound;
  const RUBY = ['#B51F3B', '#E0334F', '#F4607A'], CREAM = ['#CDBFC4', '#F3E9E4', '#FFFFFF'];
  const buildSnowman = () => {
    mS = phone ? H * .074 : clamp((gap(sides[0]).g - 70) / 1.1, 40, H * .125); mX = phone ? W * .085 : gap(sides[0]).x - mS * .04; mY = phone ? H * .7385 : H * .762;
    mStage = makeStage(1.56, 1.5, .72, 1.42, mS, .013);
    const snowball = (r, seed) => mk(2.2 * r, 2.2 * r, mS * DPR * 1.3, g => {
      const R = seeded(seed), a = R() * 6, b = R() * 6; g.translate(1.1 * r, 1.1 * r);
      g.beginPath(); for (let i = 0; i <= 60; i++) { const q = i / 60 * TAU, k = r * (1 + .012 * sin(q * 5 + a) + .008 * sin(q * 9 + b)); g.lineTo(cos(q) * k, sin(q) * k); } g.closePath(); g.clip();
      g.fillStyle = rad(g, -r * .42, -r * .5, r * .05, -r * .12, -r * .15, r * 1.25, 0, '#FFFFFF', .35, '#EAF2FF', .68, '#B4C8EE', .9, '#7F97CF', 1, '#6F86C2'); g.fillRect(-r * 1.1, -r * 1.1, r * 2.2, r * 2.2);
      for (let i = 0; i < 260; i++) { const q = R() * TAU, d = Math.sqrt(R()) * r, w = .002 + R() * .006; dot(g, cos(q) * d, sin(q) * d, w, R() < .55 ? 'rgba(255,255,255,.28)' : 'rgba(84,112,180,.11)', w * .6, R() * 3); }
      g.fillStyle = rad(g, r * .95, r * .25, 0, r * .95, r * .25, r * .95, 0, 'rgba(255,176,100,.5)', 1, 'rgba(255,170,95,0)'); g.fillRect(-r * 1.1, -r * 1.1, r * 2.2, r * 2.2);
    });
    ball = { a: snowball(.275, 17), b: snowball(.205, 41), c: snowball(.15, 73) };
    mound = mk(1, .22, mS * DPR, g => { for (const [x, y, w, h, c] of [[.52, .17, .36, .05, '#B4C6EA'], [.36, .15, .27, .07, '#DCE7F9'], [.62, .155, .27, .06, '#D3E0F7']]) { g.save(); g.translate(x, y); g.scale(w, h); g.fillStyle = rad(g, 0, 0, 0, 0, 0, 1, 0, c, .35, c + 'E0', 1, c + '00'); g.fillRect(-1, -1, 2, 2); g.restore(); } });
    hat = mk(.44, .36, mS * DPR * 1.5, g => {
      g.translate(.22, .31);
      const felt = lin(g, -.13, 0, .13, 0, 0, '#6A7DB4', .14, '#34416F', .55, '#1A2145', .88, '#151A36', 1, '#6B4638');
      dot(g, 0, 0, .18, '#10152F', .045); dot(g, 0, -.007, .18, lin(g, -.18, 0, .18, 0, 0, '#7487BD', .3, '#2C3862', 1, '#3A2C40'), .04);
      g.fillStyle = felt; g.beginPath(); g.moveTo(-.112, -.005); g.bezierCurveTo(-.1, -.08, -.122, -.15, -.13, -.215); g.bezierCurveTo(-.06, -.24, .06, -.24, .13, -.215); g.bezierCurveTo(.122, -.15, .1, -.08, .112, -.005); g.quadraticCurveTo(0, .035, -.112, -.005); g.fill();
      dot(g, 0, -.217, .129, '#3D4B7C', .02);
      g.fillStyle = lin(g, -.11, 0, .11, 0, 0, '#F06078', .3, '#D22B47', 1, '#7E1A35'); g.beginPath(); g.moveTo(-.111, -.01); g.lineTo(-.107, -.058); g.quadraticCurveTo(0, -.022, .107, -.058); g.lineTo(.111, -.01); g.quadraticCurveTo(0, .03, -.111, -.01); g.fill();
      for (const a of [-.55, -2.4]) { g.save(); g.translate(.052, -.04); g.rotate(a); g.fillStyle = '#2C8A63'; g.beginPath(); g.moveTo(0, 0); for (const [x, y] of [[.02, -.024], [.035, -.013], [.05, -.026], [.062, -.01], [.085, 0], [.062, .01], [.05, .024], [.035, .012], [.02, .022]]) g.lineTo(x, y); g.fill(); line(g, .003, '#8FD8B4', .004, 0, .075, 0); g.restore(); }
      for (const [x, y] of [[.043, -.042], [.062, -.046], [.053, -.027]]) { dot(g, x, y, .0125, '#D91F3C'); dot(g, x - .004, y - .004, .004, '#FFD0D6'); }
      g.fillStyle = '#F2F7FF'; g.beginPath(); g.moveTo(-.178, -.012); g.bezierCurveTo(-.16, -.05, -.12, -.045, -.108, -.03); g.quadraticCurveTo(-.13, .004, -.178, -.012); g.fill();
      g.fillStyle = lin(g, 0, -.25, 0, -.2, 0, '#FFFFFF', 1, '#B9CCF0'); g.beginPath(); g.moveTo(-.128, -.215); g.bezierCurveTo(-.09, -.262, .03, -.256, .126, -.217); g.bezierCurveTo(.09, -.19, .06, -.205, .03, -.196); g.bezierCurveTo(-.02, -.182, -.09, -.2, -.128, -.215); g.fill();
    });
  };
  const arm = (g, sx, sy, hx, hy, bend, mitA) => {
    const [ex, ey, fx, fy] = ik(sx, sy, hx, hy, .2, .19, bend), out = atan2(fy - ey, fx - ex);
    line(g, .026, '#3A2630', sx, sy, ex, ey); line(g, .02, '#3A2630', ex, ey, fx, fy);
    line(g, .007, '#8A6B66', sx, sy - .008, ex, ey - .008, fx, fy - .006);
    line(g, .011, '#3A2630', ex, ey, ex + cos(out + bend * 1.1) * -.05, ey + sin(out + bend * 1.1) * -.05);
    g.save(); g.translate(fx, fy); g.rotate(out + mitA); if (sx < 0) g.scale(1, -1);
    g.fillStyle = RUBY[1]; g.beginPath(); g.ellipse(.045, 0, .048, .037, 0, 0, TAU); g.fill();
    g.fillStyle = RUBY[0]; g.beginPath(); g.ellipse(.03, -.037, .026, .015, -.7, 0, TAU); g.fill();
    dot(g, .05, .008, .026, RUBY[2], .014); rr(g, -.018, -.034, .026, .068, .012, CREAM[1]); g.restore();
  };
  const scarfTail = (g, x, y, t, n, len, base, amp, sp) => {
    let px = x, py = y, nx = 0, ny = 0;
    for (let i = 0; i <= n; i++) {
      const u = i / n, a = base + sin(t * sp - i * .8) * amp * (.25 + u) + .5 * (1 - u), w = .034 + .012 * u, qx = px + cos(a) * len / n, qy = py + sin(a) * len / n;
      const mx = -sin(a) * w, my = cos(a) * w, sh = clamp(1.5 + sin(t * sp - i * .8 + 1) * 1.4, 0, 2) | 0;
      if (i) { g.fillStyle = (i >> 1) % 2 ? CREAM[sh] : RUBY[sh]; g.beginPath(); g.moveTo(px + nx, py + ny); g.lineTo(qx + mx, qy + my); g.lineTo(qx - mx, qy - my); g.lineTo(px - nx, py - ny); g.fill(); }
      if (i === n) for (let k = -2; k <= 2; k++) line(g, .009, RUBY[1], qx + mx * k * .45, qy + my * k * .45, qx + mx * k * .5 + cos(a) * .04, qy + my * k * .5 + sin(a) * .04 + .006);
      px = qx; py = qy; nx = mx; ny = my;
    }
  };
  const placeSnowman = (ctx, stale) => {
    const S = mS;
    ctx.globalAlpha = .8; ctx.drawImage(blob.c, mX - S * .3, mY - S * .07, S * .85, S * .17); ctx.globalAlpha = 1;
    show(ctx, mStage, mX, mY, 1, -1e9, .3, stale);
    ctx.drawImage(mound.c, mX - S * .43, mY - S * .125, S * .86, S * .19);
  };
  const drawSnowman = (ctx, dt, t) => {
    const P = window.POINTER, still = window.REDUCED, c = cheerT, party = c < 4.2, S = mS, g = begin(mStage);
    // gaze: hat in flight, bird, pointer, train, daydreaming
    const airU = !still && c > .42 && c < 1.9 ? (c - .42) / 1.48 : -1;
    let gx = .35 + sin(t * .31) * .5, gy = sin(t * .23) * .25;
    const see = (x, y) => { gx = clamp((x - mX) / (S * 3), -1, 1); gy = clamp((y - mY + S * .8) / (S * 3), -1, 1); };
    if (T.on) see(T.x, track(T.x));
    if (P && P.px > -999) see(P.px, P.py);
    if (B.st === 'hat' || B.st === 'in') { gx = .15; gy = -.9; }
    if (airU >= 0) { gx = .2; gy = -1; }
    M.lx = damp(M.lx, gx, 5, dt); M.ly = damp(M.ly, gy, 6, dt);
    if ((M.blink -= dt) < -.16) M.blink = random() < .2 ? .12 : rnd(2, 5.5);
    if ((M.wave -= dt) < -2) M.wave = rnd(11, 19);
    const lid = M.blink < 0 ? .12 + .88 * abs(M.blink + .08) / .08 : 1;

    const sq = party && !still ? kf(c, [0, 0, .24, .13, .45, -.09, .75, .02, 1, 0, 1.86, 0, 1.98, .11, 2.2, -.04, 2.45, 0]) : 0;
    const hop = party && !still && c > 2.4 && c < 3.9 ? abs(sin((c - 2.4) / .5 * PI)) * .045 : 0;
    const br = sin(t * 1.7) * .011, sway = sin(t * .8) * .012 + (hop ? sin((c - 2.4) / .5 * PI) * .04 : 0);
    M.hatV += (-M.hatS * 260 - M.hatV * 14) * dt; M.hatS += M.hatV * dt;

    g.save(); g.translate(0, -hop); g.scale(1 + sq * .55, 1 - sq);
    put(g, ball.a, .3025, .235 + .3025 + br * .15);
    // arms
    const lift = party ? ease(c / .3) * (1 - ease((c - 3.7) / .5)) : 0, wv = sin(t * (still ? 3 : 11)) * .075;
    const iw = M.wave < 0 ? ease(-M.wave / .4) * (1 - ease((-M.wave - 1.5) / .5)) : 0;
    let rx = .385 + br, ry = -.44 + sin(t * 1.1) * .012, lxh = -.4 - br, lyh = -.46 + sin(t * 1.1 + 1) * .012;
    lxh = lerp(lxh, -.37 + wv, max(lift, iw)); lyh = lerp(lyh, -.9 - abs(wv) * .3, max(lift, iw));
    if (still) { rx = lerp(rx, .38 - wv, lift); ry = lerp(ry, -.86, lift); }
    else if (party) {
      const up = ease((c - .36) / .14);
      rx = lerp(rx, lerp(.2, .36 - wv, up), lift); ry = lerp(ry, lerp(-.87, -.95 + (airU > .75 ? .06 : 0), up), lift);
    }
    const by = -.55 - br * .4;
    g.translate(sway * .5, 0);
    arm(g, .17, by - .04, rx, ry, 1, 0); arm(g, -.17, by - .04, lxh, lyh, -1, 0);
    dot(g, .02, by + .165, .17, 'rgba(70,95,160,.4)', .04);
    g.save(); g.translate(0, by); g.scale(1 + br, 1 + br); put(g, ball.b, .2255, .2255); g.restore();
    for (let i = 0; i < 3; i++) { const bx = .035 + M.lx * .012 + (i === 1 ? .006 : 0), yy = by - .055 + i * .078; dot(g, bx + .004, yy + .006, .021, 'rgba(70,95,160,.5)'); dot(g, bx, yy, .0185, '#1B1F36', .017); dot(g, bx - .006, yy - .007, .005, '#A9BCE8'); }

    // head
    const hx = sway * .8, hy = -.8 - br * .9, tilt = M.lx * .07 + sin(t * .6) * .03 + (hop ? sway * 2.5 : 0), wind = 1 + .35 * sin(t * .37) + .2 * sin(t * 1.1);
    scarfTail(g, .1, -.665, t, 9, .36 + .03 * wind, .5 - .32 * wind, .28, still ? 1 : 5.2);
    g.save(); g.translate(hx, hy); g.rotate(tilt);
    if (airU >= 0 || (party && still)) for (const [a, l] of [[-.5, .07], [-.05, .1], [.45, .075]]) line(g, .009, '#4A323A', a * .06, -.13, sin(a) * l + a * .05, -.13 - cos(a) * l);
    put(g, ball.c, .165, .165);
    const fx = M.lx * .055, fy = M.ly * (M.ly < 0 ? .014 : .035);
    for (const s of [-1, 1]) {
      const q = 1 - max(0, s * M.lx) * .25, ex = fx + s * .052 * q, ey = fy - .035;
      dot(g, fx * .9 + s * .085 * q, fy + .035, .026 * q, 'rgba(240,120,130,.34)', .018);
      dot(g, ex + .002, ey + .004, .021 * q, 'rgba(80,105,170,.45)', .023 * lid);
      dot(g, ex, ey, .018 * q, '#161A2E', .0215 * lid);
      if (lid > .5) { dot(g, ex + M.lx * .006 - .005, ey + M.ly * .007 - .007, .0058, '#FFFFFF'); dot(g, ex + .006, ey + .008, .003, '#FFC46B'); }
      line(g, .009, '#4A323A', ex - .02 * q, ey - .037 - (party ? .012 : 0) - (s < 0 ? 0 : .006), ex + .02 * q, ey - .037 - (party ? .012 : 0) - (s < 0 ? .006 : 0));
    }
    const joy = still ? 0 : lift;
    if (joy > .05) { g.fillStyle = '#4A1628'; g.beginPath(); g.moveTo(fx - .055, fy + .048); g.quadraticCurveTo(fx, fy + .066, fx + .055, fy + .048); g.quadraticCurveTo(fx + .03, fy + .05 + .075 * joy, fx, fy + .05 + .075 * joy); g.quadraticCurveTo(fx - .03, fy + .05 + .075 * joy, fx - .055, fy + .048); g.fill(); if (joy > .6) dot(g, fx, fy + .098, .022, '#E2566B', .012); }
    else for (let i = -2; i <= 2; i++) dot(g, fx + i * .025, fy + .078 - i * i * .0055, .0075, '#1B1F36');
    const nx = fx * 1.15, ny = fy + .012, tx = nx + M.lx * .15 + .012, ty = ny + M.ly * .05 + .018;
    g.fillStyle = 'rgba(80,105,170,.35)'; g.beginPath(); taper(g, nx + .006, ny + .016, .026, tx + .004, ty + .02, .008); g.fill();
    g.fillStyle = '#D9661F'; g.beginPath(); taper(g, nx, ny, .029, tx, ty, .008); g.fill();
    g.fillStyle = '#FF9A44'; g.beginPath(); taper(g, nx - .003, ny - .008, .018, tx - .001, ty - .003, .004); g.fill();
    for (const u of [.3, .55, .75]) { const r = .02 * (1 - u); line(g, .004, 'rgba(140,55,20,.7)', lerp(nx, tx, u), lerp(ny, ty, u) + r, lerp(nx, tx, u) + .003, lerp(ny, ty, u) + r * 2.1 - .003); }
    const hatPose = q => { q.translate(.004, -.114); q.rotate(-.09); q.scale(1 - M.hatS * .5, 1 + M.hatS); };
    if (airU < 0) { g.save(); hatPose(g); put(g, hat, .22, .31); g.restore(); }
    // remember where the hat top is on the page, for the bird
    { const m = g.getTransform(), z = mStage, q = (x, y) => [(m.a * x + m.c * y + m.e - z.ox) / DPR + mX, (m.b * x + m.d * y + m.f - z.oy) / DPR + mY]; const [ax, ay] = q(-.016, -.335 - M.hatS * .2); M.top = [ax, ay, tilt - .09]; M.head = q(0, -.108); }
    g.restore();

    // scarf wrap
    for (let i = 0; i < 7; i++) {
      const a0 = PI * (1.02 - i / 7 * 1.04), a1 = PI * (1.02 - (i + 1) / 7 * 1.04), p = (a, r, d) => [hx * .7 + cos(a) * r, -.69 + sin(a) * .052 + d], sh = i < 2 ? 2 : i < 5 ? 1 : 0;
      g.fillStyle = i % 2 ? CREAM[sh] : RUBY[sh]; g.beginPath(); g.moveTo(...p(a0, .138, -.022)); g.lineTo(...p(a1, .138, -.022)); g.lineTo(...p(a1, .152, .036)); g.lineTo(...p(a0, .152, .036)); g.fill();
    }
    scarfTail(g, .075, -.652, t + 2, 6, .2, 1.05, .13, still ? 1 : 3.4); dot(g, .085, -.642, .036, RUBY[1], .031, .3); dot(g, .078, -.65, .017, RUBY[2], .012, .3);
    g.restore();

    placeSnowman(ctx);
    if (airU >= 0) {
      const u = airU, up = 4 * u * (1 - u);
      ctx.save(); ctx.translate(M.head[0] + sin(u * PI) * S * .16, M.head[1] - up * S * (phone ? .8 : 1.05)); ctx.rotate(tilt - .09 + TAU * 2 * ease(u)); ctx.scale(S, S); put(ctx, hat, .22, .31); ctx.restore();
      if (random() < dt * 22 && u < .5) spray(M.head[0], M.head[1] - up * S, 1, H * .06, 3);
      M.hatV = -2.6;
    }
  };

  /* ---------- robin (unit R = body length) ---------- */
  const B = { st: 'away', tm: 7, x: 0, y: 0, dir: 1, off: 0, from: 0, to: 0, hop: 1, head: 0, look: 1, bob: 0, fx: 0, fy: 0, vx: 0, vy: 0 };
  const birdFlyOff = () => { B.st = 'out'; B.tm = 0; B.fx = B.x; B.fy = B.y; B.dir = 1; spray(B.x, B.y, 6, H * .08, 1.4); M.hatV = 1.2; };
  const drawBird = (ctx, dt, t) => {
    const R = max(11, H * .021), still = window.REDUCED; let fly = 0, ang = 0, crouch = 0;
    B.tm += (B.st === 'away' ? -1 : 1) * dt;
    if (still) { B.st = 'hat'; B.tm = 0; }
    if (B.st === 'away') { if (B.tm > 0 || cheerT < 5) return; B.st = 'in'; B.tm = 0; B.fx = W * rnd(.25, .45); B.fy = H * rnd(.2, .35); B.dir = -1; }
    const [hx, hy, ha] = M.top;
    if (B.st === 'in') {
      const u = clamp(B.tm / 2.1), e = 1 - (1 - u) ** 2.2, k = 1 - e, px = B.x, py = B.y;
      // swoops below the perch and rises onto it, as birds do
      const cx = mX + mS * 1.5, cy = hy + mS * .35;
      B.x = k * k * B.fx + 2 * k * e * cx + e * e * hx; B.y = k * k * B.fy + 2 * k * e * cy + e * e * hy + sin(B.tm * 9) * R * .12 * k;
      ang = clamp((B.y - py) / (abs(B.x - px) + .01), -1, 1) * -.5 * (1 - u) - ease((u - .7) / .25) * (1 - ease((u - .93) / .07)) * .9; fly = 1 - ease((u - .95) / .05);
      if (u >= 1) { B.st = 'hat'; B.tm = 0; B.stay = rnd(6, 10); B.off = B.from = B.to = 0; B.hop = 1; B.next = 1; M.hatV = -2.4; spray(hx, hy, 7, H * .07, 1.3); }
    } else if (B.st === 'hat') {
      if (!still) {
        if (B.hop < 1) { B.hop += dt / .3; if (B.hop >= 1) { M.hatV -= .7; B.next = rnd(.5, 1.8); } }
        else if ((B.next -= dt) < 0) { B.hop = 0; B.from = B.off; B.to = clamp(B.off + (random() < .5 ? -1 : 1) * rnd(.05, .09), -.075, .075); if (abs(B.to - B.from) > .01) B.dir = B.to > B.from ? 1 : -1; }
        if (random() < dt * 1.6) B.look = random() < .35 ? -1 : 1; if (random() < dt * 1.8) B.headT = rnd(-.35, .5);
      }
      const u = clamp(B.hop), j = clamp((u - .25) / .75); crouch = u < .25 ? sin(u * 4 * PI) * .16 : u < 1 ? 0 : max(0, .1 * sin(B.tm * 2.6));
      B.off = lerp(B.from, B.to, ease(j)); B.x = hx + cos(ha) * B.off * mS; B.y = hy + sin(ha) * B.off * mS - sin(j * PI) * R * .38; ang = -sin(j * PI) * .25;
      if (!still && B.tm > B.stay && B.hop >= 1) birdFlyOff();
      if (B.tm > B.stay - .22) crouch = .24;
    } else if (B.st === 'out') {
      const party = cheerT < 5, u = B.tm;
      if (party && u < 3.2) { // joyful loops round the snowman
        const e = ease(u / .6), a = u * 3.9 - 1.6, cx = mX + sin(a) * mS * .62 + mS * .12, cy = mY - mS * 1.2 + cos(a) * mS * .28, px = B.x;
        B.x = lerp(B.fx, cx, e); B.y = lerp(B.fy, cy, e); if (abs(B.x - px) > .05) B.dir = B.x > px ? 1 : -1; B.lx = B.x; B.ly = B.y; B.lt = u; ang = -.25;
      } else {
        if (B.lt) { B.fx = B.lx; B.fy = B.ly; } const s = u - (B.lt || 0); B.dir = 1;
        B.x = B.fx + H * (.1 * s + .16 * s * s); B.y = B.fy - H * (.14 * s + .05 * s * s) + sin(s * 7) * R * .25; ang = -.45;
        if (B.y < -R * 2 || B.x > W + R * 2) { B.st = 'away'; B.tm = rnd(9, 16); B.lt = 0; }
      }
      fly = min(1, u * 8);
    }
    B.head = damp(B.head, B.headT || 0, 25, dt); B.lk = damp(B.lk || 1, B.st === 'hat' ? B.look : 1, 28, dt);
    const g = ctx, flap = sin(t * 34) * (fly ? 1 : 0);
    g.save(); g.translate(B.x, B.y + (fly ? -flap * R * .07 : 0)); g.scale(R * B.dir, R); g.lineCap = 'round';
    if (fly < .5) { line(g, .045, '#5A3A32', -.02, -.24, .02, -.1, 0, 0, .09, 0); line(g, .045, '#5A3A32', .1, -.24, .13, -.1, .11, 0, .2, 0); }
    g.translate(0, -.38 + crouch); g.rotate(ang - .32 * (1 - fly)); g.scale(1, 1 - crouch * .6);
    const wing = (a, c1, c2) => { g.save(); g.translate(-.02, -.12); g.rotate(a); g.fillStyle = c1; g.beginPath(); g.moveTo(.16, .02); g.quadraticCurveTo(.05, -.55, -.32, -.82); g.quadraticCurveTo(-.36, -.35, -.2, .05); g.closePath(); g.fill(); line(g, .035, c2, -.06, -.1, -.24, -.55); line(g, .03, c2, -.13, -.03, -.28, -.35); g.restore(); };
    if (fly > .3) wing(flap * 1.15 + .35, '#4B3A3E', '#6B5552');
    g.fillStyle = '#5D4740'; g.beginPath(); g.moveTo(-.3, -.08); g.lineTo(-.72, .02 + flap * .03); g.lineTo(-.7, .11); g.lineTo(-.28, .1); g.fill();
    g.fillStyle = '#7B6052'; g.beginPath(); g.ellipse(0, 0, .37, .25, -.12, 0, TAU); g.fill();
    g.fillStyle = '#F1ECEA'; g.beginPath(); g.ellipse(.02, .1, .28, .15, -.1, 0, TAU); g.fill();
    g.fillStyle = '#EE6A2C'; g.beginPath(); g.ellipse(.21, .02, .17, .2, .35, 0, TAU); g.fill();
    if (fly <= .3) { g.fillStyle = '#5D4740'; g.beginPath(); g.moveTo(.1, -.12); g.quadraticCurveTo(.06, .14, -.42, .1); g.quadraticCurveTo(-.3, -.14, .1, -.12); g.fill(); line(g, .025, '#93776A', -.02, .02, -.34, .08); }
    g.save(); g.translate(.24, -.2); g.rotate(B.head + (fly ? 0 : .3)); g.scale(B.lk, 1);
    dot(g, 0, 0, .2, '#7B6052', .185); g.fillStyle = '#F5793A'; g.beginPath(); g.ellipse(.07, .045, .135, .135, 0, 0, TAU); g.fill();
    g.fillStyle = '#3A2A2C'; g.beginPath(); g.moveTo(.185, -.02); g.lineTo(.34, .035); g.lineTo(.18, .07); g.fill();
    dot(g, .085, -.035, .036, '#120E16'); dot(g, .095, -.048, .013, '#FFF'); line(g, .03, 'rgba(214,230,255,.8)', -.13, -.13, -.02, -.178); g.restore();
    line(g, .028, 'rgba(214,230,255,.65)', -.27, -.16, -.08, -.235);
    if (fly > .3) wing(flap * 1.15, '#6B5249', '#A98C7C');
    g.restore();
  };

  /* ---------- fox (unit F, facing right, y = 0 at the snow) ---------- */
  const F = { st: 'away', tm: 9, x: 0, dir: 1, v: 0, ph: 0, goal: 0, y: 0, pitch: 0, cr: 0, air: 0, head: 0, turn: 1, ear: 0, tail: 0, snow: 0, kick: 0, gait: 0, plan: 0 };
  let fS = 50, fStage, furF, hole;
  const buildFox = () => {
    fS = H * (phone ? .04 : .056); fStage = makeStage(2.5, 2.4, 1.25, 1.55, fS, .02);
    furF = lin(fStage.a, 0, -.72, 0, -.12, 0, '#F58A42', .45, '#D9612A', 1, '#8E3A2A');
        hole = mk(1.5, .4, fS * DPR, g => { // clumps of thrown-up snow, melting into the field at the bottom
      const R = seeded(23);
      for (let i = 0; i < 26; i++) { const q = i / 25 * 2 - 1, x = .75 + q * .46 + R() * .04, r = (.05 + R() * .05) * (1.25 - abs(q)), y = .24 - (1 - q * q) * .05 * R(); g.fillStyle = lin(g, 0, y - r, 0, y + r, 0, R() < .4 ? '#F4F8FF' : '#E1E9F9', .5, '#CBD7F0', 1, 'rgba(203,215,240,0)'); g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
    });
  };
  const foxTo = (st, tm = 0) => { F.st = st; F.tm = tm; F.x0 = F.x; };
  // where the fox lands: on wide screens between the inner candle and the wheel
  const spot = left => { const x = phone || H > W ? W * .3 : (room() * (1 - .5 / sides[left ? 0 : 1]) + 58 + W / 2 - H * .295) / 2; return left ? x : W - x; };
  const drawFox = (ctx, dt, t) => {
    if (window.REDUCED) return;
    const S = fS, vmax = S * 2.1, party = cheerT < 4;
    let y = 0, pitch = 0, cr = 0, air = 0, head = 0, turn = 1, ear = 0, tail = -.05, k = 12, want = 0, kick = 0, shake = 0;
    F.tm += F.st === 'away' ? -dt : dt;
    if (F.st === 'away') {
      if (F.tm > 0) return;
      F.dir = random() < .5 ? 1 : -1; F.x = F.dir > 0 ? -S : W + S; F.v = vmax; F.y = F.pitch = F.air = 0;
      F.goal = spot(random() < .6 === F.dir > 0) - F.dir * S * .9; F.plan = 1; foxTo('trot');
    }
    switch (F.st) {
      case 'trot': {
        const left = (F.goal - F.x) * F.dir; want = vmax * clamp(left / (S * 1.1), .25, 1); head = -.05 + .05 * sin(F.ph * TAU * 2); tail = .05;
        if (F.plan && left < 1) { F.v = 0; foxTo('look'); }
        if (!F.plan && (F.x < -S * 1.5 || F.x > W + S * 1.5)) return void (F.st = 'away', F.tm = rnd(14, 26));
        break;
      }
      case 'look': // look back, sniff, then listen to something under the snow
        turn = kf(F.tm, [0, 1, .5, 1, .68, -1, 1.7, -1, 1.88, 1]); head = kf(F.tm, [0, -.1, .5, -.25, 1.7, -.2, 2.2, .1, 2.5, .55]); ear = kf(F.tm, [0, 0, 2.2, 0, 2.5, .5]) + (F.tm > 2.5 ? .12 * sin(F.tm * 26) : 0);
        cr = F.tm > 2.4 ? .25 : 0; tail = .1 + .2 * sin(F.tm * 3);
        if (F.tm > 3.3) foxTo('crouch'); break;
      case 'crouch':
        cr = 1; pitch = .16; head = -.12; tail = .35 + .25 * sin(F.tm * 17); ear = .3; F.x = F.x0 - F.dir * S * .1 * ease(F.tm / .5); shake = .02 * sin(F.tm * 17) * ease(F.tm * 2 - .5);
        if (F.tm > 1.05) { foxTo('leap'); spray(F.x - F.dir * S * .3, ground(F.x), 10, H * .12, .7, -F.dir * .6); } break;
      case 'leap': {
        const u = F.tm / .95; k = 1e4; F.x = F.x0 + F.dir * S * 1.3 * u; y = lerp(0, .21, u) - 4 * u * (1 - u) * 1.45; pitch = kf(u, [0, -.85, .3, -.55, .55, .35, .8, 1.2, 1, 1.42]); air = ease(u * 6); head = kf(u, [0, -.1, .4, .35, 1, 0]); tail = kf(u, [0, -.3, .5, .4, 1, -.2]); kick = .3;
        if (u >= 1) { foxTo('dig'); spray(F.x + F.dir * S * .1, ground(F.x), 34, H * .24, 1); } break;
      }
      case 'dig':
        k = 30; y = .23 + .04 * sin(F.tm * 9); pitch = 1.4 + .08 * sin(F.tm * 6.5); air = 1; tail = .55 * sin(F.tm * 8); kick = 1;
        if (random() < dt * 9) spray(F.x + F.dir * S * .15, ground(F.x), 3, H * .13, .8);
        if (F.tm > 2.1) foxTo('pop'); break;
      case 'pop': {
        const u = F.tm / .8; k = 40; y = kf(u, [0, .23, .22, .32, .55, -.62, .9, 0]); pitch = kf(u, [0, 1.42, .22, 1.5, .5, .1, .7, -.15, .95, 0]); air = 1 - ease((u - .7) / .2); cr = kf(u, [.85, 0, .95, 1, 1.3, 0]); tail = kf(u, [0, 0, .5, .6, 1, -.1]); F.x = F.x0 - F.dir * S * .25 * ease(u);
        if (u > .27 && !F.snow) { F.snow = 1; spray(F.x + F.dir * S * .2, ground(F.x), 40, H * .3, .9); }
        if (u > 1.25) foxTo(party ? 'joy' : 'shake'); break;
      }
      case 'shake':
        shake = .035 * sin(F.tm * 46) * ease(F.tm * 4) * (1 - ease((F.tm - .6) / .3)); head = .12 + shake * 7; ear = shake * 14; tail = shake * 14; cr = .15; k = 40;
        if (F.tm > .2 && F.tm < .8) { F.snow = 1 - (F.tm - .2) / .6; if (random() < dt * 40) spray(F.x + F.dir * S * .3, ground(F.x) - S * .5, 2, H * .1, 1.6); }
        if (F.tm > 1.1) { F.snow = 0; F.plan = 0; F.goal = F.dir > 0 ? W * 2 : -W; foxTo('gaze'); } break;
      case 'gaze':
        turn = kf(F.tm, [0, 1, .3, 1, .45, -1, 1.2, -1, 1.35, 1]); head = -.2; tail = .15 + .15 * sin(F.tm * 5);
        if (F.tm > 1.7) foxTo('trot'); break;
      case 'joy': { // hops with a crouch before each take-off
        const u = (F.tm % .72) / .72, a = clamp((u - .25) / .55); k = 28; y = -sin(a * PI) * .62; cr = u < .25 ? sin(u * 4 * PI) * .9 : u > .8 ? sin((u - .8) * 5 * PI) * .6 : 0; pitch = a > 0 && a < 1 ? lerp(-.35, .3, a) : 0; air = sin(a * PI) > .15 ? .8 : 0; head = -.3; tail = .4 * sin(F.tm * 14); F.snow = max(0, F.snow - dt);
        if (a > 0 && a - dt / .4 <= 0) spray(F.x, ground(F.x), 6, H * .09, 1.2);
        if (cheerT > 3.9 && u > .85) { F.snow = 0; foxTo('gaze'); F.plan = 0; F.goal = F.dir > 0 ? W * 2 : -W; }
      }
    }
    F.v = F.st === 'trot' ? damp(F.v, want, 5, dt) : 0; F.x += F.v * F.dir * dt;
    F.gait = damp(F.gait, F.st === 'trot' ? clamp(F.v / vmax, .35, 1) : 0, 11, dt);
    const str = .165 * max(F.gait, .3); F.ph += F.v * dt / S / (2 * str / .55);
    for (const [n, v] of [['pitch', pitch], ['y', y], ['cr', cr], ['air', air], ['head', head], ['turn', turn], ['ear', ear], ['tail', tail], ['kick', kick]]) F[n] = damp(F[n], v, n === 'turn' ? 40 : n === 'tail' ? min(k, 9) : k, dt);

    /* pose */
    const g = begin(fStage), bob = F.gait * .014 * cos(F.ph * TAU * 2), drop = F.cr * .11 + bob, p = F.pitch, cp = cos(p), sp = sin(p);
    g.scale(F.dir, 1);
    const body = () => { g.translate(shake, drop - .36); g.rotate(p); g.translate(0, .36); };
    const foot = (home, ph, ax, ay) => { // world foot -> body frame, blended with the airborne pose
      const u = ((F.ph + ph) % 1 + 1) % 1, st = u < .55, q = st ? u / .55 : (u - .55) / .45, s = F.gait * .165;
      const wx = home + (st ? lerp(s, -s, q) : lerp(-s, s, ease(q))) - shake, wy = (st ? 0 : -sin(q * PI) * .1 * F.gait) - drop + .36 - .025;
      return [lerp(wx * cp + wy * sp, ax, F.air), lerp(-wx * sp + wy * cp - .36, ay, F.air)];
    };
    const kk = F.kick * .1, legs = [
      [0, .17, foot(.2, 0, .47, -.22), 1], [0, -.27, foot(-.27, .5, -.55, -.2 + kk * sin(t * 19)), 0],
      [1, .22, foot(.25, .5, .5, -.28), 1], [1, -.27, foot(-.3, 0, -.58, -.1 - kk * sin(t * 19)), 0]];
    const leg = ([near, jx, [fx, fy], front]) => {
      const jy = front ? -.33 : -.35, [kx, ky, ex, ey] = ik(jx, jy, fx, fy, .175, .175, front ? 1 : -1), m = .5;
      g.save(); body(); g.beginPath(); taper(g, jx, jy, front ? .06 : .085, kx, ky, .036); taper(g, kx, ky, .036, ex, ey, .024); g.restore(); g.fillStyle = near ? furF : '#8E3D2C'; g.fill();
      g.save(); body(); g.beginPath(); taper(g, lerp(kx, ex, m * .5), lerp(ky, ey, m * .5), .031, ex, ey, .026); g.ellipse(ex + .018, ey + .004, .038, .021, 0, 0, TAU); g.restore(); g.fillStyle = near ? '#2B1C28' : '#21172A'; g.fill();
    };
    leg(legs[0]); leg(legs[1]);
    // tail: curved chain with a bushy profile
    g.save(); body(); const L = [], RR = []; let tx = -.36, ty = -.41, ta = PI - .25 + F.tail * -.2;
    for (let i = 0; i <= 9; i++) { const u = i / 9, w = .028 + .095 * sin(min(1, u * 1.12) * PI) ** .8 * (.55 + u * .55); L.push([tx + sin(ta) * w, ty - cos(ta) * w]); RR.push([tx - sin(ta) * w, ty + cos(ta) * w]); ta += (F.tail * 1.1 + .1 * sin(t * 3.1 - i * .5) + (F.gait * .1) * sin(F.ph * TAU * 2 - i * .5)) * .22 - .06 + .035 * i * .5; tx += cos(ta) * .066; ty += sin(ta) * .066; }
    const tailPath = (a, z) => { g.beginPath(); g.moveTo(...L[a]); for (let i = a + 1; i <= z; i++) g.lineTo(...L[i]); if (z === 9) g.lineTo(tx, ty); for (let i = z; i >= a; i--) g.lineTo(...RR[i]); g.closePath(); };
    tailPath(0, 9); g.restore(); g.fillStyle = furF; g.fill();
    g.save(); body(); g.beginPath(); g.moveTo(...L[6]); const m6 = i => [(L[i][0] + RR[i][0]) / 2, (L[i][1] + RR[i][1]) / 2]; g.lineTo(L[7][0], L[7][1]); g.lineTo(L[8][0], L[8][1]); g.lineTo(L[9][0], L[9][1]); g.lineTo(tx, ty); g.lineTo(...RR[9]); g.lineTo(...RR[8]); g.lineTo(...RR[7]); g.lineTo(...RR[6]); g.lineTo(...m6(7)); g.closePath(); g.fillStyle = '#FBEEDF'; g.fill(); g.restore();
    // body
    g.save(); body(); g.beginPath(); g.moveTo(-.4, -.4); g.bezierCurveTo(-.37, -.53, -.15, -.5, 0, -.485); g.bezierCurveTo(.12, -.475, .2, -.53, .3, -.6); g.lineTo(.42, -.45); g.bezierCurveTo(.4, -.3, .3, -.2, .16, -.225); g.bezierCurveTo(0, -.27, -.12, -.3, -.2, -.25); g.bezierCurveTo(-.3, -.17, -.45, -.25, -.4, -.4); g.restore(); g.fillStyle = furF; g.fill();
    g.save(); body(); g.fillStyle = '#FBEEDF'; g.beginPath(); g.moveTo(.41, -.49); g.bezierCurveTo(.43, -.34, .34, -.21, .2, -.215); g.lineTo(.24, -.27); g.lineTo(.26, -.255); g.lineTo(.28, -.33); g.lineTo(.31, -.32); g.lineTo(.32, -.42); g.closePath(); g.fill();
    line(g, .012, 'rgba(120,45,30,.5)', -.19, -.42, -.13, -.33, -.17, -.26); g.restore();
    leg(legs[3]); leg(legs[2]);
    // head
    g.save(); body(); g.translate(.36, -.555); g.rotate(-p * .25 * (1 - F.air) + F.head); g.scale(F.turn * 1.12, 1.12);
    const earP = (x, y, a, f) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = f; g.beginPath(); g.moveTo(-.065, .03); g.quadraticCurveTo(-.05, -.1, .005, -.2); g.quadraticCurveTo(.06, -.1, .065, .03); g.fill(); g.fillStyle = '#2B1C28'; g.beginPath(); g.moveTo(-.022, -.135); g.lineTo(.005, -.2); g.lineTo(.034, -.135); g.fill(); g.restore(); };
    earP(.065, -.1, .22 + F.ear * .4, '#8E3D2C');
    g.fillStyle = '#E8702F'; g.beginPath(); g.moveTo(-.1, .03); g.bezierCurveTo(-.11, -.1, -.02, -.155, .06, -.135); g.bezierCurveTo(.13, -.11, .15, -.05, .22, -.025); g.quadraticCurveTo(.29, -.01, .295, .015); g.quadraticCurveTo(.27, .05, .18, .06); g.bezierCurveTo(.1, .1, .02, .125, -.04, .12); g.lineTo(-.05, .165); g.lineTo(-.08, .11); g.lineTo(-.13, .12); g.closePath(); g.fill();
    g.fillStyle = '#FBEEDF'; g.beginPath(); g.moveTo(.292, .02); g.quadraticCurveTo(.2, .01, .14, .012); g.bezierCurveTo(.08, .02, .06, .05, .0, .03); g.lineTo(-.03, .08); g.lineTo(-.09, .075); g.lineTo(-.075, .11); g.lineTo(-.05, .165); g.lineTo(-.04, .12); g.bezierCurveTo(.02, .125, .1, .1, .18, .06); g.quadraticCurveTo(.27, .05, .292, .02); g.fill();
    earP(-.025, -.1, -.12 - F.ear * .5, '#E8702F'); g.fillStyle = '#F7D9C4'; g.beginPath(); g.moveTo(-.055, -.09); g.quadraticCurveTo(-.05, -.16, -.035, -.2); g.quadraticCurveTo(-.01, -.15, .005, -.09); g.fill();
    dot(g, .288, .004, .024, '#1C141E', .02); dot(g, .282, -.004, .007, '#C9D8F8');
    const shut = (t * .31 % 1) < .035 || F.st === 'joy' || F.st === 'shake';
    if (shut) { g.lineWidth = .014; g.strokeStyle = '#1C141E'; g.beginPath(); g.arc(.105, -.02, .025, PI * 1.1, PI * 1.9); g.stroke(); } else { dot(g, .105, -.032, .02, '#1C141E', .024, .3); dot(g, .111, -.04, .007, '#FFF'); }
    if (F.snow > 0) { g.globalAlpha = F.snow; dot(g, .2, -.035, .075, '#F6FAFF', .035, .3); dot(g, .02, -.14, .07, '#F6FAFF', .035, -.1); g.globalAlpha = 1; }
    g.restore();

    const gy = ground(F.x), Y = gy + S * .03, buried = F.st === 'dig' || (F.st === 'pop' && F.tm < .55) || (F.st === 'leap' && F.tm > .7), lift = F.y * S;
    if (!buried) { const f = clamp(1 + F.y * .5, .35, 1); ctx.globalAlpha = .65 * f; ctx.drawImage(blob.c, F.x - S * .55 * f, Y - S * .08, S * 1.1 * f, S * .17); ctx.globalAlpha = 1; }
    show(ctx, fStage, F.x, Y + lift, F.x < W / 2 ? 1 : -1, buried ? lift : -1e9, buried || F.y < -.1 ? 0 : .22);
    if (buried && F.st !== 'leap' || F.st === 'pop' || F.st === 'shake') { ctx.globalAlpha = F.st === 'shake' ? 1 - ease(F.tm) : 1; ctx.drawImage(hole.c, F.x + F.dir * S * .08 - S * .75, Y - S * .2, S * 1.5, S * .4); ctx.globalAlpha = 1; }
  };

  /* ---------- deer (unit D = height at the withers, facing right, y = 0 at the snow) ---------- */
  const D = { st: 'graze', tm: 0, len: 5, neck: .8, head: 1.1, ear: 0, flick: 0, next: 2, breath: 1, paw: 0, tailT: 0 };
  let dS = 55, dX = 0, dY = 0, dStage, furD, legsFar, legsNear, torso;
  const buildDeer = () => {
    dS = clamp((gap(sides[1]).g - 70) / 1.8, 24, H * .07); dX = W - gap(sides[1]).x + dS * .3; dY = H * .757; dStage = makeStage(2.4, 2.5, 1.4, 2.4, dS, .024);
    furD = lin(dStage.a, 0, -1.6, 0, 0, 0, '#B98258', .35, '#A26C48', .55, '#86543C', .75, '#6E483D', 1, '#46303A');
    const legs = (pts) => { const p = new Path2D(); for (const l of pts) for (let i = 0; i + 5 < l.length; i += 3) taper(p, l[i], l[i + 1], l[i + 2], l[i + 3], l[i + 4], l[i + 5]); return p; };
    legsFar = legs([[.26, -.7, .1, .28, -.34, .043, .25, -.07, .028, .27, -.01, .032], [-.27, -.72, .16, -.16, -.5, .075, -.3, -.31, .04, -.26, -.07, .027, -.24, -.01, .032]]);
    legsNear = legs([[-.36, -.76, .19, -.25, -.52, .085, -.42, -.32, .043, -.39, -.07, .028, -.37, -.01, .034]]);
    torso = new Path2D('M-.52-.82C-.54-1-.4-1.06-.22-1.03C-.05-.99.1-.98.24-1.04C.4-1.08.52-.98.52-.82C.52-.66.42-.57.26-.57C.06-.57-.1-.61-.24-.64C-.36-.58-.5-.62-.52-.82ZM-.2-.9L-.16-.58C-.21-.46-.33-.44-.385-.3L-.46-.345C-.42-.47-.54-.6-.53-.86Z');
  };
  const placeDeer = (ctx, stale) => {
    ctx.globalAlpha = .75; ctx.drawImage(blob.c, dX - dS * .62, dY - dS * .09, dS * 1.3, dS * .19); ctx.globalAlpha = 1;
    show(ctx, dStage, dX, dY, -1, -1e9, .3, stale);
  };
  const drawDeer = (ctx, dt, t) => {
    const party = cheerT < 4.3; D.tm += dt;
    if (party) { D.st = 'up'; D.tm = 0; D.len = 3; } else if (D.tm > D.len) { D.st = D.st === 'graze' ? 'up' : 'graze'; D.tm = 0; D.len = D.st === 'graze' ? rnd(6, 11) : rnd(4, 7); D.next = min(D.next, 1.2); }
    const up = D.st === 'up', far = up && D.tm > D.len - .5, nib = up ? 0 : sin(t * 5.5) * .035 * (sin(t * .9) > -.2 ? 1 : 0);
    // slow start, quick finish on the way up; heavier on the way down
    const k = party ? 7 : up ? 3.6 : 2.2;
    D.neck = damp(D.neck, up ? -1.06 + (party ? -.08 + .06 * sin(t * 7) : .03 * sin(t * .9)) : .84 + nib, k, dt); D.head = damp(D.head, up ? (party ? -.05 : .28 + .1 * sin(t * .63)) - (far ? .12 : 0) : 1.12 + nib * 2, k * 1.35, dt);
    if ((D.next -= dt) < 0) { D.flick = 1; D.next = party ? .35 : rnd(1.6, 5); D.tailT = random() < .6 || party ? 1 : 0; } D.flick = max(0, D.flick - dt * 2.4); D.tailT = max(0, D.tailT - dt * 1.4);
    const fl = sin(D.flick * PI * 3) * D.flick, br = sin(t * 1.9) * .008;
    D.paw = damp(D.paw, party && !window.REDUCED ? max(0, sin(cheerT * 7)) : 0, 14, dt);

    const g = begin(dStage); g.scale(-1, 1);
    g.fillStyle = '#4E3336'; g.fill(legsFar);
    g.save(); g.translate(-.5, -.92); g.rotate(-.5 - D.tailT * .9 * abs(sin(D.tailT * 9)) * 1.2); dot(g, -.02, .09, .055, '#F6EDE6', .12, .15); dot(g, -.005, .075, .035, '#7A4B38', .1, .15); g.restore();
    // neck: S-curve from the shoulder to the head joint
    const bx = .3, by = -.83 - br, jx = bx + cos(D.neck) * .7, jy = by + sin(D.neck) * .7, cxn = bx + cos(D.neck - .38) * .42, cyn = by + sin(D.neck - .38) * .42 + .02;
    const at = (u, s) => { const v = 1 - u, x = v * v * bx + 2 * v * u * cxn + u * u * jx, y = v * v * by + 2 * v * u * cyn + u * u * jy, dx = 2 * v * (cxn - bx) + 2 * u * (jx - cxn), dy = 2 * v * (cyn - by) + 2 * u * (jy - cyn), l = hypot(dx, dy), w = lerp(.215, .082, u ** .75) * s; return [x - dy / l * w, y + dx / l * w]; };
    const antler = (ox, col) => { g.save(); g.translate(jx, jy); g.rotate(D.head); g.translate(ox, 0); g.strokeStyle = col; g.lineWidth = .036; g.beginPath(); g.moveTo(-.01, -.07); g.bezierCurveTo(-.13, -.2, -.2, -.36, -.06, -.56); g.stroke(); g.lineWidth = .026; g.beginPath(); g.moveTo(-.065, -.15); g.quadraticCurveTo(.03, -.17, .06, -.26); g.moveTo(-.13, -.3); g.quadraticCurveTo(-.02, -.32, .035, -.42); g.moveTo(-.128, -.42); g.quadraticCurveTo(-.2, -.48, -.2, -.57); g.stroke(); g.restore(); };
    const earD = (x, a, f, i) => { g.save(); g.translate(jx, jy); g.rotate(D.head); g.translate(x, -.05); g.rotate(a); g.fillStyle = f; g.beginPath(); g.moveTo(.02, .03); g.quadraticCurveTo(-.03, -.09, -.2, -.1); g.quadraticCurveTo(-.17, .035, .02, .05); g.fill(); g.fillStyle = i; g.beginPath(); g.moveTo(-.01, .02); g.quadraticCurveTo(-.05, -.05, -.16, -.075); g.quadraticCurveTo(-.13, .015, -.01, .03); g.fill(); g.restore(); };
    antler(.05, '#8E735F'); earD(.03, 1 - fl * .3, '#6A4436', '#8F6656');
    g.fillStyle = furD; g.beginPath(); for (let i = 0; i <= 7; i++) g.lineTo(...at(i / 7, 1)); for (let i = 7; i >= 0; i--) g.lineTo(...at(i / 7, -1)); g.fill();
    g.save(); g.translate(0, -br * .5); g.fill(torso); g.restore(); g.fill(legsNear);
    { const [kx, ky, ex, ey] = ik(.35, -.7, .37 + D.paw * .16, -.04 - D.paw * .24, .36, .34, -1); g.beginPath(); taper(g, .35, -.7, .115, kx, ky, .045); taper(g, kx, ky, .045, ex, ey, .029); g.fill(); g.fillStyle = '#231A2A'; g.beginPath(); taper(g, ex, ey, .032, ex + .015, ey + .025, .036); taper(g, -.385, -.05, .031, -.37, -.015, .036); taper(g, .255, -.05, .028, .27, -.012, .033); taper(g, -.255, -.05, .028, -.24, -.012, .033); g.fill(); }
    // coat: haunch crease, belly, rump, dapples
    g.lineWidth = .02; g.strokeStyle = 'rgba(60,34,40,.4)'; g.beginPath(); g.moveTo(-.2, -.86); g.quadraticCurveTo(-.12, -.72, -.2, -.56); g.moveTo(.2, -.9); g.quadraticCurveTo(.17, -.75, .25, -.62); g.stroke();
    dot(g, .02, -.6, .22, 'rgba(240,224,212,.2)', .026, .06); dot(g, -.5, -.82, .045, 'rgba(246,237,230,.85)', .1, .12);
    g.fillStyle = 'rgba(255,240,224,.72)'; g.beginPath(); for (const [x, y, r] of [[-.38, -.95, .02], [-.28, -.98, .022], [-.17, -.965, .02], [-.06, -.945, .021], [.05, -.94, .019], [.15, -.955, .018], [-.33, -.87, .018], [-.22, -.89, .021], [-.1, -.865, .02], [.02, -.86, .018], [.12, -.875, .016], [-.28, -.78, .017], [-.13, -.78, .016], [0, -.78, .015]]) { g.moveTo(x + r, y); g.arc(x, y, r, 0, TAU); } g.fill();
    // throat, ribbon with bell
    g.fillStyle = 'rgba(248,236,226,.6)'; g.beginPath(); g.moveTo(...at(.98, .95)); g.lineTo(...at(.7, 1)); g.lineTo(...at(.6, .75)); g.lineTo(...at(.72, .45)); g.lineTo(...at(.98, .35)); g.fill();
    g.fillStyle = '#D22B47'; g.beginPath(); g.moveTo(...at(.5, 1.06)); g.lineTo(...at(.61, 1.06)); g.lineTo(...at(.63, -1.06)); g.lineTo(...at(.52, -1.06)); g.fill();
    { const [x, y] = at(.54, 1.12), q = sin(t * 3) * .1 + (party ? .5 * sin(t * 15) : 0); dot(g, x + sin(q) * .05, y + .05, .043, '#E8B04A'); dot(g, x + sin(q) * .05 - .012, y + .038, .014, '#FFF2C4'); }
    // head
    g.save(); g.translate(jx, jy); g.rotate(D.head); g.beginPath(); g.moveTo(-.09, -.03); g.bezierCurveTo(-.06, -.11, .05, -.125, .11, -.09); g.bezierCurveTo(.17, -.055, .25, -.04, .31, -.012); g.bezierCurveTo(.35, .01, .345, .06, .305, .066); g.bezierCurveTo(.2, .075, .13, .11, .05, .105); g.bezierCurveTo(-.05, .1, -.11, .05, -.09, -.03); g.restore(); g.fillStyle = furD; g.fill();
    g.save(); g.translate(jx, jy); g.rotate(D.head);
    g.fillStyle = 'rgba(248,236,226,.8)'; g.beginPath(); g.moveTo(.33, .03); g.quadraticCurveTo(.24, .02, .22, .045); g.quadraticCurveTo(.12, .07, .06, .1); g.bezierCurveTo(.13, .11, .2, .075, .305, .066); g.closePath(); g.fill();
    dot(g, .322, .008, .027, '#1E1722', .024); dot(g, .314, -.002, .008, '#B8C8EC');
    const shut = (t * .23 % 1) < .03; if (shut) line(g, .014, '#1E1722', .07, -.02, .12, -.012); else { dot(g, .095, -.028, .037, 'rgba(250,236,224,.6)', .031); dot(g, .095, -.026, .025, '#1A1320', .027); dot(g, .102, -.035, .009, '#FFF'); } g.restore();
    antler(-.02, '#D8BFA2'); earD(-.035, .28 + fl * .9 + (up ? .15 : -.25), '#A26C48', '#E9C9B4');

    placeDeer(ctx);
    if ((D.breath -= dt) < 0) { D.breath = up ? 2.6 : 3.4; const nx = dX - (jx + cos(D.head) * .34) * dS, ny = dY + (jy + sin(D.head) * .34) * dS; if (!T.on || up) for (let i = 0; i < 3; i++) puff(nx, ny, -dS * rnd(.5, .9), dS * rnd(-.1, .15), dS * .05, dS * rnd(.2, .32), 1.5, .38); }
  };

  return {
    arrange(left, right) {
      if (left === sides[0] && right === sides[1]) return;
      sides = [left, right];
      this.resize(W, H, DPR);
    },
    resize(w, h, dpr) {
      W = w; H = h; DPR = dpr; phone = w < 700; steam = []; flakes = [];
      buildShared(); buildTrain(); buildSnowman(); buildFox(); buildDeer();
      fresh = 1;
      M.top = [mX, mY - mS * 1.12, 0]; M.head = [mX, mY - mS * .9];
    },
    draw(ctx, w, h, dt, t) {
      cheerT += dt;
      // calm phases: snowman and deer are redrawn on alternate frames to halve their cost
      const full = fresh-- > 0 || cheerT < 5 || dt > 1 / 45, odd = frame++ & 1, dt2 = min(dt + lastDt, .1);
      lastDt = full ? 0 : dt;
      ctx.save(); ctx.lineJoin = 'round';
      drawTrain(ctx, dt, t); if (!T.on) drawSteam(ctx, dt);
      drawFox(ctx, dt, t); if (!phone) full ? drawDeer(ctx, dt, t) : odd ? drawDeer(ctx, dt2, t) : placeDeer(ctx, true);
      full ? drawSnowman(ctx, dt, t) : odd ? placeSnowman(ctx, true) : drawSnowman(ctx, dt2, t);
      drawBird(ctx, dt, t); drawFlakes(ctx, dt);
      ctx.restore();
    },
    cheer() {
      cheerT = 0; T.whistle = 2.6;
      if (!T.on) T.wait = 0;
      if (B.st === 'hat' || B.st === 'in') { B.lt = 0; birdFlyOff(); }
      if (F.st === 'away' || F.st === 'dig') {
        if (F.st === 'away') { F.dir = random() < .5 ? 1 : -1; F.x = spot(F.dir > 0); }
        F.y = .23; F.pitch = 1.42; F.air = 1; F.snow = 0; foxTo('pop');
      } else if (F.st !== 'leap' && F.st !== 'pop') foxTo('joy');
    }
  };
})();
