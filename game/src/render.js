// Skyforge Courier — software 3D renderer on a 2D canvas.
// Painter's-algorithm terrain mesh, shaded facets, billboard clouds, a
// modelled chase plane and a lit cockpit. No images, no libraries: every
// pixel is drawn from the world functions, so screenshots are honest renders.
import { terrainHeight, biomeColor, TOWNS, townBuildings, RINGS, CLOUDS, LANDMARKS, RUNWAY, ISLANDS } from "./world.js";
import { clamp, headingDeg, compassPoint, wrapAngle } from "./flight.js";

const W = 1280, H = 800;
const SUN = norm([-0.55, 0.72, -0.42]);
const BUILDINGS = TOWNS.flatMap(t => townBuildings(t).map(b => ({ ...b, base: t.h })));
const ROOFS = [[168, 74, 52], [96, 110, 128], [142, 96, 58], [84, 120, 96], [150, 84, 84]];
const WALLS = [[232, 220, 196], [216, 198, 170], [240, 232, 214], [204, 188, 164], [226, 208, 182]];

function norm(v) { const l = Math.hypot(...v) || 1; return v.map(x => x / l); }
function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function shade(c, k, fog, fogC) {
  const r = c[0] * k, g = c[1] * k, b = c[2] * k;
  return `rgb(${Math.round(r + (fogC[0] - r) * fog)},${Math.round(g + (fogC[1] - g) * fog)},${Math.round(b + (fogC[2] - b) * fog)})`;
}

// Camera basis from the flight state. Chase sits behind/above the tail;
// cockpit sits at the pilot's eyes, slightly above the nose.
export function makeCamera(f, mode, t) {
  const fwd = [Math.sin(f.heading) * Math.cos(f.pitch), Math.sin(f.pitch), -Math.cos(f.heading) * Math.cos(f.pitch)];
  const right0 = norm(cross(fwd, [0, 1, 0]));
  const up0 = cross(right0, fwd);
  const cr = Math.cos(-f.roll), sr = Math.sin(-f.roll);
  const right = right0.map((v, i) => v * cr + up0[i] * sr);
  const up = up0.map((v, i) => v * cr - right0[i] * sr);
  let pos;
  if (mode === "cockpit") {
    pos = [f.x + fwd[0] * 2.2 + up[0] * 2.4, f.y + 2.4 + fwd[1] * 2.2, f.z + fwd[2] * 2.2 + up[2] * 2.4];
  } else {
    const back = 34, lift = 10.5;
    pos = [f.x - fwd[0] * back + up[0] * lift, f.y - fwd[1] * back + lift * Math.cos(f.roll), f.z - fwd[2] * back + up[2] * lift];
    const gy = Math.max(0, terrainHeight(pos[0], pos[2])) + 4;
    if (pos[1] < gy) pos[1] = gy;
  }
  const focal = mode === "cockpit" ? 880 : 820;
  return { pos, fwd, right, up, focal, mode };
}

function projector(cam) {
  return (p) => {
    const d = sub(p, cam.pos);
    const z = dot(d, cam.fwd);
    if (z < 2) return null;
    const x = dot(d, cam.right), y = dot(d, cam.up);
    return [W / 2 + x / z * cam.focal, H / 2 - y / z * cam.focal, z];
  };
}

export function renderScene(ctx, f, game, t) {
  const cam = makeCamera(f, game.camera, t);
  const project = projector(cam);
  drawSky(ctx, cam, f, t);
  drawSea(ctx, cam);
  const polys = [];
  collectTerrain(polys, cam, f);
  collectRunway(polys, cam);
  collectBuildings(polys, cam);
  collectLandmarks(polys, cam, t);
  collectRings(polys, cam, game, t);
  polys.sort((a, b) => b.depth - a.depth);
  for (const p of polys) {
    ctx.beginPath();
    ctx.moveTo(p.pts[0][0], p.pts[0][1]);
    for (let i = 1; i < p.pts.length; i++) ctx.lineTo(p.pts[i][0], p.pts[i][1]);
    ctx.closePath();
    ctx.fillStyle = p.color;
    ctx.fill();
    if (p.stroke) { ctx.strokeStyle = p.stroke; ctx.lineWidth = p.lineWidth || 2; ctx.stroke(); }
  }
  drawClouds(ctx, cam, project, f, t);
  drawBirds(ctx, cam, project, t);
  if (game.camera === "chase") drawPlane(ctx, f, t);
  else drawCockpit(ctx, f, game, t);
  drawHud(ctx, f, game, t);
  if (game.screen !== "fly") drawOverlay(ctx, f, game, t);
}

function drawSky(ctx, cam, f, t) {
  const horizonY = H / 2 + Math.tan(f.pitch) * cam.focal * 0.55;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#2e6fb7"); g.addColorStop(0.42, "#7db8dd");
  g.addColorStop(Math.max(0.45, Math.min(0.78, horizonY / H)), "#cfe7ef");
  g.addColorStop(1, "#e8e2c8");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // Sun disc + glow, placed by its true direction relative to the camera.
  const d = SUN;
  const z = dot(d, cam.fwd);
  if (z > 0.05) {
    const sx = W / 2 + dot(d, cam.right) / z * cam.focal;
    const sy = H / 2 - dot(d, cam.up) / z * cam.focal;
    const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, 190);
    glow.addColorStop(0, "rgba(255,244,196,0.95)"); glow.addColorStop(0.18, "rgba(255,226,150,0.55)");
    glow.addColorStop(1, "rgba(255,226,150,0)");
    ctx.fillStyle = glow; ctx.fillRect(sx - 200, sy - 200, 400, 400);
    ctx.beginPath(); ctx.arc(sx, sy, 30, 0, 7); ctx.fillStyle = "#fff3c4"; ctx.fill();
  }
}

