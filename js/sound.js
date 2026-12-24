/* Sound: everything is synthesised. Instruments are struck-resonator models rendered once into buffers
   (cheap to replay), noise effects are filtered live, all of it sits in a generated snowy-valley reverb. */
window.Sound = (() => {
  'use strict';
  const SR = 44100;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const midi = s => {
    const [, n, acc, o] = /^([a-g])([#b]?)(\d)$/.exec(s);
    return { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[n] + (acc === '#' ? 1 : acc ? -1 : 0) + 12 * o + 12;
  };
  const chord = s => s.split(' ').map(midi);

  // ---------------------------------------------------------------- carols
  // pitch:beats, '-' is a rest; a beat is an eighth in 6/8 and a quarter otherwise
  const TANNE = 'f5:.75 f5:.25 f5:1 g5:1 | a5:.75 a5:.25 a5:1.5 a5:.5 | g5:.5 a5:.5 bb5:1 e5:1 |';
  const JINGLE = 'a5:1 a5:1 a5:2 | a5:1 a5:1 a5:2 | a5:1 c6:1 f5:1.5 g5:.5 | a5:4 | bb5:1 bb5:1 bb5:1.5 bb5:.5 | bb5:1 a5:1 a5:1 a5:.5 a5:.5 |';
  const LEISE = 'b5:2 b5:1 a5:1 b5:1 a5:1 | g5:6 | g5:2 e5:1 g5:1 f#5:1 e5:1 | d5:6 | a5:1 g#5:1 a5:1 c6:1 b5:1 a5:1 | g5:6 | a5:1.5 e5:.5 e5:1 f#5:1 e5:1 f#5:1 | g5:6';
  const LEISE_CH = 'G:3 D7:3 | G:6 | C:6 | G:6 | D7:6 | G:6 | Am:3 D7:3 | G:6';
  const TUNES = [
    { name: 'Stille Nacht', bar: 6, beat: .43, pattern: '012-12',
      melody: 'g5:1.5 a5:.5 g5:1 e5:3 | g5:1.5 a5:.5 g5:1 e5:3 | d6:2 d6:1 b5:3 | c6:2 c6:1 g5:3 | a5:2 a5:1 c6:1.5 b5:.5 a5:1 | g5:1.5 a5:.5 g5:1 e5:3 | a5:2 a5:1 c6:1.5 b5:.5 a5:1 | g5:1.5 a5:.5 g5:1 e5:3 | d6:2 d6:1 f6:1.5 d6:.5 b5:1 | c6:3 e6:3 | c6:1.5 g5:.5 e5:1 g5:1.5 f5:.5 d5:1 | c5:6',
      alto: 'e5:1.5 f5:.5 e5:1 c5:3 | e5:1.5 f5:.5 e5:1 c5:3 | f5:2 f5:1 d5:3 | e5:2 e5:1 e5:3 | f5:2 f5:1 a5:1.5 g5:.5 f5:1 | e5:1.5 f5:.5 e5:1 c5:3 | f5:2 f5:1 a5:1.5 g5:.5 f5:1 | e5:1.5 f5:.5 e5:1 c5:3 | d5:2 d5:1 f5:1.5 e5:.5 d5:1 | e5:3 g5:3 | e5:1.5 e5:.5 c5:1 e5:1.5 d5:.5 b4:1 | -:6',
      chords: 'C:6 | C:6 | G7:6 | C:6 | F:6 | C:6 | F:6 | C:6 | G7:6 | C:6 | CG:3 G7:3 | C:6',
      voicing: { C: 'c3 g3 e4', CG: 'g3 c4 e4', F: 'f3 c4 a4', G7: 'g3 b3 f4' } },
    { name: 'O Tannenbaum', bar: 3, beat: .62, pattern: '012',
      melody: `c5:.5 | ${TANNE} g5:1 f5:1 -:.5 c6:.5 | c6:.5 a5:.5 d6:1.5 c6:.5 | c6:.5 bb5:.5 bb5:1.5 bb5:.5 | bb5:.5 g5:.5 c6:1.5 bb5:.5 | bb5:.5 a5:.5 a5:1 -:.5 c5:.5 | ${TANNE} g5:1 f5:1.5`,
      chords: '-:.5 | F:2 C7:1 | F:3 | Gm:2 C7:1 | C7:1 F:2 | F:1 Bb:2 | C7:3 | C7:3 | F:3 | F:2 C7:1 | F:1 Dm:2 | Gm:2 C7:1 | C7:1 F:1.5',
      voicing: { F: 'f3 c4 a4', C7: 'c3 bb3 e4', Gm: 'g3 bb3 d4', Bb: 'bb3 d4 f4', Dm: 'd3 a3 f4' } },
    { name: 'Leise rieselt der Schnee', bar: 6, beat: .36, pattern: '012121',
      melody: `${LEISE} | ${LEISE}`, chords: `${LEISE_CH} | ${LEISE_CH}`,
      voicing: { G: 'g3 d4 b4', D7: 'd3 c4 f#4', C: 'c3 g3 e4', Am: 'a3 c4 e4' } },
    { name: 'Jingle Bells', bar: 4, beat: .37, pattern: '0212',
      melody: `${JINGLE} a5:1 g5:1 g5:1 a5:1 | g5:2 c6:2 | ${JINGLE} c6:1 c6:1 bb5:1 g5:1 | f5:4`,
      chords: 'F:4 | F:4 | F:4 | F:4 | Bb:4 | F:4 | G7:4 | C7:4 | F:4 | F:4 | F:4 | F:4 | Bb:4 | F:4 | C7:4 | F:4',
      voicing: { F: 'f3 c4 a4', Bb: 'bb3 d4 f4', G7: 'g3 b3 f4', C7: 'c3 bb3 e4' } }
  ];
  const parse = s => s.split('|').map(bar => bar.trim().split(/\s+/).map(x => { const [p, d] = x.split(':'); return [p, +d]; }));

  // -> { events: [[seconds, midi, velocity]], length }
  function compile(tune) {
    const events = [];
    const total = parse(tune.melody).flat().reduce((s, n) => s + n[1], 0), pickup = parse(tune.melody)[0].reduce((s, n) => s + n[1], 0) % tune.bar;
    const rit = 1.5 * tune.bar;
    const time = b => (b + Math.max(0, (b - total + rit) / rit) ** 2 * tune.bar * .3) * tune.beat;
    const add = (b, m, v) => {
      const pos = (b - pickup + tune.bar) % tune.bar;
      events.push([Math.max(0, time(b) + rnd(-.011, .011)), m, v * (pos < .01 ? 1.12 : 1) * rnd(.88, 1.06)]);
    };
    const voice = (src, vel) => { let b = 0; for (const [p, d] of parse(src).flat()) { if (p !== '-') add(b, midi(p), vel); b += d; } };
    voice(tune.melody, 1);
    if (tune.alto) voice(tune.alto, .36);
    let b = 0;
    for (const [name, d] of parse(tune.chords).flat()) {
      if (name !== '-') {
        const notes = chord(tune.voicing[name]);
        for (let i = 0; i < d; i++) if (tune.pattern[i] !== '-') add(b + i, notes[tune.pattern[i]], i ? .27 : .46);
      }
      b += d;
    }
    return { events: events.sort((x, y) => x[0] - y[0]), length: time(total) };
  }

  // ---------------------------------------------------------------- instruments
  // Self-contained, because its source also runs in a worker. synth()(key) -> [left, right]; key is 'kind:midi' or 'kind:variant'
  function synth() {
    const SR = 44100, rnd = (a, b) => a + Math.random() * (b - a);
    const pair = seconds => { const n = Math.ceil(seconds * SR); return [new Float32Array(n), new Float32Array(n)]; };
    // modes: [freq, amp, T60, pan -1..1, onset]; each is a decaying two-pole resonator. noise: [amp, T60, lowpass 0..1]
    function strike(modes, noise, longest = 4) {
      const out = pair(Math.min(longest, Math.max(...modes.map(([, , t60, , on = 0]) => on + t60 * .9)))), [L, R] = out, n = L.length;
      for (const [f, a, t60, pan = 0, on = 0] of modes) {
        if (f > 17000) continue;
        const w = 2 * Math.PI * f / SR, r = Math.exp(-6.91 / (t60 * SR)), c1 = 2 * r * Math.cos(w), c2 = r * r;
        const l = a * Math.cos((pan + 1) * Math.PI / 4), rr = a * Math.sin((pan + 1) * Math.PI / 4);
        const start = Math.floor(on * SR), end = Math.min(n, start + Math.ceil(t60 * 1.4 * SR));
        let y1 = 0, y2 = -Math.sin(w) / r;
        for (let i = start; i < end; i++) { L[i] += l * y1; R[i] += rr * y1; const y = c1 * y1 - c2 * y2; y2 = y1; y1 = y; }
      }
      const [a, t60, k] = noise ?? [0, 0, 0], r = Math.exp(-6.91 / (t60 * SR)), end = Math.min(n, t60 * 1.4 * SR);
      for (let i = 0, e = a, lp = 0; i < end; i++, e *= r) { lp += k * (rnd(-1, 1) - lp); L[i] += lp * e; R[i] += lp * e; }
      return finish(out);
    }
    function finish(out) { // normalise to peak 1, soften both ends
      let peak = 0;
      for (const d of out) for (const v of d) peak = Math.max(peak, Math.abs(v));
      for (const d of out) for (let i = 0; i < d.length; i++) d[i] *= Math.min(1, i / 40, (d.length - i) / 3000) / peak;
      return out;
    }
    const twins = (f, detune, modes) => modes.flatMap(([k, a, d], i) => [[f * k, a, d, i % 2 ? -.45 : .45], [f * k * (1 + detune) + .2, a * .5, d * .95, i % 2 ? .5 : -.5]]);
    const pitched = {
      // music-box tine: clamped-bar overtone at 6.27, a slightly detuned twin for shimmer, knock of the wooden case
      box(f) { const s = (660 / f) ** .45, p = Math.log2(f / 500) * .3; return strike([[f, 1, 2.9 * s, p], [f * 1.0017, .3, 2.4 * s, -p], [f * 2.002, .13, 1.1 * s, p], [f * 3.01, .05, .6, -p], [f * 6.27, .085, .22, p], [410, .05, .05], [730, .04, .04]], [.05, .008, .4], 3.6); },
      celesta(f) { const s = (660 / f) ** .4; return strike([[f, 1, 2.6 * s, -.2], [f * 1.0012, .35, 2.8 * s, .4], [f * 2.01, .1, 1.2 * s, .2], [f * 4.02, .22, .7 * s, -.4], [f * 9.1, .05, .18, .4]], [.1, .01, .3]); },
      harp: f => strike([1, 2, 3, 4, 5, 6, 7].map(k => [f * k * (1 + .0002 * k * k), (k % 2 ? 1 : .7) / k ** 1.45, 2.2 / k ** .6 * (440 / f) ** .3, k % 2 ? -.35 : .35]), [.12, .02, .25], 2.6),
      // church bell: hum, prime, minor tierce, quint, nominal ... each with a detuned twin that makes it warble
      tower: f => strike(twins(f, .0013, [[.5, .55, 6], [1, .75, 4.5], [1.19, .42, 3.6], [1.5, .16, 2.4], [2, .8, 2.6], [2.52, .2, 1.5], [2.67, .16, 1.2], [3.01, .25, 1.1], [4.1, .16, .7], [5.4, .09, .45], [6.8, .05, .3]]), [.25, .05, .15], 5),
      // tuned carillon bell: tierce kept low so that full chords stay clean
      chime: f => strike(twins(f, .001, [[.5, .3, 3.6], [1, 1, 3.2], [1.2, .07, 2], [2, .5, 2], [3, .16, 1], [4.1, .1, .6], [5.4, .05, .35]]), [.12, .03, .2], 3),
      timpani: f => strike([[f, 1, 1.5], [f * 1.5, .55, 1.1, -.3], [f * 1.98, .32, .8, .3], [f * 2.44, .16, .6], [f * 3.2, .08, .3]], [.5, .06, .06])
    };
    const other = {
      // one shake of a leather strap: many small bells hit within a few hundredths of a second
      sleigh: () => strike(Array.from({ length: 16 }, () => {
        const f = rnd(2500, 5600), a = rnd(.3, 1), t60 = rnd(.16, .5), pan = rnd(-.8, .8), on = rnd(0, .085) * Math.random();
        return [1, 1.48, 2.11].map((k, i) => [f * k, a / (1 + i * 1.3), t60 / (1 + i * .5), pan, on]);
      }).flat()),
      tick() { const f = rnd(980, 1120); return strike([[f, 1, .035], [f * 1.61, .6, .026, -.2], [f * 2.75, .4, .018, .2], [f * 4.3, .22, .075, .3], [f * 5.17, .14, .06, -.3], [240, .5, .03]], [.5, .006, .5]); },
      thud() { // distant firework
        const out = pair(1.5), f0 = rnd(70, 95), lp = [0, 0], lp2 = [0, 0];
        for (let i = 0, phase = 0; i < out[0].length; i++) {
          const t = i / SR, k = .02 + .12 * Math.exp(-t * 14);
          phase += 2 * Math.PI * (34 + f0 * Math.exp(-t * 9)) / SR;
          out.forEach((d, c) => { lp[c] += k * (rnd(-1, 1) - lp[c]); lp2[c] += k * (lp[c] - lp2[c]); d[i] = Math.min(1, t / .012) * (Math.sin(phase) * Math.exp(-t * 6) + lp2[c] * 6 * Math.exp(-t * 3.6)); });
        }
        return finish(out);
      },
      scratch() { // match head dragged over the box: irregular bright grains
        const out = pair(.34), n = out[0].length;
        for (let i = 0, grain = 0; i < n; i++) { if (Math.random() < .012) grain = rnd(.2, 1); grain *= .994; for (const d of out) d[i] = rnd(-1, 1) * grain * Math.sin(Math.PI * (i / n) ** .6); }
        return finish(out);
      },
      white() { const out = pair(5); for (const d of out) for (let i = 0; i < d.length; i++) d[i] = rnd(-1, 1); return out; },
      valley() { // impulse response: a tail that darkens with time, plus three soft echoes from the opposite slope
        const out = pair(2.4);
        out.forEach((d, c) => {
          const n = d.length, pre = Math.floor((.022 + c * .004) * SR);
          for (let i = pre, lp = 0; i < n; i++) {
            const t = (i - pre) / SR;
            lp += (.06 + .5 * Math.exp(-t * 2.6)) * (rnd(-1, 1) - lp);
            d[i] = lp * Math.exp(-t * 2.3) * Math.min(1, t / .03 + .3) * Math.min(1, (n - i) / (.6 * SR));
          }
          for (const [t, a] of [[.19, .5], [.33, .35], [.52, .22]]) for (let i = 0, at = Math.floor((t + c * .013) * SR); i < 300; i++) d[at + i] += rnd(-a, a) * .6 * Math.exp(-i / 90);
        });
        return out;
      }
    };
    return key => { const [kind, x] = key.split(':'); return pitched[kind] ? pitched[kind](440 * 2 ** ((x - 69) / 12)) : other[kind](); };
  }

  const bank = new Map(), root = m => Math.round(m / 3) * 3; // one sample per minor third, repitched in between
  const store = (key, [l, r]) => {
    const b = new AudioBuffer({ length: l.length, numberOfChannels: 2, sampleRate: SR });
    b.copyToChannel(l, 0); b.copyToChannel(r, 1); bank.set(key, b); return b;
  };
  let local; // builds on the spot whatever the worker has not delivered
  const cached = key => bank.get(key) ?? store(key, (local ??= synth())(key));
  const sample = (kind, variants = 1) => cached(kind + ':' + Math.floor(Math.random() * variants));

  function prerender() { // off the main thread, while the family is still typing names
    const range = (kind, lo, hi) => { const l = []; for (let m = root(midi(lo)); m <= root(midi(hi)); m += 3) l.push(kind + ':' + m); return l; };
    const keys = ['valley:0', 'white:0', ...range('box', 'c3', 'f6'), ...['tick', 'sleigh', 'thud', 'scratch'].flatMap(k => [0, 1, 2, 3].map(v => k + ':' + v)),
      ...range('timpani', 'd2', 'a2'), ...range('celesta', 'd3', 'd7'), ...range('harp', 'd4', 'd7'), ...range('tower', 'd3', 'a4'), ...range('chime', 'd3', 'd6')];
    try {
      const url = URL.createObjectURL(new Blob([`const make = (${synth})(); for (const key of ${JSON.stringify(keys)}) { const c = make(key); postMessage([key, c], c.map(x => x.buffer)); } close();`]));
      const worker = new Worker(url);
      worker.onmessage = ({ data: [key, c] }) => { if (!bank.has(key)) store(key, c); };
      worker.onerror = e => e.preventDefault();
    } catch { /* no worker, no AudioBuffer: samples are built on demand */ }
  }
  if (window.AudioBuffer) prerender();

  // ---------------------------------------------------------------- mixer
  function buildRig(ctx) {
    const gain = (v, ...to) => { const g = ctx.createGain(); g.gain.value = v; to.forEach(d => g.connect(d)); return g; };
    const comp = (threshold, ratio, attack, release, to) => { const c = ctx.createDynamicsCompressor(); Object.entries({ threshold, ratio, attack, release, knee: 8 }).forEach(([k, v]) => { c[k].value = v; }); c.connect(to); return c; };
    const out = gain(1, ctx.destination);
    const clip = ctx.createWaveShaper(); // last safety: transparent below .7, can never reach 1
    clip.curve = Float32Array.from({ length: 4097 }, (_, i) => { const x = i / 2048 - 1, a = Math.abs(x); return Math.sign(x) * (a < .7 ? a : .7 + .26 * Math.tanh((a - .7) / .26)); });
    clip.connect(out);
    const master = comp(-16, 2.5, .006, .3, clip);
    const verb = ctx.createConvolver(); verb.buffer = cached('valley:0'); verb.connect(master);
    const bus = (dry, wet) => gain(1, gain(dry, master), gain(wet, verb));
    const duck = bus(1, .55);
    return { ctx, out, duck, music: gain(.05, duck), air: bus(2.6, 0), fx: bus(1, .3), far: bus(.45, .9) };
  }
  // fire-and-forget voice, unhooked when it ends
  function play(rig, buf, t, level, dest, rate = 1) {
    const s = rig.ctx.createBufferSource(), g = rig.ctx.createGain();
    s.buffer = buf; s.playbackRate.value = rate; g.gain.value = level;
    s.connect(g).connect(dest); s.start(Math.max(0, t));
    s.onended = () => g.disconnect();
  }
  const note = (rig, kind, m, t, level, dest) => play(rig, cached(kind + ':' + root(m)), t, level, dest, 2 ** ((m - root(m)) / 12));
  // filtered noise; freq and level are [[seconds, value], ...]
  function hiss(rig, t, type, q, freq, level, dest) {
    const s = rig.ctx.createBufferSource(), f = rig.ctx.createBiquadFilter(), g = rig.ctx.createGain();
    s.buffer = sample('white'); s.loop = true; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(freq[0][1], t); for (const [dt, v] of freq) f.frequency.exponentialRampToValueAtTime(v, t + dt);
    g.gain.setValueAtTime(0, t); for (const [dt, v] of level) g.gain.linearRampToValueAtTime(v, t + dt);
    s.connect(f).connect(g).connect(dest); s.start(t, rnd(0, 4)); s.stop(t + level[level.length - 1][0] + .02);
    s.onended = () => g.disconnect();
  }
  function duckMusic(rig, t, level, hold) {
    const g = rig.duck.gain;
    g.cancelScheduledValues(t); g.setTargetAtTime(level, t, .12); g.setTargetAtTime(1, t + hold, .9);
  }
  function wind(rig) {
    const { ctx } = rig, src = ctx.createBufferSource(); src.buffer = sample('white'); src.loop = true;
    const layer = (type, f, q, level, sweeps) => {
      const b = ctx.createBiquadFilter(), g = ctx.createGain(); b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = level;
      src.connect(b).connect(g).connect(rig.air);
      for (const [rate, df, dg] of sweeps) { const o = ctx.createOscillator(); o.frequency.value = rate; for (const [amt, p] of [[df, b.frequency], [dg, g.gain]]) { const a = ctx.createGain(); a.gain.value = amt; o.connect(a).connect(p); } o.start(); }
    };
    layer('lowpass', 330, .4, .012, [[.061, 130, .005], [.023, 70, .004]]);
    layer('bandpass', 760, 7, .006, [[.047, 210, .003], [.109, 60, .002]]);
    src.start();
  }

  // ---------------------------------------------------------------- effects: (rig, time, ...)
  const FX = {
    tick(rig, t, strength = 1) { play(rig, sample('tick', 4), t, .16 + .38 * Math.min(1, Math.max(0, strength)), rig.fx, rnd(.93, 1.07)); },
    spin(rig, t) {
      duckMusic(rig, t, .3, 5.6);
      hiss(rig, t, 'bandpass', .8, [[0, 220], [.55, 1300], [2.4, 260]], [[.45, .62], [1, .3], [2.4, 0]], rig.fx);
      // trotting horse: pairs of shakes that slow down and fade
      for (let s = 0, i = 0; s < 5.7; i++) { play(rig, sample('sleigh', 4), t + s + rnd(0, .012), .6 * (i % 2 ? .6 : 1) * Math.exp(-s / 2.6), rig.fx, rnd(.94, 1.05)); s += .15 + s * .032; }
    },
    drum(rig, t) {
      duckMusic(rig, t, .12, 1.9);
      const roll = rig.ctx.createGain(); roll.connect(rig.fx); rig.roll = roll;
      for (let s = 0, i = 0; s < 1.78; s += .066, i++) {
        const h = t + s + rnd(0, .006);
        const c = s / 1.78, swell = .08 + .32 * c * c;
        note(rig, 'timpani', 45, h, swell * (i % 2 ? .82 : 1), roll);
        if (i % 2 === 0) play(rig, sample('sleigh', 4), h, .05 + .2 * c * c, roll, rnd(.95, 1.06));
        if (i % 3 === 0) note(rig, 'celesta', [69, 73, 76, 79, 81, 85, 88, 91, 93][i / 3], h, .05 + .13 * c, roll);
      }
      setTimeout(() => roll.disconnect(), 6000);
    },
    reveal(rig, t) {
      duckMusic(rig, t, .1, 3.6);
      rig.roll?.gain.setTargetAtTime(0, t, .04);
      const run = chord('d4 e4 f#4 a4 b4 d5 e5 f#5 a5 b5 d6 e6 f#6 a6 b6 d7'), top = .74;
      run.forEach((m, i) => {
        const s = top * (i / run.length) ** .85;
        note(rig, 'harp', m, t + s, .08 + .08 * i / run.length, rig.fx);
        if (i > 4) note(rig, 'celesta', m, t + s + .008, .07, rig.fx);
      });
      note(rig, 'timpani', 38, t + top, .24, rig.fx);
      note(rig, 'tower', 50, t + top, .2, rig.far); note(rig, 'tower', 62, t + top + .02, .15, rig.far); note(rig, 'tower', 57, t + top + .62, .13, rig.far); note(rig, 'tower', 62, t + top + 1.2, .11, rig.far);
      chord('d4 a4 d5 f#5 a5 d6 f#6').forEach((m, i) => { note(rig, 'celesta', m, t + top + i * .011, .12, rig.fx); note(rig, 'harp', m, t + top + i * .011, .09, rig.fx); });
      for (let i = 0; i < 9; i++) play(rig, sample('sleigh', 4), t + top + i * .1, .24 * Math.exp(-i / 3.2), rig.fx, rnd(.98, 1.1));
      chord('a6 d7 f#6 a6 d7').forEach((m, i) => note(rig, 'celesta', m, t + top + .45 + i * .17, .06 * .85 ** i, rig.far)); // falling sparkles
    },
    puff(rig, t) {
      hiss(rig, t, 'lowpass', .5, [[0, 500], [.06, 1500], [.42, 240]], [[.035, .7], [.13, .36], [.42, 0]], rig.fx);
      hiss(rig, t + .02, 'bandpass', 1.4, [[0, 1900], [.3, 800]], [[.04, .11], [.3, 0]], rig.fx);
      hiss(rig, t + .3, 'highpass', .5, [[0, 5200], [.7, 7000]], [[.05, .011], [.7, 0]], rig.fx); // smoking wick
    },
    ignite(rig, t) {
      const f = rig.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 3400; f.Q.value = .7; f.connect(rig.fx);
      play(rig, sample('scratch', 4), t, .55, f, rnd(.92, 1.08));
      hiss(rig, t + .2, 'lowpass', .6, [[0, 260], [.12, 1700], [.75, 260]], [[.09, .5], [.24, .26], [.8, 0]], rig.fx);
      hiss(rig, t + .2, 'highpass', .5, [[0, 3600], [.5, 5200]], [[.05, .07], [.5, 0]], rig.fx);
      play(rig, sample('thud', 4), t + .22, .3, rig.fx, 1.5);
      for (let i = 0; i < 6; i++) play(rig, sample('tick', 4), t + .5 + rnd(0, .9), rnd(.015, .04), rig.fx, rnd(1.8, 2.6)); // crackle
      setTimeout(() => f.disconnect(), 4000);
    },
    finale(rig, t) {
      duckMusic(rig, t, 0, 12.6);
      // the peal: every bell swings with its own period, stepping back while the hymn sounds
      for (const [m, period, first, level] of [[50, 1.62, 0, .32], [57, 1.27, .35, .25], [62, 1.06, .62, .2], [66, .87, .9, .13], [69, .74, 1.15, .1]])
        for (let s = first; s < 11.6; s += period * rnd(.985, 1.015)) note(rig, 'tower', m, t + s, level * (s < 1.7 ? 1 : s < 10 ? .42 : .75), rig.far);
      // "O du fröhliche, o du selige, gnadenbringende Weihnachtszeit" in D: [melody, ...lower voices], half notes
      const A = [['a5 f#5 d5 d4', 1], ['b5 g5 d5 g3', 1], ['a5 f#5 d5 a3', .75], ['g5', .25], ['f#5 d5 a4 d4', .5], ['g5 e5 c#5 a3', .5]];
      const hymn = [...A, ...A, ['a5 f#5 d5 d4', 1], ['a5 f#5 d5 f#3', 1], ['b5 g#5 e5 e3', 1], ['c#6 a5 e5 a3', .5], ['d6 a5 f#5 d4', .5], ['c#6 a5 e5 e4', 1], ['b5 g#5 d5 e3', 1], ['a5 e5 c#5 a3', 2]];
      let b = 0;
      for (const [notes, d] of hymn) {
        const s = t + 1.75 + b * .57;
        chord(notes).forEach((m, i) => {
          const h = s + i * .009 + rnd(0, .006);
          note(rig, 'chime', m, h, i ? .11 : .18, rig.fx);
          if (!i) note(rig, 'celesta', m + 12, h, .08, rig.fx);
        });
        if (b % 4 === 0) { note(rig, 'timpani', 38, s, .2, rig.fx); play(rig, sample('sleigh', 4), s, .1, rig.fx); }
        b += d;
      }
      const end = t + 1.75 + b * .57; // home to D while the peal rings out
      chord('d6 a5 f#5 d5 a4 d4 d3').forEach((m, i) => { note(rig, 'chime', m, end + i * .02, .11, rig.fx); note(rig, 'celesta', m, end + i * .02, .07, rig.fx); });
      note(rig, 'timpani', 38, end, .4, rig.fx);
      for (let i = 0; i < 10; i++) play(rig, sample('thud', 4), t + .5 + i * 1.12 + rnd(0, .6), rnd(.22, .5), rig.far, rnd(.75, 1.1));
    }
  };

  // ---------------------------------------------------------------- live playback
  let rig = null, muted = false, lastTick = 0, song = -1, seq = null, index = 0;
  const nextSong = at => { song = (song + 1) % TUNES.length; seq = compile(TUNES[song]); seq.at = at; index = 0; };
  function pump() {
    if (rig.ctx.state !== 'running') return;
    const now = rig.ctx.currentTime;
    while (seq.at + (seq.events[index]?.[0] ?? 0) < now + .8) {
      if (index === seq.events.length) { nextSong(seq.at + seq.length + 4.5); break; }
      const [s, m, v] = seq.events[index++];
      if (seq.at + s > now - .05) note(rig, 'box', m, seq.at + s, v, rig.music);
    }
  }
  const power = () => { rig.ctx[document.hidden ? 'suspend' : 'resume']().catch(() => {}); };
  const live = name => (...args) => { if (rig && !document.hidden) FX[name](rig, rig.ctx.currentTime + .005, ...args); };

  return {
    unlock() {
      if (rig) return power();
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      try { rig = buildRig(new Ctx({ sampleRate: SR, latencyHint: 'balanced' })); } catch { return; }
      const g = rig.out.gain;
      g.value = 0; if (!muted) g.setTargetAtTime(1, 0, .5);
      wind(rig); nextSong(1.6);
      document.addEventListener('visibilitychange', power);
      setInterval(pump, 200); power();
    },
    setMuted(b) {
      muted = !!b;
      if (!rig) return;
      const t = rig.ctx.currentTime; rig.out.gain.cancelScheduledValues(t); rig.out.gain.setTargetAtTime(muted ? 0 : 1, t, .18);
    },
    tick(strength) {
      if (!rig || rig.ctx.currentTime - lastTick < .028) return; // about 35 clicks a second still read as a purr
      lastTick = rig.ctx.currentTime; live('tick')(strength);
    },
    spin: live('spin'), drum: live('drum'), reveal: live('reveal'), puff: live('puff'), ignite: live('ignite'),
    finale() {
      if (!rig || document.hidden) return;
      nextSong(rig.ctx.currentTime + 13.4); live('finale')();
    },
    _test: { TUNES, parse, compile, midi, buildRig, FX, wind, note } // offline rendering and score check
  };
})();
