'use strict';
/*
 * Evil Forest — plain-JS port of the Construct 3 original
 * (github.com/iamogbz/evil-forest). No framework, one canvas.
 *
 * Rules, from the original intro screen:
 *   Find a way out of the forest. Don't let the spirits get you.
 *   They move only when you move. They follow only when hidden.
 *   They look like rock or trees. Not all the trees are spirit.
 *   So look around before moving.
 *
 * Controls: arrows / WASD / on-screen D-pad to move;
 *           mouse / look pad to aim the vision cone ("look").
 * Rocks and trees (and the spirits disguised as them) are only
 * visible inside the cone; a spirit inside the cone is seen, so
 * it stays put — a hidden spirit steps toward you on your move.
 */

const VIEW = 512;          // canvas px (original viewport)
const GRID = 8;            // tiles per side (64px layout / 8px tiles)
const TILE = VIEW / GRID;  // 64 display px per tile
const CONE_LENGTH = 4;     // tiles; objects seen within ~3-4 tiles in play
const CONE_HALF_ANGLE = Math.PI / 2; // visibility is the looked-at half-plane
const DRAWN_CONE_HALF_ANGLE = Math.atan2(41, 42) / 2; // grey triangle ~45deg
const OPACITY_STEP = 0.1;  // original OPACITY_LERP_STEP, per frame
const NEXT_LEVEL_DELAY = 500; // original NEXT_LEVEL_DELAY 0.5s
const MOVE_MS = 150;

// Sprite frames in images/element-sheet0.png (8x8 each), from data.json.
const FRAMES = {
  empty:  [[11, 49]],
  grass:  [[1, 49]],
  path:   [[21, 49], [11, 33], [1, 33], [21, 33], [11, 21], [1, 21], [21, 17]],
  rock:   [[11, 11]],
  tree:   [[1, 11]],
  spirit: [[21, 1]],
  player: [[11, 1], [1, 1]], // alive, dead
};
const SOLID = new Set(['rock', 'tree', 'empty']);

// ---------- pure helpers (also exercised by test.js under Node) ----------

// Is tile centre (tx,ty) inside the vision cone from (px,py) aimed at angle?
function inCone(px, py, angle, tx, ty) {
  const dx = tx - px, dy = ty - py;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.75) return true; // your own tile and its immediate edge
  if (dist > CONE_LENGTH) return false;
  let diff = Math.atan2(dy, dx) - angle;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  return Math.abs(diff) <= CONE_HALF_ANGLE;
}

// One BFS step from (sx,sy) toward (tx,ty); blocked(x,y) marks solid tiles.
// Returns [x,y] of the next tile, or null if no path / already there.
function nextStep(sx, sy, tx, ty, blocked) {
  if (sx === tx && sy === ty) return null;
  const key = (x, y) => y * GRID + x;
  const prev = new Map([[key(sx, sy), null]]);
  const queue = [[sx, sy]];
  while (queue.length) {
    const [x, y] = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) continue;
      if (prev.has(key(nx, ny))) continue;
      if (!(nx === tx && ny === ty) && blocked(nx, ny)) continue;
      prev.set(key(nx, ny), [x, y]);
      if (nx === tx && ny === ty) {
        let cur = [nx, ny];
        while (prev.get(key(cur[0], cur[1])) &&
               !(prev.get(key(cur[0], cur[1]))[0] === sx &&
                 prev.get(key(cur[0], cur[1]))[1] === sy)) {
          cur = prev.get(key(cur[0], cur[1]));
        }
        return cur;
      }
      queue.push([nx, ny]);
    }
  }
  return null;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { inCone, nextStep, GRID };
}

// ---------- browser game ----------

