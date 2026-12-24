/* Front snow layer: depth-sorted flakes, squalls, pointer wake, snow piles on UI ledges. */
(() => {
  const { sin, cos, exp, min, max, abs, sqrt, random, hypot, floor, ceil, PI } = Math;
  const rnd = (a, b) => a + random() * (b - a);
  const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
  const smooth = v => (v = clamp01(v)) * v * (3 - 2 * v);

  // Sprite kinds. 1..7 are atlas cells, the others are procedural in the shader.
  const DOT = 0, CLUMP = 1, WISP = 3, CRYSTAL = 4, BOKEH = 8;
  const CELL = 256, STRIDE = 12, MAX_INST = 4200, MAX_PARTS = 900, COL = 3, PILE_MAX = 10;

  let canvas, gl = null, W = 1, H = 1, dpr = 1, time = 0;
  let sprite, pile;
  const inst = new Float32Array(MAX_INST * STRIDE);
  let instN = 0;
  let flakes = [], squall = [], wisps = [], density = 0;
  let parts = [], ledges = [], eddies = [];
  let pileData = new Float32Array(0);
  let g = 0, gTarget = 0, gHold = 0, front = 9;
  const ptr = { x: 0, y: 0, vx: 0, vy: 0, on: false, dist: 0, side: 1 };

  // ---------- shaders ----------
  const SPRITE_VS = `#version 300 es
  layout(location=0) in vec2 c;
  layout(location=1) in vec4 a0; // x y size alpha
  layout(location=2) in vec4 a1; // rot tilt kind seed
  layout(location=3) in vec4 a2; // motion xy, flare, unused
  uniform vec2 uRes;
  out vec2 uv; out vec2 sp; flat out vec3 N; flat out vec4 I; flat out vec2 R; flat out vec2 E; out float ground;
  void main(){
    float kind=a1.z, size=a0.z, al=a0.w;
    vec2 p; N=vec3(0,0,1); R=vec2(1,0);
    if(kind<.5){
      float m=length(a2.xy); vec2 d=m>.01?a2.xy/m:vec2(1,0);
      p=(d*c.x*(size+m)+vec2(-d.y,d.x)*c.y*size)*.5;
      al*=size/(size+m*.55);
    } else if(kind==3.){
      p=c*vec2(size,size*.34)*.5; p.y+=p.x*a1.x;
    } else if(kind>7.5){ p=c*size*.5; }
    else {
      R=vec2(cos(a1.x),sin(a1.x));
      p=mat2(R.x,R.y,-R.y,R.x)*c*size*.5;
      vec2 ax=vec2(cos(a1.w*6.28),sin(a1.w*6.28)), pe=vec2(-ax.y,ax.x);
      float ct=cos(a1.y), st=sin(a1.y), h=dot(p,pe);
      p=ax*dot(p,ax)+pe*h*ct;
      p*=1.+h*st/size*.45;
      N=vec3(pe*st,ct); if(N.z<0.) N=-N;
    }
    vec2 q=a0.xy+p;
    // thin the snow out over the wheel and names so they stay readable; the closer the flake, the more
    float mid=smoothstep(.45,1.1,length((a0.xy-uRes*vec2(.5,.45))/(uRes*vec2(.32,.44))));
    float lo=kind<.5?.6:kind>7.5?.16:kind==3.?.45:.6;
    al*=mix(lo,1.,mid);
    if(kind>7.5) al*=1.-.55*smoothstep(.68,.8,a0.y/uRes.y);
    ground=smoothstep(.69,.76,q.y/uRes.y);
    uv=c; sp=c; I=vec4(kind,al,a2.z,a1.w);
    E=(a0.xy/uRes-.5)*vec2(.5,.36);
    gl_Position=vec4(q/uRes*vec2(2,-2)+vec2(-1,1),0,1);
  }`;
  const SPRITE_FS = `#version 300 es
  precision highp float;
  in vec2 uv; in vec2 sp; flat in vec3 N; flat in vec4 I; flat in vec2 R; flat in vec2 E; in float ground;
  uniform sampler2D tex; out vec4 o;
  const vec3 LIT=vec3(.955,.98,1.), SHADE=vec3(.50,.63,.90), DEEP=vec3(.52,.64,.88);
  const vec3 L=normalize(vec3(-.55,-.65,.52));
  void main(){
    float kind=I.x, r=length(uv), a, lum=1.; vec3 extra=vec3(0);
    if(kind<.5){
      if(r>1.) discard;
      a=1.-r*r; a*=a; lum=.86-.3*dot(uv,vec2(.6,.7));
    } else if(kind>7.5){
      if(r>1.) discard;
      float r2=length(uv+E), soft=.12+.3*I.w;       // second aperture edge gives the cat-eye shape near the corners
      float d=max(r,r2*.97), rim=smoothstep(.5,1.-soft*.8,d);
      a=smoothstep(1.,1.-soft,d)*(.68+.32*rim*rim);
      lum=.72+.28*rim-.22*dot(uv,vec2(.6,.7));
      extra=vec3(.05,.0,-.02)*rim*uv.x;
    } else {
      vec2 cell=vec2(mod(kind,4.),floor(kind/4.));
      vec4 s=texture(tex,(cell+uv*.5+.5)*vec2(.25,.5),kind<3.5?0.:-.8);
      a=s.a;
      if(kind==3.){ lum=.9; }
      else {
        vec2 b=(s.xy-.5)*2.; b=vec2(R.x*b.x-R.y*b.y,R.y*b.x+R.x*b.y);
        if(kind<3.5){
          vec3 n=normalize(vec3(b,.6)); lum=.46+.62*max(dot(n,L),0.);
        } else {
          float arm=floor((atan(uv.y,uv.x)+3.1416+.5236)/1.0472);
          vec2 j=vec2(sin(arm*2.4+I.w*9.),cos(arm*3.7+I.w*5.))*.16;
          vec3 n=normalize(N+vec3(b*.9+j,0.));
          float spec=pow(max(dot(n,normalize(L+vec3(0,0,1))),0.),26.);
          lum=.1+.75*s.b+.45*max(dot(n,L),0.);
          a=min(1.,a*(.85+spec)); extra=vec3(.5,.48,.42)*spec;
          float f=I.z;
          if(f>.01){ // star glint when the tumbling plate catches the moon
            vec2 q=abs(sp); float st=exp(-q.x*42.)*exp(-q.y*4.5)+exp(-q.y*42.)*exp(-q.x*4.5);
            st=(st+.45*exp(-r*r*16.))*f*smoothstep(1.,.6,r); a=min(1.,a+st*.9); extra+=st*.8;
          }
        }
      }
    }
    vec3 night=mix(SHADE,LIT,clamp(lum,0.,1.)), day=mix(DEEP,vec3(.80,.875,.985),clamp(lum*1.1-.35,0.,1.));
    vec3 col=min(mix(night,day,ground)+extra,1.);
    a*=I.y;
    o=vec4(col*a,a);
  }`;
  const PILE_VS = `#version 300 es
  layout(location=0) in vec4 p; // x, y above ledge, height, droop
  layout(location=1) in vec2 q; // slope, ledge y
  uniform vec2 uRes; out vec4 v; out float s;
  void main(){ v=p; s=q.x; gl_Position=vec4(vec2(p.x,q.y-p.y)/uRes*vec2(2,-2)+vec2(-1,1),0,1); }`;
  const PILE_FS = `#version 300 es
  precision highp float;
  in vec4 v; in float s; uniform float uT, uDpr; out vec4 o;
  float hash(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x*7.); }
  float n1(float x){ float i=floor(x), f=fract(x); f=f*f*(3.-2.*f); return mix(hash(vec2(i,3.)),hash(vec2(i+1.,3.)),f); }
  void main(){
    float h=v.z, b=v.w, fuzz=(n1(v.x*.55)+.5*n1(v.x*1.3)-.75)*min(1.1,h*.25);
    float top=(h+fuzz-v.y)/sqrt(1.+s*s), bot=v.y+b;
    float cov=clamp(top*uDpr+.5,0.,1.)*clamp(bot*uDpr+.5,0.,1.)*smoothstep(.15,1.2,h+b);
    float t=clamp((h-v.y)/max(h+b,2.),0.,1.);
    float lit=1.-smoothstep(.12,1.,t)*.85;
    lit+=clamp(s*.55,-.3,.2)*(1.-t);
    lit-=.32*exp(-max(bot,0.)*.9);
    lit+=(n1(v.x*.16+v.y*.3+7.)-.5)*.2+(hash(floor(vec2(v.x,v.y)*1.2))-.5)*.07;
    vec3 c=mix(vec3(.50,.62,.86),vec3(.97,.985,1.),clamp(lit,0.,1.));
    vec2 cell=floor(vec2(v.x,v.y)*.8); float k=hash(cell+11.);
    c+=step(.965,k)*pow(.5+.5*sin(uT*1.7+k*4000.),8.)*.35;
    float sh=.34*exp(-max(-bot,0.)*.75)*smoothstep(1.,5.,h)*step(v.y,h);   // contact shadow on the button below
    sh*=1.-cov;
    o=vec4(min(c,1.)*cov+vec3(.03,.07,.2)*sh,cov+sh);
  }`;

  function program(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
      console.warn('Snow:', gl.getProgramInfoLog(p), ...gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)));
      return null;
    }
    return { p, res: gl.getUniformLocation(p, 'uRes'), t: gl.getUniformLocation(p, 'uT'), dpr: gl.getUniformLocation(p, 'uDpr') };
  }

  // ---------- atlas: greyscale height maps drawn in 2D, converted to normal + height + coverage ----------
  function drawCrystal(c, type) {
    c.globalCompositeOperation = 'lighten';
    c.lineCap = 'round'; c.lineJoin = 'round';
    const grey = v => `rgb(${v},${v},${v})`;
    const seg = (x0, y0, x1, y1, wide) => {
      for (const [k, v] of [[1, 70], [.62, 125], [.26, 235]]) {
        c.strokeStyle = grey(v); c.lineWidth = wide * k;
        c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
      }
    };
    const hex = (r, v, turn = 0) => {
      c.beginPath();
      for (let i = 0; i < 6; i++) c.lineTo(r * cos(i * PI / 3 + turn), r * sin(i * PI / 3 + turn));
      c.closePath(); c.fillStyle = grey(v); c.fill();
      c.strokeStyle = grey(min(255, v + 90)); c.lineWidth = 4; c.stroke();
    };
    const branches = [
      [[.3, .2], [.46, .34], [.62, .27], [.77, .17], [.9, .08]],
      [[.42, .16], [.66, .33]],
      [[.2, .1], [.29, .19], [.38, .27], [.47, .32], [.56, .3], [.65, .25], [.74, .19], [.83, .12]],
      [[.55, .2], [.74, .26]]
    ][type];
    const L = 98, a = PI / 3;
    for (let i = 0; i < 6; i++) {
      c.save(); c.rotate(i * a);
      seg(0, 0, L, 0, type === 2 ? 10 : 14);
      for (const [at, len] of branches) for (const s of [-1, 1]) {
        const x = at * L, e = len * L, bx = x + e * cos(a), by = s * e * sin(a);
        seg(x, 0, bx, by, type === 2 ? 7 : 10);
        if (len > .24 && type !== 2) for (const u of [-1, 1])
          seg(x + e * .6 * cos(a), s * e * .6 * sin(a), x + e * .6 * cos(a) + 11 * cos(a + u * a), s * (e * .6 * sin(a) + 11 * sin(a + u * a)), 6);
      }
      if (type === 1 || type === 3) { // broad faceted plates at the tips
        const p = type === 1 ? 20 : 27;
        c.beginPath();
        c.moveTo(L - p * 1.5, 0); c.lineTo(L - p * .7, -p * .62); c.lineTo(L + 4, -p * .42); c.lineTo(L + 12, 0);
        c.lineTo(L + 4, p * .42); c.lineTo(L - p * .7, p * .62); c.closePath();
        c.fillStyle = grey(95); c.fill(); c.strokeStyle = grey(190); c.lineWidth = 3.5; c.stroke();
      }
      c.restore();
    }
    hex([17, 38, 12, 44][type], 100);
    hex([9, 23, 6, 25][type], 150, type === 3 ? PI / 6 : 0);
  }

  function drawClump(c, n, spread) {
    c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const a = rnd(0, 6.28), d = sqrt(random()) * spread, r = rnd(20, 46) * (1.15 - d / 130), x = cos(a) * d, y = sin(a) * d * .85;
      const f = c.createRadialGradient(x, y, 0, x, y, r);
      f.addColorStop(0, 'rgba(255,255,255,.42)'); f.addColorStop(.55, 'rgba(255,255,255,.2)'); f.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = f; c.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
  }

  function drawWisp(c) {
    c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 150; i++) {
      const x = rnd(-85, 85), y = (random() + random() + random() - 1.5) * 62 * (1 - abs(x) / 150), r = rnd(9, 42);
      const f = c.createRadialGradient(0, 0, 0, 0, 0, r), v = rnd(.03, .1);
      f.addColorStop(0, `rgba(255,255,255,${v})`); f.addColorStop(1, 'rgba(255,255,255,0)');
      c.save(); c.translate(x + sin(y * .06) * 14, y); c.scale(1, .45); c.fillStyle = f; c.fillRect(-r, -r, 2 * r, 2 * r); c.restore();
    }
  }

  let atlasPixels;
  function atlas() {
    if (atlasPixels) return atlasPixels;
    const w = CELL * 4, h = CELL * 2, cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const c = cv.getContext('2d', { willReadFrequently: true });
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
    for (let k = 1; k < 8; k++) {
      c.save();
      c.beginPath(); c.rect(k % 4 * CELL, (k >> 2) * CELL, CELL, CELL); c.clip();
      c.translate((k % 4 + .5) * CELL, ((k >> 2) + .5) * CELL);
      if (k < WISP) drawClump(c, k === 1 ? 16 : 22, k === 1 ? 62 : 74);
      else if (k === WISP) drawWisp(c);
      else drawCrystal(c, k - CRYSTAL);
      c.restore();
    }
    const src = c.getImageData(0, 0, w, h).data, out = atlasPixels = new Uint8Array(w * h * 4);
    const at = (x, y) => src[(y * w + x) * 4];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4, v = src[o] / 255, k = (y >= CELL ? 4 : 0) + (x >> 8);
      const s = k < CRYSTAL ? 5 : 2, gain = k < CRYSTAL ? 1.6 : .8;
      out[o] = 128 + clamp01((at(max(x - s, 0), y) - at(min(x + s, w - 1), y)) / 255 * gain * .5 + .5) * 254 - 127;
      out[o + 1] = 128 + clamp01((at(x, max(y - s, 0)) - at(x, min(y + s, h - 1))) / 255 * gain * .5 + .5) * 254 - 127;
      out[o + 2] = src[o];
      out[o + 3] = 255 * (k === WISP ? v : k < WISP ? smooth((v - .1) / .32) : smooth(v / .25) * (.3 + .7 * v));
    }
    return out;
  }

  function setupGL() {
    sprite = program(SPRITE_VS, SPRITE_FS);
    pile = program(PILE_VS, PILE_FS);
    if (!sprite || !pile) { gl = null; return; }
    const attr = (loc, n, stride, off, div) => {
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride, off); gl.vertexAttribDivisor(loc, div);
    };
    sprite.vao = gl.createVertexArray(); gl.bindVertexArray(sprite.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    attr(0, 2, 0, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, sprite.buf = gl.createBuffer());
    for (let i = 0; i < 3; i++) attr(i + 1, 4, STRIDE * 4, i * 16, 1);
    pile.vao = gl.createVertexArray(); gl.bindVertexArray(pile.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, pile.buf = gl.createBuffer());
    attr(0, 4, 24, 0, 0); attr(1, 2, 24, 16, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, CELL * 4, CELL * 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, atlas());
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 5);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
  }

  // ---------- flakes ----------
  // near = parallax factor: ~0.1 far away, 1+ right in front of the lens. Size and speed both follow it.
  function flake(kind, near, size, alpha) {
    return {
      kind, near, size, alpha, x: rnd(0, W), y: rnd(0, H), vx: 0, vy: 0,
      rot: rnd(0, 6.28), spin: rnd(-1, 1), tilt: rnd(0, 6.28), tumble: rnd(.5, 1.5) * (random() < .5 ? -1 : 1),
      ph: rnd(0, 6.28), fr: rnd(.7, 1.9), seed: random(), env: 0
    };
  }
  function build() {
    const q = REDUCED ? .16 : 1, many = (n, f) => Array.from({ length: Math.round(n * density * q) }, f);
    const phone = min(1, sqrt(min(W, H) / 700));
    flakes = [
      ...many(1050, () => { const n = .1 + .32 * random() ** 1.8; return flake(DOT, n, 2 + n * 15, rnd(.55, .95)); }),
      ...many(170, () => { const n = rnd(.36, .62); return flake(CLUMP + (random() * 2 | 0), n, n * 27, rnd(.75, .95)); }),
      ...many(30, () => { const n = rnd(.5, .85); return flake(CRYSTAL + (random() * 4 | 0), n, n * 76 * phone, rnd(.8, 1)); }),
      ...many(17, () => { const n = rnd(.9, 1.5); return flake(BOKEH, n, n * rnd(48, 98) * phone, rnd(.13, .3)); })
    ].sort((a, b) => a.near - b.near);
    squall = REDUCED ? [] : many(700, () => { const n = .16 + .55 * random() ** 1.6; return flake(DOT, n, 2 + n * 11, rnd(.4, .9)); });
    wisps = REDUCED ? [] : Array.from({ length: 14 }, () => flake(WISP, rnd(.5, 1.1), rnd(.5, 1) * max(W, 700), rnd(.3, .6)));
  }

  function put(x, y, size, alpha, rot, tilt, kind, seed, mx, my, flare) {
    if (instN >= MAX_INST) return;
    const o = instN++ * STRIDE;
    inst[o] = x; inst[o + 1] = y; inst[o + 2] = size; inst[o + 3] = alpha;
    inst[o + 4] = rot; inst[o + 5] = tilt; inst[o + 6] = kind; inst[o + 7] = seed;
    inst[o + 8] = mx; inst[o + 9] = my; inst[o + 10] = flare;
  }

  // Squall strength at x: a front that enters from the windward side, then rolls through in waves.
  function squallAt(x, y) {
    const u = g > 0 ? x / W : 1 - x / W;
    return smooth((front - u) / .3) * (.72 + .28 * sin(u * 8 - time * 6 + y * .004));
  }

  function trackPointer(dt) {
    const P = window.POINTER, on = P && P.px > -9000 && !REDUCED;
    if (on && ptr.on) {
      const dx = P.px - ptr.x, dy = P.py - ptr.y, k = 1 - exp(-dt * 14);
      ptr.vx += (dx / dt - ptr.vx) * k; ptr.vy += (dy / dt - ptr.vy) * k;
      ptr.dist += hypot(dx, dy);
      const sp = hypot(ptr.vx, ptr.vy);
      if (ptr.dist > 70 && sp > 160) { // shed alternating eddies, like a vortex street behind a moving hand
        ptr.dist = 0; ptr.side *= -1;
        const s = min(sp, 1800) * .42 * ptr.side, o = 34 * ptr.side / sp;
        eddies.push({ x: P.px - ptr.vy * o, y: P.py + ptr.vx * o, vx: ptr.vx * .1, vy: ptr.vy * .1, s, age: 0 });
        if (eddies.length > 9) eddies.shift();
      }
    } else ptr.vx = ptr.vy = 0;
    if (on) { ptr.x = P.px; ptr.y = P.py; }
    ptr.on = on;
    for (const e of eddies) { e.age += dt; e.x += e.vx * dt; e.y += e.vy * dt; }
    if (eddies.length && eddies[0].age > 1.6) eddies.shift();
  }

  function moveFlakes(list, dt, breeze) {
    const calm = REDUCED ? 0 : 1, t = time, ag = abs(g), gusty = ag > .004;
    const stir = hypot(ptr.vx, ptr.vy) > 40;
    for (const f of list) {
      const n = f.near;
      const a = sin(f.y * .0061 + t * .27 + n * 5) + sin(f.y * .0032 - t * .36 + f.x * .0011);
      const b = cos(f.x * .0057 - t * .22 + n * 3); // both terms close to divergence-free, else flakes bunch into columns
      const env = gusty ? squallAt(f.x, f.y) : 0, ge = g * env;
      const fall = REDUCED ? 40 : 145;
      let tx = calm * (breeze + 34 * a + 16 * sin(t * f.fr + f.ph)) * n;
      let ty = fall * n * (1 + calm * .32 * b);
      if (gusty) {
        tx += ge * (900 + 1100 * n) * (.85 + .15 * a);
        ty += abs(ge) * (60 * n + 170 * b + 120 * sin(t * 3.1 + f.x * .009 + f.ph * .3)) * (.4 + n);
      }
      const k = 1 - exp(-dt * (1.5 + 3 * ag * env));
      f.vx += (tx - f.vx) * k; f.vy += (ty - f.vy) * k;
      const react = (.35 + .65 * min(n, 1)) * dt;
      if (stir) {
        const dx = f.x - ptr.x, dy = f.y - ptr.y, q = 1 - (dx * dx + dy * dy) / 21000;
        if (q > 0) { f.vx += (ptr.vx * 2.4 + dx * 5) * q * q * react; f.vy += (ptr.vy * 2.4 + dy * 5) * q * q * react; }
      }
      for (const e of eddies) {
        const dx = f.x - e.x, dy = f.y - e.y, q = 1 - (dx * dx + dy * dy) / 16000;
        if (q > 0) {
          const s = e.s * q * (1 - e.age / 1.6) * react * .085;
          f.vx += (-dy * s - dx * abs(s) * .3); f.vy += (dx * s - dy * abs(s) * .3);
        }
      }
      const oy = f.y, m = f.size * .6 + 8;
      f.x += f.vx * dt; f.y += f.vy * dt;
      const stirred = 1 + min(6, sqrt(f.vx * f.vx + f.vy * f.vy) / 160);
      f.rot += f.spin * dt * .7 * stirred; f.tilt += f.tumble * dt * (REDUCED ? .25 : .8) * stirred;
      if (f.x > W + m) f.x -= W + 2 * m; else if (f.x < -m) f.x += W + 2 * m;
      if (f.y > H + m) { f.y -= H + 2 * m; f.x = rnd(-m, W + m); } else if (f.y < -m * 2) f.y += H + 2 * m;
      if ((f.kind === 1 || f.kind === 2) && f.y > oy) land(f, oy);
      f.env = env;
    }
  }

  function drawFlakes(list, fadeByGust) {
    const ag = min(1, abs(g) * 1.6);
    for (const f of list) {
      let al = f.alpha, flare = 0;
      if (fadeByGust) { al *= f.env * ag; if (al < .02) continue; }
      if (f.kind >= CRYSTAL && f.kind < BOKEH) {
        const c = abs(cos(f.tilt - .6)); // plate faces the moon only for a moment
        flare = c > .955 ? smooth((c - .955) / .045) * (REDUCED ? .3 : 1) : 0;
      }
      put(f.x, f.y, f.size, al, f.rot, f.kind < WISP ? .5 * sin(f.tilt) : f.tilt, f.kind, f.seed, f.vx * .026, f.vy * .026, flare);
    }
  }

  function drawWisps(dt) {
    const ag = abs(g);
    if (ag < .01) return;
    for (const w of wisps) {
      const env = squallAt(w.x, w.y), m = w.size * .5;
      w.x += g * dt * 1500 * w.near; w.y += sin(time * .8 + w.ph) * 26 * dt;
      if (w.x > W + m) { w.x = -m; w.y = rnd(0, H); } else if (w.x < -m) { w.x = W + m; w.y = rnd(0, H); }
      put(w.x, w.y, w.size, w.alpha * env * ag, .16 * sin(w.ph) + .05 * g, 0, WISP, w.seed, 0, 0, 0);
    }
  }

  // ---------- loose snow: chunks and powder ----------
  function spawn(p) {
    if (parts.length < MAX_PARTS)
      parts.push({ vx: 0, vy: 0, size: 4, grow: 0, a: 1, life: 1, age: 0, drag: 2, grav: 300, kind: DOT, rot: rnd(0, 6.28), spin: rnd(-4, 4), seed: random(), delay: 0, floor: 0, ...p });
  }
  function powder(x, y, n, speed, up, spread = 4) {
    for (let i = 0; i < n; i++) {
      const a = rnd(0, 6.28), v = speed * random() ** .7;
      spawn({ x: x + cos(a) * spread * random(), y: y + sin(a) * spread * random(), vx: cos(a) * v, vy: sin(a) * v - up * random(), size: rnd(2.2, 6.5), a: rnd(.5, .95), life: rnd(.6, 1.7), drag: rnd(2, 4.5), grav: rnd(90, 420) });
    }
  }
  function cloud(x, y, size, a, vx, vy, life) {
    spawn({ x, y, vx, vy, size, grow: size * 1.6, a, life, drag: 2.6, grav: 14, kind: size > 34 ? CLUMP + (random() * 2 | 0) : DOT, spin: rnd(-.8, .8) });
  }

  function moveParts(dt) {
    let n = 0;
    for (const p of parts) {
      if (p.delay > 0) { p.delay -= dt; parts[n++] = p; drawPart(p, 1); continue; }
      p.age += dt;
      const k = exp(-p.drag * dt), wind = g * 420 * squallAt(p.x, p.y);
      p.vx = wind + (p.vx - wind) * k; p.vy = p.vy * k + p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.spin * dt; p.size += p.grow * dt * (1 - p.age / p.life);
      const chunk = p.floor > 0;
      if (chunk && (p.y > p.floor || p.age >= p.life)) { // chunk shatters
        powder(p.x, p.y, 5 + p.size * .5 | 0, 60 + p.size * 5, 70);
        cloud(p.x, p.y, p.size * 2.2, .3, p.vx * .3, -8, .9);
        continue;
      }
      if (p.age >= p.life || p.y > H + 40) continue;
      parts[n++] = p;
      const u = 1 - p.age / p.life;
      drawPart(p, chunk ? 1 : u * sqrt(u));
    }
    parts.length = n;
  }
  function drawPart(p, fade) {
    const blur = p.size < 12 ? .016 : 0;
    put(p.x, p.y, p.size, p.a * fade, p.rot, .3, p.kind, p.seed, p.vx * blur, p.vy * blur, 0);
  }

  // ---------- piles on ledges ----------
  const lump = (x, s) => .5 + .24 * sin(x * .041 + s) + .16 * sin(x * .097 + s * 2.3) + .1 * sin(x * .21 + s * 3.7);

  function makeLedge(l, old) {
    const inset = min(4, l.w * .1), w = l.w - 2 * inset; // stay off the rounded corners
    const n = max(5, ceil(w / COL) + 1), h = new Float32Array(n), seed = old ? old.seed : rnd(0, 99);
    const full = new Float32Array(n), droop = new Float32Array(n), rate = new Float32Array(n), step = w / (n - 1);
    for (let i = 0; i < n; i++) {
      const x = i * step, e = min(x, w - x), cap = sqrt(1 - (1 - min(1, e / min(13, w / 2))) ** 2);
      full[i] = PILE_MAX * cap * (.4 + .6 * lump(x, seed) ** 1.2 * 1.2);
      droop[i] = cap * (.08 + .4 * max(0, lump(x * 1.35, seed + 5) - .22));
      rate[i] = .022 + .04 * lump(x * .8, seed + 11);
      if (old) h[i] = old.h[Math.round(i / (n - 1) * (old.h.length - 1))];
    }
    return { key: l, x: l.x + inset, y: l.y, w, n, step, seed, h, full, droop, rate };
  }

  function setLedges(list) {
    const old = ledges.slice(), same = old.length === list.length;
    ledges = list.map((l, i) => {
      let hit = -1, best = 1e9;
      // same number of ledges: a relayout, match by order. Otherwise only a pile of equal width counts as moved.
      if (same) hit = i;
      else old.forEach((o, j) => {
        const c = o && abs(o.key.w - l.w) < 5 ? hypot(o.key.x - l.x, o.y - l.y) : 1e9;
        if (c < best) { best = c; hit = j; }
      });
      const o = hit < 0 ? null : old[hit];
      if (hit >= 0) old[hit] = null;
      if (o && o.key.x === l.x && o.y === l.y && o.key.w === l.w) return o;
      return makeLedge(l, o);
    });
    for (const o of old) if (o) crumble(o); // its button is gone, so the snow falls
    pileData = new Float32Array(ledges.reduce((s, l) => s + (l.n + 1) * 12, 0));
  }

  function land(f, oy) {
    for (const l of ledges) {
      const u = (f.x - l.x) / l.step;
      if (u < 2 || u > l.n - 3 || oy > l.y) continue;
      const i = u | 0;
      if (f.y < l.y - l.h[i]) continue;
      for (let j = -4; j <= 4; j++) {
        const c = i + j;
        if (c > 0 && c < l.n - 1) l.h[c] = min(l.full[c] * 1.12, l.h[c] + .9 * exp(-j * j * .16));
      }
      f.y = -rnd(10, 60); f.x = rnd(0, W);
      return;
    }
  }

  function crumble(l) {
    let i = 0;
    while (i < l.n) {
      const k = min(l.n - i, 2 + (random() * 5 | 0)), m = i + (k >> 1), h = l.h[m], x = l.x + m * l.step;
      if (!REDUCED && h > 1.2) {
        const y = l.y - h * .45, delay = random() ** 2 * .3, size = min(32, k * l.step * 1.15 + h);
        spawn({ x, y, vx: rnd(-55, 55), vy: rnd(-90, 10), size, kind: CLUMP + (random() * 2 | 0), life: rnd(.35, 1.3), drag: .3, grav: 950, delay, floor: H * rnd(.8, .96) });
        powder(x, y, 2 + h * .5 | 0, 70, 60, 8);
        if (random() < .45) cloud(x, y, 26, .28, rnd(-30, 30), rnd(-20, 10), rnd(.7, 1.3));
      }
      i += k;
    }
    for (let j = 0; j < l.n; j++) l.h[j] *= .3 * max(0, lump(l.x + j * 9, time) - .45); // a few crumbs stay
  }

  function drawPiles(dt) {
    let o = 0;
    const d = pileData, vert = (x, y, h, b, s, ly) => { d[o++] = x; d[o++] = y; d[o++] = h; d[o++] = b; d[o++] = s; d[o++] = ly; };
    for (const l of ledges) {
      const { h, full, n } = l;
      for (let i = 0; i < n; i++) {
        h[i] += max(0, full[i] - h[i]) * l.rate[i] * dt;
        const s = (h[min(n - 1, i + 1)] - h[max(0, i - 1)]) / (2 * l.step), x = l.x + i * l.step, b = l.droop[i] * h[i];
        if (i === 0) vert(x, h[i] + 2, h[i], b, s, l.y);       // degenerate vertices separate the strips
        vert(x, h[i] + 2, h[i], b, s, l.y);
        vert(x, -b - 5, h[i], b, s, l.y);
        if (i === n - 1) vert(x, -b - 5, h[i], b, s, l.y);
      }
    }
    if (!o) return;
    gl.useProgram(pile.p);
    gl.uniform2f(pile.res, W, H); gl.uniform1f(pile.t, REDUCED ? 0 : time); gl.uniform1f(pile.dpr, dpr);
    gl.bindVertexArray(pile.vao); gl.bindBuffer(gl.ARRAY_BUFFER, pile.buf);
    gl.bufferData(gl.ARRAY_BUFFER, d, gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, o / 6);
  }

  window.Snow = {
    init(cv) {
      canvas = cv;
      const opt = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false };
      gl = cv.getContext('webgl2', opt);
      if (gl) setupGL();
      cv.addEventListener('webglcontextlost', e => { e.preventDefault(); gl = null; });
      cv.addEventListener('webglcontextrestored', () => { gl = cv.getContext('webgl2', opt); if (gl) setupGL(); });
      this.resize();
    },
    resize() {
      const ow = W, oh = H;
      W = innerWidth || 1; H = innerHeight || 1; dpr = min(devicePixelRatio || 1, 1.5);
      if (canvas) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
      const d = max(.4, min(1.2, Math.round(W * H / 1.3e6 * 5) / 5));
      if (d !== density) { density = d; build(); }
      else for (const f of [...flakes, ...squall, ...wisps]) { f.x *= W / ow; f.y *= H / oh; }
    },
    frame(dt, t) {
      if (!gl || !(dt > 0)) return;
      time = t;
      gHold -= dt;
      if (gHold < 0) gTarget = 0;
      g += (gTarget - g) * (1 - exp(-dt * (abs(gTarget) > abs(g) ? 4 : 1.1)));
      front += dt * 1.5;
      trackPointer(dt);
      const breeze = 26 * sin(t * .13) + 20 * sin(t * .31 + 1) + 30 * max(0, sin(t * .19 + 2)) ** 3;

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      drawPiles(dt);

      instN = 0;
      drawWisps(dt);
      if (abs(g) > .01) { moveFlakes(squall, dt, breeze); drawFlakes(squall, true); }
      moveFlakes(flakes, dt, breeze);
      drawFlakes(flakes, false);
      moveParts(dt);
      gl.useProgram(sprite.p);
      gl.uniform2f(sprite.res, W, H);
      gl.bindVertexArray(sprite.vao); gl.bindBuffer(gl.ARRAY_BUFFER, sprite.buf);
      gl.bufferData(gl.ARRAY_BUFFER, inst, gl.STREAM_DRAW, 0, instN * STRIDE);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, instN);
    },
    setLedges,
    shake() { ledges.forEach(crumble); },
    gust(strength) { // one call blows for ~3 s; repeat it to sustain
      if (REDUCED) return;
      if (abs(g) < .05 || g * strength < 0) front = -.1;
      gTarget = max(-1, min(1, strength)); gHold = 2.2;
    },
    burst(x, y) {
      if (REDUCED) { powder(x, y, 10, 40, 0); return; }
      powder(x, y, 70, 330, 90);
      powder(x, y, 45, 130, 40);
      for (let i = 0; i < 13; i++) {
        const a = rnd(0, 6.28), v = rnd(120, 420);
        spawn({ x, y, vx: cos(a) * v, vy: sin(a) * v - 120, size: rnd(6, 15), kind: CLUMP + (random() * 2 | 0), life: rnd(.4, .9), drag: 1.2, grav: 900, floor: H * rnd(.85, .97) });
      }
      for (let i = 0; i < 14; i++) {
        const a = rnd(0, 6.28), v = rnd(20, 210);
        cloud(x + cos(a) * 8, y + sin(a) * 8, rnd(36, 84), rnd(.12, .3), cos(a) * v, sin(a) * v - 20, rnd(.7, 1.6));
      }
      for (const f of flakes) { // pressure wave
        const dx = f.x - x, dy = f.y - y, d = hypot(dx, dy) + 1, q = 1 - d / 260;
        if (q > 0) { f.vx += dx / d * q * 420; f.vy += dy / d * q * 420; }
      }
    }
  };
})();
