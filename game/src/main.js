// Skyforge Courier — game loop, input, mission logic and screenshot poses.
// Fly the gold rings in order over the Skyforge Isles, then land on the
// Ember Isle strip. Score rewards clean ring centres, speed and a gentle
// touchdown; the clock and the terrain keep you honest.
import { newFlight, stepFlight, clamp, wrapAngle } from "./flight.js";
import { RINGS, terrainHeight } from "./world.js";
import { renderScene, fmtTime } from "./render.js";
import { ensureAudio, updateAudio, ringChime, thud, fanfare, click, setMuted, isMuted } from "./audio.js";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const params = new URLSearchParams(location.search);
const shot = params.get("shot");

const game = {
  screen: "title", camera: "chase", ringIndex: 0, score: 0, time: 0,
  combo: 0, toast: "", toastUntil: 0, resultLines: [],
  best: Number(localStorage.getItem("skyforge-best") || 0) || 0,
  startedAt: 0, ringsFlown: 0,
};
let flight = newFlight();
const keys = new Set();
let mouse = { x: 0.5, y: 0.5, active: false };
let lastRingPos = null;

function toast(msg, now) { game.toast = msg; game.toastUntil = now + 3.4; }

function reset(toTitle = false) {
  flight = newFlight();
  game.ringIndex = 0; game.score = 0; game.time = 0; game.combo = 0;
  game.ringsFlown = 0; game.resultLines = []; lastRingPos = null;
  game.screen = toTitle ? "title" : "fly";
  if (!toTitle) toast("Full throttle (W), rotate at 60 kt — follow the gold arrow!", performance.now() / 1000);
}

function controls() {
  const c = { pitch: 0, roll: 0, yaw: 0, throttleDelta: 0, brake: false };
  if (keys.has("arrowup")) c.pitch -= 1;      // stick forward = nose down
  if (keys.has("arrowdown")) c.pitch += 1;    // pull back = climb
  if (keys.has("arrowleft") || keys.has("a")) c.roll -= 1;
  if (keys.has("arrowright") || keys.has("d")) c.roll += 1;
  if (keys.has("q")) c.yaw -= 1;
  if (keys.has("e")) c.yaw += 1;
  if (keys.has("w") || keys.has("shift")) c.throttleDelta += 1;
  if (keys.has("s") || keys.has("control")) c.throttleDelta -= 1;
  if (keys.has("b") || keys.has(" ")) c.brake = true;
  if (mouse.active && game.screen === "fly") {
    const dx = (mouse.x - 0.5) * 2, dy = (mouse.y - 0.5) * 2;
    if (Math.abs(dx) > 0.08) c.roll += clamp(dx * 1.15, -1, 1);
    if (Math.abs(dy) > 0.08) c.pitch += clamp(dy * 0.95, -1, 1); // mouse down = pull up
  }
  c.pitch = clamp(c.pitch, -1, 1); c.roll = clamp(c.roll, -1, 1);
  return c;
}

function checkRing(now) {
  if (game.ringIndex >= RINGS.length) return;
  const ring = RINGS[game.ringIndex];
  // Signed distance through the ring plane; crossing near the centre scores.
  const nx = Math.sin(ring.heading), nz = -Math.cos(ring.heading);
  const dNow = (flight.x - ring.x) * nx + (flight.z - ring.z) * nz;
  if (lastRingPos !== null && lastRingPos < 0 && dNow >= 0) {
    const radial = Math.hypot(flight.x - ring.x, flight.y - ring.y, flight.z - ring.z);
    const offPlane = Math.abs(dNow);
    const inDisc = Math.sqrt(Math.max(0, radial * radial - offPlane * offPlane));
    if (inDisc < ring.r) {
      const centred = 1 - inDisc / ring.r;
      game.combo += 1;
      const points = Math.round(600 + centred * 900 + game.combo * 120 + flight.speed * 2);
      game.score += points; game.ringsFlown += 1; game.ringIndex += 1;
      ringChime(game.combo);
      toast(game.ringIndex >= RINGS.length
        ? `✦ ${ring.label} +${points} — route complete! Land on the Ember strip.`
        : `✦ ${ring.label} +${points}${centred > 0.72 ? " — dead centre!" : ""}`, now);
      lastRingPos = null;
      return;
    }
  }
  lastRingPos = dNow;
}

