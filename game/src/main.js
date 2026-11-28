// HIDE & GOBBLE — The Great Turkey Escape
// A top-down night-stealth escape game: a turkey slips out of its pen on
// Thanksgiving eve and must cross the farmyard unseen — past the farmer's
// lantern cone, the farm dog and the cook with the carving knife — grab
// five golden corn cobs, then slip through the forest gate. Hay bales
// block sight, bushes hide you, the oven glows hot. Original code, art
// and sound; no network, no loaded assets — everything is drawn and
// synthesised here. Deterministic: ?seed=N fixes the run;
// ?shot=start|play|danger|end stages a screenshot scene;
// ?autopilot=1 plays itself (BFS pathing + hide-and-wait stealth).
'use strict';

const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const W = 1280, H = 800, TS = 32, COLS = 40, ROWS = 25;
const CORN_GOAL = 5;

const params = new URLSearchParams(location.search);
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let seed = Number(params.get('seed') || '7') >>> 0;
let rng = mulberry32(seed);
function reseed(s) { seed = s >>> 0; rng = mulberry32(seed); }

// ---------- tiny storage helper, defensive: never crash on storage ----------
function loadBest() {
  try { return Number(localStorage.getItem('hidegobble.best') || '0') || 0; }
  catch (e) { return 0; }
}
function saveBest(v) {
  try { localStorage.setItem('hidegobble.best', String(v)); } catch (e) { /* offline-safe */ }
}

// ---------- audio: WebAudio synth, created lazily on first gesture ----------
let AC = null, muted = false;
function audio() {
  if (!AC) {
    try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; }
  }
  if (AC && AC.state === 'suspended') AC.resume().catch(() => {});
  return AC;
}
function tone(freq, dur, type, vol, slideTo) {
  if (muted) return;
  const ac = audio(); if (!ac) return;
  try {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, ac.currentTime);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ac.currentTime + dur);
    g.gain.setValueAtTime(vol || 0.12, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(); o.stop(ac.currentTime + dur + 0.02);
  } catch (e) { /* sound is optional */ }
}
const sfx = {
  gobble() { tone(300, 0.09, 'square', 0.10, 180); setTimeout(() => tone(260, 0.09, 'square', 0.09, 160), 90); },
  pickup() { tone(880, 0.09, 'sine', 0.14, 1320); setTimeout(() => tone(1320, 0.1, 'sine', 0.10, 1760), 70); },
  heal()   { tone(523, 0.12, 'sine', 0.12, 784); },
  alert()  { tone(220, 0.18, 'sawtooth', 0.12, 440); },
  caught() { tone(180, 0.4, 'sawtooth', 0.16, 60); },
  burn()   { tone(90, 0.3, 'sawtooth', 0.14, 50); },
  win()    { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.22, 'triangle', 0.14), i * 130)); },
  click()  { tone(660, 0.05, 'sine', 0.08); },
};

// ---------- map ----------
// '#' fence/wall  'H' hay bale  'T' tree  'B' bush (hide)  '.' dirt  'g' grass
// 'O' oven (hot) 'C' corn  'P' pumpkin  'S' start pen  'G' forest gate
const MAP_RAW = [
  '########################################',
  '#HHHHHHH#..........#..........#BBBBBBB##',
  '#HHHHHHH#..C.......#....C.....#BBBBBBB##',
  '#HHHHHHH#..........#..........#BBBBBBB##',
  '#HHHHHHH#..OOO.....#....P.....#BBBBBBB##',
  '#HHHHHHH#..OOO.....#..........#BBBBBBB##',
  '#....HHH#..........#..........#....TT###',
  '#......................................#',
  '#..H........H..........H.........H.....#',
  '#..H........H....C.....H.........H.....#',
  '#..H........H..........H.........H.....#',
  '#......................................#',
  '#.....BBBB......HHHH......BBBB.........#',
  '#.....BBBB......HHHH......BBBB.........#',
  '#......................................#',
  '#..H........H..........H.........H.....#',
  '#..H....P...H....C.....H....C....H.....#',
  '#..H........H..........H.........H.....#',
  '#......................................#',
  '#....HHHH..........HHHH..........TT....#',
  '#....HHHH..........HHHH..........TT....#',
  '#......................................#',
  '#SS....................................#',
  '#SS...............................GGG..#',
  '########################################',
];
// Defensive: pad/truncate every row to COLS so a typo can never break play.
const MAP = MAP_RAW.map((r) => (r + '#'.repeat(COLS)).slice(0, COLS));

function tileAt(tx, ty) {
  if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return '#';
  return MAP[ty][tx];
}
function isWalk(tx, ty) {
  const t = tileAt(tx, ty);
  return t !== '#' && t !== 'H' && t !== 'T';
}
function blocksSight(tx, ty) {
  const t = tileAt(tx, ty);
  return t === '#' || t === 'H' || t === 'T';
}
function inBush(x, y) { return tileAt(Math.floor(x / TS), Math.floor(y / TS)) === 'B'; }
function inOven(x, y) { return tileAt(Math.floor(x / TS), Math.floor(y / TS)) === 'O'; }
function onGate(x, y) { return tileAt(Math.floor(x / TS), Math.floor(y / TS)) === 'G'; }

