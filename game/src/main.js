// Lantern GP — a tiny kart grand prix for the browser.
// Eight karts, three laps of a lantern-lit circuit, drift boosts, item boxes
// (chili, ink blob, bubble shield, oil slick) and seven rival drivers with
// names, tempers and rubber-banding kept politely mild. No libraries, no
// network, no image files: the whole scene is canvas paths and oscillators.

import {
  points, SAMPLE_COUNT, ROAD_HALF, nearestIndex, fullNearestIndex,
  lateralOffset, pointAt, ITEM_ROWS, BOOST_PADS,
} from './track.js';
import { initAudio, engine, sfx, setMuted, isMuted } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const LAPS = 3;

let W = 1280, H = 720, DPR = 1;
function resize() {
  DPR = Math.min(1.5, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);
}
window.addEventListener('resize', resize);
resize();

// Deterministic decor: same lanterns and pines every visit.
function mulberry(seed) {
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const rng = mulberry(20261223);

const RACERS = [
  { name: 'You', color: '#e23b3b', helmet: '#ffd23f', skill: 1, player: true },
  { name: 'Miso', color: '#f2a03d', helmet: '#fff3e0', skill: 0.985 },
  { name: 'Pepper', color: '#3fa7d6', helmet: '#e23b3b', skill: 0.975 },
  { name: 'Biscuit', color: '#8a5a2b', helmet: '#f7e3b0', skill: 0.965 },
  { name: 'Noodle', color: '#59b368', helmet: '#ffffff', skill: 0.955 },
  { name: 'Pickle', color: '#7ac74f', helmet: '#2e5e2e', skill: 0.945 },
  { name: 'Mochi', color: '#f4f1ea', helmet: '#e58bb1', skill: 0.935 },
  { name: 'Waffle', color: '#c98a3d', helmet: '#5b3a1a', skill: 0.925 },
];
const ITEMS = {
  chili: { label: 'Chili Boost', icon: '🌶', color: '#e23b3b' },
  ink: { label: 'Ink Blob', icon: '●', color: '#2b2d5c' },
  bubble: { label: 'Bubble Shield', icon: '○', color: '#7fd4f7' },
  oil: { label: 'Oil Slick', icon: '◆', color: '#3a3a3a' },
};

const game = {
  mode: 'menu', // menu | countdown | race | finished
  time: 0, raceTime: 0, countT: 0, countStep: -1,
  karts: [], boxes: [], blobs: [], slicks: [], particles: [], skids: [],
  message: '', messageT: 0, shake: 0, menuT: 0, finalLapShown: false,
};
const keys = {};
let touchSteer = 0, touchGas = false;

function makeKart(def, gridSlot) {
  // Two columns on the grid, staggered rows behind the start line (sample 0).
  const row = Math.floor(gridSlot / 2), col = gridSlot % 2;
  const idx = ((SAMPLE_COUNT - 14 - row * 9) % SAMPLE_COUNT + SAMPLE_COUNT) % SAMPLE_COUNT;
  const spot = pointAt(idx, 0, col === 0 ? -38 : 38);
  return {
    ...def, x: spot.x, y: spot.y, angle: spot.angle, speed: 0,
    idx, prevIdx: idx, progress: -14 - row * 9, lap: 1, lapStart: 0,
    bestLap: null, lastLap: null, finished: false, finishTime: 0, place: gridSlot + 1,
    item: null, itemT: 0, boostT: 0, shieldT: 0, spinT: 0, driftT: 0, drifting: 0,
    lane: col === 0 ? -38 : 38, laneT: rng() * 4, wobble: rng() * Math.PI * 2,
    offroad: false, wrongWay: false, aiUseT: 0, rumble: 0,
  };
}

function resetRace() {
  game.karts = RACERS.map((def, i) => makeKart(def, i));
  game.boxes = [];
  for (const row of ITEM_ROWS) {
    for (const side of [-52, 0, 52]) {
      const p = pointAt(row, 0, side);
      game.boxes.push({ x: p.x, y: p.y, idx: row, side, active: true, respawnT: 0, bob: rng() * 6 });
    }
  }
  game.blobs = []; game.slicks = []; game.particles = []; game.skids = [];
  game.raceTime = 0; game.finalLapShown = false;
  game.message = ''; game.messageT = 0;
}
resetRace();

const player = () => game.karts[0];

function showMessage(text, dur = 2.2) {
  game.message = text; game.messageT = dur;
  statusEl.textContent = text;
}

function startCountdown() {
  resetRace();
  game.mode = 'countdown';
  game.countT = 0; game.countStep = -1;
  initAudio();
}

// ---- items ---------------------------------------------------------------

function grantItem(kart) {
  // Karts further back draw stronger items: the classic kart-racer mercy rule.
  const back = (kart.place - 1) / 7;
  const roll = rng();
  let item = 'chili';
  if (roll < 0.18 + back * 0.22) item = 'chili';
  else if (roll < 0.52) item = 'ink';
  else if (roll < 0.76) item = 'bubble';
  else item = 'oil';
  if (kart.place === 1 && item === 'chili') item = 'oil';
  kart.item = item;
  kart.aiUseT = 1.2 + rng() * 2.6;
  if (kart.player) { sfx.pickup(); showMessage(ITEMS[item].label + ' — Space to use', 1.6); }
}

function useItem(kart) {
  if (!kart.item || kart.spinT > 0) return;
  const item = kart.item;
  kart.item = null;
  if (item === 'chili') {
    kart.boostT = Math.max(kart.boostT, 1.5);
    if (kart.player) sfx.boost();
  } else if (item === 'bubble') {
    kart.shieldT = 9;
    if (kart.player) sfx.shield();
  } else if (item === 'ink') {
    game.blobs.push({
      x: kart.x + Math.cos(kart.angle) * 30, y: kart.y + Math.sin(kart.angle) * 30,
      angle: kart.angle, speed: Math.max(430, kart.speed + 260), life: 3.2, owner: kart,
    });
    if (kart.player) sfx.launch();
  } else if (item === 'oil') {
    game.slicks.push({
      x: kart.x - Math.cos(kart.angle) * 34, y: kart.y - Math.sin(kart.angle) * 34,
      life: 22, owner: kart, grace: 1.2,
    });
    if (kart.player) sfx.launch();
  }
}

function hitKart(kart, cause) {
  if (kart.finished || kart.spinT > 0) return;
  if (kart.shieldT > 0) {
    kart.shieldT = 0;
    burst(kart.x, kart.y, '#7fd4f7', 16, 130);
    if (kart.player) { sfx.shield(); showMessage('Bubble popped — saved!', 1.4); }
    return;
  }
  kart.spinT = 1.15;
  kart.boostT = 0; kart.driftT = 0; kart.drifting = 0;
  burst(kart.x, kart.y, cause === 'ink' ? '#2b2d5c' : '#222', 18, 150);
  if (kart.player) { sfx.splat(); game.shake = 0.35; showMessage(cause === 'ink' ? 'Splatted with ink!' : 'Oil slick!', 1.4); }
}

function burst(x, y, color, n, power) {
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2, v = (0.3 + rng() * 0.7) * power;
    game.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      life: 0.45 + rng() * 0.5, max: 0.95, color, size: 2.5 + rng() * 4,
    });
  }
}

