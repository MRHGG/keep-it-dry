/* =====================================================================
   KEEP IT DRY — a tiny 3D game about a plant, a suit, and a rain cloud
   Inspired by a reel from @elevate.gamedev
   Vanilla JS + three.js (r158, vendored locally). No build step.
   ===================================================================== */
(() => {
'use strict';

const T = window.THREE;
if (!T) {
  document.body.innerHTML = '<p style="padding:2rem;font-family:sans-serif">Could not load three.min.js — make sure it sits next to index.html.</p>';
  return;
}

/* ---------------------------------------------------------------------
   Small helpers
   --------------------------------------------------------------------- */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
const dampAngle = (a, b, k, dt) => {
  let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
  return a + d * (1 - Math.exp(-k * dt));
};
const rand = (a, b) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const $ = id => document.getElementById(id);
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function fmtTime(t) {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
}

/* ---------------------------------------------------------------------
   Sound — everything is synthesized with WebAudio, no asset files
   --------------------------------------------------------------------- */
const Sound = (() => {
  let ctx = null, master = null, noiseBuf = null, rainGain = null, rainTarget = -1;
  let muted = false;

  function init() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { ctx = new AC(); } catch (e) { ctx = null; return; }
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.85;
    master.connect(ctx.destination);
    // 2s of white noise, reused everywhere
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // rain bed: looped noise -> bandpass -> highpass -> gain
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 0.55;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 650;
    rainGain = ctx.createGain(); rainGain.gain.value = 0;
    src.connect(bp); bp.connect(hp); hp.connect(rainGain); rainGain.connect(master);
    src.start();
  }
  function resume() { if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {}); }
  function setMuted(m) {
    muted = m;
    if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 0.85, ctx.currentTime, 0.04);
  }
  function isMuted() { return muted; }
  function rain(level) {
    if (!ctx) return;
    if (Math.abs(level - rainTarget) < 0.004) return;
    rainTarget = level;
    rainGain.gain.setTargetAtTime(level, ctx.currentTime, 0.22);
  }
  function tone(freq, dur, o = {}) {
    if (!ctx) return;
    const { type = 'sine', gain = 0.2, slideTo = null, delay = 0, attack = 0.006 } = o;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator(); osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(master);
    osc.start(t0); osc.stop(t0 + dur + 0.06);
  }
  function noise(dur, o = {}) {
    if (!ctx) return;
    const { gain = 0.2, type = 'bandpass', freq = 1200, q = 0.8, slideTo = null, delay = 0, attack = 0.012 } = o;
    const t0 = ctx.currentTime + delay;
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type;
    f.frequency.setValueAtTime(freq, t0); f.Q.value = q;
    if (slideTo) f.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t0, Math.random() * 1.5); s.stop(t0 + dur + 0.06);
  }
  return {
    init, resume, setMuted, isMuted, rain,
    click() { tone(640, 0.08, { type: 'triangle', gain: 0.14 }); tone(960, 0.07, { type: 'triangle', gain: 0.08, delay: 0.03 }); },
    jump() { noise(0.16, { gain: 0.11, freq: 520, slideTo: 1600, q: 1.1 }); tone(320, 0.15, { type: 'sine', gain: 0.08, slideTo: 540 }); },
    land() { tone(135, 0.13, { type: 'sine', gain: 0.24, slideTo: 62 }); noise(0.07, { gain: 0.07, type: 'lowpass', freq: 380 }); },
    step() { noise(0.045, { gain: 0.03, type: 'lowpass', freq: 320, q: 0.5 }); },
    splat() { noise(0.13, { gain: 0.085, freq: rand(900, 1700), q: 1.6, slideTo: 380 }); },
    splatRoof() { noise(0.09, { gain: 0.07, freq: rand(1400, 2200), q: 2.0, slideTo: 700 }); },
    plink() { tone(920, 0.17, { type: 'sine', gain: 0.2, slideTo: 300 }); noise(0.14, { gain: 0.13, freq: 520, q: 1.0, slideTo: 260 }); },
    shieldHit() { tone(300, 0.12, { type: 'sine', gain: 0.15, slideTo: 180 }); noise(0.07, { gain: 0.08, freq: 640, q: 1.0 }); },
    slip() { tone(420, 0.34, { type: 'sine', gain: 0.16, slideTo: 90 }); noise(0.22, { gain: 0.14, freq: 900, q: 0.8, slideTo: 250 }); },
    thunder() {
      noise(1.15, { gain: 0.26, type: 'lowpass', freq: 230, slideTo: 60, q: 0.6 });
      noise(0.4, { gain: 0.08, type: 'bandpass', freq: 1000, q: 0.5, slideTo: 280, delay: 0.04 });
    },
    dive() { noise(0.24, { gain: 0.13, freq: 280, slideTo: 1500, q: 0.7 }); tone(210, 0.22, { type: 'sine', gain: 0.11, slideTo: 340 }); },
    diveSave() { noise(0.15, { gain: 0.13, freq: 900, q: 1.1, slideTo: 280 }); tone(420, 0.14, { type: 'triangle', gain: 0.18, slideTo: 840 }); tone(840, 0.24, { type: 'triangle', gain: 0.13, delay: 0.09, slideTo: 1260 }); tone(1260, 0.24, { type: 'sine', gain: 0.06, delay: 0.17 }); },
    meow() { tone(640, 0.14, { type: 'triangle', gain: 0.12, slideTo: 840 }); tone(840, 0.30, { type: 'triangle', gain: 0.11, delay: 0.13, slideTo: 430 }); tone(840, 0.30, { type: 'sine', gain: 0.045, delay: 0.13, slideTo: 430 }); },
    hiss() { noise(0.34, { gain: 0.085, freq: 3200, q: 1.3, slideTo: 5200 }); tone(520, 0.16, { type: 'triangle', gain: 0.07, slideTo: 760 }); },
    pounce() { noise(0.16, { gain: 0.07, freq: 620, q: 0.9, slideTo: 1900 }); tone(280, 0.2, { type: 'sine', gain: 0.11, slideTo: 600 }); },
    catMiss() { noise(0.11, { gain: 0.09, freq: 1700, q: 1.3, slideTo: 420 }); tone(500, 0.12, { type: 'triangle', gain: 0.1, slideTo: 780 }); tone(880, 0.2, { type: 'sine', gain: 0.055, delay: 0.07 }); },
    chomp() { tone(150, 0.1, { type: 'triangle', gain: 0.2, slideTo: 70 }); noise(0.1, { gain: 0.15, freq: 520, q: 1.2, slideTo: 180 }); noise(0.09, { gain: 0.11, freq: 760, q: 1.2, slideTo: 240, delay: 0.11 }); tone(180, 0.09, { type: 'triangle', gain: 0.16, delay: 0.12, slideTo: 80 }); },
    slowIn() { tone(150, 0.55, { type: 'sine', gain: 0.2, slideTo: 44 }); noise(0.55, { gain: 0.06, type: 'lowpass', freq: 900, slideTo: 140, q: 0.7 }); },
    slowOut() { tone(62, 0.34, { type: 'sine', gain: 0.15, slideTo: 170 }); noise(0.28, { gain: 0.05, type: 'lowpass', freq: 220, slideTo: 1100, q: 0.7 }); },
    win() { [523, 659, 784, 1047, 1319].forEach((f, i) => { tone(f, 0.34, { type: 'triangle', gain: 0.15, delay: i * 0.085 }); tone(f * 2, 0.22, { type: 'sine', gain: 0.05, delay: i * 0.085 }); }); },
    lose() { [392, 330, 262, 196].forEach((f, i) => { tone(f, 0.38, { type: 'triangle', gain: 0.14, delay: i * 0.15, slideTo: f * 0.88 }); }); noise(0.8, { gain: 0.14, freq: 1500, q: 0.7, slideTo: 500, delay: 0.1 }); },
  };
})();

/* ---------------------------------------------------------------------
   Levels
   --------------------------------------------------------------------- */
