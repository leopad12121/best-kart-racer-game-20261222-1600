// The Lantern GP circuit: a closed Catmull-Rom loop sampled into points.
// Everything (physics, AI, minimap, painting) reads the same samples, so the
// road you see is exactly the road the karts feel.

const CONTROL = [
  [0, -980], [520, -940], [880, -700], [940, -300], [720, -60],
  [860, 300], [640, 620], [260, 700], [120, 430], [-160, 560],
  [-420, 860], [-820, 760], [-980, 380], [-760, 60], [-920, -320],
  [-700, -720], [-360, -860],
];

export const ROAD_HALF = 92; // half the road width in world units (~2.6 kart lengths across)
const SAMPLES = 720;

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

export const points = [];
for (let i = 0; i < SAMPLES; i++) {
  const seg = Math.floor(i / SAMPLES * CONTROL.length);
  const t = (i / SAMPLES * CONTROL.length) - seg;
  const n = CONTROL.length;
  const [x, y] = catmull(
    CONTROL[(seg - 1 + n) % n], CONTROL[seg % n],
    CONTROL[(seg + 1) % n], CONTROL[(seg + 2) % n], t,
  );
  points.push({ x, y, angle: 0, nx: 0, ny: 0, curve: 0 });
}
for (let i = 0; i < SAMPLES; i++) {
  const a = points[(i - 2 + SAMPLES) % SAMPLES];
  const b = points[(i + 2) % SAMPLES];
  const p = points[i];
  p.angle = Math.atan2(b.y - a.y, b.x - a.x);
  p.nx = -Math.sin(p.angle);
  p.ny = Math.cos(p.angle);
  const ahead = points[(i + 14) % SAMPLES];
  let d = Math.atan2(ahead.y - p.y, ahead.x - p.x) - p.angle;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  p.curve = d; // signed bend ahead: AI brakes and aims with this
}

export const trackLength = (() => {
  let total = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const a = points[i], b = points[(i + 1) % SAMPLES];
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
})();

// Nearest sample to (x, y), searching a window around `hint` so a kart on a
// hairpin never snaps to the other arm of the track.
export function nearestIndex(x, y, hint = 0) {
  let best = hint, bestD = Infinity;
  for (let k = -70; k <= 70; k++) {
    const i = ((hint + k) % SAMPLES + SAMPLES) % SAMPLES;
    const dx = points[i].x - x, dy = points[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

export function fullNearestIndex(x, y) {
  let best = 0, bestD = Infinity;
  for (let i = 0; i < SAMPLES; i++) {
    const dx = points[i].x - x, dy = points[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

// Signed distance from the centre line: inside |ROAD_HALF| is tarmac.
export function lateralOffset(x, y, idx) {
  const p = points[idx];
  return (x - p.x) * p.nx + (y - p.y) * p.ny;
}

// A point `ahead` samples past `idx`, shifted `side` units off the centre.
export function pointAt(idx, ahead, side = 0) {
  const p = points[((idx + ahead) % SAMPLES + SAMPLES) % SAMPLES];
  return { x: p.x + p.nx * side, y: p.y + p.ny * side, angle: p.angle };
}

export const SAMPLE_COUNT = SAMPLES;

// Item boxes sit in rows across the road at four places on the lap; boost
// pads hug the inside of two fast corners. Indices are sample numbers.
export const ITEM_ROWS = [120, 300, 470, 640];
export const BOOST_PADS = [
  { idx: 205, side: -46 }, { idx: 395, side: 46 }, { idx: 555, side: -46 },
];
