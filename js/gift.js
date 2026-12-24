// Gift: real-time 3D present (raw WebGL2). Box space: 1 unit = box width, y up, box stands on y = 0.
(() => {
  const H = 0.74, SKIRT = 0.145, TOP = H + 0.015, DIST = 5.2;
  const LAND = 0.36, BURST = 1.72, NAME = 1.9, LID_AIR = 1.2, CLOSE = 0.5;
  const NPUFF = 150, NSPARK = 520, NDUST = 190, NSTAR = 20, DS = 0.02, ACROSS = 5, STRIDE = 12;
  const KEY = norm([0.62, 0.95, 0.62]);

  let canvas, gl, G = null, pending = null, parallel, W = 1, HH = 1, dpr = 1;
  let state = 'idle', T = 0, closing = 0, tint = [1, 0, 0], reduced = false, openRes = null, closeRes = null, closeP = null, ribbonDirty = true;

  // ---------- maths ----------
  function norm(v) { const l = Math.hypot(...v) || 1; return v.map(c => c / l); }
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
  const mix = (a, b, k) => a + (b - a) * k;
  function mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  }
  // translate * rotZ * rotX * rotY * scale
  function trs(x, y, z, rx, ry, rz, sx, sy) {
    const a = Math.cos(rx), b = Math.sin(rx), c = Math.cos(ry), d = Math.sin(ry), e = Math.cos(rz), f = Math.sin(rz);
    return new Float32Array([
      (e * c - f * b * d) * sx, (f * c + e * b * d) * sx, -a * d * sx, 0,
      -f * a * sy, e * a * sy, b * sy, 0,
      (e * d + f * b * c) * sx, (f * d - e * b * c) * sx, a * c * sx, 0,
      x, y, z, 1]);
  }
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // ---------- shaders ----------
  const COMMON = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DShadow;
const vec3 GOLD = vec3(1., .55, .19);
vec3 tone(vec3 c) { c = c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14); return pow(clamp(c, 0., 1.), vec3(1. / 2.2)); }
`;
  const SHADOW = `