const FOG = [196, 222, 233];
function fogFor(depth) { return clamp((depth - 900) / 6500, 0, 0.82); }

function pushPoly(polys, cam, pts3, color, opts = {}) {
  const project = projector(cam);
  const pts = [];
  let depth = 0;
  for (const p of pts3) {
    const q = project(p);
    if (!q) return;
    pts.push(q); depth += q[2];
  }
  polys.push({ pts, depth: depth / pts.length, color, ...opts });
}

function drawSea(ctx, cam) {
  // Sea plane drawn from its true horizon line (tilted by bank) to the
  // bottom of the frame; terrain facets paint over it where land rises.
  const project = projector(cam);
  const far = 9000, wide = 14000;
  const mk = (side) => [cam.pos[0] + cam.fwd[0] * far + cam.right[0] * side * wide,
    -1.5, cam.pos[2] + cam.fwd[2] * far + cam.right[2] * side * wide];
  const l = project(mk(-1)), r = project(mk(1));
  if (!l || !r) { ctx.fillStyle = "#2c6d96"; ctx.fillRect(0, H / 2, W, H / 2); return; }
  const g = ctx.createLinearGradient(0, Math.min(l[1], r[1]), 0, H);
  g.addColorStop(0, "#8fc3d9"); g.addColorStop(0.16, "#3d84ad"); g.addColorStop(1, "#1d5a80");
  ctx.beginPath();
  ctx.moveTo(l[0], l[1]); ctx.lineTo(r[0], r[1]);
  ctx.lineTo(W + 400, H + 400); ctx.lineTo(-400, H + 400); ctx.closePath();
  ctx.fillStyle = g; ctx.fill();
}

function collectTerrain(polys, cam, f) {
  // Mesh snapped to a world grid so facets don't swim; denser near the plane.
  const rings = [
    { step: 55, span: 26 },   // ~1.4 km of detail
    { step: 150, span: 30 },  // mid ground
    { step: 420, span: 26 },  // far islands and peaks
  ];
  const seen = new Set();
  for (const { step, span } of rings) {
    const gx = Math.round(f.x / step), gz = Math.round(f.z / step);
    for (let i = -span; i < span; i++) {
      for (let j = -span; j < span; j++) {
        const x0 = (gx + i) * step, z0 = (gz + j) * step;
        const cx = x0 + step / 2, cz = z0 + step / 2;
        const dist = Math.hypot(cx - f.x, cz - f.z);
        if (step === 150 && dist < 1250) continue;
        if (step === 420 && dist < 3900) continue;
        if (dist > 11500) continue;
        const key = `${step}:${gx + i}:${gz + j}`;
        if (seen.has(key)) continue; seen.add(key);
        const corners = [[x0, z0], [x0 + step, z0], [x0 + step, z0 + step], [x0, z0 + step]];
        const hs = corners.map(([x, z]) => terrainHeight(x, z));
        if (Math.max(...hs) < -4) continue; // open sea: ocean quad covers it
        const pts3 = corners.map(([x, z], k) => [x, Math.max(hs[k], -2), z]);
        // Facet normal for sun shading + slope for biome.
        const n = norm(cross(sub(pts3[1], pts3[0]), sub(pts3[3], pts3[0])));
        const slope = 1 - Math.abs(n[1]);
        const hMid = hs.reduce((a, b) => a + b, 0) / 4;
        const base = biomeColor(hMid, slope * 2.4, cx, cz);
        const light = 0.58 + 0.52 * Math.max(0, dot(n, SUN));
        const depth = Math.hypot(cx - cam.pos[0], cz - cam.pos[2]);
        const col = shade(base, light, fogFor(depth), FOG);
        // Stroke in the same colour seals antialiasing seams between facets.
        pushPoly(polys, cam, pts3, col, { stroke: col, lineWidth: 1.4 });
        // Tree speckle on green low ground near the plane.
        if (step === 55 && hMid > 8 && hMid < 190 && slope < 0.24 && dist < 1500) {
          const project = projector(cam);
          const q = project([cx, hMid, cz]);
          if (q && ((gx + i) * 31 + (gz + j) * 17) % 3 === 0) {
            const s = clamp(900 / q[2], 1.5, 9);
            polys.push({
              pts: [[q[0] - s, q[1]], [q[0] + s, q[1]], [q[0], q[1] - s * 2.6]],
              depth: q[2] - 1, color: shade([34, 84, 44], light, fogFor(depth), FOG),
            });
          }
        }
      }
    }
  }
}

function collectRunway(polys, cam) {
  const { x, z, length, width } = RUNWAY;
  const y = 26.6, hw = width / 2, hl = length / 2;
  pushPoly(polys, cam, [[x - hw - 14, y - 0.4, z - hl - 26], [x + hw + 14, y - 0.4, z - hl - 26],
    [x + hw + 14, y - 0.4, z + hl + 26], [x - hw - 14, y - 0.4, z + hl + 26]], shade([104, 116, 84], 1, fogFor(Math.hypot(x - cam.pos[0], z - cam.pos[2])), FOG));
  pushPoly(polys, cam, [[x - hw, y, z - hl], [x + hw, y, z - hl], [x + hw, y, z + hl], [x - hw, y, z + hl]],
    shade([58, 60, 66], 1.05, fogFor(Math.hypot(x - cam.pos[0], z - cam.pos[2])), FOG));
  // Centreline dashes + threshold bars + edge lights.
  for (let d = -hl + 30; d < hl - 20; d += 56) {
    pushPoly(polys, cam, [[x - 1.6, y + 0.15, z + d], [x + 1.6, y + 0.15, z + d],
      [x + 1.6, y + 0.15, z + d + 30], [x - 1.6, y + 0.15, z + d + 30]], "#f4f1e2");
  }
  for (const end of [-hl + 8, hl - 26]) {
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      pushPoly(polys, cam, [[x + i * 6 - 1.8, y + 0.15, z + end], [x + i * 6 + 1.8, y + 0.15, z + end],
        [x + i * 6 + 1.8, y + 0.15, z + end + 18], [x + i * 6 - 1.8, y + 0.15, z + end + 18]], "#f4f1e2");
    }
  }
  const project = projector(cam);
  for (let d = -hl; d <= hl; d += 62) {
    for (const side of [-hw - 3, hw + 3]) {
      const q = project([x + side, y + 1.2, z + d]);
      if (q) {
        const s = clamp(260 / q[2], 1, 5);
        polys.push({ pts: [[q[0] - s, q[1] - s], [q[0] + s, q[1] - s], [q[0] + s, q[1] + s], [q[0] - s, q[1] + s]],
          depth: q[2] - 2, color: "#ffd97a" });
      }
    }
  }
}