// ---- driving -------------------------------------------------------------

const TOP_SPEED = 392;
function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function drivePlayer(k, dt) {
  const gas = keys.ArrowUp || keys.KeyW || touchGas;
  const brake = keys.ArrowDown || keys.KeyS;
  const left = keys.ArrowLeft || keys.KeyA || touchSteer < 0;
  const right = keys.ArrowRight || keys.KeyD || touchSteer > 0;
  const steer = (left ? -1 : 0) + (right ? 1 : 0);
  const wantDrift = (keys.ShiftLeft || keys.ShiftRight || keys.KeyK) && steer !== 0 && k.speed > 170;

  if (wantDrift && !k.drifting) { k.drifting = steer; k.driftT = 0; }
  if (k.drifting) {
    if (!keys.ShiftLeft && !keys.ShiftRight && !keys.KeyK) {
      // Release: a held drift pays out as a boost, longer drift, bigger kick.
      if (k.driftT > 0.85) { k.boostT = Math.max(k.boostT, 1.25); sfx.driftSpark(); showMessage('Drift boost!', 0.9); }
      else if (k.driftT > 0.4) { k.boostT = Math.max(k.boostT, 0.6); sfx.driftSpark(); }
      k.drifting = 0; k.driftT = 0;
    } else {
      k.driftT += dt;
      if (rng() < 0.75) {
        const spark = k.driftT > 0.85 ? '#ff9f2e' : k.driftT > 0.4 ? '#57b6ff' : '#e8f4ff';
        game.particles.push({
          x: k.x - Math.cos(k.angle) * 14, y: k.y - Math.sin(k.angle) * 14,
          vx: -Math.cos(k.angle) * 60 + (rng() - 0.5) * 90,
          vy: -Math.sin(k.angle) * 60 + (rng() - 0.5) * 90,
          life: 0.3, max: 0.3, color: spark, size: 3.4,
        });
      }
    }
  }

  const grip = Math.min(1, Math.abs(k.speed) / 130);
  const turnRate = (k.drifting ? 2.55 : 1.95) * grip;
  k.angle += steer * turnRate * dt * (k.speed < 0 ? -1 : 1);
  if (k.drifting) k.angle += k.drifting * 0.55 * dt;

  const top = (k.boostT > 0 ? TOP_SPEED * 1.42 : TOP_SPEED) * (k.offroad && k.boostT <= 0 ? 0.52 : 1);
  if (gas) k.speed += (k.boostT > 0 ? 330 : 245) * dt;
  else if (brake) k.speed -= (k.speed > 8 ? 420 : 150) * dt;
  else k.speed -= k.speed * 0.55 * dt;
  if (k.drifting) k.speed -= k.speed * 0.16 * dt;
  k.speed = Math.max(-95, Math.min(top, k.speed));
  if (!gas && k.boostT > 0) k.speed = Math.min(top, k.speed + 260 * dt);
}

function driveAI(k, dt) {
  const me = player();
  // Mild rubber-banding: rivals a long way back find a little pace, leaders
  // ease off a touch, so the pack stays a race instead of a parade.
  const gap = (me.progress - k.progress) / SAMPLE_COUNT;
  const band = Math.max(-0.045, Math.min(0.06, gap * 0.05));
  let top = TOP_SPEED * k.skill * (1 + band);
  if (k.boostT > 0) top *= 1.4;
  if (k.offroad && k.boostT <= 0) top *= 0.55;

  k.laneT -= dt;
  if (k.laneT <= 0) { k.laneT = 2.5 + rng() * 4; k.lane = (rng() * 2 - 1) * 52; }
  // Aim at the racing line: cut toward the inside of the bend ahead.
  const bend = points[(k.idx + 26) % SAMPLE_COUNT].curve;
  const racingLane = Math.max(-58, Math.min(58, k.lane - bend * 95));
  const lookAhead = 16 + Math.round(Math.abs(k.speed) / 26);
  const target = pointAt(k.idx, lookAhead, racingLane);
  const want = Math.atan2(target.y - k.y, target.x - k.x);
  const diff = angleDiff(want, k.angle);
  k.angle += Math.max(-2.1 * dt, Math.min(2.1 * dt, diff * 3.2 * dt * 3));

  const sharp = Math.abs(points[(k.idx + 20) % SAMPLE_COUNT].curve);
  const cornerTop = top * (sharp > 0.62 ? 0.66 : sharp > 0.4 ? 0.8 : sharp > 0.24 ? 0.92 : 1);
  const goal = Math.min(top, Math.max(cornerTop, top * (1 - Math.abs(diff) * 0.55)));
  if (k.speed < goal) k.speed += 235 * dt;
  else k.speed -= 330 * dt;
  k.speed = Math.max(0, Math.min(top * 1.02, k.speed));

  // Rivals use what they pick up, after a human-ish pause.
  if (k.item) {
    k.aiUseT -= dt;
    if (k.aiUseT <= 0) useItem(k);
  }
  // A rival right behind you may fancy its ink blob.
  if (k.item === 'ink' && me.progress > k.progress && me.progress - k.progress < 26) useItem(k);
}