const LEVELS = [
  {
    name: 'FIRST DRIZZLE',
    tip: 'Reach the sunny pad. If a drop lands on the plant it gets wet — hop between mesas and duck under the striped canopies.',
    seed: 11,
    biome: 'dunes',
    start: { x: 0, z: 2.0, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 4.2, top: 0 },
      { x: 0.5, z: -8.6, r: 3.4, top: 0 },
      { x: -4.2, z: -14.6, r: 3.0, top: 0.8 },
      { x: 2.3, z: -20.0, r: 3.2, top: 0.8 },
      { x: 1.2, z: -26.8, r: 3.6, top: 1.2 },
    ],
    shelters: [
      { x: 1.3, z: -8.6, top: 0, w: 3.0, d: 2.6, yaw: 0 },
      { x: 1.0, z: -20.0, top: 0.8, w: 2.8, d: 2.4, yaw: 0.15 },
    ],
    goal: { x: 1.2, z: -26.8 },
    cloud: { interval: 3.1, telegraph: 0.9, burst: 3, burstSpan: 0.65, spread: 1.85, lead: 0.4, dmg: 8, doubleChance: 0, cool: 0.3 },
  },
  {
    name: 'GAP YEAR',
    tip: 'Wider gaps and a pushier cloud. Hold SHIFT to hunch over the plant — most drops bounce off your back.',
    seed: 27,
    biome: 'dunes',
    start: { x: 0, z: 1.8, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.9, top: 0 },
      { x: 3.6, z: -8.0, r: 2.8, top: 0 },
      { x: -1.4, z: -13.4, r: 2.7, top: 0.8 },
      { x: -5.8, z: -19.8, r: 2.7, top: 1.4 },
      { x: 0.2, z: -24.6, r: 2.6, top: 0.8 },
      { x: 4.8, z: -30.2, r: 3.3, top: 1.2 },
    ],
    shelters: [
      { x: -1.4, z: -13.4, top: 0.8, w: 2.4, d: 2.3, yaw: 0 },
      { x: 0.2, z: -24.6, top: 0.8, w: 2.2, d: 2.0, yaw: 0.1 },
    ],
    goal: { x: 4.8, z: -30.2 },
    cloud: { interval: 2.6, telegraph: 0.78, burst: 4, burstSpan: 0.75, spread: 2.0, lead: 0.5, dmg: 10, doubleChance: 0.15, cool: 0.3 },
  },
  {
    name: 'TIGHT SQUEEZE',
    tip: 'Small stones to land on, and the cloud sometimes double-dips. Keep moving and make every canopy count.',
    seed: 43,
    biome: 'dunes',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.7, top: 0 },
      { x: -3.6, z: -7.6, r: 2.4, top: 0 },
      { x: -7.6, z: -12.8, r: 2.0, top: 0.8 },
      { x: -4.2, z: -18.6, r: 2.6, top: 0.8 },
      { x: 2.0, z: -21.8, r: 2.2, top: 1.4 },
      { x: 5.2, z: -27.6, r: 2.8, top: 1.4 },
      { x: 0.8, z: -33.2, r: 3.5, top: 1.0 },
    ],
    shelters: [
      { x: -4.2, z: -18.6, top: 0.8, w: 2.5, d: 2.3, yaw: 0 },
      { x: 5.2, z: -27.6, top: 1.4, w: 2.4, d: 2.2, yaw: -0.15 },
    ],
    goal: { x: 0.8, z: -33.2 },
    cloud: { interval: 2.3, telegraph: 0.72, burst: 4, burstSpan: 0.7, spread: 2.2, lead: 0.55, dmg: 11, doubleChance: 0.3, cool: 0.28 },
  },
  {
    name: 'CLOUDBURST',
    tip: 'The big one. Seven mesas, two canopies, one very grumpy cloud. Get that plant to the sun!',
    seed: 59,
    biome: 'dunes',
    start: { x: 0, z: 1.7, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.5, top: 0 },
      { x: 2.9, z: -6.9, r: 2.2, top: 0.6 },
      { x: -1.1, z: -11.9, r: 1.9, top: 1.2 },
      { x: -6.0, z: -15.6, r: 2.4, top: 1.2 },
      { x: -7.0, z: -22.0, r: 1.9, top: 0.6 },
      { x: -1.8, z: -25.4, r: 2.0, top: 0.0 },
      { x: 2.8, z: -29.6, r: 2.4, top: 0.6 },
      { x: 0.6, z: -35.6, r: 3.3, top: 1.0 },
    ],
    shelters: [
      { x: -6.0, z: -15.6, top: 1.2, w: 2.3, d: 2.1, yaw: 0 },
      { x: 2.8, z: -29.6, top: 0.6, w: 2.2, d: 2.0, yaw: 0.2 },
    ],
    goal: { x: 0.6, z: -35.6 },
    cloud: { interval: 2.0, telegraph: 0.64, burst: 5, burstSpan: 0.8, spread: 2.4, lead: 0.6, dmg: 12, doubleChance: 0.45, cool: 0.28 },
  },
  {
    name: 'SUNSCREEN',
    tip: 'A gentle S-curve to warm up on. Watch the cloud turn dark, and step under a striped canopy when the first drops fall.',
    seed: 71,
    biome: 'dunes',
    start: { x: 0, z: 2.0, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 4.0, top: 0 },
      { x: 2.4, z: -7.4, r: 3.0, top: 0.4 },
      { x: -1.6, z: -13.0, r: 2.8, top: 0.8 },
      { x: -5.4, z: -19.2, r: 2.9, top: 0.8 },
      { x: 0.0, z: -23.4, r: 2.8, top: 1.4 },
      { x: 3.2, z: -29.8, r: 3.4, top: 1.2 },
    ],
    shelters: [
      { x: -1.6, z: -13.0, top: 0.8, w: 2.6, d: 2.4, yaw: 0.1 },
      { x: 0.0, z: -23.4, top: 1.4, w: 2.4, d: 2.2, yaw: -0.15 },
    ],
    goal: { x: 3.2, z: -29.8 },
    cloud: { interval: 2.9, telegraph: 0.85, burst: 3, burstSpan: 0.66, spread: 1.9, lead: 0.42, dmg: 8, doubleChance: 0, cool: 0.3 },
  },
  {
    name: 'ZIGZAG',
    tip: 'Left, right, left, right. The mesas swing wide and the cloud has started to guess where you are going.',
    seed: 83,
    biome: 'dunes',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.9, top: 0 },
      { x: 4.2, z: -6.4, r: 2.8, top: 0.3 },
      { x: -0.4, z: -11.4, r: 2.7, top: 0.7 },
      { x: -5.6, z: -16.0, r: 2.6, top: 1.0 },
      { x: 0.2, z: -20.4, r: 2.6, top: 1.0 },
      { x: 5.0, z: -25.2, r: 3.1, top: 1.4 },
    ],
    shelters: [
      { x: -0.4, z: -11.4, top: 0.7, w: 2.4, d: 2.2, yaw: -0.1 },
      { x: 0.2, z: -20.4, top: 1.0, w: 2.4, d: 2.2, yaw: 0.15 },
    ],
    goal: { x: 5.0, z: -25.2 },
    cloud: { interval: 2.7, telegraph: 0.8, burst: 3, burstSpan: 0.7, spread: 2.0, lead: 0.46, dmg: 9, doubleChance: 0.12, cool: 0.3 },
  },
  {
    name: 'DOUBLE DIP',
    tip: 'Sometimes the cloud shakes twice in a row. Stay under the stripes a heartbeat longer before you run.',
    seed: 97,
    biome: 'dunes',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.9, top: 0 },
      { x: -3.6, z: -6.9, r: 2.8, top: 0.4 },
      { x: -6.6, z: -12.6, r: 2.6, top: 0.4 },
      { x: -2.6, z: -17.8, r: 2.9, top: 0.8 },
      { x: 3.4, z: -20.8, r: 2.7, top: 0.8 },
      { x: 4.6, z: -27.8, r: 3.3, top: 1.2 },
    ],
    shelters: [
      { x: -6.6, z: -12.6, top: 0.4, w: 2.6, d: 2.3, yaw: 0.12 },
      { x: -2.6, z: -17.8, top: 0.8, w: 2.4, d: 2.2, yaw: 0 },
    ],
    goal: { x: 4.6, z: -27.8 },
    cloud: { interval: 2.6, telegraph: 0.78, burst: 3, burstSpan: 0.68, spread: 2.0, lead: 0.46, dmg: 9, doubleChance: 0.4, cool: 0.26 },
  },
  {
    name: 'POTHOLE',
    tip: 'Up and down, up and down. Short hops onto taller stones are fine — just do not clip the edge on the way back down.',
    seed: 109,
    biome: 'dunes',
    start: { x: 0, z: 1.8, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.8, top: 0 },
      { x: 2.9, z: -7.0, r: 2.7, top: 0.8 },
      { x: 0.4, z: -12.8, r: 2.6, top: 0.0 },
      { x: -2.8, z: -18.2, r: 2.7, top: 0.8 },
      { x: -0.6, z: -24.4, r: 2.5, top: 0.0 },
      { x: 3.6, z: -29.2, r: 2.6, top: 0.8 },
      { x: 1.2, z: -35.8, r: 3.4, top: 1.2 },
    ],
    shelters: [
      { x: 0.4, z: -12.8, top: 0, w: 2.4, d: 2.2, yaw: 0.1 },
      { x: -0.6, z: -24.4, top: 0, w: 2.4, d: 2.1, yaw: -0.12 },
    ],
    goal: { x: 1.2, z: -35.8 },
    cloud: { interval: 2.5, telegraph: 0.76, burst: 4, burstSpan: 0.72, spread: 2.0, lead: 0.48, dmg: 9, doubleChance: 0.15, cool: 0.28 },
  },
  {
    name: 'TRIPLE PLAY',
    tip: 'Four drops per burst now. The gaps are longer too — pick your moment and commit to the jump.',
    seed: 127,
    biome: 'frost',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.8, top: 0 },
      { x: 3.6, z: -7.2, r: 2.7, top: 0.4 },
      { x: -0.4, z: -12.4, r: 2.7, top: 0.8 },
      { x: -5.6, z: -16.6, r: 2.5, top: 0.8 },
      { x: -4.0, z: -23.4, r: 2.6, top: 1.2 },
      { x: 2.4, z: -27.0, r: 3.2, top: 1.4 },
    ],
    shelters: [
      { x: -0.4, z: -12.4, top: 0.8, w: 2.4, d: 2.2, yaw: 0.1 },
      { x: -4.0, z: -23.4, top: 1.2, w: 2.3, d: 2.1, yaw: 0 },
    ],
    goal: { x: 2.4, z: -27.0 },
    cloud: { interval: 2.4, telegraph: 0.72, burst: 4, burstSpan: 0.72, spread: 2.1, lead: 0.5, dmg: 10, doubleChance: 0.2, cool: 0.28 },
  },
  {
    name: 'COLD SNAP',
    tip: 'The frost makes every drop hit harder. Hunched under SHIFT you shake most of it off — slower feet just need better timing.',
    seed: 139,
    biome: 'frost',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.8, top: 0 },
      { x: -2.8, z: -6.8, r: 2.8, top: 0.2 },
      { x: 1.8, z: -11.8, r: 2.7, top: 0.6 },
      { x: 6.2, z: -17.4, r: 2.6, top: 0.6 },
      { x: 2.0, z: -22.6, r: 2.5, top: 1.0 },
      { x: -3.4, z: -25.6, r: 2.7, top: 1.0 },
      { x: -4.8, z: -33.0, r: 3.4, top: 1.4 },
    ],
    shelters: [
      { x: 1.8, z: -11.8, top: 0.6, w: 2.5, d: 2.3, yaw: 0.1 },
      { x: 2.0, z: -22.6, top: 1.0, w: 2.4, d: 2.2, yaw: -0.12 },
    ],
    goal: { x: -4.8, z: -33.0 },
    cloud: { interval: 2.5, telegraph: 0.68, burst: 4, burstSpan: 0.78, spread: 2.0, lead: 0.52, dmg: 12, doubleChance: 0.2, cool: 0.28 },
  },
  {
    name: 'ICE STEPS',
    tip: 'Tiny frozen stones and a lot of open air. Land near the middle, not the rim, or your next jump starts from a standstill.',
    seed: 151,
    biome: 'frost',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.5, top: 0 },
      { x: 2.4, z: -6.8, r: 2.1, top: 0.2 },
      { x: -1.0, z: -11.4, r: 2.0, top: 0.6 },
      { x: -4.4, z: -16.0, r: 2.0, top: 0.6 },
      { x: -1.6, z: -21.2, r: 2.1, top: 1.0 },
      { x: 3.0, z: -23.8, r: 2.0, top: 0.6 },
      { x: 1.2, z: -29.8, r: 3.2, top: 1.0 },
    ],
    shelters: [
      { x: -1.0, z: -11.4, top: 0.6, w: 2.2, d: 2.0, yaw: 0.1 },
      { x: -1.6, z: -21.2, top: 1.0, w: 2.2, d: 2.0, yaw: -0.15 },
    ],
    goal: { x: 1.2, z: -29.8 },
    cloud: { interval: 2.3, telegraph: 0.72, burst: 4, burstSpan: 0.7, spread: 2.2, lead: 0.54, dmg: 10, doubleChance: 0.25, cool: 0.28 },
  },
  {
    name: 'RIDGELINE',
    tip: 'A narrow frozen spine that swings from side to side. Drag the camera or tap Q / E so you can see the landing spot.',
    seed: 163,
    biome: 'frost',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.6, top: 0 },
      { x: 4.6, z: -5.4, r: 2.5, top: 0.4 },
      { x: 1.2, z: -10.2, r: 2.4, top: 0.8 },
      { x: -4.0, z: -13.6, r: 2.4, top: 0.4 },
      { x: -6.4, z: -19.6, r: 2.3, top: 0.8 },
      { x: -1.6, z: -23.6, r: 2.4, top: 1.2 },
      { x: 4.4, z: -27.4, r: 3.1, top: 1.4 },
    ],
    shelters: [
      { x: -6.4, z: -19.6, top: 0.8, w: 2.3, d: 2.1, yaw: 0.15 },
      { x: -1.6, z: -23.6, top: 1.2, w: 2.3, d: 2.1, yaw: -0.1 },
    ],
    goal: { x: 4.4, z: -27.4 },
    cloud: { interval: 2.2, telegraph: 0.7, burst: 4, burstSpan: 0.72, spread: 2.3, lead: 0.56, dmg: 11, doubleChance: 0.25, cool: 0.28 },
  },
  {
    name: 'LONG HAUL',
    tip: 'Eight jumps and only two tents. Make every covered moment count and keep your hunch ready out in the cold.',
    seed: 179,
    biome: 'frost',
    start: { x: 0, z: 2.0, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.8, top: 0 },
      { x: -3.0, z: -6.6, r: 2.8, top: 0.2 },
      { x: -6.4, z: -12.2, r: 2.5, top: 0.6 },
      { x: -3.0, z: -17.2, r: 2.4, top: 0.6 },
      { x: 1.8, z: -20.6, r: 2.4, top: 1.0 },
      { x: 5.2, z: -26.0, r: 2.3, top: 1.0 },
      { x: 1.0, z: -30.4, r: 2.4, top: 1.4 },
      { x: -4.2, z: -33.4, r: 2.4, top: 1.0 },
      { x: -5.0, z: -40.2, r: 3.4, top: 1.4 },
    ],
    shelters: [
      { x: -3.0, z: -17.2, top: 0.6, w: 2.4, d: 2.2, yaw: 0.12 },
      { x: 1.0, z: -30.4, top: 1.4, w: 2.3, d: 2.1, yaw: -0.1 },
    ],
    goal: { x: -5.0, z: -40.2 },
    cloud: { interval: 2.4, telegraph: 0.74, burst: 4, burstSpan: 0.74, spread: 2.1, lead: 0.52, dmg: 10, doubleChance: 0.25, cool: 0.28 },
  },
  {
    name: 'SNOW SQUALL',
    tip: 'Five-drop squalls roll through in a line. The middle of a burst is the deadliest — that is the moment to be under cover.',
    seed: 191,
    biome: 'frost',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.7, top: 0 },
      { x: 3.0, z: -6.8, r: 2.7, top: 0.4 },
      { x: 6.0, z: -12.6, r: 2.5, top: 0.8 },
      { x: 1.4, z: -15.8, r: 2.4, top: 0.8 },
      { x: -3.4, z: -19.0, r: 2.4, top: 1.2 },
      { x: -5.8, z: -25.0, r: 2.3, top: 1.2 },
      { x: -0.8, z: -28.2, r: 2.5, top: 1.6 },
      { x: 4.4, z: -33.0, r: 3.2, top: 1.2 },
    ],
    shelters: [
      { x: 1.4, z: -15.8, top: 0.8, w: 2.3, d: 2.1, yaw: 0.15 },
      { x: -5.8, z: -25.0, top: 1.2, w: 2.2, d: 2.0, yaw: 0 },
    ],
    goal: { x: 4.4, z: -33.0 },
    cloud: { interval: 2.1, telegraph: 0.66, burst: 5, burstSpan: 0.82, spread: 2.3, lead: 0.58, dmg: 10, doubleChance: 0.2, cool: 0.28 },
  },
  {
    name: 'HAIL MARY',
    tip: 'The cloud double-dips half the time now. Two quick bursts in a row — do not leave the tent just because the first one stops.',
    seed: 211,
    biome: 'frost',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.7, top: 0 },
      { x: -3.2, z: -6.4, r: 2.6, top: 0.4 },
      { x: -6.6, z: -12.0, r: 2.4, top: 0.4 },
      { x: -3.2, z: -16.8, r: 2.4, top: 0.8 },
      { x: 1.6, z: -19.6, r: 2.3, top: 0.8 },
      { x: 5.4, z: -24.6, r: 2.2, top: 1.2 },
      { x: 2.6, z: -30.0, r: 2.2, top: 0.8 },
      { x: -2.6, z: -32.2, r: 2.3, top: 1.2 },
      { x: -3.6, z: -38.8, r: 3.2, top: 1.6 },
    ],
    shelters: [
      { x: -3.2, z: -16.8, top: 0.8, w: 2.4, d: 2.2, yaw: 0.1 },
      { x: 2.6, z: -30.0, top: 0.8, w: 2.2, d: 2.0, yaw: -0.15 },
    ],
    goal: { x: -3.6, z: -38.8 },
    cloud: { interval: 2.0, telegraph: 0.66, burst: 4, burstSpan: 0.74, spread: 2.4, lead: 0.6, dmg: 11, doubleChance: 0.5, cool: 0.26 },
  },
  {
    name: 'WHITEOUT',
    tip: 'The big one of the ice: ten frozen steps, three tents and a cloud with no manners at all. Get that plant to the sun!',
    seed: 229,
    biome: 'frost',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.7, top: 0 },
      { x: 3.4, z: -6.6, r: 2.6, top: 0.4 },
      { x: 6.6, z: -12.4, r: 2.4, top: 0.8 },
      { x: 2.2, z: -15.8, r: 2.4, top: 1.2 },
      { x: -2.6, z: -18.8, r: 2.4, top: 0.8 },
      { x: -6.0, z: -24.2, r: 2.3, top: 0.4 },
      { x: -1.2, z: -28.0, r: 2.4, top: 0.8 },
      { x: 3.8, z: -31.6, r: 2.3, top: 1.2 },
      { x: 6.4, z: -37.6, r: 2.4, top: 1.2 },
      { x: -0.8, z: -42.0, r: 3.4, top: 1.6 },
    ],
    shelters: [
      { x: 2.2, z: -15.8, top: 1.2, w: 2.3, d: 2.1, yaw: 0.12 },
      { x: -6.0, z: -24.2, top: 0.4, w: 2.2, d: 2.0, yaw: -0.1 },
      { x: 3.8, z: -31.6, top: 1.2, w: 2.2, d: 2.0, yaw: 0.15 },
    ],
    goal: { x: -0.8, z: -42.0 },
    cloud: { interval: 1.9, telegraph: 0.62, burst: 5, burstSpan: 0.82, spread: 2.5, lead: 0.62, dmg: 12, doubleChance: 0.5, cool: 0.26 },
  },
  // ---------------------------------------------------------------------
  // BIOME 3 — JADE JUNGLE (17-24), BIOME 4 — EMBER CALDERA (25-32),
  // BIOME 5 — STARFALL REACH (33-40). Layouts generated with a jump-range
  // validator in gen40.py so every gap is inside the real jump envelope.
  // ---------------------------------------------------------------------
  {
    name: 'GREENHOUSE',
    tip: 'A gentle green start. The cloud still follows you through the vines — step under a striped canopy when it turns dark.',
    seed: 301,
    biome: 'jungle',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.8, top: 0 },
      { x: 4.4, z: -7.18, r: 2.9, top: 0.4 },
      { x: 6.29, z: -14.51, r: 2.7, top: 0 },
      { x: 4.15, z: -21.48, r: 2.8, top: 0.4 },
      { x: 0.24, z: -27.87, r: 2.8, top: 0.4 },
      { x: -1.73, z: -35.6, r: 3.2, top: 0 },
    ],
    shelters: [
      { x: 6.29, z: -14.51, top: 0, w: 2.5, d: 2.1, yaw: -0.12 },
      { x: 0.24, z: -27.87, top: 0.4, w: 2.5, d: 2, yaw: -0.11 },
    ],
    goal: { x: -1.73, z: -35.6 },
    cloud: { interval: 2.67, telegraph: 0.8, burst: 3, burstSpan: 0.71, spread: 2.07, lead: 0.47, dmg: 10, doubleChance: 0.13, cool: 0.29 },
  },
  {
    name: 'VINE TIME',
    tip: 'Small stones that swing left and right. Jump early, land near the middle, and do not let the canopy fool you into stopping.',
    seed: 317,
    biome: 'jungle',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.8, top: 0 },
      { x: 4.18, z: -7.26, r: 2.8, top: 0.4 },
      { x: 0.12, z: -13.5, r: 2.6, top: 0 },
      { x: 3.93, z: -19.61, r: 2.7, top: 0.4 },
      { x: 0.1, z: -26.07, r: 2.9, top: 0.6 },
      { x: 4.29, z: -32.88, r: 3.2, top: 0.6 },
    ],
    shelters: [
      { x: 4.18, z: -7.26, top: 0.4, w: 2.5, d: 2.3, yaw: -0.02 },
      { x: 0.1, z: -26.07, top: 0.6, w: 2.6, d: 2.3, yaw: 0.08 },
    ],
    goal: { x: 4.29, z: -32.88 },
    cloud: { interval: 2.62, telegraph: 0.79, burst: 3, burstSpan: 0.71, spread: 2.1, lead: 0.48, dmg: 10, doubleChance: 0.16, cool: 0.28 },
  },
  {
    name: 'MOSSWAY',
    tip: 'A long green arc with two striped canopies. The drops hit a little harder in the shade — keep an eye on your dryness.',
    seed: 331,
    biome: 'jungle',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.8, top: 0 },
      { x: 2.42, z: -7.93, r: 2.6, top: 0.6 },
      { x: 5.98, z: -14.33, r: 2.7, top: 0.4 },
      { x: 10.33, z: -20.52, r: 2.7, top: 0 },
      { x: 14.02, z: -26.81, r: 2.7, top: 0.6 },
      { x: 16.21, z: -33.7, r: 2.5, top: 0.6 },
      { x: 16.21, z: -41.7, r: 3.2, top: 0 },
    ],
    shelters: [
      { x: 5.98, z: -14.33, top: 0.4, w: 2.4, d: 2, yaw: 0.05 },
      { x: 16.21, z: -33.7, top: 0.6, w: 2.4, d: 2.2, yaw: -0.09 },
    ],
    goal: { x: 16.21, z: -41.7 },
    cloud: { interval: 2.58, telegraph: 0.77, burst: 4, burstSpan: 0.72, spread: 2.12, lead: 0.49, dmg: 10, doubleChance: 0.19, cool: 0.28 },
  },
  {
    name: 'FIREFLIES',
    tip: 'The cloud has started to double-dip. Stay under the stripes a heartbeat longer before you run.',
    seed: 347,
    biome: 'jungle',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.7, top: 0 },
      { x: 5.19, z: -6.29, r: 2.5, top: 0.4 },
      { x: 8.31, z: -12.83, r: 2.5, top: 0 },
      { x: 6.58, z: -19.73, r: 2.6, top: 0.4 },
      { x: 1.84, z: -25.46, r: 2.7, top: 0.4 },
      { x: -1.46, z: -32.45, r: 2.7, top: 0 },
      { x: 0.56, z: -40.29, r: 3.4, top: 0.4 },
    ],
    shelters: [
      { x: 8.31, z: -12.83, top: 0, w: 2.3, d: 2, yaw: -0.14 },
      { x: 1.84, z: -25.46, top: 0.4, w: 2.6, d: 2, yaw: 0.14 },
    ],
    goal: { x: 0.56, z: -40.29 },
    cloud: { interval: 2.52, telegraph: 0.76, burst: 4, burstSpan: 0.73, spread: 2.15, lead: 0.5, dmg: 10, doubleChance: 0.22, cool: 0.28 },
  },
  {
    name: 'CANOPY RUN',
    tip: 'Eight stone platforms and only two canopies. Keep moving, and hunch under SHIFT whenever the cloud gets loud.',
    seed: 353,
    biome: 'jungle',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.7, top: 0 },
      { x: -2.07, z: -8.25, r: 2.7, top: 0.2 },
      { x: -5.34, z: -14.83, r: 2.6, top: 0.6 },
      { x: -9.36, z: -20.95, r: 2.6, top: 1 },
      { x: -13.27, z: -27.16, r: 2.7, top: 1 },
      { x: -16.55, z: -33.67, r: 2.4, top: 0.6 },
      { x: -18.26, z: -40.41, r: 2.5, top: 1 },
      { x: -18.26, z: -48.06, r: 3.2, top: 1.4 },
    ],
    shelters: [
      { x: -5.34, z: -14.83, top: 0.6, w: 2.4, d: 2.3, yaw: 0.06 },
      { x: -16.55, z: -33.67, top: 0.6, w: 2.5, d: 2.2, yaw: -0.04 },
    ],
    goal: { x: -18.26, z: -48.06 },
    cloud: { interval: 2.48, telegraph: 0.75, burst: 4, burstSpan: 0.73, spread: 2.17, lead: 0.51, dmg: 10, doubleChance: 0.25, cool: 0.28 },
  },
  {
    name: 'MUDLARK',
    tip: 'Up and down through the mud. Short hops onto taller stones are fine — just do not clip the edge on the way back down.',
    seed: 367,
    biome: 'jungle',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.7, top: 0 },
      { x: -4.36, z: -7.17, r: 2.5, top: 0.2 },
      { x: -0.45, z: -13.22, r: 2.5, top: 0.6 },
      { x: -4.53, z: -19.53, r: 2.6, top: 0.2 },
      { x: -0.63, z: -25.6, r: 2.5, top: 0.6 },
      { x: -4.69, z: -31.81, r: 2.6, top: 0.6 },
      { x: -0.45, z: -37.79, r: 2.5, top: 0.2 },
      { x: -4.89, z: -44.35, r: 3.4, top: 0.6 },
    ],
    shelters: [
      { x: -4.36, z: -7.17, top: 0.2, w: 2.5, d: 2.2, yaw: 0.06 },
      { x: -0.63, z: -25.6, top: 0.6, w: 2.4, d: 2.2, yaw: 0.1 },
      { x: -0.45, z: -37.79, top: 0.2, w: 2.4, d: 2.1, yaw: 0.13 },
    ],
    goal: { x: -4.89, z: -44.35 },
    cloud: { interval: 2.42, telegraph: 0.74, burst: 4, burstSpan: 0.74, spread: 2.2, lead: 0.52, dmg: 10, doubleChance: 0.28, cool: 0.28 },
  },
  {
    name: 'TOUCH WOOD',
    tip: 'Tiny mossy stepping stones. Land near the middle, not the rim, or your next jump starts from a standstill.',
    seed: 379,
    biome: 'jungle',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.8, top: 0 },
      { x: -2.5, z: -7.66, r: 2.2, top: 0.6 },
      { x: -3.66, z: -14.55, r: 2.4, top: 0.4 },
      { x: -5.2, z: -21.31, r: 2.2, top: 0 },
      { x: -6.91, z: -27.89, r: 2.3, top: 0.3 },
      { x: -9.44, z: -34.13, r: 2.2, top: 0.3 },
      { x: -9.78, z: -40.82, r: 2.4, top: 0.9 },
      { x: -7.93, z: -48.48, r: 3.3, top: 1.3 },
    ],
    shelters: [
      { x: -3.66, z: -14.55, top: 0.4, w: 2.4, d: 2.2, yaw: -0.03 },
      { x: -9.44, z: -34.13, top: 0.3, w: 2.5, d: 2.2, yaw: 0.08 },
    ],
    goal: { x: -7.93, z: -48.48 },
    cloud: { interval: 2.38, telegraph: 0.73, burst: 4, burstSpan: 0.75, spread: 2.23, lead: 0.53, dmg: 11, doubleChance: 0.31, cool: 0.28 },
  },
  {
    name: 'HEART OF JADE',
    tip: 'The jungle\'s big finish: nine stones, a climbing path and a cloud that rarely pauses. Get the plant to the sun!',
    seed: 389,
    biome: 'jungle',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.7, top: 0 },
      { x: 1.98, z: -8.15, r: 2.5, top: 0.4 },
      { x: 5.04, z: -14.7, r: 2.5, top: 0.8 },
      { x: 9.05, z: -20.56, r: 2.4, top: 1.2 },
      { x: 13.3, z: -26.35, r: 2.5, top: 1.2 },
      { x: 17.6, z: -32.57, r: 2.5, top: 0.8 },
      { x: 20.61, z: -39.04, r: 2.4, top: 1.2 },
      { x: 22.33, z: -46.06, r: 2.5, top: 1.6 },
      { x: 22.33, z: -54.46, r: 3.3, top: 1.2 },
    ],
    shelters: [
      { x: 5.04, z: -14.7, top: 0.8, w: 2.6, d: 2, yaw: 0.06 },
      { x: 13.3, z: -26.35, top: 1.2, w: 2.4, d: 2.3, yaw: -0.06 },
      { x: 22.33, z: -46.06, top: 1.6, w: 2.6, d: 2.2, yaw: 0.09 },
    ],
    goal: { x: 22.33, z: -54.46 },
    cloud: { interval: 2.33, telegraph: 0.71, burst: 4, burstSpan: 0.76, spread: 2.25, lead: 0.54, dmg: 11, doubleChance: 0.34, cool: 0.28 },
  },
  {
    name: 'FIRST SPARK',
    tip: 'Welcome to the caldera. The sky is hot and so are the drops — duck under the striped canopies and keep moving.',
    seed: 401,
    biome: 'ember',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.7, top: 0 },
      { x: 4.2, z: -7.23, r: 2.8, top: 0.6 },
      { x: 4.93, z: -14.66, r: 2.7, top: 0.4 },
      { x: 1.69, z: -21.72, r: 2.9, top: 0 },
      { x: -2.04, z: -28.16, r: 2.8, top: 0.6 },
      { x: -2.78, z: -36.12, r: 3.2, top: 0.6 },
    ],
    shelters: [
      { x: 4.93, z: -14.66, top: 0.4, w: 2.6, d: 2.1, yaw: 0.05 },
      { x: -2.04, z: -28.16, top: 0.6, w: 2.4, d: 2.1, yaw: 0.1 },
    ],
    goal: { x: -2.78, z: -36.12 },
    cloud: { interval: 2.5, telegraph: 0.76, burst: 4, burstSpan: 0.73, spread: 2.16, lead: 0.51, dmg: 10, doubleChance: 0.24, cool: 0.28 },
  },
  {
    name: 'CINDER TRAIL',
    tip: 'A smoky arc over the lava. The cloud is faster here — listen for the thunder and pick your moment to leave cover.',
    seed: 419,
    biome: 'ember',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.8, top: 0 },
      { x: 2.47, z: -7.92, r: 2.6, top: 0.4 },
      { x: 6.4, z: -14.27, r: 2.7, top: 0 },
      { x: 10.49, z: -20.29, r: 2.6, top: 0.4 },
      { x: 14.17, z: -26.77, r: 2.7, top: 0.4 },
      { x: 16.44, z: -34.06, r: 2.7, top: 0.2 },
      { x: 16.44, z: -42.03, r: 3.3, top: 0.4 },
    ],
    shelters: [
      { x: 6.4, z: -14.27, top: 0, w: 2.6, d: 2.3, yaw: -0.11 },
      { x: 16.44, z: -34.06, top: 0.2, w: 2.4, d: 2.2, yaw: -0.13 },
    ],
    goal: { x: 16.44, z: -42.03 },
    cloud: { interval: 2.45, telegraph: 0.74, burst: 4, burstSpan: 0.74, spread: 2.19, lead: 0.51, dmg: 10, doubleChance: 0.27, cool: 0.28 },
  },
  {
    name: 'HOT STEPPING',
    tip: 'Steps climbing through the heat. Four-drop bursts now: do not leave cover until the last drop has landed.',
    seed: 431,
    biome: 'ember',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.8, top: 0 },
      { x: -4.42, z: -7.09, r: 2.5, top: 0.4 },
      { x: -0.84, z: -13.22, r: 2.5, top: 0.8 },
      { x: -4.77, z: -19.31, r: 2.7, top: 1.2 },
      { x: -0.81, z: -25.68, r: 2.5, top: 1.2 },
      { x: -4.57, z: -31.93, r: 2.6, top: 1.2 },
      { x: -0.75, z: -38.5, r: 2.6, top: 0.8 },
      { x: -4.96, z: -45.35, r: 3.4, top: 1.2 },
    ],
    shelters: [
      { x: -0.84, z: -13.22, top: 0.8, w: 2.6, d: 2.3, yaw: 0.04 },
      { x: -4.57, z: -31.93, top: 1.2, w: 2.3, d: 2, yaw: -0.04 },
    ],
    goal: { x: -4.96, z: -45.35 },
    cloud: { interval: 2.4, telegraph: 0.73, burst: 4, burstSpan: 0.75, spread: 2.21, lead: 0.52, dmg: 10, doubleChance: 0.3, cool: 0.28 },
  },
  {
    name: 'BASALT',
    tip: 'A straight run of dark basalt pillars, up and down. With little warning, SHIFT is your best friend.',
    seed: 443,
    biome: 'ember',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.7, top: 0 },
      { x: 2.42, z: -7.92, r: 2.5, top: 0.4 },
      { x: 3.76, z: -15.01, r: 2.4, top: 0 },
      { x: 3, z: -21.88, r: 2.5, top: 0.4 },
      { x: 0.89, z: -28.75, r: 2.6, top: 0.8 },
      { x: -0.44, z: -35.86, r: 2.4, top: 0.8 },
      { x: 0.35, z: -42.81, r: 2.3, top: 0.4 },
      { x: 2.59, z: -50.12, r: 3.2, top: 0.8 },
    ],
    shelters: [
      { x: 3.76, z: -15.01, top: 0, w: 2.4, d: 2.2, yaw: -0.04 },
      { x: -0.44, z: -35.86, top: 0.8, w: 2.6, d: 2.3, yaw: 0.09 },
    ],
    goal: { x: 2.59, z: -50.12 },
    cloud: { interval: 2.35, telegraph: 0.72, burst: 4, burstSpan: 0.75, spread: 2.24, lead: 0.53, dmg: 11, doubleChance: 0.33, cool: 0.28 },
  },
  {
    name: 'ASH CLOUD',
    tip: 'The path curls around a smoking vent. Drag the camera or tap Q / E so you can see the next landing.',
    seed: 457,
    biome: 'ember',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.7, top: 0 },
      { x: 1.42, z: -8.21, r: 2.6, top: 0.6 },
      { x: 3.44, z: -15.33, r: 2.5, top: 0.4 },
      { x: 6.28, z: -21.93, r: 2.4, top: 0 },
      { x: 9.48, z: -27.86, r: 2.4, top: 0.6 },
      { x: 13.42, z: -33.64, r: 2.4, top: 0.6 },
      { x: 18.35, z: -39.28, r: 2.6, top: 0 },
      { x: 24.32, z: -44.6, r: 3.3, top: 0.4 },
    ],
    shelters: [
      { x: 3.44, z: -15.33, top: 0.4, w: 2.6, d: 2.1, yaw: -0.1 },
      { x: 13.42, z: -33.64, top: 0.6, w: 2.4, d: 2.1, yaw: 0.01 },
    ],
    goal: { x: 24.32, z: -44.6 },
    cloud: { interval: 2.3, telegraph: 0.71, burst: 4, burstSpan: 0.76, spread: 2.27, lead: 0.54, dmg: 11, doubleChance: 0.36, cool: 0.27 },
  },
  {
    name: 'LAVA LANE',
    tip: 'A wide snake of stone above the lava. Three canopies, five-drop bursts — use every one of them.',
    seed: 461,
    biome: 'ember',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.7, top: 0 },
      { x: 5.21, z: -6.31, r: 2.4, top: 0.4 },
      { x: 6.39, z: -13.34, r: 2.4, top: 0 },
      { x: 2.84, z: -19.46, r: 2.5, top: 0.2 },
      { x: -1.86, z: -25.17, r: 2.6, top: 0.2 },
      { x: -3.05, z: -32.55, r: 2.6, top: 0.6 },
      { x: 0.69, z: -38.92, r: 2.5, top: 1 },
      { x: 5.25, z: -44.5, r: 2.5, top: 1 },
      { x: 6.5, z: -52.5, r: 3.2, top: 0.6 },
    ],
    shelters: [
      { x: 6.39, z: -13.34, top: 0, w: 2.4, d: 2.1, yaw: -0.03 },
      { x: -3.05, z: -32.55, top: 0.6, w: 2.3, d: 2.1, yaw: -0.13 },
      { x: 5.25, z: -44.5, top: 1, w: 2.3, d: 2.2, yaw: -0.04 },
    ],
    goal: { x: 6.5, z: -52.5 },
    cloud: { interval: 2.25, telegraph: 0.7, burst: 4, burstSpan: 0.77, spread: 2.29, lead: 0.55, dmg: 11, doubleChance: 0.39, cool: 0.27 },
  },
  {
    name: 'CINDER SPRINT',
    tip: 'Small stones, zigzag jumps and a cloud that double-dips more often than not. Keep your feet quick.',
    seed: 479,
    biome: 'ember',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.8, top: 0 },
      { x: 4.15, z: -7.39, r: 2.4, top: 0.4 },
      { x: 0.56, z: -13.97, r: 2.5, top: 0 },
      { x: 4.11, z: -20.05, r: 2.3, top: 0.4 },
      { x: 0.58, z: -25.92, r: 2.3, top: 0.8 },
      { x: 3.97, z: -32.14, r: 2.4, top: 0.8 },
      { x: 0.59, z: -38.27, r: 2.2, top: 0.4 },
      { x: 3.85, z: -44.32, r: 2.4, top: 0.8 },
      { x: -0.03, z: -51.29, r: 3.2, top: 1.2 },
    ],
    shelters: [
      { x: 4.15, z: -7.39, top: 0.4, w: 2.4, d: 2.1, yaw: -0.01 },
      { x: 0.58, z: -25.92, top: 0.8, w: 2.4, d: 2.3, yaw: 0.02 },
      { x: 0.59, z: -38.27, top: 0.4, w: 2.4, d: 2, yaw: 0.06 },
    ],
    goal: { x: -0.03, z: -51.29 },
    cloud: { interval: 2.2, telegraph: 0.68, burst: 5, burstSpan: 0.77, spread: 2.32, lead: 0.56, dmg: 11, doubleChance: 0.42, cool: 0.27 },
  },
  {
    name: 'CALDERA',
    tip: 'The caldera\'s big one: ten stones, a climbing arc and no mercy from the cloud. Get that plant to the sun!',
    seed: 491,
    biome: 'ember',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.8, top: 0 },
      { x: 1.87, z: -8.19, r: 2.4, top: 0.4 },
      { x: 4.82, z: -14.52, r: 2.4, top: 0.8 },
      { x: 8.69, z: -20.3, r: 2.4, top: 1.2 },
      { x: 13.16, z: -25.98, r: 2.5, top: 1.2 },
      { x: 17.8, z: -31.96, r: 2.5, top: 1 },
      { x: 21.88, z: -37.91, r: 2.5, top: 1.4 },
      { x: 24.98, z: -44.7, r: 2.6, top: 1.6 },
      { x: 26.69, z: -51.98, r: 2.3, top: 1.2 },
      { x: 26.69, z: -59.85, r: 3.3, top: 1.4 },
    ],
    shelters: [
      { x: 4.82, z: -14.52, top: 0.8, w: 2.6, d: 2.2, yaw: -0.14 },
      { x: 13.16, z: -25.98, top: 1.2, w: 2.6, d: 2.3, yaw: -0.01 },
      { x: 24.98, z: -44.7, top: 1.6, w: 2.6, d: 2, yaw: 0 },
    ],
    goal: { x: 26.69, z: -59.85 },
    cloud: { interval: 2.15, telegraph: 0.67, burst: 5, burstSpan: 0.78, spread: 2.34, lead: 0.57, dmg: 11, doubleChance: 0.45, cool: 0.27 },
  },
  {
    name: 'NIGHT BLOOM',
    tip: 'Somehow it is even prettier after dark. The cloud is quick up here — use the canopies and do not rush the gaps.',
    seed: 503,
    biome: 'starfall',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.7, top: 0 },
      { x: 4.43, z: -6.78, r: 2.5, top: 0.4 },
      { x: 6.29, z: -14.01, r: 2.7, top: 0 },
      { x: 3.97, z: -20.84, r: 2.5, top: 0.4 },
      { x: 0.04, z: -26.86, r: 2.7, top: 0.4 },
      { x: -1.94, z: -34.68, r: 3.2, top: 0 },
    ],
    shelters: [
      { x: 6.29, z: -14.01, top: 0, w: 2.5, d: 2.2, yaw: -0.04 },
      { x: 0.04, z: -26.86, top: 0.4, w: 2.5, d: 2.1, yaw: -0.11 },
    ],
    goal: { x: -1.94, z: -34.68 },
    cloud: { interval: 2.33, telegraph: 0.71, burst: 4, burstSpan: 0.76, spread: 2.25, lead: 0.54, dmg: 11, doubleChance: 0.34, cool: 0.28 },
  },
  {
    name: 'MOONPATH',
    tip: 'A curving climb across moonlit stone. Five-drop bursts are common now, so plan your route under the stripes.',
    seed: 521,
    biome: 'starfall',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.7, top: 0 },
      { x: -2.59, z: -7.96, r: 2.5, top: 0.4 },
      { x: -6.24, z: -13.98, r: 2.5, top: 0.8 },
      { x: -10.47, z: -19.78, r: 2.5, top: 1.2 },
      { x: -14.28, z: -26.18, r: 2.7, top: 1.2 },
      { x: -16.62, z: -33.38, r: 2.5, top: 0.8 },
      { x: -16.62, z: -41.34, r: 3.3, top: 1.2 },
    ],
    shelters: [
      { x: -6.24, z: -13.98, top: 0.8, w: 2.6, d: 2.2, yaw: -0.12 },
      { x: -16.62, z: -33.38, top: 0.8, w: 2.5, d: 2.1, yaw: 0.11 },
    ],
    goal: { x: -16.62, z: -41.34 },
    cloud: { interval: 2.27, telegraph: 0.7, burst: 4, burstSpan: 0.76, spread: 2.28, lead: 0.55, dmg: 11, doubleChance: 0.37, cool: 0.27 },
  },
  {
    name: 'STARGAZER',
    tip: 'A sharp zigzag with small stones. Jump from the middle, land on the middle, and hunch when the thunder rolls.',
    seed: 541,
    biome: 'starfall',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.8, top: 0 },
      { x: -4.44, z: -7.21, r: 2.6, top: 0.6 },
      { x: -0.52, z: -13.22, r: 2.3, top: 0.4 },
      { x: -4.31, z: -19.11, r: 2.3, top: 0 },
      { x: -0.56, z: -24.98, r: 2.5, top: 0.6 },
      { x: -4.48, z: -30.96, r: 2.4, top: 0.6 },
      { x: -0.64, z: -37.46, r: 2.6, top: 0 },
      { x: -5.24, z: -44.24, r: 3.3, top: 0.4 },
    ],
    shelters: [
      { x: -4.44, z: -7.21, top: 0.6, w: 2.5, d: 2.2, yaw: -0.01 },
      { x: -0.56, z: -24.98, top: 0.6, w: 2.4, d: 2.1, yaw: -0.05 },
      { x: -0.64, z: -37.46, top: 0, w: 2.6, d: 2.2, yaw: -0.03 },
    ],
    goal: { x: -5.24, z: -44.24 },
    cloud: { interval: 2.23, telegraph: 0.69, burst: 5, burstSpan: 0.77, spread: 2.31, lead: 0.55, dmg: 11, doubleChance: 0.4, cool: 0.27 },
  },
  {
    name: 'ORBIT',
    tip: 'The path curls like a comet\'s tail. Tap Q / E to swing the camera around and watch for the double dip.',
    seed: 557,
    biome: 'starfall',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.8, top: 0 },
      { x: -1.32, z: -8.39, r: 2.6, top: 0.4 },
      { x: -3.33, z: -15.54, r: 2.5, top: 0 },
      { x: -6.07, z: -22.1, r: 2.5, top: 0.4 },
      { x: -9.57, z: -28.51, r: 2.6, top: 0.8 },
      { x: -14.02, z: -34.49, r: 2.6, top: 0.8 },
      { x: -19.15, z: -40.05, r: 2.7, top: 0.4 },
      { x: -25.17, z: -45.45, r: 3.3, top: 0.8 },
    ],
    shelters: [
      { x: -3.33, z: -15.54, top: 0, w: 2.4, d: 2.2, yaw: 0.11 },
      { x: -14.02, z: -34.49, top: 0.8, w: 2.4, d: 2.3, yaw: 0.14 },
    ],
    goal: { x: -25.17, z: -45.45 },
    cloud: { interval: 2.17, telegraph: 0.68, burst: 5, burstSpan: 0.78, spread: 2.33, lead: 0.56, dmg: 11, doubleChance: 0.43, cool: 0.27 },
  },
  {
    name: 'COMET RUSH',
    tip: 'A twisting chain of stones with barely a moment to breathe. The cloud double-dips more often than not.',
    seed: 563,
    biome: 'starfall',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.7, top: 0 },
      { x: -0.41, z: -8.53, r: 2.5, top: 0.4 },
      { x: 0.04, z: -15.81, r: 2.3, top: 0 },
      { x: 1.32, z: -22.62, r: 2.3, top: 0.4 },
      { x: 2.15, z: -29.58, r: 2.3, top: 0.4 },
      { x: 2.79, z: -36.73, r: 2.4, top: 0 },
      { x: 1.39, z: -43.73, r: 2.5, top: 0.4 },
      { x: 0.09, z: -51.73, r: 3.3, top: 0.4 },
    ],
    shelters: [
      { x: 0.04, z: -15.81, top: 0, w: 2.3, d: 2.1, yaw: -0.05 },
      { x: 2.79, z: -36.73, top: 0, w: 2.4, d: 2.1, yaw: 0.06 },
    ],
    goal: { x: 0.09, z: -51.73 },
    cloud: { interval: 2.12, telegraph: 0.67, burst: 5, burstSpan: 0.78, spread: 2.36, lead: 0.57, dmg: 11, doubleChance: 0.46, cool: 0.27 },
  },
  {
    name: 'NOVA STEPS',
    tip: 'Tiny stepping stones climbing in bursts. Land near the middle and keep your hunch ready in the open.',
    seed: 577,
    biome: 'starfall',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.8, top: 0 },
      { x: 3.89, z: -7.46, r: 2.4, top: 0.4 },
      { x: 0.82, z: -13.68, r: 2.2, top: 0.8 },
      { x: 3.95, z: -19.61, r: 2.2, top: 1.2 },
      { x: 0.76, z: -25.61, r: 2.2, top: 1.2 },
      { x: 3.77, z: -31.61, r: 2.2, top: 1.2 },
      { x: 0.42, z: -37.87, r: 2.3, top: 0.8 },
      { x: 3.6, z: -43.87, r: 2.2, top: 1.2 },
      { x: 0.33, z: -50.73, r: 3.2, top: 1.6 },
    ],
    shelters: [
      { x: 3.89, z: -7.46, top: 0.4, w: 2.4, d: 2.1, yaw: 0.05 },
      { x: 0.76, z: -25.61, top: 1.2, w: 2.4, d: 2.1, yaw: 0.03 },
      { x: 0.42, z: -37.87, top: 0.8, w: 2.4, d: 2.1, yaw: -0.02 },
    ],
    goal: { x: 0.33, z: -50.73 },
    cloud: { interval: 2.08, telegraph: 0.65, burst: 5, burstSpan: 0.79, spread: 2.38, lead: 0.58, dmg: 12, doubleChance: 0.49, cool: 0.27 },
  },
  {
    name: 'EVENTIDE',
    tip: 'Nine stones, an S-curve and a cloud that has stopped being polite. Use every canopy.',
    seed: 587,
    biome: 'starfall',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.7, top: 0 },
      { x: 2.25, z: -8.13, r: 2.5, top: 0.4 },
      { x: 5.76, z: -14.8, r: 2.5, top: 0 },
      { x: 10.19, z: -20.69, r: 2.6, top: 0.4 },
      { x: 14.99, z: -26.45, r: 2.5, top: 0.8 },
      { x: 19.41, z: -32.17, r: 2.3, top: 0.8 },
      { x: 22.88, z: -38.67, r: 2.4, top: 0.4 },
      { x: 24.69, z: -45.51, r: 2.4, top: 0.8 },
      { x: 24.69, z: -53.43, r: 3.2, top: 1.2 },
    ],
    shelters: [
      { x: 5.76, z: -14.8, top: 0, w: 2.5, d: 2.1, yaw: 0.13 },
      { x: 19.41, z: -32.17, top: 0.8, w: 2.6, d: 2.1, yaw: -0.08 },
      { x: 24.69, z: -45.51, top: 0.8, w: 2.5, d: 2.2, yaw: -0.02 },
    ],
    goal: { x: 24.69, z: -53.43 },
    cloud: { interval: 2.03, telegraph: 0.64, burst: 5, burstSpan: 0.8, spread: 2.41, lead: 0.59, dmg: 12, doubleChance: 0.52, cool: 0.27 },
  },
  {
    name: 'STARFALL',
    tip: 'The last path: ten stones, a climbing snake and the angriest cloud in the sky. Bring the plant home!',
    seed: 599,
    biome: 'starfall',
    start: { x: 0, z: 1.9, yaw: Math.PI },
    mesas: [
      { x: 0, z: 0, r: 3.7, top: 0 },
      { x: 5.79, z: -6.11, r: 2.3, top: 0.4 },
      { x: 7.37, z: -13.14, r: 2.4, top: 0.6 },
      { x: 3.74, z: -19.2, r: 2.4, top: 1 },
      { x: -1.33, z: -24.56, r: 2.5, top: 1 },
      { x: -2.9, z: -31.77, r: 2.3, top: 0.8 },
      { x: 0.71, z: -37.73, r: 2.3, top: 1.2 },
      { x: 5.55, z: -42.87, r: 2.4, top: 1.6 },
      { x: 7.04, z: -49.95, r: 2.3, top: 1.2 },
      { x: 2.95, z: -56.65, r: 3.2, top: 1.4 },
    ],
    shelters: [
      { x: 7.37, z: -13.14, top: 0.6, w: 2.4, d: 2.2, yaw: -0.02 },
      { x: -1.33, z: -24.56, top: 1, w: 2.4, d: 2.3, yaw: -0.01 },
      { x: 5.55, z: -42.87, top: 1.6, w: 2.6, d: 2, yaw: -0.05 },
    ],
    goal: { x: 2.95, z: -56.65 },
    cloud: { interval: 1.98, telegraph: 0.63, burst: 5, burstSpan: 0.8, spread: 2.44, lead: 0.6, dmg: 12, doubleChance: 0.55, cool: 0.26 },
  },
  // ---------------------------------------------------------------------
  // BONUS MODE — inspired by the second reel: "so i added slow motion."
  // The plant stays put on its arena. The cloud drops big single drops at
  // it, and the guard dives horizontally to take the hit. Time slows down
  // whenever a drop gets close, so you can line up the save.
  // ---------------------------------------------------------------------
  {
    name: 'SLOW MOTION',
    tip: 'The plant stays put now. Dive in front of every big drop! SPACE or SHIFT dives (hold a direction to aim it — no direction dives at the plant). Time slows down as the drop gets close.',
    seed: 241,
    bonus: true,
    dive: { drops: 10, dmg: 12, slow: 0.13, slowAt: 5.0, hold: 0.5, first: 1.4, telegraph: [1.0, 0.55], gap: [1.5, 0.75], grav: 22, scale: 1.6 },
    start: { x: 2.4, z: 3.6, yaw: -2.55 },
    arena: 0,
    plant: { x: 0, z: 0 },
    mesas: [
      { x: 0, z: 0, r: 6.0, top: 0 },
      { x: -9.4, z: -2.2, r: 2.0, top: -0.7 },
      { x: 8.6, z: 2.2, r: 2.2, top: -1.0 },
      { x: 4.2, z: -9.6, r: 1.7, top: 0.5 },
      { x: -6.2, z: -9.0, r: 1.6, top: 0.9 },
      { x: 9.2, z: -7.4, r: 1.5, top: -0.3 },
    ],
    shelters: [],
    goal: null,
    cloud: { dmg: 12 },
  },
  // ---------------------------------------------------------------------
  // BONUS MODE 2 — inspired by the third reel: "so everybody requested a cat."
  // The cat wants a bite of the plant. It stalks, wiggles its bottom, then
  // springs. Hold SHIFT (or HOIST) to lift the pot overhead when it rears up
  // and the swipe only catches air; or sprint away during the wind-up. Ten
  // swipes and it gives up.
  // ---------------------------------------------------------------------
  {
    name: 'CAT BURGLAR',
    tip: 'A cat wants a bite of your plant! When it stops and wiggles, hold SHIFT (or HOIST) to lift the pot overhead — or sprint away during the wind-up. Ten swipes and it gives up!',
    seed: 733,
    bonus: true,
    cat: { attacks: 10, dmg: 12, windup: [1.0, 0.55], gap: [1.25, 0.45], speed: 5.6, speedMax: 6.5, pounce: 12, reach: 2.05, first: 1.2, enter: 0.9, recover: 0.85 },
    start: { x: 0.6, z: 3.6, yaw: Math.PI },
    catStart: { x: 5.2, z: 1.3 },
    arena: 0,
    mesas: [
      { x: 0, z: 0, r: 6.2, top: 0 },
      { x: -9.6, z: 1.8, r: 2.2, top: -0.8 },
      { x: 8.8, z: -2.4, r: 2.0, top: -0.6 },
      { x: 2.4, z: -10.2, r: 1.8, top: 0.7 },
      { x: -6.6, z: -8.6, r: 1.7, top: 1.0 },
      { x: 10.2, z: -8.0, r: 1.6, top: -0.2 },
    ],
    shelters: [],
    goal: null,
    cloud: { dmg: 12 },
  },
];
const CAMPAIGN = LEVELS.filter(L => !L.bonus).length; // normal mesa levels (the two bonus levels come after them)
const BONUS_INDEX = LEVELS.findIndex(L => L.dive);
const CAT_INDEX = LEVELS.findIndex(L => L.cat);
const IS_BONUS = i => !!(LEVELS[i] && LEVELS[i].bonus);

