// Audio: every sound is synthesised — typewriter mechanics via modal synthesis baked into buffers,
// location ambiences (surf, wind, rain, birds, insects, bells, foghorn) scheduled live, all routed
// through a window filter (open = full band, closed = muffled) and two convolution reverbs.
import { rng, clamp, lerp } from './util.js';

const SR = 44100;

// ---------------------------------------------------------------- tiny DSP toolkit
function coeffs(type, f, q, sr = SR) {
  const w = 2 * Math.PI * clamp(f, 10, sr * 0.45) / sr, cw = Math.cos(w), sw = Math.sin(w), a = sw / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lp') { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2; a0 = 1 + a; a1 = -2 * cw; a2 = 1 - a; }
  else if (type === 'hp') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2; a0 = 1 + a; a1 = -2 * cw; a2 = 1 - a; }
  else { b0 = a; b1 = 0; b2 = -a; a0 = 1 + a; a1 = -2 * cw; a2 = 1 - a; }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}
// direct-form-I biquad whose cutoff can be swept without resetting its state
function biquad(type, f, q, sr = SR) {
  let c = coeffs(type, f, q, sr);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const run = (x) => { const y = c[0] * x + c[1] * x1 + c[2] * x2 - c[3] * y1 - c[4] * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
  run.set = (ff) => { c = coeffs(type, ff, q, sr); };
  return run;
}

class Bake {
  constructor(sec, seed = 1) { this.n = Math.ceil(sec * SR); this.L = new Float32Array(this.n); this.R = new Float32Array(this.n); this.r = rng(seed); }
  // damped sinusoid modes: [freq, tau, amp]
  modes(t0, list, { jitter = 0.03, stereo = 0.15 } = {}) {
    const s0 = Math.floor(t0 * SR);
    for (const [f0, tau, amp] of list) {
      const f = f0 * (1 + (this.r() - 0.5) * 2 * jitter), ph = this.r() * 6.28;
      const len = Math.min(this.n - s0, Math.floor(tau * 7 * SR));
      const pan = (this.r() - 0.5) * stereo;
      for (let i = 0; i < len; i++) {
        const t = i / SR, v = Math.sin(2 * Math.PI * f * t + ph) * Math.exp(-t / tau) * amp * Math.min(1, i / 8);
        this.L[s0 + i] += v * (1 - pan); this.R[s0 + i] += v * (1 + pan);
      }
    }
    return this;
  }
  // filtered noise burst with attack/decay envelope
  noise(t0, dur, { type = 'bp', f = 1000, q = 1, amp = 1, attack = 0.0005, decay = null, sweep = null, stereo = 0.2, env = null } = {}) {
    const s0 = Math.floor(t0 * SR), len = Math.min(this.n - s0, Math.floor(dur * SR));
    const flL = biquad(type, f, q), flR = biquad(type, f * 1.01, q);
    for (let i = 0; i < len; i++) {
      const t = i / SR;
      if (sweep && i % 32 === 0) { const ff = sweep(t / dur); flL.set(ff); flR.set(ff * 1.01); }
      let e = env ? env(t / dur) : Math.min(1, t / attack) * (decay ? Math.exp(-t / decay) : 1 - t / dur);
      const nL = this.r() * 2 - 1, nR = lerp(nL, this.r() * 2 - 1, stereo);
      this.L[s0 + i] += flL(nL) * e * amp; this.R[s0 + i] += flR(nR) * e * amp;
    }
    return this;
  }
  tone(t0, dur, fn, { amp = 1, pan = 0 } = {}) {
    // fn(t, u) -> [freq, gain]
    const s0 = Math.floor(t0 * SR), len = Math.min(this.n - s0, Math.floor(dur * SR));
    let ph = 0;
    for (let i = 0; i < len; i++) {
      const t = i / SR, [f, g, shape] = fn(t, t / dur);
      ph += 2 * Math.PI * f / SR;
      let v = shape === 'saw' ? ((ph / (2 * Math.PI)) % 1) * 2 - 1 : shape === 'tri' ? Math.asin(Math.sin(ph)) * 0.6366 : Math.sin(ph);
      v *= g * amp;
      this.L[s0 + i] += v * (1 - pan); this.R[s0 + i] += v * (1 + pan);
    }
    return this;
  }
  filter(type, f, q = 0.7) { const a = biquad(type, f, q), b = biquad(type, f, q); for (let i = 0; i < this.n; i++) { this.L[i] = a(this.L[i]); this.R[i] = b(this.R[i]); } return this; }
  gain(g) { for (let i = 0; i < this.n; i++) { this.L[i] *= g; this.R[i] *= g; } return this; }
  normalize(peak = 0.9) { let m = 1e-6; for (let i = 0; i < this.n; i++) m = Math.max(m, Math.abs(this.L[i]), Math.abs(this.R[i])); return this.gain(peak / m); }
  fade(inS = 0.002, outS = 0.01) { const a = inS * SR, b = outS * SR; for (let i = 0; i < this.n; i++) { const g = Math.min(1, i / a, (this.n - i) / b); this.L[i] *= g; this.R[i] *= g; } return this; }
  buffer(ctx) { const b = ctx.createBuffer(2, this.n, SR); b.copyToChannel(this.L, 0); b.copyToChannel(this.R, 1); return b; }
}

// ---------------------------------------------------------------- typewriter sounds
function bakeStrike(ctx, seed, heavy = 1) {
  const b = new Bake(0.22, seed);
  const r = b.r;
  const tHit = 0.032 + r() * 0.006;
  // key top tap (finger on glass key)
  b.noise(0, 0.006, { f: 1900 + r() * 400, q: 1.4, amp: 0.25 });
  b.modes(0.0005, [[430, 0.012, 0.05], [1250, 0.006, 0.04]]);
  // type slug hits the platen through the ribbon: sharp transient + frame modes
  b.noise(tHit, 0.0025, { type: 'hp', f: 2600, q: 0.7, amp: 1.1 * heavy });
  b.noise(tHit, 0.03, { f: 1150 + r() * 120, q: 5, amp: 0.8 * heavy, decay: 0.008 });
  b.modes(tHit, [[168 + r() * 20, 0.035, 0.55 * heavy], [330, 0.02, 0.25], [1180, 0.016, 0.3], [2320, 0.012, 0.18], [3480, 0.014, 0.12], [5150, 0.008, 0.08]]);
  // escapement tick
  const tEsc = tHit + 0.03 + r() * 0.006;
  b.noise(tEsc, 0.0015, { type: 'hp', f: 3500, q: 0.7, amp: 0.35 });
  b.modes(tEsc, [[4150, 0.008, 0.08], [6400, 0.005, 0.05], [2700, 0.01, 0.05]]);
  // typebar falls back onto felt
  b.noise(tHit + 0.09, 0.01, { type: 'lp', f: 700, q: 0.7, amp: 0.12 });
  return b.filter('hp', 60).normalize(0.85).fade(0.0005, 0.02).buffer(ctx);
}
function bakeSpace(ctx, seed) {
  const b = new Bake(0.18, seed);
  b.noise(0, 0.008, { f: 1300, q: 1, amp: 0.4 });
  b.modes(0.004, [[210, 0.04, 0.5], [520, 0.02, 0.2], [1500, 0.01, 0.1]]);
  b.noise(0.05, 0.0015, { type: 'hp', f: 3500, q: 0.7, amp: 0.35 });
  b.modes(0.05, [[4150, 0.008, 0.1], [6400, 0.005, 0.05]]);
  return b.normalize(0.6).fade().buffer(ctx);
}
function bakeShift(ctx) {
  const b = new Bake(0.25, 7);
  b.noise(0, 0.01, { f: 900, q: 1, amp: 0.4 });
  b.modes(0.004, [[95, 0.06, 0.7], [160, 0.05, 0.5], [640, 0.02, 0.2]]);
  b.noise(0.012, 0.02, { type: 'lp', f: 500, q: 0.7, amp: 0.5 });
  return b.normalize(0.7).fade().buffer(ctx);
}
function bakeBell(ctx) {
  const b = new Bake(2.0, 3);
  b.noise(0, 0.002, { type: 'hp', f: 3000, amp: 0.5 });
  b.modes(0, [[2240, 0.55, 1], [5610, 0.25, 0.35], [3710, 0.2, 0.18], [8030, 0.12, 0.1], [6020, 0.3, 0.12]], { jitter: 0, stereo: 0.05 });
  return b.normalize(0.7).fade(0.0005, 0.3).buffer(ctx);
}
function bakeReturn(ctx, dur, seed) {
  const b = new Bake(dur + 0.5, seed);
  const r = b.r;
  // line-space ratchet
  for (let k = 0; k < 2; k++) { b.noise(k * 0.035, 0.002, { type: 'hp', f: 3000, amp: 0.6 }); b.modes(k * 0.035, [[2900, 0.01, 0.2], [1500, 0.015, 0.2]]); }
  b.modes(0.0, [[240, 0.05, 0.3]]);
  // carriage slide: rolling bearings + rack
  b.noise(0.06, dur, { f: 900, q: 1.2, amp: 0.35, env: (u) => Math.sin(Math.min(1, u * 1.3) * Math.PI) ** 0.6, sweep: (u) => 700 + u * 900 });
  for (let k = 0; k < dur * 90; k++) { const t = 0.06 + r() * dur; b.noise(t, 0.001, { type: 'hp', f: 4000, amp: 0.12 + r() * 0.1 }); }
  // end thunk against the margin stop
  const te = 0.06 + dur;
  b.noise(te, 0.004, { type: 'hp', f: 1500, amp: 0.9 });
  b.modes(te, [[120, 0.07, 1], [260, 0.04, 0.5], [880, 0.025, 0.3], [2100, 0.012, 0.15]]);
  return b.filter('hp', 50).normalize(0.85).fade(0.001, 0.1).buffer(ctx);
}
function bakeRatchet(ctx, clicks = 3, gap = 0.045) {
  const b = new Bake(clicks * gap + 0.1, 11);
  for (let k = 0; k < clicks; k++) { b.noise(k * gap, 0.0015, { type: 'hp', f: 2800, amp: 0.5 }); b.modes(k * gap, [[2600, 0.008, 0.2], [1300, 0.01, 0.15], [420, 0.015, 0.1]]); }
  return b.normalize(0.5).fade().buffer(ctx);
}
function bakePaper(ctx, dur = 1.3) {
  const b = new Bake(dur, 13); const r = b.r;
  b.noise(0, dur, { f: 2500, q: 0.6, amp: 0.3, env: (u) => Math.sin(u * Math.PI) * (0.6 + 0.4 * Math.sin(u * 23)) });
  for (let k = 0; k < 70; k++) b.noise(r() * dur * 0.9, 0.004 + r() * 0.01, { type: 'hp', f: 2000 + r() * 3000, amp: 0.2 + r() * 0.3 });
  return b.normalize(0.5).fade(0.05, 0.2).buffer(ctx);
}
function bakeClick(ctx, seed, f = 3200) {
  const b = new Bake(0.2, seed);
  b.noise(0, 0.0015, { type: 'hp', f: 2000, amp: 1 });
  b.modes(0, [[f, 0.01, 0.4], [f * 1.7, 0.006, 0.2], [600, 0.02, 0.15]]);
  b.noise(0.035, 0.0015, { type: 'hp', f: 2500, amp: 0.6 });
  b.modes(0.035, [[f * 1.1, 0.008, 0.3]]);
  for (let k = 0; k < 6; k++) b.modes(0.05 + k * 0.012, [[5200 + k * 300, 0.01, 0.05]]); // chain jingle
  return b.normalize(0.5).fade().buffer(ctx);
}
function bakeClink(ctx) {
  const b = new Bake(0.9, 17);
  b.noise(0, 0.002, { type: 'hp', f: 3000, amp: 0.6 });
  b.modes(0, [[2810, 0.25, 0.6], [4150, 0.18, 0.4], [6320, 0.1, 0.25], [1590, 0.12, 0.2]], { jitter: 0.01 });
  return b.normalize(0.45).fade(0.0005, 0.2).buffer(ctx);
}
function bakeSip(ctx) {
  const b = new Bake(0.8, 19);
  b.noise(0.05, 0.6, { f: 1600, q: 2, amp: 0.4, env: (u) => Math.sin(u * Math.PI) * (0.5 + 0.5 * Math.sin(u * 60)) });
  return b.normalize(0.2).fade(0.02, 0.1).buffer(ctx);
}
function bakePour(ctx) {
  const b = new Bake(1.8, 23); const r = b.r;
  b.noise(0, 1.6, { f: 900, q: 1.5, amp: 0.4, env: (u) => Math.min(1, u * 6) * (1 - u) });
  for (let k = 0; k < 40; k++) { const t = r() * 1.5; b.tone(t, 0.04, (tt, u) => [500 + 1400 * u + r() * 10, Math.sin(u * Math.PI) * 0.3]); }
  return b.normalize(0.35).fade(0.02, 0.2).buffer(ctx);
}
function bakeSeal(ctx) {
  const b = new Bake(0.7, 29);
  b.noise(0, 0.35, { type: 'lp', f: 600, q: 0.8, amp: 0.6, env: (u) => Math.min(1, u * 8) * (1 - u) });
  b.modes(0.25, [[140, 0.05, 0.8], [400, 0.02, 0.3]]);
  b.noise(0.25, 0.004, { type: 'lp', f: 2000, amp: 0.5 });
  return b.normalize(0.55).fade().buffer(ctx);
}
function bakeCreak(ctx, latch) {
  const b = new Bake(1.3, latch ? 31 : 37); const r = b.r;
  let t = 0.05;
  while (t < 0.9) { const f = 1 / (0.012 + r() * 0.02); b.modes(t, [[700 + r() * 300, 0.006, 0.3], [1400 + r() * 200, 0.004, 0.15]]); t += 1 / f * (0.6 + r()); }
  if (latch) { b.noise(1.0, 0.002, { type: 'hp', f: 2500, amp: 1 }); b.modes(1.0, [[1800, 0.02, 0.6], [3100, 0.015, 0.3], [420, 0.03, 0.4]]); }
  return b.filter('bp', 1000, 0.7).normalize(0.45).fade(0.01, 0.1).buffer(ctx);
}
function bakeTick(ctx) {
  const b = new Bake(0.06, 41);
  b.noise(0, 0.001, { type: 'hp', f: 4000, amp: 1 });
  b.modes(0, [[3900, 0.006, 0.3], [6100, 0.004, 0.2]]);
  return b.normalize(0.2).fade().buffer(ctx);
}

// ---------------------------------------------------------------- ambience sounds
function bakeNoiseLoop(ctx, sec, color, seed) {
  const n = sec * SR, b = ctx.createBuffer(2, n, SR), r = rng(seed);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < n; i++) {
      const w = r() * 2 - 1;
      if (color === 'pink') { b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898; d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926; }
      else if (color === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
      else d[i] = w * 0.5;
    }
    // crossfade ends for a seamless loop
    const x = Math.floor(SR * 0.5);
    for (let i = 0; i < x; i++) { const g = i / x; d[i] = d[i] * g + d[n - x + i] * (1 - g); }
  }
  return b;
}
function bakeGull(ctx, seed) {
  const b = new Bake(2.2, seed); const r = b.r;
  const notes = 1 + Math.floor(r() * 4);
  let t = 0;
  for (let k = 0; k < notes; k++) {
    const long = k === 0 && r() < 0.6;
    const d = long ? 0.55 + r() * 0.2 : 0.16 + r() * 0.08;
    const f0 = 1450 + r() * 300;
    b.tone(t, d, (tt, u) => [f0 * (long ? (1 + 0.25 * Math.sin(u * Math.PI) - 0.35 * u) : (1.15 - 0.4 * u)) + Math.sin(tt * 2 * Math.PI * 38) * 40, Math.sin(u * Math.PI) ** 0.6, 'saw'], { amp: 0.3 });
    t += d + 0.06 + r() * 0.08;
  }
  return b.filter('bp', 1700, 1.2).filter('lp', 4200).normalize(0.5).fade(0.01, 0.1).buffer(ctx);
}
function bakeKite(ctx, seed) {
  const b = new Bake(2.6, seed); const r = b.r;
  b.tone(0, 0.7, (t, u) => [2300 + 400 * u, Math.sin(u * Math.PI * 0.5) ** 0.5], { amp: 0.4 });
  b.tone(0.68, 1.6, (t, u) => [2650 - 900 * u + Math.sin(t * 2 * Math.PI * 13) * 220 * (1 - u * 0.5), (1 - u) * (0.7 + 0.3 * Math.sin(t * 2 * Math.PI * 13))], { amp: 0.35 });
  return b.filter('hp', 800).normalize(0.45).fade(0.02, 0.2).buffer(ctx);
}
function bakePiping(ctx, seed) {
  const b = new Bake(2.4, seed); const r = b.r;
  const n = 6 + Math.floor(r() * 10);
  for (let k = 0; k < n; k++) b.tone(k * 0.13, 0.08, (t, u) => [2900 + 300 * Math.sin(u * Math.PI) + r() * 30, Math.sin(u * Math.PI)], { amp: 0.35, pan: (r() - 0.5) * 0.2 });
  return b.normalize(0.4).fade().buffer(ctx);
}
function bakeCurlew(ctx, seed) {
  const b = new Bake(3.2, seed);
  b.tone(0, 0.6, (t, u) => [1700 + 700 * u, Math.sin(u * Math.PI) ** 0.5], { amp: 0.3 });
  b.tone(0.7, 2.2, (t, u) => [2300 + 400 * Math.sin(u * 3) + Math.sin(t * 2 * Math.PI * 18) * 120, (1 - u) * Math.min(1, u * 8)], { amp: 0.3 });
  return b.normalize(0.4).fade(0.02, 0.2).buffer(ctx);
}
function bakeSwifts(ctx, seed) {
  const b = new Bake(1.6, seed); const r = b.r;
  for (let k = 0; k < 6; k++) { const t = r() * 1.2, f = 6000 + r() * 2000; b.noise(t, 0.18, { f, q: 6, amp: 0.4, sweep: (u) => f * (1 - 0.3 * u), env: (u) => Math.sin(u * Math.PI) }); }
  return b.normalize(0.35).fade().buffer(ctx);
}
function bakeOwl(ctx) {
  const b = new Bake(0.5, 43);
  b.tone(0, 0.25, (t, u) => [1230 - 60 * u, Math.sin(u * Math.PI) ** 0.4], { amp: 0.3 });
  return b.normalize(0.3).fade().buffer(ctx);
}
function bakeSeaLion(ctx, seed) {
  const b = new Bake(1.4, seed); const r = b.r;
  const n = 2 + Math.floor(r() * 3);
  for (let k = 0; k < n; k++) b.tone(k * 0.34, 0.22, (t, u) => [190 + 90 * Math.sin(u * Math.PI) + r() * 8, Math.sin(u * Math.PI) ** 0.5, 'saw'], { amp: 0.5 });
  return b.filter('bp', 650, 1.5).normalize(0.5).fade().buffer(ctx);
}
function bakeSheep(ctx, seed) {
  const b = new Bake(1.2, seed);
  b.tone(0, 0.9, (t, u) => [300 + 30 * Math.sin(u * 4), Math.sin(u * Math.PI) ** 0.5 * (0.7 + 0.3 * Math.sin(t * 2 * Math.PI * 7.5)), 'saw'], { amp: 0.4 });
  return b.filter('bp', 900, 1.5).normalize(0.35).fade(0.02, 0.1).buffer(ctx);
}
function bakeChurchBell(ctx, seed, base = 330) {
  const b = new Bake(7, seed);
  b.noise(0, 0.004, { type: 'bp', f: 2500, amp: 0.4 });
  const P = [[0.5, 2.8, 0.6], [1, 2.2, 1], [1.183, 1.6, 0.6], [1.506, 1.3, 0.5], [2, 1.0, 0.5], [2.514, 0.8, 0.3], [2.662, 0.7, 0.3], [3.011, 0.5, 0.2], [4.166, 0.35, 0.12]];
  b.modes(0, P.map(([m, tau, a]) => [base * m, tau, a]), { jitter: 0.002, stereo: 0.1 });
  return b.normalize(0.6).fade(0.001, 0.5).buffer(ctx);
}
function bakeBonsho(ctx) {
  const b = new Bake(16, 47);
  b.noise(0, 0.04, { type: 'lp', f: 300, amp: 0.8 });
  for (const [f, tau, a] of [[67, 7, 1], [134.5, 5, 0.6], [188, 3, 0.35], [267, 2.2, 0.3], [345, 1.5, 0.15], [454, 1.0, 0.1]]) {
    b.tone(0, 16, (t) => [f, Math.exp(-t / tau) * (0.75 + 0.25 * Math.cos(t * 2 * Math.PI * 0.55))], { amp: a * 0.4 });
  }
  return b.normalize(0.65).fade(0.002, 1).buffer(ctx);
}
function bakeFoghorn(ctx) {
  const b = new Bake(4.5, 53);
  b.tone(0, 2.2, (t, u) => [176, Math.min(1, t * 6) * (1 - Math.max(0, u - 0.85) * 6), 'saw'], { amp: 0.5 });
  b.tone(2.2, 1.8, (t, u) => [146, Math.min(1, t * 10) * (1 - u) ** 0.5, 'saw'], { amp: 0.5 });
  return b.filter('lp', 700).filter('lp', 900).normalize(0.6).fade(0.02, 0.3).buffer(ctx);
}
function bakeWave(ctx, seed, heavy) {
  const dur = 7 + heavy * 2;
  const b = new Bake(dur, seed); const r = b.r;
  const peak = 0.38 + r() * 0.1;
  // the breaking wave: rising rumble, crash, then the hiss of the wash
  b.noise(0, dur, { type: 'lp', f: 420, q: 0.6, amp: 0.8 + heavy * 0.6, env: (u) => u < peak ? (u / peak) ** 2 : Math.exp(-(u - peak) * 5) });
  b.noise(dur * peak - 0.2, dur * 0.4, { f: 1200, q: 0.5, amp: 0.7, env: (u) => Math.min(1, u * 12) * Math.exp(-u * 4), sweep: (u) => 1800 - 1000 * u });
  b.noise(dur * peak + 0.4, dur * (0.95 - peak), { type: 'hp', f: 2200, q: 0.5, amp: 0.25, env: (u) => Math.sin(Math.min(1, u * 1.5) * Math.PI * 0.5) * (1 - u) });
  if (heavy > 0.5) b.modes(dur * peak, [[48, 0.6, 1.2], [72, 0.4, 0.5]]);
  return b.normalize(0.8).fade(0.2, 0.5).buffer(ctx);
}
function bakeIR(ctx, sec, decay, seed, bright = 1) {
  const n = Math.floor(sec * SR), b = ctx.createBuffer(2, n, SR), r = rng(seed);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch); const lp = biquad('lp', 3000 * bright, 0.7);
    for (let i = 0; i < n; i++) d[i] = lp(r() * 2 - 1) * Math.pow(1 - i / n, decay) * (i < 40 ? 0 : 1);
  }
  return b;
}