function updateKart(k, dt) {
  k.boostT = Math.max(0, k.boostT - dt);
  k.shieldT = Math.max(0, k.shieldT - dt);
  if (k.spinT > 0) {
    k.spinT -= dt;
    k.angle += 11 * dt;
    k.speed -= k.speed * 2.6 * dt;
    if (k.spinT <= 0) k.angle = points[k.idx].angle;
  } else if (!k.finished) {
    if (k.player) drivePlayer(k, dt); else driveAI(k, dt);
  } else {
    k.speed -= k.speed * 0.8 * dt; // victory roll-out
    if (!k.player) driveAI(k, dt);
  }

  k.x += Math.cos(k.angle) * k.speed * dt;
  k.y += Math.sin(k.angle) * k.speed * dt;

  const oldIdx = k.idx;
  k.idx = nearestIndex(k.x, k.y, k.idx);
  let delta = k.idx - oldIdx;
  if (delta > SAMPLE_COUNT / 2) delta -= SAMPLE_COUNT;
  if (delta < -SAMPLE_COUNT / 2) delta += SAMPLE_COUNT;
  k.progress += delta;
  k.wrongWay = delta < 0 && Math.abs(k.speed) > 60;

  const lat = Math.abs(lateralOffset(k.x, k.y, k.idx));
  k.offroad = lat > ROAD_HALF - 4;
  if (k.offroad && Math.abs(k.speed) > 90 && rng() < 0.5) {
    game.particles.push({
      x: k.x, y: k.y, vx: (rng() - 0.5) * 70, vy: (rng() - 0.5) * 70,
      life: 0.5, max: 0.5, color: '#7fae56', size: 3.6,
    });
  }
  if (Math.abs(k.speed) > 210 && (k.drifting || Math.abs(angleDiff(k.angle, points[k.idx].angle)) > 0.5)) {
    game.skids.push({ x: k.x, y: k.y, angle: k.angle, life: 5 });
    if (game.skids.length > 700) game.skids.splice(0, game.skids.length - 700);
  }
  if (k.boostT > 0 && rng() < 0.9) {
    game.particles.push({
      x: k.x - Math.cos(k.angle) * 22, y: k.y - Math.sin(k.angle) * 22,
      vx: -Math.cos(k.angle) * 190, vy: -Math.sin(k.angle) * 190,
      life: 0.28, max: 0.28, color: rng() < 0.5 ? '#ffb02e' : '#ff6a2e', size: 6,
    });
  }

  // Lap line: progress crosses a whole multiple of the sample count.
  const lapNow = Math.floor(k.progress / SAMPLE_COUNT) + 1;
  if (lapNow > k.lap && !k.finished) {
    const lapTime = game.raceTime - k.lapStart;
    if (k.lap >= 1 && lapTime > 5) {
      k.lastLap = lapTime;
      if (!k.bestLap || lapTime < k.bestLap) k.bestLap = lapTime;
    }
    k.lapStart = game.raceTime;
    k.lap = lapNow;
    if (k.lap > LAPS) {
      k.finished = true;
      k.finishTime = game.raceTime;
      if (k.player) finishRace();
    } else if (k.player) {
      sfx.lap();
      if (k.lap === LAPS) { showMessage('Final lap!', 2.4); game.finalLapShown = true; }
      else showMessage('Lap ' + k.lap + ' of ' + LAPS, 1.8);
    }
  }

  // Item boxes and boost pads.
  if (!k.item && !k.finished) {
    for (const box of game.boxes) {
      if (!box.active) continue;
      const dx = box.x - k.x, dy = box.y - k.y;
      if (dx * dx + dy * dy < 34 * 34) {
        box.active = false; box.respawnT = 6;
        burst(box.x, box.y, '#ffd23f', 10, 110);
        grantItem(k);
        break;
      }
    }
  }
  for (const pad of BOOST_PADS) {
    const p = pointAt(pad.idx, 0, pad.side);
    const dx = p.x - k.x, dy = p.y - k.y;
    if (dx * dx + dy * dy < 42 * 42 && k.boostT < 0.7) {
      k.boostT = 0.85;
      if (k.player) sfx.boost();
    }
  }
}

function updatePlaces() {
  const sorted = [...game.karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  sorted.forEach((k, i) => { k.place = i + 1; });
  return sorted;
}

function finishRace() {
  game.mode = 'finished';
  sfx.finish();
  const p = player();
  burst(p.x, p.y, '#ffd23f', 42, 240);
  burst(p.x, p.y, '#e23b3b', 30, 190);
  showMessage('Finished!', 3);
}

function update(dt) {
  game.time += dt;
  game.messageT = Math.max(0, game.messageT - dt);
  game.shake = Math.max(0, game.shake - dt);

  if (game.mode === 'menu') { game.menuT += dt; return; }
  if (game.mode === 'countdown') {
    game.countT += dt;
    const step = Math.floor(game.countT / 0.85);
    if (step !== game.countStep && step <= 3) {
      game.countStep = step;
      sfx.count(step === 3);
      if (step === 3) { game.mode = 'race'; showMessage('GO!', 1.1); }
    }
    return;
  }

  if (game.mode === 'race' || game.mode === 'finished') {
    if (game.mode === 'race') game.raceTime += dt;
    for (const k of game.karts) updateKart(k, dt);
    updatePlaces();

    // Kart-to-kart contact: a shove, a thud, no ghosting through rivals.
    for (let i = 0; i < game.karts.length; i++) {
      for (let j = i + 1; j < game.karts.length; j++) {
        const a = game.karts[i], b = game.karts[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0.01 && d2 < 36 * 36) {
          const d = Math.sqrt(d2), push = (36 - d) / 2;
          const ux = dx / d, uy = dy / d;
          a.x -= ux * push; a.y -= uy * push;
          b.x += ux * push; b.y += uy * push;
          const rel = (a.speed - b.speed) * 0.32;
          a.speed -= rel; b.speed += rel;
          if ((a.player || b.player) && Math.abs(rel) > 26) { sfx.bump(); game.shake = Math.max(game.shake, 0.14); }
        }
      }
    }

    for (const box of game.boxes) {
      if (!box.active) { box.respawnT -= dt; if (box.respawnT <= 0) box.active = true; }
    }
    for (const blob of game.blobs) {
      blob.life -= dt;
      blob.x += Math.cos(blob.angle) * blob.speed * dt;
      blob.y += Math.sin(blob.angle) * blob.speed * dt;
      if (rng() < 0.7) game.particles.push({
        x: blob.x, y: blob.y, vx: 0, vy: 0, life: 0.32, max: 0.32, color: '#2b2d5c', size: 4,
      });
      for (const k of game.karts) {
        if (k === blob.owner || blob.life <= 0) continue;
        const dx = k.x - blob.x, dy = k.y - blob.y;
        if (dx * dx + dy * dy < 27 * 27) { hitKart(k, 'ink'); blob.life = 0; }
      }
    }
    game.blobs = game.blobs.filter((b) => b.life > 0);
    for (const slick of game.slicks) {
      slick.life -= dt; slick.grace -= dt;
      for (const k of game.karts) {
        if (slick.grace > 0 && k === slick.owner) continue;
        const dx = k.x - slick.x, dy = k.y - slick.y;
        if (dx * dx + dy * dy < 25 * 25 && Math.abs(k.speed) > 70) hitKart(k, 'oil');
      }
    }
    game.slicks = game.slicks.filter((s) => s.life > 0);
  }

  for (const p of game.particles) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; }
  game.particles = game.particles.filter((p) => p.life > 0);
  for (const s of game.skids) s.life -= dt;
  game.skids = game.skids.filter((s) => s.life > 0);

  const p = player();
  engine(Math.min(1, Math.abs(p.speed) / TOP_SPEED), game.mode === 'race');
}