/* ---------------------------------------------------------------------
   Biomes — every 8 campaign levels get their own palette, sky, weather
   and distant scenery. `accent` also tints the HUD badge + picker.
   --------------------------------------------------------------------- */
const BIOMES = {
  dunes: {
    short: 'DUNES', name: 'SUNBAKED DUNES', accent: '#ef7f37', accent2: '#ffb24d',
    sky: { top: 0x2764d6, mid: 0x6fa9ee, hor: 0xfbe7cb, low: 0xf3cfa4 },
    fog: 0xf5d7b6, fogNear: 46, fogFar: 190,
    hemi: { sky: 0xcfe2ff, ground: 0xe8a066, intensity: 1.35 },
    amb: { color: 0xffe7cf, intensity: 0.28 },
    sun: { color: 0xfff0da, intensity: 2.65 },
    mesa: { bands: [0xe0843f, 0xd3743a, 0xe68d49, 0xda7b3c], cap: 0xd87a3c, top: 0xf2aa62, glow: null, glowColor: 0xff8a2a, glowInt: 0 },
    bg: { pal: [0xe3925a, 0xdd8a55, 0xe89b63, 0xd88352, 0xeb9f66], cap: 0xe89a60, bev: 0xf0a76c, bevGlow: false, glowAt: null, glowColor: 0xff8a2a, glowInt: 0, feature: null },
    stripe: ['#fdf1dd', '#e3682f'], post: 0x5e3b25,
    amb3d: null,
  },
  frost: {
    short: 'FROST', name: 'FROSTBITE RIDGE', accent: '#4a8fd8', accent2: '#a8d4ff',
    sky: { top: 0x2b5fc0, mid: 0x79b0ea, hor: 0xeaf5ff, low: 0xc6ddf4 },
    fog: 0xdfeefc, fogNear: 44, fogFar: 185,
    hemi: { sky: 0xd6e9ff, ground: 0x9dbbe0, intensity: 1.4 },
    amb: { color: 0xe8f2ff, intensity: 0.32 },
    sun: { color: 0xf6fbff, intensity: 2.5 },
    mesa: { bands: [0x9db7d6, 0x89a5ca, 0xb7cfe8, 0x7d9bc0], cap: 0x8aa7cc, top: 0xf3f9ff, glow: null, glowColor: 0, glowInt: 0 },
    bg: { pal: [0xa9c3e0, 0x93b1d4, 0xbcd3ec, 0x86a4c8], cap: 0xdcecf8, bev: 0xffffff, bevGlow: false, glowAt: null, glowColor: 0, glowInt: 0, feature: 'snowcap' },
    stripe: ['#fff6e8', '#3d72be'], post: 0x3f4c63,
    amb3d: 'snow',
  },
  jungle: {
    short: 'JUNGLE', name: 'JADE JUNGLE', accent: '#2f9463', accent2: '#8fe08a',
    sky: { top: 0x1f74a4, mid: 0x66c3cf, hor: 0xdcf5d2, low: 0xa9ddb0 },
    fog: 0xcdeccb, fogNear: 40, fogFar: 175,
    hemi: { sky: 0xdcf7e8, ground: 0x5c9850, intensity: 1.36 },
    amb: { color: 0xdcf6c8, intensity: 0.3 },
    sun: { color: 0xfff6d6, intensity: 2.55 },
    mesa: { bands: [0x4f8050, 0x6b9052, 0x3f6c4c, 0x7b9b58], cap: 0x497747, top: 0x82c25c, glow: null, glowColor: 0, glowInt: 0 },
    bg: { pal: [0x3f7b58, 0x4f8b5f, 0x356c57, 0x5d9562], cap: 0x6fae5e, bev: 0x9bd26a, bevGlow: false, glowAt: null, glowColor: 0, glowInt: 0, feature: 'canopy' },
    stripe: ['#fff3d6', '#1f8a70'], post: 0x4a3222,
    amb3d: 'firefly',
  },
  ember: {
    short: 'EMBER', name: 'EMBER CALDERA', accent: '#d8482c', accent2: '#ffb057',
    sky: { top: 0x24132f, mid: 0x6f2a48, hor: 0xf08a4c, low: 0xffb468 },
    fog: 0xd98a66, fogNear: 40, fogFar: 170,
    hemi: { sky: 0xffb98a, ground: 0x5a2a2c, intensity: 1.28 },
    amb: { color: 0xffb07a, intensity: 0.27 },
    sun: { color: 0xffd2a8, intensity: 2.5 },
    mesa: { bands: [0x4c3946, 0x5c414a, 0x42313f], cap: 0x3e2c38, top: 0x8c6c5e, glow: [2, 5, 8], glowColor: 0xff7a26, glowInt: 0.95 },
    bg: { pal: [0x4a3340, 0x5c3d45, 0x3b2b37, 0x68424a], cap: 0x3f2c38, bev: 0xff8a3a, bevGlow: true, glowAt: [2], glowColor: 0xff6a1e, glowInt: 0.9, feature: null },
    stripe: ['#fff0d8', '#b8322c'], post: 0x2f2226,
    amb3d: 'ember',
  },
  starfall: {
    short: 'STARFALL', name: 'STARFALL REACH', accent: '#6d55c8', accent2: '#9ff2e6',
    sky: { top: 0x130f3a, mid: 0x3c2c7e, hor: 0xd27ab4, low: 0x7c4eac },
    fog: 0x6c50a2, fogNear: 40, fogFar: 175,
    hemi: { sky: 0xc4aeff, ground: 0x5e4694, intensity: 1.36 },
    amb: { color: 0xd8c8ff, intensity: 0.3 },
    sun: { color: 0xffe8ff, intensity: 2.45 },
    mesa: { bands: [0x5b4a96, 0x6a58aa, 0x4a3d82], cap: 0x4f4188, top: 0x9f92de, glow: [1, 4, 7], glowColor: 0x62f0e0, glowInt: 0.85 },
    bg: { pal: [0x4c4090, 0x5e50a8, 0x3f357e, 0x6e5eb8], cap: 0x53469a, bev: 0x7af2e6, bevGlow: true, glowAt: [1], glowColor: 0x58e6d6, glowInt: 0.85, feature: 'crystal' },
    stripe: ['#fff0fb', '#a34ad6'], post: 0x3a2f5e,
    amb3d: 'star',
  },
};
const BIOME_ORDER = ['dunes', 'frost', 'jungle', 'ember', 'starfall'];
let curBiome = BIOMES.dunes;
const biomeOf = def => BIOMES[def && def.biome] || BIOMES.dunes;

/* ---------------------------------------------------------------------
   Renderer / scene / camera / sky / lights
   --------------------------------------------------------------------- */
const canvas = $('scene');
const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
renderer.outputColorSpace = T.SRGBColorSpace;

const scene = new T.Scene();
const FOG_COL = 0xf5d7b6;
scene.fog = new T.Fog(FOG_COL, 46, 190);

const camera = new T.PerspectiveCamera(58, 1, 0.1, 700);
let BASE_FOV = 58;

// --- sky dome ---------------------------------------------------------
const skyMat = new T.ShaderMaterial({
  side: T.BackSide, depthWrite: false, fog: false,
  uniforms: {
    cTop: { value: new T.Color(0x2764d6) },
    cMid: { value: new T.Color(0x6fa9ee) },
    cHor: { value: new T.Color(0xfbe7cb) },
    cLow: { value: new T.Color(0xf3cfa4) },
  },
  vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: [
    'uniform vec3 cTop; uniform vec3 cMid; uniform vec3 cHor; uniform vec3 cLow; varying vec3 vP;',
    'void main(){',
    '  float h = normalize(vP).y;',
    '  vec3 c = mix(cLow, cHor, smoothstep(-0.28, -0.02, h));',
    '  c = mix(c, cMid, smoothstep(-0.012, 0.055, h));',
    '  c = mix(c, cTop, smoothstep(0.04, 0.34, h));',
    '  gl_FragColor = vec4(c, 1.0);',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '}',
  ].join('\n'),
});
const sky = new T.Mesh(new T.SphereGeometry(420, 32, 20), skyMat);
sky.frustumCulled = false;
scene.add(sky);

// --- lights -----------------------------------------------------------
const hemi = new T.HemisphereLight(0xcfe2ff, 0xe8a066, 1.35);
scene.add(hemi);
const amb = new T.AmbientLight(0xffe7cf, 0.28);
scene.add(amb);
const sun = new T.DirectionalLight(0xfff0da, 2.65);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -17; sun.shadow.camera.right = 17;
sun.shadow.camera.top = 17; sun.shadow.camera.bottom = -17;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 70;
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.035;
scene.add(sun);
scene.add(sun.target);
const SUN_OFF = new T.Vector3(10.5, 21, 8.5);

/* ---------------------------------------------------------------------
   Shared geometry & materials
   --------------------------------------------------------------------- */
const matCache = new Map();
function stdMat(hex, rough = 0.94) {
  const k = hex + '_' + rough;
  if (!matCache.has(k)) matCache.set(k, new T.MeshStandardMaterial({ color: hex, roughness: rough, metalness: 0 }));
  return matCache.get(k);
}
// self-lit accent material (lava seams, glow-crystal seams, beacons)
function glowMat(hex, emis, intensity, rough = 0.55) {
  const k = 'glow_' + hex + '_' + emis + '_' + intensity;
  if (!matCache.has(k)) matCache.set(k, new T.MeshStandardMaterial({ color: hex, emissive: emis, emissiveIntensity: intensity, roughness: rough, metalness: 0 }));
  return matCache.get(k);
}

const M = {
  suit: new T.MeshStandardMaterial({ color: 0x181a20, roughness: 0.85 }),
  tie: new T.MeshStandardMaterial({ color: 0x0d0e12, roughness: 0.7 }),
  shirt: new T.MeshStandardMaterial({ color: 0xf7f2e8, roughness: 0.9 }),
  skin: new T.MeshStandardMaterial({ color: 0xf0bd96, roughness: 0.78 }),
  hair: new T.MeshStandardMaterial({ color: 0x261912, roughness: 0.92 }),
  glass: new T.MeshStandardMaterial({ color: 0x14151b, roughness: 0.5 }),
  eye: new T.MeshStandardMaterial({ color: 0x101116, roughness: 0.4 }),
  pot: new T.MeshStandardMaterial({ color: 0xc9663c, roughness: 0.86 }),
  potRim: new T.MeshStandardMaterial({ color: 0xd97a4a, roughness: 0.86 }),
  soil: new T.MeshStandardMaterial({ color: 0x46291a, roughness: 1.0 }),
  leaf: new T.MeshStandardMaterial({ color: 0x3e8c36, roughness: 0.62, metalness: 0, side: T.DoubleSide }),
  cloud: new T.MeshStandardMaterial({ color: 0xa8aab3, roughness: 1.0, metalness: 0, flatShading: true, emissive: 0x9cc6ff, emissiveIntensity: 0 }),
  drop: new T.MeshStandardMaterial({ color: 0x2b8cf7, roughness: 0.1, metalness: 0.0, emissive: 0x1558d8, emissiveIntensity: 0.5, transparent: true, opacity: 0.97 }),
  slab: new T.MeshStandardMaterial({ color: 0xb85a2e, roughness: 0.95 }),
  post: new T.MeshStandardMaterial({ color: 0x5e3b25, roughness: 0.92 }),
  gold: new T.MeshStandardMaterial({ color: 0xffd35a, roughness: 0.45, emissive: 0xffa400, emissiveIntensity: 0.35 }),
  goldPale: new T.MeshStandardMaterial({ color: 0xfff0bd, roughness: 0.6, emissive: 0xffc94d, emissiveIntensity: 0.15 }),
  goldDeep: new T.MeshStandardMaterial({ color: 0xf5a623, roughness: 0.5, emissive: 0xff8a00, emissiveIntensity: 0.3 }),
  sparkGold: new T.MeshStandardMaterial({ color: 0xffd34d, roughness: 0.4, emissive: 0xffb300, emissiveIntensity: 0.55 }),
  sparkGreen: new T.MeshStandardMaterial({ color: 0x9be36a, roughness: 0.5, emissive: 0x4fae2a, emissiveIntensity: 0.4 }),
  sparkCream: new T.MeshStandardMaterial({ color: 0xfff4dc, roughness: 0.6, emissive: 0xffd9a0, emissiveIntensity: 0.3 }),
  bit: new T.MeshStandardMaterial({ color: 0x53a9ff, roughness: 0.15, emissive: 0x1f6fe6, emissiveIntensity: 0.45 }),
};

// Striped fabric texture for the shelters (colours per biome, cached)
function makeStripeTexture(base, ink) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 512;
  const g = cv.getContext('2d');
  const stripes = 8, w = cv.width / stripes;
  g.fillStyle = base || '#fdf1dd'; g.fillRect(0, 0, 512, 512);
  g.fillStyle = ink || '#e3682f';
  for (let i = 0; i < stripes; i += 2) g.fillRect(i * w, 0, w, 512);
  // soft cloth shading
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, 'rgba(255,255,255,0.22)');
  gr.addColorStop(0.5, 'rgba(255,255,255,0)');
  gr.addColorStop(1, 'rgba(20,10,0,0.2)');
  g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
  // weave texture
  g.globalAlpha = 0.06; g.fillStyle = '#000';
  for (let y = 0; y < 512; y += 4) g.fillRect(0, y, 512, 1);
  g.globalAlpha = 1;
  const tex = new T.CanvasTexture(cv);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
const stripeTexCache = new Map();
function stripeTexture(th) {
  const k = th.stripe[0] + '|' + th.stripe[1];
  if (!stripeTexCache.has(k)) stripeTexCache.set(k, makeStripeTexture(th.stripe[0], th.stripe[1]));
  return stripeTexCache.get(k);
}
const stripeMat = new T.MeshStandardMaterial({ map: stripeTexture(BIOMES.dunes), roughness: 0.92, side: T.DoubleSide });

const pillarGeo = new T.CylinderGeometry(1, 1, 1, 18);
const postGeo = new T.CylinderGeometry(0.085, 0.1, 1, 8);

/* ---------------------------------------------------------------------
   Mesa builder
   --------------------------------------------------------------------- */
function makeMesa(m, th) {
  const theme = th || BIOMES.dunes, mb = theme.mesa;
  const g = new T.Group();
  g.position.set(m.x, m.top, m.z);
  const seg = m.r > 3.2 ? 36 : (m.r > 2.3 ? 30 : 24);
  const bandH = 2.25;
  const nBands = 9;
  for (let i = 0; i < nBands; i++) {
    const h = bandH;
    const rr = m.r + (i === 0 ? 0.075 : (i % 2 ? 0.075 : 0.0));
    const mat = (mb.glow && mb.glow.indexOf(i) >= 0)
      ? glowMat(mb.glowColor, mb.glowColor, mb.glowInt)
      : stdMat(mb.bands[i % mb.bands.length]);
    const band = new T.Mesh(new T.CylinderGeometry(rr, rr, h + 0.02, seg), mat);
    band.position.y = -0.56 - h / 2 - i * bandH;
    band.castShadow = true; band.receiveShadow = true;
    g.add(band);
  }
  // top rim cap
  const cap = new T.Mesh(new T.CylinderGeometry(m.r + 0.075, m.r + 0.075, 0.56, seg), stdMat(mb.cap));
  cap.position.y = -0.28; cap.castShadow = true; cap.receiveShadow = true; g.add(cap);
  // rounded bevel that also forms the flat top
  const bevel = new T.Mesh(new T.CylinderGeometry(m.r - 0.18, m.r + 0.075, 0.16, seg), stdMat(mb.top));
  bevel.position.y = -0.08; bevel.receiveShadow = true; bevel.castShadow = true; g.add(bevel);
  return g;
}

/* ---------------------------------------------------------------------
   Shelter builder (striped canopy on posts)
   --------------------------------------------------------------------- */
const SHELTER_H = 4.25; // slab top above mesa top
function makeShelter(s, th) {
  const theme = th || BIOMES.dunes, post = stdMat(theme.post, 0.92);
  const g = new T.Group();
  g.position.set(s.x, s.top, s.z);
  g.rotation.y = s.yaw || 0;
  // pitched striped tarp (A-frame) so the stripes read from the play camera
  const roofW = s.w + 0.84, roofD = s.d + 0.84;
  const eaveY = SHELTER_H - 0.02, ridgeY = SHELTER_H + 0.66;
  const half = roofD / 2, rise = ridgeY - eaveY;
  const slope = Math.hypot(half, rise), ang = Math.atan2(rise, half);
  for (const sgn of [1, -1]) {
    const m = new T.Mesh(new T.BoxGeometry(roofW, 0.09, slope + 0.02), stripeMat);
    m.position.set(0, (ridgeY + eaveY) / 2, sgn * half / 2);
    m.rotation.x = sgn * ang;
    m.castShadow = true; m.receiveShadow = true;
    g.add(m);
  }
  // ridge pole
  const ridge = new T.Mesh(new T.CylinderGeometry(0.075, 0.075, roofW + 0.1, 10), post);
  ridge.rotation.z = Math.PI / 2; ridge.position.y = ridgeY + 0.035;
  ridge.castShadow = true; g.add(ridge);
  // four posts reaching up to the underside of the tarp
  const fx = s.w / 2 - 0.16, fz = s.d / 2 - 0.16;
  const postTop = eaveY + (1 - fz / half) * rise - 0.05;
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const p = new T.Mesh(postGeo, post);
    p.position.set(sx * fx, postTop / 2, sz * fz);
    p.scale.y = postTop;
    p.castShadow = true; g.add(p);
  }
  return g;
}

/* ---------------------------------------------------------------------
   Goal pad (sunny pad)
   --------------------------------------------------------------------- */
const UP = new T.Vector3(0, 1, 0);
function rayGeo(len) { return new T.ConeGeometry(0.16, len, 4); }
function makeGoal(gx, gz, top) {
  const g = new T.Group(); g.position.set(gx, top, gz);
  const base = new T.Mesh(new T.CylinderGeometry(1.52, 1.72, 0.14, 32), M.gold);
  base.position.y = 0.07; base.receiveShadow = true; base.castShadow = true; g.add(base);
  const inner = new T.Mesh(new T.CircleGeometry(1.24, 32), M.goldPale);
  inner.rotation.x = -Math.PI / 2; inner.position.y = 0.146; inner.receiveShadow = true; g.add(inner);

  // flat rotating sun rays on the pad
  const rays = new T.Group(); rays.position.y = 0.17; g.add(rays);
  const rayGeoBig = rayGeo(0.62);
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * TAU;
    const m = new T.Mesh(rayGeoBig, M.goldDeep);
    const dir = new T.Vector3(Math.cos(a), 0, Math.sin(a));
    m.quaternion.setFromUnitVectors(UP, dir);
    m.position.set(Math.cos(a) * 1.78, 0, Math.sin(a) * 1.78);
    rays.add(m);
  }

  // floating sun
  const sunG = new T.Group(); sunG.position.y = 2.55; g.add(sunG);
  const core = new T.Mesh(new T.SphereGeometry(0.42, 20, 16), M.sparkGold);
  sunG.add(core);
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * TAU;
    const m = new T.Mesh(new T.ConeGeometry(0.095, 0.34, 5), M.goldDeep);
    const dir = new T.Vector3(Math.cos(a), Math.sin(a), 0);
    m.quaternion.setFromUnitVectors(UP, dir);
    m.position.set(Math.cos(a) * 0.72, Math.sin(a) * 0.72, 0);
    sunG.add(m);
  }
  const light = new T.PointLight(0xffd27a, 22, 9, 2);
  light.position.set(0, 2.3, 0); g.add(light);

  // rising sparkles
  const sparkles = [];
  const spGeo = new T.SphereGeometry(1, 8, 6);
  for (let i = 0; i < 8; i++) {
    const mesh = new T.Mesh(spGeo, i % 2 ? M.sparkGold : M.sparkCream);
    const a = i / 8 * TAU + 0.4;
    const x = Math.cos(a) * rand(0.5, 1.25), z = Math.sin(a) * rand(0.5, 1.25);
    g.add(mesh);
    sparkles.push({ mesh, x, z, t: Math.random(), sp: rand(0.25, 0.5), ph: rand(0, TAU), s: rand(0.045, 0.085) });
  }
  return { group: g, rays, sun: sunG, light, sparkles, x: gx, z: gz, baseY: top };
}

/* ---------------------------------------------------------------------
   Cloud
   --------------------------------------------------------------------- */
const cloudBlobs = [
  [0, 0.05, 0, 1.05], [-0.92, -0.02, 0.1, 0.8], [0.95, 0.0, 0.05, 0.84], [-0.45, 0.42, 0.12, 0.72],
  [0.42, 0.46, -0.02, 0.76], [0.05, -0.3, 0.22, 0.72], [-1.5, -0.16, 0.02, 0.5], [1.55, -0.18, 0.0, 0.54],
  [0.28, 0.05, 0.62, 0.66], [-0.42, 0.08, -0.5, 0.68],
];
function makeBlobGeo(seed) {
  const geo = new T.IcosahedronGeometry(1, 1);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = Math.sin(x * 4.1 + seed * 1.7) * Math.cos(y * 3.7 + seed * 2.3) + Math.sin(z * 4.9 + seed * 0.9) * 0.8;
    const s = 1 + 0.135 * (n / 1.8);
    p.setXYZ(i, x * s, y * s, z * s);
  }
  geo.computeVertexNormals();
  return geo;
}
function buildCloud() {
  const g = new T.Group();
  const mat = M.cloud;
  cloudBlobs.forEach((b, i) => {
    const m = new T.Mesh(makeBlobGeo(i + 1), mat);
    m.position.set(b[0], b[1], b[2]);
    m.scale.set(b[3], b[3] * 0.86, b[3]);
    m.castShadow = true;
    g.add(m);
  });
  scene.add(g);
  return { group: g, mat };
}

/* ---------------------------------------------------------------------
   Character (the suit guy)
   --------------------------------------------------------------------- */
