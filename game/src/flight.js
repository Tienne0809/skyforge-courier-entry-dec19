// Skyforge Courier — flight model. A friendly arcade model with honest
// habits: energy trades height for speed, stalls bite, wind pushes, the
// ground is unforgiving, and a gentle touchdown on the strip is rewarded.
import { terrainHeight, RUNWAY } from "./world.js";

export const PLANE = {
  stallSpeed: 24,        // m/s
  maxSpeed: 118,
  rotateSpeed: 31,
  maxThrottle: 1,
};

export function newFlight() {
  return {
    x: 0, y: 29.2, z: 268,          // on the Ember Isle strip, facing north
    heading: 0, pitch: 0, roll: 0,  // radians; heading 0 = north, pitch + = nose up
    speed: 0, throttle: 0, vy: 0,
    gear: true, flaps: false, brake: false,
    airborne: false, crashed: false, landed: false,
    propAngle: 0, gForce: 1, stall: false, windX: 1.7, windZ: -0.8,
    touchdown: null,
  };
}

// controls: {pitch:-1..1, roll:-1..1, yaw:-1..1, throttleDelta, brake}
export function stepFlight(f, c, dt) {
  if (f.crashed) return;
  f.throttle = clamp(f.throttle + c.throttleDelta * dt * 0.55, 0, 1);
  f.brake = !!c.brake;
  const authority = clamp(f.speed / 46, 0.12, 1); // surfaces need airflow
  const pitchRate = 0.62 * authority * (f.flaps ? 1.12 : 1);
  const rollRate = 1.55 * authority;
  f.pitch = clamp(f.pitch + c.pitch * pitchRate * dt, -0.72, 0.66);
  f.roll = clamp(f.roll + c.roll * rollRate * dt, -1.25, 1.25);
  if (Math.abs(c.roll) < 0.05) f.roll *= Math.pow(0.42, dt);       // dihedral settles her
  if (Math.abs(c.pitch) < 0.05 && f.airborne) {
    const trim = clamp((f.speed - 52) * 0.0016, -0.05, 0.1);       // speed stability
    f.pitch += (trim - f.pitch) * Math.min(1, dt * 0.7);
  }
  // Turning: bank turns the nose; rudder helps on the ground and in slips.
  const turn = (f.airborne ? Math.tan(clamp(f.roll, -1.1, 1.1)) * 9.81 / Math.max(26, f.speed) : 0)
    + c.yaw * (f.airborne ? 0.11 * authority : clamp(f.speed / 22, 0, 1) * 0.5);
  f.heading = wrapAngle(f.heading + turn * dt);
  f.gForce = 1 / Math.max(0.32, Math.cos(f.roll)) + Math.max(0, c.pitch) * authority * 0.7;

  // Energy: thrust - drag - gravity along the flight path.
  const dragK = f.gear ? 0.00042 : 0.00030;
  const flapDrag = f.flaps ? 0.00022 : 0;
  const thrust = f.throttle * 15.5;
  const drag = (dragK + flapDrag) * f.speed * f.speed + (f.brake && !f.airborne ? 7.5 : 0);
  const gravityAlong = f.airborne ? 9.81 * Math.sin(f.pitch) : 0;
  f.speed = clamp(f.speed + (thrust - drag - gravityAlong) * dt, 0, PLANE.maxSpeed + 22);
  f.stall = f.airborne && f.speed < PLANE.stallSpeed + (f.flaps ? -4 : 0);
  if (f.stall) f.pitch = Math.max(-0.55, f.pitch - dt * 0.55); // nose drops, as it should

  const groundY = Math.max(0, terrainHeight(f.x, f.z));
  const liftOff = f.speed >= PLANE.rotateSpeed - (f.flaps ? 5 : 0) && f.pitch > 0.045;
  if (!f.airborne && liftOff && f.y <= groundY + 4) f.airborne = true;

  const climb = f.airborne
    ? Math.sin(f.pitch) * f.speed * (f.stall ? 0.25 : 1) - (f.stall ? 7.5 : 0)
      + (f.flaps && f.speed > 30 ? 0.35 : 0)
    : 0;
  f.vy = climb;
  const horiz = Math.cos(f.pitch) * f.speed;
  f.x += (Math.sin(f.heading) * horiz + f.windX * (f.airborne ? 1 : 0.15)) * dt;
  f.z += (-Math.cos(f.heading) * horiz + f.windZ * (f.airborne ? 1 : 0.15)) * dt;
  f.y += climb * dt;
  f.propAngle += dt * (4 + f.throttle * 46 + f.speed * 0.12);

  // Ground contact.
  const gy = Math.max(0, terrainHeight(f.x, f.z));
  const wheelY = gy + 3.2;
  if (f.y <= wheelY) {
    const sink = -f.vy;
    const onStrip = Math.abs(f.x - RUNWAY.x) < RUNWAY.width / 2 + 6
      && Math.abs(f.z - RUNWAY.z) < RUNWAY.length / 2;
    const aligned = Math.abs(wrapAngle(f.heading)) < 0.35 || Math.abs(Math.abs(wrapAngle(f.heading)) - Math.PI) < 0.35;
    if (f.airborne && (!onStrip || sink > 6.5 || Math.abs(f.roll) > 0.42 || f.speed > 62)) {
      f.crashed = true; f.y = wheelY; f.speed = 0;
      f.touchdown = { ok: false, sink, onStrip, aligned, speed: f.speed };
      return;
    }
    if (f.airborne && onStrip) {
      f.landed = true;
      f.touchdown = { ok: true, sink, onStrip, aligned, speed: f.speed,
        grade: sink < 1.2 && aligned ? "Butter-smooth" : sink < 2.6 ? "Firm and fair" : "An arrival, of sorts" };
    }
    f.airborne = false; f.y = wheelY;
    f.pitch *= Math.pow(0.02, dt); f.roll *= Math.pow(0.02, dt);
    if (f.throttle < 0.04) f.speed = Math.max(0, f.speed - dt * 3.2); // rolling resistance
  }
  if (f.y > 2400) { f.y = 2400; f.pitch = Math.min(f.pitch, 0); } // soft ceiling
}

export function headingDeg(f) {
  return ((f.heading * 180 / Math.PI) % 360 + 360) % 360;
}
export function compassPoint(deg) {
  const pts = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return pts[Math.round(deg / 45) % 8];
}
export function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