// Line of sight: sample along the segment, blocked by fence/hay/tree.
function los(x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(d / 8));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (blocksSight(Math.floor((x0 + dx * t) / TS), Math.floor((y0 + dy * t) / TS))) return false;
  }
  return true;
}
function angDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// BFS pathing on tiles. Oven tiles cost extra so paths route around the heat.
function findPath(sx, sy, gx, gy) {
  if (!isWalk(gx, gy)) return null;
  const key = (x, y) => y * COLS + x;
  const prev = new Map(), cost = new Map();
  const open = [[0, sx, sy]];
  cost.set(key(sx, sy), 0);
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
    const [, cx, cy] = open.splice(bi, 1)[0];
    if (cx === gx && cy === gy) {
      const path = [];
      let k = key(gx, gy), px = gx, py = gy;
      while (px !== sx || py !== sy) {
        path.unshift([px, py]);
        const p = prev.get(k); px = p[0]; py = p[1]; k = key(px, py);
      }
      return path;
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (!isWalk(nx, ny)) continue;
      const nc = (cost.get(key(cx, cy)) || 0) + (tileAt(nx, ny) === 'O' ? 8 : 1);
      if (cost.has(key(nx, ny)) && cost.get(key(nx, ny)) <= nc) continue;
      cost.set(key(nx, ny), nc);
      prev.set(key(nx, ny), [cx, cy]);
      open.push([nc, nx, ny]);
    }
  }
  return null;
}

// ---------- pickups ----------
const cornSpots = [], pumpkinSpots = [];
let startTile = [2, 22], gateTile = [37, 23];
for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
  const t = MAP[y][x];
  if (t === 'C') cornSpots.push([x, y]);
  if (t === 'P') pumpkinSpots.push([x, y]);
  if (t === 'S') startTile = [x, y];
  if (t === 'G') gateTile = [x, y];
}

// ---------- state ----------
const START = { x: (startTile[0] + 0.5) * TS, y: (startTile[1] + 0.5) * TS };
const GATE = { x: (gateTile[0] + 0.5) * TS, y: (gateTile[1] + 0.5) * TS };
let phase = 'title'; // title | play | pause | caught | escaped
let player, enemies, corns, pumpkins, score, lives, alert, heat, timeSec;
let best = loadBest();
let invuln = 0, shakeT = 0, msg = '', msgT = 0, flashRed = 0;
let clickTarget = null, autoPath = [], autoMode = false;
let seenNow = false, chaseT = 0;

function makeEnemy(kind, wps, speed, chaseSpeed, range, fov, color) {
  return {
    kind, wps, wp: 0, speed, chaseSpeed, range, fov, color,
    x: (wps[0][0] + 0.5) * TS, y: (wps[0][1] + 0.5) * TS,
    face: 0, state: 'patrol', pauseT: 0, home: { x: (wps[0][0] + 0.5) * TS, y: (wps[0][1] + 0.5) * TS },
  };
}
function resetGame() {
  reseed(seed);
  player = { x: START.x, y: START.y, r: 12, face: -Math.PI / 2, sneak: false, moving: false };
  enemies = [
    makeEnemy('farmer', [[9, 7], [30, 7], [30, 11], [9, 11]], 58, 112, 235, 1.35, '#3b6fd4'),
    makeEnemy('dog', [[26, 18], [36, 18], [36, 21], [26, 21]], 92, 150, 175, 1.45, '#8a5a2b'),
    makeEnemy('cook', [[14, 7], [14, 10], [20, 10], [20, 7]], 48, 95, 165, 1.25, '#e8e8e8'),
  ];
  corns = cornSpots.map(([x, y]) => ({ x: (x + 0.5) * TS, y: (y + 0.5) * TS, got: false }));
  pumpkins = pumpkinSpots.map(([x, y]) => ({ x: (x + 0.5) * TS, y: (y + 0.5) * TS, got: false }));
  score = 0; lives = 3; alert = 0; heat = 0; timeSec = 0;
  invuln = 0; shakeT = 0; msg = ''; msgT = 0; flashRed = 0;
  clickTarget = null; autoPath = []; chaseT = 0; seenNow = false;
}
resetGame();

function showMsg(t) { msg = t; msgT = 2.2; }
function loseLife(why) {
  if (invuln > 0 || phase !== 'play') return;
  lives--;
  shakeT = 0.35; flashRed = 0.5;
  if (why === 'burn') { sfx.burn(); showMsg('TOO HOT! The oven nearly roasted you!'); }
  else { sfx.caught(); showMsg(why === 'dog' ? 'The farm dog caught you!' : 'CAUGHT by the ' + why + '!'); }
  if (lives <= 0) {
    phase = 'caught';
    if (score > best) { best = score; saveBest(best); }
    return;
  }
  player.x = START.x; player.y = START.y; invuln = 2.5; heat = 0; alert = 0; chaseT = 0;
  clickTarget = null; autoPath = [];
  for (const e of enemies) { e.x = e.home.x; e.y = e.home.y; e.wp = 0; e.state = 'patrol'; }
}
function winGame() {
  phase = 'escaped';
  const bonus = Math.max(0, 900 - Math.floor(timeSec) * 3);
  score += bonus;
  if (score > best) { best = score; saveBest(best); }
  sfx.win();
}