if (typeof document !== 'undefined') {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const sheet = new Image();
  sheet.src = 'images/element-sheet0.png';

  let screen = 'menu'; // menu | playing | paused | revealed | complete | exit
  let levelIndex = 0;
  let ground = [];      // grass/path/empty tiles, always visible
  let obstacles = [];   // rock/tree tiles: {x,y,kind,opacity}
  let spirits = [];     // {x,y,rx,ry,kind(disguise),opacity,anim}
  let player = { x: 0, y: 0, rx: 0, ry: 0, anim: null };
  let exitTile = { x: 0, y: 0 };
  let lookAngle = -Math.PI / 2;
  let lookPoint = null; // canvas coords the player is looking toward
  let busyUntil = 0;
  let transitionAt = 0;
  let outcome = null; // 'win' | 'lose' once revealed
  let customCodes = null; // tile codes when playing a shared/editor level
  // Highest level reached; beating a level unlocks the next for
  // the level selector, remembered between visits.
  let unlocked = Math.min(LEVELS.length - 1,
    Math.max(0, parseInt(localStorage.getItem('evil-forest-unlocked') || '0', 10) || 0));
  const levelSelect = document.getElementById('level-select');
  const levelButtons = LEVELS.map((level, i) => {
    const btn = document.createElement('button');
    btn.className = 'level-btn';
    btn.textContent = i;
    btn.setAttribute('aria-label', `Play level ${i}`);
    btn.addEventListener('click', () => {
      if (i <= unlocked) { levelIndex = i; loadLevel(i); refreshLevelSelect(); }
    });
    levelSelect.appendChild(btn);
    return btn;
  });
  function refreshLevelSelect() {
    levelButtons.forEach((btn, i) => {
      btn.disabled = i > unlocked;
      btn.classList.toggle('current', i === levelIndex && screen === 'playing');
      btn.title = i > unlocked ? `Beat level ${i - 1} to unlock` : `Play level ${i}`;
    });
  }
  refreshLevelSelect();

  const panels = {};
  for (const name of ['menu', 'howto', 'pause', 'complete', 'lose', 'exit']) {
    panels[name] = document.getElementById(`panel-${name}`);
  }
  const hud = document.getElementById('hud');
  const hudLevel = document.getElementById('hud-level');
  let howtoReturn = 'menu';
  function showPanel(name) {
    for (const [key, el] of Object.entries(panels)) {
      el.hidden = key !== name;
      el.style.display = key === name ? 'flex' : 'none';
    }
    hud.hidden = !['playing', 'paused', 'revealed'].includes(screen);
    hudLevel.textContent = customCodes ? 'Custom level' : `Level ${levelIndex}`;
    document.getElementById('editor-bar').hidden = screen !== 'editor';
    for (const id of ['btn-pause-editor', 'btn-complete-editor',
                      'btn-lose-editor'])
      document.getElementById(id).hidden = !customCodes;
    document.getElementById('controls').style.display =
      screen === 'editor' ? 'none' : '';
    const cont = document.getElementById('btn-continue');
    cont.hidden = unlocked === 0;
    cont.textContent = `Continue — Level ${unlocked}`;
    refreshLevelSelect();
  }
  function toMenu() { screen = 'menu'; showPanel('menu'); }
  function pauseGame() {
    if (screen !== 'playing') return;
    screen = 'paused'; showPanel('pause');
  }
  function resumeGame() {
    if (screen !== 'paused') return;
    screen = 'playing'; showPanel(null);
  }
  const on = (id, fn) => document.getElementById(id)
    .addEventListener('click', fn);
  on('btn-play', () => { customCodes = null; levelIndex = 0; loadLevel(0); });
  on('btn-continue', () => { customCodes = null; levelIndex = unlocked; loadLevel(unlocked); });
  on('btn-howto', () => { howtoReturn = 'menu'; showPanel('howto'); });
  on('btn-pause-howto', () => { howtoReturn = 'pause'; showPanel('howto'); });
  on('btn-howto-back', () => showPanel(howtoReturn));
  on('btn-pause', pauseGame);
  on('btn-resume', resumeGame);
  on('btn-restart', () => customCodes ? loadCustom(customCodes) : loadLevel(levelIndex));
  on('btn-pause-restart', () => customCodes ? loadCustom(customCodes) : loadLevel(levelIndex));
  on('btn-quit', toMenu);
  on('btn-next', () => loadLevel(levelIndex + 1));
  on('btn-replay', () => customCodes ? loadCustom(customCodes) : loadLevel(levelIndex));
  on('btn-complete-menu', toMenu);
  on('btn-retry', () => customCodes ? loadCustom(customCodes) : loadLevel(levelIndex));
  on('btn-lose-menu', toMenu);
  on('btn-again', () => { levelIndex = 0; loadLevel(0); });
  on('btn-exit-menu', toMenu);

  function loadLevel(index) {
    levelIndex = index;
    loadLevelData(LEVELS[index]);
  }
  function loadLevelData(level) {
    ground = []; obstacles = []; spirits = [];
    for (const t of level.tiles) {
      if (t.player) {
        player = { x: t.x, y: t.y, rx: t.x, ry: t.y, anim: null };
        // The base tile under the start marker is its own tile in
        // the level data; do not paint over it.
      } else if (t.spirit) {
        spirits.push({ x: t.x, y: t.y, rx: t.x, ry: t.y, kind: t.kind, opacity: 0, anim: null });
      } else if (t.kind === 'rock' || t.kind === 'tree') {
        obstacles.push({ x: t.x, y: t.y, kind: t.kind, opacity: 0 });
      } else {
        ground.push(t);
        if (t.exit) exitTile = { x: t.x, y: t.y };
      }
    }
    for (const s of spirits) chooseDisguise(s);
    screen = 'playing';
    busyUntil = 0;
    transitionAt = 0;
    showPanel(null);
  }

  // A spirit pretends to be whatever surrounds it: count trees
  // and rocks nearby, majority wins, a tie is a coin flip.
  function chooseDisguise(s) {
    let trees = 0, rocks = 0;
    for (const o of obstacles) {
      if (Math.max(Math.abs(o.x - s.x), Math.abs(o.y - s.y)) > 2) continue;
      if (o.kind === 'tree') trees++; else rocks++;
    }
    s.kind = trees === rocks
      ? (Math.random() < 0.5 ? 'tree' : 'rock')
      : trees > rocks ? 'tree' : 'rock';
  }
  const solidAt = (x, y, ignoreSpirit) =>
    obstacles.some(o => o.x === x && o.y === y) ||
    ground.some(t => t.x === x && t.y === y && t.kind === 'empty') ||
    spirits.some(s => s !== ignoreSpirit && s.x === x && s.y === y);

  function spiritSeen(s) {
    // Frozen while in the cone OR still fading out: opacity lags
    // the cone, so cone-only checks let a partly visible spirit
    // move. It may move only once fully invisible.
    return s.opacity > 0 ||
      inCone(player.x, player.y, lookAngle, s.x, s.y);
  }

  function animate(entity, toX, toY, now) {
    entity.anim = { fromX: entity.rx, fromY: entity.ry, toX, toY, start: now };
    entity.x = toX; entity.y = toY;
  }

  function trapped() {
    return [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dy]) => {
      const x = player.x + dx, y = player.y + dy;
      return x < 0 || y < 0 || x >= GRID || y >= GRID || solidAt(x, y);
    });
  }

  function tryMove(dx, dy) {
    const now = performance.now();
    if (screen !== 'playing' || now < busyUntil || transitionAt) return;
    const nx = player.x + dx, ny = player.y + dy;
    // Grass and path are walkable; trees, rocks, spirits and the
    // empty barrier tiles block. A blocked press still counts as
    // a turn for the spirits.
    const moved = nx >= 0 && ny >= 0 && nx < GRID && ny < GRID &&
      !solidAt(nx, ny);
    if (moved) animate(player, nx, ny, now);
    busyUntil = now + MOVE_MS;

    // Spirits move only when you move, and follow only when hidden.
    for (const s of spirits) {
      if (spiritSeen(s)) continue;
      const step = nextStep(s.x, s.y, player.x, player.y,
        (x, y) => solidAt(x, y, s));
      // Spirits are solid and never take the player's tile: the
      // failure state is being boxed in, not a death screen.
      if (step && !(step[0] === player.x && step[1] === player.y)) {
        // Snap, never slide: the player's sliding vision cone can
        // sweep across a spirit mid-slide and catch it in motion.
        s.x = s.rx = step[0];
        s.y = s.ry = step[1];
        s.anim = null;
        chooseDisguise(s); // re-blend for the new spot, still unseen
      }
    }

    if (moved && nx === exitTile.x && ny === exitTile.y) {
      outcome = 'win';
      screen = 'revealed'; // spirits show their true form, then next level
      transitionAt = now + NEXT_LEVEL_DELAY;
      busyUntil = transitionAt;
    } else if (trapped()) {
      // No move on any side: spirits/obstacles (or the edge) box
      // the player in. Reveal the spirits just like a win.
      outcome = 'lose';
      screen = 'revealed';
      transitionAt = now + NEXT_LEVEL_DELAY;
      busyUntil = transitionAt;
    }
  }

  function update(now) {
    if (screen === 'paused' || screen === 'menu' || screen === 'editor') return;
    for (const e of [player, ...spirits]) {
      if (!e.anim) continue;
      const t = Math.min(1, (now - e.anim.start) / MOVE_MS);
      e.rx = e.anim.fromX + (e.anim.toX - e.anim.fromX) * t;
      e.ry = e.anim.fromY + (e.anim.toY - e.anim.fromY) * t;
      if (t >= 1) e.anim = null;
    }
    if (lookPoint) {
      lookAngle = Math.atan2(
        lookPoint.y - (player.ry + 0.5) * TILE,
        lookPoint.x - (player.rx + 0.5) * TILE);
    }
    // Reveal/fade rocks, trees and disguised spirits with the cone.
    for (const o of [...obstacles, ...spirits]) {
      const target = inCone(player.x, player.y, lookAngle, o.x, o.y) ? 1 : 0;
      o.opacity += Math.sign(target - o.opacity) *
        Math.min(OPACITY_STEP, Math.abs(target - o.opacity));
    }
    if (transitionAt && now >= transitionAt) {
      transitionAt = 0;
      if (outcome === 'lose') {
        outcome = null;
        screen = 'lose'; showPanel('lose');
        return;
      }
      outcome = null;
      if (customCodes) {
        screen = 'complete';
        document.getElementById('complete-title').textContent = 'Level complete';
        document.getElementById('btn-next').hidden = true;
        document.getElementById('btn-share-complete').hidden = false;
        showPanel('complete');
        return;
      }
      document.getElementById('btn-next').hidden = false;
      document.getElementById('btn-share-complete').hidden = true;
      if (levelIndex + 1 > unlocked) {
        unlocked = Math.min(LEVELS.length - 1, levelIndex + 1);
        localStorage.setItem('evil-forest-unlocked', String(unlocked));
      }
      if (levelIndex + 1 < LEVELS.length) {
        screen = 'complete';
        document.getElementById('complete-title').textContent =
          `Level ${levelIndex} complete`;
        showPanel('complete');
      } else { screen = 'exit'; showPanel('exit'); }
    }
  }

  // ---------- pretty procedural art ----------
  // Cohesive hand-drawn canvas sprites: layered canopies, faceted
  // rocks, a hooded little traveller with idle/movement animation,
  // floating spirits and a glowing exit. Deterministic per-tile
  // variation so the forest is stable frame to frame.
  let frameNow = 0;
  const hash2 = (x, y) => {
    let h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return h - Math.floor(h);
  };
  function ellipse(x, y, rx, ry, colour) {
    ctx.fillStyle = colour;
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
  }
  function drawGrass(x, y, size, gx, gy) {
    ctx.fillStyle = '#2c5a38';
    ctx.fillRect(x, y, size, size);
    const u0 = size / 64;
    ellipse(x + (16 + hash2(gx, gy) * 32) * u0, y + (16 + hash2(gy, gx) * 32) * u0,
      20 * u0, 11 * u0, 'rgba(70,140,80,0.10)');
    const u = size / 64;
    for (let i = 0; i < 7; i++) {
      const hx = hash2(gx * 7 + i, gy * 13), hy = hash2(gx * 3, gy * 7 + i);
      const bx = x + (6 + hx * 52) * u, by = y + (10 + hy * 48) * u;
      ctx.strokeStyle = i % 3 ? 'rgba(120,200,110,0.5)' : 'rgba(180,230,140,0.55)';
      ctx.lineWidth = 1.6 * u; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx + 2 * u, by - 5 * u, bx + (hx * 6 - 3) * u, by - 8 * u);
      ctx.stroke();
    }
    if (hash2(gx, gy * 3) > 0.86) { // tiny flower
      const fx = x + (14 + hash2(gy, gx) * 36) * u;
      const fy = y + (14 + hash2(gx + 9, gy) * 36) * u;
      ellipse(fx, fy, 2.6 * u, 2.6 * u, '#ffd9ec');
      ellipse(fx, fy, 1.2 * u, 1.2 * u, '#ffdf6b');
    }
  }
  function drawPath(x, y, size, gx, gy) {
    const u = size / 64;
    ctx.fillStyle = '#d9b878';
    ctx.fillRect(x, y, size, size);
    ellipse(x + 32 * u, y + 32 * u, 30 * u, 24 * u, '#e6c98c');
    const stones = [[24 + hash2(gx, gy) * 16, 20, 8, 5],
      [16 + hash2(gy, gx) * 10, 44, 7, 4.5],
      [42 + hash2(gx + 4, gy) * 10, 40, 7.5, 5]];
    for (const [sx, sy, rx, ry] of stones) {
      const jx = (hash2(gx + sx, gy) - 0.5) * 5, jy = (hash2(gy + sy, gx) - 0.5) * 4;
      ellipse(x + (sx + jx) * u, y + (sy + jy + 2) * u, rx * u, ry * u, 'rgba(0,0,0,0.18)');
      ellipse(x + (sx + jx) * u, y + (sy + jy) * u, rx * u, ry * u, '#c9b18c');
      ellipse(x + (sx + jx - 4) * u, y + (sy + jy - 3) * u, rx * 0.55 * u, ry * 0.5 * u, '#e2cda3');
    }
  }
  function drawBarrier(x, y, size, gx, gy) {
    ctx.fillStyle = '#14261a'; ctx.fillRect(x, y, size, size);
    const u = size / 64;
    // faint distant canopy silhouettes in the dark
    ellipse(x + (18 + hash2(gx, gy) * 28) * u, y + 26 * u, 17 * u, 14 * u, 'rgba(30,70,42,0.55)');
    ellipse(x + (14 + hash2(gy, gx) * 36) * u, y + 44 * u, 14 * u, 11 * u, 'rgba(24,58,36,0.5)');
  }
  function drawTree(x, y, size, gx, gy, opacity = 1) {
    const u = size / 64;
    const sway = Math.sin(frameNow / 900 + gx * 1.7 + gy) * 1.6 * u;
    ctx.globalAlpha = opacity;
    ellipse(x + 32 * u, y + 54 * u, 20 * u, 6 * u, 'rgba(0,0,0,0.28)');
    ctx.fillStyle = '#6b4632';
    ctx.beginPath();
    ctx.moveTo(x + 28 * u, y + 56 * u); ctx.lineTo(x + 31 * u, y + 38 * u);
    ctx.lineTo(x + 34 * u, y + 38 * u); ctx.lineTo(x + 37 * u, y + 56 * u);
    ctx.closePath(); ctx.fill();
    const layers = [
      [32, 34, 24, '#1e4d2a'], [20, 40, 16, '#276336'], [44, 40, 16, '#276336'],
      [32, 24, 19, '#2f7a40'], [24, 28, 12, '#3c9150'], [40, 27, 11, '#35904b'],
      [32, 16, 11, '#48a75e'],
    ];
    for (const [cx, cy, r, col] of layers)
      ellipse(x + cx * u + sway * (cy < 30 ? 1 : 0.5), y + cy * u, r * u, r * 0.88 * u, col);
    ellipse(x + 26 * u + sway, y + 14 * u, 5 * u, 3.4 * u, 'rgba(190,240,170,0.65)');
    if (hash2(gx * 5, gy * 5) > 0.55) { // berries
      for (let i = 0; i < 3; i++)
        ellipse(x + (22 + hash2(gx + i, gy) * 20) * u + sway,
          y + (22 + hash2(gy, gx + i) * 16) * u, 2 * u, 2 * u, '#ff8fa3');
    }
    ctx.globalAlpha = 1;
  }
  function drawRock(x, y, size, gx, gy, opacity = 1) {
    const u = size / 64;
    ctx.globalAlpha = opacity;
    ellipse(x + 32 * u, y + 54 * u, 21 * u, 6 * u, 'rgba(0,0,0,0.28)');
    const pts = [[12, 52], [16, 32], [28, 18], [44, 16], [54, 30], [53, 52]];
    ctx.fillStyle = '#8d99a6';
    ctx.beginPath();
    pts.forEach(([px, py], i) => i
      ? ctx.lineTo(x + px * u, y + py * u)
      : ctx.moveTo(x + px * u, y + py * u));
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#aeb9c4';
    ctx.beginPath();
    [[28, 18], [44, 16], [48, 34], [32, 38], [20, 32]].forEach(([px, py], i) => i
      ? ctx.lineTo(x + px * u, y + py * u) : ctx.moveTo(x + px * u, y + py * u));
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#77838f';
    ctx.beginPath();
    [[32, 38], [48, 34], [53, 52], [30, 52]].forEach(([px, py], i) => i
      ? ctx.lineTo(x + px * u, y + py * u) : ctx.moveTo(x + px * u, y + py * u));
    ctx.closePath(); ctx.fill();
    ellipse(x + 24 * u, y + 48 * u, 9 * u, 4 * u, 'rgba(90,160,90,0.55)'); // moss
    ctx.globalAlpha = 1;
  }
  function drawSpirit(x, y, size, opacity = 1) {
    // True form: a tall, wispy sheet-ghost with hollow dripping
    // eyes, a jagged mouth and clawed arms, wrapped in cold aura.
    const u = size / 64;
    const float = Math.sin(frameNow / 380 + x * 0.7) * 3 * u;
    const sway = Math.sin(frameNow / 520 + x) * 2 * u;
    ctx.globalAlpha = opacity;
    ellipse(x + 32 * u, y + 58 * u, 16 * u, 4.5 * u, 'rgba(0,0,0,0.35)');
    const aura = ctx.createRadialGradient(x + 32 * u, y + 30 * u, 4,
      x + 32 * u, y + 30 * u, 34 * u);
    aura.addColorStop(0, 'rgba(140,200,255,0.35)');
    aura.addColorStop(1, 'rgba(140,200,255,0)');
    ctx.fillStyle = aura;
    ctx.beginPath(); ctx.arc(x + 32 * u, y + 30 * u, 34 * u, 0, Math.PI * 2); ctx.fill();
    const grad = ctx.createLinearGradient(x, y, x, y + 62 * u);
    grad.addColorStop(0, 'rgba(248,252,255,0.98)');
    grad.addColorStop(0.65, 'rgba(205,228,248,0.92)');
    grad.addColorStop(1, 'rgba(150,190,230,0.55)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x + (14 + sway) * u, y + 58 * u + float);
    ctx.bezierCurveTo(x + 8 * u, y + 34 * u + float,
      x + 14 * u, y + 12 * u + float, x + 32 * u, y + 4 * u + float);
    ctx.bezierCurveTo(x + 50 * u, y + 12 * u + float,
      x + 56 * u, y + 34 * u + float, x + (50 - sway) * u, y + 58 * u + float);
    const hem = [50, 44, 39, 34, 29, 24, 19, 14];
    hem.forEach((hx, i) => {
      const depth = i % 2 ? 48 : 60;
      ctx.lineTo(x + (hx - 2.5) * u, y + depth * u + float);
    });
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(225,242,255,0.95)';
    ctx.lineCap = 'round';
    for (const dir of [-1, 1]) {
      const ax = x + (32 + dir * 15) * u, ay = y + 36 * u + float;
      ctx.lineWidth = 5 * u;
      ctx.beginPath(); ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo(x + (32 + dir * 24) * u, y + 38 * u + float,
        x + (32 + dir * 27) * u, y + 46 * u + float);
      ctx.stroke();
      ctx.lineWidth = 2.2 * u;
      for (let f = -1; f <= 1; f++) {
        ctx.beginPath();
        ctx.moveTo(x + (32 + dir * 27) * u, y + 46 * u + float);
        ctx.lineTo(x + (32 + dir * (29 + Math.abs(f))) * u,
          y + (52 + f * 2) * u + float);
        ctx.stroke();
      }
    }
    for (const ex of [24, 40]) {
      ellipse(x + ex * u, y + 24 * u + float, 4.6 * u, 7.5 * u, '#0a1420');
      ctx.fillStyle = '#0a1420';
      ctx.beginPath();
      ctx.moveTo(x + (ex - 2) * u, y + 29 * u + float);
      ctx.lineTo(x + ex * u, y + (38 + (ex === 24 ? 3 : 0)) * u + float);
      ctx.lineTo(x + (ex + 2) * u, y + 29 * u + float);
      ctx.closePath(); ctx.fill();
      ellipse(x + (ex - 1.4) * u, y + 20 * u + float, 1.1 * u, 1.8 * u,
        'rgba(190,225,255,0.9)');
    }
    ctx.fillStyle = '#0a1420';
    ctx.beginPath();
    const mx = 32, my = 38;
    ctx.moveTo(x + (mx - 7) * u, y + my * u + float);
    for (let i = 0; i < 4; i++) {
      ctx.lineTo(x + (mx - 7 + i * 3.5 + 1.75) * u, y + (my + 6) * u + float);
      ctx.lineTo(x + (mx - 7 + (i + 1) * 3.5) * u, y + my * u + float);
    }
    ctx.quadraticCurveTo(x + mx * u, y + (my + 13) * u + float,
      x + (mx - 7) * u, y + my * u + float);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  function drawPlayer(x, y, size) {
    const u = size / 64;
    const moving = !!player.anim;
    const bob = moving
      ? Math.abs(Math.sin(frameNow / 70)) * -4 * u
      : Math.sin(frameNow / 650) * 1.4 * u;
    const lean = moving ? Math.sin(frameNow / 70) * 0.06 : 0;
    const lookX = Math.cos(lookAngle) * 2.4 * u;
    const lookY = Math.sin(lookAngle) * 1.6 * u;
    const blink = (frameNow % 3400) > 3250;
    ellipse(x + 32 * u, y + 56 * u, 16 * u, 5 * u, 'rgba(0,0,0,0.32)');
    ctx.save();
    ctx.translate(x + 32 * u, y + 56 * u);
    ctx.rotate(lean);
    ctx.translate(-32 * u, -56 * u);
    // cloak
    const cloak = ctx.createLinearGradient(x, y + 18 * u, x, y + 58 * u);
    cloak.addColorStop(0, '#e4572e'); cloak.addColorStop(1, '#b63a1f');
    ctx.fillStyle = cloak;
    ctx.beginPath();
    ctx.moveTo(x + 18 * u, y + 56 * u + bob * 0.3);
    ctx.quadraticCurveTo(x + 16 * u, y + 30 * u + bob, x + 32 * u, y + 24 * u + bob);
    ctx.quadraticCurveTo(x + 48 * u, y + 30 * u + bob, x + 46 * u, y + 56 * u + bob * 0.3);
    ctx.quadraticCurveTo(x + 39 * u, y + 52 * u + bob * 0.3, x + 32 * u, y + 56 * u + bob * 0.3);
    ctx.quadraticCurveTo(x + 25 * u, y + 52 * u + bob * 0.3, x + 18 * u, y + 56 * u + bob * 0.3);
    ctx.fill();
    // satchel
    ctx.fillStyle = '#8a5a33';
    ctx.fillRect(x + 40 * u, y + 40 * u + bob, 10 * u, 9 * u);
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.arc(x + 45 * u, y + 44 * u + bob, 1.8 * u, 0, Math.PI * 2); ctx.fill();
    // hood + face
    ellipse(x + 32 * u, y + 22 * u + bob, 15 * u, 14 * u, '#c94a26');
    ellipse(x + 32 * u + lookX, y + 25 * u + bob + lookY, 10.5 * u, 9.5 * u, '#ffd9b3');
    ctx.fillStyle = '#5b3a29'; // hair fringe
    ctx.beginPath();
    ctx.arc(x + 32 * u + lookX, y + 20 * u + bob + lookY, 10 * u, Math.PI * 1.05, Math.PI * 1.95);
    ctx.quadraticCurveTo(x + 32 * u + lookX, y + 24 * u + bob + lookY,
      x + 22 * u + lookX, y + 20 * u + bob + lookY);
    ctx.fill();
    if (blink) {
      ctx.strokeStyle = '#333'; ctx.lineWidth = 1.8 * u; ctx.lineCap = 'round';
      for (const ex of [27.5, 36.5]) {
        ctx.beginPath();
        ctx.moveTo(x + (ex - 2) * u + lookX, y + 26 * u + bob + lookY);
        ctx.lineTo(x + (ex + 2) * u + lookX, y + 26 * u + bob + lookY);
        ctx.stroke();
      }
    } else {
      ellipse(x + 27.5 * u + lookX, y + 26 * u + bob + lookY, 1.9 * u, 2.6 * u, '#263238');
      ellipse(x + 36.5 * u + lookX, y + 26 * u + bob + lookY, 1.9 * u, 2.6 * u, '#263238');
      ellipse(x + 28.2 * u + lookX, y + 25 * u + bob + lookY, 0.7 * u, 0.9 * u, '#fff');
      ellipse(x + 37.2 * u + lookX, y + 25 * u + bob + lookY, 0.7 * u, 0.9 * u, '#fff');
    }
    ellipse(x + 23 * u + lookX, y + 30 * u + bob + lookY, 3.2 * u, 2 * u, 'rgba(255,140,140,0.75)');
    ellipse(x + 41 * u + lookX, y + 30 * u + bob + lookY, 3.2 * u, 2 * u, 'rgba(255,140,140,0.75)');
    ctx.strokeStyle = '#8a4b2a'; ctx.lineWidth = 1.8 * u; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x + 32 * u + lookX, y + 29 * u + bob + lookY,
      3.4 * u, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
    // lantern glow in hand
    const lx = x + 49 * u, ly = y + 42 * u + bob;
    const glow = ctx.createRadialGradient(lx, ly, 1, lx, ly, 17 * u);
    glow.addColorStop(0, 'rgba(255,214,120,0.55)');
    glow.addColorStop(1, 'rgba(255,214,120,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(lx, ly, 17 * u, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#5b4636';
    ctx.fillRect(lx - 3.4 * u, ly - 5 * u, 6.8 * u, 9 * u);
    ellipse(lx, ly, 2.2 * u, 3 * u, '#ffe29a');
    ctx.restore();
  }
  function drawExitPortal(x, y, size) {
    const u = size / 64;
    const pulse = 0.5 + Math.sin(frameNow / 480) * 0.5;
    const cx = x + 32 * u, cy = y + 32 * u;
    const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 34 * u);
    glow.addColorStop(0, `rgba(150,255,205,${0.5 + pulse * 0.25})`);
    glow.addColorStop(1, 'rgba(150,255,205,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(cx, cy, 34 * u, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#dfffe9'; ctx.lineWidth = 3.4 * u;
    ctx.beginPath(); ctx.ellipse(cx, cy, 15 * u, 21 * u, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(120,255,190,0.8)'; ctx.lineWidth = 2 * u;
    ctx.beginPath(); ctx.ellipse(cx, cy, 10 * u, 16 * u, 0, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 5; i++) {
      const a = frameNow / 900 + i * (Math.PI * 2 / 5);
      ellipse(cx + Math.cos(a) * 19 * u, cy + Math.sin(a) * 25 * u,
        2 * u, 2 * u, '#eafff2');
    }
  }
  function drawSprite(kind, frame, x, y, size, opacity = 1) {
    const gx = Math.round(x / TILE), gy = Math.round(y / TILE);
    if (kind === 'grass') drawGrass(x, y, size, gx, gy);
    else if (kind === 'path') drawPath(x, y, size, gx, gy);
    else if (kind === 'empty') drawBarrier(x, y, size, gx, gy);
    else if (kind === 'tree') drawTree(x, y, size, gx, gy, opacity);
    else if (kind === 'rock') drawRock(x, y, size, gx, gy, opacity);
    else if (kind === 'spirit') drawSpirit(x, y, size, opacity);
    else if (kind === 'player') drawPlayer(x, y, size);
  }

  function drawText(lines, y, size, colour, lineHeight = 1.5) {
    ctx.fillStyle = colour;
    ctx.font = `${size}px monospace`;
    ctx.textAlign = 'center';
    lines.forEach((line, i) => ctx.fillText(line, VIEW / 2, y + i * size * lineHeight));
  }

  function drawIntro() {
    ctx.fillStyle = '#e8f5e0';
    ctx.fillRect(0, 0, VIEW, 288);
    drawText([
      'Find a way out of the forest',
      'Dont let the spirits get you',
      '',
      'They move only when you move',
      'They follow only when hidden',
      '',
      'They look like rock or trees',
      'Not all the trees are spirit',
      '',
      'So look around before moving',
      'And hope you see them before',
    ], 36, 15, '#000', 1.55);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 288, VIEW, VIEW - 288);
    // player, rock, tree, spirit — as on the original intro
    ['player', 'rock', 'tree', 'spirit'].forEach((kind, i) =>
      drawSprite(kind, 0, 172 + i * 48, 368, 32));
  }

  function drawExit() {
    ctx.fillStyle = '#e8f5e0';
    ctx.fillRect(0, 0, VIEW, VIEW);
    drawText(['TADA!', '', 'You made it', 'out of the', '', 'EVIL FOREST'],
      120, 24, '#000', 1.6);
    drawSprite('player', 0, 132, 236, 24);
    drawSprite('rock', 0, 356, 236, 24);
    drawSprite('tree', 0, 356, 356, 24);
    drawSprite('spirit', 0, 132, 356, 24);
  }

  function drawLevel() {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, VIEW, VIEW);
    for (const t of ground) drawSprite(t.kind, t.frame, t.x * TILE, t.y * TILE, TILE);

    for (const o of obstacles) {
      drawGrass(o.x * TILE, o.y * TILE, TILE, o.x, o.y);
      if (o.opacity > 0) drawSprite(o.kind, 0, o.x * TILE, o.y * TILE, TILE, o.opacity);
    }
    for (const s of spirits) drawGrass(s.x * TILE, s.y * TILE, TILE, s.x, s.y);
    for (const s of spirits) {
      if (s.opacity <= 0 && screen !== 'revealed') continue;
      // True form only once you reach the exit; disguised otherwise.
      const kind = screen === 'revealed' ? 'spirit' : s.kind;
      drawSprite(kind, 0, s.rx * TILE, s.ry * TILE, TILE,
        screen === 'revealed' ? 1 : s.opacity);
    }
    drawExitPortal(exitTile.x * TILE, exitTile.y * TILE, TILE);
    ctx.save();
    ctx.translate((player.rx + 0.5) * TILE, (player.ry + 0.5) * TILE);
    ctx.scale(1.18, 1.18);
    ctx.translate(-TILE / 2, -TILE / 2);
    drawPlayer(0, 0, TILE);
    ctx.restore();
    // Vision cone, faintly lit.
    const cx = (player.rx + 0.5) * TILE, cy = (player.ry + 0.5) * TILE;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, 3.5 * TILE,
      lookAngle - DRAWN_CONE_HALF_ANGLE, lookAngle + DRAWN_CONE_HALF_ANGLE);
    ctx.closePath();
    const coneGrad = ctx.createRadialGradient(cx, cy, TILE * 0.4, cx, cy, 3.5 * TILE);
    coneGrad.addColorStop(0, 'rgba(255, 240, 180, 0.38)');
    coneGrad.addColorStop(1, 'rgba(255, 240, 180, 0.05)');
    ctx.fillStyle = coneGrad;
    ctx.fill();
    // fireflies
    for (let i = 0; i < 14; i++) {
      const fx = (hash2(i, 3) * VIEW + Math.sin(frameNow / 1600 + i * 2.1) * 22 + VIEW) % VIEW;
      const fy = (hash2(7, i) * VIEW + Math.cos(frameNow / 1900 + i * 1.7) * 18 + VIEW) % VIEW;
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(frameNow / 700 + i));
      ellipse(fx, fy, 2.2, 2.2, `rgba(255,236,150,${0.55 * tw})`);
    }
    // soft vignette
    const vig = ctx.createRadialGradient(VIEW/2, VIEW/2, VIEW*0.42, VIEW/2, VIEW/2, VIEW*0.78);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(4,12,6,0.42)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, VIEW, VIEW);
  }

  function frame(now) {
    frameNow = now;
    update(now);
    if (screen === 'editor') drawEditor();
    else if (screen === 'menu') drawIntro();
    else if (screen === 'exit') drawExit();
    else drawLevel();
    requestAnimationFrame(frame);
  }
  showPanel('menu');
  requestAnimationFrame(frame);

  // ---------- input ----------

  function start() {
    if (screen === 'editor') return;
    if (screen === 'menu') { levelIndex = unlocked; loadLevel(unlocked); }
    else if (screen === 'exit') { levelIndex = 0; loadLevel(0); }
    else if (screen === 'paused') resumeGame();
    else if (screen === 'complete' && levelIndex + 1 < LEVELS.length) {
      loadLevel(levelIndex + 1);
    }
  }

  const KEYS = {
    ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
    w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
  };
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { start(); return; }
    if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
      if (screen === 'playing') pauseGame();
      else if (screen === 'paused') resumeGame();
      return;
    }
    const move = KEYS[e.key];
    if (move) { e.preventDefault(); tryMove(move[0], move[1]); }
  });

  function canvasPoint(e) {
    const r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * VIEW / r.width,
      y: (e.clientY - r.top) * VIEW / r.height,
    };
  }

  canvas.addEventListener('mousemove', (e) => { lookPoint = canvasPoint(e); });
  canvas.addEventListener('click', start);

  // On-screen controls replace the swipe gestures (too finicky):
  // a D-pad to move, a look pad to aim the vision cone. Tap the
  // canvas (or press any pad button) to start.

  // ---------- level editor + share links ----------
  // A level is an 8x8 grid of base tiles (grass, path, tree,
  // rock, barrier) with markers on top: one start, one exit,
  // and any number of spirits. Markers exist only on grass or
  // path and never overlap each other. Packed into the URL
  // fragment; no server.
  const BASE_CODES = ['grass', 'path', 'tree', 'rock', 'empty'];
  const TOOLS = [
    ['grass', 'Grass'], ['path', 'Path'], ['tree', 'Tree'],
    ['rock', 'Rock'], ['empty', 'Barrier'], ['spirit', 'Spirit'],
    ['player', 'Start'], ['exit', 'Exit'],
  ];
  let editor = null; // { codes, start, exit, spirits: [indices] }
  let editorTool = 'tree';
  const editorStatus = document.getElementById('editor-status');
  const blankEditor = () => ({
    codes: new Array(GRID * GRID).fill(0),
    start: 4 * GRID, exit: 4 * GRID + 7, spirits: [],
  });
  function encodeLevel(level) {
    // Version byte + 3 bits per base tile (24 bytes) + start +
    // exit + spirit bitmap.
    const bytes = new Uint8Array(35);
    bytes[0] = 1;
    level.codes.forEach((c, i) => {
      const bit = i * 3, byte = 1 + (bit >> 3), shift = bit % 8;
      bytes[byte] |= c << shift;
      if (shift > 5) bytes[byte + 1] |= c >> (8 - shift);
    });
    bytes[25] = level.start; bytes[26] = level.exit;
    for (const i of level.spirits) bytes[27 + (i >> 3)] |= 1 << (i % 8);
    return btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decodeLevel(str) {
    try {
      const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
      const raw = atob(b64 + '='.repeat((4 - b64.length % 4) % 4));
      if (raw.length === 35 && raw.charCodeAt(0) === 1) {
        const codes = [];
        for (let i = 0; i < 64; i++) {
          const bit = i * 3, byte = 1 + (bit >> 3), shift = bit % 8;
          let c = raw.charCodeAt(byte) >> shift;
          if (shift > 5) c |= raw.charCodeAt(byte + 1) << (8 - shift);
          codes.push(c & 7);
        }
        const start = raw.charCodeAt(25), exit = raw.charCodeAt(26);
        const spirits = [];
        for (let i = 0; i < 64; i++)
          if (raw.charCodeAt(27 + (i >> 3)) & (1 << (i % 8))) spirits.push(i);
        if (start > 63 || exit > 63 || start === exit) return null;
        if (spirits.includes(start) || spirits.includes(exit)) return null;
        if (codes.some(c => c >= BASE_CODES.length)) return null;
        if ([codes[start], codes[exit]].some(c => c > 1)) return null;
        if (spirits.some(i => codes[i] > 1)) return null;
        return { codes, start, exit, spirits };
      }
      if (raw.length === 26) {
        // Previous format: 2 bits per tile, no path.
        const codes = [];
        for (let i = 0; i < 64; i++)
          codes.push([0, 2, 3, 4][(raw.charCodeAt(i >> 2) >> ((i % 4) * 2)) & 3]);
        const start = raw.charCodeAt(16), exit = raw.charCodeAt(17);
        if (start > 63 || exit > 63 || start === exit) return null;
        const spirits = [];
        for (let i = 0; i < 64; i++)
          if (raw.charCodeAt(18 + (i >> 3)) & (1 << (i % 8))) spirits.push(i);
        return { codes, start, exit, spirits };
      }
      if (raw.length === 32 || raw.length === 34) {
        // Legacy links: 4 bits per tile, path/spirit/start/exit as codes.
        const old = [];
        for (let i = 0; i < 32; i++)
          old.push(raw.charCodeAt(i) >> 4, raw.charCodeAt(i) & 15);
        let start, exit;
        if (raw.length === 34) {
          start = raw.charCodeAt(32); exit = raw.charCodeAt(33);
        } else {
          start = old.indexOf(7); exit = old.indexOf(8);
          if (start < 0 || exit < 0) return null;
        }
        const spirits = [];
        const codes = old.map((c, i) => {
          if (c === 5 || c === 6) { spirits.push(i); return 0; }
          return { 0: 4, 1: 0, 2: 1, 3: 2, 4: 3, 7: 0, 8: 1 }[c] ?? 0;
        });
        return { codes, start, exit, spirits };
      }
      return null;
    } catch { return null; }
  }
  function levelToTiles(level) {
    const tiles = [];
    level.codes.forEach((c, i) => {
      const x = i % GRID, y = Math.floor(i / GRID);
      tiles.push({ x, y, kind: BASE_CODES[c], exit: i === level.exit });
      if (i === level.start) tiles.push({ x, y, kind: BASE_CODES[c], player: true });
      if (level.spirits.includes(i))
        tiles.push({ x, y, kind: 'tree', spirit: true });
    });
    return { name: 'Custom level', tiles };
  }
  function loadCustom(level) {
    customCodes = level;
    loadLevelData(levelToTiles(level));
  }
  function exitReachable(level) {
    const seen = new Set([level.start]), queue = [level.start];
    while (queue.length) {
      const i = queue.pop();
      if (i === level.exit) return true;
      const x = i % GRID, y = Math.floor(i / GRID);
      for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) continue;
        const j = ny * GRID + nx;
        if (seen.has(j)) continue;
        if (level.codes[j] > 1) continue; // grass/path walkable
        seen.add(j); queue.push(j);
      }
    }
    return false;
  }
  function shareLink(level) {
    return `${location.origin}${location.pathname}#level=${encodeLevel(level)}`;
  }
  async function copyShare(level, statusEl) {
    const link = shareLink(level);
    history.replaceState(null, '', link);
    try {
      await navigator.clipboard.writeText(link);
      if (statusEl) statusEl.textContent = 'Share link copied.';
    } catch {
      if (statusEl) statusEl.textContent = link;
    }
  }
  const toolsEl = document.getElementById('editor-tools');
  for (const [code, label] of TOOLS) {
    const btn = document.createElement('button');
    btn.className = 'tool-btn' + (code === editorTool ? ' selected' : '');
    btn.textContent = label;
    btn.addEventListener('click', () => {
      editorTool = code;
      toolsEl.querySelectorAll('.tool-btn').forEach(b =>
        b.classList.toggle('selected', b === btn));
    });
    toolsEl.appendChild(btn);
  }
  const cloneEditor = (l) => ({
    codes: [...l.codes], start: l.start, exit: l.exit,
    spirits: [...l.spirits],
  });
  function syncEditorUrl() {
    history.replaceState(null, '',
      `${location.pathname}#editor=${encodeLevel(editor)}`);
  }
  function openEditor() {
    if (customCodes) editor = cloneEditor(customCodes);
    else if (!editor) editor = blankEditor();
    screen = 'editor';
    syncEditorUrl();
    editorStatus.textContent = 'Paint the forest, place start, exit and spirits, then test or share.';
    showPanel(null);
  }
  on('btn-editor', openEditor);
  on('btn-editor-back', toMenu);
  on('btn-editor-clear', () => { editor = blankEditor(); syncEditorUrl(); });
  on('btn-pause-editor', openEditor);
  on('btn-complete-editor', openEditor);
  on('btn-lose-editor', openEditor);
  on('btn-editor-test', () => {
    if (!exitReachable(editor)) {
      editorStatus.textContent = 'The exit is not reachable from the start.';
      return;
    }
    loadCustom(cloneEditor(editor));
  });
  on('btn-editor-share', () => {
    if (!exitReachable(editor)) {
      editorStatus.textContent = 'The exit is not reachable from the start.';
      return;
    }
    copyShare(editor, editorStatus);
  });
  on('btn-share-complete', () => copyShare(customCodes, null));
  let painting = false;
  const markerAt = (i) => i === editor.start || i === editor.exit ||
    editor.spirits.includes(i);
  function paintAt(e, isDown) {
    const r = canvas.getBoundingClientRect();
    const x = Math.floor((e.clientX - r.left) / r.width * GRID);
    const y = Math.floor((e.clientY - r.top) / r.height * GRID);
    if (x < 0 || y < 0 || x >= GRID || y >= GRID) return;
    const i = y * GRID + x;
    if (editorTool === 'player' || editorTool === 'exit' ||
        editorTool === 'spirit') {
      if (editorTool === 'spirit' && editor.spirits.includes(i)) {
        if (isDown) editor.spirits = editor.spirits.filter(j => j !== i);
        return;
      }
      if (markerAt(i)) {
        editorStatus.textContent = 'Markers cannot overlap.';
        return;
      }
      if (editor.codes[i] > 1) {
        editorStatus.textContent = 'Markers can only sit on grass or path.';
        return;
      }
      if (editorTool === 'spirit') editor.spirits.push(i);
      else editor[editorTool === 'player' ? 'start' : 'exit'] = i;
      return;
    }
    // Base tile: under a marker it must stay grass or path.
    if (markerAt(i) && !['grass', 'path'].includes(editorTool)) {
      editorStatus.textContent = 'Markers need grass or path underneath.';
      return;
    }
    editor.codes[i] = BASE_CODES.indexOf(editorTool);
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (screen !== 'editor') return;
    painting = true; paintAt(e, true); syncEditorUrl();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (screen === 'editor' && painting) { paintAt(e, false); syncEditorUrl(); }
  });
  addEventListener('pointerup', () => { painting = false; });
  function drawEditor() {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    editor.codes.forEach((c, i) => {
      const x = (i % GRID) * TILE, y = Math.floor(i / GRID) * TILE;
      if (BASE_CODES[c] === 'tree' || BASE_CODES[c] === 'rock')
        drawGrass(x, y, TILE, i % GRID, Math.floor(i / GRID));
      drawSprite(BASE_CODES[c], 0, x, y, TILE);
      ctx.strokeStyle = 'rgba(255,255,255,0.15)';
      ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
    });
    for (const i of editor.spirits)
      drawSprite('spirit', 0, (i % GRID) * TILE,
        Math.floor(i / GRID) * TILE, TILE);
    drawSprite('player', 0, (editor.start % GRID) * TILE,
      Math.floor(editor.start / GRID) * TILE, TILE);
    drawExitPortal((editor.exit % GRID) * TILE,
      Math.floor(editor.exit / GRID) * TILE, TILE);
  }
  // Editor state lives in the URL so a refresh loses nothing.
  const editing = location.hash.match(/#editor=([A-Za-z0-9_-]+)/);
  if (editing) {
    const level = decodeLevel(editing[1]);
    if (level) { editor = cloneEditor(level); openEditor(); }
  }
  // A shared level in the URL loads straight into play.
  const shared = location.hash.match(/#level=([A-Za-z0-9_-]+)/);
  if (shared) {
    const level = decodeLevel(shared[1]);
    if (level) { editor = cloneEditor(level); loadCustom(level); }
  }

  let repeatTimer = null;
  for (const btn of document.querySelectorAll('[data-move]')) {
    const [dx, dy] = btn.dataset.move.split(',').map(Number);
    let lastStep = 0;
    const step = () => {
      const now = performance.now();
      if (now - lastStep < 90) return; // pointer + touch both fire
      lastStep = now;
      tryMove(dx, dy);
    };
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      step();
      clearInterval(repeatTimer);
      repeatTimer = setInterval(step, 240); // hold to keep stepping
    });
    const stop = () => clearInterval(repeatTimer);
    btn.addEventListener('touchstart', (e) => { e.preventDefault(); step(); }, { passive: false });
    btn.addEventListener('pointerup', stop);
    btn.addEventListener('pointerleave', stop);
    btn.addEventListener('pointercancel', stop);
  }

  const lookPad = document.getElementById('look-pad');
  const lookKnob = document.getElementById('look-knob');
  const lookNeedle = document.getElementById('look-needle');
  function aimLook(e) {
    const r = lookPad.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    if (Math.hypot(dx, dy) < 6) return; // dead zone at the centre
    lookAngle = Math.atan2(dy, dx);
    lookPoint = null; // pad aim wins over the mouse until it moves
    // One-to-one: the knob sits under the finger (clamped to the
    // pad) and the cone aims at exactly that angle.
    const max = r.width / 2 - 22;
    const scale = Math.min(1, max / Math.hypot(dx, dy));
    lookKnob.style.transform =
      `translate(calc(-50% + ${dx * scale}px), calc(-50% + ${dy * scale}px))`;
    lookNeedle.style.transform = `rotate(${lookAngle}rad)`;
  }
  let looking = false;
  lookPad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    looking = true;
    lookPad.setPointerCapture(e.pointerId);
    aimLook(e);
  });
  lookPad.addEventListener('pointermove', (e) => { if (looking) aimLook(e); });
  const endLook = () => { looking = false; };
  lookPad.addEventListener('touchstart', (e) => {
    e.preventDefault(); looking = true; aimLook(e.changedTouches[0]);
  }, { passive: false });
  lookPad.addEventListener('touchmove', (e) => {
    e.preventDefault(); if (looking) aimLook(e.changedTouches[0]);
  }, { passive: false });
  lookPad.addEventListener('touchend', endLook);
  lookPad.addEventListener('pointerup', endLook);
  lookPad.addEventListener('pointercancel', endLook);
}