function collectBuildings(polys, cam) {
  for (const b of BUILDINGS) {
    const dist = Math.hypot(b.x - cam.pos[0], b.z - cam.pos[2]);
    if (dist > 5200) continue;
    const cos = Math.cos(b.rot), sin = Math.sin(b.rot);
    const corner = (dx, dz, y) => [b.x + dx * cos - dz * sin, y, b.z + dx * sin + dz * cos];
    const hw = b.w / 2, hd = b.d / 2, y0 = b.base - 2, y1 = b.base + b.h;
    const fog = fogFor(dist);
    const wall = WALLS[b.roof], roof = ROOFS[b.roof];
    // Two visible walls chosen by camera side, plus the roof.
    const faces = [
      { pts: [corner(-hw, -hd, y0), corner(hw, -hd, y0), corner(hw, -hd, y1), corner(-hw, -hd, y1)], c: wall, k: 0.82 },
      { pts: [corner(hw, -hd, y0), corner(hw, hd, y0), corner(hw, hd, y1), corner(hw, -hd, y1)], c: wall, k: 0.68 },
      { pts: [corner(hw, hd, y0), corner(-hw, hd, y0), corner(-hw, hd, y1), corner(hw, hd, y1)], c: wall, k: 0.95 },
      { pts: [corner(-hw, hd, y0), corner(-hw, -hd, y0), corner(-hw, -hd, y1), corner(-hw, hd, y1)], c: wall, k: 0.76 },
    ];
    for (const face of faces) pushPoly(polys, cam, face.pts, shade(face.c, face.k, fog, FOG));
    pushPoly(polys, cam, [corner(-hw - 1.5, -hd - 1.5, y1), corner(hw + 1.5, -hd - 1.5, y1),
      corner(hw + 1.5, hd + 1.5, y1), corner(-hw - 1.5, hd + 1.5, y1)], shade(roof, 1, fog, FOG));
    // Lit windows when close enough to read them.
    if (dist < 1500) {
      const project = projector(cam);
      for (let wy = 0; wy < 3; wy++) {
        for (let wx = -1; wx <= 1; wx++) {
          if ((wx * 7 + wy * 13 + Math.floor(b.lit * 40)) % 3 === 0) continue;
          const q = project(corner(wx * hw * 0.55, hd + 0.3, y0 + b.h * (0.3 + wy * 0.26)));
          if (q) {
            const s = clamp(420 / q[2], 0.8, 4.5);
            polys.push({ pts: [[q[0] - s, q[1] - s * 1.3], [q[0] + s, q[1] - s * 1.3],
              [q[0] + s, q[1] + s * 1.3], [q[0] - s, q[1] + s * 1.3]], depth: q[2] - 1, color: "#ffe9a8" });
          }
        }
      }
    }
  }
}

function collectLandmarks(polys, cam, t) {
  for (const lm of LANDMARKS) {
    const dist = Math.hypot(lm.x - cam.pos[0], lm.z - cam.pos[2]);
    if (dist > 9000) continue;
    const base = Math.max(4, terrainHeight(lm.x, lm.z));
    const fog = fogFor(dist);
    const w = lm.kind === "tower" ? 15 : 10;
    const bands = lm.kind === "lighthouse" ? [[196, 60, 48], [244, 240, 228], [196, 60, 48], [244, 240, 228]]
      : lm.kind === "windmill" ? [[226, 210, 184], [226, 210, 184], [196, 168, 128]]
      : [[150, 96, 72], [164, 106, 80], [150, 96, 72], [120, 84, 66]];
    bands.forEach((c, i) => {
      const y0 = base + lm.h * i / bands.length, y1 = base + lm.h * (i + 1) / bands.length;
      const w0 = w * (1 - i * 0.13), w1 = w * (1 - (i + 1) * 0.13);
      pushPoly(polys, cam, [[lm.x - w0, y0, lm.z + w0], [lm.x + w0, y0, lm.z + w0], [lm.x + w1, y1, lm.z + w1], [lm.x - w1, y1, lm.z + w1]],
        shade(c, 0.96, fog, FOG));
      pushPoly(polys, cam, [[lm.x + w0, y0, lm.z - w0], [lm.x + w0, y0, lm.z + w0], [lm.x + w1, y1, lm.z + w1], [lm.x + w1, y1, lm.z - w1]],
        shade(c, 0.72, fog, FOG));
    });
    const project = projector(cam);
    const top = project([lm.x, base + lm.h + 6, lm.z]);
    if (top && lm.kind === "lighthouse") {
      const s = clamp(700 / top[2], 2, 12);
      polys.push({ pts: [[top[0] - s, top[1] - s], [top[0] + s, top[1] - s], [top[0] + s, top[1] + s], [top[0] - s, top[1] + s]],
        depth: top[2] - 2, color: "#fff2b0" });
    }
    if (top && lm.kind === "windmill") {
      for (let i = 0; i < 4; i++) {
        const a = t * 0.7 + i * Math.PI / 2;
        const s = clamp(5200 / top[2], 4, 64);
        polys.push({ pts: [[top[0], top[1]], [top[0] + Math.cos(a) * s, top[1] + Math.sin(a) * s],
          [top[0] + Math.cos(a + 0.24) * s * 0.92, top[1] + Math.sin(a + 0.24) * s * 0.92]],
          depth: top[2] - 2, color: shade([244, 238, 222], 1, fog, FOG) });
      }
    }
  }
}