uniform sampler2DShadow uShadow; uniform mat4 uLightVP;
float shade(vec3 p, float rad) {
  vec4 q = uLightVP * vec4(p, 1.); vec3 s = q.xyz * .5 + .5;
  if (any(greaterThan(abs(s.xy - .5), vec2(.49)))) return 1.;
  float a = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))) * 6.283, sum = 0.;
  for (int i = 0; i < 10; i++) {
    float r = sqrt((float(i) + .5) / 10.) * rad, t = a + float(i) * 2.39996;
    sum += textureLod(uShadow, vec3(s.xy + r * vec2(cos(t), sin(t)), s.z - .0025), 0.);
  }
  return sum / 10.;
}`;
  const SOLID_VS = COMMON + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec4 aTan; layout(location=3) in vec2 aUv;
uniform mat4 uVP, uModel, uLidM; uniform mat3 uYaw; uniform vec3 uCam; uniform vec2 uJig;
out vec3 vP, vN, vT, vV, vO; out vec2 vUv; flat out int vMat;
void main() {
  vec3 p = aPos; vO = p; vMat = int(aTan.w + .5); mat4 M = uModel;
  if (vMat == 2) { float h = max(p.y - ${TOP}, 0.); p.y += h * uJig.x; p.x += h * h * uJig.y; if (aPos.y > ${(H - SKIRT - 0.012).toFixed(4)}) M = uLidM; }
  vec4 w = M * vec4(p, 1.); vP = w.xyz;
  mat3 m = uYaw * mat3(M); vN = m * aNrm; vT = m * aTan.xyz; vV = uYaw * (uCam - vP); vUv = aUv;
  gl_Position = uVP * w;
}`;
  const SOLID_FS = COMMON + SHADOW + `
in vec3 vP, vN, vT, vV, vO; in vec2 vUv; flat in int vMat; out vec4 o;
uniform sampler2D uPat, uNoise; uniform vec3 uTint; uniform float uGlow, uLeak, uTime, uIsLid; uniform mat3 uYaw;
const vec3 KEY = normalize(vec3(.62, .95, .62)), MOON = normalize(vec3(-.72, .62, -.38));
vec3 env(vec3 d, float r) {
  vec3 c = mix(vec3(.13, .19, .40), vec3(.02, .045, .15), smoothstep(-.1, .9, d.y));
  c = mix(c, vec3(.20, .24, .36), smoothstep(.1 + r * .4, -.25 - r * .4, d.y));
  float az = atan(d.x, d.z), wd = .06 + r * .35;
  float win = mix(smoothstep(.25, .85, sin(az * 9. + 1.)) * (.5 + .5 * sin(az * 2.3)), .3, smoothstep(.1, .5, r));
  c += vec3(1.9, .95, .36) * win * exp(-pow((d.y - .1) / wd, 2.)) / (1. + r * 2.);
  c += vec3(.95, .66, .40) * smoothstep(.35, 1., d.z) * exp(-pow((d.y + .12) / (.38 + r * .3), 2.));
  c += vec3(3.4, 2.6, 1.7) * pow(max(dot(d, KEY), 0.), mix(70., 4., sqrt(r))) * mix(1., .22, r);
  c += vec3(.9, 1.35, 2.5) * pow(max(dot(d, MOON), 0.), mix(60., 4., sqrt(r))) * mix(1., .25, r);
  return c;
}
vec3 F0, ALB, N, TT, BB, V; vec2 AX;
vec3 lit(vec3 L, vec3 col, float sh) {
  float nl = dot(N, L); if (nl <= 0.) return vec3(0.);
  vec3 h = normalize(L + V); float nh = dot(N, h), lh = max(dot(L, h), .05);
  vec2 q = vec2(dot(TT, h), dot(BB, h)) / AX; float d = dot(q, q) + nh * nh;
  float D = 1. / (3.1416 * AX.x * AX.y * d * d);
  vec3 F = F0 + (1. - F0) * pow(1. - lh, 5.);
  return col * sh * nl * (ALB / 3.1416 + min(D * .25 / (lh * lh), 14.) * F);
}
void main() {
  V = normalize(vV); N = normalize(vN); TT = normalize(vT - N * dot(vT, N)); BB = cross(TT, N);
  if (vMat >= 2 && dot(N, V) < 0.) N = -N;
  vec3 Lg = uYaw * (vec3(0., .55, 0.) - vP); float dg = dot(Lg, Lg); Lg /= sqrt(dg);
  float ao = 1., metal = 0., spec = .04; vec3 base, emit = vec3(0.);
  if (vMat == 1) {                       // inside of the box: a glowing golden lining
    float dep = uIsLid > .5 ? 0. : 1. - vO.y / ${H};
    float sw = texture(uNoise, vO.xz * .045 + vec2(uTime * .006, vO.y * .06)).r;
    base = vec3(.34, .17, .05); AX = vec2(.6);
    emit = uIsLid > .5 ? vec3(0.) : uGlow * mix(vec3(.80, .26, .03) * .5, vec3(1.0, .43, .14), smoothstep(.05, 1.05, dep + sw * .5 - .2));
    ao = .35;
  } else if (vMat == 0) {                // wrapping paper with debossed foil
    vec2 uv = vUv * 2., e = vec2(1. / 256., 0.);
    vec4 p = texture(uPat, uv); float m = smoothstep(.3, .7, p.r);
    vec2 g = vec2(texture(uPat, uv + e.xy, 1.).r - texture(uPat, uv - e.xy, 1.).r, texture(uPat, uv + e.yx, 1.).r - texture(uPat, uv - e.yx, 1.).r);
    vec2 wr = texture(uNoise, vUv * .11).rg - .5, fib = texture(uNoise, vUv * 3.7).rg - .5;
    N = normalize(N + (TT * g.x + BB * g.y) * .38 + (TT * wr.x + BB * wr.y) * .07 + (TT * fib.x + BB * fib.y) * .05 * (1. - m));
    vec2 ang = p.ba * 2. - 1.; float th = .5 * atan(ang.y, ang.x);
    vec3 t0 = normalize(TT - N * dot(TT, N)), b0 = cross(t0, N);
    TT = t0 * cos(th) + b0 * sin(th); BB = cross(TT, N);
    vec3 foil = mix(uTint, vec3(1., .84, .58), .85);
    base = mix(pow(uTint, vec3(1.35)) * .86, foil, m); metal = m * .72; AX = mix(vec2(.38), vec2(.42, .13), m); 
    if (uIsLid < .5) {
      float below = ${(H - SKIRT).toFixed(4)} - vO.y;
      ao = mix(.35, 1., smoothstep(-.02, .45, vO.y)) * mix(1., .55, exp(-max(below, 0.) * 16.) * (1. - uGlow));
      float st = texture(uNoise, vec2(vUv.x * 1.25, uTime * .35)).g, lk = uLeak * (below > 0. ? 1. : exp(below * 60.));
      emit += GOLD * lk * (exp(-max(below, 0.) * 34.) * 5. + exp(-max(below, 0.) * 7.) * st * st * 2.2);
      emit += mix(GOLD, vec3(1., .75, .4), .4) * uGlow * m * smoothstep(-.1, ${H}, vO.y) * .85;   // lantern-like foil
      emit += uTint * GOLD * uGlow * .16 * smoothstep(.0, ${H}, vO.y);
    }
    vec2 cell = floor(vUv * 150.); vec4 r = texture(uNoise, (cell + .5) / 128.);
    vec3 gn = normalize(N + (TT * (r.r - .5) + BB * (r.g - .5)) * 1.5);
    emit += foil * m * pow(max(dot(gn, normalize(KEY + V)), 0.), 220.) * 5.;
  } else if (vMat == 2) {                // satin ribbon
    float pinch = vUv.x, v = vUv.y, fw = fwidth(v);
    N = normalize(N + BB * (sin(v * 11. + pinch * 2.) * pinch * .55 + sin(v * 70.) * .05 * smoothstep(.03, .012, fw)));
    base = mix(vec3(.94, .47, .075), vec3(1., .70, .26), smoothstep(.82, .87, abs(v)));
    metal = .62; AX = vec2(.27, .62); ao = 1. - .5 * pinch;
  } else { base = uTint; AX = vec2(.4); spec = .06; }
  F0 = mix(vec3(spec), base, metal); ALB = base * (1. - metal);
  float sh = shade(vP + transpose(uYaw) * normalize(vN) * sign(dot(vN, V)) * .012, .006);
  vec3 c = lit(KEY, vec3(5.4, 4.2, 3.0) * mix(.55, 1., ao), sh) + lit(MOON, vec3(1.2, 2.0, 3.6), 1.);
  c += lit(Lg, GOLD * 5. * uGlow / (.35 + dg), vMat == 1 && uIsLid < .5 ? 0. : 1.);
  if (vMat == 2) c += base * max(dot(-N, KEY), 0.) * sh * .5;
  float r = sqrt(max(AX.x, AX.y) * min(AX.x, AX.y)), nv = max(dot(N, V), 0.);
  vec3 F = F0 + (max(vec3(1. - r), F0) - F0) * pow(1. - nv, 5.);
  c += ao * (F * env(reflect(-V, N), r) * mix(.55, 1., sh) + ALB * (env(N, 1.) * .55 + .03));
  o = vec4(tone(c * .82 + emit), 1.);
}`;
  const FLOOR_FS = COMMON + SHADOW + `
in vec3 vP; out vec4 o; uniform sampler2D uNoise; uniform float uGlow, uLeak, uTime, uLift, uAlpha;
void main() {
  float r = length(vP.xz * vec2(.92, 1.)), a = smoothstep(1.95, .35, r); a *= a * uAlpha * .9;
  vec2 q = abs(vP.xz) - .5; float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.);
  float n = texture(uNoise, vP.xz * .06).r + .5 * texture(uNoise, vP.xz * .17).g;
  float sh = shade(vP + vec3(0., .01, 0.), .013);
  float occ = 1. - .8 * exp(-max(d, 0.) * 6.) / (1. + uLift * 9.);
  vec3 c = vec3(.045, .085, .21) * (.85 + .3 * n) * occ + vec3(.165, .23, .35) * sh * (.8 + .2 * n) * occ;
  float st = texture(uNoise, vec2(atan(vP.x, vP.z) * .9, uTime * .25)).g;
  c += GOLD * (uLeak * exp(-max(d, 0.) * 2.6) * st * .9 + uGlow * (exp(-max(d, 0.) * 2.2) * .30 + .05));
  vec4 g = texture(uNoise, floor(vP.xz * 90.) / 128.);
  c += vec3(.8, .9, 1.) * step(.985, g.b) * g.r * .5 * (.3 + sh);
  o = vec4(tone(c) * a, a);
}`;
  // Raymarched at quarter resolution: shafts leave a point deep in the box through its square opening; the flying lid casts a real shadow into them.
  const VOL_FS = COMMON + `
in vec2 vQ; out vec4 o;
uniform sampler2D uNoise; uniform vec3 uCam, uR, uU, uB; uniform vec2 uRay; uniform float uGlow, uLeak, uTime, uOff, uFlash, uH; uniform mat4 uLid;
const vec3 P = vec3(0., .08, 0.);
void main() {
  vec3 rd = uR * vQ.x * uRay.x + uU * (vQ.y - uOff) * uRay.y - uB; float len = length(rd); rd /= len;
  float t0 = ${(DIST - 2.7).toFixed(1)}, t1 = ${(DIST + 2.7).toFixed(1)};
  if (rd.y < 0.) t1 = min(t1, -uCam.y / rd.y);
  vec3 a = (vec3(-.485, 0., -.485) - uCam) / rd, b = (vec3(.485, uH - .01, .485) - uCam) / rd, lo = min(a, b), hi = max(a, b);
  float ti = max(max(lo.x, lo.y), lo.z), te = min(min(hi.x, hi.y), hi.z);
  bool top = lo.y >= max(lo.x, lo.z);
  if (te > ti && ti > 0.) t1 = min(t1, top && uGlow > .01 ? te : ti);
  float tEnd = t1;
  if (uLeak <= .01) for (int i = 0; i < 4; i++) {           // only march inside the pyramid the opening can light
    float s = i < 2 ? 1. : -1.; vec3 n = (i & 1) == 0 ? vec3(s, -1.15, 0.) : vec3(0., -1.15, s);
    float q = -(dot(n, uCam - P) - .1) / dot(n, rd); if (dot(n, rd) > 0.) t1 = min(t1, q); else t0 = max(t0, q);
  }
  t1 = max(t1, t0);
  mat3 li = transpose(mat3(uLid)); vec3 lp = li * (P - uLid[3].xyz);
  ivec2 g = ivec2(gl_FragCoord.xy) & 1; float dt = (t1 - t0) / 32., t = t0 + dt * (float(g.x * 2 + (g.x ^ g.y)) + .5) * .25;
  float shaft = 0., leak = 0.; vec3 c0 = vec3(0., uH, 0.) - uCam; float tc = dot(c0, rd), halo = .793 * exp(-5. * (dot(c0, c0) - tc * tc)) * smoothstep(-.35, .35, tEnd - tc);
  for (int i = 0; i < 32; i++, t += dt) {
    vec3 X = uCam + rd * t, v = X - P; float d2 = dot(v, v);
    if (uGlow > .01 && v.y > 0.) {
      vec2 q = v.xz / v.y; float k = max(abs(q.x), abs(q.y)), soft = min(.02 + .16 * max(X.y - uH, 0.) + .03 * d2, .36);
      float in1 = X.y < uH ? step(max(abs(X.x), abs(X.z)), .5) : smoothstep(.76 + soft, .76 - soft, k);
      if (in1 > 0.) {
        float n = textureLod(uNoise, q * .040 + vec2(uTime * .0017, uTime * .0011), 0.).r * textureLod(uNoise, q * .075 - vec2(uTime * .0025, 0.), 0.).g;
        vec3 l = li * (X - uLid[3].xyz); float f = (.08 - lp.y) / (l.y - lp.y);
        if (f > 0. && f < 1.) { vec2 s = abs(mix(lp.xz, l.xz, f)); in1 *= smoothstep(.45, .6, max(s.x, s.y)); }
        shaft += in1 * (.05 + 16. * n * n * n) / (.6 + d2 * .42) * exp(-v.y * .22);
      }
    }
    if (uLeak > .01) {
      vec2 q = abs(X.xz) - .5; float d = length(max(q, 0.));
      float h = (X.y - ${(H - SKIRT).toFixed(4)} + d * .22) / (.02 + .17 * d);
      float s = textureLod(uNoise, vec2(atan(X.x, X.z) * .955, uTime * .12), 0.).b;
      leak += exp(-h * h) * s * s * s * exp(-d * 2.6) / (.12 + d);
    }
  }
  vec3 c = mix(GOLD, vec3(1., .80, .48), .35) * shaft * dt * uGlow * (1. + uFlash) * 1.15 + GOLD * halo * (uGlow * .30 + uLeak * .12 + uFlash * .35) + GOLD * leak * dt * uLeak * 2.6;
  c *= mix(1., .62, smoothstep(-.1, .25, vQ.y));                    // the name sits up there
  c = 1. - exp(-c); c *= smoothstep(1.02, .7, abs(vQ.x)) * smoothstep(1.02, .75, vQ.y);
  o = vec4(sqrt(c), 1.);
}`;
  const QUAD_VS = COMMON + `
out vec2 vQ; void main() { vQ = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1.; gl_Position = vec4(vQ, 0., 1.); }`;
  const COMP_FS = COMMON + `
in vec2 vQ; out vec4 o; uniform sampler2D uTex;
void main() { vec2 e = .5 / vec2(textureSize(uTex, 0)), p = vQ * .5 + .5; vec3 c = (texture(uTex, p + e).rgb + texture(uTex, p - e).rgb + texture(uTex, p + vec2(e.x, -e.y)).rgb + texture(uTex, p + vec2(-e.x, e.y)).rgb) * .25; c *= c; c += (fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))) - .5) / 255.;
  c = max(c, 0.); o = vec4(c, c.r * .12); }`;
  const POINT_VS = COMMON + `
layout(location=0) in vec4 aS; uniform mat4 uVP; uniform float uAge, uTime, uPx, uGlow, uMaxPx; uniform int uKind; uniform vec3 uTint;
out vec4 vC; out float vStar;
void main() {
  vec3 p; float s, a; float th = aS.x * 6.2832; vStar = 0.; vec3 col;
  if (uKind == 0) {                       // snow puff where the box lands
    float life = .55 + .6 * aS.z, k = clamp(uAge / life, 0., 1.), e = 1. - pow(1. - k, 3.);
    float r = .55 + e * (.35 + .75 * aS.y); p = vec3(sin(th) * r, .04 + e * .34 * aS.w * aS.w + .02, cos(th) * r);
    s = .05 + .17 * e * (.4 + aS.z); a = (1. - k) * (1. - k) * .17 * step(0., uAge); col = vec3(.78, .86, 1.);
  } else if (uKind == 1) {                // spark burst
    float life = 1.1 + 2.2 * aS.z, k = clamp(uAge / life, 0., 1.), dr = 1.9;
    float sp = 1.6 + 6.6 * aS.w * aS.w, tilt = .62 * sqrt(aS.y), f = (1. - exp(-dr * uAge)) / dr;
    vec3 dir = vec3(sin(th) * sin(tilt), cos(tilt), cos(th) * sin(tilt));
    p = vec3(0., .55, 0.) + vec3(sin(th * 7.), 0., cos(th * 5.)) * .25 + dir * sp * f; p.y -= .42 * (uAge - f);
    p.xz += .06 * vec2(sin(uAge * 3. + th * 9.), cos(uAge * 2.6 + th * 11.)) * uAge;
    float big = step(.86, fract(aS.x * 91.7)); vStar = big;
    float tw = .55 + .45 * sin(uAge * (9. + 14. * aS.y) + th * 13.);
    s = mix(.022, .11, big) * (.6 + .8 * aS.y); a = smoothstep(0., .05, uAge) * (1. - k) * tw * step(0., uAge);
    col = mix(vec3(1., .72, .30), vec3(1., .95, .82), fract(aS.x * 37.)); if (fract(aS.x * 53.) > .84) col = mix(uTint, vec3(1.), .25);
  } else {                                // motes that keep rising
    float life = 4. + 5. * aS.z, k = fract(uTime / life + aS.w), h = pow(k, .8);
    float r = (.12 + .9 * h * aS.y); p = vec3(sin(th + k * 1.6) * r, .45 + 1.9 * h, cos(th + k * 1.6) * r);
    p.x += .07 * sin(uTime * .7 + th * 5.);
    float big = step(.9, fract(aS.x * 91.7)); vStar = big;
    s = mix(.024, .10, big); a = smoothstep(0., .12, k) * smoothstep(1., .5, k) * (.45 + .55 * sin(uTime * (1. + 2. * aS.y) + th * 13.)) * uGlow * .85;
    col = mix(vec3(1., .72, .32), vec3(1., .92, .75), aS.y);
  }
  gl_Position = uVP * vec4(p, 1.); float px = s * uPx / gl_Position.w;
  a *= min(1., px / 1.6); gl_PointSize = clamp(px * 2., 3., uMaxPx); vC = vec4(col, a);
}`;
  const POINT_FS = COMMON + `
in vec4 vC; in float vStar; out vec4 o; uniform int uKind;
void main() {
  vec2 q = gl_PointCoord * 2. - 1.; float r2 = dot(q, q);
  if (uKind == 0) { float a = vC.a * pow(max(1. - r2, 0.), 1.5); o = vec4(vC.rgb * a, a); return; }
  float g = exp(-r2 * 5.) - .0067;
  if (vStar > .5) { vec2 k = abs(q); g = exp(-r2 * 60.) * 1.3 + exp(-r2 * 7.) * .16 + max(0., 1. - k.x) * exp(-k.y * 34.) * .8 * (1. - k.x) + max(0., 1. - k.y) * exp(-k.x * 34.) * .8 * (1. - k.y); }
  g = max(g, 0.) * vC.a; o = vec4(vC.rgb * g, g * .4);
}`;

  // ---------- geometry ----------
  // Lofts a rounded square along a profile of [halfSize, y, normalOut, normalUp, material].
  function loft(profile) {
    const v = [], idx = [], n = 25, R = 0.022;
    for (const [a, y, no, ny, mat] of profile) for (let i = 0; i < n; i++) {
      const j = i % (n - 1), k = (j / 6 | 0) + 2, th = (k + (j % 6) / 5) * Math.PI / 2, mid = (k + 0.5) * Math.PI / 2;
      const r = Math.min(R, a), c = Math.cos(th), s = Math.sin(th), cx = Math.sign(Math.cos(mid)) * (a - r), cz = Math.sign(Math.sin(mid)) * (a - r);
      const x = cx + r * c, z = cz + r * s, top = Math.abs(ny) > 0.9;
      const u = i === n - 1 ? 4 : k - 2 + (j % 6) / 5 * 0.035;
      v.push(x, y, z, c * no, ny, s * no, top ? 1 : -s, 0, top ? 0 : c, mat, top ? x : u, top ? z : y);
    }
    for (let p = 0; p < profile.length - 1; p++) for (let i = 0; i < n - 1; i++) {
      const q = p * n + i; idx.push(q, q + 1, q + n, q + 1, q + n + 1, q + n);
    }
    return { v: new Float32Array(v), i: new Uint16Array(idx) };
  }
  const bevel = (a, y, b, mat) => [0, 1, 2, 3, 4].map(i => { const t = i / 4 * Math.PI / 2; return [a - b + b * Math.cos(t), y - b + b * Math.sin(t), Math.cos(t), Math.sin(t) * 0.89, mat]; });
  const boxProfile = () => [[0.5, 0, 1, 0, 0], ...bevel(0.5, H, 0.009, 0), [0.482, H, 0, 1, 0], [0.482, H, -1, 0, 1], [0.482, 0.03, -1, 0, 1], [0.482, 0.03, 0, 1, 1], [0, 0.03, 0, 1, 1]];
  const lidProfile = () => {
    const a = 0.53, h = SKIRT + 0.015;
    return [[0, h, 0, 1, 0], [a - 0.013, h, 0, 1, 0], ...bevel(a, h, 0.013, 0).reverse(), [a, 0, 1, 0, 0], [a, 0, 0, -1, 0], [a - 0.018, 0, 0, -1, 0], [a - 0.018, 0, -1, 0, 1], [a - 0.018, SKIRT, -1, 0, 1], [a - 0.018, SKIRT, 0, -1, 1], [0, SKIRT, 0, -1, 1]];
  };
  function starMesh() {
    const v = [], idx = [], p = i => { const r = i % 2 ? 0.42 : 1, a = i * Math.PI / 5; return [r * Math.sin(a), r * Math.cos(a), 0]; };
    for (const z of [0.26, -0.26]) for (let i = 0; i < 10; i++) {
      const a = p(i), b = p(i + 1), c = [0, 0, z], n = norm(cross([a[0], a[1], -z], [b[0], b[1], -z])), s = Math.sign(n[2] * z);
      for (const q of [a, b, c]) { idx.push(v.length / STRIDE); v.push(...q, n[0] * s, n[1] * s, n[2] * s, 1, 0, 0, 3, 0, 0); }
    }
    return { v: new Float32Array(v), i: new Uint16Array(idx) };
  }

  // A ribbon strip lives on a path: its rest shape on the box, then a spiral up and away. Untying = sliding along that path.
  const KNOT = [0, TOP + 0.05, 0];
  let strips = [], ribbonV, ribbonI;
  function strip(kind, az, pts, rings, width) {
    const last = pts[pts.length - 1], all = pts.slice(), twist = 2.5 + rnd() * 2, turn = 1.1 + rnd() * 0.7, spread = 0.26 + rnd() * 0.22, dir = rnd() < 0.5 ? -1 : 1;
    const exit = l => { const a = az + dir * turn * l, r = spread * l * (0.5 + 0.35 * l); return [last[0] + Math.sin(a) * r, last[1] + l * (0.8 + 0.12 * l), last[2] + Math.cos(a) * r]; };
    for (let l = 0.04; l < 4.4; l += 0.04) {
      const p = exit(l), q = exit(l + 0.02), t = norm([q[0] - p[0], q[1] - p[1], q[2] - p[2]]);
      const a = norm(cross(t, [Math.cos(az), 0, -Math.sin(az)])), b = cross(t, a), w = twist * l * dir, k = smooth(0, 0.5, l);
      all.push([...p, ...[0, 1, 2].map(i => mix(last[3 + i], a[i] * Math.sin(w) - b[i] * Math.cos(w), k)), mix(last[6], 1, smooth(0, 0.3, l)) * smooth(4.4, 2.2, l), 0]);
    }
    const tab = []; let acc = 0, next = 0, base = 0;
    for (let i = 0; i < all.length - 1; i++) {
      const a = all[i], b = all[i + 1], d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      for (; next < acc + d; next += DS) { const k = (next - acc) / d; for (let c = 0; c < 8; c++) tab.push(mix(a[c], b[c], k)); }
      acc += d; if (i === pts.length - 2) base = acc;
    }
    strips.push({ kind, tab: new Float32Array(tab), n: tab.length / 8, base, rings, width, lag: rnd() * 0.12, ph: rnd() * 6.28, start: 0 });
  }
  function buildStrips() {
    seed = 11; strips = [];
    const frame = a => [[Math.sin(a), 0, Math.cos(a)], [Math.cos(a), 0, -Math.sin(a)]];
    for (let i = 0; i < 4; i++) {        // straps
      const az = i * Math.PI / 2, [e, s] = frame(az), g = 0.007, y1 = H - SKIRT;
      let p = [[0.5 + g, 0.004], [0.5 + g, 0.3], [0.5 + g, y1 - 0.02], [0.53 + g, y1 - 0.004], [0.53 + g, y1 + 0.06], [0.53 + g, TOP + g], [0.45, TOP + g], [0.2, TOP + g], [0, TOP + g]];
      for (let k = 0; k < 3; k++) p = [p[0], ...p.slice(0, -1).flatMap((a, j) => { const b = p[j + 1]; return [[mix(a[0], b[0], 0.25), mix(a[1], b[1], 0.25)], [mix(a[0], b[0], 0.75), mix(a[1], b[1], 0.75)]]; }), p[p.length - 1]];
      strip(0, az, p.map(([r, y]) => [e[0] * r, y, e[2] * r, ...s, 1, 0]), 44, 0.075);
    }
    const loop = (az, el, L, B, w, roll) => {
      const [e, s] = frame(az), up = [0, 1, 0], pts = [];
      const sr = s.map((c, i) => c * Math.cos(roll) + up[i] * Math.sin(roll));
      for (let i = 0; i <= 40; i++) {
        const u = i / 40, si = Math.sin(Math.PI * u), x = L * (1 - Math.cos(2 * Math.PI * u)) / 2, y = -B * Math.sin(2 * Math.PI * u) * Math.pow(si, 0.45) - 0.10 * x * x;
        const r = x * Math.cos(el) - y * Math.sin(el), h = x * Math.sin(el) + y * Math.cos(el), pin = Math.pow(1 - si, 1.6);
        pts.push([KNOT[0] + e[0] * r, KNOT[1] + h, KNOT[2] + e[2] * r, ...sr, 1 - 0.68 * pin, pin]);
      }
      strip(1, az, pts, 38, w);
    };
    for (let i = 0; i < 6; i++) loop(0.35 + i * Math.PI / 3 + (rnd() - 0.5) * 0.16, 0.33 + rnd() * 0.08, 0.45 + rnd() * 0.05, 0.13, 0.102, (rnd() - 0.5) * 0.3);
    for (let i = 0; i < 5; i++) loop(0.8 + i * Math.PI * 0.4 + (rnd() - 0.5) * 0.2, 0.86 + rnd() * 0.12, 0.33 + rnd() * 0.04, 0.105, 0.09, (rnd() - 0.5) * 0.4);
    loop(-0.5, 1.45, 0.20, 0.075, 0.07, 0.1);
    for (const [az, L] of [[-0.42, 0.34], [-1.13, 0.27], [0.33, 0.24]]) {   // tails: over the edge, then a curl
      const [e, s] = frame(az), pts = [], edge = 0.56 / Math.max(Math.abs(e[0]), Math.abs(e[2]));
      for (let i = 0; i <= 14; i++) { const k = i / 14, r = edge * k; pts.push([r, TOP + 0.05 - 0.035 * k + 0.035 * Math.sin(k * 9) * (1 - k * 0.6), 0.4 + 0.6 * smooth(0, 0.4, k)]); }
      for (let i = 1; i <= 16; i++) { const k = i / 16; pts.push([edge + 0.05 * Math.sin(k * 5.2) + 0.03 * k, TOP + 0.015 - L * k + 0.02 * k * k, 1]); }
      strip(2, az, pts.reverse().map(([r, y, w]) => [e[0] * r, y, e[2] * r, ...s, w, 1 - w]), 34, 0.07);
    }
    let start = 0; const idx = [];
    for (const p of strips) {
      p.start = start;
      for (let r = 0; r < p.rings - 1; r++) for (let c = 0; c < ACROSS - 1; c++) { const q = start + r * ACROSS + c; idx.push(q, q + 1, q + ACROSS, q + 1, q + ACROSS + 1, q + ACROSS); }
      start += p.rings * ACROSS;
    }
    ribbonV = new Float32Array(start * STRIDE); ribbonI = new Uint16Array(idx);
  }
  const ring = new Float32Array(50 * 8);
  function poseRibbon(t) {
    const loose = smooth(1.02, 1.34, t);
    for (const p of strips) {
      const k = clamp((t - 1.24 - p.lag) / 0.66), off = Math.pow(k, 2.1) * (p.base + 4.4), room = p.n - 1.001;
      const swell = p.kind === 1 ? 1 + loose * 0.16 + 0.05 * loose * Math.sin(t * 38 + p.ph) - 0.75 * smooth(0, p.base, off) : 1;
      for (let j = 0; j < p.rings; j++) {
        const s = p.base * j / (p.rings - 1) + off, f = Math.min(s / DS, room), i = f | 0, q = f - i, a = i * 8, o = j * 8;
        for (let c = 0; c < 8; c++) ring[o + c] = p.tab[a + c] + (p.tab[a + c + 8] - p.tab[a + c]) * q;
        if (s < p.base) { for (let c = 0; c < 3; c++) ring[o + c] = KNOT[c] + (ring[o + c] - KNOT[c]) * swell; }
        const whip = smooth(0, 0.8, off) * (1 - j / p.rings) * 0.07 * Math.sin(s * 9 - t * 26 + p.ph);
        ring[o] += whip * ring[o + 3]; ring[o + 1] += Math.abs(whip) * 0.5; ring[o + 2] += whip * ring[o + 5];
      }
      let w = p.start * STRIDE;
      for (let j = 0; j < p.rings; j++) {
        const o = j * 8, a = Math.max(j - 1, 0) * 8, b = Math.min(j + 1, p.rings - 1) * 8;
        let tx = ring[b] - ring[a], ty = ring[b + 1] - ring[a + 1], tz = ring[b + 2] - ring[a + 2], l = 1 / (Math.hypot(tx, ty, tz) || 1); tx *= l; ty *= l; tz *= l;
        let sx = ring[o + 3], sy = ring[o + 4], sz = ring[o + 5]; const d = sx * tx + sy * ty + sz * tz;
        sx -= d * tx; sy -= d * ty; sz -= d * tz; l = 1 / (Math.hypot(sx, sy, sz) || 1); sx *= l; sy *= l; sz *= l;
        const nx = sy * tz - sz * ty, ny = sz * tx - sx * tz, nz = sx * ty - sy * tx, wd = p.width * ring[o + 6], notch = p.kind === 2 && j === 0 ? 0.055 : 0;
        for (let c = 0; c < ACROSS; c++, w += STRIDE) {
          const v = c / (ACROSS - 1) * 2 - 1, cr = p.kind ? 0.16 * wd * (1 - v * v) : 0, sl = p.kind ? 0.34 * v : 0, nt = notch * (1 - Math.abs(v));
          ribbonV[w] = ring[o] + sx * wd * v + nx * cr + tx * nt; ribbonV[w + 1] = ring[o + 1] + sy * wd * v + ny * cr + ty * nt; ribbonV[w + 2] = ring[o + 2] + sz * wd * v + nz * cr + tz * nt;
          ribbonV[w + 3] = nx + sx * sl; ribbonV[w + 4] = ny + sy * sl; ribbonV[w + 5] = nz + sz * sl;
          ribbonV[w + 6] = tx; ribbonV[w + 7] = ty; ribbonV[w + 8] = tz; ribbonV[w + 9] = 2; ribbonV[w + 10] = ring[o + 7]; ribbonV[w + 11] = v;
        }
      }
    }
  }

  // ---------- textures ----------
  function patternTexels() {             // R foil mask, BA = doubled angle of the brushed foil direction (radial per motif)
    const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
    const x = c.getContext('2d', { willReadFrequently: true }); x.fillRect(0, 0, N, N); x.strokeStyle = x.fillStyle = '#fff'; x.lineCap = 'round'; x.lineJoin = 'round';
    const motifs = [];
    const at = (px, py, reach, rot, draw) => {
      motifs.push([px, py, reach]);
      for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) { x.save(); x.translate(px + ox, py + oy); x.rotate(rot); draw(); x.restore(); }
    };
    const line = (...p) => { x.beginPath(); x.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) x.lineTo(p[i], p[i + 1]); x.stroke(); };
    const six = f => { for (let i = 0; i < 6; i++) { f(); x.rotate(Math.PI / 3); } };
    const dot2 = (px, py, r) => { x.beginPath(); x.arc(px, py, r, 0, 7); x.fill(); };
    at(140, 140, 128, 0.12, () => six(() => {
      x.lineWidth = 7; line(0, 14, 0, 112); x.lineWidth = 5.5;
      for (const [y, l] of [[46, 24], [68, 30], [90, 18]]) line(-l * 0.87, y + l * 0.62, 0, y, l * 0.87, y + l * 0.62);
      dot2(0, 119, 7); line(-13, 22, 0, 32, 13, 22);
    }));
    at(396, 396, 122, 0.4, () => six(() => {
      x.lineWidth = 6; line(0, 30, 0, 106); line(-15, 26, 0, 52, 15, 26);
      x.beginPath(); x.moveTo(0, 60); x.lineTo(13, 80); x.lineTo(0, 114); x.lineTo(-13, 80); x.closePath(); x.fill();
      x.lineWidth = 5; line(-34, 70, -19, 34); dot2(-36, 76, 6);
    }));
    const star = (px, py, r, rot) => at(px, py, r + 6, rot, () => {
      x.beginPath(); for (let i = 0; i < 16; i++) { const q = i % 2 ? r * 0.3 : i % 4 ? r * 0.62 : r, a = i * Math.PI / 8; x.lineTo(q * Math.sin(a), q * Math.cos(a)); } x.closePath(); x.fill();
    });
    star(396, 128, 50, 0.1); star(128, 392, 50, 0.3); star(268, 262, 20, 0.2); star(8, 262, 24, 0.5); star(262, 6, 24, 0.1);
    for (const [px, py] of [[306, 60], [488, 60], [306, 208], [486, 206], [44, 312], [222, 318], [38, 470], [216, 474], [258, 130], [130, 268], [392, 264], [262, 398]]) at(px, py, 10, 0, () => dot2(0, 0, 6));
    const src = x.getImageData(0, 0, N, N).data, out = new Uint8Array(N * N * 4);
    for (let i = 0; i < N * N; i++) out[i * 4] = src[i * 4];
    for (const [px, py, reach] of motifs) for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
      const d = dx * dx + dy * dy; if (d > reach * reach) continue;
      const i = (((Math.round(py) + dy + N) % N) * N + (Math.round(px) + dx + N) % N) * 4, inv = d ? 1 / d : 0;
      out[i + 2] = 127.5 + 127.5 * (dx * dx - dy * dy) * inv; out[i + 3] = 127.5 + 127.5 * 2 * dx * dy * inv;
    }
    return [N, out];
  }

  // ---------- GL setup ----------
  function program(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); }
    gl.linkProgram(p); return p;
  }
  function linked(p) {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) + gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)).join(''));
    const u = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
    return { p, u };
  }
  function texture(w, h, internal, format, type, data, filter, wrap, mip) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return t;
  }
  function mesh(m, dynamic) {
    const vao = gl.createVertexArray(), vb = gl.createBuffer(); gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, m.v, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    [[3, 0], [3, 3], [4, 6], [2, 10]].forEach(([n, o], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, STRIDE * 4, o * 4); });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.i, gl.STATIC_DRAW);
    gl.bindVertexArray(null); return { vao, vb, n: m.i.length };
  }
  // Compiling takes most of a second, so it runs in the background; frame() picks the result up, open() waits for it if it must.
  function compile() {
    pending = {
      solid: program(SOLID_VS, SOLID_FS), depth: program(SOLID_VS, COMMON + 'void main() {}'), floor: program(SOLID_VS, FLOOR_FS),
      vol: program(QUAD_VS, VOL_FS), comp: program(QUAD_VS, COMP_FS), point: program(POINT_VS, POINT_FS),
    };
    parallel = gl.getExtension('KHR_parallel_shader_compile');
  }
  const compiled = () => !parallel || Object.values(pending).every(p => gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR));
  function build() {
    const g = {}, todo = pending; pending = null;
    try { for (const k in todo) g[k] = linked(todo[k]); } catch (e) { if (!gl.isContextLost()) console.warn('Gift: WebGL disabled', e); return; }
    Object.assign(g, {
      box: mesh(loft(boxProfile())), lid: mesh(loft(lidProfile())), star: mesh(starMesh()), ribbon: mesh({ v: ribbonV, i: ribbonI }, true),
      ground: mesh({ v: new Float32Array([[-2, -2], [2, -2], [-2, 2], [2, 2]].flatMap(([x, z]) => [x, 0, z, 0, 1, 0, 1, 0, 0, 0, x, z])), i: new Uint16Array([0, 1, 2, 1, 3, 2]) }),
      empty: gl.createVertexArray(),
    });
    const [N, px] = patternTexels(); g.pat = texture(N, N, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, px, gl.LINEAR, gl.REPEAT, true);
    const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    g.noise = texture(128, 128, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, Uint8Array.from({ length: 65536 }, () => rnd() * 256), gl.LINEAR, gl.REPEAT, true);
    g.smap = texture(1024, 1024, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null, gl.LINEAR, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    g.sfb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, g.sfb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, g.smap, 0);
    g.vfb = gl.createFramebuffer();
    g.pts = gl.createVertexArray(); gl.bindVertexArray(g.pts); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from({ length: NSPARK * 4 }, rnd), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    g.maxPx = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1];
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthFunc(gl.LEQUAL);
    G = g; sizeVolume();
    if (state === 'idle') { render(1.5); render(2.5); clear(); }   // first draws create the pipelines, so the reveal itself does not hitch
    ribbonDirty = true;
  }
  function sizeVolume() {
    if (G.vtex) gl.deleteTexture(G.vtex);
    G.vw = Math.max(1, canvas.width >> 2); G.vh = Math.max(1, canvas.height >> 2);
    G.vtex = texture(G.vw, G.vh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.LINEAR, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, G.vfb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, G.vtex, 0);
  }

  // ---------- choreography ----------
  const ringing = (x, damp, freq) => x < 0 ? 0 : Math.exp(-x * damp) * Math.cos(x * freq);
  function pose(t) {
    const x = t - LAND, hop = (a, d, h) => { const k = (x - a) / d; return k > 0 && k < 1 ? 4 * h * k * (1 - k) : 0; };
    const A = t < BURST ? Math.pow(smooth(0.74, BURST, t), 1.5) : 0;
    const y = t < LAND ? 2.9 * (1 - (t / LAND) ** 2) : hop(0.05, 0.25, 0.17) + hop(0.31, 0.12, 0.03) + A * 0.055 * Math.abs(Math.sin(t * 21));
    const sq = t < LAND ? 0.13 * t / LAND : -0.24 * ringing(x, 10, 25) - 0.07 * ringing(x - 0.31, 14, 28) + A * 0.05 * Math.sin(t * 42) - 0.24 * Math.exp(-Math.max(t - BURST, 0) * 8) * Math.sin(Math.max(t - BURST, 0) * 21);
    const rz = t < LAND ? 0.16 * (1 - t / LAND) : A * (0.05 * Math.sin(t * 47) + 0.03 * Math.sin(t * 71)), fat = 1 - sq * 0.45 + A * 0.03;
    const box = trs(A * 0.014 * Math.sin(t * 63), y, 0, A * 0.03 * Math.sin(t * 53), A * 0.05 * Math.sin(t * 38), rz, fat, 1 + sq);
    let lid;
    if (t < BURST) {
      const B = smooth(1.42, BURST, t);
      lid = mul(box, trs(B * 0.008 * Math.sin(t * 90), H - SKIRT + B * (0.02 + 0.035 * Math.abs(Math.sin(t * 34))), 0, B * 0.05 * Math.sin(t * 57), 0, B * 0.06 * Math.sin(t * 44), 1, 1));
    } else {                              // flies in an arc and ends up leaning against the right-hand wall
      const k = clamp((t - BURST) / LID_AIR), s = t - BURST - LID_AIR, lean = -1.082, wob = s > 0 ? Math.exp(-s * 7) * Math.abs(Math.sin(s * 15)) : 0;
      const spin = 1 - Math.pow(1 - k, 1.25);
      lid = trs(mix(0, 0.668, k) + 1.7 * Math.sin(Math.PI * k) * k ** 0.4 + wob * 0.05, mix(H - SKIRT, 0.468, k) + 4 * 1.4 * k * (1 - k) * (1 + 0.35 * (1 - k)) + wob * 0.04, 0.02 * k,
        -Math.PI * 2 * spin, 0.12 * spin, (lean - Math.PI * 2) * spin + wob * 0.09, 1, 1);
    }
    return { box, lid, y, jig: [ -1.1 * ringing(x - 0.03, 7, 22) * (t > LAND + 0.03) * 0.42 + (t < LAND ? 0.35 * t / LAND : 0) + A * 0.10 * Math.sin(t * 42 - 1), A * 0.5 * Math.sin(t * 47 - 0.8) ] };
  }
  const starSeeds = Array.from({ length: NSTAR }, () => Array.from({ length: 8 }, rnd));
  function starPose(s, age) {
    const th = s[0] * 6.283, k = 1.7, f = (1 - Math.exp(-k * age)) / k, up = 3.6 + 3.4 * s[1], out = 0.9 + 1.9 * s[2], vt = 0.42 + 0.3 * s[3], size = 0.034 + 0.03 * s[4];
    const y = 0.5 + (up + vt) * f - vt * age, r = 0.1 + out * f, g = size * 0.27, air = smooth(0, 0.35, y - g);
    let x = Math.sin(th) * r + 0.10 * Math.sin(age * 2.1 + th * 5) * air, z = Math.cos(th) * r + 0.08 * Math.cos(age * 1.7 + th * 3) * air;
    const m = Math.max(Math.abs(x), Math.abs(z)); if (y < H && age > 0.3 && m < 0.68) { x *= 0.68 / m; z *= 0.68 / m; }   // never land inside a wall
    return mul(trs(x, Math.max(y, g), z, 1.5708 + air * (age * (2 + 3 * s[5])), 0, air * age * (1.5 + 2 * s[7]), size, size), trs(0, 0, 0, 0, 0, s[6] * 6, 1, 1));
  }
  const starTint = i => [[1, 0.72, 0.28], [0.95, 0.9, 0.78], tint.map(c => c * 0.9 + 0.05)][i % 3];

  function render(t) {
    const w = canvas.width, h = canvas.height, idle = t - BURST;
    const q = closing, shrink = 1 - smooth(0.12, 1, q), sink = 1 - smooth(0, 0.55, q);
    const P = pose(t), ptr = window.POINTER || { x: 0, y: 0 };
    let glow = idle < 0 ? 0 : smooth(-0.02, 0.05, idle) * (0.86 + 0.09 * Math.sin(T * 1.7) + 0.05 * Math.sin(T * 2.9));
    let flash = idle < 0 ? 0 : 1.5 * Math.exp(-idle * 3.2) * smooth(0, 0.05, idle), leak = Math.pow(smooth(0.84, BURST, t), 1.4) * (0.75 + 0.25 * Math.sin(t * 57)) * (1 - smooth(0, 0.1, idle));
    let yaw = -0.52 + 0.85 * (1 - smooth(0, 1, t)) ** 2 + 0.17 * Math.sin(Math.max(idle, 0) * 0.42) + ptr.x * 0.24, pitch = 0.44 - ptr.y * 0.13, scale = 1;
    if (reduced) { glow = 0.86 * smooth(0.4, 1.5, T); flash = 0; yaw = -0.52; pitch = 0.44; scale = 0.94 + 0.06 * smooth(0, 0.8, T); }
    glow *= sink; leak *= sink; flash *= sink; yaw += q * q * 0.6;

    // camera orbits the scene; the projection is shifted so that the box centre lands at 0.5w / 0.66h
    const S = 0.262 * Math.min(w, h) * scale * Math.max(shrink, 0.001) * (1 + 0.05 * Math.sin(Math.min(q * 6, Math.PI))), off = -0.32 - 0.28 * q * q;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const R = [cy, 0, -sy], B = [sy * cp, sp, cy * cp], U = [-sy * sp, cp, -cy * sp], cam = [B[0] * DIST, 0.4 + B[1] * DIST, B[2] * DIST];
    const view = [R[0], U[0], B[0], 0, R[1], U[1], B[1], 0, R[2], U[2], B[2], 0, -dot(R, cam), -dot(U, cam), -dot(B, cam), 1];
    const px = 2 * S * DIST / w, py = 2 * S * DIST / h, n = 1, f = 12;
    const VP = mul([px, 0, 0, 0, 0, py, 0, 0, 0, -off, -(f + n) / (f - n), -1, 0, 0, -2 * f * n / (f - n), 0], view);
    const Y = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
    const L = [KEY[0] * cy + KEY[2] * sy, KEY[1], -KEY[0] * sy + KEY[2] * cy], Lx = norm(cross([0, 1, 0], L)), Ly = cross(L, Lx), e = 1 / 1.75, c0 = [0, 0.6, 0];
    const LVP = new Float32Array([Lx[0] * e, Ly[0] * e, -L[0] * 0.25, 0, Lx[1] * e, Ly[1] * e, -L[1] * 0.25, 0, Lx[2] * e, Ly[2] * e, -L[2] * 0.25, 0, -dot(Lx, c0) * e, -dot(Ly, c0) * e, dot(L, c0) * 0.25, 1]);

    const ribbon = t < 2.15;
    if (ribbon && (t > 1 || ribbonDirty)) { poseRibbon(t); gl.bindBuffer(gl.ARRAY_BUFFER, G.ribbon.vb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, ribbonV); ribbonDirty = t > 1; }
    const stars = idle > 0 ? starSeeds.map(s => starPose(s, idle)) : [];

    const use = p => { gl.useProgram(p.p); return p.u; }, bindTex = (i, tex) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex); };
    const draw = (u, m, model) => { gl.uniformMatrix4fv(u.uModel, false, model); gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0); };
    const scene = (u, full) => {
      if (full) { gl.uniform3fv(u.uTint, tint); gl.uniform1f(u.uIsLid, 0); }
      draw(u, G.box, P.box);
      if (full) gl.uniform1f(u.uIsLid, 1);
      draw(u, G.lid, P.lid);
      if (ribbon) { gl.uniform2fv(u.uJig, P.jig); gl.uniformMatrix4fv(u.uLidM, false, t < BURST ? mul(P.lid, trs(0, SKIRT - H, 0, 0, 0, 0, 1, 1)) : P.box); draw(u, G.ribbon, P.box); }
      stars.forEach((m, i) => { if (full) gl.uniform3fv(u.uTint, starTint(i)); draw(u, G.star, m); });
    };

    bindTex(2, null); gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, G.sfb); gl.viewport(0, 0, 1024, 1024); gl.clear(gl.DEPTH_BUFFER_BIT);
    let u = use(G.depth); gl.uniformMatrix4fv(u.uVP, false, LVP); scene(u, false);

    const volume = glow > 0.005 || leak > 0.005;
    bindTex(1, G.noise);
    if (volume) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, G.vfb); gl.viewport(0, 0, G.vw, G.vh); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      u = use(G.vol); gl.uniform1i(u.uNoise, 1); gl.uniform3fv(u.uCam, cam); gl.uniform3fv(u.uR, R); gl.uniform3fv(u.uU, U); gl.uniform3fv(u.uB, B);
      gl.uniform2f(u.uRay, 1 / px, 1 / py); gl.uniform1f(u.uOff, off); gl.uniform1f(u.uGlow, glow); gl.uniform1f(u.uLeak, leak); gl.uniform1f(u.uFlash, flash); gl.uniform1f(u.uTime, T); gl.uniform1f(u.uH, P.y + H * P.box[5]);
      gl.uniformMatrix4fv(u.uLid, false, P.lid); gl.bindVertexArray(G.empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    bindTex(0, G.pat); bindTex(2, G.smap);
    const common = u => { gl.uniformMatrix4fv(u.uVP, false, VP); gl.uniformMatrix4fv(u.uLightVP, false, LVP); gl.uniform1i(u.uNoise, 1); gl.uniform1i(u.uShadow, 2); gl.uniform1f(u.uGlow, glow); gl.uniform1f(u.uLeak, leak); gl.uniform1f(u.uTime, T); };
    u = use(G.solid); common(u); gl.uniform1i(u.uPat, 0); gl.uniformMatrix3fv(u.uYaw, false, Y); gl.uniform3fv(u.uCam, cam); scene(u, true);
    gl.depthMask(false);
    u = use(G.floor); common(u); gl.uniform1f(u.uLift, P.y); gl.uniform1f(u.uAlpha, (reduced ? 1 : smooth(0.05, 0.4, t)) * (1 - smooth(0.2, 0.9, q))); draw(u, G.ground, trs(0, 0, 0, 0, 0, 0, 1, 1));

    const points = (kind, count, age) => {
      const u = use(G.point); gl.uniformMatrix4fv(u.uVP, false, VP); gl.uniform1i(u.uKind, kind); gl.uniform1f(u.uAge, age); gl.uniform1f(u.uTime, T); gl.uniform1f(u.uGlow, glow);
      gl.uniform1f(u.uPx, S * DIST); gl.uniform1f(u.uMaxPx, G.maxPx); gl.uniform3fv(u.uTint, tint); gl.bindVertexArray(G.pts); gl.drawArrays(gl.POINTS, 0, count);
    };
    if (t > LAND && t < LAND + 1.2) points(0, NPUFF, t - LAND);
    if (volume) { gl.disable(gl.DEPTH_TEST); u = use(G.comp); bindTex(3, G.vtex); gl.uniform1i(u.uTex, 3); gl.bindVertexArray(G.empty); gl.drawArrays(gl.TRIANGLES, 0, 3); bindTex(3, null); gl.enable(gl.DEPTH_TEST); }
    if (idle > 0 && idle < 3.4 && !reduced && q < 0.6) points(1, NSPARK, idle);
    if (idle > 0) points(2, reduced ? 40 : NDUST, 0);
    gl.depthMask(true); gl.bindVertexArray(null);
  }

  function clear() {
    if (G) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); }
    canvas.style.visibility = 'hidden';
  }
  const settle = () => { openRes?.(); closeRes?.(); openRes = closeRes = closeP = null; };

  window.Gift = {
    init(c) {
      canvas = c; canvas.style.visibility = 'hidden'; buildStrips(); poseRibbon(0);
      gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true });
      if (!gl) return;
      canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); G = pending = null; });
      canvas.addEventListener('webglcontextrestored', compile);
      this.resize(); compile();
    },
    resize() {
      W = innerWidth; HH = innerHeight; dpr = Math.min(devicePixelRatio || 1, 1.5);
      const w = Math.round(W * dpr), h = Math.round(HH * dpr);
      if (canvas.width === w && canvas.height === h) return;
      canvas.width = w; canvas.height = h; if (G) sizeVolume();
    },
    // The timeline runs in frame() even without GL, so both promises always settle.
    frame(dt) {
      if (pending && compiled()) build();
      if (state === 'idle') return;
      T += dt;
      if (state === 'closing' && (closing += dt / CLOSE) >= 1) { state = 'idle'; clear(); settle(); return; }
      if (reduced) canvas.style.opacity = smooth(0, 0.7, T) * (1 - closing);
      if (G) render(reduced ? 60 : T);
      if (openRes && T >= (reduced ? 1.2 : NAME)) { openRes(); openRes = null; }
    },
    open(color) {
      if (pending) build();
      settle();
      tint = [1, 3, 5].map(i => Math.pow(parseInt(color.slice(i, i + 2), 16) / 255, 2.2));
      state = 'open'; T = 0; closing = 0; reduced = !!window.REDUCED; ribbonDirty = true;
      canvas.style.visibility = ''; canvas.style.opacity = reduced ? 0 : 1;
      return new Promise(r => { openRes = r; });
    },
    close() {
      if (state === 'idle') return Promise.resolve();
      if (state === 'closing') return closeP;
      openRes?.(); openRes = null; state = 'closing';
      return closeP = new Promise(r => { closeRes = r; });
    },
  };
})();