const CH = {};
const DOWN = new T.Vector3(0, -1, 0);
const L1_ARM = 0.38, L2_ARM = 0.42;

function buildCharacter() {
  const root = new T.Group();
  const body = new T.Group(); root.add(body);
  const hips = new T.Group(); hips.position.y = 0.98; body.add(hips);
  const torso = new T.Group(); hips.add(torso);

  // --- jacket / torso
  const chest = new T.Mesh(new T.CylinderGeometry(0.40, 0.245, 0.70, 16, 1), M.suit);
  chest.scale.set(1, 1, 0.64); chest.position.y = 0.35; chest.castShadow = true; torso.add(chest);
  const yoke = new T.Mesh(new T.SphereGeometry(0.22, 16, 10), M.suit);
  yoke.scale.set(1.86, 0.62, 0.62); yoke.position.set(0, 0.655, 0); yoke.castShadow = true; torso.add(yoke);
  for (const sx of [-1, 1]) {
    const s = new T.Mesh(new T.SphereGeometry(0.118, 12, 10), M.suit);
    s.position.set(sx * 0.35, 0.64, 0); s.castShadow = true; torso.add(s);
  }
  // waist / jacket hem
  const hem = new T.Mesh(new T.CylinderGeometry(0.25, 0.26, 0.14, 14), M.suit);
  hem.scale.set(1, 1, 0.66); hem.position.y = -0.03; hem.castShadow = true; torso.add(hem);

  // shirt V + tie
  const vShape = new T.Shape();
  vShape.moveTo(-0.115, 0); vShape.lineTo(0.115, 0); vShape.lineTo(0, -0.31); vShape.closePath();
  const vMesh = new T.Mesh(new T.ShapeGeometry(vShape), M.shirt);
  vMesh.position.set(0, 0.69, 0.256); vMesh.rotation.x = 0.15; torso.add(vMesh);
  const tieShape = new T.Shape();
  tieShape.moveTo(-0.046, 0); tieShape.lineTo(0.046, 0); tieShape.lineTo(0.022, -0.06); tieShape.lineTo(0.042, -0.25); tieShape.lineTo(0, -0.315); tieShape.lineTo(-0.042, -0.25); tieShape.lineTo(-0.022, -0.06); tieShape.closePath();
  const tie = new T.Mesh(new T.ShapeGeometry(tieShape), M.tie);
  tie.position.set(0, 0.672, 0.262); tie.rotation.x = 0.15; torso.add(tie);

  // --- neck & head
  const neck = new T.Mesh(new T.CylinderGeometry(0.072, 0.085, 0.16, 10), M.skin);
  neck.position.y = 0.725; torso.add(neck);
  const head = new T.Group(); head.position.y = 0.94; torso.add(head);
  const skull = new T.Mesh(new T.SphereGeometry(0.185, 22, 16), M.skin);
  skull.scale.set(0.94, 1.08, 0.98); skull.castShadow = true; head.add(skull);
  const hairBack = new T.Mesh(new T.SphereGeometry(0.19, 18, 12), M.hair);
  hairBack.scale.set(0.96, 0.96, 0.88); hairBack.position.set(0, 0.012, -0.045); head.add(hairBack);
  const hairTop = new T.Mesh(new T.SphereGeometry(0.2, 20, 14, 0, TAU, 0, Math.PI * 0.5), M.hair);
  hairTop.scale.set(0.96, 1.04, 1.0); hairTop.position.set(0, 0.022, 0.012); hairTop.rotation.x = 0.24; head.add(hairTop);
  // glasses
  for (const sx of [-1, 1]) {
    const rim = new T.Mesh(new T.TorusGeometry(0.058, 0.014, 8, 20), M.glass);
    rim.position.set(sx * 0.079, 0.008, 0.176); head.add(rim);
    const eye = new T.Mesh(new T.SphereGeometry(0.021, 8, 8), M.eye);
    eye.position.set(sx * 0.079, 0.008, 0.164); head.add(eye);
  }
  const bridge = new T.Mesh(new T.BoxGeometry(0.052, 0.02, 0.02), M.glass);
  bridge.position.set(0, 0.016, 0.186); head.add(bridge);
  const nose = new T.Mesh(new T.SphereGeometry(0.034, 10, 8), M.skin);
  nose.scale.set(0.9, 1.1, 1.15); nose.position.set(0, -0.035, 0.188); head.add(nose);
  for (const sx of [-1, 1]) {
    const ear = new T.Mesh(new T.SphereGeometry(0.042, 8, 8), M.skin);
    ear.scale.set(0.55, 1, 0.8); ear.position.set(sx * 0.176, 0.0, 0.0); head.add(ear);
  }
  const mouth = new T.Mesh(new T.BoxGeometry(0.07, 0.016, 0.02), M.tie);
  mouth.position.set(0, -0.105, 0.162); head.add(mouth);

  // --- arms (capsules, rigged for IK / FK)
  function makeArm(side) {
    const shoulder = new T.Group();
    shoulder.position.set(side * 0.43, 0.62, 0);
    torso.add(shoulder);
    const upper = new T.Mesh(new T.CapsuleGeometry(0.088, 0.27, 4, 12), M.suit);
    upper.position.y = -0.2; upper.castShadow = true; shoulder.add(upper);
    const elbow = new T.Group(); elbow.position.y = -L1_ARM; shoulder.add(elbow);
    const fore = new T.Mesh(new T.CapsuleGeometry(0.078, 0.29, 4, 12), M.suit);
    fore.position.y = -0.2; fore.castShadow = true; elbow.add(fore);
    const hand = new T.Mesh(new T.SphereGeometry(0.088, 12, 10), M.skin);
    hand.position.y = -0.42; hand.scale.set(0.95, 1.05, 1.0); hand.castShadow = true; elbow.add(hand);
    const tip = new T.Object3D(); tip.position.y = -0.43; elbow.add(tip);
    return { shoulder, elbow, hand, tip };
  }
  CH.armR = makeArm(-1);
  CH.armL = makeArm(1);

  // --- legs
  function makeLeg(side) {
    const hip = new T.Group(); hip.position.set(side * 0.155, 0.96, 0); body.add(hip);
    const thigh = new T.Mesh(new T.CapsuleGeometry(0.105, 0.25, 4, 12), M.suit);
    thigh.position.y = -0.22; thigh.castShadow = true; hip.add(thigh);
    const knee = new T.Group(); knee.position.y = -0.44; hip.add(knee);
    const shin = new T.Mesh(new T.CapsuleGeometry(0.09, 0.25, 4, 12), M.suit);
    shin.position.y = -0.2; shin.castShadow = true; knee.add(shin);
    const shoe = new T.Mesh(new T.SphereGeometry(0.12, 14, 10), M.suit);
    shoe.scale.set(0.92, 0.6, 1.55); shoe.position.set(0, -0.43, 0.06); shoe.castShadow = true; knee.add(shoe);
    return { hip, knee };
  }
  CH.legR = makeLeg(-1);
  CH.legL = makeLeg(1);

  CH.root = root; CH.body = body; CH.hips = hips; CH.torso = torso; CH.head = head;
  scene.add(root);
}

/* ---------------------------------------------------------------------
   Plant (aloe-ish rosette in a terracotta pot)
   --------------------------------------------------------------------- */
function makeLeafGeo(len, wid, bend) {
  const seg = 7;
  const pos = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const ang = bend * t;
    const y = len * t * Math.cos(ang * 0.72);
    const z = len * t * Math.sin(ang * 0.72) * 0.92;
    const ny = -Math.sin(ang * 0.72), nz = Math.cos(ang * 0.72);
    const w = wid * Math.sin(Math.PI * Math.pow(clamp(t, 0, 1), 0.72)) * (1 - 0.16 * t) + 0.004;
    const lift = 0.055 * (w / (wid + 1e-5));
    pos.push(-w, y, z);
    pos.push(0, y + ny * lift, z + nz * lift);
    pos.push(w, y, z);
  }
  for (let i = 0; i < seg; i++) {
    const a = i * 3, b = (i + 1) * 3;
    idx.push(a, a + 1, b, a + 1, b + 1, b, a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const PLANT = { leaves: [] };
const LEAF_DRY = new T.Color(0x3f8f36), LEAF_WET = new T.Color(0x1c5a3f);
const POT_DRY = new T.Color(0xc9663c), POT_WET = new T.Color(0x8d452c);
const RIM_DRY = new T.Color(0xd97a4a), RIM_WET = new T.Color(0x9a5233);
const SOIL_DRY = new T.Color(0x46291a), SOIL_WET = new T.Color(0x24140c);
function buildPlant() {
  const g = new T.Group();
  g.rotation.order = 'YXZ';
  const potMat = M.pot.clone(), rimMat = M.potRim.clone(), soilMat = M.soil.clone(), leafMat = M.leaf.clone();
  const pot = new T.Mesh(new T.CylinderGeometry(0.245, 0.165, 0.34, 16), potMat);
  pot.position.y = 0.17; pot.castShadow = true; g.add(pot);
  const rim = new T.Mesh(new T.CylinderGeometry(0.275, 0.255, 0.085, 16), rimMat);
  rim.position.y = 0.375; rim.castShadow = true; g.add(rim);
  const soil = new T.Mesh(new T.CylinderGeometry(0.226, 0.226, 0.02, 16), soilMat);
  soil.position.y = 0.412; g.add(soil);
  const N = 10;
  for (let i = 0; i < N; i++) {
    const ring = i % 3;
    const len = [0.5, 0.72, 0.9][ring] * (i < 3 ? 1.04 : 1);
    const wid = [0.125, 0.158, 0.17][ring];
    const bend = [0.5, 0.8, 1.08][ring];
    const tilt = [0.22, 0.52, 0.86][ring];
    const pivot = new T.Group();
    pivot.position.y = 0.4;
    pivot.rotation.y = i * 2.39996 + ring * 0.55;
    const mesh = new T.Mesh(makeLeafGeo(len, wid, bend), leafMat);
    mesh.rotation.x = tilt;
    mesh.castShadow = true;
    pivot.add(mesh);
    g.add(pivot);
    PLANT.leaves.push({ pivot, mesh, tilt, ring, seed: i * 1.37 });
  }
  g.scale.setScalar(1.2);
  scene.add(g);
  PLANT.group = g; PLANT.potMat = potMat; PLANT.rimMat = rimMat; PLANT.soilMat = soilMat; PLANT.leafMat = leafMat;
}

/* ---------------------------------------------------------------------
   The cat (bonus mode: CAT BURGLAR). A low-poly tabby with a rig: the body
   pivots at the hind hips so it can rear up on its back legs and swipe.
   --------------------------------------------------------------------- */
const BITE_ORDER = [2, 5, 8, 1, 4, 7, 0, 3, 6, 9]; // which leaf each bite takes
function buildCat() {
  const root = new T.Group();
  root.visible = false;
  const mat = {
    fur: new T.MeshStandardMaterial({ color: 0xf0a04a, roughness: 0.86 }),
    stripe: new T.MeshStandardMaterial({ color: 0xd4762c, roughness: 0.86 }),
    cream: new T.MeshStandardMaterial({ color: 0xfff0d8, roughness: 0.9 }),
    pink: new T.MeshStandardMaterial({ color: 0xf29aa0, roughness: 0.8 }),
    iris: new T.MeshStandardMaterial({ color: 0xd8e36a, roughness: 0.4, emissive: 0x5a6a10, emissiveIntensity: 0.25 }),
    dark: new T.MeshStandardMaterial({ color: 0x2c1f18, roughness: 0.3 }),
    white: new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }),
    mouth: new T.MeshStandardMaterial({ color: 0x7c2f33, roughness: 0.7 }),
  };
  const body = new T.Group();
  body.position.set(0, 0.58, -0.38); // pivot at the hind hips
  root.add(body);

  // torso (capsule along +z) with a cream belly and tabby rings over the back
  const torso = new T.Mesh(new T.CapsuleGeometry(0.25, 0.60, 6, 16), mat.fur);
  torso.rotation.x = Math.PI / 2; torso.position.set(0, 0, 0.46); body.add(torso);
  const belly = new T.Mesh(new T.SphereGeometry(0.21, 14, 10), mat.cream);
  belly.scale.set(0.92, 0.62, 1.42); belly.position.set(0, -0.115, 0.44); body.add(belly);
  const arc = Math.PI * 0.78;
  for (const z of [0.14, 0.32, 0.50, 0.68]) {
    const ring = new T.Mesh(new T.TorusGeometry(0.256, 0.03, 6, 14, arc), mat.stripe);
    ring.position.set(0, 0.006, z); ring.rotation.z = Math.PI / 2 - arc / 2; body.add(ring);
  }
  const chest = new T.Mesh(new T.SphereGeometry(0.19, 14, 10), mat.cream);
  chest.scale.set(1.0, 1.0, 0.72); chest.position.set(0, -0.075, 0.86); body.add(chest);

  // head
  const head = new T.Group(); head.position.set(0, 0.20, 0.94); body.add(head);
  const skull = new T.Mesh(new T.SphereGeometry(0.235, 20, 14), mat.fur);
  skull.scale.set(1.06, 0.96, 1.0); head.add(skull);
  for (const sx of [-0.075, 0, 0.075]) {
    const st = new T.Mesh(new T.BoxGeometry(0.03, 0.02, 0.12), mat.stripe);
    st.position.set(sx, 0.206, 0.03); st.rotation.x = -0.32; head.add(st);
  }
  const muzzle = new T.Mesh(new T.SphereGeometry(0.125, 14, 10), mat.cream);
  muzzle.scale.set(1.3, 0.82, 0.86); muzzle.position.set(0, -0.062, 0.175); head.add(muzzle);
  const nose = new T.Mesh(new T.SphereGeometry(0.032, 10, 8), mat.pink);
  nose.scale.set(1.15, 0.8, 0.8); nose.position.set(0, -0.015, 0.295); head.add(nose);
  const mouth = new T.Mesh(new T.SphereGeometry(0.062, 10, 8), mat.mouth);
  mouth.scale.set(1.15, 0.15, 0.6); mouth.position.set(0, -0.118, 0.245); head.add(mouth);
  const chin = new T.Mesh(new T.SphereGeometry(0.055, 10, 8), mat.cream);
  chin.scale.set(1.3, 0.7, 0.8); chin.position.set(0, -0.152, 0.205); head.add(chin);
  // eyes
  CAT.eyes.length = 0;
  for (const sx of [-1, 1]) {
    const eg = new T.Group(); eg.position.set(sx * 0.105, 0.055, 0.185); eg.rotation.y = sx * 0.18; head.add(eg);
    const iris = new T.Mesh(new T.SphereGeometry(0.055, 12, 10), mat.iris); iris.scale.set(0.82, 1.0, 0.55); eg.add(iris);
    const pupil = new T.Mesh(new T.SphereGeometry(0.03, 10, 8), mat.dark); pupil.scale.set(0.5, 1.15, 0.45); pupil.position.z = 0.038; eg.add(pupil);
    const glint = new T.Mesh(new T.SphereGeometry(0.011, 6, 6), mat.white); glint.position.set(sx * -0.014, 0.018, 0.052); eg.add(glint);
    CAT.eyes.push(eg);
  }
  // ears
  CAT.ears.length = 0;
  for (const sx of [-1, 1]) {
    const ear = new T.Group(); ear.position.set(sx * 0.15, 0.19, -0.02); ear.rotation.z = -sx * 0.28; ear.rotation.x = -0.1; head.add(ear);
    const cone = new T.Mesh(new T.ConeGeometry(0.10, 0.2, 4), mat.fur); cone.position.y = 0.09; cone.rotation.y = Math.PI / 4; ear.add(cone);
    const inner = new T.Mesh(new T.ConeGeometry(0.062, 0.13, 4), mat.pink); inner.position.set(0, 0.065, 0.03); inner.rotation.y = Math.PI / 4; ear.add(inner);
    CAT.ears.push(ear);
  }
  // whiskers
  for (const sx of [-1, 1]) for (let w = 0; w < 3; w++) {
    const wh = new T.Mesh(new T.BoxGeometry(0.22, 0.008, 0.008), mat.white);
    wh.position.set(sx * 0.205, -0.055 - w * 0.022, 0.2); wh.rotation.z = sx * (-0.1 + w * 0.16); wh.rotation.y = sx * -0.25; head.add(wh);
  }
  // legs: one pivot per leg; front legs reach up when the cat rears
  function makeLeg(sx, z, r, withHaunch) {
    const g = new T.Group(); g.position.set(sx, -0.02, z); body.add(g);
    const L = withHaunch ? 0.30 : 0.34;
    const leg = new T.Mesh(new T.CapsuleGeometry(r, L, 4, 10), mat.fur);
    leg.position.y = -(0.53 - L / 2 - r); g.add(leg);
    const paw = new T.Mesh(new T.SphereGeometry(0.088, 12, 10), mat.cream);
    paw.scale.set(0.95, 0.72, 1.2); paw.position.set(0, -0.495, 0.035); g.add(paw);
    if (withHaunch) { const h = new T.Mesh(new T.SphereGeometry(0.16, 12, 10), mat.fur); h.scale.set(0.62, 0.9, 1.0); h.position.set(0, 0.05, 0.02); g.add(h); }
    g.userData.sx = sx;
    return g;
  }
  CAT.fLegs.length = 0; CAT.hLegs.length = 0;
  CAT.fLegs.push(makeLeg(-0.15, 0.62, 0.07, false), makeLeg(0.15, 0.62, 0.07, false));
  CAT.hLegs.push(makeLeg(-0.17, 0.0, 0.08, true), makeLeg(0.17, 0.0, 0.08, true));

  // tail: a curly tube attached to the rump, high over the back
  const tail = new T.Group(); tail.position.set(0, 0.12, -0.06); body.add(tail);
  const pts = [[0, 0, 0], [0, 0.10, -0.20], [0, 0.34, -0.35], [0, 0.62, -0.38], [0, 0.86, -0.25], [0, 0.98, -0.06]].map(p => new T.Vector3(p[0] * 0.9, p[1] * 0.9, p[2] * 0.9));
  const curve = new T.CatmullRomCurve3(pts);
  const tube = new T.Mesh(new T.TubeGeometry(curve, 24, 0.058, 8, false), mat.fur); tail.add(tube);
  const tip = new T.Mesh(new T.SphereGeometry(0.075, 10, 8), mat.cream); tip.position.copy(pts[pts.length - 1]); tail.add(tip);
  const tailBand = new T.Mesh(new T.TorusGeometry(0.062, 0.024, 6, 12), mat.stripe); tailBand.position.copy(pts[3]); tailBand.rotation.x = Math.PI / 2 - 0.35; tail.add(tailBand);

  // "!" tell that pops over the cat during its wind-up
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
  const g2 = cv.getContext('2d');
  g2.font = '900 104px "Fredoka", "Arial Rounded MT Bold", Arial, sans-serif';
  g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.lineJoin = 'round';
  g2.lineWidth = 16; g2.strokeStyle = '#3a1c08'; g2.strokeText('!', 64, 68);
  g2.fillStyle = '#ffd23f'; g2.fillText('!', 64, 68);
  const mark = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(cv), transparent: true, depthTest: false, depthWrite: false, opacity: 0 }));
  mark.scale.set(0.58, 0.58, 1); mark.position.set(0, 1.4, 0.04); mark.renderOrder = 30; mark.visible = false;
  root.add(mark);

  root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  CAT.root = root; CAT.body = body; CAT.head = head; CAT.tail = tail; CAT.mouth = mouth; CAT.chin = chin; CAT.mark = mark; CAT.mats = mat;
  scene.add(root);
}

/* ---------------------------------------------------------------------
   Raindrops, splash bits, ripple rings
   --------------------------------------------------------------------- */
function makeDropGeo() {
  const pts = [[0.0, -0.54], [0.12, -0.52], [0.23, -0.46], [0.31, -0.35], [0.355, -0.2], [0.35, -0.05], [0.30, 0.10], [0.22, 0.25], [0.13, 0.40], [0.055, 0.54], [0.0, 0.64]];
  return new T.LatheGeometry(pts.map(p => new T.Vector2(p[0], p[1])), 20);
}
const DROP_MAX = 64;
const drops = [];
const dropGeo = makeDropGeo();
for (let i = 0; i < DROP_MAX; i++) {
  const mesh = new T.Mesh(dropGeo, M.drop);
  mesh.visible = false; mesh.castShadow = false;
  scene.add(mesh);
  drops.push({ mesh, active: false, harmless: false, storm: false, vx: 0, vy: 0, vz: 0, age: 0, spin: 0, grav: 20, r: 0.26, dmg: 0 });
}
let dropCursor = 0;
function getDrop() {
  for (let i = 0; i < DROP_MAX; i++) {
    const d = drops[(dropCursor + i) % DROP_MAX];
    if (!d.active) { dropCursor = (dropCursor + i + 1) % DROP_MAX; return d; }
  }
  dropCursor = (dropCursor + 1) % DROP_MAX;
  return drops[(dropCursor + DROP_MAX - 1) % DROP_MAX];
}
function deactivateDrop(d) { d.active = false; d.mesh.visible = false; }

// splash bits
const BITS_MAX = 140;
const bits = [];
const bitGeo = new T.SphereGeometry(1, 8, 6);
for (let i = 0; i < BITS_MAX; i++) {
  const mesh = new T.Mesh(bitGeo, M.bit);
  mesh.visible = false;
  scene.add(mesh);
  bits.push({ mesh, active: false, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 1, grav: 20 });
}
let bitCursor = 0;
const SPARK_MATS = [M.sparkGold, M.sparkGreen, M.sparkCream];
function spawnBit(x, y, z, vx, vy, vz, life, size, grav, mat) {
  const b = bits[bitCursor]; bitCursor = (bitCursor + 1) % BITS_MAX;
  b.active = true; b.life = 0; b.max = life; b.size = size; b.grav = grav;
  b.vx = vx; b.vy = vy; b.vz = vz;
  b.mesh.material = mat || M.bit;
  b.mesh.position.set(x, y, z);
  b.mesh.scale.setScalar(size);
  b.mesh.visible = true;
}
function splash(pos, count = 6, power = 1, ring = true) {
  for (let i = 0; i < count; i++) {
    spawnBit(pos.x + rand(-0.12, 0.12), pos.y + 0.05, pos.z + rand(-0.12, 0.12),
      rand(-1, 1) * 1.9 * power, rand(1.6, 3.5) * power, rand(-1, 1) * 1.9 * power,
      rand(0.28, 0.52), rand(0.035, 0.075), 19, M.bit);
  }
  if (ring) spawnRing(pos.x, pos.y, pos.z);
}
const rings = [];
const ringGeo = new T.RingGeometry(0.42, 0.6, 26);
for (let i = 0; i < 16; i++) {
  const mat = new T.MeshBasicMaterial({ color: 0xe4f3ff, transparent: true, opacity: 0, depthWrite: false });
  const mesh = new T.Mesh(ringGeo, mat);
  mesh.rotation.x = -Math.PI / 2; mesh.visible = false;
  scene.add(mesh);
  rings.push({ mesh, mat, active: false, life: 0, max: 0.5 });
}
let ringCursor = 0;
function spawnRing(x, y, z) {
  const r = rings[ringCursor]; ringCursor = (ringCursor + 1) % rings.length;
  r.active = true; r.life = 0; r.max = rand(0.38, 0.55);
  r.mesh.position.set(x, y + 0.035, z);
  r.mesh.scale.setScalar(0.35);
  r.mesh.visible = true;
}
// impact marker for the bonus dive mode: a ring on the mesa around the plant.
// It tightens as the big drop falls so you can read when to dive.
const stormRingMat = new T.MeshBasicMaterial({ color: 0xe6f6ff, transparent: true, opacity: 0, depthWrite: false });
const stormRing = new T.Mesh(new T.RingGeometry(1.05, 1.26, 44), stormRingMat);
stormRing.rotation.x = -Math.PI / 2; stormRing.visible = false;
scene.add(stormRing);
// planter disc under the pot in dive mode (so the pot does not look glued to bare rock)
const planter = new T.Mesh(new T.CylinderGeometry(0.72, 0.8, 0.09, 28), stdMat(0xc97a44));
planter.position.y = 0.045; planter.receiveShadow = true; planter.castShadow = true; planter.visible = false;
scene.add(planter);
// little dust puffs when a dive starts / ends
function diveDust(x, y, z, n = 6) {
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU + rand(-0.3, 0.3), sp = rand(0.6, 1.5);
    spawnBit(x + Math.cos(a) * 0.22, y + 0.05, z + Math.sin(a) * 0.22,
      Math.cos(a) * sp, rand(0.3, 0.9), Math.sin(a) * sp, rand(0.25, 0.45), rand(0.04, 0.075), 2.5, M.sparkCream);
  }
}
function burstSparkle(x, y, z, n) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), el = rand(0.1, 1.2), sp = rand(1.5, 5.2);
    spawnBit(x + rand(-0.3, 0.3), y + rand(-0.2, 0.5), z + rand(-0.3, 0.3),
      Math.cos(a) * Math.cos(el) * sp, Math.sin(el) * sp + 1.0, Math.sin(a) * Math.cos(el) * sp,
      rand(0.7, 1.4), rand(0.05, 0.11), 7, SPARK_MATS[randInt(0, 2)]);
  }
}
function updateFx(dt) {
  for (const b of bits) {
    if (!b.active) continue;
    b.life += dt;
    if (b.life >= b.max) { b.active = false; b.mesh.visible = false; continue; }
    b.vy -= b.grav * dt;
    const p = b.mesh.position;
    p.x += b.vx * dt; p.y += b.vy * dt; p.z += b.vz * dt;
    const k = 1 - b.life / b.max;
    b.mesh.scale.setScalar(b.size * (0.35 + 0.65 * k));
  }
  for (const r of rings) {
    if (!r.active) continue;
    r.life += dt;
    if (r.life >= r.max) { r.active = false; r.mesh.visible = false; continue; }
    const k = r.life / r.max;
    r.mesh.scale.setScalar(0.35 + k * 1.35);
    r.mat.opacity = (1 - k) * 0.72;
  }
}
function resetFxPools() {
  for (const d of drops) deactivateDrop(d);
  for (const b of bits) { b.active = false; b.mesh.visible = false; }
  for (const r of rings) { r.active = false; r.mesh.visible = false; }
}

/* ---------------------------------------------------------------------
   Background scenery
   --------------------------------------------------------------------- */