function collectRings(polys, cam, game, t) {
  RINGS.forEach((ring, idx) => {
    const done = idx < game.ringIndex, next = idx === game.ringIndex;
    if (done && game.screen === "fly") return;
    const dist = Math.hypot(ring.x - cam.pos[0], ring.z - cam.pos[2]);
    if (dist > 9500) return;
    const pulse = next ? 1 + Math.sin(t * 3.2) * 0.035 : 1;
    const r = ring.r * pulse;
    const right = [Math.cos(ring.heading), 0, Math.sin(ring.heading)];
    const pts = [];
    const N = 40;
    for (let i = 0; i < N; i++) {
      const a = i / N * Math.PI * 2;
      pts.push([ring.x + right[0] * Math.cos(a) * r, ring.y + Math.sin(a) * r, ring.z + right[2] * Math.cos(a) * r]);
    }
    const project = projector(cam);
    const proj = pts.map(p => project(p));
    if (proj.some(q => !q)) return;
    const depth = proj.reduce((a, q) => a + q[2], 0) / N;
    const col = next ? "#ffb52e" : done ? "#7fd08a" : "rgba(150,210,235,0.85)";
    const width = clamp(2600 / depth, 2, 15) * (next ? 1.35 : 1);
    // Draw as a stroked loop via a degenerate poly entry handled by stroke pass:
    polys.push({ pts: proj, depth: depth - 3, color: "rgba(0,0,0,0)", stroke: col, lineWidth: width });
    if (next) {
      polys.push({ pts: proj, depth: depth - 4, color: "rgba(0,0,0,0)", stroke: "rgba(255,214,120,0.35)", lineWidth: width * 2.6 });
      // Beacon pillar so the target reads from kilometres away.
      const topQ = project([ring.x, ring.y + r, ring.z]);
      const botQ = project([ring.x, Math.max(2, terrainHeight(ring.x, ring.z)), ring.z]);
      if (topQ && botQ) polys.push({ pts: [topQ, botQ], depth: depth - 2, color: "rgba(0,0,0,0)",
        stroke: "rgba(255,181,46,0.30)", lineWidth: clamp(1500 / depth, 1.5, 7) });
    }
  });
}

function drawClouds(ctx, cam, project, f, t) {
  const items = [];
  for (const c of CLOUDS) {
    const x = c.x + Math.sin(t * 0.01 + c.seed) * 60;
    const q = project([x, c.y, c.z]);
    if (!q || q[2] > 12000) continue;
    items.push({ c, q, x });
  }
  items.sort((a, b) => b.q[2] - a.q[2]);
  for (const { c, q } of items) {
    const scale = cam.focal / q[2];
    const alpha = clamp(0.95 - q[2] / 12000, 0.2, 0.8);
    for (let i = 0; i < c.puffs; i++) {
      const ox = Math.sin(c.seed * 9 + i * 2.4) * c.r * 0.5 * scale;
      const oy = Math.cos(c.seed * 7 + i * 1.9) * c.r * 0.11 * scale;
      const rr = Math.min(150, c.r * (0.3 + 0.13 * Math.sin(c.seed + i * 3.1)) * scale);
      if (rr < 3) continue;
      const g = ctx.createRadialGradient(q[0] + ox, q[1] + oy - rr * 0.35, rr * 0.1, q[0] + ox, q[1] + oy, rr);
      g.addColorStop(0, `rgba(255,255,255,${alpha})`);
      g.addColorStop(0.72, `rgba(238,246,250,${alpha * 0.75})`);
      g.addColorStop(1, "rgba(226,238,246,0)");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(q[0] + ox, q[1] + oy, rr * 1.45, rr * 0.62, 0, 0, 7); ctx.fill();
    }
  }
}

function drawBirds(ctx, cam, project, t) {
  ctx.strokeStyle = "rgba(30,44,58,0.8)"; ctx.lineWidth = 2; ctx.lineCap = "round";
  for (let i = 0; i < 7; i++) {
    const a = t * 0.05 + i * 0.9;
    const q = project([Math.cos(a) * 900 + 300, 330 + Math.sin(t * 0.7 + i) * 22, Math.sin(a) * 900 - 700]);
    if (!q || q[2] > 2600) continue;
    const s = clamp(2600 / q[2], 3, 15), flap = Math.sin(t * 7 + i * 1.7) * s * 0.55;
    ctx.beginPath();
    ctx.moveTo(q[0] - s, q[1] + flap); ctx.quadraticCurveTo(q[0] - s * 0.4, q[1] - s * 0.3, q[0], q[1]);
    ctx.quadraticCurveTo(q[0] + s * 0.4, q[1] - s * 0.3, q[0] + s, q[1] + flap);
    ctx.stroke();
  }
}