function finishRun(now) {
  const td = flight.touchdown;
  if (flight.crashed) {
    thud();
    game.screen = "crashed";
    const why = td && !td.onStrip ? "You put her down off the strip."
      : td && td.sink > 6.5 ? `Sink rate ${td.sink.toFixed(1)} m/s was too much for the gear.`
      : "The isles are beautiful and completely unforgiving.";
    game.resultLines = [
      why,
      `Rings flown ${game.ringsFlown}/${RINGS.length} · Score ${game.score} · Time ${fmtTime(game.time)}`,
      "Tip: flaps (F), gear down (G), 65–75 kt over the fence, flare gently.",
    ];
    return;
  }
  if (flight.landed && flight.speed < 4 && game.ringIndex >= RINGS.length) {
    const landingBonus = td.grade === "Butter-smooth" ? 1500 : td.grade === "Firm and fair" ? 900 : 450;
    const timeBonus = Math.max(0, Math.round(2400 - game.time * 6));
    game.score += landingBonus + timeBonus;
    if (game.score > game.best) {
      game.best = game.score;
      try { localStorage.setItem("skyforge-best", String(game.best)); } catch { /* private mode */ }
    }
    fanfare();
    game.screen = "done";
    game.resultLines = [
      `Touchdown: ${td.grade} (sink ${td.sink.toFixed(1)} m/s) — landing bonus ${landingBonus}.`,
      `Route time ${fmtTime(game.time)} — time bonus ${timeBonus}.`,
      `FINAL SCORE ${game.score}   ·   Best ${game.best}`,
      game.score > 12000 ? "The isles name a wind after you. Courier legend." :
      game.score > 9000 ? "A route the old pilots will talk about." : "Delivered. The next route can be cleaner.",
    ];
  } else if (flight.landed && flight.speed < 4 && game.ringIndex < RINGS.length && game.time > 20) {
    toast(`Down safe — but ${RINGS.length - game.ringIndex} ring(s) still wait. Take off again!`, now);
    flight.landed = false;
  }
}

let prev = performance.now();
function frame(nowMs) {
  const now = nowMs / 1000;
  const dt = clamp((nowMs - prev) / 1000, 0, 0.05);
  prev = nowMs;
  if (game.screen === "fly") {
    game.time += dt;
    const c = controls();
    // Two physics substeps keep ground contact stable at low frame rates.
    stepFlight(flight, c, dt / 2);
    stepFlight(flight, c, dt / 2);
    checkRing(now);
    finishRun(now);
    updateAudio(flight);
    if (flight.y < Math.max(0, terrainHeight(flight.x, flight.z)) + 26 && flight.airborne && !flight.crashed) {
      if (!game.lowWarned || now - game.lowWarned > 6) { toast("⚠ Terrain — climb!", now); game.lowWarned = now; }
    }
  } else if (game.screen === "title") {
    // Attract mode: a slow autopilot circuit so the title still flies.
    flight.heading += dt * 0.055;
    flight.pitch = 0.03 + Math.sin(now * 0.24) * 0.035;
    flight.roll = 0.34;
    flight.speed = 64; flight.throttle = 0.72; flight.airborne = true;
    flight.x += Math.sin(flight.heading) * flight.speed * dt;
    flight.z += -Math.cos(flight.heading) * flight.speed * dt;
    flight.y += (300 - flight.y) * dt * 0.4;
    flight.propAngle += dt * 34;
  }
  renderScene(ctx, flight, game, now);
  requestAnimationFrame(frame);
}

