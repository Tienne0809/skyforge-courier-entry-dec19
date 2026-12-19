// Skyforge Courier — procedural WebAudio: engine, wind, ring chimes, thuds.
// No audio files; everything is synthesised and starts on first input.
let ctx = null, engineOsc = null, engineGain = null, windSrc = null, windGain = null, muted = false;

export function ensureAudio() {
  if (ctx) { if (ctx.state === "suspended") ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = ctx.createOscillator(); engineOsc.type = "sawtooth"; engineOsc.frequency.value = 55;
    const engineFilter = ctx.createBiquadFilter(); engineFilter.type = "lowpass"; engineFilter.frequency.value = 420;
    engineGain = ctx.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(engineFilter).connect(engineGain).connect(ctx.destination);
    engineOsc.start();
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    windSrc = ctx.createBufferSource(); windSrc.buffer = buf; windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter(); windFilter.type = "bandpass"; windFilter.frequency.value = 700; windFilter.Q.value = 0.6;
    windGain = ctx.createGain(); windGain.gain.value = 0;
    windSrc.connect(windFilter).connect(windGain).connect(ctx.destination);
    windSrc.start();
  } catch { ctx = null; }
}

export function setMuted(m) {
  muted = m;
  if (ctx && muted) { engineGain.gain.value = 0; windGain.gain.value = 0; }
  return muted;
}
export function isMuted() { return muted; }

export function updateAudio(f) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  engineOsc.frequency.setTargetAtTime(48 + f.throttle * 88 + f.speed * 0.35, t, 0.08);
  engineGain.gain.setTargetAtTime(0.015 + f.throttle * 0.075, t, 0.1);
  windGain.gain.setTargetAtTime(Math.min(0.11, Math.max(0, (f.speed - 26)) * 0.0016), t, 0.15);
}

function tone(freq, dur, type = "sine", gain = 0.16, when = 0) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + when;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t0); o.stop(t0 + dur + 0.05);
}
export function ringChime(combo) {
  const base = 660 + Math.min(combo, 6) * 60;
  tone(base, 0.34, "sine", 0.18); tone(base * 1.5, 0.42, "sine", 0.14, 0.09);
}
export function thud() { tone(64, 0.4, "triangle", 0.3); tone(42, 0.55, "sine", 0.32, 0.03); }
export function fanfare() {
  [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.5, "triangle", 0.17, i * 0.14));
}
export function click() { tone(880, 0.07, "square", 0.05); }
