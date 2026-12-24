// Celebration effects. Sparks and text are stateless: their paths are solved in the vertex shader,
// so a burst costs one upload and nothing per frame. Only paper confetti and smoke are simulated on the CPU.
window.Fx = (() => {
  const PEOPLE = ['#E0334F', '#F5A02C', '#1FAE7A', '#6C8CFF'];
  const GOLD = [1, .66, .24], EMBER = [1, .5, .14], ICE = [.62, .82, 1], WHITE = [1, .95, .86];
  const MAX_SPARKS = 9000, MAX_PAPER = 1100, MAX_PUFFS = 90;
  const SEG_SPARK = 9, SEG_PAPER = 22, FLASH_GAP = .36; // FLASH_GAP keeps sky flashes below 3 per second

  const { sin, cos, PI, exp, min, max, random, sqrt, hypot, floor } = Math;
  const rnd = (a, b) => a + random() * (b - a);
  const pick = a => a[floor(random() * a.length)];
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  // jewel colours look muddy as light, so push them away from their grey
  const glow = hex => { const c = rgb(hex), m = max(...c), g = min(...c) * .75; return c.map(v => (v - g) / (m - g)); };

  let canvas, gl, W = 1, H = 1, S = 1, T = 0, shown = false;
  let progSpark, progText, progPuff, progHalo, progPaper;
  let sparkBuf, textBuf, puffBuf, paperBuf, noiseTex, haloTex;

  // ---------- shaders ----------
  const HEAD = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uT, uS;
vec4 clip(vec2 p){ return vec4(p.x/uRes.x*2.-1., 1.-p.y/uRes.y*2., 0., 1.); }
const vec4 GONE = vec4(2.,2.,2.,1.);
`;
  // A tapering trail with round caps that follows P(t), whatever P is
  const STRIP = `
out vec2 vQ; out vec4 vC;
vec4 strip(float t, float len, float size, float taper, vec3 col, float heat){
  int row = gl_VertexID >> 1; float side = float(gl_VertexID & 1)*2.-1.;
  float f = clamp(float(row-1), 0., float(SEG)) / float(SEG);
  float cap = row==0 ? 1. : row==SEG+2 ? -1. : 0.;
  float ta = max(t - f*len, 0.);
  vec2 p = P(ta), d = P(ta+.012) - P(max(ta-.012, 0.));
  float l = length(d); d = l > .02 ? d/l : vec2(0.,-1.);
  float wd = size*mix(1., taper, f);
  p += (vec2(-d.y, d.x)*side + d*cap)*wd;
  float path = distance(P(t), P(max(t-len, 0.)));
  float fade = mix(1., pow(1.-f, 1.5), smoothstep(0., size*2., path));
  vQ = vec2(side, cap); vC = vec4(col*fade, heat*fade);
  return clip(p);
}`;
  const FS_SPARK = `#version 300 es
precision highp float;
in vec2 vQ; in vec4 vC; out vec4 o;
void main(){
  float d2 = dot(vQ, vQ), h = max(1.-d2, 0.);
  float core = exp(-d2*11.);
  vec3 c = vC.rgb*(core*1.35 + h*h*h*.36) + vC.a*core*vec3(1.,.93,.82);
  o = vec4(c, max(c.r, max(c.g, c.b))*.8);
}`;
  const VS_SPARK = HEAD + `const int SEG = ${SEG_SPARK};
layout(location=0) in vec4 aPos;   // origin, velocity
layout(location=1) in vec4 aLife;  // birth, life, drag, gravity
layout(location=2) in vec4 aCol;   // rgb, size
layout(location=3) in vec4 aMisc;  // trail seconds, twinkle, white heat, seed
uniform float uFade;
vec2 P(float t){
  vec2 vt = vec2(0., aLife.w/aLife.z);
  return aPos.xy + vt*t + (aPos.zw-vt)*(1.-exp(-aLife.z*t))/aLife.z;
}` + STRIP + `
void main(){
  float t = uT - aLife.x, q = t/aLife.y;
  if (t < 0. || q >= 1.) { gl_Position = GONE; return; }
  float b = 1.15*(1.-q*q*q)*smoothstep(1., .75, q)*uFade;
  float tw = .5+.5*sin(t*(17.+aMisc.w*14.)+aMisc.w*40.);
  b *= mix(1., tw*tw*1.7, aMisc.y*smoothstep(.3, .65, q));
  vec3 c = mix(aCol.rgb, aCol.rgb*vec3(1.,.62,.45), smoothstep(.45, 1., q));
  gl_Position = strip(t, aMisc.x, aCol.w*mix(1.2, .85, q), .3, c*b, b*(aMisc.z + .8*exp(-t*9.)));
}`;
  const VS_TEXT = HEAD + `const int SEG = 1;
layout(location=0) in vec4 aPos;   // target, start centre
layout(location=1) in vec4 aFly;   // burst offset, delay, duration
layout(location=2) in vec4 aLook;  // size, brightness, drip period (0 = letter spark), seed
uniform float uStop, uCalm, uFade, uGlint;
vec2 P(float t){
  float s4 = aLook.w, late = max(t-uStop, 0.); t = min(t, uStop);
  vec2 q = aPos.zw + aFly.xy*(1.-exp(-2.4*t)) + vec2(0., 34.*uS*t*t);
  float s = uCalm > .5 ? 1. : clamp((t-aFly.z)/aFly.w, 0., 1.);
  float e = s*s*s*(s*(s*6.-15.)+10.);
  vec2 to = aPos.xy, dir = to-q;
  vec2 p = mix(q, to, e) + vec2(-dir.y, dir.x)*sin(3.1416*e)*(.10+.16*sin(s4*17.));
  p += uS*.55*e*(1.-uCalm)*vec2(sin(t*1.7+s4*60.), cos(t*1.3+s4*90.));
  if (aLook.z > 0.) { float d = fract(t/aLook.z+s4)*aLook.z; p += uS*vec2(sin(d*3.+s4*50.)*7., 6.*d+26.*d*d); }
  float d = max(late - s4*.35, 0.), k = mix(1., .2, uCalm);
  p += k*uS*vec2(sin(d*4.+s4*70.)*16.*d + 14.*d, 170.*d*d*(.35+fract(s4*13.)));
  return p;
}` + STRIP + `
void main(){
  float s4 = aLook.w, arr = uT-aFly.z-aFly.w, drip = aLook.z;
  float on = uCalm > .5 ? 1. : smoothstep(0., .25, uT)*mix(.75, 1., step(0., arr));
  float tw = .5+.5*sin(uT*mix(2.2+3.*fract(s4*7.), .8, uCalm)+s4*80.);
  float b = aLook.y*on*(.8+.6*tw*tw);
  float flash = uCalm > .5 ? 0. : .8*exp(-arr*arr*22.);
  float g = (aPos.x - uGlint)/(uRes.x*.045);
  flash += .75*exp(-g*g)*step(0., arr);
  if (drip > 0.) { float d = fract(uT/drip+s4); b *= step(.3, arr)*smoothstep(.1, .25, d*drip)*(1.-d)*(.5+tw); flash = 0.; }
  float late = max(uT-uStop, 0.);
  b *= uFade*(1.+.5*step(.001, late)*tw);
  if (b < .004) { gl_Position = GONE; return; }
  vec3 c = mix(vec3(1.,.60,.16), vec3(1.,.86,.46), fract(s4*31.));
  gl_Position = strip(uT, .085, aLook.x*(1.+.35*flash), .35, c*b, b*(.22*tw+flash));
}`;
  // Glows, smoke lit by the bursts, star glints
  const VS_PUFF = HEAD + `
layout(location=0) in vec4 aPos;  // centre, radii
layout(location=1) in vec4 aCol;
layout(location=2) in vec4 aMisc; // mode, rotation, light direction
out vec2 vQ; flat out vec4 vC, vM;
void main(){
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1)*2.-1.;
  vQ = q; vC = aCol; vM = aMisc; gl_Position = clip(aPos.xy + q*aPos.zw);
}`;
  const FS_PUFF = `#version 300 es
precision highp float;
in vec2 vQ; flat in vec4 vC, vM; out vec4 o;
uniform sampler2D uTex;
float dens(vec2 q){
  float c = cos(vM.y), s = sin(vM.y);
  vec2 u = mat2(c,s,-s,c)*q*.36 + vM.y;
  return clamp(texture(uTex, u).r*1.7 - .25 - dot(q,q)*.95, 0., 1.);
}
void main(){
  float r2 = dot(vQ, vQ);
  if (vM.x < .5) {
    float g = exp(-r2*4.5)*max(1.-r2, 0.);
    float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.99,78.23)))*43758.5)-.5; // dither against banding
    o = vec4(max(vC.rgb*g*vC.a + n/255.*step(.004, g), 0.), 0.);
  } else if (vM.x < 1.5) {
    float d = dens(vQ), lit = clamp(.45 + (d - dens(vQ + vM.zw*.22))*1.6, 0., 1.4);
    float a = d*vC.a;
    o = vec4((vec3(.16,.21,.38) + vC.rgb*lit)*a, a);
  } else {
    float ray = 0.;
    for (int i=0;i<3;i++){ float a = vM.y+float(i)*1.0472; vec2 u = vec2(cos(a),sin(a));
      float al = abs(dot(vQ,u)), ac = abs(vQ.x*u.y-vQ.y*u.x);
      ray += exp(-ac*ac*2600.)*pow(max(1.-al,0.), 3.)*(i==0?1.:.55); }
    vec3 c = vC.rgb*(ray + exp(-r2*26.)*.5)*vC.a + vec3(exp(-r2*160.)*vC.a);
    o = vec4(c, 0.);
  }
}`;
  const VS_HALO = HEAD + `uniform vec4 uBox; out vec2 vQ;