const bgBlobGeo = new T.IcosahedronGeometry(1, 1);
const bgConeGeo = new T.ConeGeometry(1, 1, 5);
const BG_CANOPY_PAL = [0x4f9a52, 0x63ab55, 0x3f8a55, 0x74b95c];
function buildBackground(seed, platforms, th) {
  const theme = th || BIOMES.dunes, tb = theme.bg;
  const g = new T.Group();
  const rnd = mulberry32(seed);
  const addPillar = (x, z, r, top, bandH, bands, rnd2) => {
    const grp = new T.Group(); grp.position.set(x, top, z);
    let rr = r;
    for (let i = 0; i < bands; i++) {
      const glow = tb.glowAt && tb.glowAt.indexOf(i) >= 0;
      const c = tb.pal[Math.floor(rnd2() * tb.pal.length)];
      const m = new T.Mesh(pillarGeo, glow ? glowMat(tb.glowColor, tb.glowColor, tb.glowInt) : stdMat(c));
      m.scale.set(rr, bandH, rr);
      m.position.y = -0.05 - bandH / 2 - i * bandH;
      grp.add(m);
      if (i === 0) {
        const cap = new T.Mesh(pillarGeo, stdMat(tb.cap));
        cap.scale.set(rr * 1.02, 0.22, rr * 1.02); cap.position.y = -0.11; grp.add(cap);
        const bev = new T.Mesh(pillarGeo, tb.bevGlow ? glowMat(tb.bev, tb.bev, 0.9) : stdMat(tb.bev));
        bev.scale.set(rr * 0.93, 0.12, rr * 0.93); bev.position.y = 0.06; grp.add(bev);
        // biome signature topper for the distant scenery
        if (tb.feature === 'canopy') {
          const nb = 2 + Math.floor(rnd2() * 2);
          for (let k = 0; k < nb; k++) {
            const a = rnd2() * TAU, d = k === 0 ? 0 : rr * (0.5 + rnd2() * 0.5);
            const cs = rr * (k === 0 ? 1.5 : 0.95 + rnd2() * 0.35);
            const b = new T.Mesh(bgBlobGeo, stdMat(BG_CANOPY_PAL[Math.floor(rnd2() * BG_CANOPY_PAL.length)]));
            b.scale.set(cs, cs * 0.52, cs);
            b.position.set(Math.cos(a) * d, 0.28 + rnd2() * 0.25, Math.sin(a) * d);
            b.rotation.y = rnd2() * TAU;
            grp.add(b);
          }
        } else if (tb.feature === 'snowcap') {
          const b = new T.Mesh(bgBlobGeo, stdMat(0xf6fbff, 0.85));
          b.scale.set(rr * 1.05, rr * 0.42, rr * 1.05);
          b.position.y = 0.1; grp.add(b);
        } else if (tb.feature === 'crystal') {
          const nc = 2 + Math.floor(rnd2() * 2);
          for (let k = 0; k < nc; k++) {
            const a = rnd2() * TAU, d = k === 0 ? 0 : rr * (0.3 + rnd2() * 0.4);
            const h = rr * (k === 0 ? 1.6 + rnd2() * 0.7 : 0.8 + rnd2() * 0.6);
            const w = rr * 0.26 * (k === 0 ? 1 : 0.8);
            const cr = new T.Mesh(bgConeGeo, glowMat(k % 2 ? 0xff8ad8 : 0x6ff2e2, k % 2 ? 0xff6ac8 : 0x4fe8d8, 0.7));
            cr.scale.set(w, h, w);
            cr.position.set(Math.cos(a) * d, h * 0.5 + 0.05, Math.sin(a) * d);
            cr.rotation.z = (rnd2() - 0.5) * 0.25; cr.rotation.x = (rnd2() - 0.5) * 0.25;
            grp.add(cr);
          }
        }
      }
      rr *= 1 - (i < 2 ? 0.015 : 0.045) * (0.4 + rnd2());
      if (i > 0 && rnd2() < 0.28) rr *= 0.9;
    }
    g.add(grp);
  };
  // keep the flying corridor above the mesa chain clear, however long the level is
  let minZ = 0, maxZ = 0;
  for (const p of platforms) { minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
  const corrNear = maxZ + 24, corrFar = minZ - 8;
  const zMid = (minZ + maxZ) / 2;
  // mid-distance pillars around the play corridor
  let placed = 0, guard = 0;
  while (placed < 46 && guard++ < 600) {
    const a = rnd() * TAU, d = 16 + Math.sqrt(rnd()) * 44;
    const x = Math.cos(a) * d, z = Math.sin(a) * d - 13 + (zMid + 13);
    if (Math.abs(x) < 12.5 && z > corrFar && z < corrNear) continue;
    let bad = false;
    for (const p of platforms) { if (Math.hypot(x - p.x, z - p.z) < p.r + 5.2) { bad = true; break; } }
    if (bad) continue;
    const r = 1.05 + rnd() * 2.1;
    const top = -7.5 + rnd() * 8.5;
    addPillar(x, z, r, top, 4.2 + rnd() * 1.6, 4, rnd);
    placed++;
  }
  // far tall buttes / spires
  placed = 0; guard = 0;
  while (placed < 22 && guard++ < 600) {
    const a = rnd() * TAU, d = 40 + Math.sqrt(rnd()) * 70;
    const x = Math.cos(a) * d, z = Math.sin(a) * d - 18 + (zMid + 18);
    if (Math.abs(x) < 13 && z > corrFar - 6 && z < corrNear + 4) continue;
    const r = 2.6 + rnd() * 3.6;
    const top = -5 + rnd() * 11;
    addPillar(x, z, r, top, 6 + rnd() * 3, 4, rnd);
    placed++;
  }
  return g;
}

/* ---------------------------------------------------------------------
   Biome weather — drifting snow / fireflies / embers / star motes
   --------------------------------------------------------------------- */
const AMB_CFG = {
  snow:    { count: 150, color: 0xffffff, size: 0.17, opacity: 0.9, fall: -1.35, drift: 0.25, sway: 0.55, additive: false, yLo: -2.5, yHi: 10.5 },
  firefly: { count: 70, color: 0xffe680, size: 0.2, opacity: 0.95, rise: 0.22, drift: 0.22, sway: 0.65, additive: true, yLo: -0.4, yHi: 4.6 },
  ember:   { count: 110, color: 0xff9a4a, size: 0.15, opacity: 0.95, rise: 0.95, drift: 0.35, sway: 0.6, additive: true, yLo: -1.5, yHi: 9.5 },
  star:    { count: 120, color: 0xd8f6ff, size: 0.16, opacity: 0.9, rise: 0.32, drift: 0.3, sway: 0.5, additive: true, yLo: 0.0, yHi: 11.0 },
};
const ambFx = { pts: null, mat: null, geo: null, type: null, data: [], cfg: null, tex: null };
function makeMoteTexture() {
  const cv = document.createElement('canvas'); cv.width = 32; cv.height = 32;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.4, 'rgba(255,255,255,0.85)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
  const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace;
  return tex;
}
function setAmbient(type) {
  if (ambFx.type === type) return;
  ambFx.type = type;
  const cfg = type ? AMB_CFG[type] : null;
  ambFx.cfg = cfg || null;
  if (!cfg) { if (ambFx.pts) ambFx.pts.visible = false; return; }
  if (!ambFx.tex) ambFx.tex = makeMoteTexture();
  if (!ambFx.pts) {
    ambFx.geo = new T.BufferGeometry();
    ambFx.mat = new T.PointsMaterial({ size: 0.16, map: ambFx.tex, transparent: true, depthWrite: false, sizeAttenuation: true });
    ambFx.pts = new T.Points(ambFx.geo, ambFx.mat);
    ambFx.pts.frustumCulled = false;
    scene.add(ambFx.pts);
  }
  const n = cfg.count, arr = new Float32Array(n * 3);
  ambFx.data = [];
  const m = ambFx.mat;
  m.color.setHex(cfg.color); m.size = cfg.size; m.opacity = cfg.opacity;
  m.blending = cfg.additive ? T.AdditiveBlending : T.NormalBlending;
  m.needsUpdate = true;
  for (let i = 0; i < n; i++) {
    arr[i * 3] = P.pos.x + rand(-14, 14);
    arr[i * 3 + 1] = P.pos.y + rand(cfg.yLo, cfg.yHi);
    arr[i * 3 + 2] = P.pos.z + rand(-14, 14);
    ambFx.data.push({ ph: rand(0, TAU), sp: rand(0.6, 1.35), sw: rand(0.6, 1.4) });
  }
  ambFx.geo.setAttribute('position', new T.BufferAttribute(arr, 3));
  ambFx.geo.setDrawRange(0, n);
  ambFx.geo.attributes.position.needsUpdate = true;
  ambFx.pts.visible = true;
}
function updateAmbient(dt) {
  const fx = ambFx, cfg = fx.cfg;
  if (!cfg || !fx.pts || !fx.pts.visible) return;
  const pos = fx.geo.attributes.position, arr = pos.array, t = G.clock, d = fx.data;
  const vy = (cfg.rise || 0) + (cfg.fall || 0);
  for (let i = 0; i < d.length; i++) {
    const q = d[i], k = i * 3;
    arr[k] += (Math.sin(t * 0.6 + q.ph) * cfg.sway * q.sw + cfg.drift * q.sp) * dt;
    arr[k + 1] += vy * q.sp * dt + Math.sin(t * 1.3 + q.ph * 1.7) * 0.12 * dt;
    arr[k + 2] += Math.cos(t * 0.5 + q.ph * 1.3) * cfg.sway * q.sw * dt;
    if (arr[k] - P.pos.x > 14) arr[k] -= 28; else if (arr[k] - P.pos.x < -14) arr[k] += 28;
    if (arr[k + 2] - P.pos.z > 14) arr[k + 2] -= 28; else if (arr[k + 2] - P.pos.z < -14) arr[k + 2] += 28;
    if (arr[k + 1] > P.pos.y + cfg.yHi + 1) arr[k + 1] = P.pos.y + cfg.yLo;
    else if (arr[k + 1] < P.pos.y + cfg.yLo - 1) arr[k + 1] = P.pos.y + cfg.yHi;
  }
  pos.needsUpdate = true;
}
// re-skin sky, fog, lights, shelter fabric and weather for a biome
function applyBiome(key) {
  const th = BIOMES[key] || BIOMES.dunes;
  curBiome = th;
  skyMat.uniforms.cTop.value.setHex(th.sky.top);
  skyMat.uniforms.cMid.value.setHex(th.sky.mid);
  skyMat.uniforms.cHor.value.setHex(th.sky.hor);
  skyMat.uniforms.cLow.value.setHex(th.sky.low);
  scene.fog.color.setHex(th.fog); scene.fog.near = th.fogNear; scene.fog.far = th.fogFar;
  hemi.color.setHex(th.hemi.sky); hemi.groundColor.setHex(th.hemi.ground); hemi.intensity = th.hemi.intensity;
  amb.color.setHex(th.amb.color); amb.intensity = th.amb.intensity;
  sun.color.setHex(th.sun.color); sun.intensity = th.sun.intensity;
  stripeMat.map = stripeTexture(th);
  document.documentElement.style.setProperty('--biome', th.accent);
  document.documentElement.style.setProperty('--biome2', th.accent2);
  setAmbient(th.amb3d);
  return th;
}

/* ---------------------------------------------------------------------
   Game state
   --------------------------------------------------------------------- */
const IS_TOUCH = (() => { try { return window.matchMedia('(pointer: coarse)').matches; } catch (e) { return false; } })();
const SAVE_KEY = 'keep-it-dry-save-v1';
const G = {
  state: 'title', // title | intro | playing | paused | won | lost
  prevState: 'playing',
  levelIndex: 0, def: null,
  platforms: [], shelters: [], goal: null,
  dryness: 100, playTime: 0, clock: 0, introT: 0, endT: 0, endShown: false, winStars: 0,
  best: { stars: LEVELS.map(() => 0), unlocked: 1 },
};
let levelGroup = null, bgGroup = null;

function loadProgress() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (s && Array.isArray(s.stars)) {
      G.best.stars = LEVELS.map((_, i) => (s.stars[i] | 0));
      G.best.unlocked = clamp((s.unlocked | 0) || 1, 1, CAMPAIGN);
    }
  } catch (e) { /* ignore */ }
}
function saveProgress() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(G.best)); } catch (e) { /* ignore */ }
}

function platformAt(x, z) {
  let best = null;
  for (const p of G.platforms) {
    const dx = x - p.x, dz = z - p.z;
    if (dx * dx + dz * dz <= p.r * p.r) { if (!best || p.top > best.top) best = p; }
  }
  return best;
}
function localX(s, x, z) { const c = Math.cos(s.yaw), sn = Math.sin(s.yaw); const dx = x - s.x, dz = z - s.z; return dx * c - dz * sn; }
function localZ(s, x, z) { const c = Math.cos(s.yaw), sn = Math.sin(s.yaw); const dx = x - s.x, dz = z - s.z; return dx * sn + dz * c; }
function shelterContains(s, x, z) { return Math.abs(localX(s, x, z)) <= s.w / 2 + 0.42 && Math.abs(localZ(s, x, z)) <= s.d / 2 + 0.42; }

/* ---------------------------------------------------------------------
   Player state
   --------------------------------------------------------------------- */
const P = {
  pos: new T.Vector3(), vel: new T.Vector3(), vy: 0, grounded: true, yaw: Math.PI, targetYaw: Math.PI,
  coyote: 0, jumpBuf: 0, airTime: 0, phase: 0, speed: 0, guard: 0, sheltered: false,
  hitDip: 0, wet: 0, onGoal: 0, lastSafe: new T.Vector3(), landSquash: 0, stepIdx: 0,
  plantPos: new T.Vector3(), plantPosInit: false,
  // dive-mode state (bonus level)
  diving: false, diveT: 0, diveDirX: 0, diveDirZ: 1, diveCool: 0, diveBuf: 0, divePose: 0,
  // cat-mode state (bonus level)
  hoist: 0, leafBite: 0,
};
const keys = {};
const touch = { moveX: 0, moveY: 0, hide: false, joyId: null };

/* ---------------------------------------------------------------------
   SLOW MOTION bonus mode state
   --------------------------------------------------------------------- */
const DIVE = {
  dur: 0.62,      // how long the horizontal dive lasts (sim seconds)
  speed0: 15.5,   // launch speed
  speed1: 6.2,    // speed at the end of the dive
  vy0: 4.2,       // upward pop of the arc
  grav: 13.5,     // gravity during the dive arc
  lift: 1.18,     // how high the horizontal body floats above the feet position
  cool: 0.46,     // recovery after landing (no dive, slower shuffle)
  rec: 0.5,       // speed multiplier while recovering
};
// collision spheres along the horizontal body during a dive: offsets in front of
// the feet position + radius. Generous on purpose: saves should feel heroic.
const DIVE_BODY = [
  { o: 0.22, r: 0.42 }, { o: 0.72, r: 0.50 }, { o: 1.22, r: 0.50 }, { o: 1.68, r: 0.40 },
];
const D = {
  active: false,
  phase: 'idle',     // idle (waiting to charge) | charge (telegraph) | fall (drop in the air) | done
  timer: 0, total: 0, resolved: 0, blocks: 0, hits: 0, drop: null,
  finished: false, winT: 0,
  px: 0, py: 0, pz: 0,                       // plant base position (on the arena top)
  arena: { x: 0, z: 0, r: 6, top: 0 },
  slow: 0, zoom: 0, hold: 0, slowOn: false, // slow-mo blend, camera zoom blend, hold timer (real seconds)
  markerOp: 0, markerScale: 1,
};
function isDiveMode() { return !!(G.def && G.def.dive); }

/* ---------------------------------------------------------------------
   CAT BURGLAR bonus mode state
   The cat is an autonomous stalking/leaping rig on the arena:
   idle → enter → stalk ⇄ windup → pounce → recover … → done
   --------------------------------------------------------------------- */
const CAT_RIG = {
  stopDist: 1.72,   // how close the cat gets while stalking
  pounceDur: 0.34,  // how long the spring lasts (sim seconds)
  hitK: 0.55,       // fraction of the spring where the paws connect
  hop: 0.66,        // height of the spring arc
  backDist: 2.35,   // after a swipe the cat backs off to this distance
  backSpd: 2.7,
};
const C = {
  active: false,
  phase: 'idle',    // idle | enter | stalk | windup | pounce | recover | done
  timer: 0, gap: 0, total: 0, resolved: 0, blocks: 0, hits: 0, bites: 0,
  finished: false, winT: 0,
  x: 0, y: 0, z: 0, yaw: 0, yawT: 0, vx: 0, vz: 0, spd: 0, cycle: 0,
  sx: 0, sz: 0, ex: 0, ez: 0, tx: 0, tz: 0,  // spring start/end/target
  pounceT: 0, pounceDur: CAT_RIG.pounceDur, contactDone: false, chase: 0,
  arena: { x: 0, z: 0, r: 6.2, top: 0 },
};
const CAT = {
  root: null, body: null, head: null, tail: null, mouth: null, chin: null,
  fLegs: [], hLegs: [], ears: [], eyes: [], mark: null, mats: null,
  rear: 0, crouch: 0, sit: 0, jaw: 0, markOp: 0, blink: 0,
};
function isCatMode() { return !!(G.def && G.def.cat); }

/* ---------------------------------------------------------------------
   Camera
   --------------------------------------------------------------------- */
const cam = { yaw: 0, pos: new T.Vector3(), look: new T.Vector3(), shake: 0, snap: true };
const CAM_DIST = 10.4, CAM_HEIGHT = 3.3, LOOK_Y = 3.25;
const _v1 = new T.Vector3(), _v2 = new T.Vector3(), _v3 = new T.Vector3();

function updateCamera(dt) {
  let yaw = cam.yaw, dist = CAM_DIST, height = CAM_HEIGHT, lookY = LOOK_Y, ahead = 0.9;
  if (G.state === 'title') {
    yaw = cam.yaw + Math.sin(G.clock * 0.21) * 0.52;
    dist = 9.6; height = 3.1; lookY = 3.4; ahead = 0.2;
  }
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const fwdSpeed = clamp(P.vel.x * fx + P.vel.z * fz, -6.5, 6.5);
  let tx = P.pos.x + Math.sin(yaw) * dist;
  let ty = P.pos.y + height;
  let tz = P.pos.z + Math.cos(yaw) * dist;
  let lx = P.pos.x + fx * (ahead + fwdSpeed * 0.05);
  let ly = P.pos.y + lookY;
  let lz = P.pos.z + fz * (ahead + fwdSpeed * 0.05);
  // slow-mo camera (bonus dive mode): pull in, drop low, aim between guard and pot
  const z = D.active ? clamp(D.zoom, 0, 1) : 0;
  if (z > 0.001) {
    tx = lerp(tx, P.pos.x + Math.sin(yaw) * 7.4, z);
    ty = lerp(ty, P.pos.y + 2.55, z);
    tz = lerp(tz, P.pos.z + Math.cos(yaw) * 7.4, z);
    lx = lerp(lx, P.pos.x * 0.40 + D.px * 0.60, z);
    ly = lerp(ly, Math.max(D.py, P.pos.y * 0.35) + 2.35, z);
    lz = lerp(lz, P.pos.z * 0.40 + D.pz * 0.60, z);
  }
  if (cam.snap) {
    cam.pos.set(tx, ty, tz); cam.look.set(lx, ly, lz); cam.snap = false;
  } else {
    cam.pos.x = damp(cam.pos.x, tx, 6.5, dt); cam.pos.y = damp(cam.pos.y, ty, 6.5, dt); cam.pos.z = damp(cam.pos.z, tz, 6.5, dt);
    cam.look.x = damp(cam.look.x, lx, 9, dt); cam.look.y = damp(cam.look.y, ly, 9, dt); cam.look.z = damp(cam.look.z, lz, 9, dt);
  }
  cam.shake = Math.max(0, cam.shake - dt * 1.6);
  const sh = cam.shake * cam.shake * 0.42;
  const ox = (Math.random() - 0.5) * sh, oy = (Math.random() - 0.5) * sh, oz = (Math.random() - 0.5) * sh;
  camera.position.set(cam.pos.x + ox, cam.pos.y + oy, cam.pos.z + oz);
  _v1.set(cam.look.x + ox * 0.5, cam.look.y + oy * 0.5, cam.look.z + oz * 0.5);
  camera.lookAt(_v1);
  const fov = BASE_FOV - 12 * z;
  if (Math.abs(camera.fov - fov) > 0.02) { camera.fov = fov; camera.updateProjectionMatrix(); }
  sky.position.copy(camera.position);
  // sun follows player for crisp shadows
  sun.position.set(P.pos.x + SUN_OFF.x, P.pos.y + SUN_OFF.y, P.pos.z + SUN_OFF.z);
  sun.target.position.set(P.pos.x, P.pos.y, P.pos.z);
  sun.target.updateMatrixWorld();
}

/* ---------------------------------------------------------------------
   Cloud logic
   --------------------------------------------------------------------- */
const cloud = {
  group: null, mat: null, pos: new T.Vector3(),
  baseCol: new T.Color(0xacadb6), darkCol: new T.Color(0x6a6c7a),
  state: 'title', timer: 1.2, dark: 0, flash: 0, pending: 0, burstTotal: 0, spawned: 0, emitT: 0, emitSpan: 0.6,
  doubled: false, titleT: 0.4,
};
function cloudReset(title) {
  cloud.state = title ? 'title' : 'idle';
  cloud.timer = 0.9; cloud.dark = 0; cloud.flash = 0; cloud.pending = 0; cloud.burstTotal = 0; cloud.spawned = 0; cloud.doubled = false;
  if (D.active) cloud.pos.set(D.px + 0.3, D.py + 6.85, D.pz + 1.3);
  else cloud.pos.set(P.pos.x + 0.4, P.pos.y + 6.6, P.pos.z + 1.6);
  cloud.group.position.copy(cloud.pos);
}
function queueAttack(tele, count) {
  cloud.state = 'charge'; cloud.timer = tele; cloud.pending = count;
  cloud.flash = Math.max(cloud.flash, 0.55);
  Sound.thunder();
}
function beginBurst() {
  cloud.state = 'burst';
  cloud.burstTotal = cloud.pending || G.def.cloud.burst;
  cloud.spawned = 0; cloud.emitT = 0; cloud.emitSpan = G.def.cloud.burstSpan;
  cloud.flash = 1.0;
  Sound.thunder();
}
function updateCloud(dt) {
  const def = G.def, cp = def.cloud, t = G.clock, cg = cloud.group;
  const dm = !!def.dive, cm = !!def.cat;
  // drift after the player (or hover over the plant in the bonus dive mode)
  const tx = dm ? D.px + 0.25 * Math.sin(t * 0.55) : P.pos.x + 0.25 * Math.sin(t * 0.55);
  const ty = dm ? D.py + 6.85 : P.pos.y + 6.55;
  const tz = dm ? D.pz + 1.3 + 0.3 * Math.sin(t * 0.4) : P.pos.z + 1.25 + 0.3 * Math.sin(t * 0.4);
  cloud.pos.x = damp(cloud.pos.x, tx, 2.0, dt);
  cloud.pos.y = damp(cloud.pos.y, ty, 3.2, dt);
  cloud.pos.z = damp(cloud.pos.z, tz, 2.0, dt);

  if (G.state === 'playing') {
    if (dm) updateStorm(dt);
    else if (!cm) {
      cloud.timer -= dt;
      if (cloud.state === 'idle' && cloud.timer <= 0) {
        queueAttack(cp.telegraph, cp.burst);
      } else if (cloud.state === 'charge' && cloud.timer <= 0) {
        beginBurst();
      } else if (cloud.state === 'burst') {
        cloud.emitT += dt;
        while (cloud.spawned < cloud.burstTotal && cloud.emitT >= (cloud.spawned / cloud.burstTotal) * cloud.emitSpan) {
          spawnRainDrop(false);
          cloud.spawned++;
        }
        if (cloud.spawned >= cloud.burstTotal && cloud.emitT >= cloud.emitSpan + 0.1) {
          if (!cloud.doubled && Math.random() < cp.doubleChance) {
            cloud.doubled = true;
            queueAttack(0.45, Math.max(2, Math.round(cp.burst * 0.55)));
          } else {
            cloud.doubled = false; cloud.pending = 0; cloud.burstTotal = 0; cloud.state = 'idle';
            cloud.timer = cp.interval * rand(0.88, 1.12);
          }
        }
      }
    }
  } else if (G.state === 'title') {
    cloud.titleT -= dt;
    if (cloud.titleT <= 0) { cloud.titleT = rand(0.3, 0.85); spawnRainDrop(true); }
  }
  // darkness target
  let darkT = 0;
  if (cloud.state === 'charge' || cloud.state === 'burst') darkT = 1;
  else if (G.state === 'title') darkT = 0.22;
  else if (G.state === 'lost' && !cm) darkT = 0.95;
  cloud.dark = damp(cloud.dark, darkT, 6.5, dt);
  cloud.flash = damp(cloud.flash, 0, 11, dt);
  if (cloud.state === 'charge' || cloud.state === 'burst') {
    if (Math.random() < dt * 5) cloud.flash = Math.max(cloud.flash, rand(0.3, 0.75));
  }
  cloud.mat.color.copy(cloud.baseCol).lerp(cloud.darkCol, cloud.dark);
  cloud.mat.emissiveIntensity = cloud.flash * 0.95;
  const sc = 1.06 * (1 + 0.1 * cloud.dark + 0.022 * Math.sin(t * 27) * cloud.dark);
  cg.scale.setScalar(sc);
  const j = cloud.dark * 0.05;
  cg.position.set(
    cloud.pos.x + Math.sin(t * 43) * j,
    cloud.pos.y + Math.sin(t * 1.7 + 0.5) * 0.16 + Math.sin(t * 39) * j,
    cloud.pos.z + Math.cos(t * 37) * j
  );
  cg.rotation.z = Math.sin(t * 0.9) * 0.04;
  cg.rotation.y = Math.sin(t * 0.33) * 0.08;
  // rain ambience follows the cloud's mood
  let rainVol = 0.012;
  if (cm) rainVol = 0; // clear skies for the cat fight
  else if (G.state === 'playing' || G.state === 'intro') rainVol = 0.035 + cloud.dark * 0.085;
  else if (G.state === 'title') rainVol = 0.05;
  else if (G.state === 'lost') rainVol = 0.1;
  Sound.rain(rainVol);
}

/* ---------------------------------------------------------------------
   SLOW MOTION storm logic (bonus level)
   --------------------------------------------------------------------- */
function updateStorm(dt) {
  const dv = G.def.dive;
  if (D.phase === 'idle') {
    if (D.finished) return;
    D.timer -= dt;
    if (D.timer <= 0) {
      const k = clamp(D.resolved / Math.max(1, D.total - 1), 0, 1);
      D.phase = 'charge'; D.timer = lerp(dv.telegraph[0], dv.telegraph[1], k);
      cloud.state = 'charge'; cloud.pending = 1;
      cloud.flash = Math.max(cloud.flash, 0.6);
      Sound.thunder();
    }
  } else if (D.phase === 'charge') {
    D.timer -= dt;
    if (D.timer <= 0) {
      D.phase = 'fall'; cloud.state = 'burst'; cloud.burstTotal = 1;
      cloud.flash = 1.0;
      D.drop = spawnStormDrop();
      Sound.thunder();
    }
  }
}
// one big slow heavy drop aimed at the plant (spawned from the cloud, falls under gravity)
function spawnStormDrop() {
  const dv = G.def.dive;
  const d = getDrop();
  const cgp = cloud.group.position;
  const sx = D.px + rand(-0.3, 0.3), sy = cgp.y - 0.95, sz = D.pz + rand(-0.15, 0.25);
  const tx = D.px + rand(-0.16, 0.16), tz = D.pz + rand(-0.16, 0.16), ty = D.py + 0.95;
  const Tf = Math.sqrt(2 * Math.max(1.5, sy - ty) / dv.grav);
  d.active = true; d.harmless = false; d.storm = true; d.age = 0;
  d.grav = dv.grav; d.r = 0.25 * dv.scale; d.dmg = dv.dmg;
  d.mesh.visible = true;
  d.mesh.position.set(sx, sy, sz);
  d.mesh.scale.setScalar(dv.scale * rand(0.97, 1.03));
  d.mesh.rotation.set(0, rand(0, TAU), 0);
  d.vy = 0; d.vx = (tx - sx) / Tf; d.vz = (tz - sz) / Tf;
  return d;
}
// should the world be in slow motion right now?
function diveSlowTarget() {
  if (!D.active || G.state !== 'playing') return false;
  if (D.hold > 0) return true;
  const d = D.drop;
  return !!(d && d.active && d.storm && d.mesh.position.y <= D.py + G.def.dive.slowAt);
}
function resolveStormDrop(blocked) {
  const dv = G.def.dive;
  cloud.state = 'idle';
  D.resolved++;
  if (blocked) D.blocks++; else D.hits++;
  D.drop = null;
  if (D.resolved >= D.total) {
    D.phase = 'done'; D.finished = true; D.winT = 1.15;
  } else {
    D.phase = 'idle';
    D.timer = lerp(dv.gap[0], dv.gap[1], clamp(D.resolved / Math.max(1, D.total - 1), 0, 1));
  }
  updateDiveHud();
}
function blockStormDrop(d, p) {
  deactivateDrop(d);
  splash(_v1.set(p.x, p.y + 0.25, p.z), 16, 1.3, false);
  splash(_v1.set(P.pos.x + (p.x - P.pos.x) * 0.4, p.y + 0.35, P.pos.z + (p.z - P.pos.z) * 0.4), 8, 0.9, false);
  flashWhite(0.18);
  cam.shake = Math.max(cam.shake, 0.22);
  D.hold = G.def.dive.hold;
  Sound.diveSave();
  resolveStormDrop(true);
  const el = $('dive-saved'); el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  diveCallout('SAVED!', false);
}
let calloutTO = null;
function diveCallout(text, bad, yuck) {
  const el = $('dive-callout');
  el.textContent = text;
  el.classList.toggle('bad', !!bad);
  el.classList.toggle('yuck', !!yuck);
  el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  clearTimeout(calloutTO); calloutTO = setTimeout(() => el.classList.remove('pop'), 900);
}
function updateDiveHud() {
  const on = D.active && G.def && G.def.dive;
  $('dive-pill').classList.toggle('hidden', !on);
  if (!on) return;
  const cur = D.finished ? D.total : Math.min(D.total, D.resolved + 1);
  $('dive-drop').textContent = cur + ' / ' + D.total;
  $('dive-saved').textContent = String(D.blocks);
  $('dive-pill').classList.toggle('good', D.blocks > 0);
}
function resetDiveState() {
  const def = G.def;
  const dm = !!(def && def.dive);
  D.active = dm;
  D.phase = 'idle'; D.finished = false; D.drop = null; D.timer = 0; D.total = 0; D.resolved = 0; D.blocks = 0; D.hits = 0;
  D.winT = 0; D.slow = 0; D.zoom = 0; D.hold = 0; D.slowOn = false; D.markerOp = 0; D.markerScale = 1.2;
  stormRing.visible = false; stormRingMat.opacity = 0; planter.visible = false;
  $('slowmo-pill').classList.remove('on');
  $('fx-slow').style.opacity = '0';
  $('dive-callout').classList.remove('pop');
  if (!dm) { updateDiveHud(); return; }
  const dv = def.dive, am = def.mesas[def.arena || 0];
  D.arena = { x: am.x, z: am.z, r: am.r, top: am.top };
  D.px = def.plant.x; D.pz = def.plant.z; D.py = am.top;
  D.total = dv.drops; D.timer = dv.first;
  planter.position.set(D.px, D.py, D.pz); planter.visible = true;
  stormRing.position.set(D.px, D.py + 0.02, D.pz);
  stormRing.scale.setScalar(1.2); stormRing.visible = true;
  updateDiveHud();
}
// impact ring on the mesa around the plant: tightens as the drop falls
function updateStormMarker(dt) {
  if (!D.active) { stormRing.visible = false; planter.visible = false; return; }
  planter.visible = true;
  stormRing.visible = true;
  const dm = G.state === 'playing';
  let op = 0, sc = 1.2;
  if (dm && D.phase === 'charge') { op = 0.34 + 0.2 * Math.sin(G.clock * 18); sc = 1.18; }
  else if (dm && D.phase === 'fall' && D.drop && D.drop.active) {
    const h = clamp((D.drop.mesh.position.y - (D.py + 1.0)) / (G.def.dive.slowAt + 0.4), 0, 1);
    op = 0.8; sc = 0.42 + 0.78 * h;
  } else if (D.finished) {
    op = 0.5 + 0.3 * Math.sin(G.clock * 6); sc = 1.4;
  }
  D.markerOp = damp(D.markerOp, op, 14, dt);
  D.markerScale = damp(D.markerScale, sc, 14, dt);
  stormRingMat.opacity = D.markerOp;
  stormRing.scale.setScalar(D.markerScale);
}