// ---------- update ----------
const keys = {};
let mouse = { x: 0, y: 0 };

function moveCircle(o, dx, dy, r) {
  // Axis-separated collision against blocking tiles.
  let nx = o.x + dx;
  if (!hitsWall(nx, o.y, r)) o.x = nx;
  let ny = o.y + dy;
  if (!hitsWall(o.x, ny, r)) o.y = ny;
}
function hitsWall(x, y, r) {
  for (const [cx, cy] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) {
    const tx = Math.floor((x + cx * r) / TS), ty = Math.floor((y + cy * r) / TS);
    if (!isWalk(tx, ty)) return true;
  }
  return false;
}

function enemySees(e) {
  const dx = player.x - e.x, dy = player.y - e.y;
  const d = Math.hypot(dx, dy);
  const range = e.range * (player.sneak ? 0.55 : 1);
  if (d > range) return false;
  if (Math.abs(angDiff(Math.atan2(dy, dx), e.face)) > e.fov / 2 && d > 34) return false;
  if (inBush(player.x, player.y) && d > 45) return false;
  if (invuln > 0) return false;
  return los(e.x, e.y, player.x, player.y);
}

function update(dt) {
  if (phase !== 'play') return;
  timeSec += dt;
  if (invuln > 0) invuln -= dt;
  if (shakeT > 0) shakeT -= dt;
  if (flashRed > 0) flashRed -= dt;
  if (msgT > 0) msgT -= dt;

  // --- player movement: keyboard, click-to-move, or autopilot ---
  let mvx = 0, mvy = 0;
  if (keys['arrowup'] || keys['w']) mvy -= 1;
  if (keys['arrowdown'] || keys['s']) mvy += 1;
  if (keys['arrowleft'] || keys['a']) mvx -= 1;
  if (keys['arrowright'] || keys['d']) mvx += 1;
  player.sneak = !!(keys['shift']);
  if (mvx || mvy) { clickTarget = null; autoPath = []; }
  else if (autoMode) autopilot(dt);
  else if (clickTarget) {
    const dx = clickTarget.x - player.x, dy = clickTarget.y - player.y;
    if (Math.hypot(dx, dy) < 8) clickTarget = null;
    else { mvx = dx / Math.hypot(dx, dy); mvy = dy / Math.hypot(dx, dy); }
  }
  if (mvx || mvy) {
    const len = Math.hypot(mvx, mvy);
    const sp = (player.sneak ? 88 : 152) * (inBush(player.x, player.y) ? 0.8 : 1);
    moveCircle(player, (mvx / len) * sp * dt, (mvy / len) * sp * dt, player.r);
    player.face = Math.atan2(mvy, mvx);
    player.moving = true;
  } else player.moving = false;

  // --- oven heat ---
  if (inOven(player.x, player.y)) {
    heat += 55 * dt;
    if (heat >= 100) { heat = 0; loseLife('burn'); return; }
  } else heat = Math.max(0, heat - 45 * dt);

  // --- pickups ---
  for (const c of corns) {
    if (!c.got && Math.hypot(player.x - c.x, player.y - c.y) < 26) {
      c.got = true; score += 100; sfx.pickup();
      showMsg('Golden corn! ' + corns.filter((k) => k.got).length + ' / ' + CORN_GOAL);
    }
  }
  for (const p of pumpkins) {
    if (!p.got && Math.hypot(player.x - p.x, player.y - p.y) < 26) {
      p.got = true; score += 50; sfx.heal();
      if (lives < 3) { lives++; showMsg('Pumpkin! +1 life, feeling brave.'); }
      else showMsg('Pumpkin! +50 score.');
    }
  }

  // --- gate: only opens once every corn is grabbed ---
  if (corns.every((c) => c.got) && onGate(player.x, player.y)) { winGame(); return; }

  // --- enemies: patrol, spot, chase ---
  seenNow = false;
  let anyChase = false;
  for (const e of enemies) {
    const sees = enemySees(e);
    if (sees) {
      seenNow = true;
      const d = Math.hypot(player.x - e.x, player.y - e.y);
      alert += (42 + 58 * (1 - d / e.range)) * dt;
      if (e.kind === 'dog' && alert < 60) alert = Math.min(100, alert + 30 * dt);
      if (alert >= 100 && e.state !== 'chase') { e.state = 'chase'; chaseT = 4; sfx.alert(); showMsg(e.kind === 'farmer' ? 'SPOTTED! The farmer is coming!' : 'SPOTTED! Run!'); }
    }
    if (e.state === 'chase') {
      anyChase = true;
      const dx = player.x - e.x, dy = player.y - e.y, d = Math.hypot(dx, dy) || 1;
      e.face = Math.atan2(dy, dx);
      moveCircle(e, (dx / d) * e.chaseSpeed * dt, (dy / d) * e.chaseSpeed * dt, 12);
      if (d < 30) { loseLife(e.kind); return; }
    } else {
      if (e.pauseT > 0) { e.pauseT -= dt; }
      else {
        const wp = e.wps[e.wp];
        const tx = (wp[0] + 0.5) * TS, ty = (wp[1] + 0.5) * TS;
        const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
        if (d < 8) { e.wp = (e.wp + 1) % e.wps.length; e.pauseT = 0.6 + rng() * 0.8; }
        else {
          e.face = Math.atan2(dy, dx);
          moveCircle(e, (dx / d) * e.speed * dt, (dy / d) * e.speed * dt, 12);
        }
      }
    }
  }
  if (anyChase) { chaseT -= dt; if (chaseT <= 0) for (const e of enemies) e.state = 'patrol'; }
  if (!seenNow) alert = Math.max(0, alert - 30 * dt);
  else alert = Math.min(100, alert);
}