void main(){ vQ = vec2(gl_VertexID & 1, gl_VertexID >> 1); gl_Position = clip(uBox.xy + vQ*uBox.zw); }`;
  const FS_HALO = `#version 300 es
precision highp float;
in vec2 vQ; out vec4 o; uniform sampler2D uTex; uniform float uFade;
void main(){ vec4 t = texture(uTex, vQ);
  o = vec4(vec3(1.,.55,.16)*t.r*.62 + vec3(.03,.05,.13)*t.g*.5, t.g*.5)*uFade; }`;

  const VS_PAPER = HEAD + `
layout(location=0) in vec4 aPos;   // x, y, z, alpha
layout(location=1) in vec4 aQuat;
layout(location=2) in vec4 aCol;   // rgb, kind
layout(location=3) in vec4 aShape; // size, aspect, bend, seed
out vec2 vQ; out vec3 vN, vC; flat out vec4 vK;
vec3 rot(vec3 v){ return v + 2.*cross(aQuat.xyz, cross(aQuat.xyz, v) + aQuat.w*v); }
void main(){
  float u = float(gl_VertexID >> 1)/${SEG_PAPER}.*2.-1., v = float(gl_VertexID & 1)*2.-1.;
  float z = aShape.x, b = aShape.z; vec3 p, n;
  if (aCol.w > 3.5) {
    float a = u*b*3.1416, r = z*(.34 - .12*u);
    p = vec3(u*z + v*z*aShape.y, cos(a)*r, sin(a)*r); n = vec3(0., cos(a), sin(a));
  } else { p = vec3(u*z, v*z*aShape.y, b*(u*u-.33)*z); n = normalize(vec3(-2.*b*u, 0., 1.)); }
  p = rot(p); vN = rot(n);
  float F = 900.*uS, s = F/(F - clamp(aPos.z, -F, F*.6) - p.z);
  vQ = vec2(u, v); vC = aCol.rgb; vK = vec4(aCol.w, aPos.w, aShape.yw);
  gl_Position = clip(aPos.xy + p.xy*s);
}`;
  const FS_PAPER = `#version 300 es