// ---- scenery -------------------------------------------------------------

const decor = [];
{
  const r = mulberry(777);
  let tries = 0;
  while (decor.length < 340 && tries < 6000) {
    tries++;
    const x = (r() * 2 - 1) * 1350, y = (r() * 2 - 1) * 1250;
    const idx = fullNearestIndex(x, y);
    const d = Math.hypot(points[idx].x - x, points[idx].y - y);
    if (d < ROAD_HALF + 42) continue;
    const kind = r();
    decor.push({
      x, y, d,
      kind: kind < 0.42 ? 'pine' : kind < 0.62 ? 'lantern' : kind < 0.82 ? 'flower' : 'rock',
      s: 0.75 + r() * 0.9, hue: r(),
    });
  }
  // Lanterns also line the road itself, just off the kerbs.
  for (let i = 0; i < SAMPLE_COUNT; i += 18) {
    const side = (i / 18) % 2 === 0 ? 1 : -1;
    const p = pointAt(i, 0, side * (ROAD_HALF + 26));
    decor.push({ x: p.x, y: p.y, d: 0, kind: 'lantern', s: 1, hue: (i % 54) / 54 });
  }
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawScenery(cam) {
  // Meadow in world space (renderWorld has already applied the camera):
  // mowing stripes fixed to the ground, and the pond inside the south loop.
  ctx.fillStyle = '#2e6b34';
  ctx.fillRect(cam.x - 1700, cam.y - 1700, 3400, 3400);
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  for (let i = -14; i < 14; i += 2) ctx.fillRect(i * 190, -1700, 190, 3400);
  ctx.fillStyle = '#3d8fa8';
  ctx.beginPath(); ctx.ellipse(-60, 240, 210, 130, 0.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.beginPath(); ctx.ellipse(-110, 205, 90, 34, 0.4, 0, Math.PI * 2); ctx.fill();
}

function strokeTrack(width, style, dash = null, offset = 0) {
  ctx.strokeStyle = style;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.setLineDash(dash || []);
  ctx.beginPath();
  for (let i = 0; i <= SAMPLE_COUNT; i++) {
    const p = points[i % SAMPLE_COUNT];
    const x = p.x + p.nx * offset, y = p.y + p.ny * offset;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawTrack() {
  // Kerbs: alternating red and white chunks under a slightly narrower road.
  for (let i = 0; i < SAMPLE_COUNT; i += 6) {
    ctx.strokeStyle = (i / 6) % 2 === 0 ? '#d64541' : '#f4f1ea';
    ctx.lineWidth = ROAD_HALF * 2 + 22;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    for (let j = 0; j <= 6; j++) {
      const p = points[(i + j) % SAMPLE_COUNT];
      if (j === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }
  strokeTrack(ROAD_HALF * 2, '#4a4a52');
  strokeTrack(ROAD_HALF * 2 - 26, '#53535c');
  strokeTrack(3.5, 'rgba(255,255,255,0.75)', null, ROAD_HALF - 9);
  strokeTrack(3.5, 'rgba(255,255,255,0.75)', null, -ROAD_HALF + 9);
  strokeTrack(4, 'rgba(255,230,150,0.55)', [26, 34]);

  // Start/finish checker band and the gantry over it.
  const s0 = points[0];
  ctx.save();
  ctx.translate(s0.x, s0.y);
  ctx.rotate(s0.angle);
  for (let rI = 0; rI < 2; rI++) {
    for (let cI = 0; cI < 12; cI++) {
      ctx.fillStyle = (rI + cI) % 2 === 0 ? '#15151a' : '#f8f8f8';
      ctx.fillRect(-13 + rI * 13, -ROAD_HALF + cI * (ROAD_HALF * 2 / 12), 13, ROAD_HALF * 2 / 12);
    }
  }
  ctx.fillStyle = '#7a4a21';
  ctx.fillRect(-7, -ROAD_HALF - 44, 14, 30);
  ctx.fillRect(-7, ROAD_HALF + 14, 14, 30);
  ctx.fillStyle = '#e23b3b';
  roundRect(-16, -ROAD_HALF - 30, 32, ROAD_HALF * 2 + 60, 10); ctx.fill();
  ctx.fillStyle = '#fff7e6';
  ctx.font = 'bold 25px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.save();
  ctx.rotate(Math.PI / 2);
  ctx.fillText('★ LANTERN GP ★', 0, 1);
  ctx.restore();
  ctx.restore();

  // Boost pads: chevrons that shove you forward.
  for (const pad of BOOST_PADS) {
    const p = pointAt(pad.idx, 0, pad.side);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);
    ctx.fillStyle = 'rgba(255,150,40,0.9)';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(-22 + i * 20, -30);
      ctx.lineTo(-6 + i * 20, 0);
      ctx.lineTo(-22 + i * 20, 30);
      ctx.lineTo(-30 + i * 20, 30);
      ctx.lineTo(-14 + i * 20, 0);
      ctx.lineTo(-30 + i * 20, -30);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  // Grandstand by the start line, full of very small, very keen spectators.
  const g = pointAt(SAMPLE_COUNT - 30, 0, ROAD_HALF + 120);
  ctx.save();
  ctx.translate(g.x, g.y);
  ctx.rotate(g.angle);
  ctx.fillStyle = '#8a5a2b';
  roundRect(-150, -52, 300, 104, 8); ctx.fill();
  const crowd = mulberry(42);
  const palette = ['#e23b3b', '#ffd23f', '#3fa7d6', '#f4f1ea', '#59b368', '#e58bb1'];
  for (let rI = 0; rI < 5; rI++) {
    for (let cI = 0; cI < 26; cI++) {
      ctx.fillStyle = palette[Math.floor(crowd() * palette.length)];
      ctx.beginPath();
      ctx.arc(-138 + cI * 11, -38 + rI * 19, 4.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = '#5b3a1a';
  roundRect(-158, -66, 316, 18, 6); ctx.fill();
  ctx.restore();
}

function drawDecor(cam) {
  for (const d of decor) {
    const dx = d.x - cam.x, dy = d.y - cam.y;
    if (dx * dx + dy * dy > 1250 * 1250) continue;
    ctx.save();
    ctx.translate(d.x, d.y);
    if (d.kind === 'pine') {
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath(); ctx.ellipse(7, 10, 26 * d.s, 12 * d.s, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5b3a1a';
      ctx.fillRect(-3.5 * d.s, 6 * d.s, 7 * d.s, 16 * d.s);
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = ['#1d4d2a', '#256b38', '#2f8547'][i];
        ctx.beginPath();
        ctx.arc(0, (8 - i * 17) * d.s, (27 - i * 6) * d.s, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (d.kind === 'lantern') {
      const warm = ['#ffb02e', '#ff8a5c', '#ffd23f'][Math.floor(d.hue * 3) % 3];
      ctx.fillStyle = 'rgba(255,190,80,0.16)';
      ctx.beginPath(); ctx.arc(0, 0, 34 * d.s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#4a3220';
      ctx.fillRect(-2.4 * d.s, 0, 4.8 * d.s, 26 * d.s);
      ctx.fillStyle = warm;
      roundRect(-9 * d.s, -20 * d.s, 18 * d.s, 22 * d.s, 7 * d.s); ctx.fill();
      ctx.strokeStyle = 'rgba(120,60,20,0.55)';
      ctx.lineWidth = 1.6;
      for (const yy of [-14, -8, -2]) {
        ctx.beginPath(); ctx.moveTo(-9 * d.s, yy * d.s); ctx.lineTo(9 * d.s, yy * d.s); ctx.stroke();
      }
      ctx.fillStyle = '#7a2e1d';
      ctx.fillRect(-6 * d.s, -25 * d.s, 12 * d.s, 5 * d.s);
    } else if (d.kind === 'flower') {
      const cols = ['#ffd23f', '#e58bb1', '#f4f1ea', '#ff8a5c'];
      ctx.fillStyle = cols[Math.floor(d.hue * 4) % 4];
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.arc(Math.cos(i * 2.4) * 9 * d.s, Math.sin(i * 2.4) * 9 * d.s, 3.6 * d.s, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = '#8d9299';
      ctx.beginPath(); ctx.ellipse(0, 0, 16 * d.s, 11 * d.s, d.hue * 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#a7adb5';
      ctx.beginPath(); ctx.ellipse(-4 * d.s, -3 * d.s, 9 * d.s, 6 * d.s, d.hue * 3, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}

function drawKart(k) {
  ctx.save();
  ctx.translate(k.x, k.y);
  // Soft shadow stays put while the kart spins above it.
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.ellipse(3, 6, 24, 15, k.angle, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(k.angle);
  // Wheels
  ctx.fillStyle = '#191920';
  for (const [wx, wy] of [[13, -17], [13, 17], [-14, -18], [-14, 18]]) {
    roundRect(wx - 7, wy - 5, 14, 10, 3.5); ctx.fill();
  }
  // Body: nose, cockpit tub, side pods, rear wing.
  ctx.fillStyle = k.color;
  ctx.beginPath();
  ctx.moveTo(26, 0); ctx.lineTo(12, -11); ctx.lineTo(-16, -13);
  ctx.lineTo(-20, -6); ctx.lineTo(-20, 6); ctx.lineTo(-16, 13); ctx.lineTo(12, 11);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath();
  ctx.moveTo(26, 0); ctx.lineTo(12, -11); ctx.lineTo(2, -8); ctx.lineTo(14, 0);
  ctx.lineTo(2, 8); ctx.lineTo(12, 11);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#26262e';
  roundRect(-13, -9.5, 19, 19, 6); ctx.fill();
  ctx.fillStyle = k.color;
  roundRect(-24, -19, 7, 38, 3); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(-24, -19, 7, 6); ctx.fillRect(-24, 13, 7, 6);
  // Driver: suit shoulders and a helmet with a stripe and visor.
  ctx.fillStyle = k.helmet;
  ctx.beginPath(); ctx.arc(-3, 0, 8.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = k.color;
  ctx.fillRect(-11.4, -2.4, 16.8, 4.8);
  ctx.fillStyle = '#20242e';
  roundRect(1.5, -5.4, 4.6, 10.8, 2.2); ctx.fill();
  // Racing number on the nose.
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(16, 0, 6.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#22242c';
  ctx.font = 'bold 9px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(RACERS.findIndex((r) => r.name === k.name) + 1), 16, 0.5);
  ctx.restore();

  if (k.shieldT > 0) {
    ctx.strokeStyle = 'rgba(127,212,247,0.9)';
    ctx.fillStyle = 'rgba(127,212,247,0.16)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(k.x, k.y, 31 + Math.sin(game.time * 6) * 2, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }
  // Labels counter-rotate against the camera so they always read upright,
  // and the player arrow hovers behind the kart, pointing at it.
  ctx.save();
  ctx.translate(k.x, k.y);
  ctx.rotate(camAngle + Math.PI / 2);
  if (k.player && game.mode === 'race') {
    const bob = Math.sin(game.time * 5) * 3;
    ctx.fillStyle = '#ffd23f';
    ctx.strokeStyle = '#8a5a00';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, 42 + bob);
    ctx.lineTo(-10, 60 + bob);
    ctx.lineTo(10, 60 + bob);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (!k.player) {
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    const w = ctx.measureText(k.name).width + 12;
    roundRect(-w / 2, -50, w, 18, 9); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(k.name, 0, -36.5);
  }
  ctx.restore();
}

// ---- HUD -----------------------------------------------------------------

function fmtTime(t) {
  if (t === null || t === undefined) return '--:--.-';
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ':' + s.toFixed(1).padStart(4, '0');
}
const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][((n % 100) > 10 && (n % 100) < 14) ? 0 : Math.min(n % 10, 4)] || 'th');

function panel(x, y, w, h, alpha = 0.55) {
  ctx.fillStyle = `rgba(16,24,18,${alpha})`;
  roundRect(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1.5;
  roundRect(x, y, w, h, 14); ctx.stroke();
}

function drawMinimap(x, y, w, h) {
  panel(x, y, w, h, 0.5);
  const sx = (px) => x + w / 2 + px * (w / 2350);
  const sy = (py) => y + h / 2 + py * (h / 2250);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  points.forEach((p, i) => { if (i === 0) ctx.moveTo(sx(p.x), sy(p.y)); else ctx.lineTo(sx(p.x), sy(p.y)); });
  ctx.closePath(); ctx.stroke();
  ctx.fillStyle = '#ffd23f';
  ctx.fillRect(sx(points[0].x) - 3, sy(points[0].y) - 3, 6, 6);
  for (const k of game.karts) {
    ctx.fillStyle = k.color;
    ctx.strokeStyle = k.player ? '#fff' : 'rgba(0,0,0,0.5)';
    ctx.lineWidth = k.player ? 2.4 : 1.2;
    ctx.beginPath(); ctx.arc(sx(k.x), sy(k.y), k.player ? 6 : 4.4, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }
}

function drawHUD() {
  const p = player();
  ctx.textBaseline = 'alphabetic';

  // Position and lap, top left.
  panel(18, 16, 196, 104);
  ctx.fillStyle = '#ffd23f';
  ctx.font = '900 54px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(ordinal(p.place), 34, 72);
  const placeW = ctx.measureText(ordinal(p.place)).width;
  ctx.fillStyle = '#fff';
  ctx.font = '700 17px system-ui, sans-serif';
  ctx.fillText('of 8', 42 + placeW, 72);
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillText('Lap ' + Math.min(p.lap, LAPS) + ' / ' + LAPS, 34, 102);

  // Clock and lap times, top centre.
  panel(W / 2 - 118, 16, 236, 66);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = '800 27px ui-monospace, monospace';
  ctx.fillText(fmtTime(game.raceTime), W / 2, 50);
  ctx.font = '600 13.5px system-ui, sans-serif';
  ctx.fillStyle = '#cfe8d2';
  ctx.fillText('last ' + fmtTime(p.lastLap) + '   best ' + fmtTime(p.bestLap), W / 2, 71);

  // Item slot, top right.
  panel(W - 150, 16, 132, 104);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#cfe8d2';
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillText('ITEM · SPACE', W - 84, 40);
  if (p.item) {
    const item = ITEMS[p.item];
    ctx.fillStyle = item.color;
    ctx.beginPath(); ctx.arc(W - 84, 72, 24, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = p.item === 'chili' ? '26px system-ui' : '900 24px system-ui, sans-serif';
    ctx.fillText(item.icon, W - 84, 81);
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText(item.label, W - 84, 112);
  } else {
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath(); ctx.arc(W - 84, 76, 23, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillText('drive through ?', W - 84, 112);
  }

  drawMinimap(W - 218, H - 218, 200, 200);

  // Live standings, bottom left.
  const sorted = updatePlaces();
  panel(18, H - 18 - 8 * 21 - 14, 172, 8 * 21 + 14, 0.46);
  ctx.textAlign = 'left';
  sorted.forEach((k, i) => {
    const y = H - 18 - (7 - i) * 21 - 8;
    ctx.fillStyle = k.color;
    ctx.beginPath(); ctx.arc(38, y - 4.5, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = k.player ? '#ffd23f' : '#fff';
    ctx.font = (k.player ? '800' : '600') + ' 14.5px system-ui, sans-serif';
    ctx.fillText((i + 1) + '. ' + k.name, 52, y);
    if (k.finished) { ctx.textAlign = 'right'; ctx.fillText('🏁', 178, y); ctx.textAlign = 'left'; }
  });

  // Speed ribbon, bottom centre.
  const ratio = Math.min(1, Math.abs(p.speed) / (TOP_SPEED * 1.42));
  panel(W / 2 - 130, H - 52, 260, 34, 0.46);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  roundRect(W / 2 - 118, H - 40, 236, 10, 5); ctx.fill();
  ctx.fillStyle = p.boostT > 0 ? '#ff8a2e' : '#ffd23f';
  roundRect(W / 2 - 118, H - 40, 236 * ratio, 10, 5); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(Math.round(Math.abs(p.speed) * 0.42) + ' km/h' + (p.drifting ? '  ·  DRIFTING' : ''), W / 2, H - 44);

  if (p.wrongWay && game.mode === 'race') {
    ctx.fillStyle = '#ff5c5c';
    ctx.font = '900 40px system-ui, sans-serif';
    ctx.fillText('WRONG WAY!', W / 2, 150);
  }
  if (game.messageT > 0 && game.message) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, game.messageT);
    ctx.font = '900 44px system-ui, sans-serif';
    ctx.lineWidth = 7;
    ctx.strokeStyle = 'rgba(20,30,20,0.75)';
    ctx.strokeText(game.message, W / 2, 168);
    ctx.fillStyle = '#ffd23f';
    ctx.fillText(game.message, W / 2, 168);
    ctx.restore();
  }
}

function drawCountdown() {
  const step = Math.min(3, Math.floor(game.countT / 0.85));
  panel(W / 2 - 150, 90, 300, 150, 0.62);
  ctx.textAlign = 'center';
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = step > i ? '#e23b3b' : 'rgba(255,255,255,0.22)';
    ctx.beginPath(); ctx.arc(W / 2 - 62 + i * 62, 150, 24, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 3; ctx.stroke();
  }
  ctx.fillStyle = '#fff';
  ctx.font = '800 24px system-ui, sans-serif';
  ctx.fillText(step >= 3 ? 'GO!' : 'On the grid…', W / 2, 215);
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillStyle = '#cfe8d2';
  ctx.fillText('↑ drive · ←→ steer · Shift drift · Space item', W / 2, 272);
}

function drawMenu() {
  // Slow orbit over the whole circuit behind the title card.
  const a = game.menuT * 0.05;
  const cam = { x: Math.cos(a) * 260, y: Math.sin(a) * 200, angle: -Math.PI / 2 + Math.sin(a) * 0.24, scale: Math.min(W, H) / 2500 };
  renderWorld(cam);
  ctx.fillStyle = 'rgba(12,26,16,0.42)';
  ctx.fillRect(0, 0, W, H);

  const cw = Math.min(640, W - 48), ch = 430;
  const x = (W - cw) / 2, y = (H - ch) / 2;
  panel(x, y, cw, ch, 0.78);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23f';
  ctx.font = '900 68px system-ui, sans-serif';
  ctx.fillText('🏮 LANTERN GP', W / 2, y + 96);
  ctx.fillStyle = '#fff';
  ctx.font = '600 19px system-ui, sans-serif';
  ctx.fillText('Eight karts. Three laps. One very smug trophy.', W / 2, y + 134);
  ctx.font = '500 16.5px system-ui, sans-serif';
  ctx.fillStyle = '#d9ecd9';
  const lines = [
    '↑ / W drive      ↓ / S brake & reverse',
    '← → / A D steer      Shift drift (release for boost)',
    'Space use item      M mute      R restart',
    'Touch: hold left / right side to steer',
    '',
    'Item boxes hold chili boosts, ink blobs,',
    'bubble shields and oil slicks. Mind the grass:',
    'it is slower than it looks, and it looks slow.',
  ];
  lines.forEach((line, i) => ctx.fillText(line, W / 2, y + 182 + i * 27));

  const pulse = 1 + Math.sin(game.time * 4) * 0.025;
  ctx.save();
  ctx.translate(W / 2, y + ch - 52);
  ctx.scale(pulse, pulse);
  ctx.fillStyle = '#e23b3b';
  roundRect(-150, -27, 300, 54, 27); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = '900 24px system-ui, sans-serif';
  ctx.fillText('START RACE  ⏎', 0, 8);
  ctx.restore();
}

function drawFinish() {
  const sorted = updatePlaces();
  const p = player();
  const cw = Math.min(560, W - 48), ch = 470;
  const x = (W - cw) / 2, y = (H - ch) / 2;
  ctx.fillStyle = 'rgba(12,26,16,0.45)';
  ctx.fillRect(0, 0, W, H);
  panel(x, y, cw, ch, 0.85);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23f';
  ctx.font = '900 46px system-ui, sans-serif';
  ctx.fillText(p.place === 1 ? '🏆 YOU WIN!' : '🏁 ' + ordinal(p.place) + ' place', W / 2, y + 64);
  ctx.fillStyle = '#fff';
  ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillText('Your time ' + fmtTime(p.finishTime) + ' · best lap ' + fmtTime(p.bestLap), W / 2, y + 96);
  sorted.forEach((k, i) => {
    const ry = y + 138 + i * 36;
    if (k.player) { ctx.fillStyle = 'rgba(255,210,63,0.2)'; roundRect(x + 26, ry - 24, cw - 52, 32, 9); ctx.fill(); }
    ctx.fillStyle = k.color;
    ctx.beginPath(); ctx.arc(x + 62, ry - 8, 10, 0, Math.PI * 2); ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = k.player ? '#ffd23f' : '#fff';
    ctx.font = (k.player ? '800' : '600') + ' 19px system-ui, sans-serif';
    ctx.fillText((i + 1) + '.  ' + k.name, x + 86, ry);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#cfe8d2';
    ctx.font = '600 16px ui-monospace, monospace';
    ctx.fillText(k.finished ? fmtTime(k.finishTime) : 'lap ' + Math.min(k.lap, LAPS), x + cw - 44, ry);
    ctx.textAlign = 'center';
  });
  ctx.fillStyle = '#e23b3b';
  roundRect(W / 2 - 140, y + ch - 62, 280, 46, 23); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = '900 21px system-ui, sans-serif';
  ctx.fillText('RACE AGAIN  ⏎', W / 2, y + ch - 32);
}

// ---- world rendering -----------------------------------------------------

let camAngle = -Math.PI / 2;
function renderWorld(cam) {
  camAngle = cam.angle;
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-cam.angle - Math.PI / 2);
  ctx.scale(cam.scale, cam.scale);
  ctx.translate(-cam.x, -cam.y);
  drawScenery(cam);
  drawTrack();
  for (const s of game.skids) {
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.angle);
    ctx.fillStyle = `rgba(20,20,24,${Math.min(0.4, s.life * 0.12)})`;
    ctx.fillRect(-9, -17, 12, 6);
    ctx.fillRect(-9, 11, 12, 6);
    ctx.restore();
  }
  for (const slick of game.slicks) {
    ctx.fillStyle = 'rgba(24,24,30,0.85)';
    ctx.beginPath(); ctx.ellipse(slick.x, slick.y, 24, 17, slick.x * 0.01, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(140,170,255,0.35)';
    ctx.beginPath(); ctx.ellipse(slick.x - 6, slick.y - 4, 9, 5, 0.4, 0, Math.PI * 2); ctx.fill();
  }
  drawDecor(cam);
  for (const box of game.boxes) {
    if (!box.active) continue;
    const bob = Math.sin(game.time * 3.4 + box.bob) * 4;
    ctx.save();
    ctx.translate(box.x, box.y + bob * 0.3);
    ctx.rotate(Math.sin(game.time * 2.2 + box.bob) * 0.24);
    ctx.fillStyle = 'rgba(255,210,63,0.28)';
    ctx.beginPath(); ctx.arc(0, 0, 27 + Math.sin(game.time * 4 + box.bob) * 3, 0, Math.PI * 2); ctx.fill();
    const grad = ctx.createLinearGradient(-15, -15, 15, 15);
    grad.addColorStop(0, '#ffe98a'); grad.addColorStop(1, '#f2a03d');
    ctx.fillStyle = grad;
    roundRect(-16, -16, 32, 32, 8); ctx.fill();
    ctx.strokeStyle = '#fff7e6'; ctx.lineWidth = 3;
    roundRect(-16, -16, 32, 32, 8); ctx.stroke();
    ctx.fillStyle = '#a83a12';
    ctx.font = '900 25px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, 1.5);
    ctx.restore();
  }
  for (const blob of game.blobs) {
    ctx.fillStyle = '#2b2d5c';
    ctx.beginPath(); ctx.arc(blob.x, blob.y, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.arc(blob.x - 4, blob.y - 4, 4, 0, Math.PI * 2); ctx.fill();
  }
  const order = [...game.karts].sort((a, b) => a.y - b.y);
  for (const k of order) drawKart(k);
  for (const p of game.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

function render() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = '#2e6b34';
  ctx.fillRect(0, 0, W, H);
  if (game.mode === 'menu') { drawMenu(); return; }

  const p = player();
  const look = 90 + Math.abs(p.speed) * 0.22;
  const shakeX = game.shake > 0 ? (rng() - 0.5) * 14 * game.shake : 0;
  const shakeY = game.shake > 0 ? (rng() - 0.5) * 14 * game.shake : 0;
  const cam = {
    x: p.x + Math.cos(p.angle) * look * 0.55 + shakeX,
    y: p.y + Math.sin(p.angle) * look * 0.55 + shakeY,
    angle: p.angle,
    scale: Math.min(W, H) / 860,
  };
  renderWorld(cam);
  drawHUD();
  if (game.mode === 'countdown') drawCountdown();
  if (game.mode === 'finished') drawFinish();
}

// ---- input ---------------------------------------------------------------

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  initAudio();
  if (e.code === 'Space' && game.mode === 'race') useItem(player());
  if (e.code === 'KeyM') { setMuted(!isMuted()); showMessage(isMuted() ? 'Sound off' : 'Sound on', 1); }
  if (e.code === 'Enter' && (game.mode === 'menu' || game.mode === 'finished')) startCountdown();
  if (e.code === 'KeyR' && game.mode !== 'menu') startCountdown();
  if (e.code === 'Escape' && game.mode !== 'menu') { game.mode = 'menu'; resetRace(); engine(0, false); }
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
canvas.addEventListener('pointerdown', (e) => {
  initAudio();
  if (game.mode === 'menu' || game.mode === 'finished') { startCountdown(); return; }
  touchGas = true;
  touchSteer = e.clientX < W / 2 ? -1 : 1;
});
canvas.addEventListener('pointermove', (e) => {
  if (touchGas) touchSteer = e.clientX < W / 2 ? -1 : 1;
});
const endTouch = () => { touchGas = false; touchSteer = 0; };
canvas.addEventListener('pointerup', endTouch);
canvas.addEventListener('pointercancel', endTouch);

// ---- screenshot staging (?shot=grid|race|drift|finish) -------------------

function stageShot(name) {
  resetRace();
  game.time = 12.4;
  const place = (k, idx, side, speed) => {
    const spot = pointAt(idx, 0, side);
    k.x = spot.x; k.y = spot.y; k.angle = spot.angle; k.speed = speed;
    k.idx = ((idx % SAMPLE_COUNT) + SAMPLE_COUNT) % SAMPLE_COUNT;
    k.progress = idx;
    k.lap = 2;
  };
  if (name === 'grid') {
    game.mode = 'countdown';
    game.countT = 1.8; game.countStep = 2;
    game.karts.forEach((k, i) => { k.lap = 1; k.progress = -14 - Math.floor(i / 2) * 9; });
  } else if (name === 'race') {
    game.mode = 'race'; game.raceTime = 33.6;
    place(game.karts[1], 332, -34, 350);
    place(game.karts[2], 326, 30, 338);
    place(game.karts[0], 318, -8, 366);
    place(game.karts[3], 312, 44, 330);
    place(game.karts[4], 306, -48, 322);
    place(game.karts[5], 298, 12, 315);
    place(game.karts[6], 290, -30, 305);
    place(game.karts[7], 282, 40, 298);
    player().item = 'chili';
    player().boostT = 0.9;
    player().lastLap = 23.4; player().bestLap = 23.4;
    game.blobs.push({ x: pointAt(344, 0, -20).x, y: pointAt(344, 0, -20).y, angle: points[344].angle, speed: 0, life: 2, owner: game.karts[1] });
    for (let i = 0; i < 26; i++) {
      const back = pointAt(318 - i, 0, -8 + Math.sin(i * 0.6) * 5);
      game.skids.push({ x: back.x, y: back.y, angle: back.angle, life: 4 });
      game.particles.push({
        x: player().x - Math.cos(player().angle) * (24 + i * 5),
        y: player().y - Math.sin(player().angle) * (24 + i * 5),
        vx: 0, vy: 0, life: 0.3, max: 0.3,
        color: i % 2 ? '#ffb02e' : '#ff6a2e', size: 6.5 - i * 0.16,
      });
    }
    showMessage('Lap 2 of 3', 2);
  } else if (name === 'drift') {
    game.mode = 'race'; game.raceTime = 54.2;
    place(game.karts[0], 488, 26, 330);
    player().angle += 0.52;
    player().drifting = 1; player().driftT = 1.1;
    player().item = 'bubble'; player().shieldT = 6;
    player().lap = 3; player().lastLap = 22.8; player().bestLap = 22.8;
    place(game.karts[1], 502, -30, 344);
    place(game.karts[2], 474, -44, 318);
    place(game.karts[3], 466, 40, 310);
    place(game.karts[4], 458, -12, 302);
    place(game.karts[5], 450, 30, 296);
    place(game.karts[6], 442, -38, 290);
    place(game.karts[7], 434, 8, 284);
    for (let i = 0; i < 34; i++) {
      const back = pointAt(488 - i, 0, 26 - i * 0.7);
      game.skids.push({ x: back.x, y: back.y, angle: back.angle + 0.5, life: 4.5 });
      game.particles.push({
        x: player().x - Math.cos(player().angle) * 16 + (rng() - 0.5) * 46,
        y: player().y - Math.sin(player().angle) * 16 + (rng() - 0.5) * 46,
        vx: 0, vy: 0, life: 0.3, max: 0.3,
        color: i % 3 ? '#ff9f2e' : '#57b6ff', size: 3.8,
      });
    }
    showMessage('Final lap!', 2);
  } else if (name === 'finish') {
    game.mode = 'finished'; game.raceTime = 71.4;
    place(game.karts[0], 8, 0, 120);
    player().lap = 4; player().finished = true; player().finishTime = 71.4;
    player().bestLap = 22.9; player().lastLap = 23.6;
    const times = [72.8, 74.1, 75.6, 77.2, 78.9, 80.4, 82.1];
    game.karts.slice(1).forEach((k, i) => {
      place(k, SAMPLE_COUNT - 24 - i * 16, (i % 2 ? 34 : -34), 300);
      k.lap = 3; k.finished = i < 2; k.finishTime = times[i];
      if (i < 2) k.progress = SAMPLE_COUNT * 3 + 4 - i * 8;
    });
    player().progress = SAMPLE_COUNT * 3 + 8;
    for (let i = 0; i < 60; i++) {
      game.particles.push({
        x: player().x + (rng() - 0.5) * 420, y: player().y + (rng() - 0.5) * 300,
        vx: 0, vy: 0, life: 0.8, max: 0.8,
        color: ['#ffd23f', '#e23b3b', '#3fa7d6', '#59b368'][i % 4], size: 4.5,
      });
    }
  }
  updatePlaces();
  render();
}

if (SHOT) {
  stageShot(SHOT);
} else {
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    render();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