// ---------- autopilot: BFS to nearest corn, then the gate; hide when seen ----------
function nearestBushTile() {
  const px = Math.floor(player.x / TS), py = Math.floor(player.y / TS);
  let bestT = null, bestD = 1e9;
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    if (MAP[y][x] !== 'B') continue;
    const d = Math.abs(x - px) + Math.abs(y - py);
    if (d < bestD) { bestD = d; bestT = [x, y]; }
  }
  return bestT;
}
let autoWaitT = 0, autoGoal = null;
function autopilot(dt) {
  const px = Math.floor(player.x / TS), py = Math.floor(player.y / TS);
  // If anyone can see us, freeze in place (or duck to a bush) until the heat dies down.
  if (seenNow || alert > 35) {
    autoWaitT += dt;
    if (!inBush(player.x, player.y)) {
      const b = nearestBushTile();
      if (b && Math.abs(b[0] - px) + Math.abs(b[1] - py) <= 5) {
        const p = findPath(px, py, b[0], b[1]);
        if (p && p.length) { followPath(p, dt); return; }
      }
    }
    return; // stand still, hidden or out of the cone
  }
  autoWaitT = 0;
  // Pick a goal: nearest ungrabbed corn, else the gate.
  const need = corns.filter((c) => !c.got);
  let gx, gy;
  if (need.length) {
    let bd = 1e9, bg = null;
    for (const c of need) {
      const tx = Math.floor(c.x / TS), ty = Math.floor(c.y / TS);
      const d = Math.abs(tx - px) + Math.abs(ty - py);
      if (d < bd) { bd = d; bg = [tx, ty]; }
    }
    gx = bg[0]; gy = bg[1];
  } else { gx = gateTile[0]; gy = gateTile[1]; }
  if (!autoGoal || autoGoal[0] !== gx || autoGoal[1] !== gy || !autoPath.length) {
    autoGoal = [gx, gy];
    autoPath = findPath(px, py, gx, gy) || [];
  }
  followPath(autoPath, dt);
}
function followPath(path, dt) {
  if (!path.length) return;
  const [tx, ty] = path[0];
  const cx = (tx + 0.5) * TS, cy = (ty + 0.5) * TS;
  const dx = cx - player.x, dy = cy - player.y, d = Math.hypot(dx, dy);
  if (d < 6) { path.shift(); return; }
  const sp = 152;
  moveCircle(player, (dx / d) * sp * dt, (dy / d) * sp * dt, player.r);
  player.face = Math.atan2(dy, dx);
  player.moving = true;
}