// ---- The aeroplane, drawn as a modelled little courier plane in chase view.
function drawPlane(ctx, f, t) {
  const cx = W / 2, cy = H * 0.585 - f.pitch * 90;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-f.roll * 0.82);
  const s = 1.18;
  ctx.scale(s, s);
  // Soft shadow blob is skipped in chase (the ground is far below); instead a
  // warm rim light sells the sun.
  const body = "#c8432b", cream = "#f3e5c3", dark = "#5e2418", glass = "#9fd4e8";
  // Tailplane + fin
  poly(ctx, [[-58, 26], [58, 26], [44, 38], [-44, 38]], body);
  poly(ctx, [[-5, 30], [6, 30], [4, -34], [-8, -30]], body);
  poly(ctx, [[-5, -8], [5, -10], [4, -34], [-8, -30]], cream);
  // Main wing (low wing, slight dihedral via bank already applied)
  poly(ctx, [[-196, 6], [-38, -14], [38, -14], [196, 6], [188, 22], [40, 8], [-40, 8], [-188, 22]], body);
  poly(ctx, [[-196, 6], [-150, 0], [-146, 16], [-188, 22]], cream);
  poly(ctx, [[196, 6], [150, 0], [146, 16], [188, 22]], cream);
  // Fuselage
  poly(ctx, [[-26, 34], [-30, -6], [-16, -34], [16, -34], [30, -6], [26, 34], [10, 44], [-10, 44]], body);
  poly(ctx, [[-26, 34], [-30, -6], [-16, -34], [-4, -34], [-8, 44], [-10, 44]], "#a93420");
  // Canopy with a lit glint
  poly(ctx, [[-15, -12], [-11, -36], [11, -36], [15, -12], [8, 2], [-8, 2]], glass);
  poly(ctx, [[-11, -34], [-2, -35], [-5, -14], [-12, -13]], "rgba(255,255,255,0.75)");
  // Stripe + registration-free roundel
  poly(ctx, [[-28, 16], [28, 16], [26, 27], [-26, 27]], cream);
  ctx.beginPath(); ctx.arc(0, 21, 7, 0, 7); ctx.fillStyle = "#2e6fb7"; ctx.fill();
  ctx.beginPath(); ctx.arc(0, 21, 3.4, 0, 7); ctx.fillStyle = "#ffd97a"; ctx.fill();
  // Landing gear
  if (f.gear) {
    ctx.strokeStyle = dark; ctx.lineWidth = 5; ctx.lineCap = "round";
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(side * 34, 12); ctx.lineTo(side * 52, 44); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(side * 54, 50, 10, 13, 0, 0, 7); ctx.fillStyle = "#22252a"; ctx.fill();
      ctx.beginPath(); ctx.ellipse(side * 54, 50, 4.5, 6, 0, 0, 7); ctx.fillStyle = "#c9ccd2"; ctx.fill();
    }
  }
  // Propeller blur disc at the nose (top of the fuselage in chase view is
  // the tail; the disc peeks either side of the cowling ahead of the wing).
  ctx.restore();
  // Speed streaks at high throttle make the stills feel alive.
  if (f.speed > 86) {
    ctx.strokeStyle = "rgba(255,255,255,0.22)"; ctx.lineWidth = 2; ctx.lineCap = "round";
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.sin(t * 9 + i) * 0.2;
      const r0 = 340 + (i % 4) * 46, len = 22 + f.speed * 0.32;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0 * 0.62);
      ctx.lineTo(cx + Math.cos(a) * (r0 + len), cy + Math.sin(a) * (r0 + len) * 0.62);
      ctx.stroke();
    }
  }
}
function poly(ctx, pts, color) {
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath(); ctx.fillStyle = color; ctx.fill();
}