/* ---------------------------------------------------------------------
   CAT BURGLAR logic (bonus level)
   --------------------------------------------------------------------- */
function updateCatHud() {
  const on = C.active && G.def && G.def.cat;
  $('cat-pill').classList.toggle('hidden', !on);
  if (!on) return;
  const cur = C.finished ? C.total : Math.min(C.total, C.resolved + 1);
  $('cat-swipe').textContent = cur + ' / ' + C.total;
  $('cat-dodged').textContent = String(C.blocks);
  $('cat-pill').classList.toggle('good', C.blocks > 0);
}
function resetCatState() {
  const def = G.def;
  const cm = !!(def && def.cat);
  C.active = cm;
  C.phase = 'idle'; C.timer = 0; C.gap = 0; C.total = 0; C.resolved = 0; C.blocks = 0; C.hits = 0; C.bites = 0;
  C.finished = false; C.winT = 0; C.pounceT = 0; C.pounceDur = CAT_RIG.pounceDur; C.contactDone = false; C.chase = 0;
  C.x = 0; C.y = 0; C.z = 0; C.yaw = 0; C.yawT = 0; C.vx = 0; C.vz = 0; C.spd = 0; C.cycle = 0;
  C.sx = 0; C.sz = 0; C.ex = 0; C.ez = 0; C.tx = 0; C.tz = 0;
  P.hoist = 0; P.leafBite = 0;
  CAT.rear = 0; CAT.crouch = 0; CAT.sit = 0; CAT.jaw = 0; CAT.markOp = 0; CAT.blink = 0;
  if (PLANT.leaves) for (const lf of PLANT.leaves) { lf.eaten = 0; lf.pivot.scale.setScalar(1); lf.pivot.visible = true; }
  if (CAT.root) CAT.root.visible = cm;
  if (CAT.mark) { CAT.mark.visible = false; CAT.mark.material.opacity = 0; }
  if (!cm) { updateCatHud(); return; }
  const am = def.mesas[def.arena || 0];
  C.arena = { x: am.x, z: am.z, r: am.r, top: am.top };
  C.total = def.cat.attacks;
  const cs = def.catStart || { x: am.x - 4.6, z: am.z - 0.6 };
  C.x = cs.x; C.z = cs.z; C.y = am.top;
  C.yaw = C.yawT = Math.atan2(def.start.x - cs.x, def.start.z - cs.z);
  if (CAT.root) {
    CAT.root.position.set(C.x, C.y, C.z);
    CAT.root.rotation.y = C.yaw;
    CAT.body.position.set(0, 0.58, -0.38); CAT.body.rotation.set(0, 0, 0);
    CAT.head.rotation.set(0, 0, 0); CAT.tail.rotation.set(0, 0, 0);
    CAT.mouth.scale.set(1.15, 0.15, 0.6); CAT.mouth.position.set(0, -0.118, 0.245); CAT.chin.position.set(0, -0.152, 0.205);
    for (const l of CAT.fLegs) l.rotation.set(0, 0, 0);
    for (const l of CAT.hLegs) l.rotation.set(0, 0, 0);
    for (const eg of CAT.eyes) eg.scale.set(1, 1, 1);
  }
  updateCatHud();
}
function catSay(kind) {
  if (kind === 'hit') diveCallout(['CHOMP!', 'BITTEN!', 'MUNCH!'][(C.hits - 1 + 3) % 3], false, true);
  else if (kind === 'dodged') diveCallout(['TOO SLOW!', 'OUT OF REACH!'][C.blocks % 2], false, false);
  else diveCallout(['TOO HIGH!', 'SWIPED AIR!', 'NOT TODAY!', 'MISSED!'][C.blocks % 4], false, false);
}
function catBite() {
  const dv = G.def.cat;
  G.dryness = Math.max(0, G.dryness - dv.dmg);
  P.hitDip = 1;
  P.leafBite = Math.min(9, P.leafBite + 1);
  const pp = P.plantPos;
  for (let i = 0; i < 14; i++) {
    spawnBit(pp.x + rand(-0.2, 0.2), pp.y + 0.95 + rand(-0.15, 0.35), pp.z + rand(-0.2, 0.2),
      rand(-1.9, 1.9) + P.vel.x * 0.3, rand(2.4, 5.2), rand(-1.9, 1.9) + P.vel.z * 0.3,
      rand(0.55, 0.95), rand(0.05, 0.105), 13, i % 3 === 0 ? M.sparkCream : M.sparkGreen);
  }
  flashWhite(0.16);
  cam.shake = Math.max(cam.shake, 0.3);
  shakeMeter();
  Sound.chomp();
  updateHud(true);
  if (G.dryness <= 0) loseLevel();
}
function catResolve(kind) {
  // kind: 'hit' | 'blocked' (pot hoisted clean out of reach) | 'dodged' (sprinted out of reach)
  C.resolved++;
  if (kind === 'hit') {
    C.hits++; C.bites++;
    catBite();
    catSay('hit');
  } else {
    C.blocks++;
    catSay(kind);
    Sound.catMiss();
    if (kind === 'blocked') {
      const pp = P.plantPos;
      for (let i = 0; i < 6; i++) {
        const a = rand(0, TAU);
        spawnBit(pp.x + Math.cos(a) * 0.3, pp.y + 0.55 + rand(0, 0.3), pp.z + Math.sin(a) * 0.3,
          Math.cos(a) * rand(0.6, 1.6), rand(1.2, 2.4), Math.sin(a) * rand(0.6, 1.6), rand(0.25, 0.45), rand(0.035, 0.06), 6, M.sparkGold);
      }
    }
    const el = $('cat-dodged'); el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  }
  updateCatHud();
}
// move the cat toward (tx, tz); returns whether it is actually trotting
function catStepToward(tx, tz, speed, stopAt, dt) {
  const dx = tx - C.x, dz = tz - C.z, dist = Math.hypot(dx, dz);
  if (dist > stopAt + 0.03) {
    const step = Math.min(speed * dt, dist - stopAt);
    C.x += dx / dist * step; C.z += dz / dist * step;
    C.spd = speed; C.yawT = Math.atan2(dx, dz);
    return true;
  }
  C.spd = damp(C.spd, 0, 12, dt);
  C.yawT = Math.atan2(dx, dz);
  return false;
}
function updateCat(dt) {
  if (!C.active || !CAT.root) return;
  const def = G.def, dv = def.cat, t = G.clock;
  const playing = G.state === 'playing';
  const arena = C.arena;
  const k = clamp(C.resolved / Math.max(1, C.total - 1), 0, 1);
  const dxP = P.pos.x - C.x, dzP = P.pos.z - C.z, distP = Math.hypot(dxP, dzP);
  let rearT = 0, crouchT = 0, sitT = 0, jawT = 0, moving = false;

  if (playing && C.phase === 'idle') { C.phase = 'enter'; C.timer = dv.enter; Sound.meow(); }

  if (playing) {
    if (C.phase === 'enter') {
      C.timer -= dt;
      moving = catStepToward(P.pos.x, P.pos.z, dv.speed, CAT_RIG.stopDist, dt);
      if (C.timer <= 0 || distP <= dv.reach + 0.15) { C.phase = 'stalk'; C.gap = 0.18; }
    } else if (C.phase === 'stalk') {
      C.gap -= dt;
      // a long chase winds the cat up so a kiter cannot stall the round forever
      if (distP <= dv.reach + 0.22) C.chase = Math.max(0, C.chase - dt * 2);
      else C.chase += dt;
      const spd = Math.min(dv.speedMax + 0.9, lerp(dv.speed, dv.speedMax, k) + Math.min(2.2, C.chase * 0.6));
      moving = catStepToward(P.pos.x, P.pos.z, spd, CAT_RIG.stopDist, dt);
      if (C.gap <= 0 && distP <= dv.reach + 0.22) {
        C.phase = 'windup'; C.timer = lerp(dv.windup[0], dv.windup[1], k);
        Sound.hiss();
      }
    } else if (C.phase === 'windup') {
      C.timer -= dt; crouchT = 1;
      C.yawT = Math.atan2(dxP, dzP);
      if (C.timer <= 0) {
        C.phase = 'pounce'; C.pounceT = 0; C.contactDone = false; C.chase = 0;
        C.sx = C.x; C.sz = C.z; C.tx = P.pos.x; C.tz = P.pos.z;
        const ddx = C.tx - C.sx, ddz = C.tz - C.sz, dd = Math.hypot(ddx, ddz) || 1;
        const travel = Math.max(0.15, dd - Math.min(0.95, dd * 0.45));
        C.ex = C.sx + ddx / dd * travel; C.ez = C.sz + ddz / dd * travel;
        C.pounceDur = CAT_RIG.pounceDur;
        C.yawT = Math.atan2(ddx, ddz);
        Sound.pounce();
      }
    } else if (C.phase === 'pounce') {
      const dur = C.pounceDur || CAT_RIG.pounceDur;
      C.pounceT += dt;
      const kk = clamp(C.pounceT / dur, 0, 1);
      const e = 1 - (1 - kk) * (1 - kk);
      C.x = lerp(C.sx, C.ex, e); C.z = lerp(C.sz, C.ez, e);
      C.y = arena.top + Math.sin(Math.PI * kk) * CAT_RIG.hop;
      C.spd = dv.pounce * (0.6 + 0.4 * (1 - kk));
      rearT = 0.5 + 0.5 * Math.sin(Math.PI * kk);
      jawT = (kk > 0.45 && kk < 0.85) ? 1 : 0;
      if (!C.contactDone && kk >= CAT_RIG.hitK) {
        C.contactDone = true;
        const d2 = Math.hypot(C.x - P.pos.x, C.z - P.pos.z);
        if (P.hoist > 0.55) catResolve('blocked');
        else if (d2 <= dv.reach) catResolve('hit');
        else catResolve('dodged');
      }
      if (C.pounceT >= dur) {
        C.phase = 'recover'; C.y = arena.top;
        C.timer = dv.recover * lerp(1.12, 0.72, k);
      }
    } else if (C.phase === 'recover') {
      C.timer -= dt; sitT = 0.35;
      // hop back a little to give the plant some air
      if (distP < CAT_RIG.backDist) {
        const ax = -dxP / (distP || 1), az = -dzP / (distP || 1);
        C.x += ax * CAT_RIG.backSpd * dt; C.z += az * CAT_RIG.backSpd * dt;
        C.spd = CAT_RIG.backSpd; C.yawT = Math.atan2(dxP, dzP);
      } else { C.spd = damp(C.spd, 0, 12, dt); C.yawT = Math.atan2(dxP, dzP); }
      if (C.timer <= 0) {
        if (C.resolved >= C.total) { C.phase = 'done'; C.finished = true; C.winT = 1.15; }
        else { C.phase = 'stalk'; C.gap = lerp(dv.gap[0], dv.gap[1], k); }
      }
    } else if (C.phase === 'done') {
      sitT = 1; C.spd = damp(C.spd, 0, 12, dt); C.yawT = Math.atan2(dxP, dzP);
    }
  } else {
    // intro / won / lost: idle poses (the cat waits for the round to start)
    C.yawT = Math.atan2(dxP, dzP); C.spd = damp(C.spd, 0, 12, dt);
    if (G.state === 'lost') { jawT = 1; sitT = 0.25; rearT = 0.12; }
    else sitT = 1;
  }

  // keep the cat on the arena
  { const ox = C.x - arena.x, oz = C.z - arena.z, od = Math.hypot(ox, oz), lim = arena.r - 0.6;
    if (od > lim) { C.x = arena.x + ox / od * lim; C.z = arena.z + oz / od * lim; } }
  if (C.phase !== 'pounce') C.y = damp(C.y, arena.top, 16, dt);
  C.yaw = dampAngle(C.yaw, C.yawT, 10, dt);

  // poses
  CAT.rear = damp(CAT.rear, rearT, C.phase === 'pounce' ? 14 : 7, dt);
  CAT.crouch = damp(CAT.crouch, crouchT, 14, dt);
  CAT.sit = damp(CAT.sit, sitT, 6, dt);
  CAT.jaw = damp(CAT.jaw, jawT, 22, dt);
  CAT.markOp = damp(CAT.markOp, (playing && C.phase === 'windup') ? 1 : 0, 18, dt);
  const spN = clamp(C.spd / 6.2, 0, 1);
  if (moving) C.cycle += dt * (4.0 + spN * 9.5);
  else C.cycle = damp(C.cycle, Math.round(C.cycle / Math.PI) * Math.PI, 10, dt);
  poseCat(dt, t, spN);
}
function poseCat(dt, t, spN) {
  const rear = CAT.rear, crouch = CAT.crouch, sit = CAT.sit, windup = C.phase === 'windup', p = C.phase;
  // body: rear up on the hind legs; crouch + butt-wiggle in the wind-up
  CAT.body.rotation.x = -rear * 1.18 + crouch * 0.12 - sit * 0.08;
  CAT.body.rotation.z = Math.sin(t * (windup ? 21 : 3.1)) * (windup ? 0.055 : 0.02) * (0.5 + 0.5 * spN)
    + Math.sin(C.cycle) * 0.035 * spN * (1 - rear);
  CAT.body.position.y = 0.58 - crouch * 0.11 - sit * 0.09 + Math.sin(C.cycle * 2) * 0.025 * spN * (1 - crouch);
  CAT.body.position.z = -0.38 + crouch * 0.06 - sit * 0.02 + (windup ? Math.sin(t * 23) * 0.022 : 0);
  // head
  CAT.head.rotation.x = rear * 0.52 - crouch * 0.30 + sit * 0.08 + (p === 'pounce' ? -0.10 : 0);
  CAT.head.rotation.z = -CAT.body.rotation.z * 0.6 + Math.sin(t * 1.3) * 0.02;
  CAT.head.rotation.y = windup ? Math.sin(t * 15) * 0.045 : Math.sin(t * 0.9) * 0.07 * (1 - sit);
  // ears flatten when annoyed / pouncing
  const pin = clamp(crouch * 0.9 + (p === 'pounce' ? 0.6 : 0) + (p === 'recover' ? 0.3 : 0), 0, 1);
  for (let i = 0; i < CAT.ears.length; i++) {
    const sx = i === 0 ? -1 : 1, ear = CAT.ears[i];
    ear.rotation.z = damp(ear.rotation.z, -sx * (0.28 + 0.5 * pin), 14, dt);
    ear.rotation.x = damp(ear.rotation.x, -0.1 - 0.32 * pin, 14, dt);
  }
  // blink
  CAT.blink -= dt; if (CAT.blink < -3.4) CAT.blink = 0.14;
  const lid = CAT.blink > 0 ? 0.1 : 1;
  for (const eg of CAT.eyes) eg.scale.y = damp(eg.scale.y, lid, 30, dt);
  // jaw
  CAT.mouth.scale.set(1.15, 0.15 + 0.95 * CAT.jaw, 0.6);
  CAT.mouth.position.y = -0.118 - 0.02 * CAT.jaw;
  CAT.chin.position.y = -0.152 - 0.055 * CAT.jaw;
  // legs
  const sw = Math.sin(C.cycle);
  const air = p === 'pounce' ? 1 : 0;
  for (let i = 0; i < CAT.fLegs.length; i++) {
    const leg = CAT.fLegs[i], sx = i === 0 ? -1 : 1;
    let rx = (sx < 0 ? 1 : -1) * sw * 0.62 * spN * (1 - crouch * 0.6);
    // rearing: reach up and bat at the raised pot, paws alternating
    const swipe = 0.5 + 0.5 * Math.sin(t * (windup ? 15 : 10) + (sx < 0 ? 0 : 1.6));
    const reachK = clamp(rear * 1.15 + air * 0.25, 0, 1);
    rx = lerp(rx, -(0.62 + 0.62 * swipe), reachK);
    if (sit > 0.02) rx = lerp(rx, 0.06, sit * (1 - reachK));
    leg.rotation.x = damp(leg.rotation.x, rx, 18, dt);
    leg.rotation.z = damp(leg.rotation.z, sx * (0.045 + reachK * (0.10 + 0.18 * swipe)) + Math.sin(t * 1.7 + i) * 0.01 * (0.3 + spN), 12, dt);
  }
  for (let i = 0; i < CAT.hLegs.length; i++) {
    const leg = CAT.hLegs[i], sx = i === 0 ? -1 : 1;
    let rx = (sx < 0 ? -1 : 1) * sw * 0.64 * spN * (1 - crouch * 0.7);
    rx += rear * 1.18 + air * 0.30; // stay planted while the body rears up
    if (sit > 0.02) rx += sit * 0.28; // fold under the body when sitting
    leg.rotation.x = damp(leg.rotation.x, rx, 18, dt);
    leg.rotation.z = damp(leg.rotation.z, sx * (0.05 + sit * 0.10), 12, dt);
  }
  // tail: lazy sway when calm, lashing flat-out during a wind-up
  CAT.tail.rotation.x = rear * 1.08 + sit * 0.3 - 0.04 + crouch * 0.25;
  CAT.tail.rotation.y = Math.sin(t * (windup ? 15 : 2.4)) * (windup ? 0.62 : 0.36) * (1 - 0.35 * rear)
    + (p === 'done' ? Math.sin(t * 1.3) * 0.2 : 0);
  CAT.tail.rotation.z = Math.sin(t * 1.7) * 0.08 * (1 - rear);
  // "!" tell above the head
  if (CAT.mark) {
    CAT.mark.visible = CAT.markOp > 0.02;
    CAT.mark.material.opacity = CAT.markOp;
    const ms = 0.56 + 0.08 * Math.sin(t * 17);
    CAT.mark.scale.set(ms, ms, 1);
    CAT.mark.position.y = 1.36 + rear * 0.55 + Math.sin(t * 15) * 0.03;
  }
  // root transform
  CAT.root.position.set(C.x, C.y, C.z);
  CAT.root.rotation.y = C.yaw;
}

/* ---------------------------------------------------------------------
   Drops
   --------------------------------------------------------------------- */
function spawnRainDrop(harmless) {
  const cp = G.def.cloud, gd = 20;
  const d = getDrop();
  const cgp = cloud.group.position;
  const sx = cgp.x + rand(-0.85, 0.85), sy = cgp.y - 0.75, sz = cgp.z + rand(-0.35, 0.5);
  let tx, ty, tz;
  if (harmless) {
    const a = rand(0, TAU), r = rand(1.2, 4.2);
    tx = P.pos.x + Math.cos(a) * r; tz = P.pos.z + Math.sin(a) * r;
    const pl = platformAt(tx, tz); ty = pl ? pl.top : P.pos.y;
  } else {
    const Tf0 = Math.sqrt(2 * Math.max(2, sy - P.pos.y) / gd);
    const lead = cp.lead * lerp(1, 0.72, P.guard);
    const px = P.pos.x + P.vel.x * Tf0 * lead, pz = P.pos.z + P.vel.z * Tf0 * lead;
    const a = rand(0, TAU), r = Math.sqrt(Math.random()) * cp.spread;
    tx = px + Math.cos(a) * r; tz = pz + Math.sin(a) * r;
    const pl = platformAt(tx, tz); ty = pl ? pl.top : P.pos.y;
  }
  const Tf = Math.sqrt(2 * Math.max(2, sy - ty) / gd);
  d.active = true; d.harmless = !!harmless; d.storm = false; d.age = 0;
  d.grav = gd; d.r = 0.26; d.dmg = 0;
  d.mesh.visible = true;
  d.mesh.position.set(sx, sy, sz);
  d.mesh.scale.setScalar(rand(0.88, 1.02));
  d.mesh.rotation.set(0, rand(0, TAU), 0);
  d.vx = (tx - sx) / Tf; d.vy = 0; d.vz = (tz - sz) / Tf;
}
function sphereHit(p, cx, cy, cz, R, rr) {
  const dx = p.x - cx, dy = p.y - cy, dz = p.z - cz, rad = R + rr;
  return dx * dx + dy * dy + dz * dz < rad * rad;
}
// is a storm drop touching the horizontal, diving body? (only a dive blocks a big drop)
function diveBodyHit(p, dr) {
  if (!(P.diving || P.divePose > 0.5)) return false;
  const fx = Math.sin(P.yaw), fz = Math.cos(P.yaw);
  const by = P.pos.y + DIVE.lift;
  for (const s of DIVE_BODY) {
    const cx = P.pos.x + fx * s.o, cz = P.pos.z + fz * s.o;
    const dx = p.x - cx, dy = p.y - by, dz = p.z - cz, rr = s.r + dr;
    if (dx * dx + dy * dy + dz * dz < rr * rr) return true;
  }
  return false;
}
function updateDrops(dt) {
  const pp = P.plantPos;
  for (const d of drops) {
    if (!d.active) continue;
    const GD = d.grav || 20;
    d.vy -= GD * dt;
    const p = d.mesh.position;
    const oldY = p.y;
    p.x += d.vx * dt; p.y += d.vy * dt; p.z += d.vz * dt;
    d.age += dt;
    // a little tumble while falling
    d.mesh.rotation.y += dt * 0.8;
    if (!d.harmless) {
      if (d.storm) {
        // 1) the diving bodyguard takes the hit for the plant
        const dr = d.r || 0.26;
        if (diveBodyHit(p, dr)) { blockStormDrop(d, p); continue; }
        // 2) otherwise the plant gets splashed
        if (sphereHit(p, pp.x, pp.y + 0.3, pp.z, 0.42, dr) || sphereHit(p, pp.x, pp.y + 1.0, pp.z, 0.72, dr)) {
          const hp = _v1.set(p.x, p.y + 0.05, p.z);
          deactivateDrop(d);
          D.drop = null;
          onPlantHit(hp);
          D.hold = Math.max(D.hold, 0.25);
          resolveStormDrop(false);
          diveCallout('SPLASH!', true);
          continue;
        }
      } else {
        // pot + canopy
        if (sphereHit(p, pp.x, pp.y + 0.3, pp.z, 0.4, 0.26) || sphereHit(p, pp.x, pp.y + 0.95, pp.z, 0.72, 0.26)) {
          const hp = _v1.set(p.x, p.y + 0.05, p.z);
          deactivateDrop(d);
          onPlantHit(hp);
          continue;
        }
        // shoulders / back
        if (sphereHit(p, P.pos.x, P.pos.y + 1.3, P.pos.z, 0.42, 0.26)) {
          splash(_v1.set(p.x, p.y, p.z), 4, 0.65, false);
          Sound.splatRoof();
          deactivateDrop(d);
          continue;
        }
      }
    }
    // canopy roofs
    let hit = false;
    for (const s of G.shelters) {
      const lx = localX(s, p.x, p.z), lz = localZ(s, p.x, p.z);
      if (Math.abs(lx) <= s.halfW && Math.abs(lz) <= s.halfD) {
        // pitched tarp: height rises toward the ridge (local z = 0)
        const rh = s.eaveY + (1 - Math.abs(lz) / s.halfD) * s.rise + 0.05;
        if (p.y <= rh && oldY > rh - 0.9) {
          splash(_v1.set(p.x, rh, p.z), 3, 0.5, false);
          Sound.splatRoof();
          deactivateDrop(d); hit = true; break;
        }
      }
    }
    if (hit) continue;
    // mesa tops
    for (const pl of G.platforms) {
      const dx = p.x - pl.x, dz = p.z - pl.z, rr = pl.r + 0.04;
      if (dx * dx + dz * dz <= rr * rr && p.y <= pl.top + 0.02 && oldY > pl.top - 0.9) {
        splash(_v1.set(p.x, pl.top + 0.02, p.z), d.harmless ? 3 : 5, 0.85, true);
        Sound.splat();
        deactivateDrop(d); hit = true;
        if (d.storm) { D.drop = null; resolveStormDrop(false); }
        break;
      }
    }
    if (hit) continue;
    if (p.y < -9) { deactivateDrop(d); if (d.storm) { D.drop = null; resolveStormDrop(false); } }
  }
}

/* ---------------------------------------------------------------------
   Damage / feedback
   --------------------------------------------------------------------- */
let shakeTO = null;
function shakeMeter() {
  const m = $('meter');
  m.classList.remove('shake'); void m.offsetWidth; m.classList.add('shake');
  clearTimeout(shakeTO); shakeTO = setTimeout(() => m.classList.remove('shake'), 380);
}
function flashBlue(strength) {
  const el = $('fx-blue');
  el.style.transition = 'none'; el.style.opacity = String(strength);
  void el.offsetWidth;
  el.style.transition = 'opacity 0.6s ease-out'; el.style.opacity = '0';
}
function flashWhite(strength) {
  const el = $('fx-white');
  el.style.transition = 'none'; el.style.opacity = String(strength);
  void el.offsetWidth;
  el.style.transition = 'opacity 0.55s ease-out'; el.style.opacity = '0';
}
function applyDamage(dmg, pos, guarded) {
  if (G.state !== 'playing') return;
  G.dryness = Math.max(0, G.dryness - dmg);
  P.hitDip = 1;
  splash(pos, guarded ? 5 : 10, guarded ? 0.75 : 1.15, false);
  flashBlue(guarded ? 0.3 : 0.58);
  cam.shake = Math.max(cam.shake, guarded ? 0.14 : 0.24);
  shakeMeter();
  updateHud(true);
  if (G.dryness <= 0) loseLevel();
}
function onPlantHit(pos) {
  if (G.state !== 'playing') { Sound.splat(); return; }
  const guarded = P.guard > 0.5;
  const dmg = (G.def.dive ? G.def.dive.dmg : G.def.cloud.dmg) * lerp(1, 0.42, P.guard);
  if (guarded) Sound.shieldHit(); else Sound.plink();
  applyDamage(dmg, pos, guarded);
}

/* ---------------------------------------------------------------------
   Player physics
   --------------------------------------------------------------------- */
function getInputDir() {
  let ix = 0, iz = 0;
  if (keys['w'] || keys['arrowup']) iz += 1;
  if (keys['s'] || keys['arrowdown']) iz -= 1;
  if (keys['d'] || keys['arrowright']) ix += 1;
  if (keys['a'] || keys['arrowleft']) ix -= 1;
  ix += touch.moveX; iz += -touch.moveY;
  const len = Math.hypot(ix, iz);
  if (len > 1) { ix /= len; iz /= len; }
  const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
  const rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
  return { x: rx * ix + fx * iz, z: rz * ix + fz * iz, mag: Math.min(1, len) };
}
/* ---------------------------------------------------------------------
   SLOW MOTION bonus: the bodyguard's dive + arena movement
   --------------------------------------------------------------------- */