// ---------- rendering ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function drawTurkey(x, y, face, scale) {
  const s = scale || 1;
  ctx.save(); ctx.translate(x, y); ctx.rotate(face + Math.PI / 2); ctx.scale(s, s);
  // tail fan
  ctx.fillStyle = '#7a4a21';
  for (let i = -2; i <= 2; i++) {
    ctx.save(); ctx.rotate(i * 0.32); ctx.beginPath(); ctx.ellipse(0, -14, 4.5, 13, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  ctx.fillStyle = '#c98f3d';
  for (let i = -2; i <= 2; i++) {
    ctx.save(); ctx.rotate(i * 0.32); ctx.beginPath(); ctx.ellipse(0, -15, 2.2, 8, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  // body
  ctx.fillStyle = '#8a5a2b'; ctx.beginPath(); ctx.ellipse(0, 0, 11, 13, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#a06a33'; ctx.beginPath(); ctx.ellipse(0, 2, 8, 9, 0, 0, Math.PI * 2); ctx.fill();
  // head + beak + wattle
  ctx.fillStyle = '#d97b6c'; ctx.beginPath(); ctx.arc(0, -13, 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f2a541'; ctx.beginPath(); ctx.moveTo(-3, -18); ctx.lineTo(4, -15); ctx.lineTo(-3, -12); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#c0392b'; ctx.beginPath(); ctx.ellipse(1, -8, 2.4, 4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1a1a1a'; ctx.beginPath(); ctx.arc(-2.5, -14.5, 1.3, 0, Math.PI * 2); ctx.arc(2.5, -14.5, 1.3, 0, Math.PI * 2); ctx.fill();
  // feet
  ctx.strokeStyle = '#f2a541'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-4, 12); ctx.lineTo(-4, 16); ctx.moveTo(4, 12); ctx.lineTo(4, 16); ctx.stroke();
  ctx.restore();
}
function drawFarmer(e) {
  ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.face + Math.PI / 2);
  ctx.fillStyle = '#2e5aa8'; ctx.beginPath(); ctx.ellipse(0, 0, 11, 13, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3b6fd4'; ctx.fillRect(-8, -4, 16, 10); // overalls
  ctx.fillStyle = '#f0c8a0'; ctx.beginPath(); ctx.arc(0, -13, 6.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#7a5a2b'; ctx.beginPath(); ctx.ellipse(0, -15, 9, 3.5, 0, 0, Math.PI * 2); ctx.fill(); // hat brim
  ctx.fillStyle = '#7a5a2b'; ctx.beginPath(); ctx.ellipse(0, -18, 5, 4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8a6d3b'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(10, -4); ctx.lineTo(14, -18); ctx.stroke(); // pitchfork
  ctx.restore();
}
function drawDog(e) {
  ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.face + Math.PI / 2);
  ctx.fillStyle = '#8a5a2b'; ctx.beginPath(); ctx.ellipse(0, 0, 12, 8, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(0, -9, 5.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#5d3a1a'; ctx.beginPath(); ctx.ellipse(-4, -13, 2, 4, -0.4, 0, Math.PI * 2); ctx.ellipse(4, -13, 2, 4, 0.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3a2410'; ctx.beginPath(); ctx.ellipse(0, 9, 7, 3.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
function drawCook(e) {
  ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.face + Math.PI / 2);
  ctx.fillStyle = '#f5f5f5'; ctx.beginPath(); ctx.ellipse(0, 0, 11, 13, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#dfe6ee'; ctx.fillRect(-7, -2, 14, 9); // apron
  ctx.fillStyle = '#f0c8a0'; ctx.beginPath(); ctx.arc(0, -13, 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(0, -17, 7, 4.5, 0, 0, Math.PI * 2); ctx.fill(); // chef hat
  // carving knife glint
  ctx.fillStyle = '#cfd8e3'; ctx.save(); ctx.translate(11, -6); ctx.rotate(0.7);
  ctx.beginPath(); ctx.moveTo(0, -2); ctx.lineTo(12, 0); ctx.lineTo(0, 2); ctx.closePath(); ctx.fill(); ctx.restore();
  ctx.restore();
}
function drawCone(e) {
  const col = e.kind === 'farmer' ? '255,214,90' : e.kind === 'dog' ? '255,150,60' : '255,90,90';
  ctx.save();
  ctx.globalAlpha = e.state === 'chase' ? 0.30 : 0.16;
  ctx.fillStyle = 'rgb(' + col + ')';
  ctx.beginPath(); ctx.moveTo(e.x, e.y);
  ctx.arc(e.x, e.y, e.range, e.face - e.fov / 2, e.face + e.fov / 2);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawWorld(t) {
  // night yard
  ctx.fillStyle = '#1d2b1e'; ctx.fillRect(0, 0, W, H);
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const ch = MAP[y][x], px = x * TS, py = y * TS;
    if (ch === '.' || ch === 'S' || ch === 'C' || ch === 'P') {
      ctx.fillStyle = (x + y) % 2 ? '#2c3a24' : '#2a3623';
      ctx.fillRect(px, py, TS, TS);
      if ((x * 7 + y * 13) % 11 === 0) { ctx.fillStyle = '#33402a'; ctx.fillRect(px + 6, py + 8, 5, 2); ctx.fillRect(px + 18, py + 20, 6, 2); }
    } else if (ch === 'g') { ctx.fillStyle = '#24351f'; ctx.fillRect(px, py, TS, TS); }
    else if (ch === 'B') {
      ctx.fillStyle = '#2c3a24'; ctx.fillRect(px, py, TS, TS);
      ctx.fillStyle = '#1e4d24';
      ctx.beginPath(); ctx.arc(px + 10, py + 12, 11, 0, Math.PI * 2); ctx.arc(px + 22, py + 10, 10, 0, Math.PI * 2); ctx.arc(px + 16, py + 22, 11, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#2f6b33';
      ctx.beginPath(); ctx.arc(px + 12, py + 10, 6, 0, Math.PI * 2); ctx.arc(px + 21, py + 20, 6, 0, Math.PI * 2); ctx.fill();
    } else if (ch === 'H') {
      ctx.fillStyle = '#2c3a24'; ctx.fillRect(px, py, TS, TS);
      ctx.fillStyle = '#d8b13c'; rr(px + 3, py + 4, TS - 6, TS - 8, 5); ctx.fill();
      ctx.strokeStyle = '#a8841a'; ctx.lineWidth = 2; rr(px + 3, py + 4, TS - 6, TS - 8, 5); ctx.stroke();
      ctx.strokeStyle = '#b8932a'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(px + 6, py + 12); ctx.lineTo(px + 26, py + 12);
      ctx.moveTo(px + 6, py + 18); ctx.lineTo(px + 26, py + 18);
      ctx.moveTo(px + 6, py + 24); ctx.lineTo(px + 26, py + 24); ctx.stroke();
    } else if (ch === 'T') {
      ctx.fillStyle = '#24351f'; ctx.fillRect(px, py, TS, TS);
      ctx.fillStyle = '#17351c'; ctx.beginPath(); ctx.arc(px + 16, py + 14, 14, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5d3a1a'; ctx.fillRect(px + 13, py + 20, 6, 10);
    } else if (ch === '#') {
      ctx.fillStyle = '#4a3220'; ctx.fillRect(px, py, TS, TS);
      ctx.fillStyle = '#5d4028'; ctx.fillRect(px + 2, py + 2, TS - 4, 6);
      ctx.fillStyle = '#3a2817'; ctx.fillRect(px + 2, py + 22, TS - 4, 6);
    } else if (ch === 'O') {
      const pulse = 0.6 + 0.4 * Math.sin(t * 5 + x);
      ctx.fillStyle = '#3a1c10'; ctx.fillRect(px, py, TS, TS);
      ctx.fillStyle = 'rgba(255,' + Math.floor(90 + 80 * pulse) + ',20,' + (0.55 + 0.3 * pulse) + ')';
      ctx.beginPath(); ctx.arc(px + 16, py + 16, 12, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(px + 16, py + 16, 6, 0, Math.PI * 2); ctx.fill();
    } else if (ch === 'G') {
      ctx.fillStyle = '#16301a'; ctx.fillRect(px, py, TS, TS);
      ctx.fillStyle = corns.every((c) => c.got) ? '#3fae5a' : '#5d4028';
      ctx.fillRect(px + 2, py, 5, TS); ctx.fillRect(px + 25, py, 5, TS);
      ctx.fillRect(px, py + 2, TS, 5);
      if (corns.every((c) => c.got)) { ctx.fillStyle = '#baffcf'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('OPEN', px + 16, py + 24); }
    }
  }
  // farmhouse roof hint over the top-left hay block
  ctx.fillStyle = '#6b3a2a'; ctx.fillRect(8, 8, 224, 12);
  ctx.fillStyle = '#8a4a34'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('FARMHOUSE', 16, 30);
  // start pen
  ctx.strokeStyle = '#c9a227'; ctx.lineWidth = 3; ctx.setLineDash([6, 4]);
  ctx.strokeRect(36, 704, 64, 64); ctx.setLineDash([]);
  ctx.fillStyle = '#c9a227'; ctx.font = 'bold 12px sans-serif'; ctx.fillText('PEN', 52, 700);

  // lantern light pools
  const lanterns = [[320, 240], [960, 240], [640, 480], [1120, 640]];
  for (const [lx, ly] of lanterns) {
    const g = ctx.createRadialGradient(lx, ly, 8, lx, ly, 120);
    g.addColorStop(0, 'rgba(255,200,90,0.20)'); g.addColorStop(1, 'rgba(255,200,90,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(lx, ly, 120, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(lx, ly, 5, 0, Math.PI * 2); ctx.fill();
  }

  // pickups
  for (const c of corns) if (!c.got) {
    const bob = Math.sin(t * 3 + c.x) * 2;
    ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.ellipse(c.x, c.y + bob, 7, 11, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7ec850'; ctx.beginPath(); ctx.ellipse(c.x - 3, c.y - 10 + bob, 5, 3, -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,210,63,0.7)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(c.x, c.y + bob, 15, 0, Math.PI * 2); ctx.stroke();
  }
  for (const p of pumpkins) if (!p.got) {
    ctx.fillStyle = '#e8722a'; ctx.beginPath(); ctx.ellipse(p.x, p.y, 11, 9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7ec850'; ctx.fillRect(p.x - 1, p.y - 12, 3, 5);
  }

  // vision cones, then actors
  for (const e of enemies) drawCone(e);
  drawFarmer(enemies[0]); drawDog(enemies[1]); drawCook(enemies[2]);
  if (!(invuln > 0 && Math.floor(t * 10) % 2 === 0)) drawTurkey(player.x, player.y, player.face, player.sneak ? 0.9 : 1);
  if (player.sneak) {
    ctx.fillStyle = 'rgba(180,220,255,0.9)'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('SNEAKING', player.x, player.y - 24);
  }
  if (inBush(player.x, player.y)) {
    ctx.fillStyle = 'rgba(140,255,170,0.95)'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('HIDDEN', player.x, player.y - 24);
  }
  // gate arrow when all corn grabbed
  if (corns.every((c) => c.got) && phase === 'play') {
    const a = Math.atan2(GATE.y - player.y, GATE.x - player.x);
    ctx.save(); ctx.translate(player.x + Math.cos(a) * 34, player.y + Math.sin(a) * 34); ctx.rotate(a);
    ctx.fillStyle = '#3fae5a'; ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-6, -7); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}

function drawHUD() {
  ctx.fillStyle = 'rgba(10,14,10,0.82)'; ctx.fillRect(0, 0, W, 46);
  ctx.fillStyle = '#f5e6c4'; ctx.font = 'bold 17px sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('SCORE ' + score, 14, 30);
  // lives
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i < lives ? '#e84545' : '#553333';
    ctx.beginPath(); ctx.arc(190 + i * 26, 22, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = i < lives ? '#ff8a8a' : '#553333';
    ctx.beginPath(); ctx.arc(187 + i * 26, 19, 3.5, 0, Math.PI * 2); ctx.arc(193 + i * 26, 19, 3.5, 0, Math.PI * 2); ctx.fill();
  }
  // corn
  ctx.fillStyle = '#ffd23f'; ctx.font = 'bold 17px sans-serif';
  ctx.fillText('CORN ' + corns.filter((c) => c.got).length + '/' + CORN_GOAL, 290, 30);
  // alert meter
  ctx.fillStyle = '#f5e6c4'; ctx.fillText('ALERT', 430, 30);
  ctx.fillStyle = '#222'; ctx.fillRect(500, 14, 180, 18);
  const ac = alert < 40 ? '#3fae5a' : alert < 75 ? '#e8a13a' : '#e84545';
  ctx.fillStyle = ac; ctx.fillRect(500, 14, 180 * (alert / 100), 18);
  ctx.strokeStyle = '#f5e6c4'; ctx.lineWidth = 1; ctx.strokeRect(500, 14, 180, 18);
  ctx.fillStyle = '#f5e6c4'; ctx.fillText('TIME ' + Math.floor(timeSec) + 's', 710, 30);
  ctx.fillText('BEST ' + best, 830, 30);
  ctx.fillStyle = muted ? '#e84545' : '#8aff9a'; ctx.fillText(muted ? 'MUTED (M)' : 'SOUND ON (M)', 960, 30);
  if (heat > 0) {
    ctx.fillStyle = '#ffb347'; ctx.fillText('HEAT!', 1130, 30);
    ctx.fillStyle = '#222'; ctx.fillRect(1190, 14, 70, 18);
    ctx.fillStyle = '#ff5a1f'; ctx.fillRect(1190, 14, 70 * (heat / 100), 18);
  }
  // objective line
  ctx.fillStyle = '#cfe8b0'; ctx.font = '15px sans-serif';
  ctx.fillText(corns.every((c) => c.got) ? 'All corn grabbed — slip through the forest gate, bottom right!' : 'Grab the golden corn, dodge the lanterns, reach the gate.', 14, 66);
  if (msgT > 0) {
    ctx.fillStyle = 'rgba(10,14,10,0.85)';
    const w = ctx.measureText(msg).width + 28;
    rr((W - w) / 2, 78, w, 32, 8); ctx.fill();
    ctx.fillStyle = '#ffe9a8'; ctx.font = 'bold 16px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(msg, W / 2, 100); ctx.textAlign = 'left';
  }
  ctx.fillStyle = '#9fb89a'; ctx.font = '13px sans-serif';
  ctx.fillText('WASD / arrows move · SHIFT sneak · click to walk · P pause · R restart', 14, H - 10);
}

function panel(x, y, w, h) {
  ctx.fillStyle = 'rgba(8,12,8,0.88)'; rr(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = '#c9a227'; ctx.lineWidth = 2; rr(x, y, w, h, 14); ctx.stroke();
}
function centerText(txt, y, size, color, bold) {
  ctx.fillStyle = color; ctx.font = (bold ? 'bold ' : '') + size + 'px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(txt, W / 2, y); ctx.textAlign = 'left';
}
function drawTitle() {
  drawWorld(0.6);
  ctx.fillStyle = 'rgba(5,8,5,0.62)'; ctx.fillRect(0, 0, W, H);
  panel(290, 120, 700, 470);
  centerText('HIDE & GOBBLE', 190, 58, '#ffd23f', true);
  centerText('The Great Turkey Escape', 232, 26, '#f5e6c4', true);
  drawTurkey(W / 2, 300, -Math.PI / 2, 2.2);
  centerText('Thanksgiving eve. The farmer is on patrol, the dog is loose,', 380, 19, '#e8e0c8');
  centerText('and the cook is sharpening the carving knife.', 406, 19, '#e8e0c8');
  centerText('Sneak through the farmyard. Grab 5 golden corn cobs.', 448, 19, '#ffe9a8', true);
  centerText('Then slip through the forest gate — and never look back.', 474, 19, '#ffe9a8', true);
  centerText('Hay bales block sight · bushes hide you · the oven burns', 512, 16, '#9fb89a');
  centerText('WASD / arrows move · SHIFT sneak · click to walk · P pause · M mute', 548, 16, '#f5e6c4');
  centerText('CLICK or press ENTER to start', 586, 20, '#3fae5a', true);
  centerText('Best score: ' + best, 622, 15, '#9fb89a');
}
function drawPause() {
  drawWorld(0.6); drawHUD();
  ctx.fillStyle = 'rgba(5,8,5,0.6)'; ctx.fillRect(0, 0, W, H);
  panel(440, 300, 400, 180);
  centerText('PAUSED', 360, 40, '#ffd23f', true);
  centerText('P to resume · R to restart · M to mute', 410, 17, '#f5e6c4');
  centerText('CLICK to resume', 446, 17, '#3fae5a', true);
}
function drawEnd(escaped) {
  drawWorld(0.6);
  ctx.fillStyle = 'rgba(5,8,5,0.66)'; ctx.fillRect(0, 0, W, H);
  panel(340, 170, 600, 430);
  if (escaped) {
    centerText('ESCAPED!', 250, 56, '#3fae5a', true);
    drawTurkey(W / 2, 320, -Math.PI / 2, 2.0);
    centerText('Free range at last — the forest gate closes behind you.', 392, 19, '#f5e6c4');
    centerText('The farmer never even saw you go.', 420, 19, '#f5e6c4');
  } else {
    centerText('CAUGHT!', 250, 56, '#e84545', true);
    drawTurkey(W / 2, 320, -Math.PI / 2, 2.0);
    centerText('Thanksgiving dinner... served.', 392, 19, '#f5e6c4');
    centerText('The farmer hangs your picture in the barn.', 420, 19, '#f5e6c4');
  }
  centerText('SCORE ' + score + '   ·   CORN ' + corns.filter((c) => c.got).length + '/' + CORN_GOAL + '   ·   TIME ' + Math.floor(timeSec) + 's', 470, 20, '#ffe9a8', true);
  centerText('BEST ' + best, 500, 17, '#9fb89a');
  centerText('Press R or CLICK to play again', 548, 20, '#3fae5a', true);
}

function render(t) {
  ctx.save();
  if (shakeT > 0) ctx.translate((rng() - 0.5) * 10 * shakeT * 3, (rng() - 0.5) * 10 * shakeT * 3);
  if (phase === 'title') drawTitle();
  else if (phase === 'pause') drawPause();
  else if (phase === 'caught') drawEnd(false);
  else if (phase === 'escaped') drawEnd(true);
  else { drawWorld(t); drawHUD(); }
  ctx.restore();
  if (flashRed > 0) { ctx.fillStyle = 'rgba(220,40,40,' + (flashRed * 0.5) + ')'; ctx.fillRect(0, 0, W, H); }
}

// ---------- input ----------
function startGame() {
  resetGame(); phase = 'play'; sfx.click();
}
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  keys[k] = true;
  if (k === 'enter' || k === ' ') {
    if (phase === 'title' || phase === 'caught' || phase === 'escaped') startGame();
    else if (phase === 'pause') { phase = 'play'; sfx.click(); }
  }
  if (k === 'p' && (phase === 'play' || phase === 'pause')) { phase = phase === 'play' ? 'pause' : 'play'; sfx.click(); }
  if (k === 'm') { muted = !muted; if (!muted) sfx.click(); }
  if (k === 'r' && phase !== 'title') startGame();
});
window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
cv.addEventListener('mousedown', (e) => {
  const r = cv.getBoundingClientRect();
  const sx = W / r.width, sy = H / r.height;
  const x = (e.clientX - r.left) * sx, y = (e.clientY - r.top) * sy;
  mouse.x = x; mouse.y = y;
  audio();
  if (phase === 'title' || phase === 'caught' || phase === 'escaped') startGame();
  else if (phase === 'pause') { phase = 'play'; sfx.click(); }
  else if (phase === 'play') {
    const tx = Math.floor(x / TS), ty = Math.floor(y / TS);
    if (isWalk(tx, ty)) { clickTarget = { x: (tx + 0.5) * TS, y: (ty + 0.5) * TS }; autoPath = []; }
  }
});

// ---------- screenshot staging + autopilot ----------
function stageShot(kind) {
  resetGame();
  if (kind === 'start') { phase = 'title'; return; }
  phase = 'play';
  if (kind === 'play') {
    player.x = 17.5 * TS; player.y = 9.5 * TS; player.face = 0.4;
    corns[2].got = true; score = 100;
    enemies[0].x = 12 * TS; enemies[0].y = 7 * TS; enemies[0].face = 0.3;
    enemies[1].x = 30 * TS; enemies[1].y = 20 * TS; enemies[1].face = Math.PI;
    alert = 18;
  } else if (kind === 'danger') {
    player.x = 13.5 * TS; player.y = 8.5 * TS; player.face = -0.6; player.sneak = true;
    corns[0].got = true; corns[2].got = true; score = 200;
    enemies[0].x = 10.5 * TS; enemies[0].y = 7.5 * TS; enemies[0].face = 0.5; enemies[0].state = 'chase';
    enemies[1].x = 20 * TS; enemies[1].y = 12 * TS; enemies[1].face = -1.2;
    alert = 88; chaseT = 3; showMsg('SPOTTED! The farmer is coming!');
  } else if (kind === 'end') {
    for (const c of corns) c.got = true;
    score = 1000; timeSec = 142; lives = 2;
    player.x = GATE.x - 20; player.y = GATE.y; player.face = 0;
    phase = 'escaped';
    if (score > best) { best = score; saveBest(best); }
  }
}
const shot = params.get('shot');
if (shot) stageShot(shot);
if (params.get('autopilot') === '1') { autoMode = true; phase = 'play'; }

// ---------- main loop + playtest hook ----------
window.__turkey2 = {
  get phase() { return phase; },
  get lives() { return lives; },
  get corn() { return corns.filter((c) => c.got).length; },
  get score() { return score; },
  get alert() { return Math.round(alert); },
  get heat() { return Math.round(heat); },
  get time() { return Math.round(timeSec); },
  get x() { return Math.round(player.x); },
  get y() { return Math.round(player.y); },
  get seen() { return seenNow; },
};
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  render(now / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