// ---------------------------------------------------------------- engine
export class AudioEngine {
  constructor() { this.ready = false; this.vol = 0.8; this.loc = null; this.state = { open: 0, rain: 0, wind: 0.3, day: 1, night: 0, swell: 1, fog: 0, hours: 12 }; this.timers = {}; this.lastHour = null; }

  init() {
    if (this.ready) return;
    const ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: SR, latencyHint: 'interactive' });
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3; comp.attack.value = 0.005; comp.release.value = 0.2;
    this.master = ctx.createGain(); this.master.gain.value = this.vol;
    this.master.connect(comp); comp.connect(ctx.destination);
    // reverbs
    this.roomVerb = ctx.createConvolver(); this.roomVerb.buffer = bakeIR(ctx, 0.7, 4, 3, 0.8);
    this.outVerb = ctx.createConvolver(); this.outVerb.buffer = bakeIR(ctx, 3.2, 2.5, 5, 0.6);
    const rv = ctx.createGain(); rv.gain.value = 0.18; this.roomVerb.connect(rv); rv.connect(this.master);
    // sfx bus (inside the room)
    this.sfx = ctx.createGain(); this.sfx.gain.value = 0.9; this.sfx.connect(this.master);
    this.sfxSend = ctx.createGain(); this.sfxSend.gain.value = 0.35; this.sfx.connect(this.sfxSend); this.sfxSend.connect(this.roomVerb);
    // ambience bus → window filter → master
    this.amb = ctx.createGain(); this.amb.gain.value = 1;
    this.winLP = ctx.createBiquadFilter(); this.winLP.type = 'lowpass'; this.winLP.frequency.value = 900; this.winLP.Q.value = 0.5;
    this.winGain = ctx.createGain(); this.winGain.gain.value = 0.35;
    this.amb.connect(this.winLP); this.winLP.connect(this.winGain); this.winGain.connect(this.master);
    this.ambVerbSend = ctx.createGain(); this.ambVerbSend.gain.value = 0.35; this.amb.connect(this.ambVerbSend); this.ambVerbSend.connect(this.outVerb);
    const ov = ctx.createGain(); ov.gain.value = 0.5; this.outVerb.connect(ov); ov.connect(this.winLP);
    // baked sfx
    this.buf = {
      strike: Array.from({ length: 10 }, (_, i) => bakeStrike(ctx, 100 + i, 0.9 + (i % 3) * 0.1)),
      space: [bakeSpace(ctx, 1), bakeSpace(ctx, 2)],
      shift: bakeShift(ctx), bell: bakeBell(ctx),
      ret: [0.25, 0.45, 0.7].map((d, i) => bakeReturn(ctx, d, 60 + i)),
      ratchet: bakeRatchet(ctx), roll: bakeRatchet(ctx, 8, 0.06), paper: bakePaper(ctx), paperIn: bakePaper(ctx, 2.0),
      click: bakeClick(ctx, 5), clink: bakeClink(ctx), sip: bakeSip(ctx), pour: bakePour(ctx), seal: bakeSeal(ctx),
      open: bakeCreak(ctx, false), close: bakeCreak(ctx, true), tick: bakeTick(ctx), back: bakeRatchet(ctx, 1),
    };
    // continuous beds
    const pink = bakeNoiseLoop(ctx, 6, 'pink', 1), brown = bakeNoiseLoop(ctx, 7, 'brown', 2), white = bakeNoiseLoop(ctx, 5, 'white', 3);
    const loop = (buf, filters, gain0 = 0) => {
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; src.loopStart = Math.random();
      let node = src;
      const fs = filters.map(([type, f, q]) => { const bq = ctx.createBiquadFilter(); bq.type = type; bq.frequency.value = f; bq.Q.value = q; node.connect(bq); node = bq; return bq; });
      const g = ctx.createGain(); g.gain.value = gain0; node.connect(g); g.connect(this.amb);
      src.start(0, Math.random() * 3);
      return { src, fs, g };
    };
    this.bed = {
      surf: loop(brown, [['lowpass', 520, 0.5]]),
      surfHi: loop(pink, [['bandpass', 1400, 0.4]]),
      wind: loop(pink, [['bandpass', 500, 0.8]]),
      wind2: loop(pink, [['bandpass', 900, 1.2]]),
      rain: loop(white, [['highpass', 900, 0.5], ['lowpass', 7000, 0.5]]),
      cicada: loop(white, [['bandpass', 5200, 7]]),
      room: loop(brown, [['lowpass', 180, 0.7]]),
    };
    this.bed.room.g.disconnect(); this.bed.room.g.connect(this.master);
    // cicada amplitude modulation
    const am = ctx.createOscillator(); am.frequency.value = 48; const amG = ctx.createGain(); amG.gain.value = 0.5;
    const cic = this.bed.cicada, amNode = ctx.createGain(); amNode.gain.value = 0.5;
    cic.fs[0].disconnect(); cic.fs[0].connect(amNode); amNode.connect(cic.g);
    am.connect(amG); amG.connect(amNode.gain); am.start();
    this.cicadaAM = am;
    this.ready = true;
    if (this.loc) this.setLocation(this.loc);
  }

  resume() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume(); }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1); }

  play(buf, { gain = 1, pan = 0, rate = 1, when = 0, bus = null, send = 0 } = {}) {
    if (!this.ready || !buf) return null;
    const ctx = this.ctx;
    const s = ctx.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate;
    const g = ctx.createGain(); g.gain.value = gain;
    const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1);
    s.connect(g); g.connect(p); p.connect(bus || this.sfx);
    if (send) { const sg = ctx.createGain(); sg.gain.value = send; p.connect(sg); sg.connect(this.outVerb); }
    s.start(ctx.currentTime + when);
    return s;
  }

  // ----- typewriter
  strike(pan, pressure = 0.7) { const b = this.buf?.strike; if (!b) return; this.play(b[Math.floor(Math.random() * b.length)], { gain: 0.55 + pressure * 0.45, pan: pan * 0.5, rate: 0.97 + Math.random() * 0.06 }); }
  space(pan) { const b = this.buf?.space; if (!b) return; this.play(b[Math.floor(Math.random() * 2)], { gain: 0.8, pan: pan * 0.5, rate: 0.98 + Math.random() * 0.04 }); }
  shift() { this.play(this.buf?.shift, { gain: 0.7 }); }
  bell(pan) { this.play(this.buf?.bell, { gain: 0.55, pan: pan * 0.8 }); }
  ret(dur, pan) { const b = this.buf?.ret; if (!b) return; const i = dur < 0.3 ? 0 : dur < 0.5 ? 1 : 2; this.play(b[i], { gain: 0.85, pan: pan * 0.5 }); }
  feed() { this.play(this.buf?.ratchet, { gain: 0.5 }); }
  roll() { this.play(this.buf?.roll, { gain: 0.45 }); }
  back() { this.play(this.buf?.back, { gain: 0.6 }); }
  paper(inn) { this.play(inn ? this.buf?.paperIn : this.buf?.paper, { gain: 0.7 }); this.play(this.buf?.roll, { gain: 0.35, when: inn ? 0.2 : 0 }); }
  ui(kind) {
    const B = this.buf; if (!B) return;
    if (kind === 'lamp') this.play(B.click, { gain: 0.7, pan: -0.5 });
    else if (kind === 'clink') this.play(B.clink, { gain: 0.5, pan: 0.35 });
    else if (kind === 'sip') { this.play(B.clink, { gain: 0.3, pan: 0.3 }); this.play(B.sip, { gain: 0.6, when: 1.0 }); this.play(B.clink, { gain: 0.4, pan: 0.3, when: 2.4, rate: 1.02 }); }
    else if (kind === 'pour') this.play(B.pour, { gain: 0.6, pan: 0.5 });
    else if (kind === 'seal') this.play(B.seal, { gain: 0.8 });
    else if (kind === 'open') this.play(B.open, { gain: 0.6 });
    else if (kind === 'close') this.play(B.close, { gain: 0.6 });
    else if (kind === 'tick') this.play(B.tick, { gain: 0.6, pan: 0.6 });
    else if (kind === 'soft') this.play(B.click, { gain: 0.25, rate: 1.4 });
  }

  // ----- ambience
  setLocation(id) {
    this.loc = id;
    if (!this.ready) return;
    const ctx = this.ctx;
    const L = this.locBufs = {};
    const v = (fn, n, s) => Array.from({ length: n }, (_, i) => fn(ctx, s + i * 17));
    L.waves = [0, 1, 2, 3].map((i) => bakeWave(ctx, 200 + i, id === 'bigsur' ? 1 : id === 'hebrides' ? 0.6 : 0.2));
    if (id === 'amalfi' || id === 'santorini') { L.calls = v(bakeGull, 4, 300); L.bell = bakeChurchBell(ctx, 5, id === 'amalfi' ? 330 : 440); L.swifts = id === 'amalfi' ? v(bakeSwifts, 2, 330) : null; L.owl = bakeOwl(ctx); }
    if (id === 'bigsur') { L.calls = v(bakeGull, 3, 310); L.seaLion = v(bakeSeaLion, 3, 340); L.foghorn = bakeFoghorn(ctx); }
    if (id === 'kamakura') { L.calls = v(bakeKite, 3, 350); L.bell = bakeBonsho(ctx); }
    if (id === 'hebrides') { L.calls = [...v(bakePiping, 2, 360), ...v(bakeCurlew, 2, 370)]; L.sheep = v(bakeSheep, 2, 380); }
    this.lastHour = null;
    Object.keys(this.timers).forEach((k) => { this.timers[k] = 1 + Math.random() * 3; });
  }

  update(dt, s) {
    Object.assign(this.state, s);
    if (!this.ready) return;
    const ctx = this.ctx, now = ctx.currentTime, st = this.state, id = this.loc;
    const T = (p, v, tc = 0.8) => p.setTargetAtTime(v, now, tc);
    // window filter
    T(this.winLP.frequency, lerp(700, 16000, st.open ** 1.5), 0.25);
    T(this.winGain.gain, lerp(0.32, 1.0, st.open), 0.25);
    // beds
    const surfLvl = { amalfi: 0.12, santorini: 0.06, bigsur: 0.35, kamakura: 0.2, hebrides: 0.26 }[id] ?? 0.15;
    const sw = st.swell;
    const breathe = 0.75 + 0.25 * Math.sin(now * 0.31) * Math.sin(now * 0.13);
    T(this.bed.surf.g.gain, surfLvl * sw * breathe);
    T(this.bed.surfHi.g.gain, surfLvl * 0.25 * sw * breathe);
    const windLvl = st.wind * ({ hebrides: 0.32, bigsur: 0.2, santorini: 0.22 }[id] ?? 0.12);
    this._windWalk = clamp((this._windWalk ?? 0.5) + (Math.random() - 0.5) * dt * 0.6, 0.1, 1);
    T(this.bed.wind.g.gain, windLvl * (0.5 + this._windWalk));
    T(this.bed.wind.fs[0].frequency, 300 + this._windWalk * 600, 1.5);
    T(this.bed.wind2.g.gain, windLvl * 0.4 * (1.2 - this._windWalk));
    T(this.bed.rain.g.gain, st.rain * 0.22);
    const cicadaLvl = (id === 'amalfi' || id === 'kamakura' || id === 'santorini') && st.rain < 0.2 ? clamp((st.day - 0.6) * 2.5, 0, 1) * (id === 'kamakura' ? 0.07 : 0.05) * (0.6 + 0.4 * Math.sin(now * 0.05)) : 0;
    T(this.bed.cicada.g.gain, cicadaLvl, 2);
    T(this.bed.room.g.gain, 0.03);
    // events
    const ev = (name, min, max, fn) => { this.timers[name] = (this.timers[name] ?? (min + Math.random() * (max - min))) - dt; if (this.timers[name] <= 0) { this.timers[name] = min + Math.random() * (max - min); fn(); } };
    const L = this.locBufs; if (!L) return;
    const amb = this.amb;
    const swellPeriod = id === 'bigsur' ? 9 : id === 'hebrides' ? 8 : 7;
    ev('wave', swellPeriod * 0.7, swellPeriod * 1.3, () => { const w = L.waves[Math.floor(Math.random() * L.waves.length)]; this.play(w, { gain: surfLvl * 2.2 * sw, pan: (Math.random() - 0.5) * 1.2, rate: 0.9 + Math.random() * 0.2, bus: amb }); });
    if (st.rain < 0.6 && st.day > 0.15) ev('call', 4, 14, () => { if (L.calls) this.play(L.calls[Math.floor(Math.random() * L.calls.length)], { gain: 0.25 + Math.random() * 0.4, pan: (Math.random() - 0.5) * 1.6, rate: 0.92 + Math.random() * 0.16, bus: amb, send: 0.3 }); });
    if (L.swifts && st.day > 0.3 && st.hours > 17 && st.hours < 21) ev('swift', 6, 15, () => this.play(L.swifts[Math.floor(Math.random() * 2)], { gain: 0.3, pan: (Math.random() - 0.5) * 1.8, bus: amb }));
    if (L.owl && st.night > 0.7) ev('owl', 2.4, 2.8, () => this.play(L.owl, { gain: 0.2, pan: -0.6, bus: amb, send: 0.4 }));
    if (L.seaLion) ev('sealion', 12, 35, () => this.play(L.seaLion[Math.floor(Math.random() * 3)], { gain: 0.2, pan: 0.5 + Math.random() * 0.4, bus: amb, send: 0.5 }));
    if (L.foghorn && st.fog > 0.5) ev('foghorn', 28, 45, () => this.play(L.foghorn, { gain: 0.35, pan: 0.6, bus: amb, send: 0.8 }));
    if (L.sheep && st.day > 0.2) ev('sheep', 15, 40, () => this.play(L.sheep[Math.floor(Math.random() * 2)], { gain: 0.18, pan: (Math.random() - 0.5) * 1.5, rate: 0.9 + Math.random() * 0.25, bus: amb, send: 0.4 }));
    // crickets on warm nights
    if ((id === 'amalfi' || id === 'santorini' || id === 'kamakura') && st.night > 0.5 && st.rain < 0.2) ev('cricket', 0.35, 0.6, () => {
      const t0 = now, o = ctx.createOscillator(), g = ctx.createGain(), p = ctx.createStereoPanner();
      o.frequency.value = 4500 + Math.random() * 300; p.pan.value = (Math.random() - 0.5) * 1.4;
      g.gain.value = 0;
      for (let k = 0; k < 3; k++) { g.gain.setValueAtTime(0.0, t0 + k * 0.045); g.gain.linearRampToValueAtTime(0.012, t0 + k * 0.045 + 0.01); g.gain.linearRampToValueAtTime(0, t0 + k * 0.045 + 0.03); }
      o.connect(g); g.connect(p); p.connect(amb); o.start(t0); o.stop(t0 + 0.2);
    });
    // raindrops ticking on the glass/sill
    if (st.rain > 0.1) ev('drip', 0.02, 0.25 / st.rain, () => this.play(this.buf.tick, { gain: 0.04 + Math.random() * 0.08, pan: (Math.random() - 0.5) * 1.6, rate: 0.6 + Math.random() * 0.8 }));
    // bells on the hour
    const hr = Math.floor(st.hours);
    if (this.lastHour !== null && hr !== this.lastHour && L.bell) {
      if (id === 'kamakura') { if (hr === 6 || hr === 12 || hr === 17) for (let k = 0; k < 3; k++) this.play(L.bell, { gain: 0.5, pan: -0.5, when: k * 12, bus: amb, send: 0.6 }); }
      else { const n = hr % 12 || 12; for (let k = 0; k < n; k++) this.play(L.bell, { gain: 0.32, pan: -0.55, when: k * 2.3, bus: amb, send: 0.7 }); }
    }
    this.lastHour = hr;
  }
}