function startDive(inp) {
  let dx, dz;
  if (inp.mag > 0.3) { const l = Math.hypot(inp.x, inp.z) || 1; dx = inp.x / l; dz = inp.z / l; }
  else {
    // no direction held: launch straight at the plant (or along facing if standing on it)
    dx = D.px - P.pos.x; dz = D.pz - P.pos.z;
    const dd = Math.hypot(dx, dz);
    if (dd > 0.45) { dx /= dd; dz /= dd; } else { dx = Math.sin(P.yaw); dz = Math.cos(P.yaw); }
  }
  P.diving = true; P.diveT = 0; P.diveDirX = dx; P.diveDirZ = dz; P.diveBuf = 0;
  P.targetYaw = Math.atan2(dx, dz);
  P.grounded = false; P.vy = DIVE.vy0; P.airTime = 0; P.diveCool = 0; P.landSquash = 0;
  diveDust(P.pos.x, P.pos.y, P.pos.z, 6);
  Sound.dive();
}
function endDive(landed) {
  P.diving = false; P.diveCool = DIVE.cool;
  P.vel.x = P.diveDirX * (landed ? 2.4 : 1.2); P.vel.z = P.diveDirZ * (landed ? 2.4 : 1.2);
  P.vy = 0;
  if (landed) { P.grounded = true; P.airTime = 0; P.landSquash = 0.85; Sound.land(); }
}
function updateDivePlayer(dt) {
  const playing = G.state === 'playing';
  const inp = playing ? getInputDir() : { x: 0, z: 0, mag: 0 };
  const arena = D.arena;
  P.guard = 0; P.sheltered = false; P.coyote = 0;
  if (P.diveBuf > 0) P.diveBuf -= dt;
  if (P.diveCool > 0) P.diveCool -= dt;

  if (P.diving) {
    if (!playing) {
      P.diving = false;
    } else {
      P.diveT += dt;
      const k = clamp(P.diveT / DIVE.dur, 0, 1);
      const spd = lerp(DIVE.speed0, DIVE.speed1, k);
      let nx = P.pos.x + P.diveDirX * spd * dt, nz = P.pos.z + P.diveDirZ * spd * dt;
      let rim = false;
      const lim = arena.r - 0.34;
      const ox = nx - arena.x, oz = nz - arena.z, od = Math.hypot(ox, oz);
      if (od > lim) { nx = arena.x + ox / od * lim; nz = arena.z + oz / od * lim; rim = true; }
      // soar over the pot when high in the arc, shoulder past it when low
      if (P.pos.y - arena.top < 0.5) {
        const dx = nx - D.px, dz = nz - D.pz, dd = Math.hypot(dx, dz), keep = 1.0;
        if (dd < keep) { if (dd > 1e-4) { nx = D.px + dx / dd * keep; nz = D.pz + dz / dd * keep; } else { nx = D.px + keep; } }
      }
      P.pos.x = nx; P.pos.z = nz;
      P.vel.x = P.diveDirX * spd; P.vel.z = P.diveDirZ * spd;
      P.vy -= DIVE.grav * dt;
      P.pos.y += P.vy * dt;
      P.airTime += dt;
      P.yaw = dampAngle(P.yaw, P.targetYaw, 26, dt);
      P.speed = spd;
      if (P.pos.y <= arena.top) {
        P.pos.y = arena.top; P.vy = 0;
        diveDust(P.pos.x, arena.top, P.pos.z, 7);
        endDive(true);
      } else if (P.diveT >= DIVE.dur || rim) {
        endDive(false);
      }
      return;
    }
  }

  // ---- normal arena movement (a bit clumsy right after a dive) ----
  const rec = P.diveCool > 0 ? DIVE.rec : 1;
  const maxSpd = 6.35 * rec;
  const tvx = inp.x * maxSpd, tvz = inp.z * maxSpd;
  const acc = (inp.mag > 0.01 ? (P.grounded ? 54 : 30) : (P.grounded ? 48 : 5));
  const dvx = tvx - P.vel.x, dvz = tvz - P.vel.z, dl = Math.hypot(dvx, dvz);
  if (dl > 1e-5) { const st = Math.min(dl, acc * dt); P.vel.x += dvx / dl * st; P.vel.z += dvz / dl * st; }

  if (playing && P.diveBuf > 0 && P.diveCool <= 0 && P.grounded) { startDive(inp); return; }

  let nx = P.pos.x + P.vel.x * dt, nz = P.pos.z + P.vel.z * dt;
  const lim = arena.r - 0.34;
  { const ox = nx - arena.x, oz = nz - arena.z, od = Math.hypot(ox, oz);
    if (od > lim) { nx = arena.x + ox / od * lim; nz = arena.z + oz / od * lim; P.vel.x *= 0.25; P.vel.z *= 0.25; } }
  // do not trample the plant while running around
  if (P.pos.y < D.py + 0.7) {
    const dx = nx - D.px, dz = nz - D.pz, dd = Math.hypot(dx, dz), keep = 0.88;
    if (dd < keep) {
      if (dd > 1e-4) { nx = D.px + dx / dd * keep; nz = D.pz + dz / dd * keep; } else { nx = D.px + keep; }
    }
  }
  P.pos.x = nx; P.pos.z = nz;

  if (!P.grounded) {
    P.vy -= 29 * dt; if (P.vy < -32) P.vy = -32;
    P.pos.y += P.vy * dt;
    P.airTime += dt;
    if (P.pos.y <= arena.top && P.vy <= 0) {
      P.pos.y = arena.top; P.vy = 0; P.grounded = true;
      if (P.airTime > 0.11) { Sound.land(); P.landSquash = Math.min(1, P.airTime * 2.3); }
      P.airTime = 0;
    }
  } else {
    P.pos.y = arena.top;
  }

  P.speed = Math.hypot(P.vel.x, P.vel.z);
  if (inp.mag > 0.05 && P.speed > 0.4) P.targetYaw = Math.atan2(P.vel.x, P.vel.z);
  P.yaw = dampAngle(P.yaw, P.targetYaw, 11, dt);
  if (P.grounded && P.speed > 0.35) {
    P.phase += P.speed * dt * 2.25;
    const idx = Math.floor(P.phase / Math.PI);
    if (idx !== P.stepIdx) { P.stepIdx = idx; Sound.step(); }
  } else {
    P.phase = damp(P.phase, Math.round(P.phase / Math.PI) * Math.PI, 8, dt);
  }
}

/* ---------------------------------------------------------------------
   CAT BURGLAR bonus: arena movement + hoisting the pot overhead
   --------------------------------------------------------------------- */
function updateCatPlayer(dt) {
  const playing = G.state === 'playing';
  const inp = playing ? getInputDir() : { x: 0, z: 0, mag: 0 };
  const arena = C.arena;
  P.sheltered = false; P.coyote = 0; P.guard = 0;
  // hold SHIFT / SPACE / the big touch button to lift the pot overhead
  const holdHoist = playing && !!(keys['shift'] || keys[' '] || touch.hide);
  P.hoist = damp(P.hoist, holdHoist ? 1 : 0, 16, dt);
  if (!holdHoist && P.hoist < 0.01) P.hoist = 0;

  const maxSpd = 6.35 * lerp(1, 0.55, P.hoist);
  const tvx = inp.x * maxSpd, tvz = inp.z * maxSpd;
  const acc = (inp.mag > 0.01 ? (P.grounded ? 54 : 30) : (P.grounded ? 48 : 5)) * lerp(1, 0.9, P.hoist);
  const dvx = tvx - P.vel.x, dvz = tvz - P.vel.z, dl = Math.hypot(dvx, dvz);
  if (dl > 1e-5) { const st = Math.min(dl, acc * dt); P.vel.x += dvx / dl * st; P.vel.z += dvz / dl * st; }

  let nx = P.pos.x + P.vel.x * dt, nz = P.pos.z + P.vel.z * dt;
  const lim = arena.r - 0.34;
  { const ox = nx - arena.x, oz = nz - arena.z, od = Math.hypot(ox, oz);
    if (od > lim) { nx = arena.x + ox / od * lim; nz = arena.z + oz / od * lim; P.vel.x *= 0.25; P.vel.z *= 0.25; } }
  P.pos.x = nx; P.pos.z = nz; P.pos.y = arena.top; P.grounded = true;
  P.speed = Math.hypot(P.vel.x, P.vel.z);
  if (inp.mag > 0.05 && P.speed > 0.4) P.targetYaw = Math.atan2(P.vel.x, P.vel.z);
  P.yaw = dampAngle(P.yaw, P.targetYaw, 11, dt);
  if (P.speed > 0.35) {
    P.phase += P.speed * dt * 2.25;
    const idx = Math.floor(P.phase / Math.PI);
    if (idx !== P.stepIdx) { P.stepIdx = idx; Sound.step(); }
  } else {
    P.phase = damp(P.phase, Math.round(P.phase / Math.PI) * Math.PI, 8, dt);
  }
}

function updatePlayer(dt) {
  if (isDiveMode()) { updateDivePlayer(dt); return; }
  if (isCatMode()) { updateCatPlayer(dt); return; }
  const playing = G.state === 'playing';
  const inp = playing ? getInputDir() : { x: 0, z: 0, mag: 0 };
  const guardHeld = playing && !!(keys['shift'] || touch.hide);
  P.guard = damp(P.guard, guardHeld ? 1 : 0, 13, dt);
  if (!guardHeld && P.guard < 0.01) P.guard = 0;

  const maxSpd = 6.35 * lerp(1, 0.5, P.guard);
  const tvx = inp.x * maxSpd, tvz = inp.z * maxSpd;
  const acc = (inp.mag > 0.01 ? (P.grounded ? 54 : 31) : (P.grounded ? 48 : 5)) * lerp(1, 0.85, P.guard);
  const dvx = tvx - P.vel.x, dvz = tvz - P.vel.z;
  const dl = Math.hypot(dvx, dvz);
  if (dl > 1e-5) {
    const st = Math.min(dl, acc * dt);
    P.vel.x += dvx / dl * st; P.vel.z += dvz / dl * st;
  }
  // jump
  if (P.jumpBuf > 0) P.jumpBuf -= dt;
  if (P.coyote > 0) P.coyote -= dt;
  if (playing && P.jumpBuf > 0 && (P.grounded || P.coyote > 0)) {
    P.vy = 10.4 * lerp(1, 0.84, P.guard);
    P.grounded = false; P.coyote = 0; P.jumpBuf = 0; P.airTime = 0.001;
    Sound.jump();
  }

  // horizontal integration + wall collision
  let nx = P.pos.x + P.vel.x * dt, nz = P.pos.z + P.vel.z * dt;
  for (const p of G.platforms) {
    const dx = nx - p.x, dz = nz - p.z, d = Math.hypot(dx, dz), minD = p.r + 0.24;
    if (d < minD && P.pos.y < p.top - 0.4) {
      if (d > 1e-4) { nx = p.x + dx / d * minD; nz = p.z + dz / d * minD; }
      else { nx = p.x + minD; }
      if (P.vel.x * dx + P.vel.z * dz < 0) { P.vel.x *= 0.15; P.vel.z *= 0.15; }
    }
  }
  P.pos.x = nx; P.pos.z = nz;

  // vertical
  if (!P.grounded) {
    P.vy -= 29 * dt;
    if (P.vy < -32) P.vy = -32;
    const oldY = P.pos.y;
    let ny = oldY + P.vy * dt;
    if (P.vy <= 0) {
      let land = null;
      for (const p of G.platforms) {
        const dx = P.pos.x - p.x, dz = P.pos.z - p.z, rr = p.r - 0.1;
        if (dx * dx + dz * dz <= rr * rr && p.top <= oldY + 0.06 && ny <= p.top) {
          if (!land || p.top > land.top) land = p;
        }
      }
      if (land) {
        P.pos.y = land.top; ny = land.top; P.vy = 0; P.grounded = true;
        if (P.airTime > 0.11) { Sound.land(); P.landSquash = Math.min(1, P.airTime * 2.3); }
        P.airTime = 0; P.coyote = 0;
        P.lastSafe.set(land.x, land.top, land.z);
      } else {
        P.airTime += dt;
      }
    }
    P.pos.y = ny;
  } else {
    let support = null;
    for (const p of G.platforms) {
      const dx = P.pos.x - p.x, dz = P.pos.z - p.z, rr = p.r - 0.015;
      if (dx * dx + dz * dz <= rr * rr && Math.abs(p.top - P.pos.y) < 0.32) {
        if (!support || p.top > support.top) support = p;
      }
    }
    if (!support) { P.grounded = false; P.coyote = 0.12; P.airTime = 0; P.vy = 0; }
    else { P.pos.y = support.top; }
  }

  // fell off the world → plop back onto the last mesa
  if (P.pos.y < -8.5) {
    splash(_v1.set(P.pos.x, P.pos.y + 1.2, P.pos.z), 14, 1.5, false);
    P.pos.copy(P.lastSafe); P.vel.set(0, 0, 0); P.vy = 0; P.grounded = true; P.coyote = 0; P.speed = 0; P.airTime = 0;
    splash(_v1.set(P.pos.x, P.pos.y + 0.05, P.pos.z), 10, 1.1, true);
    Sound.slip();
    flashBlue(0.55); cam.shake = 0.4;
    applyDamage(11, _v1.set(P.pos.x, P.pos.y + 1.2, P.pos.z), false);
    P.hitDip = 1;
    return;
  }

  P.speed = Math.hypot(P.vel.x, P.vel.z);
  // facing
  if (inp.mag > 0.05 && P.speed > 0.4) {
    const ty = Math.atan2(P.vel.x, P.vel.z);
    if (G.state !== 'won' && G.state !== 'lost') P.targetYaw = ty;
  }
  P.yaw = dampAngle(P.yaw, P.targetYaw, 11, dt);
  // gait phase + footsteps
  if (P.grounded && P.speed > 0.35) {
    P.phase += P.speed * dt * 2.25;
    const idx = Math.floor(P.phase / Math.PI);
    if (idx !== P.stepIdx) { P.stepIdx = idx; Sound.step(); }
  } else {
    // settle legs back to neutral
    P.phase = damp(P.phase, Math.round(P.phase / Math.PI) * Math.PI, 8, dt);
  }

  // are we under a canopy?
  P.sheltered = false;
  if (P.grounded) {
    for (const s of G.shelters) {
      if (shelterContains(s, P.pos.x, P.pos.z) && P.pos.y <= s.top + 0.6) { P.sheltered = true; break; }
    }
  }
}

/* ---------------------------------------------------------------------
   Character + plant animation
   --------------------------------------------------------------------- */
const FA = { x: -0.12, z: 1.0, e: -0.34 };
const carryTarget = new T.Vector3(-0.78, 1.21, 0.1);
const guardTargetLocal = new T.Vector3(-0.2, 0.52, 0.44);
const GUARD_L_TARGET = new T.Vector3(-0.04, 0.5, 0.58);
const POLE_CARRY = new T.Vector3(-0.55, -0.75, -0.3);
const POLE_GUARD = new T.Vector3(-1.0, -0.4, -0.25);
const POLE_GUARD_L = new T.Vector3(1.0, -0.8, -0.2);
const _hand = new T.Vector3(), _tgt = new T.Vector3(), _q = new T.Quaternion();
const _qA = new T.Quaternion(), _qB = new T.Quaternion(), _qC = new T.Quaternion(), _qD = new T.Quaternion();
const _ikD = new T.Vector3(), _ikP = new T.Vector3(), _ikU = new T.Vector3(), _ikE = new T.Vector3(), _ikF = new T.Vector3();
const _e1 = new T.Euler();

function solveArmIK(arm, target, pole, L1, L2) {
  const s = arm.shoulder.position;
  _ikD.subVectors(target, s);
  const dist = clamp(_ikD.length(), Math.abs(L1 - L2) + 0.05, L1 + L2 - 0.004);
  _ikD.normalize();
  const cosA = clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1);
  const a = Math.acos(cosA);
  _ikP.copy(pole).addScaledVector(_ikD, -pole.dot(_ikD));
  if (_ikP.lengthSq() < 1e-6) _ikP.set(0, -1, 0).addScaledVector(_ikD, -_ikD.y);
  _ikP.normalize();
  _ikU.copy(_ikD).multiplyScalar(Math.cos(a)).addScaledVector(_ikP, Math.sin(a)).normalize();
  arm.shoulder.quaternion.setFromUnitVectors(DOWN, _ikU);
  _ikE.copy(s).addScaledVector(_ikU, L1);
  _ikF.copy(s).addScaledVector(_ikD, dist).sub(_ikE).normalize();
  _q.copy(arm.shoulder.quaternion).invert();
  _ikF.applyQuaternion(_q);
  arm.elbow.quaternion.setFromUnitVectors(DOWN, _ikF);
}

function updateCharacter(dt) {
  const ch = CH, t = G.clock, st = G.state;
  const catM = isCatMode();
  const wetT = catM ? 0 : 1 - G.dryness / 100;
  P.wet = damp(P.wet, wetT, 7, dt);
  P.landSquash = damp(P.landSquash, 0, 10, dt);
  P.hitDip = damp(P.hitDip, 0, 4.2, dt);

  ch.root.position.copy(P.pos);
  ch.root.rotation.y = P.yaw;

  const dm = isDiveMode();
  const hoist = catM ? clamp(P.hoist, 0, 1) : 0; // CAT BURGLAR: pot held straight overhead
  P.divePose = damp(P.divePose, P.diving ? 1 : 0, P.diving ? 26 : 11, dt);
  const dp = smooth(0, 1, P.divePose);
  // the whole body pitches forward into a horizontal superman dive, lifted off the ground
  ch.body.position.y = dp * DIVE.lift;
  ch.body.rotation.x = dp * (Math.PI / 2 - 0.10 - clamp(P.vy * 0.03, -0.18, 0.14));

  const spN = clamp(P.speed / 6.35, 0, 1);
  const guard = P.guard;
  const mood = st === 'won' ? 1 : (st === 'lost' ? -1 : 0);

  // ---- torso, hips, head ----
  let hunch = (dm || catM) ? 0 : guard * 0.62;
  if (st === 'lost') hunch = 0.34;
  const bob = (P.grounded ? Math.abs(Math.sin(P.phase)) * 0.05 * spN : 0) + Math.sin(t * 2.0) * 0.008;
  ch.hips.position.y = 0.98 - 0.085 * hunch - 0.075 * P.landSquash + bob - hoist * 0.02 - (catM ? 0.11 * (1 - hoist) : 0);
  ch.torso.rotation.x = lerp(hunch + spN * 0.09 + 0.16 * P.landSquash + (mood === 1 ? -0.07 : 0), -0.16, dp) - hoist * 0.22;
  ch.torso.rotation.z = (Math.sin(P.phase) * 0.035 * spN + Math.sin(t * 1.3) * 0.012 + (mood === 1 ? Math.sin(t * 7) * 0.05 : 0)) * (1 - dp) + Math.sin(t * 2.2) * 0.02 * hoist;
  ch.head.rotation.x = lerp(-hunch * 0.55 - spN * 0.06 + (mood === -1 ? 0.38 : 0) + Math.sin(t * 1.7) * 0.02 + (mood === 1 ? -0.18 : 0), -0.92, dp) - hoist * 0.30;
  ch.head.rotation.z = -ch.torso.rotation.z * 0.7;

  // ---- legs ----
  let lh = 0, lk = 0.03, rh = 0, rk = 0.03;
  if (!P.grounded) {
    const up = smooth(-0.3, 0.6, P.vy / 8);
    lh = lerp(-0.3, -0.66, up); lk = lerp(0.5, 1.08, up);
    rh = lerp(0.16, 0.36, up); rk = lerp(0.26, 0.44, up);
  } else if (spN > 0.02) {
    const A = 0.64 * Math.min(1, spN * 1.5);
    const K = Math.min(1, spN * 1.7);
    lh = -Math.sin(P.phase) * A;
    lk = Math.max(0, Math.sin(P.phase - 0.8)) * 1.02 * K + 0.05;
    rh = Math.sin(P.phase) * A;
    rk = Math.max(0, Math.sin(P.phase + Math.PI - 0.8)) * 1.02 * K + 0.05;
  }
  if (st === 'lost') { lh = 0.05; rh = -0.05; lk = 0.1; rk = 0.1; }
  if (dp > 0.001) {
    // legs stretched out behind, tiny flutter
    lh = lerp(lh, -0.10, dp); lk = lerp(lk, 0.07, dp);
    rh = lerp(rh, 0.14, dp); rk = lerp(rk, 0.10, dp);
  }
  ch.legL.hip.rotation.x = damp(ch.legL.hip.rotation.x, lh, 16, dt);
  ch.legL.knee.rotation.x = damp(ch.legL.knee.rotation.x, lk, 16, dt);
  ch.legR.hip.rotation.x = damp(ch.legR.hip.rotation.x, rh, 16, dt);
  ch.legR.knee.rotation.x = damp(ch.legR.knee.rotation.x, rk, 16, dt);
  // slight stance widening
  ch.legL.hip.rotation.z = damp(ch.legL.hip.rotation.z, 0.045 + 0.06 * guard, 10, dt);
  ch.legR.hip.rotation.z = damp(ch.legR.hip.rotation.z, -0.045 - 0.06 * guard, 10, dt);

  // ---- free arm (left): FK for normal states, IK cradling the pot while guarding ----
  let fx, fz, fe;
  if (st === 'lost') { fx = 0.08; fz = 0.14; fe = -0.06; }
  else if (st === 'won') { fx = -0.15; fz = 2.5 + Math.sin(t * 9) * 0.1; fe = -0.08; }
  else if (dm) { fx = -0.12 - Math.sin(P.phase + Math.PI) * 0.42 * spN; fz = 0.24; fe = -0.34; }
  else if (P.grounded) { fx = -0.2 - Math.sin(P.phase + Math.PI) * 0.5 * spN; fz = 0.84; fe = -0.42; }
  else { fx = -0.16; fz = 1.44; fe = -0.14; }
  FA.x = damp(FA.x, fx, 14, dt); FA.z = damp(FA.z, fz, 14, dt); FA.e = damp(FA.e, fe, 14, dt);
  ch.armL.shoulder.rotation.set(FA.x, 0, FA.z);
  ch.armL.elbow.rotation.set(FA.e, 0, 0);
  if (guard > 0.01 && st !== 'lost' && st !== 'won') {
    _qA.copy(ch.armL.shoulder.quaternion); _qB.copy(ch.armL.elbow.quaternion);
    solveArmIK(ch.armL, GUARD_L_TARGET, POLE_GUARD_L, L1_ARM, L2_ARM);
    _qC.copy(ch.armL.shoulder.quaternion); _qD.copy(ch.armL.elbow.quaternion);
    ch.armL.shoulder.quaternion.slerpQuaternions(_qA, _qC, guard);
    ch.armL.elbow.quaternion.slerpQuaternions(_qB, _qD, guard);
  }
  // bonus dive mode: both arms swept back along the body during the dive
  if (dm && st !== 'lost' && st !== 'won') {
    if (dp > 0.01) {
      _tgt.set(0.40, -0.12, -0.03);
      _qA.copy(ch.armL.shoulder.quaternion); _qB.copy(ch.armL.elbow.quaternion);
      solveArmIK(ch.armL, _tgt, POLE_GUARD_L, L1_ARM, L2_ARM);
      _qC.copy(ch.armL.shoulder.quaternion); _qD.copy(ch.armL.elbow.quaternion);
      ch.armL.shoulder.quaternion.slerpQuaternions(_qA, _qC, dp);
      ch.armL.elbow.quaternion.slerpQuaternions(_qB, _qD, dp);
    }
  }

  // ---- plant arm (right, IK) ----
  if (st === 'lost') {
    _tgt.set(-0.44, 0.3, 0.36);
  } else if (st === 'won') {
    _tgt.set(-0.76, 1.37 + Math.sin(t * 8) * 0.035, 0.06);
  } else if (dm) {
    // hand up at the visor, scanning the sky for the next drop
    _tgt.set(-0.175 + Math.sin(t * 1.7) * 0.018, 0.975 + Math.sin(t * 5.5) * 0.014 + bob * 0.4, 0.30);
    _v3.set(-0.40, -0.12, -0.03);
    _tgt.lerp(_v3, dp);
  } else {
    let ax, ay, az;
    if (P.grounded) { ax = -0.78 + Math.sin(t * 1.3) * 0.014; ay = 1.21 + Math.sin(t * 1.9) * 0.022 + bob * 0.55; az = 0.1; }
    else { ax = -0.76; ay = 1.31; az = 0.04; }
    if (hoist > 0.001) {
      // arm straight up, pot overhead
      ax = lerp(ax, -0.20 + Math.sin(t * 1.5) * 0.018, hoist);
      ay = lerp(ay, 1.36 + Math.sin(t * 2.6) * 0.016, hoist);
      az = lerp(az, 0.14, hoist);
    }
    _tgt.set(ax, ay, az);
    if (guard > 0.001) _tgt.lerp(guardTargetLocal, guard);
  }
  _tgt.y -= P.hitDip * 0.18;
  _tgt.x -= P.hitDip * 0.03;
  // clamp to reach
  const sh = ch.armR.shoulder.position;
  _v2.subVectors(_tgt, sh);
  const dl = _v2.length(), maxR = L1_ARM + L2_ARM - 0.012;
  if (dl > maxR) { _v2.multiplyScalar(maxR / dl); _tgt.copy(sh).add(_v2); }
  solveArmIK(ch.armR, _tgt, guard > 0.5 ? POLE_GUARD : POLE_CARRY, L1_ARM, L2_ARM);

  // put the plant in the right hand, upright (bonus mode: it stays potted on the arena)
  ch.root.updateMatrixWorld(true);
  ch.armR.tip.getWorldPosition(_hand);
  const pl = PLANT.group;
  if (dm) {
    pl.position.set(D.px, D.py, D.pz);
    pl.rotation.y = 0.35 + Math.sin(t * 0.35) * 0.05;
    pl.rotation.x = Math.sin(t * 1.6) * 0.02 + P.hitDip * 0.36;
    pl.rotation.z = Math.sin(t * 1.25 + 1) * 0.03 + P.hitDip * 0.12 * Math.sin(t * 23);
  } else {
    pl.position.set(_hand.x, _hand.y - 0.07, _hand.z);
    const cyw = Math.cos(P.yaw), syw = Math.sin(P.yaw);
    const lvx = P.vel.x * cyw - P.vel.z * syw; // right (+ is character's left)
    const lvz = P.vel.x * syw + P.vel.z * cyw; // forward
    pl.rotation.y = P.yaw;
    pl.rotation.x = clamp(-lvz * 0.016, -0.12, 0.12) * (1 - hoist * 0.7) + Math.sin(t * 1.6) * 0.022 - P.hitDip * 0.35 + (st === 'lost' ? 0.25 : 0);
    pl.rotation.z = clamp(lvx * 0.016, -0.12, 0.12) * (1 - hoist * 0.7) + Math.sin(t * 1.25 + 1) * 0.02 + hoist * Math.sin(t * 2.3) * 0.035;
  }
  P.plantPos.copy(pl.position);

  // wetness look: darker, glossier leaves that droop as the plant gets soaked
  const wet = P.wet;
  PLANT.leafMat.color.copy(LEAF_DRY).lerp(LEAF_WET, wet);
  PLANT.leafMat.roughness = lerp(0.62, 0.2, wet);
  PLANT.potMat.color.copy(POT_DRY).lerp(POT_WET, wet);
  PLANT.rimMat.color.copy(RIM_DRY).lerp(RIM_WET, wet);
  PLANT.soilMat.color.copy(SOIL_DRY).lerp(SOIL_WET, wet);
  for (let i = 0; i < PLANT.leaves.length; i++) {
    const lf = PLANT.leaves[i];
    // CAT BURGLAR: every bite takes one leaf (in a fixed order) with a quick shrink
    const bitten = catM && P.leafBite > BITE_ORDER.indexOf(i);
    lf.eaten = damp(lf.eaten || 0, bitten ? 1 : 0, 16, dt);
    const droop = 1 + wet * 0.55 + P.hitDip * 0.3 + (st === 'lost' ? 0.35 : 0) + lf.eaten * 0.25;
    lf.mesh.rotation.x = lf.tilt * droop + Math.sin(t * 2.1 + lf.seed) * 0.022 + (mood === 1 ? -0.08 : 0);
    lf.pivot.rotation.z = Math.sin(t * 1.5 + lf.seed * 2.1) * 0.03;
    lf.pivot.scale.setScalar(Math.max(0.001, (1 - lf.eaten) * (1 - wet * 0.05 - (st === 'lost' ? 0.1 : 0) + (mood === 1 ? 0.05 : 0))));
  }
}