// ---- Cockpit: panel, lit gauges, yoke, nose and spinning prop.
function drawCockpit(ctx, f, game, t) {
  // Nose + prop disc
  const noseY = H * 0.66 - f.pitch * 40;
  ctx.save(); ctx.translate(W / 2, noseY);
  const blur = ctx.createRadialGradient(0, 0, 8, 0, 0, 150);
  blur.addColorStop(0, "rgba(40,36,32,0.10)"); blur.addColorStop(0.82, "rgba(40,36,32,0.20)");
  blur.addColorStop(0.97, "rgba(40,36,32,0.42)"); blur.addColorStop(1, "rgba(40,36,32,0)");
  ctx.fillStyle = blur; ctx.beginPath(); ctx.arc(0, 0, 150, 0, 7); ctx.fill();
  ctx.rotate(f.propAngle);
  ctx.fillStyle = "rgba(52,40,30,0.5)";
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(0, s * 74, 8, 68, 0, 0, 7); ctx.fill(); }
  ctx.restore();
  poly(ctx, [[W / 2 - 128, H], [W / 2 - 52, noseY + 26], [W / 2 + 52, noseY + 26], [W / 2 + 128, H]], "#b03a24");
  poly(ctx, [[W / 2 - 52, noseY + 26], [W / 2 + 52, noseY + 26], [W / 2 + 34, noseY + 74], [W / 2 - 34, noseY + 74]], "#c8432b");
  ctx.beginPath(); ctx.arc(W / 2, noseY + 8, 17, 0, 7); ctx.fillStyle = "#e8dcc0"; ctx.fill();
  // Windshield frame
  ctx.strokeStyle = "#26313c"; ctx.lineWidth = 20; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(38, H); ctx.lineTo(150, 96); ctx.quadraticCurveTo(W / 2, 18, W - 150, 96); ctx.lineTo(W - 38, H); ctx.stroke();
  ctx.lineWidth = 9;
  ctx.beginPath(); ctx.moveTo(W / 2, 44); ctx.lineTo(W / 2, 128); ctx.stroke();
  // Panel
  const panelY = H - 208;
  const pg = ctx.createLinearGradient(0, panelY, 0, H);
  pg.addColorStop(0, "#2b3540"); pg.addColorStop(1, "#141b23");
  ctx.fillStyle = pg;
  ctx.beginPath();
  ctx.moveTo(0, H); ctx.lineTo(0, panelY + 46);
  ctx.quadraticCurveTo(W / 2, panelY - 34, W, panelY + 46);
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#c8a45c"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, panelY + 46); ctx.quadraticCurveTo(W / 2, panelY - 34, W, panelY + 46); ctx.stroke();
  // Gauges (lit)
  const altFt = Math.max(0, (f.y - 26)) * 3.281;
  const spdKt = f.speed * 1.944;
  gauge(ctx, 300, panelY + 96, 62, "AIRSPEED kt", spdKt / 240, Math.round(spdKt));
  gauge(ctx, 452, panelY + 88, 68, "ALTITUDE ft", (altFt % 1000) / 1000, Math.round(altFt));
  horizonGauge(ctx, W / 2, panelY + 88, 70, f);
  gauge(ctx, W - 452, panelY + 88, 68, "HEADING", headingDeg(f) / 360, Math.round(headingDeg(f)) + "°");
  gauge(ctx, W - 300, panelY + 96, 62, "THROTTLE", f.throttle, Math.round(f.throttle * 100) + "%");
  // Annunciators
  lamp(ctx, 150, panelY + 66, "GEAR", f.gear, "#7fd08a");
  lamp(ctx, 150, panelY + 104, "FLAPS", f.flaps, "#ffd97a");
  lamp(ctx, 150, panelY + 142, "STALL", f.stall, "#ff6a55");
  lamp(ctx, W - 150, panelY + 66, "RING " + Math.min(game.ringIndex + 1, RINGS.length) + "/" + RINGS.length, true, "#ffb52e");
  lamp(ctx, W - 150, panelY + 104, "WIND " + Math.round(Math.hypot(f.windX, f.windZ) * 1.944) + "kt", true, "#9fd4e8");
  lamp(ctx, W - 150, panelY + 142, f.airborne ? "AIRBORNE" : "ON GROUND", f.airborne, "#7fd08a");
  // Yoke
  ctx.save(); ctx.translate(W / 2, H - 44); ctx.rotate(-f.roll * 0.55);
  ctx.strokeStyle = "#0e1218"; ctx.lineWidth = 15; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(-92, -16); ctx.quadraticCurveTo(0, 26, 92, -16); ctx.stroke();
  ctx.lineWidth = 11; ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(0, 52); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 2, 17, 0, 7); ctx.fillStyle = "#c8a45c"; ctx.fill();
  ctx.restore();
}
function gauge(ctx, x, y, r, label, frac, value) {
  ctx.save(); ctx.translate(x, y);
  const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
  g.addColorStop(0, "#fdf6dd"); g.addColorStop(1, "#e6d9b4");
  ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fillStyle = g; ctx.fill();
  ctx.lineWidth = 6; ctx.strokeStyle = "#0e1218"; ctx.stroke();
  ctx.lineWidth = 2; ctx.strokeStyle = "#8a7a52";
  ctx.beginPath(); ctx.arc(0, 0, r - 7, 0, 7); ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + i / 10 * Math.PI * 1.5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (r - 16), Math.sin(a) * (r - 16));
    ctx.lineTo(Math.cos(a) * (r - 8), Math.sin(a) * (r - 8));
    ctx.strokeStyle = "#33302a"; ctx.lineWidth = i % 5 === 0 ? 3.4 : 1.8; ctx.stroke();
  }
  const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * (r - 18), Math.sin(a) * (r - 18));
  ctx.strokeStyle = "#c0392b"; ctx.lineWidth = 5; ctx.lineCap = "round"; ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, 7, 0, 7); ctx.fillStyle = "#22252a"; ctx.fill();
  ctx.fillStyle = "#33302a"; ctx.textAlign = "center";
  ctx.font = "bold 15px Georgia"; ctx.fillText(String(value), 0, r * 0.52);
  ctx.font = "bold 11px Georgia"; ctx.fillText(label, 0, r * 0.78);
  ctx.restore();
}
function horizonGauge(ctx, x, y, r, f) {
  ctx.save(); ctx.translate(x, y);
  ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.clip();
  ctx.rotate(f.roll);
  const off = f.pitch * r * 1.15;
  ctx.fillStyle = "#5fa8d8"; ctx.fillRect(-r * 1.6, -r * 1.6 + off, r * 3.2, r * 1.6);
  ctx.fillStyle = "#8a6a44"; ctx.fillRect(-r * 1.6, off, r * 3.2, r * 1.6);
  ctx.fillStyle = "#fff"; ctx.fillRect(-r * 1.6, off - 1.5, r * 3.2, 3);
  ctx.restore();
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.lineWidth = 6; ctx.strokeStyle = "#0e1218"; ctx.stroke();
  ctx.strokeStyle = "#ffd97a"; ctx.lineWidth = 5; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(x - r * 0.55, y); ctx.lineTo(x - r * 0.18, y); ctx.lineTo(x, y + 9);
  ctx.lineTo(x + r * 0.18, y); ctx.lineTo(x + r * 0.55, y); ctx.stroke();
  ctx.fillStyle = "#f3e5c3"; ctx.font = "bold 11px Georgia"; ctx.textAlign = "center";
  ctx.fillText("ATTITUDE", x, y + r + 17);
}
function lamp(ctx, x, y, label, on, color) {
  ctx.save(); ctx.translate(x, y);
  ctx.beginPath(); ctx.arc(-52, 0, 8, 0, 7);
  ctx.fillStyle = on ? color : "#39424d"; ctx.fill();
  if (on) { ctx.shadowColor = color; ctx.shadowBlur = 13; ctx.fill(); ctx.shadowBlur = 0; }
  ctx.fillStyle = on ? "#f3e5c3" : "#7c8794"; ctx.font = "bold 15px Georgia"; ctx.textAlign = "left";
  ctx.fillText(label, -36, 5);
  ctx.restore();
}

