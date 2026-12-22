// Lantern GP sound: every noise is a WebAudio oscillator, no audio files.
// The context is created on the first key press or click (browser autoplay
// rules), and every effect is a short envelope so nothing can drone on.

let ctx = null;
let engineOsc = null;
let engineGain = null;
let muted = false;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  } catch { ctx = null; return; }
  engineOsc = ctx.createOscillator();
  engineGain = ctx.createGain();
  engineOsc.type = 'sawtooth';
  engineOsc.frequency.value = 60;
  engineGain.gain.value = 0;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 420;
  engineOsc.connect(filter).connect(engineGain).connect(ctx.destination);
  engineOsc.start();
}

export function setMuted(value) {
  muted = value;
  if (engineGain && ctx) engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
}
export function isMuted() { return muted; }

// Engine pitch follows the player's speed; silent on menus and when muted.
export function engine(speedRatio, racing) {
  if (!ctx || !engineOsc) return;
  const t = ctx.currentTime;
  const target = muted || !racing ? 0 : 0.014 + speedRatio * 0.018;
  engineGain.gain.setTargetAtTime(target, t, 0.08);
  engineOsc.frequency.setTargetAtTime(58 + speedRatio * 165, t, 0.06);
}

function tone(freq, dur, type = 'sine', vol = 0.12, slideTo = null, delay = 0) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

export const sfx = {
  count(final) { tone(final ? 880 : 440, final ? 0.5 : 0.18, 'square', 0.09); },
  pickup() { tone(660, 0.09, 'sine', 0.12); tone(990, 0.14, 'sine', 0.12, null, 0.07); },
  boost() { tone(220, 0.45, 'sawtooth', 0.07, 880); },
  driftSpark() { tone(1250, 0.16, 'triangle', 0.08, 1750); },
  launch() { tone(500, 0.25, 'square', 0.06, 180); },
  splat() { tone(320, 0.3, 'sine', 0.16, 70); },
  shield() { tone(520, 0.3, 'sine', 0.1, 780); },
  bump() { tone(120, 0.12, 'triangle', 0.14, 60); },
  lap() { tone(784, 0.12, 'square', 0.08); tone(1046, 0.2, 'square', 0.08, null, 0.11); },
  finish() {
    [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.32, 'triangle', 0.13, null, i * 0.16));
  },
  click() { tone(700, 0.06, 'sine', 0.08); },
};