// ---- Input
addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
  ensureAudio();
  if (k === "enter") {
    if (game.screen === "title" || game.screen === "done" || game.screen === "crashed") { click(); reset(false); }
    return;
  }
  if (k === "r" && game.screen !== "title") { reset(false); return; }
  if (k === "p") {
    if (game.screen === "fly") { game.screen = "paused"; game.resultLines = [`Ring ${Math.min(game.ringIndex + 1, RINGS.length)}/${RINGS.length} · Score ${game.score} · Time ${fmtTime(game.time)}`]; }
    else if (game.screen === "paused") game.screen = "fly";
    return;
  }
  if (k === "c") { game.camera = game.camera === "chase" ? "cockpit" : "chase"; click(); return; }
  if (k === "f") { flight.flaps = !flight.flaps; click(); return; }
  if (k === "g") { if (flight.airborne) flight.gear = !flight.gear; click(); return; }
  if (k === "m") { setMuted(!isMuted()); toast(isMuted() ? "Sound off" : "Sound on", performance.now() / 1000); return; }
  keys.add(k);
});
addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener("mousemove", (e) => {
  const r = canvas.getBoundingClientRect();
  mouse.x = (e.clientX - r.left) / r.width;
  mouse.y = (e.clientY - r.top) / r.height;
  mouse.active = true;
});
canvas.addEventListener("mouseleave", () => { mouse.active = false; });
canvas.addEventListener("click", () => {
  ensureAudio();
  if (game.screen === "title" || game.screen === "done" || game.screen === "crashed") reset(false);
});

// ---- Deterministic screenshot poses (?shot=...): real renders of this code
// in composed flight states, used for the entry screenshots.
function pose(name) {
  game.screen = "fly";
  const f = flight;
  if (name === "chase") {
    // Banking over Ember Town toward the first ring, runway below-left.
    Object.assign(f, { x: 520, y: 252, z: -160, heading: -0.26, pitch: 0.03, roll: 0.3,
      speed: 68, throttle: 0.76, airborne: true, gear: false, vy: 3.1, propAngle: 0.7 });
    game.ringIndex = 0; game.score = 0; game.time = 42;
  } else if (name === "cockpit") {
    // On final approach: strip ahead, instruments lit, gear and flaps down.
    Object.assign(f, { x: 14, y: 90, z: 570, heading: -0.02, pitch: -0.05, roll: 0.04,
      speed: 36, throttle: 0.34, airborne: true, gear: true, flaps: true, vy: -2.1, propAngle: 0.65 });
    game.camera = "cockpit"; game.ringIndex = 8; game.score = 9840; game.time = 386;
  } else if (name === "ring") {
    // Threading the Harbour Ring above Gullhaven Port.
    const ring = RINGS[2];
    Object.assign(f, { x: ring.x - Math.sin(ring.heading) * 330, y: ring.y + 14,
      z: ring.z + Math.cos(ring.heading) * 330, heading: ring.heading, pitch: 0.02, roll: 0.3,
      speed: 79, throttle: 0.84, airborne: true, gear: false, vy: 1.6 });
    game.ringIndex = 2; game.score = 4210; game.time = 151; game.combo = 2;
  } else if (name === "title") {
    game.screen = "title";
    Object.assign(f, { x: -700, y: 300, z: 900, heading: 0.7, pitch: 0.04, roll: 0.34,
      speed: 64, throttle: 0.72, airborne: true, gear: false });
  } else if (name === "peaks") {
    // High over Kestrel Peak, snow caps and the Anvil beyond.
    Object.assign(f, { x: -850, y: 820, z: -450, heading: -0.72, pitch: -0.02, roll: -0.2,
      speed: 84, throttle: 0.88, airborne: true, gear: false, vy: 0.8, propAngle: 1.1 });
    game.ringIndex = 5; game.score = 7310; game.time = 264;
  }
  game.toast = ""; game.toastUntil = 0;
  renderScene(ctx, flight, game, 12.5);
}
if (shot) {
  pose(shot);
  // Hold the composed frame still for the camera.
  setInterval(() => pose(shot), 400);
} else {
  requestAnimationFrame(frame);
}