// ---- HUD shared by both cameras.
function drawHud(ctx, f, game, t) {
  const altFt = Math.max(0, Math.round((f.y - 26) * 3.281));
  const spdKt = Math.round(f.speed * 1.944);
  const hdg = Math.round(headingDeg(f));
  // Top mission ribbon
  ctx.fillStyle = "rgba(10,24,38,0.72)";
  roundRect(ctx, 330, 16, 620, 52, 12); ctx.fill();
  ctx.strokeStyle = "rgba(255,217,122,0.65)"; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.fillStyle = "#ffd97a"; ctx.font = "bold 21px Georgia"; ctx.textAlign = "center";
  const target = game.ringIndex < RINGS.length ? RINGS[game.ringIndex] : null;
  const dist = target ? Math.round(Math.hypot(target.x - f.x, target.z - f.z)) : Math.round(Math.hypot(f.x, f.z));
  ctx.fillText(game.screen === "fly"
    ? (target ? `✦ Ring ${game.ringIndex + 1}/${RINGS.length} — ${target.label} · ${dist} m` : `✦ All rings flown — land on the Ember strip · ${dist} m`)
    : "✦ SKYFORGE COURIER ✦", W / 2, 40);
  ctx.fillStyle = "#d9ecf5"; ctx.font = "15px Georgia";
  ctx.fillText(`Score ${game.score}   ·   Time ${fmtTime(game.time)}   ·   Best ${game.best || "—"}`, W / 2, 60);
  // Compass tape
  ctx.save(); ctx.beginPath(); roundRect(ctx, W / 2 - 210, 78, 420, 30, 8); ctx.clip();
  ctx.fillStyle = "rgba(10,24,38,0.62)"; ctx.fillRect(W / 2 - 210, 78, 420, 30);
  ctx.font = "bold 16px Georgia"; ctx.textAlign = "center";
  for (let d = -60; d <= 60; d += 15) {
    const deg = ((hdg + d) % 360 + 360) % 360;
    const x = W / 2 + d * 3.4;
    ctx.fillStyle = deg % 90 === 0 ? "#ffd97a" : "#cfe3ee";
    ctx.fillText(deg % 45 === 0 ? compassPoint(deg) : String(deg), x, 99);
  }
  ctx.restore();
  ctx.fillStyle = "#ffb52e";
  ctx.beginPath(); ctx.moveTo(W / 2 - 8, 76); ctx.lineTo(W / 2 + 8, 76); ctx.lineTo(W / 2, 88); ctx.closePath(); ctx.fill();
  // Left / right data blocks: ALT, SPD, HDG always on screen (the brief).
  dataBlock(ctx, 22, 96, "ALTITUDE", altFt.toLocaleString() + " ft", f.vy > 0.6 ? "▲ climbing" : f.vy < -0.6 ? "▼ sinking" : "— level");
  dataBlock(ctx, 22, 196, "AIRSPEED", spdKt + " kt", f.stall ? "⚠ STALL" : f.speed < 32 ? "slow" : "in the green");
  dataBlock(ctx, W - 212, 96, "HEADING", String(hdg).padStart(3, "0") + "° " + compassPoint(hdg), "wind " + Math.round(Math.hypot(f.windX, f.windZ) * 1.944) + " kt");
  dataBlock(ctx, W - 212, 196, "THROTTLE", Math.round(f.throttle * 100) + " %", (f.gear ? "gear down" : "gear up") + (f.flaps ? " · flaps" : ""));
  // Throttle bar
  ctx.fillStyle = "rgba(10,24,38,0.65)"; roundRect(ctx, 22, 300, 190, 16, 8); ctx.fill();
  ctx.fillStyle = "#ffb52e"; roundRect(ctx, 25, 303, 184 * f.throttle, 10, 5); ctx.fill();
  // Target arrow (screen-edge guidance toward the next ring / runway)
  if (game.screen === "fly") {
    const tx = target ? target.x : 0, tz = target ? target.z : 0;
    const bearing = Math.atan2(tx - f.x, -(tz - f.z));
    const rel = wrapAngle(bearing - f.heading);
    const ax = W / 2 + Math.sin(rel) * 430, ay = 150 + (1 - Math.cos(rel)) * 60;
    ctx.save(); ctx.translate(ax, ay); ctx.rotate(rel);
    ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(13, 12); ctx.lineTo(0, 4); ctx.lineTo(-13, 12); ctx.closePath();
    ctx.fillStyle = "#ffb52e"; ctx.shadowColor = "#ffb52e"; ctx.shadowBlur = 12; ctx.fill();
    ctx.restore();
  }
  drawMinimap(ctx, f, game);
  if (game.toast && t < game.toastUntil) {
    ctx.fillStyle = "rgba(10,24,38,0.78)"; roundRect(ctx, W / 2 - 300, H - 168, 600, 46, 12); ctx.fill();
    ctx.fillStyle = "#ffe9a8"; ctx.font = "bold 22px Georgia"; ctx.textAlign = "center";
    ctx.fillText(game.toast, W / 2, H - 138);
  }
  if (f.stall && game.screen === "fly") {
    ctx.fillStyle = `rgba(255,80,55,${0.65 + Math.sin(t * 10) * 0.3})`;
    ctx.font = "bold 34px Georgia"; ctx.textAlign = "center";
    ctx.fillText("⚠ STALL — nose down, add power", W / 2, 168);
  }
}
function dataBlock(ctx, x, y, label, value, sub) {
  ctx.fillStyle = "rgba(10,24,38,0.68)"; roundRect(ctx, x, y, 190, 88, 12); ctx.fill();
  ctx.strokeStyle = "rgba(159,212,232,0.5)"; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.textAlign = "left";
  ctx.fillStyle = "#9fd4e8"; ctx.font = "bold 14px Georgia"; ctx.fillText(label, x + 16, y + 26);
  ctx.fillStyle = "#ffffff"; ctx.font = "bold 30px Georgia"; ctx.fillText(value, x + 16, y + 58);
  ctx.fillStyle = "#cfe3ee"; ctx.font = "14px Georgia"; ctx.fillText(sub, x + 16, y + 79);
}
function drawMinimap(ctx, f, game) {
  const cockpit = game.camera === "cockpit";
  const mx = cockpit ? W - 128 : W - 196, my = cockpit ? 428 : H - 196;
  const mr = cockpit ? 66 : 82, scale = mr / 5600;
  ctx.save();
  ctx.beginPath(); ctx.arc(mx, my, mr, 0, 7); ctx.clip();
  ctx.fillStyle = "#1d5a80"; ctx.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
  for (const isl of ISLANDS) {
    ctx.beginPath();
    ctx.ellipse(mx + isl.x * scale, my + isl.z * scale, isl.r * scale, isl.r * scale * 0.92, 0, 0, 7);
    ctx.fillStyle = "#5d8a4e"; ctx.fill();
    ctx.beginPath(); ctx.ellipse(mx + isl.x * scale, my + isl.z * scale, isl.r * scale * 0.45, isl.r * scale * 0.4, 0, 0, 7);
    ctx.fillStyle = "#7fa35e"; ctx.fill();
  }
  // Route line + rings
  ctx.strokeStyle = "rgba(255,217,122,0.8)"; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
  ctx.beginPath(); ctx.moveTo(mx, my + 300 * scale);
  for (const r of RINGS) ctx.lineTo(mx + r.x * scale, my + r.z * scale);
  ctx.lineTo(mx, my); ctx.stroke(); ctx.setLineDash([]);
  RINGS.forEach((r, i) => {
    ctx.beginPath(); ctx.arc(mx + r.x * scale, my + r.z * scale, i === game.ringIndex ? 7 : 4.5, 0, 7);
    ctx.fillStyle = i < game.ringIndex ? "#7fd08a" : i === game.ringIndex ? "#ffb52e" : "#cfe3ee"; ctx.fill();
  });
  // Runway tick
  ctx.fillStyle = "#fff"; ctx.fillRect(mx - 2, my - 12, 4, 24);
  // Plane arrow
  ctx.translate(mx + f.x * scale, my + f.z * scale); ctx.rotate(f.heading);
  ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(7, 8); ctx.lineTo(0, 3); ctx.lineTo(-7, 8); ctx.closePath();
  ctx.fillStyle = "#ff5a3c"; ctx.fill();
  ctx.restore();
  ctx.beginPath(); ctx.arc(mx, my, mr, 0, 7); ctx.strokeStyle = "rgba(255,217,122,0.75)"; ctx.lineWidth = 2.4; ctx.stroke();
  ctx.fillStyle = "#ffd97a"; ctx.font = "bold 15px Georgia"; ctx.textAlign = "center";
  ctx.fillText("N ↑  SKYFORGE ISLES", mx, my - mr - 8);
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
export function fmtTime(sec) {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function drawOverlay(ctx, f, game, t) {
  if (game.screen === "title") {
    ctx.fillStyle = "rgba(8,22,36,0.42)"; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffd97a"; ctx.font = "bold 84px Georgia";
    ctx.shadowColor = "rgba(0,0,0,0.55)"; ctx.shadowBlur = 18;
    ctx.fillText("SKYFORGE COURIER", W / 2, 196);
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#eaf4f9"; ctx.font = "italic 27px Georgia";
    ctx.fillText("Thread eight sky-rings over the isles, then bring her home to Ember strip.", W / 2, 244);
    ctx.fillStyle = "rgba(10,24,38,0.78)"; roundRect(ctx, W / 2 - 430, 486, 860, 218, 16); ctx.fill();
    ctx.strokeStyle = "rgba(255,217,122,0.7)"; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.fillStyle = "#f3e5c3"; ctx.font = "bold 23px Georgia";
    ctx.fillText("HOW TO FLY", W / 2, 526);
    ctx.font = "20px Georgia"; ctx.fillStyle = "#d9ecf5";
    const lines = [
      "W / S or Shift / Ctrl — throttle      ↑ ↓ ← → or mouse — pitch & bank",
      "A / D — bank      Q / E — rudder      F — flaps      G — gear      B — brake",
      "C — chase / cockpit camera      P — pause      R — restart      M — sound",
      "Take off north, follow the gold arrow ring to ring, land slow & straight.",
    ];
    lines.forEach((l, i) => ctx.fillText(l, W / 2, 562 + i * 34));
    ctx.fillStyle = "#ffb52e"; ctx.font = "bold 30px Georgia";
    ctx.fillText("Press ENTER or click to take off ✈", W / 2, 762);
  } else if (game.screen === "done" || game.screen === "crashed" || game.screen === "paused") {
    ctx.fillStyle = "rgba(8,22,36,0.55)"; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    const title = game.screen === "done" ? "DELIVERY COMPLETE ✦" : game.screen === "crashed" ? "A ROUGH ARRIVAL" : "PAUSED";
    ctx.fillStyle = game.screen === "crashed" ? "#ff8a70" : "#ffd97a";
    ctx.font = "bold 64px Georgia"; ctx.fillText(title, W / 2, 268);
    ctx.fillStyle = "#eaf4f9"; ctx.font = "25px Georgia";
    const lines = game.resultLines || [];
    lines.forEach((l, i) => ctx.fillText(l, W / 2, 336 + i * 40));
    ctx.fillStyle = "#ffb52e"; ctx.font = "bold 27px Georgia";
    ctx.fillText(game.screen === "paused" ? "P to resume · R to restart" : "Press ENTER to fly again", W / 2, 336 + lines.length * 40 + 58);
  }
}
