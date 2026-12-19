// Skyforge Courier — the island world: analytic terrain, towns, runway, rings.
// Everything is a pure function of position, so the world is endless-feeling,
// deterministic, and needs no assets. Heights are in metres.

export const RUNWAY = { x: 0, z: 0, heading: 0, length: 620, width: 46 }; // heading 0 = north (-z)
export const SEA_LEVEL = 0;

// Islands: centre, radius, peak height, character.
export const ISLANDS = [
  { x: 0, z: 0, r: 1500, peak: 210, name: "Ember Isle" },
  { x: -2600, z: -2400, r: 1300, peak: 520, name: "Kestrel Peak" },
  { x: 2800, z: -1800, r: 1150, peak: 340, name: "Gullhaven" },
  { x: 1900, z: 2600, r: 1400, peak: 430, name: "Ternwatch" },
  { x: -2300, z: 2300, r: 1050, peak: 280, name: "Brinewood" },
  { x: 200, z: -4600, r: 1250, peak: 610, name: "The Anvil" },
  { x: -4800, z: -300, r: 900, peak: 300, name: "Low Lantern" },
  { x: 4900, z: 700, r: 950, peak: 360, name: "Saltmarsh Cay" },
];

function hash(x, z) {
  let n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
function smooth(t) { return t * t * (3 - 2 * t); }
function noise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  const u = smooth(xf), v = smooth(zf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, z) {
  return noise(x, z) * 0.55 + noise(x * 2.13 + 7, z * 2.13 + 3) * 0.28 + noise(x * 4.7 + 13, z * 4.7 + 9) * 0.17;
}

// Terrain height at (x,z). Flattened near the runway so take-off and landing
// are fair, and near each town so buildings sit on plausible ground.
export function terrainHeight(x, z) {
  let h = -26; // seabed
  for (const isl of ISLANDS) {
    const dx = x - isl.x, dz = z - isl.z;
    const d = Math.sqrt(dx * dx + dz * dz) / isl.r;
    if (d < 1.35) {
      const fall = Math.max(0, 1 - d * d);
      const ridge = 0.55 + 0.75 * fbm(x * 0.00045 + isl.x * 0.001, z * 0.00045 + isl.z * 0.001);
      h = Math.max(h, -18 + isl.peak * Math.pow(fall, 1.35) * ridge);
    }
  }
  // Gentle coastal shelf so beaches read as beaches, not cliffs into the sea.
  if (h > -18 && h < 14) h = -18 + (h + 18) * 0.82;
  // Runway plateau on Ember Isle.
  const rx = Math.abs(x - RUNWAY.x), rz = Math.abs(z - RUNWAY.z);
  const flat = Math.max(rx / 190, rz / 920); // long flat approach corridor
  if (flat < 1.6) {
    const t = smooth(Math.min(1, Math.max(0, (flat - 0.55) / 1.05)));
    h = 26 * (1 - t) + h * t;
  }
  for (const town of TOWNS) {
    const dx = x - town.x, dz = z - town.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d < town.r * 1.7) {
      const t = smooth(Math.min(1, Math.max(0, (d / town.r - 0.6) / 1.1)));
      h = town.h * (1 - t) + h * t;
    }
  }
  return h;
}

export const TOWNS = [
  { x: 420, z: 260, r: 260, h: 30, name: "Ember Town", seed: 11 },
  { x: 2800, z: -1500, r: 300, h: 44, name: "Gullhaven Port", seed: 23 },
  { x: -2300, z: 2300, r: 240, h: 36, name: "Brinewood", seed: 37 },
  { x: 1900, z: 2350, r: 270, h: 52, name: "Ternwatch", seed: 41 },
];

// Deterministic buildings for a town: footprint, height, roof colour index.
export function townBuildings(town) {
  const out = [];
  let s = town.seed * 7919;
  const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  for (let i = 0; i < 46; i++) {
    const a = rnd() * Math.PI * 2, d = Math.pow(rnd(), 0.6) * town.r * 0.92;
    const bx = town.x + Math.cos(a) * d, bz = town.z + Math.sin(a) * d;
    if (Math.abs(bx) < 150 && Math.abs(bz) < 480) continue; // keep the strip clear
    out.push({
      x: bx, z: bz, w: 18 + rnd() * 26, d: 18 + rnd() * 26,
      h: 14 + rnd() * rnd() * 58, rot: Math.floor(rnd() * 4) * Math.PI / 2 + (rnd() - 0.5) * 0.2,
      roof: Math.floor(rnd() * 5), lit: rnd(),
    });
  }
  return out;
}

// The courier route: eight sky-rings over named places, then home to land.
// Each ring faces the previous one so a good line flows ring to ring.
export const RINGS = [
  { x: 0, y: 210, z: -1150, r: 62, label: "Ember Gate" },
  { x: 1500, y: 300, z: -2100, r: 58, label: "Gullhaven Reach" },
  { x: 2800, y: 360, z: -1500, r: 54, label: "Harbour Ring" },
  { x: 3300, y: 470, z: 500, r: 56, label: "Saltmarsh Turn" },
  { x: 1900, y: 520, z: 2350, r: 52, label: "Ternwatch Crown" },
  { x: -300, y: 430, z: 3300, r: 58, label: "South Lantern" },
  { x: -2300, y: 380, z: 2300, r: 54, label: "Brinewood Arch" },
  { x: -1500, y: 300, z: 700, r: 60, label: "Homeward Ring" },
];
for (let i = 0; i < RINGS.length; i++) {
  const prev = i === 0 ? { x: 0, z: 300 } : RINGS[i - 1];
  RINGS[i].heading = Math.atan2(RINGS[i].x - prev.x, -(RINGS[i].z - prev.z));
}

// Clouds: fixed puffs the renderer billboards; the plane can fly through them.
export const CLOUDS = [];
{
  let s = 20261219;
  const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  for (let i = 0; i < 90; i++) {
    CLOUDS.push({
      x: (rnd() - 0.5) * 13000, y: 560 + rnd() * 520, z: (rnd() - 0.5) * 13000,
      r: 180 + rnd() * 380, puffs: 4 + Math.floor(rnd() * 4), seed: rnd() * 10,
    });
  }
}

// A lighthouse on Low Lantern and a windmill above Brinewood: landmarks a
// pilot can actually navigate by, drawn by the renderer as simple towers.
export const LANDMARKS = [
  { kind: "lighthouse", x: -4550, z: -420, h: 95, label: "Low Lantern Light" },
  { kind: "windmill", x: -2050, z: 2050, h: 70, label: "Brinewood Mill" },
  { kind: "tower", x: 420, z: -60, h: 88, label: "Ember Tower" },
];

export function biomeColor(h, slope, x, z) {
  // Returns [r,g,b] for a terrain facet.
  const n = fbm(x * 0.002 + 31, z * 0.002 + 17);
  if (h < 1.5) return [232, 210, 158];                       // sand
  if (h < 9) return [206, 196, 140];                         // dry shore grass
  if (h > 545) return [242, 246, 250];                       // snow cap
  if (slope > 0.78) return h > 380 ? [172, 166, 156] : [140, 122, 104]; // rock face
  if (h > 380) return [154, 158, 138];                       // alpine turf
  const g = 128 + n * 48;
  if (h > 170) return [104 + n * 32, g, 76];                 // high pasture
  return [82 + n * 36, g + 30, 68 + n * 24];                 // low meadow / forest floor
}
