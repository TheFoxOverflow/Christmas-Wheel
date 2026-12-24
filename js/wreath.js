// Fir wreath: a small software renderer (in a worker) paints needles, decorations and snow once per size, frames only add light and particles.
window.Wreath = (() => {
// Self-contained: its source text is also what the worker runs.
function studio() {
  const TAU = Math.PI * 2, { sin, cos, abs, min, max, sqrt, exp, atan2, hypot, floor, ceil, PI } = Math;
  const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
  const smooth = (a, b, v) => (v = clamp((v - a) / (b - a)), v * v * (3 - 2 * v));
  const mix = (a, b, t) => a + (b - a) * t;
  const norm = (x, y, z) => { const l = hypot(x, y, z); return [x / l, y / l, z / l]; };

  let seed;
  const rnd = () => { let t = seed = seed + 0x6D2B79F5 | 0; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const rr = (a, b) => a + (b - a) * rnd();

  seed = 7;
  const NT = Float32Array.from({ length: 4096 }, rnd);
  const noise = (x, y) => {
    const X = floor(x), Y = floor(y); let u = x - X, v = y - Y; u *= u * (3 - 2 * u); v *= v * (3 - 2 * v);
    const a = (Y & 63) << 6, b = (Y + 1 & 63) << 6, c = X & 63, d = X + 1 & 63;
    return mix(mix(NT[a + c], NT[a + d], u), mix(NT[b + c], NT[b + d], u), v);
  };

  // Moon from the upper left; H* are half vectors towards the viewer.
  const [LX, LY, LZ] = norm(-.52, -.62, .58), [HX, HY, HZ] = norm(LX, LY, LZ + 1);

  /* ---------- raster target: colour, height, snow depth. Lengths in "u" = wheel radius ---------- */
  let N, C, k, D, Z, S, q;               // size, centre, px per u, rgba, height, snow, R/r
  let px, py, WX, WY, WF;                // current object: pixel centre, direction to the wheel, warm light strength
  let oR, oG, oB, oZ;                    // shader outputs

  const put = (j, a, r, g, b, z) => {
    const i = j * 4, da = D[i + 3]; S[j] *= 1 - a; // whatever lies on top hides the snow below
    if (a > .98 || !da) { D[i] = r; D[i + 1] = g; D[i + 2] = b; D[i + 3] = a * 255; Z[j] = z; return; }
    const oa = a + da / 255 * (1 - a), f = a / oa;
    D[i] += (r - D[i]) * f; D[i + 1] += (g - D[i + 1]) * f; D[i + 2] += (b - D[i + 2]) * f; D[i + 3] = oa * 255; Z[j] += (z - Z[j]) * f;
  };
  const warmth = rho => .95 * exp(-max(0, rho - .97) / .085);
  const at = (x, y) => { const l = hypot(x, y); px = C + x * k; py = C + y * k; WX = -x / l; WY = -y / l; WF = warmth(l); };

  function lit(nx, ny, nz, r, g, b, spec, shin) {
    const key = max(0, nx * LX + ny * LY + nz * LZ), sky = .5 - .5 * ny, w = max(0, nx * WX + ny * WY + .3) * WF;
    oR = r * (.13 + .09 * sky + .74 * key + 1.15 * w); oG = g * (.15 + .12 * sky + .80 * key + .74 * w); oB = b * (.22 + .2 * sky + .92 * key + .36 * w);
    if (spec) {
      const s = spec * max(0, nx * HX + ny * HY + nz * HZ) ** shin * 230, t = spec * WF * max(0, (nx * WX + ny * WY + nz) * .707) ** shin * 200;
      oR += s * .92 + t; oG += s * .97 + t * .72; oB += s * 1.05 + t * .36;
    }
  }
  // Calls fn(u, v, x, y) for pixels in a box of half size e (u) around the current object; fn returns coverage.
  function stamp(ox, oy, e, fn) {
    const cx = px + ox * k, cy = py + oy * k, h = e * k;
    for (let y = floor(cy - h); y <= cy + h; y++) for (let x = floor(cx - h); x <= cx + h; x++) {
      const a = fn((x + .5 - cx) / h, (y + .5 - cy) / h, x, y);
      if (a > .01) put(y * N + x, min(a, 1), oR, oG, oB, oZ);
    }
  }
  // Same along a line: fn(t along 0..1, u across -1..1).
  function strip(x0, y0, x1, y1, hw, fn) {
    const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy, l = sqrt(L2), m = hw + 1;
    for (let y = floor(min(y0, y1) - m); y <= max(y0, y1) + m; y++) for (let x = floor(min(x0, x1) - m); x <= max(x0, x1) + m; x++) {
      const X = x + .5 - x0, Y = y + .5 - y0, t = (X * dx + Y * dy) / L2, d = (Y * dx - X * dy) / l;
      const a = min(hw + .5 - abs(d), t * l + .5, (1 - t) * l + .5);
      if (a > 0) { const c = fn(clamp(t), clamp(d / hw, -1, 1)); if (c > .01) put(y * N + x, min(a, 1) * c, oR, oG, oB, oZ); }
    }
  }
  function shadow(x, y, rad, amt) {
    const cx = C + (x + .012) * k, cy = C + (y + .016) * k, h = rad * k;
    for (let Y = floor(cy - h); Y <= cy + h; Y++) for (let X = floor(cx - h); X <= cx + h; X++) {
      const d = ((X - cx) ** 2 + (Y - cy) ** 2) / (h * h);
      if (d < 1) { const i = (Y * N + X) * 4, f = 1 - amt * smooth(1, .35, d); D[i] *= f; D[i + 1] *= f; D[i + 2] *= f; }
    }
  }
  function snow(x, y, rad, h) {
    const cx = C + x * k, cy = C + y * k, e = rad * k;
    for (let Y = floor(cy - e); Y <= cy + e; Y++) for (let X = floor(cx - e); X <= cx + e; X++) {
      const d = 1 - ((X - cx) ** 2 + (Y - cy) ** 2) / (e * e);
      if (d > 0) S[Y * N + X] += h * d * d;
    }
  }

  /* ---------- fir ---------- */
  function needle(x0, y0, x1, y1, hw, cr, cg, cb, occ, z) {
    const dx = x1 - x0, dy = y1 - y0, l = hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
    const mx = (x0 + x1) / 2 - C, my = (y0 + y1) / 2 - C, d = hypot(mx, my), rx = mx / d, ry = my / d, rho = d / k;
    const side = clamp((rho - (1 + q) / 2) / (q - 1) * 2, -1, 1), mac = max(.3, .82 + .5 * side * (rx * LX + ry * LY));
    const wf = warmth(rho) * 1.1, wu = -(nx * rx + ny * ry) * .9, mz = .72 * mac * LZ, mu = .8 * mac * (nx * LX + ny * LY);
    const rim = smooth(.35, 1, side) * max(0, rx * LX + ry * LY) * .55; // moonlight on the outer edge
    cr *= occ; cg *= occ; cb *= occ;
    const aR = cr * (.2 + mz * .82 + wf * .85 + rim * .5), aG = cg * (.22 + mz * .92 + wf * .56 + rim * .8), aB = cb * (.3 + mz * 1.12 + wf * .26 + rim * 1.5);
    const bR = cr * (mu * .82 + wf * wu * .85), bG = cg * (mu * .92 + wf * wu * .56), bB = cb * (mu * 1.12 + wf * wu * .26);
    const steep = abs(dy) > abs(dx), A0 = steep ? y0 : x0, A1 = steep ? y1 : x1, B0 = steep ? x0 : y0, dA = A1 - A0, sl = (steep ? dx : dy) / (dA || 1);
    const cs = abs(dA) / l, sg = steep ? (dA > 0 ? -1 : 1) : (dA > 0 ? 1 : -1);
    for (let a = floor(min(A0, A1)); a <= max(A0, A1); a++) {
      const t = clamp((a + .5 - A0) / dA), w = hw * (t < .7 ? .85 + .2 * t : 3.3 * (1.0 - t) + .05), b0 = B0 + (a + .5 - A0) * sl, e = (w + .5) / cs, sh = .5 + .62 * t;
      for (let b = floor(b0 - e); b <= b0 + e; b++) {
        const p = (b + .5 - b0) * cs * sg, c = w + .5 - abs(p);
        if (c <= 0) continue;
        const u = clamp(p / hw, -1, 1);
        put(steep ? a * N + b : b * N + a, min(1, c, 2 * w), max(0, (aR + bR * u) * sh), max(0, (aG + bG * u) * sh), max(0, (aB + bB * u) * sh), z + t * .12);
      }
    }
  }
  const GREENS = [[52, 122, 74], [44, 112, 78], [66, 132, 70], [84, 138, 128], [96, 146, 146], [96, 142, 66]];
  function twig(x, y, dir, len, layer, scale = 1) {
    const [gr, gg, gb] = GREENS[floor(rnd() ** 1.4 * 6)], occ = [.42, .74, 1][layer], bend = rr(-.8, .8), step = .0046 * scale, n = floor(len / step), hw = max(.55, .0033 * k * scale), lift = layer * .33;
    const limit = rr(.968, .992), pts = [];
    const one = (X, Y, a, nl, o, z) => {
      let ex = X + cos(a) * nl, ey = Y + sin(a) * nl;
      if (hypot(X, Y) < limit) return;
      if (hypot(ex, ey) < limit) { ex = mix(X, ex, .5); ey = mix(Y, ey, .5); }
      const e = hypot(ex, ey); if (e < limit || e > q * 1.065) return;
      const v = rr(.78, 1.22), h = rr(-10, 10);
      needle(C + X * k, C + Y * k, C + ex * k, C + ey * k, hw, (gr + h) * v, gg * v, (gb - h) * v, o, z);
    };
    for (let i = 0; i < n; i++) {
      const s = i / n;
      dir += (1 / 1.1 + bend) * step; x += cos(dir) * step; y += sin(dir) * step;
      pts.push([x, y, dir]);
      const nl = .056 * scale * (.72 + .5 * sin(PI * min(1, s * 1.15 + .12))) * rr(.8, 1.15), sp = mix(1.05, .5, s * s) + rr(-.16, .16);
      one(x, y, dir + sp, nl, occ * rr(.72, 1), lift); one(x, y, dir - sp + rr(-.1, .1), nl, occ * rr(.72, 1), lift);
    }
    const on = i => { const [a, b, d] = pts[i], l = hypot(a, b); return l > .985 && l < q * 1.04 && [a, b, d]; };
    for (let i = 2; i < n; i += 5) { // bark
      const p = on(i), o = on(max(0, i - 6)); if (!p || !o) continue;
      at(p[0], p[1]);
      strip(C + o[0] * k, C + o[1] * k, px, py, .0042 * k * scale * (1.2 - i / n), (t, u) => (lit(sin(p[2]) * u, -cos(p[2]) * u, sqrt(1 - u * u), 128 * occ, 88 * occ, 58 * occ, 0, 1), oZ = lift + .06, 1));
    }
    for (let i = 1; i < n; i++) { const [a, b, d] = pts[i]; if (rnd() < .8) one(a, b, d + rr(-.62, .62), .036 * scale * rr(.7, 1.2), occ * rr(.95, 1.2), lift + .12); }
    const [ex, ey, ed] = pts[n - 1];
    for (let i = 0; i < 9; i++) one(ex, ey, ed + rr(-.6, .6), .04 * scale * rr(.7, 1.1), occ * 1.12, lift + .14);
    if (layer) for (const [a, b] of pts) { // snow settles where the tube faces up: outer side on top, inner side at the bottom
      const l = hypot(a, b), up = -b / l * clamp((l - (1 + q) / 2) / (q - 1) * 2.4, -1, 1);
      if (rnd() < .9 * smooth(-.1, .7, up) && noise(a * 9 + 9, b * 9 + 5) > .36 && abs(a) > .1) snow(a + rr(-.018, .018), b - rr(-.006, .014), rr(.014, .036), rr(.16, .42));
    }
  }

  /* ---------- decorations: (x, y, radius, rotation) ---------- */
  const items = [], baubles = [], drops = [];
  const cap = (x, y, r, h = .8) => { for (let i = 0; i < 13; i++) { const a = mix(-2.5, -.75, i / 12), d = r * rr(.84, .95); snow(x + cos(a) * d, y + sin(a) * d, r * rr(.2, .36) * (.7 + .5 * sin(i / 12 * PI)), h * .62); } drops.push([x, y - r * .8]); };

  function berry(x, y, r) {
    at(x, y); shadow(x, y, r * 1.7, .55);
    const cv = rr(.75, 1.1), dot = rr(0, TAU), dx = cos(dot) * .45, dy = sin(dot) * .45;
    stamp(0, 0, r * 1.1, (u, v) => {
      u *= 1.1; v *= 1.1; const d = u * u + v * v, a = (1 - sqrt(d)) * r * k + .5; if (a <= 0) return 0;
      const z = sqrt(max(0, 1 - d)); lit(u, v, z, 226 * cv, 24, 38, .9, 46);
      const f = (1 - z) ** 2 * 40, e = smooth(.2, .06, hypot(u - dx, v - dy)); oR = mix(oR + f * 1.4, 40, e); oG = mix(oG + f * .5, 18, e); oB = mix(oB + f * .8, 14, e); oZ = 1 + z * .25; return a;
    });
    if (rnd() < .45) snow(x - r * .15, y - r * .8, r * .8, .8);
  }
  function berries(x, y, n = 5, spread = .03) {
    at(x, y);
    const p = Array.from({ length: n }, (_, i) => { const a = i * 2.4 + rr(-.4, .4), d = spread * sqrt(i / n) * 1.2; return [x + cos(a) * d, y + sin(a) * d]; });
    for (const [a, b] of p) strip(C + (x + .01) * k, C + (y + .03) * k, C + a * k, C + b * k, max(.7, .0025 * k), (t, u) => (lit(u, 0, .7, 90, 74, 40, 0, 1), oZ = .9, 1));
    for (const [a, b] of p.reverse()) berry(a, b, rr(.0135, .0175));
  }
  function cone(x, y, r, rot) {
    shadow(x, y, r * 1.45, .75); at(x, y);
    const M = 40, sq = .84, ca = cos(rot), sa = sin(rot);
    for (let i = 0; i < M; i++) {
      const f = sqrt(1 - i / M), a = i * 2.39996, lx = cos(a) * f * r * .8, ly = sin(a) * f * r * .8 * sq + (1 - f) * r * .2;
      const ox = lx * ca - ly * sa, oy = lx * sa + ly * ca, o = atan2(oy, ox) , co = cos(o), so = sin(o), e = r * (.21 + .21 * f), v = rr(.8, 1.2), tilt = .25 + .5 * f;
      stamp(ox, oy, e * 1.05, (X, Y) => {
        const p = X * co + Y * so, c = -X * so + Y * co, w = p > .1 ? sqrt(max(0, 1 - ((p - .1) / .82) ** 2)) * .92 : .92 + (p - .1) * .45, m = (w - abs(c)) * e * k + .5;
        if (m <= 0 || p > .95) { const d = clamp(1.05 - hypot(X, Y)) * 1.6; oR = 22; oG = 12; oB = 10; oZ = 1 + (1 - f) * .5; return min(.6, d); }
        const edge = smooth(.5, .92, p + abs(c) * .28), knob = exp(-((p - .55) ** 2 + c * c) * 22), dark = smooth(-1, .55, p), g = .86 + .28 * noise(X * 3 + i * 7, Y * 9);
        const n = norm(co * tilt * (p + .3) - so * c * .7, so * tilt * (p + .3) + co * c * .7, .75 + knob * .3);
        lit(n[0], n[1], n[2], mix(116, 206, edge * .7 + knob * .3) * v * g, mix(68, 148, edge * .7 + knob * .3) * v * g, mix(40, 100, edge * .7 + knob * .3) * v * g, .14, 12);
        const s = .12 + .88 * dark; oR *= s; oG *= s; oB *= s; oZ = 1.1 + (1 - f) * .5 + p * .1; return m;
      });
      if (f > .45 && so < -.35 && rnd() < .75) snow(x + ox + co * e * .6, y + oy + so * e * .6, e * .7, .6);
    }
    drops.push([x, y - r * .7]);
  }
  function orange(x, y, r, rot) {
    shadow(x, y, r * 1.35, .65); at(x, y);
    const sq = rr(.8, .95), ca = cos(rot), sa = sin(rot), id = rr(0, 50), tx = sa * .32, ty = -ca * .32;
    stamp(0, 0, r * 1.05, (u, v) => {
      u *= 1.05; v *= 1.05; const X = u * ca + v * sa, Y = (v * ca - u * sa) / sq, a = atan2(Y, X), d = hypot(X, Y) / (1 + .035 * sin(a * 3 + id) + .02 * sin(a * 7)), c = (1 - d) * r * k * sq + .5;
      if (c <= 0) return 0;
      const f = abs((((a / TAU * 10 + id) % 1) + 1) % 1 - .5) * 2, mem = smooth(.085, .03, (1 - f) * d * .33) , pul = noise(a * 9 + id, d * 5), fl = noise(X * 5 + id, Y * 5);
      let R = mix(226, 158, d * d * .8) + pul * 34 - fl * 34, G = mix(128, 66, d * d) + pul * 34 - fl * 24, B = 18 + pul * 14;
      const m = max(mem, smooth(.13, .06, d), smooth(.8, .86, d)); R = mix(R, 238, m * .8); G = mix(G, 184, m * .8); B = mix(B, 104, m * .8);
      const rind = smooth(.9, .93, d); R = mix(R, 214, rind); G = mix(G, 96, rind); B = mix(B, 16, rind);
      const b = (pul - .5) * .5 + (d > .88 ? (d - .9) * 5 : 0), n = norm(tx + X * b, ty + Y * b, .9);
      lit(n[0], n[1], n[2], R, G, B, .2, 14); oR += R * WF * .3; oG += G * WF * .22; oZ = .95 + d * .06; return c;
    });
    cap(x, y, r * .86, .55);
  }
  function cinnamon(x, y, len, rot) {
    const ca = cos(rot), sa = sin(rot), w = .0125; shadow(x, y, len * .55, .5); at(x, y);
    const P = (a, b) => [px + (a * ca - b * sa) * k, py + (a * sa + b * ca) * k];
    for (const [b, s, z] of [[-w * 1.05, .92, .9], [w * 1.05, 1, .9], [0, .96, 1.05]]) {
      const [x0, y0] = P(-len / 2 * s, b), [x1, y1] = P(len / 2 * s, b + rr(-.004, .004)), id = rr(0, 60);
      strip(x0, y0, x1, y1, w * k, (t, u) => {
        const g = .72 + .5 * noise(t * 5 + id, u * 5 + id) - .22 * noise(t * 40, u * 9 + id), seam = abs(u + .12 + .06 * sin(t * 5 + id)), cz = sqrt(max(0, 1 - u * u)), n = seam < .3 ? u + (u + .12) * 2.4 : u;
        const m = norm(-sa * n, ca * n, max(.2, cz)), e = seam < .07 ? .35 : 1;
        lit(m[0], m[1], m[2], 186 * g * e, 104 * g * e, 54 * g * e, .1, 10); oZ = z + cz * .15; return 1;
      });
      const ex = (x1 - px) / k, ey = (y1 - py) / k;
      stamp(ex, ey, w * 1.05, (u, v) => {
        const a = (u * ca + v * sa) * 2.1, c = -u * sa + v * ca, d = hypot(a, c), m = (1 - d) * w * k * .7 + .4; if (m <= 0) return 0;
        const sp = .5 + .5 * sin(d * 15 + (c > 0 ? 1 : -1) * atan2(a, abs(c))); lit(ca * .7, sa * .7, .7, 196 * mix(.22, 1, sp), 120 * mix(.2, 1, sp), 70 * mix(.2, 1, sp), 0, 1); oZ = z + .1; return m;
      });
    }
    for (let i = -2; i < 3; i++) {
      const a = i * .0062 + .004, [x0, y0] = P(a - .002, -w * 2.15), [x1, y1] = P(a + .002, w * 2.15);
      strip(x0, y0, x1, y1, .0036 * k, (t, u) => { const c = (t - .5) * 1.6, f = .75 + .25 * sin((t * 40 + u * 2)); lit(-sa * c + ca * u * .5, ca * c + sa * u * .5, .7, 226 * f, 196 * f, 146 * f, 0, 1); oZ = 1.25; return 1; });
    }
    snow(x - sa * w * 1.5 - .02, y - abs(ca) * w * 1.7, .017, .8); snow(x + ca * len * .3, y + sa * len * .3 - w * 1.4, .015, .7);
  }
  function star(x, y, r, rot) {
    shadow(x, y, r * 1.05, .5); at(x, y);
    const arm = (a, l, w, z) => {
      const c = cos(a), s = sin(a);
      strip(px - c * l * k, py - s * l * k, px + c * l * k, py + s * l * k, w * k * 1.5, (t, u) => {
        const e = abs(t - .5) * 2, wd = .62 + .38 * smooth(.45, 1, e), m = (wd - abs(u)) * w * k * 1.5 + .4, notch = 1 - e - (1 - abs(u)) * .11;
        if (m <= 0 || notch < 0) return 0;
        const v = u / wd, g = .84 + .26 * noise(u * 7 + a * 9, t * 3) - (abs(v) < .12 ? .16 : 0) - .3 * exp(-((e - .3) ** 2) * 400);
        lit(-s * v * .8, c * v * .8, .8, 250 * g, 212 * g, 128 * g, .4, 9); oZ = z + (1 - v * v) * .04; return min(1, m);
      });
    };
    for (let i = 0; i < 4; i++) arm(rot + PI / 8 + i * PI / 4, r * .74, .0044, .95 + i * .01);
    for (let i = 0; i < 4; i++) arm(rot + i * PI / 4, r, .0056, 1.02 + i * .01);
    for (let i = 0; i < 16; i++) { // red thread woven around the centre
      const a = rot + i * PI / 8, d = r * (.27 + .05 * (i & 1)), b = a + PI / 8, f = r * (.27 + .05 * (i + 1 & 1));
      strip(px + cos(a) * d * k, py + sin(a) * d * k, px + cos(b) * f * k, py + sin(b) * f * k, max(.6, .0024 * k), (t, u) => (lit(u * .6, -u * .6, .7, 224, 34, 48, 0, 1), oZ = 1.1, 1));
    }
    snow(x - r * .1, y - r * .3, r * .22, .6); snow(x + r * .16, y - r * .24, r * .16, .55);
  }
  function bauble(x, y, r, _, [cr, cg, cb]) {
    shadow(x, y, r * 1.5, .75); at(x, y); baubles.push([x, y, r]);
    const [bx, by] = [px, py];
    strip(bx - r * .05 * k, by - r * .9 * k, bx + r * .02 * k, by - r * 1.24 * k, r * .24 * k, (t, u) => { const g = .7 + .3 * sin(u * 14); lit(u * .9, -.2, .5, 236 * g, 184 * g, 84 * g, .8, 14); oZ = 1.2; return 1; });
    stamp(0, 0, r * 1.05, (u, v) => {
      u *= 1.05; v *= 1.05; const d = u * u + v * v, a = (1 - sqrt(d)) * r * k + .5; if (a <= 0) return 0;
      const z = sqrt(max(0, 1 - d)), ex = 2 * z * u, ey = 2 * z * v, ez = 2 * z * z - 1, fr = (1 - z) ** 3; // mirrored view ray
      const fir = noise(ex * 4 + x * 40, ey * 4 + 3) ** 2 * smooth(-.5, .4, ey), sky = smooth(.35, -.75, ey) * (.55 + .45 * noise(ex * 3 + 5, ey * 3)), wh = smooth(.35, .92, ex * WX + ey * WY + (1 - ez) * .12) * (.35 + WF);
      lit(u, v, z, cr, cg, cb, 0, 1);
      const e = .16 + .55 * sky + fir * .5 + fr * .8; oR = oR * .62 + cr * e * .62; oG = oG * .62 + cg * e * .68; oB = oB * .62 + cb * e * .9;
      oR += wh * (120 + cr * .5); oG += wh * (60 + cg * .45); oB += wh * (16 + cb * .3); oR += fr * 40; oG += fr * 52; oB += fr * 78;
      const m = smooth(.955, .985, ex * LX + ey * LY + ez * LZ), h = smooth(.75, .98, ex * LX + ey * LY + ez * LZ); oR += m * 200 + h * 34; oG += m * 215 + h * 40; oB += m * 235 + h * 54;
      oZ = 1.1 + z * .55; return a;
    });
    cap(x, y - r * .06, r * .8, .5);
  }
  const sprig = (x, y, _, dir) => twig(x, y, dir, .085, 2, .82);

  const GOLD = [236, 170, 58], RUBY = [206, 30, 52], ICE = [84, 122, 226], EMERALD = [28, 150, 104];
  // [clock angle in degrees, distance across the ring 0..1, maker, size, rotation, extra]
  const LAYOUT = [
    [24, .55, berries, 5], [33, .4, bauble, .04, 0, EMERALD], [39, .72, cone, .05, 4], [43, .3, sprig, 0, 1.2],
    [67, .72, star, .094, .2], [52, .42, orange, .066, .5], [63, .28, cone, .062, 2.2], [75, .3, berries, 6], [57, .86, berries, 3, .02], [84, .66, cinnamon, .16, 1.2], [81, .3, sprig, 0, 1.9],
    [97, .5, bauble, .05, 0, ICE], [105, .72, cone, .054, 1], [108, .28, berries, 4, .024],
    [121, .66, orange, .068, 2], [133, .74, cinnamon, .18, .75], [128, .32, bauble, .056, 0, GOLD], [143, .4, cone, .066, 4], [115, .3, berries, 4, .024], [152, .7, berries, 6], [155, .3, bauble, .036, 0, RUBY],
    [207, .34, cone, .054, 2], [211, .76, berries, 6], [220, .36, bauble, .054, 0, RUBY], [230, .74, cone, .07, 1], [238, .34, orange, .062, 3], [243, .7, berries, 4, .024], [226, .3, sprig, 0, 4.4],
    [251, .4, bauble, .04, 0, ICE], [260, .6, cinnamon, .17, -1.25], [268, .34, berries, 5, .026], [275, .7, cone, .058, 5],
    [289, .38, bauble, .058, 0, GOLD], [302, .70, star, .096, .5], [314, .34, bauble, .042, 0, EMERALD], [299, .26, berries, 5], [318, .7, cone, .066, 3], [325, .34, berries, 4, .024], [333, .62, orange, .058, 1], [341, .4, berries, 3, .02]
  ];

  /* ---------- finishing: occlusion, frost, snow ---------- */
  function finish() {
    const M = N >> 1, B = new Float32Array(M * M), T = new Float32Array(M * M), w = max(2, floor(.011 * k)), iw = 1 / (2 * w + 1);
    for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) B[y * M + x] = Z[2 * y * N + 2 * x];
    for (const [src, dst, a, b] of [[B, T, 1, M], [T, B, M, 1]])
      for (let l = 0; l < M; l++) { let s = 0; const o = l * b; for (let i = 0; i < M; i++) { s += src[o + i * a]; if (i > 2 * w) s -= src[o + (i - 2 * w - 1) * a]; if (i >= w) dst[o + (i - w) * a] = s * iw; } }
    const off = floor(.009 * k), up = max(1, Math.round(.004 * k)), ph = 40 / k, fine = 150 / k, sOff = floor(.012 * k) * (N + 1);
    for (let y = 8 + 2 * off; y < N - 8; y++) for (let x = 8 + 2 * off; x < N - 8; x++) {
      const j = y * N + x, i = j * 4, h = S[j]; if (D[i + 3] < 3 && h < .3) continue;
      const z = Z[j], b = B[(y - off >> 1) * M + (x - off >> 1)] * .65 + B[(y >> 1) * M + (x >> 1)] * .35;
      let f = clamp(1.12 - (b - z) * 1.75, .16, 1.2) * (1 - .4 * clamp(S[j - sOff] - .3) * (h < .3 ? 1 : 0));
      let r = D[i] * f, g = D[i + 1] * f, l = D[i + 2] * f;
      const X = x - C, Y = y - C, rho = hypot(X, Y), side = clamp((rho / k - (1 + q) / 2) / (q - 1) * 2, -1, 1), face = -Y / rho * side;
      const ledge = z - Z[j - up * N];
      if (ledge > .05 && D[i + 3] > 120) { const fr = min(1, ledge * 5) * smooth(.4, .75, noise(x * ph * 2, y * ph * 2)) * (.3 + .65 * smooth(-.3, .8, face)); r = mix(r, 186, fr); g = mix(g, 206, fr); l = mix(l, 236, fr); }
      const n = noise(x * fine, y * fine), thr = .16 + .22 * n + .34 * noise(x * ph, y * ph) + .2 * clamp(z - b), c = smooth(thr, thr + .16, h);
      if (c > 0) {
        const e = .055 * k, nx = (S[j - 2] - S[j + 2]) * e * .25 + (n - .5) * .7, ny = (S[j - 2 * N] - S[j + 2 * N]) * e * .25 + (NT[(x * 7 + y * 131) & 4095] - .5) * .25, il = 1 / sqrt(nx * nx + ny * ny + 1);
        const key = max(0, (nx * LX + ny * LY + LZ) * il), wm = max(0, -(nx * X + ny * Y) / rho * il + .15) * warmth(rho / k), gl = NT[(x * 31 + y * 57) & 4095] > .992 ? 45 : 0;
        r = mix(r, 74 + 172 * key + 150 * wm + gl, c); g = mix(g, 98 + 156 * key + 84 * wm + gl, c); l = mix(l, 156 + 112 * key + 10 * wm + gl, c); D[i + 3] = max(D[i + 3], c * 255);
      }
      D[i] = r; D[i + 1] = g; D[i + 2] = l;
    }
  }

  /* ---------- fairy lights ---------- */
  const LIGHTS = 40;
  let bulbs, cell;
  function placeBulbs() {
    bulbs = [];
    for (let i = 0; i < LIGHTS; i++) {
      const a = PI + (.17 + (i + .5) / LIGHTS * (TAU - .34)); let best = -1, p;
      for (let m = 0; m < 9; m++) { // the free spot across the ring that keeps the cable weaving
        const o = .12 + m * .095, rho = mix(1, q, o), x = sin(a) * rho, y = -cos(a) * rho; let d = .05;
        for (const it of items) d = min(d, hypot(it.x - x, it.y - y) - (it.fn === berries ? .028 : it.fn === cinnamon ? .045 : it.fn === sprig ? 0 : it.s));
        d -= abs(o - (i & 1 ? .3 : .74)) * .035; if (d > best || !p) { best = d; p = [x, y]; }
      }
      bulbs.push(p);
    }
  }
  function cable() {
    let last;
    for (let i = 0; i < LIGHTS - 1; i++) {
      const [a, b, c, d] = [bulbs[max(0, i - 1)], bulbs[i], bulbs[i + 1], bulbs[min(LIGHTS - 1, i + 2)]];
      for (let s = 0; s < 10; s++) {
        const t = s / 10, f = m => .5 * (2 * b[m] + (c[m] - a[m]) * t + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * t * t + (3 * b[m] - a[m] - 3 * c[m] + d[m]) * t ** 3), p = [f(0), f(1)];
        if (last && (s < 3 || s > 7 || (i * 7 & 4))) { at(p[0], p[1]); strip(C + last[0] * k, C + last[1] * k, px, py, max(.6, .0026 * k), (t, u) => (lit(u * .7, -u * .7, .7, 46, 74, 52, .5, 10), oZ = .95, 1)); }
        last = p;
      }
    }
  }
  function bulbBodies() {
    for (const [x, y] of bulbs) {
      at(x, y); shadow(x, y, .02, .5);
      stamp(0, 0, .0105, (u, v) => { const d = u * u + v * v, a = (1 - sqrt(d)) * .0105 * k + .5; if (a <= 0) return 0; const z = sqrt(max(0, 1 - d)); lit(u, v, z, 255, 176, 80, .8, 30); oR += 70; oG += 40; oB += 10; oZ = 1.15; return a; });
    }
  }
  // One additive patch per bulb: the finished picture relit by that bulb alone.
  function relight(img) {
    cell = 2 * ceil(.125 * k); const h = cell / 2, id = new ImageData(cell * 8, cell * 5), P = id.data;
    const lut = Uint8Array.from({ length: 256 }, (_, v) => 255 * (v / 255) ** .72);
    bulbs.forEach(([bx, by], n) => {
      const cx = floor(C + bx * k), cy = floor(C + by * k), ox = n % 8 * cell, oy = (n >> 3) * cell;
      for (let y = -h + 1; y < h - 1; y++) for (let x = -h + 1; x < h - 1; x++) {
        const d2 = (x * x + y * y) / (h * h); if (d2 >= 1) continue;
        const j = (cy + y) * N + cx + x, i = j * 4, al = img[i + 3]; if (al < 9) continue;
        const d = sqrt(x * x + y * y) + 1, rel = clamp(.62 - ((Z[j + 1] - Z[j - 1]) * x + (Z[j + N] - Z[j - N]) * y) / d * 2.4, .12, 1.7), f = (1 - d2) ** 2 / (.32 + d2 * 7) * rel * al / 255;
        const r = min(255, lut[img[i]] * f * 1.15), g = min(255, lut[img[i + 1]] * f * .62), b = min(255, lut[img[i + 2]] * f * .22), m = max(r, g, b, 1), o = ((oy + y + h) * cell * 8 + ox + x + h) * 4;
        P[o] = r / m * 255; P[o + 1] = g / m * 255; P[o + 2] = b / m * 255; P[o + 3] = m;
      }
    });
    return id;
  }

  /* ---------- velvet bow: ribbon surfaces, rasterised with a z-buffer ---------- */
  const TAIL = .29, BOW = 1.14;
  function ribbon(w, h, scale, ox, oy, parts) { // w, h in u; origin ox, oy
    const W = ceil(w * scale), H = ceil(h * scale), id = new ImageData(W, H), P = id.data, ZB = new Float32Array(W * H).fill(-9);
    for (const { f, nu, nv, len, cut, dark } of parts) {
      const V = [], w1 = nv + 1;
      for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) V.push(f(i / nu, j / nv * 2 - 1));
      const Nn = V.map((_, n) => {
        const i = floor(n / w1), j = n % w1, a = V[min(i + 1, nu) * w1 + j], b = V[max(i - 1, 0) * w1 + j], c = V[i * w1 + min(j + 1, nv)], d = V[i * w1 + max(j - 1, 0)];
        const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2], X = c[0] - d[0], Y = c[1] - d[1], Zz = c[2] - d[2];
        let m = [y * Zz - z * Y, z * X - x * Zz, x * Y - y * X]; const l = hypot(...m) || 1; return [m[0] / l, m[1] / l, m[2] / l];
      });
      const tri = (a, b, c) => {
        const [A, B, Q] = [V[a], V[b], V[c]].map(p => [(p[0] + ox) * scale, (p[1] + oy) * scale, p[2]]), ar = (B[0] - A[0]) * (Q[1] - A[1]) - (B[1] - A[1]) * (Q[0] - A[0]); if (abs(ar) < 1e-6) return;
        for (let y = max(0, floor(min(A[1], B[1], Q[1]))); y <= min(H - 1, max(A[1], B[1], Q[1])); y++) for (let x = max(0, floor(min(A[0], B[0], Q[0]))); x <= min(W - 1, max(A[0], B[0], Q[0])); x++) {
          const X = x + .5, Y = y + .5, s = ((X - A[0]) * (Q[1] - A[1]) - (Y - A[1]) * (Q[0] - A[0])) / ar, t = ((B[0] - A[0]) * (Y - A[1]) - (B[1] - A[1]) * (X - A[0])) / ar, o = 1 - s - t;
          if (s < -.001 || t < -.001 || o < -.001) continue;
          const z = A[2] * o + B[2] * s + Q[2] * t, j = y * W + x; if (z <= ZB[j]) continue;
          const g = m => (floor(a / w1) * o + floor(b / w1) * s + floor(c / w1) * t) / nu, u = g(), v = ((a % w1) * o + (b % w1) * s + (c % w1) * t) / nv * 2 - 1;
          if (cut && u > 1 - .17 * (1 - abs(v))) continue;
          let nx = Nn[a][0] * o + Nn[b][0] * s + Nn[c][0] * t, ny = Nn[a][1] * o + Nn[b][1] * s + Nn[c][1] * t, nz = Nn[a][2] * o + Nn[b][2] * s + Nn[c][2] * t;
          if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
          ZB[j] = z;
          const i = j * 4, key = max(0, nx * LX + ny * LY + nz * LZ), wm = max(0, -ny * .8 + nz * .15) * .5, rim = (1 - min(1, nz)) ** 2, gr = .93 + .14 * NT[(x * 13 + y * 97) & 4095], ao = dark(u, v, z), sheen = rim * (.35 + .65 * max(0, .5 - .5 * (nx * .6 + ny)));
          let r, gg, b2;
          if (abs(v) > .9) { const sp = max(0, nx * HX + ny * HY + nz * HZ) ** 14; r = 226 * (.3 + .75 * key + wm) + 160 * sp; gg = 164 * (.3 + .78 * key + wm * .8) + 140 * sp; b2 = 70 * (.4 + .8 * key) + 90 * sp; }
          else { r = 188 * (.2 + .78 * key + wm) + 190 * sheen; gg = 14 * (.3 + .8 * key + wm) + 62 * sheen; b2 = 36 * (.4 + .85 * key + wm * .4) + 84 * sheen; }
          P[i] = r * ao * gr; P[i + 1] = gg * ao * gr; P[i + 2] = b2 * ao * gr; P[i + 3] = 255;
        }
      };
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * w1 + j; tri(a, a + 1, a + w1); tri(a + 1, a + w1 + 1, a + w1); }
    }
    return { img: id, w, h, ox, oy };
  }
  function makeBow() {
    const T = .3, ct = cos(T), st = sin(T);
    const loop = (dir, L, Wd, rot, zo) => {
      const cr = cos(rot * dir), sr = sin(rot * dir);
      return {
        nu: 44, nv: 18, dark: (u, v) => { const e = sin(PI * u); return mix(.34, 1, smooth(.05, .55, e)) * (u > .5 ? .5 + .2 * abs(v) : 1); },
        f: (s, t) => {
          const e = sin(PI * s), X = L * e ** .85, far = X / L, w = mix(.036, Wd, smooth(.02, .85, far)) / 2, crease = (1 - far) ** .8;
          const z = cos(PI * s) * e ** .55 * .085 * (1 - .22 * t * t) + crease * .013 * cos(t * 8 + (s > .5 ? 1.5 : 0)) + .006 * sin(far * 7 + t * 2) + zo;
          const y = t * w * (1 + .05 * sin(far * 5)) + .014 * far * far, y2 = y * ct + z * st, x = dir * (X + .006 * t * t * far);
          return [x * cr - y2 * sr, x * sr + y2 * cr, z * ct - y * st];
        }
      };
    };
    const knot = { nu: 16, nv: 16, dark: (u, v) => .62 + .38 * sin(PI * u) , f: (s, t) => { const a = (s - .5) * 2.7; return [t * .031 * (1 + .22 * (1 - cos(a))) + .002 * sin(a * 3), sin(a) * .044, .125 + cos(a) * .034 + .006 * cos(t * 7 + a) - .02 * t * t]; } };
    const full = 2 * k * BOW;
    const bow = ribbon(.6, .4, full, .3, .16, [loop(-1, .205, .115, -.46, -.05), loop(1, .195, .115, -.5, -.05), loop(-1, .25, .15, .06, .03), loop(1, .255, .15, .05, .03), knot]);
    const tails = [-1, 1].map((d, n) => ribbon(.26, .36, full, .13, .02, [{
      nu: 50, nv: 12, cut: true, dark: s => mix(.35, 1, smooth(.05, .42, s)),
      f: (s, t) => { const w = mix(.018, .046, smooth(0, .28, s)), tw = .75 * sin(s * 5.4 + n * 1.3) + .2; return [d * (.012 + .062 * s + .014 * sin(s * 6 + n)) + t * w * cos(tw * .8), s * TAIL * (n ? .94 : 1.02) + t * w * d * -.16, t * w * sin(tw) + .018 * sin(s * 8.5 + n * 2 + t * .6) + .008 * cos(t * 7) * (1 - s) ** 3]; }
    }]));
    return [bow, ...tails];
  }

  function render(r, R, dpr) {
    seed = 20241224; q = R / r; k = min(r * dpr, 760);
    C = ceil(q * 1.1 * k); N = 2 * C; const img = new ImageData(N, N); D = img.data; Z = new Float32Array(N * N); S = new Float32Array(N * N);
    items.length = baubles.length = drops.length  = 0;
    for (const [deg, o, fn, s, rot, extra] of LAYOUT) { const a = deg * PI / 180, rho = mix(1, q, o); items.push({ x: sin(a) * rho, y: -cos(a) * rho, fn, s, rot, extra }); }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { // dark depth behind the twigs, so no sky shows between wheel and fir
      const d = hypot(x - C, y - C) / k, a = min(smooth(.978, .992, d), smooth(q * .97, q * .9, d)); if (a > 0) put(y * N + x, a, 9, 20, 19, -.1);
    }
    // Twigs overlap like shingles, clockwise; the seam hides under the bow.
    for (const [layer, n, lo, hi, l0, l1] of [[0, 120, .35, .95, .14, .2], [1, 104, .1, .6, .17, .25], [2, 72, 0, .3, .16, .24]]) for (let i = 0; i < n; i++) {
      const a = PI + (i + rr(-.4, .4)) / n * TAU, out = i & 1 ? 1 : -1, splay = rr(lo, hi) * out, rho = mix(1, q, .5 + out * rr(-.05, [.12, .22, .3][layer]));
      twig(sin(a) * rho, -cos(a) * rho, a - splay * (out > 0 ? 1 : .8), rr(l0, l1), layer);
    }
    placeBulbs(); cable();
    for (const i of items) i.fn(i.x, i.y, i.s, i.rot, i.extra);
    shadow(0, 1.13, .17, .6); shadow(-.15, 1.14, .14, .6); shadow(.17, 1.14, .14, .6);
    bulbBodies(); finish();
    const atlas = relight(D); D = Z = S = null;
    return { imgs: [img, atlas], half: C / k, cell, ch: cell / k, bulbs, baubles, drops, ribbons: makeBow() };
  }
  // Everything the GPU needs as bitmaps, so the page thread never touches a pixel.
  async function shoot(...a) {
    const o = render(...a), rb = o.ribbons, bmp = (i, d) => createImageBitmap(i, d && { resizeWidth: i.width >> 1, resizeHeight: i.height >> 1, resizeQuality: 'high' });
    [o.wreath, o.atlas, ...rb.pics] = await Promise.all([...o.imgs.map(i => bmp(i)), ...rb.map(r => bmp(r.img, 1))]);
    rb.forEach((r, i) => { r.img = rb.pics[i]; }); delete rb.pics; delete o.imgs;
    return o;
  }
  return { shoot, clamp, smooth, mix };
}

  const { shoot, clamp, smooth, mix } = studio(), { sin, cos, abs, max, min, exp, hypot, floor, PI } = Math, TAU = PI * 2, LIGHTS = 40, BOWY = 1.135, BOW = 1.14;

  /* ---------- glow sprites ---------- */
  const canvas = s => Object.assign(document.createElement('canvas'), { width: s, height: s });
  const sprite = (s, stops) => { const c = canvas(s), x = c.getContext('2d'), g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); stops.forEach(([p, v]) => g.addColorStop(p, v)); x.fillStyle = g; x.fillRect(0, 0, s, s); return c; };
  const GLOW = sprite(128, [[0, 'rgba(255,250,228,1)'], [.05, 'rgba(255,238,190,1)'], [.1, 'rgba(255,186,92,.7)'], [.2, 'rgba(255,146,56,.28)'], [.45, 'rgba(255,120,44,.08)'], [1, 'rgba(255,110,40,0)']]);
  const DUST = sprite(32, [[0, 'rgba(255,248,214,1)'], [.3, 'rgba(255,204,92,1)'], [.55, 'rgba(244,160,50,.35)'], [1, 'rgba(240,140,40,0)']]);
  const FLAKE = sprite(32, [[0, 'rgba(240,246,255,.95)'], [.4, 'rgba(222,234,252,.6)'], [1, 'rgba(200,218,248,0)']]);
  const GLINT = (() => { const c = canvas(96), x = c.getContext('2d'); x.globalCompositeOperation = 'lighter'; x.translate(48, 48);
    for (const [a, b, o] of [[46, 1.6, 1], [1.6, 46, 1], [16, 16, .8]]) { x.save(); x.scale(a, b); const g = x.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, `rgba(255,255,255,${o})`); g.addColorStop(.3, `rgba(235,242,255,${o * .4})`); g.addColorStop(1, 'rgba(220,234,255,0)'); x.fillStyle = g; x.fillRect(-1, -1, 2, 2); x.restore(); } return c; })();

  /* ---------- API ---------- */
  let W, want, busy, worker, e = 0, phase = 0, sway = 0, nextFall = 4, emit = 0;
  const parts = [];

  try {
    worker = new Worker(URL.createObjectURL(new Blob([`const s = (${studio})(); onmessage = async m => { const o = await s.shoot(...m.data); postMessage(o, [o.wreath, o.atlas, ...o.ribbons.map(r => r.img)]); }`])));
    worker.onmessage = m => done(m.data);
    worker.onerror = () => { worker = null; if (busy) shoot(...busy).then(done); };
  } catch { worker = null; }
  function done(o) { W = o; parts.length = 0; const same = busy.join() === want.join(); busy = null; if (!same) start(); }
  function start() { busy = want; worker ? worker.postMessage(busy) : shoot(...busy).then(done); }
  // Returns at once; until the new picture is ready the old one is drawn scaled.
  function resize(r, R, dpr) {
    const n = [r, R, dpr]; if (!(r > 0) || want && n.join() === want.join()) return;
    want = n; if (!busy) start();
  }

  const spawn = (kind, x, y, vx, vy, size, life) => { if (parts.length < 200) parts.push({ kind, x, y, vx, vy, size, life, age: 0 }); };
  function fall() {
    const [x, y] = W.drops[floor(Math.random() * W.drops.length)];
    for (let i = 0; i < 26; i++) { const c = i < 6, R = Math.random; spawn(0, x + (R() - .5) * .05, y + (R() - .5) * .015, (R() - .5) * .09, R() * .05, c ? .016 + R() * .014 : .006 + R() * .012, c ? 1.1 : 1.2 + R() * 1.4); }
  }

  function draw(ctx, cx, cy, r, R, dt, t) {
    if (!W) return;
    const { wreath, atlas, half, cell, ch, bulbs, baubles, ribbons: [bow, ...tails] } = W;
    const calm = window.REDUCED, P = window.POINTER;
    e += (clamp(api.energy) - e) * (1 - exp(-dt * 4)); phase = (phase + dt * (.12 + .78 * e * e)) % 1; sway += dt * (1.1 + 1.6 * e);
    ctx.save(); ctx.translate(cx, cy); ctx.scale(r, r); ctx.imageSmoothingEnabled = true;
    ctx.drawImage(wreath, -half, -half, 2 * half, 2 * half);

    ctx.globalCompositeOperation = 'lighter';
    const chase = calm ? 0 : smooth(.04, .3, e);
    bulbs.forEach(([x, y], i) => {
      const idle = .62 + .2 * sin(t * (calm ? .3 : .7 + i % 5 * .17) + i * 2.4) + .14 * sin(t * (calm ? .2 : 1.9 + i % 3 * .3) + i * 5.1);
      // Three comets with long tails: each bulb stays below 3 flashes per second.
      const f = (phase * 3 - i / LIGHTS * 3 + 9) % 1, run = .16 + .84 * exp(-f * 3.4) * smooth(0, .06, f);
      const I = min(1, mix(idle + (calm ? .15 * e : 0), run, chase)), s = .13 + .19 * I;
      ctx.globalAlpha = I; ctx.drawImage(atlas, i % 8 * cell, (i >> 3) * cell, cell, cell, x - ch / 2, y - ch / 2, ch, ch);
      ctx.globalAlpha = .25 + .75 * I; ctx.drawImage(GLOW, x - s / 2, y - s / 2, s, s);
    });

    const mx = clamp(P.x, -1, 1), my = clamp(P.y, -1, 1);
    baubles.forEach(([x, y, b], i) => {
      const gx = x + b * (-.2 + .42 * mx), gy = y + b * (-.28 + .4 * my), near = exp(-((mx + .35 - cos(i * 2.1) * .7) ** 2 + (my + .2 - sin(i * 2.1) * .6) ** 2) * 4), s = b * (.8 + 1.5 * near);
      ctx.globalAlpha = .4 + .6 * near; ctx.drawImage(GLINT, gx - s / 2, gy - s / 2, s, s);
    });

    if (!calm) {
      emit += dt * 150 * smooth(.5, 1, e);
      for (; emit > 1; emit--) { const a = Math.random() * TAU, rho = mix(1.02, R / r, Math.random()), v = .55 + Math.random() * .9; spawn(1, cos(a) * rho, sin(a) * rho, -sin(a) * v + cos(a) * .25, cos(a) * v + sin(a) * .25, .02 + Math.random() * .03, .5 + Math.random() * .7); }
      nextFall -= dt * (1 + 2.5 * e); if (nextFall < 0) { fall(); nextFall = 5 + Math.random() * 7; }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1; ctx.save(); ctx.translate(0, BOWY); ctx.scale(BOW, BOW);
    tails.forEach((T, n) => { // sheared slices: a wave runs down the ribbon without steps in its edge
      const H = T.img.height, h = T.h / 18, amp = calm ? .25 : 1;
      const off = s => amp * s ** 1.4 * (.026 * sin(sway - s * 2.6 + n * .9) + .012 * sin(sway * 1.7 - s * 4 + n * 2) + .02 * e * sin(sway * 2.3 - s * 5));
      for (let i = 0; i < 18; i++) {
        const a = off(i / 18), y0 = floor(i / 18 * H), y1 = min(H, floor((i + 1) / 18 * H) + 1);
        ctx.save(); ctx.transform(1, 0, (off((i + 1) / 18) - a) / h, 1, a - T.ox, y0 / H * T.h - T.oy);
        ctx.drawImage(T.img, 0, y0, T.img.width, y1 - y0, 0, 0, T.w, (y1 - y0) / H * T.h); ctx.restore();
      }
    });
    ctx.drawImage(bow.img, -bow.ox, -bow.oy, bow.w, bow.h); ctx.restore();

    for (let i = parts.length; i--;) {
      const p = parts[i]; p.age += dt; if (p.age > p.life) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; }
      const f = p.age / p.life, d = exp(-dt * (p.kind ? 1.6 : 1.1)); p.vx *= d; p.vy = p.vy * d + dt * (p.kind ? .5 : .42); p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.kind) { const v = hypot(p.vx, p.vy), c = p.vx / v, s = p.vy / v, l = p.size * (1 + v * 2.2); ctx.globalAlpha = (1 - f * f) * (.7 + .3 * sin(t * 12 + i)); ctx.save(); ctx.transform(c, s, -s, c, p.x, p.y); ctx.drawImage(DUST, -l / 2, -p.size / 2, l, p.size); ctx.restore(); }
      else { const s = p.size * (1 + f * .9); ctx.globalAlpha = (1 - f) ** .7 * .9; ctx.drawImage(FLAKE, p.x - s / 2, p.y - s / 2, s, s); }
    }
    ctx.restore();
  }

  const api = { resize, draw, energy: 0 };
  return api;
})();