/* ---------------------------------------------------------------------
   Goal pad animation
   --------------------------------------------------------------------- */
function updateGoal(dt) {
  const g = G.goal;
  if (!g) return;
  const t = G.clock;
  g.rays.rotation.y += dt * 0.55;
  g.sun.rotation.z += dt * 0.8;
  g.sun.position.y = 2.55 + Math.sin(t * 2.1) * 0.14;
  g.light.intensity = 20 + Math.sin(t * 3.1) * 5;
  for (const sp of g.sparkles) {
    sp.t = (sp.t + dt * sp.sp) % 1;
    const y = 0.35 + sp.t * 2.5;
    const s = Math.sin(Math.PI * sp.t) * sp.s;
    sp.mesh.visible = s > 0.004;
    sp.mesh.scale.setScalar(Math.max(0.001, s));
    sp.mesh.position.set(sp.x + Math.sin(sp.t * 6 + sp.ph) * 0.22, y, sp.z + Math.cos(sp.t * 5 + sp.ph) * 0.22);
  }
  const pulse = (G.state === 'playing' && P.onGoal > 0.01) ? 1 + Math.sin(t * 20) * 0.02 : 1;
  g.group.scale.setScalar(pulse);
}

/* ---------------------------------------------------------------------
   HUD & overlays
   --------------------------------------------------------------------- */
const OVERLAYS = ['overlay-title', 'overlay-win', 'overlay-lose', 'overlay-pause'];
function showOverlay(id) {
  for (const o of OVERLAYS) $(o).classList.toggle('hidden', o !== id);
  updateTouch();
}
function hideOverlays() {
  for (const o of OVERLAYS) $(o).classList.add('hidden');
  updateTouch();
}
function showHud(v) { $('hud').classList.toggle('hidden', !v); }
function updateTouch() {
  const show = IS_TOUCH && (G.state === 'playing' || G.state === 'intro');
  $('touch').classList.toggle('hidden', !show);
  if (!show) { touch.moveX = 0; touch.moveY = 0; touch.hide = false; touch.joyId = null; $('touch-base').classList.remove('active'); $('touch-knob').style.transform = ''; $('touch-hide').classList.remove('on'); }
}
function updateHud(force) {
  const d = G.dryness;
  const fill = $('meter-fill');
  fill.style.width = clamp(d, 0, 100) + '%';
  const cls = d <= 35 ? 'danger' : (d <= 60 ? 'warn' : '');
  if (fill.className !== cls) fill.className = cls;
  $('meter-pct').textContent = Math.round(d) + '%';
}
let bannerTimer = null, bannerOutTimer = null;
function showBanner(i) {
  const def = LEVELS[i], b = $('banner');
  $('banner-kicker').textContent = IS_BONUS(i) ? 'BONUS MODE' : ('LEVEL ' + (i + 1) + ' / ' + CAMPAIGN + ' · ' + biomeOf(def).name);
  $('banner-title').textContent = def.name;
  $('banner-tip').textContent = def.tip;
  $('banner-tip').classList.toggle('long', IS_BONUS(i));
  b.classList.toggle('long', IS_BONUS(i));
  b.classList.remove('hidden', 'out');
  b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '';
  clearTimeout(bannerTimer); clearTimeout(bannerOutTimer);
  bannerTimer = setTimeout(() => {
    b.classList.add('out');
    bannerOutTimer = setTimeout(() => b.classList.add('hidden'), 480);
  }, 2500);
}
function hideBanner() {
  clearTimeout(bannerTimer); clearTimeout(bannerOutTimer);
  $('banner').classList.add('hidden');
}
let pickerBiome = 'dunes';
function levelsOfBiome(key) {
  const out = [];
  LEVELS.forEach((L, i) => { if (!IS_BONUS(i) && (L.biome || 'dunes') === key) out.push({ L, i }); });
  return out;
}
function currentBiomeKey() {
  const idx = clamp((G.best.unlocked || 1) - 1, 0, CAMPAIGN - 1);
  return (LEVELS[idx] && LEVELS[idx].biome) || 'dunes';
}
function refreshPicker() {
  // biome tabs: the 8 levels of one biome at a time
  const bar = $('biome-bar');
  bar.innerHTML = '';
  BIOME_ORDER.forEach(key => {
    const th = BIOMES[key], lv = levelsOfBiome(key);
    const cleared = lv.filter(o => (G.best.stars[o.i] || 0) > 0).length;
    const locked = !lv.some(o => o.i < G.best.unlocked);
    const tab = document.createElement('button');
    tab.className = 'biome-tab' + (key === pickerBiome ? ' on' : '') + (locked ? ' locked' : '');
    tab.style.setProperty('--bc', th.accent);
    tab.title = th.name + (locked ? ' — locked' : '');
    tab.innerHTML = '<i class="bt-dot"></i><span class="bt-name">' + th.short + '</span><span class="bt-cnt">' + (locked ? '🔒' : cleared + '/' + lv.length) + '</span>';
    tab.addEventListener('click', () => { Sound.init(); Sound.resume(); Sound.click(); pickerBiome = key; refreshPicker(); });
    bar.appendChild(tab);
  });
  const wrap = $('level-picker');
  wrap.innerHTML = '';
  levelsOfBiome(pickerBiome).forEach(({ L, i }) => {
    const unlocked = i < G.best.unlocked;
    const b = document.createElement('button');
    b.className = 'lvl-btn';
    b.disabled = !unlocked;
    const st = G.best.stars[i] || 0;
    const stars = unlocked
      ? [0, 1, 2].map(k => '<span class="' + (k < st ? '' : 'off') + '">★</span>').join('')
      : '· · ·';
    b.innerHTML = '<span class="n">' + (unlocked ? (i + 1) : '🔒') + '</span><span class="st">' + stars + '</span><span class="nm">' + (unlocked ? L.name : 'LOCKED') + '</span>';
    if (unlocked) b.addEventListener('click', () => { Sound.init(); Sound.resume(); Sound.click(); beginPlay(i); });
    wrap.appendChild(b);
  });
  // bonus mode cards (always open, never locked)
  const bs = $('bonus-stars');
  if (bs && BONUS_INDEX >= 0) {
    const st = G.best.stars[BONUS_INDEX] || 0;
    bs.innerHTML = [0, 1, 2].map(k => '<span class="' + (k < st ? '' : 'off') + '">★</span>').join('');
  }
  const cs = $('cat-stars');
  if (cs && CAT_INDEX >= 0) {
    const st = G.best.stars[CAT_INDEX] || 0;
    cs.innerHTML = [0, 1, 2].map(k => '<span class="' + (k < st ? '' : 'off') + '">★</span>').join('');
  }
}

/* ---------------------------------------------------------------------
   Level lifecycle
   --------------------------------------------------------------------- */
function loadLevel(index, mode) {
  G.levelIndex = index;
  const def = LEVELS[index];
  G.def = def;
  if (levelGroup) scene.remove(levelGroup);
  if (bgGroup) scene.remove(bgGroup);
  const th = applyBiome(def.biome);
  levelGroup = new T.Group();
  scene.add(levelGroup);
  G.platforms = def.mesas.map(m => ({ x: m.x, z: m.z, r: m.r, top: m.top }));
  for (const m of def.mesas) levelGroup.add(makeMesa(m, th));
  G.shelters = def.shelters.map(s => {
    levelGroup.add(makeShelter(s, th));
    return { x: s.x, z: s.z, top: s.top, yaw: s.yaw || 0, w: s.w, d: s.d, halfW: s.w / 2 + 0.42, halfD: s.d / 2 + 0.42, roofY: s.top + SHELTER_H + 0.34, eaveY: s.top + SHELTER_H - 0.02, rise: 0.66 };
  });
  if (def.goal) {
    const gp = platformAt(def.goal.x, def.goal.z);
    G.goal = makeGoal(def.goal.x, def.goal.z, gp ? gp.top : 0);
    levelGroup.add(G.goal.group);
  } else {
    G.goal = null;
  }
  bgGroup = buildBackground(def.seed, G.platforms, th);
  scene.add(bgGroup);

  resetFxPools();
  resetDiveState();
  resetCatState();
  // player
  P.pos.set(def.start.x, platformAt(def.start.x, def.start.z) ? platformAt(def.start.x, def.start.z).top : 0, def.start.z);
  P.vel.set(0, 0, 0); P.vy = 0; P.grounded = true; P.coyote = 0; P.jumpBuf = 0; P.airTime = 0;
  P.yaw = def.start.yaw ?? Math.PI; P.targetYaw = P.yaw;
  P.guard = 0; P.hitDip = 0; P.wet = 0; P.onGoal = 0; P.speed = 0; P.phase = 0; P.landSquash = 0; P.stepIdx = 0;
  P.sheltered = false; P.plantPosInit = false;
  P.diving = false; P.diveT = 0; P.diveCool = 0; P.diveBuf = 0; P.divePose = 0; P.diveDirX = 0; P.diveDirZ = 1;
  P.hoist = 0; P.leafBite = 0;
  P.lastSafe.set(def.start.x, P.pos.y, def.start.z);
  FA.x = -0.2; FA.z = 0.84; FA.e = -0.42;
  CH.legL.hip.rotation.set(0, 0, 0.045); CH.legR.hip.rotation.set(0, 0, -0.045);
  CH.legL.knee.rotation.x = 0.03; CH.legR.knee.rotation.x = 0.03;

  // vars
  G.dryness = 100; G.playTime = 0; G.introT = 0; G.endT = 0; G.endShown = false; G.winStars = 0;
  // camera + cloud
  cam.yaw = 0; cam.snap = true; cam.shake = 0;
  cloudReset(mode === 'title');
  cloud.group.visible = !def.cat; // clear skies for the cat fight
  updateCharacter(0.016);
  P.plantPosInit = true;
  updateCamera(0.016);
  updateHud(true);
  const dmL = IS_BONUS(index), catL = isCatMode();
  $('hud-num').textContent = dmL ? '★' : (index + 1);
  $('hud-name').textContent = def.name;
  $('hud-time').textContent = '0:00.0';
  $('meter-label').textContent = catL ? 'PLANT HEALTH' : 'PLANT DRYNESS';
  $('touch').classList.toggle('dive', dmL);
  $('touch-jump').textContent = catL ? 'HOIST' : (dmL ? 'DIVE' : 'JUMP');
  $('touch-hide').textContent = catL ? 'HOIST' : (dmL ? 'DIVE' : 'HUNCH');
  updateDiveHud();
  updateCatHud();
}
function beginPlay(index) {
  Sound.init(); Sound.resume();
  hideBanner();
  for (const o of OVERLAYS) $(o).classList.add('hidden');
  G.state = 'intro';
  loadLevel(index, 'play');
  showHud(true);
  showBanner(index);
  updateTouch();
}
function restartLevel() { Sound.click(); beginPlay(G.levelIndex); }
function showTitle() {
  hideBanner();
  G.state = 'title';
  loadLevel(0, 'title');
  showHud(false);
  for (const o of OVERLAYS) $(o).classList.toggle('hidden', o !== 'overlay-title');
  pickerBiome = currentBiomeKey();
  refreshPicker();
  updateTouch();
  $('overlay-title').querySelector('.card').style.animation = 'none';
  void $('overlay-title').offsetWidth;
  $('overlay-title').querySelector('.card').style.animation = '';
}
function winLevel() {
  if (G.state !== 'playing') return;
  G.state = 'won'; G.endT = 0; G.endShown = false;
  const d = G.dryness;
  const stars = d >= 75 ? 3 : (d >= 50 ? 2 : 1);
  G.winStars = stars;
  G.best.stars[G.levelIndex] = Math.max(G.best.stars[G.levelIndex] || 0, stars);
  if (!IS_BONUS(G.levelIndex)) G.best.unlocked = Math.min(CAMPAIGN, Math.max(G.best.unlocked, G.levelIndex + 2));
  saveProgress();
  Sound.win();
  if (G.goal) burstSparkle(G.goal.x, G.goal.baseY + 1.6, G.goal.z, 34);
  else if (D.active) burstSparkle(D.px, D.py + 1.5, D.pz, 34);
  else if (C.active) burstSparkle(P.plantPos.x, P.plantPos.y + 1.1, P.plantPos.z, 34);
  flashWhite(0.3);
  cam.shake = 0.18;
  updateTouch();
}
function loseLevel() {
  if (G.state !== 'playing') return;
  G.state = 'lost'; G.endT = 0; G.endShown = false;
  const cm = isCatMode();
  $('lose-kicker').textContent = cm ? 'CHOMP' : 'SPLASH';
  $('lose-title').textContent = cm ? 'EATEN!' : 'SOAKED!';
  $('lose-title').className = cm ? 'eaten' : 'blue';
  $('lose-note').textContent = cm ? 'The cat got the plant. Shake it off — there is still a stalk left in the pot.' : 'That cloud had it out for you. Shake it off — the plant believes in you.';
  $('lose-art-rain').classList.toggle('hidden', cm);
  $('lose-art-cat').classList.toggle('hidden', !cm);
  Sound.lose();
  if (cm) flashWhite(0.22); else flashBlue(0.75);
  cam.shake = 0.42;
  updateTouch();
}
function showWinOverlay() {
  const last = G.levelIndex === CAMPAIGN - 1;
  const bonus = IS_BONUS(G.levelIndex);
  const s = G.winStars;
  const best = G.best.stars[G.levelIndex] || 0;
  if (bonus) {
    const catB = !!(G.def && G.def.cat);
    $('win-kicker').textContent = 'BONUS MODE COMPLETE';
    if (catB) {
      $('win-title').textContent = 'PLANT UNEATEN!';
      $('win-stats').textContent = 'Swipes dodged ' + C.blocks + ' / ' + C.total + '  ·  Health left ' + Math.round(G.dryness) + '%  ·  Best ' + '★'.repeat(best) + '☆'.repeat(3 - best);
      $('win-note').textContent = s === 3 ? 'Not a single leaf got chomped. The cat is filing a complaint.' : (s === 2 ? 'A few leaves went missing, but the plant lives to photosynthesize another day.' : 'Half-eaten and still standing. The plant wants a rematch.');
    } else {
      $('win-title').textContent = 'GUARD OF THE YEAR!';
      $('win-stats').textContent = 'Drops blocked ' + D.blocks + ' / ' + D.total + '  ·  Dryness left ' + Math.round(G.dryness) + '%  ·  Best ' + '★'.repeat(best) + '☆'.repeat(3 - best);
      $('win-note').textContent = s === 3 ? 'Not a drop touched a leaf. The cloud is filing a complaint.' : (s === 2 ? 'A few splashes got through, but the plant lives to photosynthesize another day.' : 'Soggy, soaked, and still standing. The plant wants a rematch.');
    }
    $('btn-next').textContent = 'BACK TO MENU';
    $('btn-win-menu').style.display = 'none';
  } else {
    $('win-kicker').textContent = last ? 'ALL MESAS CLEARED' : 'LEVEL ' + (G.levelIndex + 1) + ' OF ' + CAMPAIGN + ' COMPLETE';
    $('win-title').textContent = last ? 'EVERY PLANT DRY!' : 'PLANT STAYED DRY!';
    $('win-stats').textContent = 'Dryness left ' + Math.round(G.dryness) + '%  ·  Time ' + fmtTime(G.playTime) + '  ·  Best ' + '★'.repeat(best) + '☆'.repeat(3 - best);
    $('win-note').textContent = s === 3 ? 'Not a single leaf out of place.' : (s === 2 ? 'A little damp around the edges, but thriving.' : 'Alive! Barely. That cloud almost had it.');
    $('btn-next').textContent = last ? 'BACK TO MENU' : 'NEXT MESA →';
    $('btn-win-menu').style.display = last ? 'none' : '';
  }
  $('win-stars').innerHTML = [0, 1, 2].map(i => i < s ? '<span class="on">★</span>' : '<span class="off">★</span>').join('');
  showOverlay('overlay-win');
}
function togglePause() {
  if (G.state === 'playing' || G.state === 'intro') {
    G.prevState = G.state; G.state = 'paused';
    for (const k in keys) keys[k] = false;
    touch.moveX = 0; touch.moveY = 0; touch.hide = false;
    $('pause-note').textContent = isCatMode() ? 'The cat will wait. Probably.' : 'The cloud will wait. Probably.';
    showOverlay('overlay-pause');
    Sound.rain(0.0);
  } else if (G.state === 'paused') {
    hideOverlays();
    G.state = G.prevState || 'playing';
    updateTouch();
  }
}
function toggleMute() {
  Sound.init();
  const m = !Sound.isMuted();
  Sound.setMuted(m);
  $('btn-mute').classList.toggle('muted', m);
}

/* ---------------------------------------------------------------------
   Simulation step
   --------------------------------------------------------------------- */
function step(dt) {
  // dt is real time; the dive bonus mode slows the simulation down, never the UI or camera
  // state timers
  if (G.state === 'intro') {
    G.introT += dt;
    if (G.introT > 1.9) { G.state = 'playing'; updateTouch(); }
  } else if (G.state === 'playing') {
    G.playTime += dt;
  } else if (G.state === 'won' || G.state === 'lost') {
    G.endT += dt;
    if (!G.endShown) {
      if (G.state === 'won' && G.endT > 1.25) { G.endShown = true; showWinOverlay(); }
      if (G.state === 'lost' && G.endT > 1.05) { G.endShown = true; showOverlay('overlay-lose'); }
    }
  }
  // camera orbit keys
  if (G.state === 'playing' || G.state === 'intro') {
    if (keys['q']) cam.yaw = clamp(cam.yaw + 1.9 * dt, -1.4, 1.4);
    if (keys['e']) cam.yaw = clamp(cam.yaw - 1.9 * dt, -1.4, 1.4);
  }

  // ---- slow motion (bonus dive mode) ----
  const dm = isDiveMode() && D.active;
  let slowVis = false;
  if (dm) {
    if (D.hold > 0) D.hold = Math.max(0, D.hold - dt);
    const want = diveSlowTarget();
    slowVis = G.state === 'playing' && (want || D.hold > 0);
    if (want && !D.slowOn) { D.slowOn = true; Sound.slowIn(); }
    else if (!want && D.slowOn && D.slow < 0.3) { D.slowOn = false; Sound.slowOut(); }
    if (G.state === 'playing' || G.state === 'won') {
      D.slow = damp(D.slow, want ? 1 : 0, want ? 16 : 5.5, dt);
      D.zoom = damp(D.zoom, want ? 1 : 0, want ? 11 : 3.4, dt);
    } else {
      D.slow = damp(D.slow, 0, 8, dt);
      D.zoom = damp(D.zoom, 0, 4, dt);
    }
    // the storm advances on real time while waiting, simulation time while falling
    if (G.state === 'playing' && D.finished) {
      D.winT -= dt;
      if (D.winT <= 0) winLevel();
    }
  } else if (D.slow > 0.001 || D.zoom > 0.001) {
    D.slow = damp(D.slow, 0, 8, dt); D.zoom = damp(D.zoom, 0, 4, dt);
  }
  const sdt = dt * (dm ? lerp(1, G.def.dive.slow, D.slow) : 1);

  // ---- cat burglar (bonus cat mode): after the last swipe the cat gives up ----
  if (C.active && !dm && G.state === 'playing' && C.finished) {
    C.winT -= dt;
    if (C.winT <= 0) winLevel();
  }

  updatePlayer(sdt);
  updateCat(sdt);
  updateCharacter(sdt);
  updateCloud(sdt);
  updateDrops(sdt);
  updateFx(sdt);
  updateAmbient(sdt);
  updateGoal(sdt);
  updateStormMarker(dt);
  updateCamera(dt);

  // goal check
  if (G.state === 'playing' && G.goal) {
    const g = G.goal, dx = P.pos.x - g.x, dz = P.pos.z - g.z;
    if (dx * dx + dz * dz < 1.25 * 1.25 && Math.abs(P.pos.y - g.baseY) < 0.7) {
      P.onGoal += sdt;
      if (P.onGoal > 0.22) winLevel();
    } else {
      P.onGoal = 0;
    }
  }
  // hud
  if (G.state === 'playing' || G.state === 'intro' || G.state === 'won') $('hud-time').textContent = fmtTime(G.playTime);
  const pill = $('shelter-pill');
  if (P.sheltered && G.state === 'playing' && G.dryness > 0) pill.classList.add('on'); else pill.classList.remove('on');
  const sm = $('slowmo-pill');
  if (sm) sm.classList.toggle('on', slowVis);
  $('fx-slow').style.opacity = dm ? (clamp(D.slow, 0, 1) * 0.62).toFixed(3) : '0';
}

/* ---------------------------------------------------------------------
   Input
   --------------------------------------------------------------------- */
function onKeyDown(e) {
  Sound.init(); Sound.resume();
  const k = e.key.toLowerCase();
  if (k === ' ' || k === 'arrowup' || k === 'arrowdown' || k === 'arrowleft' || k === 'arrowright') e.preventDefault();
  if (e.repeat) return;
  keys[k] = true;
  if (k === ' ' || k === 'spacebar') {
    if (G.state === 'playing') { if (isDiveMode()) P.diveBuf = 0.16; else if (!isCatMode()) P.jumpBuf = 0.15; }
  }
  if (k === 'shift' && G.state === 'playing' && isDiveMode()) P.diveBuf = 0.16;
  if (k === 'r') {
    if (G.state === 'playing' || G.state === 'intro' || G.state === 'paused' || G.state === 'won' || G.state === 'lost') restartLevel();
  }
  if (k === 'm') toggleMute();
  if (k === 'escape' || k === 'p') { if (G.state === 'playing' || G.state === 'intro' || G.state === 'paused') togglePause(); }
  if (k === 'enter') {
    const ae = document.activeElement;
    if (ae && ae.tagName === 'BUTTON' && !ae.disabled) return; // let the focused button handle Enter itself
    if (G.state === 'title') { beginPlay(0); }
    else if (G.state === 'won' && G.endShown) { $('btn-next').click(); }
    else if (G.state === 'lost' && G.endShown) { beginPlay(G.levelIndex); }
  }
}
function onKeyUp(e) {
  const k = e.key.toLowerCase();
  keys[k] = false;
}
window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

// drag to turn camera
let drag = null;
canvas.addEventListener('pointerdown', e => {
  Sound.init(); Sound.resume();
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  drag = { id: e.pointerId, x: e.clientX };
  try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  canvas.classList.add('dragging');
});
canvas.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x; drag.x = e.clientX;
  if (G.state === 'playing' || G.state === 'intro' || G.state === 'won') cam.yaw = clamp(cam.yaw - dx * 0.006, -1.4, 1.4);
});
const endDrag = e => { if (drag && e.pointerId === drag.id) { drag = null; canvas.classList.remove('dragging'); } };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

// touch controls
const zone = $('touch-zone'), tbase = $('touch-base'), tknob = $('touch-knob');
let joyCX = 0, joyCY = 0;
zone.addEventListener('pointerdown', e => {
  e.preventDefault(); Sound.init(); Sound.resume();
  if (G.state !== 'playing') return;
  touch.joyId = e.pointerId;
  try { zone.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  const r = zone.getBoundingClientRect();
  joyCX = e.clientX; joyCY = e.clientY;
  tbase.style.left = (e.clientX - r.left) + 'px';
  tbase.style.top = (e.clientY - r.top) + 'px';
  tbase.style.bottom = 'auto';
  tbase.classList.add('active');
  tknob.style.transform = 'translate(0,0)';
});
zone.addEventListener('pointermove', e => {
  if (e.pointerId !== touch.joyId) return;
  let dx = e.clientX - joyCX, dy = e.clientY - joyCY;
  const d = Math.hypot(dx, dy), max = 46;
  if (d > max) { dx *= max / d; dy *= max / d; }
  tknob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
  touch.moveX = dx / max; touch.moveY = dy / max;
});
const endJoy = e => {
  if (e.pointerId !== touch.joyId) return;
  touch.joyId = null; touch.moveX = 0; touch.moveY = 0;
  tbase.classList.remove('active'); tknob.style.transform = 'translate(0,0)';
};
zone.addEventListener('pointerup', endJoy);
zone.addEventListener('pointercancel', endJoy);
const tjump = $('touch-jump'), thide = $('touch-hide');
tjump.addEventListener('pointerdown', e => { e.preventDefault(); Sound.init(); Sound.resume(); if (G.state === 'playing') { if (isDiveMode()) P.diveBuf = 0.16; else if (isCatMode()) touch.hide = true; else P.jumpBuf = 0.15; } tjump.classList.add('on'); });
['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => tjump.addEventListener(ev, () => { tjump.classList.remove('on'); if (isCatMode()) touch.hide = false; }));
thide.addEventListener('pointerdown', e => { e.preventDefault(); Sound.init(); Sound.resume(); if (isDiveMode()) { if (G.state === 'playing') P.diveBuf = 0.16; } else touch.hide = true; thide.classList.add('on'); });
['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => thide.addEventListener(ev, () => { touch.hide = false; thide.classList.remove('on'); }));

// buttons
function bind(id, fn) {
  const el = $(id);
  el.addEventListener('click', e => { Sound.init(); Sound.resume(); fn(e); try { el.blur(); } catch (err) { /* ignore */ } });
}
bind('btn-start', () => { Sound.click(); beginPlay(0); });
bind('btn-bonus', () => { Sound.click(); beginPlay(BONUS_INDEX); });
bind('btn-cat', () => { Sound.click(); beginPlay(CAT_INDEX); });
bind('btn-next', () => { Sound.click(); if (IS_BONUS(G.levelIndex) || G.levelIndex >= CAMPAIGN - 1) showTitle(); else beginPlay(G.levelIndex + 1); });
bind('btn-win-replay', () => { Sound.click(); beginPlay(G.levelIndex); });
bind('btn-win-menu', () => { Sound.click(); showTitle(); });
bind('btn-retry', () => { Sound.click(); beginPlay(G.levelIndex); });
bind('btn-lose-menu', () => { Sound.click(); showTitle(); });
bind('btn-resume', () => { Sound.click(); togglePause(); });
bind('btn-pause-replay', () => { Sound.click(); hideOverlays(); G.state = 'paused'; beginPlay(G.levelIndex); });
bind('btn-pause-menu', () => { Sound.click(); showTitle(); });
bind('btn-mute', () => toggleMute());
bind('btn-pause', () => { Sound.click(); togglePause(); });
bind('btn-restart', () => { if (G.state !== 'title' && G.state !== 'paused') restartLevel(); });

/* ---------------------------------------------------------------------
   Resize + main loop
   --------------------------------------------------------------------- */
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / Math.max(1, h);
  // keep the cloud in frame on narrow/portrait screens
  BASE_FOV = w / h < 0.8 ? 68 : (w / h < 1.2 ? 62 : 58);
  camera.fov = BASE_FOV;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

let lastNow = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - lastNow) / 1000;
  lastNow = now;
  if (!(dt > 0)) dt = 0.016;
  if (dt > 0.05) dt = 0.05;
  if (G.state !== 'paused') {
    G.clock += dt;
    step(dt);
  }
  renderer.render(scene, camera);
}

/* ---------------------------------------------------------------------
   Boot
   --------------------------------------------------------------------- */
function boot() {
  resize();
  buildCharacter();
  buildPlant();
  buildCat();
  cloud.group = buildCloud().group;
  cloud.mat = cloud.group.children[0].material;
  loadProgress();
  // hide touch buttons until we are actually playing
  $('touch').classList.add('hidden');
  showTitle();
  requestAnimationFrame(frame);
}
boot();

// tiny debug handle (handy for tinkering in the console)
window.__KID = { build: 'v18', G, P, cam, cloud, LEVELS, BIOMES, BIOME_ORDER, beginPlay, showTitle, winLevel, loseLevel, spawnRainDrop, step, applyBiome, refreshPicker, loadProgress, saveProgress, cfg: { CAM_DIST, CAM_HEIGHT, LOOK_Y, SHELTER_H }, scene, camera, keys, touch, D, DIVE, IS_BONUS, BONUS_INDEX, CAT_INDEX, CAMPAIGN, startDive, spawnStormDrop, resolveStormDrop, resetDiveState, C, CAT, CAT_RIG, buildCat, resetCatState, updateCat, catResolve, catBite, isCatMode, updateCatHud };
})();