precision highp float;
in vec2 vQ; in vec3 vN, vC; flat in vec4 vK; out vec4 o;
const float PI = 3.14159265;
float cov(float d, float px){ return clamp(.5 - d/px, 0., 1.); }
void main(){
  vec3 N = normalize(vN), n = N, c = vC;
  float px = length(fwidth(vQ))*.75 + 1e-4, a = 1., r = length(vQ), th = atan(vQ.y, vQ.x), gloss = 0.;
  if (vK.x < .5) {                         // folded star: every arm has two facets
    float m = vK.w > .5 ? 5. : 8., h = PI/m, ri = vK.w > .5 ? .42 : .56;
    float f = mod(th + h, 2.*h) - h; vec2 q = r*vec2(cos(f), abs(sin(f)));
    vec2 tip = vec2(1.,0.), e = ri*vec2(cos(h), sin(h)) - tip, nn = normalize(vec2(e.y, -e.x));
    a = cov(dot(q - tip, nn), px);
    float at = th - f + sign(f)*h*.9; n = normalize(N + .75*vec3(cos(at), sin(at), 0.));
    c *= .92 + .16*smoothstep(0., px*1.5, q.y);
  } else if (vK.x < 1.5) {                 // straw star: crossed straws bound with a coloured thread
    float d = 1., sh = 0.;
    for (int i=0;i<6;i++){ float A = float(i)*PI/6.; vec2 q = vec2(cos(A)*vQ.x+sin(A)*vQ.y, abs(cos(A)*vQ.y-sin(A)*vQ.x));
      float len = i%2==0 ? .98 : .70, dd = max(q.y - .062, (abs(q.x) + q.y*1.5) - len);
      if (dd < d) { d = dd; sh = q.y/.062; } }
    a = cov(d, px); c = mix(vec3(1.,.90,.60), vec3(.88,.62,.25), sh*sh*.8);
    float ring = cov(abs(r-.33)-.035, px); c = mix(c, vC, ring); a = max(a, ring);
    gloss = .35;
  } else if (vK.x < 2.5) {                 // cut-out snowflake
    float h = PI/6., f = abs(mod(th + h, 2.*h) - h); vec2 q = r*vec2(cos(f), sin(f));
    float d = max(q.y - .055, q.x - .97);
    for (int i=0;i<3;i++){ float x0 = .30 + .24*float(i), L = .34 - .08*float(i);
      vec2 e = q - vec2(x0, 0.); float al = dot(e, vec2(.5,.866)), ac = abs(dot(e, vec2(-.866,.5)));
      d = min(d, max(ac - .048, max(al - L, -al))); }
    d = min(d, max(r*cos(f) - .24, .10 - r));
    a = cov(d, px);
  } else {                                 // foil strip, curled ribbon
    gloss = vK.x < 3.5 ? 1. : .45;
    vec2 e = clamp((1.-abs(vQ))/max(fwidth(vQ), 1e-4), 0., 1.); a = e.x*e.y;
  }
  float back = sign(N.z); n *= back;
  if (vK.x > 3.5 && back < 0.) c = mix(c, vec3(1.), .28)*.8;
  vec3 L = normalize(vec3(-.55,-.65,.6));
  float dif = max(dot(n, L), 0.), warm = max(dot(n, normalize(vec3(.35,.8,.45))), 0.);
  vec3 lit = c*(.56 + dif*vec3(.62,.66,.74) + warm*vec3(.42,.30,.14));
  vec3 R = reflect(vec3(0.,0.,-1.), n);
  float sky = smoothstep(.25, .75, dot(R, L)), hot = pow(max(dot(R, L), 0.), 24.), low = smoothstep(.5, .9, R.y);
  vec3 foil = c*(.44 + .8*sky + .4*low) + hot*vec3(1.,.95,.85)*.9;
  lit = mix(lit, foil, gloss);
  o = vec4(lit, 1.)*a*vK.y;
}`;

  function program(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) console.warn('Fx shader', gl.getShaderInfoLog(s));
    }
    gl.linkProgram(p);
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < n; i++) { const { name } = gl.getActiveUniform(p, i); u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  }
  function buffer(bytes) {
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.DYNAMIC_DRAW); return b;
  }
  // vec4 attributes only; instanced draws have no base instance, hence the byte offset
  function drawInstances(buf, vec4s, first, count, verts) {
    if (!count) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    for (let i = 0; i < 4; i++) {
      if (i >= vec4s) { gl.disableVertexAttribArray(i); continue; }
      gl.enableVertexAttribArray(i); gl.vertexAttribDivisor(i, 1);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, vec4s * 16, first * vec4s * 16 + i * 16);
    }
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, verts, count);
  }
  function use(prog, t) {
    gl.useProgram(prog.p); gl.uniform2f(prog.u.uRes, W, H); gl.uniform1f(prog.u.uT, t); gl.uniform1f(prog.u.uS, S);
  }
  function texture(source, wrap) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return t;
  }
  function noiseImage(n = 256) {
    const img = new ImageData(n, n), sum = new Float32Array(n * n);
    for (let cells = 4, amp = .5; cells <= 64; cells *= 2, amp /= 2) {
      const g = Float32Array.from({ length: cells * cells }, random), at = (x, y) => g[(y % cells) * cells + x % cells];
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const u = x / n * cells, v = y / n * cells, i = floor(u), j = floor(v);
        let a = u - i, b = v - j; a *= a * (3 - 2 * a); b *= b * (3 - 2 * b);
        sum[y * n + x] += amp * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b);
      }
    }
    sum.forEach((v, i) => { img.data[i * 4] = v * 255; img.data[i * 4 + 3] = 255; });
    return img;
  }

  // ---------- fireworks ----------
  const sparks = new Float32Array(MAX_SPARKS * 16);
  let head = 0, pending = 0, groups = [], lights = [], puffs = [], lastFlash = -9;

  function spark(x, y, vx, vy, k, g, birth, life, c, size, trail, twinkle, heat) {
    if (pending >= MAX_SPARKS) return;
    const i = (head + pending++) % MAX_SPARKS;
    sparks.set([x, y, vx, vy, birth, life, k, g, c[0], c[1], c[2], size, trail, twinkle, heat, random()], i * 16);
  }
  function commit(end) {
    gl.bindBuffer(gl.ARRAY_BUFFER, sparkBuf);
    const n = min(pending, MAX_SPARKS - head);
    gl.bufferSubData(gl.ARRAY_BUFFER, head * 64, sparks, head * 16, n * 16);
    if (pending > n) gl.bufferSubData(gl.ARRAY_BUFFER, 0, sparks, 0, (pending - n) * 16);
    groups.push({ first: head, count: pending, end });
    head = (head + pending) % MAX_SPARKS; pending = 0;
  }
  const at = (x, y, vx, vy, k, g, t) => { const vt = g / k, e = (1 - exp(-k * t)) / k; return [x + vx * e, y + vt * t + (vy - vt) * e]; };
  // random direction on a sphere, seen from the front
  const ball = () => { const z = rnd(-1, 1), a = rnd(0, 2 * PI), r = sqrt(1 - z * z); return [cos(a) * r, sin(a) * r, z]; };

  function rocket(tx, ty, burstAt) {
    const F = 1.25, k = 1.2, t0 = burstAt - F, x = tx + rnd(-.05, .05) * W, y = H * .67;
    const g = 1.5 * (y - ty) * k / (F * 1.7), vt = g / k, q = (1 - exp(-k * F)) / k;
    const vx = (tx - x) / q, vy = (ty - y - vt * F) / q + vt;
    spark(x, y, vx, vy, k, g, t0, F, GOLD, 4 * S, .2, 0, .5);
    for (let i = 0; i < 130; i++) {
      const t = F * random() * .97, p = at(x, y, vx, vy, k, g, t);
      spark(p[0], p[1], rnd(-22, 22) * S, rnd(0, 60) * S, 2, 60 * S, t0 + t, rnd(.3, 1.1), mix(EMBER, GOLD, random()), rnd(2, 3.6) * S, .07, 1, .15);
    }
    commit(burstAt + 1);
  }

  const SHAPES = {
    peony(x, y, t, c, V, b) {
      const c2 = pick([GOLD, ICE, WHITE]);
      for (let i = 0; i < 330; i++) { const d = ball(), v = V * rnd(.88, 1.03); spark(x, y, d[0] * v, d[1] * v, 2.3, 95 * S, t, rnd(1.6, 2.4), mix(c, WHITE, .12 * d[2] + .12), (4.4 + d[2]) * S * b, .2, .6, .1); }
      for (let i = 0; i < 70; i++) { const d = ball(), v = V * .4; spark(x, y, d[0] * v, d[1] * v, 2.3, 95 * S, t, rnd(1.1, 1.6), c2, 3 * S * b, .12, 1, .3); }
    },
    willow(x, y, t, c, V, b) {
      for (let i = 0; i < 150; i++) { const d = ball(), v = V * .8 * rnd(.55, 1.05); spark(x, y, d[0] * v, d[1] * v - 40 * S, 1.75, 150 * S, t, rnd(2.6, 3.9), mix(GOLD, EMBER, random()), (3 + d[2] * .6) * S * b, 1.05, .8, .1); }
    },
    ring(x, y, t, c, V, b) {
      const tilt = rnd(.25, .5), a0 = rnd(-.5, .5);
      for (let i = 0; i < 90; i++) { const a = i / 90 * 2 * PI, u = cos(a) * V, v = sin(a) * V * tilt; spark(x, y, u * cos(a0) - v * sin(a0), u * sin(a0) + v * cos(a0), 2.3, 80 * S, t, rnd(1.6, 1.9), c, (3.9 + sin(a)) * S * b, .2, .5, .15); }
      for (let i = 0; i < 110; i++) { const d = ball(), v = V * .5; spark(x, y, d[0] * v, d[1] * v, 2.3, 80 * S, t, rnd(1.2, 1.9), GOLD, 3 * S * b, .14, 1, .15); }
    },
    flake(x, y, t, c, V, b) {
      const a0 = rnd(-.2, .2), put = (r, off, a) => {
        const px = cos(a) * r - sin(a) * off, py = sin(a) * r + cos(a) * off;
        for (let j = 0; j < 2; j++) spark(x, y, (px + rnd(-.01, .01)) * V * 1.15, (py + rnd(-.01, .01)) * V * 1.15, 2.5, 45 * S, t, rnd(1.9, 2.6), mix(ICE, [.4, .62, 1], random()), 3.9 * S * b, .07, .6, .2);
      };
      for (let arm = 0; arm < 6; arm++) {
        const a = a0 + PI / 6 + arm * PI / 3;
        for (let i = 1; i <= 15; i++) put(i / 15, 0, a);
        for (const [r, L] of [[.36, 3], [.58, 5], [.8, 3]]) for (let j = 1; j <= L; j++) for (const s of [-1, 1]) put(r + j * .032, s * j * .056, a);
      }
    },
    tree(x, y, t, c, V, b) {
      const put = (px, py, col, size, tw) => spark(x, y, (px + rnd(-.006, .006)) * V, (py + rnd(-.006, .006)) * V, 2.4, 40 * S, t, rnd(2.1, 2.8), col, size * S * b, .06, tw, .12);
      const green = [.12, .95, .38];
      for (const [top, bot, wide] of [[-.85, -.3, .36], [-.5, .15, .54], [-.1, .62, .74]]) {
        for (let i = 0; i <= 20; i++) for (const s of [-1, 1]) put(s * wide * i / 20, top + (bot - top) * i / 20 + .06 * sin(i / 20 * PI), green, 3.8, .3);
        for (let i = -11; i <= 11; i++) put(wide * i / 12, bot + .05 * (1 - (i / 12) ** 2) + .02 * cos(i * PI), green, 3.4, .3);
      }
      for (let i = 0; i < 8; i++) put(i % 2 ? .08 : -.08, .68 + .05 * floor(i / 2), EMBER, 3, 0);
      for (let i = 0; i < 26; i++) { const v = rnd(-.55, .55), w = (v + .85) * .42; put(rnd(-w, w), v, glow(pick(PEOPLE)), 4.4, 1); }
      for (let i = 0; i < 50; i++) { const e = i / 5 % 1, k = floor(i / 5), p = j => { const a = j * PI / 5, r = j % 2 ? .075 : .17; return [sin(a) * r, -1 - cos(a) * r]; }; put(...mix(p(k), p(k + 1), e), GOLD, 3.6, .2); }
    },
    crackle(x, y, t, c, V, b) {
      for (let i = 0; i < 125; i++) {
        const d = ball(), v = V * rnd(.5, 1), life = rnd(.9, 1.7), vx = d[0] * v, vy = d[1] * v, p = at(x, y, vx, vy, 2, 110 * S, life);
        spark(x, y, vx, vy, 2, 110 * S, t, life * 1.05, GOLD, 3.6 * S * b, .34, 0, .1);
        for (let j = 0; j < 7; j++) { const e = ball(), w = rnd(60, 170) * S; spark(p[0], p[1], e[0] * w, e[1] * w, 5, 60 * S, t + life + random() * .1, rnd(.2, .5), WHITE, 3.6 * S * b, .05, 0, .5); }
      }
    }
  };

  function burst(b, kind, x, y, c, scale, dim) {
    SHAPES[kind](x, y, b, c, 620 * S * scale, dim);
    commit(b + 4);
    const strong = b - lastFlash > FLASH_GAP;
    if (strong) lastFlash = b;
    const col = kind === 'willow' || kind === 'crackle' ? GOLD : kind === 'flake' ? ICE : c;
    lights.push({ x, y, c: col, t: b, a: (strong ? 1 : .3) * dim * dim, r: scale });
    for (let i = 0; i < 5 && puffs.length < 40; i++) {
      const a = rnd(0, 2 * PI), r = rnd(20, 105) * S * scale;
      puffs.push({ x: x + cos(a) * r, y: y + sin(a) * r * .8, r: rnd(75, 130) * S * scale, t: b + .1, life: rnd(3.6, 5.2), rot: rnd(0, 6), a: rnd(.42, .62), vx: rnd(9, 20) * S });
    }
  }

  // [seconds, x, y, shape, person colour index, scale]
  const SHOW = [
    [1.3, .22, .33, 'peony', 0, 1], [1.75, .79, .29, 'peony', 1, .95], [2.6, .5, .31, 'flake', 3, .92],
    [3.35, .17, .3, 'ring', 3, 1], [3.35, .83, .3, 'ring', 0, 1], [4.0, .33, .28, 'crackle', 1, .95],
    [4.6, .68, .33, 'tree', 2, 1], [5.5, .5, .24, 'willow', 1, 1.1], [5.9, .2, .25, 'willow', 1, 1], [5.9, .8, .25, 'willow', 1, 1]
  ];
  const TEXT_AT = 6.15;
  let show = null; // { t0, i, next, rockets, text, stop }

  function launch(b, x, y, kind, c, scale, dim) { rocket(x * W, y * H, b); show.queue.push([b, kind, x * W, y * H, c, scale, dim]); }

  function direct() {
    const t = T - show.t0;
    if (show.stop === null && !REDUCED) {
      while (show.i < SHOW.length && t > SHOW[show.i][0] - 1.3) {
        const [b, x, y, kind, p, scale] = SHOW[show.i++], narrow = W < H * .8;
        launch(show.t0 + b, x, y, kind, glow(PEOPLE[p]), narrow ? scale * .8 : scale, 1);
      }
      if (t > show.next) {
        const side = show.side = -show.side, wide = W > H * 1.1;
        launch(T + 1.27, .5 + side * (wide ? rnd(.33, .45) : rnd(.2, .4)), wide ? rnd(.3, .52) : rnd(.46, .58),
          pick(['peony', 'peony', 'ring', 'willow', 'flake', 'crackle', 'tree']), glow(pick(PEOPLE)), rnd(.55, .75), .72);
        show.next = t + rnd(1.5, 2.6);
      }
    }
    for (const q of show.queue) if (T >= q[0]) burst(...q);
    show.queue = show.queue.filter(q => T < q[0]);
    if (!show.text && show.stop === null && (REDUCED || t > TEXT_AT)) show.text = T;
    if (show.stop !== null && T - show.stop > 1.6) { show = null; groups = []; lights = []; puffs = []; }
  }

  // ---------- greeting made of sparks ----------
  let words = ['Frohe', 'Weihnachten'];
  let textCount = 0, box = [0, 0, 1, 1], spots = [];
  function buildText() {
    const lines = W < H * .8 ? words : [words.join(' ')];
    const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
    const font = s => `600 ${s}px "Grenze Gotisch", serif`;
    x.font = font(100);
    const fs = min(80 * W / max(...lines.map(l => x.measureText(l).width)), H * .3 / lines.length), pad = fs * .7, q = fs < 110 ? 2 : 1; // small type is sampled at double size for clean edges
    const bw = W * .8 + pad * 2, bh = fs * lines.length * .95 + pad * 2;
    c.width = bw * q; c.height = bh * q;
    const write = () => { x.font = font(fs); x.textAlign = 'center'; x.textBaseline = 'middle'; lines.forEach((l, i) => x.fillText(l, bw / 2, pad + fs * .95 * (i + .5))); };
    x.scale(q, q); x.fillStyle = '#fff'; write();
    box = [W / 2 - bw / 2, H * .24 - bh / 2, bw, bh];
    const img = x.getImageData(0, 0, c.width, c.height).data;
    const ink = (px, py) => px >= 0 && py >= 0 && px < bw && py < bh && img[(floor(py * q) * c.width + floor(px * q)) * 4 + 3] > 127;

    const step = fs / 62, e = step * .95, out = [], r = max(fs * .019, 1.6);
    spots = [];
    const add = (px, py, size, bright, drip) => {
      const [sx, sy] = SHOW[7 + floor(random() * 3)].slice(1), a = rnd(0, 2 * PI), R = sqrt(random()) * 300 * S;
      const delay = .45 + 1.0 * px / bw + rnd(0, .35);
      out.push([box[0] + px, box[1] + py, sx * W, sy * H, cos(a) * R, sin(a) * R, delay, rnd(1.1, 1.6), size, bright, drip, random()]);
    };
    for (let gy = 0; gy < bh; gy += step) for (let gx = 0; gx < bw; gx += step) {
      const px = gx + rnd(.1, .9) * step, py = gy + rnd(.1, .9) * step;
      if (!ink(px, py)) continue;
      const edge = !(ink(px - e, py) && ink(px + e, py) && ink(px, py - e) && ink(px, py + e));
      add(px, py, r * (edge ? rnd(1.25, 1.7) : rnd(1, 1.5)), edge ? rnd(.85, 1.1) : rnd(.45, .8), 0);
      if (edge && random() < .1) add(px, py, r * rnd(.8, 1.2), .8, rnd(1.6, 3.4));
      if (edge && random() < .05) spots.push([box[0] + px, box[1] + py]);
    }
    textCount = out.length;
    out.sort((a, b) => a[11] - b[11]); // shuffled, or the sampling rows show through the overlaps
    gl.bindBuffer(gl.ARRAY_BUFFER, textBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(out.flat()), gl.STATIC_DRAW);

    // red = warm glow, green = wide dark veil that keeps the letters readable in front of fireworks
    const g = document.createElement('canvas'), y = g.getContext('2d'), k = .2;
    g.width = bw * k; g.height = bh * k;
    y.globalCompositeOperation = 'lighter'; y.scale(k, k);
    for (const [col, blur] of [['#f00', .07], ['#a00', .3], ['#0f0', .4]]) {
      y.shadowColor = col; y.shadowBlur = fs * blur * k; y.shadowOffsetY = bh * 2 * k;
      y.drawImage(c, 0, -bh * 2, bw, bh);
    }
    y.globalCompositeOperation = 'destination-over'; y.fillStyle = '#000'; y.fillRect(0, 0, bw, bh);
    gl.deleteTexture(haloTex); haloTex = texture(g, gl.CLAMP_TO_EDGE);
  }

  // ---------- paper confetti ----------
  let paper = [];
  const paperData = new Float32Array(MAX_PAPER * 16);
  function makePaper(x, y, col, calm) {
    const roll = random(), kind = roll < .24 ? 0 : roll < .38 ? 1 : roll < .56 ? 2 : roll < .82 ? 3 : 4;
    const tone = random();
    let c = tone < .22 ? mix(col, [1, 1, 1], .4) : tone < .62 ? col : tone < .72 ? col.map(v => v * .68) : tone < .9 ? [.96, .72, .30] : [1, .97, .9];
    if (kind === 1) c = col;
    if (kind === 2) c = mix([.96, .98, 1], col, random() < .3 ? .35 : 0);
    if (kind === 3 && random() < .6) c = [.98, .73, .28];
    const a = calm ? rnd(0, 2 * PI) : rnd(-PI, 0) * .8 - PI * .1 + (random() < .2 ? PI : 0), v = calm ? 0 : rnd(260, 1950) * S;
    const q = [rnd(-1, 1), rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)], l = hypot(...q) || 1, spin = calm ? .8 : 13;
    return {
      kind, c, x: x + (calm ? rnd(-170, 170) * S : 0), y: y + (calm ? rnd(-190, 30) * S : 0), z: rnd(-60, 60) * S,
      vx: cos(a) * v, vy: sin(a) * v, vz: rnd(-.35, .5) * v, q: q.map(k => k / l),
      wx: rnd(-spin, spin), wy: rnd(-spin, spin), wz: rnd(-spin, spin) * .4,
      size: S * (kind === 0 ? rnd(13, 20) : kind === 1 ? rnd(17, 25) : kind === 2 ? rnd(12, 19) : kind === 3 ? rnd(9, 17) : rnd(20, 32)),
      aspect: kind === 3 ? rnd(.22, .42) : kind === 4 ? .13 : 1, bend: kind === 3 ? rnd(-.5, .5) : kind === 4 ? rnd(1.6, 2.8) : 0,
      kn: rnd(4.5, 7.5), roll: kind > 2 ? rnd(-7, 7) : 0, seed: random(), age: 0, life: rnd(4.6, 6), calm
    };
  }
  function stepPaper(p, dt) {
    p.age += dt;
    const [a, b, c, w] = p.q;
    const nx = 2 * (a * c + w * b), ny = 2 * (b * c - w * a), nz = 1 - 2 * (a * a + b * b);
    // Paper resists the air mostly along its normal: that alone makes tilted pieces glide sideways and flutter
    const wind = 16 * S * sin(T * .7 + p.seed * 3), rx = p.vx - wind, vn = rx * nx + p.vy * ny + p.vz * nz;
    const kn = min(p.kn * dt, .6), kt = (p.calm ? 2.6 : .9) * dt, g = (p.calm ? 260 : 760) * S;
    p.vx += -vn * nx * kn - rx * kt; p.vy += -vn * ny * kn - p.vy * kt + g * dt; p.vz += -vn * nz * kn - p.vz * kt * 2;
    const f = F => F * (900 * S) / (900 * S - max(min(p.z, 420 * S), -500 * S));
    p.x += f(p.vx) * dt; p.y += f(p.vy) * dt; p.z += p.vz * dt;
    // The air also turns the leading face into the stream, inertia overshoots
    const s = (vn > 0 ? 1 : -1) * (p.calm ? .006 : .035) * dt / S;
    p.wx += (ny * p.vz - nz * p.vy) * s; p.wy += (nz * p.vx - nx * p.vz) * s; p.wz += (nx * p.vy - ny * p.vx) * s;
    const damp = exp(-1.1 * dt); p.wx *= damp; p.wy *= damp; p.wz *= damp;
    // foil and ribbons roll about their own long axis
    const rr = p.calm ? 0 : p.roll, ax = 1 - 2 * (b * b + c * c), ay = 2 * (a * b + w * c), az = 2 * (a * c - w * b);
    const hx = (p.wx + ax * rr) * dt / 2, hy = (p.wy + ay * rr) * dt / 2, hz = (p.wz + az * rr) * dt / 2;
    const q0 = a + hx * w + hy * c - hz * b, q1 = b + hy * w + hz * a - hx * c, q2 = c + hz * w + hx * b - hy * a, q3 = w - hx * a - hy * b - hz * c;
    const l = 1 / sqrt(q0 * q0 + q1 * q1 + q2 * q2 + q3 * q3);
    p.q[0] = q0 * l; p.q[1] = q1 * l; p.q[2] = q2 * l; p.q[3] = q3 * l;
  }

  // ---------- drawing ----------
  const puffData = new Float32Array(MAX_PUFFS * 12);
  let puffN = 0, glints = [];
  function puff(x, y, rx, ry, c, a, mode, rot, lx, ly) {
    if (puffN < MAX_PUFFS && a > .003) puffData.set([x, y, rx, ry, c[0], c[1], c[2], a, mode, rot, lx, ly], puffN++ * 12);
  }
  function drawPuffs(from) {
    if (puffN === from) return;
    use(progPuff, T); gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    gl.bindBuffer(gl.ARRAY_BUFFER, puffBuf); gl.bufferSubData(gl.ARRAY_BUFFER, from * 48, puffData, from * 12, (puffN - from) * 12);
    drawInstances(puffBuf, 3, from, puffN - from, 4);
  }

  function drawFireworks(fade) {
    lights = lights.filter(l => T - l.t < 2.5);
    for (const l of lights) { const t = T - l.t; l.i = l.a * (1 - exp(-t * 22)) * exp(-t * 2.5) * fade; }
    puffN = 0;
    for (const l of lights) {
      puff(l.x, l.y, H * .5 * l.r, H * .5 * l.r, l.c, l.i * .5, 0, 0, 0, 0);
      puff(l.x, H * .86, max(W * .3, H * .35), H * .13, l.c, l.i * .10, 0, 0, 0, 0); // light falling on the snow
    }
    puffs = puffs.filter(p => T - p.t < p.life);
    for (const p of puffs) {
      const t = T - p.t; if (t < 0) continue;
      const q = t / p.life, x = p.x + p.vx * t, y = p.y - 5 * S * t; let c = [0, 0, 0], lx = 0, ly = 0;
      for (const l of lights) {
        const dx = l.x - x, dy = l.y - y, d = hypot(dx, dy) + 1, f = l.i / (1 + d * d / (H * H * .05));
        c = c.map((v, i) => v + l.c[i] * f * 2.2); lx += dx / d * f; ly += dy / d * f;
      }
      const d = hypot(lx, ly) + .001;
      puff(x, y, p.r * (.7 + q), p.r * (.7 + q), c, p.a * (.35 + min(.65, max(...c))) * min(t * 1.6, 1) * (1 - q) * (1 - q) * fade, 1, p.rot + t * .04, lx / d, ly / d);
    }
    drawPuffs(0);

    while (groups.length && groups[0].end < T) groups.shift();
    if (!groups.length) return;
    use(progSpark, T); gl.uniform1f(progSpark.u.uFade, fade);
    const first = groups[0].first, count = min(groups.reduce((n, g) => n + g.count, 0), MAX_SPARKS), n = min(count, MAX_SPARKS - first);
    drawInstances(sparkBuf, 4, first, n, (SEG_SPARK + 3) * 2);
    drawInstances(sparkBuf, 4, 0, count - n, (SEG_SPARK + 3) * 2);
  }

  function drawText(dt, fade) {
    const t = T - show.text, soft = REDUCED ? min(t / 2.5, 1) : 1, formed = REDUCED ? soft : max(0, min((t - 1.4) / 1.6, 1));
    use(progHalo, T); gl.uniform4f(progHalo.u.uBox, ...box); gl.uniform1f(progHalo.u.uFade, formed * formed * fade * fade);
    gl.bindTexture(gl.TEXTURE_2D, haloTex); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    use(progText, t);
    const u = progText.u;
    gl.uniform1f(u.uStop, show.stop === null ? 1e6 : show.stop - show.text);
    gl.uniform1f(u.uCalm, REDUCED ? 1 : 0); gl.uniform1f(u.uFade, soft * fade);
    gl.uniform1f(u.uGlint, REDUCED || t < 4 ? -W : W * (-.2 + 1.4 * ((t - 4) % 4.5) / 2.2));
    drawInstances(textBuf, 3, 0, textCount, 8);

    if (REDUCED || t < 3 || !spots.length) return;
    while (glints.length < 11) glints.push({ p: pick(spots), t: -rnd(0, 1.2), r: rnd(.05, .13), rot: rnd(-.12, .12) + PI / 2 });
    const from = puffN;
    for (const g of glints) { g.t += dt; const e = sin(PI * max(0, min(g.t / 1.1, 1))); puff(g.p[0], g.p[1], g.r * 900 * S, g.r * 900 * S, [1, .8, .46], e * e * .85 * fade, 2, g.rot, 0, 0); }
    glints = glints.filter(g => g.t < 1.1);
    drawPuffs(from);
  }

  function drawPaper(dt) {
    let n = 0;
    for (const p of paper) {
      stepPaper(p, dt);
      const a = min((p.life - p.age) / 1.1, 1, p.calm ? p.age / .8 : 1);
      p.dead = a <= 0 || p.y > H + 60; if (p.dead) continue;
      const o = n++ * 16, d = paperData;
      d[o] = p.x; d[o + 1] = p.y; d[o + 2] = p.z; d[o + 3] = a; d.set(p.q, o + 4); d.set(p.c, o + 8); d[o + 11] = p.kind;
      d[o + 12] = p.size; d[o + 13] = p.aspect; d[o + 14] = p.bend; d[o + 15] = p.seed;
    }
    paper = paper.filter(p => !p.dead);
    if (!n) return;
    use(progPaper, T);
    gl.bindBuffer(gl.ARRAY_BUFFER, paperBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, paperData, 0, n * 16);
    drawInstances(paperBuf, 4, 0, n, (SEG_PAPER + 1) * 2);
  }

  function show_(on) { if (on !== shown) { shown = on; canvas.style.visibility = on ? '' : 'hidden'; } }

  return {
    init(el) {
      canvas = el;
      gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: 'high-performance' });
      canvas.style.visibility = 'hidden';
      if (!gl) return;
      canvas.addEventListener('webglcontextlost', () => { gl = null; canvas.style.visibility = 'hidden'; });
      progSpark = program(VS_SPARK, FS_SPARK); progText = program(VS_TEXT, FS_SPARK); progPuff = program(VS_PUFF, FS_PUFF);
      progHalo = program(VS_HALO, FS_HALO); progPaper = program(VS_PAPER, FS_PAPER);
      sparkBuf = buffer(MAX_SPARKS * 64); textBuf = buffer(64); puffBuf = buffer(MAX_PUFFS * 48); paperBuf = buffer(MAX_PAPER * 64);
      noiseTex = texture(noiseImage(), gl.REPEAT);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this.resize();
      // built ahead of time, so the finale starts without a hitch
      document.fonts.load('600 40px "Grenze Gotisch"').catch(() => {}).then(() => { if (gl) buildText(); });
    },
    resize() {
      if (!gl) return;
      const dpr = min(devicePixelRatio || 1, 1.5);
      W = innerWidth; H = innerHeight; S = min(H, W * 1.5) / 900;
      canvas.width = W * dpr; canvas.height = H * dpr;
      gl.viewport(0, 0, canvas.width, canvas.height);
      textCount = 0; // rebuilt on demand
      if (show) buildText();
    },
    frame(dt) {
      if (!gl || !(show || paper.length)) return;
      T += dt;
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      if (show) direct();
      if (show) {
        const fade = show.stop === null ? 1 : max(0, 1 - (T - show.stop) / 1.5);
        drawFireworks(fade);
        if (show.text) drawText(dt, fade);
      }
      if (paper.length) drawPaper(dt);
      show_(!!(show || paper.length));
    },
    confetti(x, y, color) {
      if (!gl) return;
      const c = rgb(color), n = REDUCED ? 18 : 250;
      for (let i = 0; i < n; i++) paper.push(makePaper(x, y, c, REDUCED));
      if (paper.length > MAX_PAPER) paper.splice(0, paper.length - MAX_PAPER);
    },
    finale() {
      if (!gl) return;
      T = 0; head = pending = 0; groups = []; lights = []; puffs = []; glints = []; lastFlash = -9; // small T keeps shader floats precise
      show = { t0: 0, i: 0, next: 9.5, side: 1, queue: [], text: 0, stop: null };
      if (!textCount) buildText();
    },
    setText(list) {
      words = list; textCount = 0;
      if (gl && show) buildText();
    },
    stop() { if (show && show.stop === null) show.stop = T; }
  };
})();
