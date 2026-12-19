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

  function drawSprite(kind, frame, x, y, size, opacity = 1) {
    const [sx, sy] = FRAMES[kind][frame] || FRAMES[kind][0];
    ctx.globalAlpha = opacity;
    ctx.drawImage(sheet, sx, sy, 8, 8, x, y, size, size);
    ctx.globalAlpha = 1;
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

    // Vision cone, faintly lit.
    const cx = (player.rx + 0.5) * TILE, cy = (player.ry + 0.5) * TILE;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, 3.5 * TILE,
      lookAngle - DRAWN_CONE_HALF_ANGLE, lookAngle + DRAWN_CONE_HALF_ANGLE);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 190, 0.18)';
    ctx.fill();

    for (const o of obstacles) {
      if (o.opacity > 0) drawSprite(o.kind, 0, o.x * TILE, o.y * TILE, TILE, o.opacity);
    }
    for (const s of spirits) {
      if (s.opacity <= 0 && screen !== 'revealed') continue;
      // True form only once you reach the exit; disguised otherwise.
      const kind = screen === 'revealed' ? 'spirit' : s.kind;
      drawSprite(kind, 0, s.rx * TILE, s.ry * TILE, TILE,
        screen === 'revealed' ? 1 : s.opacity);
    }
    drawSprite('player', 0,
      player.rx * TILE, player.ry * TILE, TILE);
  }

  function frame(now) {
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
      drawSprite(BASE_CODES[c], 0, x, y, TILE);
      ctx.strokeStyle = 'rgba(255,255,255,0.15)';
      ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
    });
    for (const i of editor.spirits)
      drawSprite('spirit', 0, (i % GRID) * TILE,
        Math.floor(i / GRID) * TILE, TILE);
    drawSprite('player', 0, (editor.start % GRID) * TILE,
      Math.floor(editor.start / GRID) * TILE, TILE);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('EXIT', (editor.exit % GRID) * TILE + TILE / 2,
      Math.floor(editor.exit / GRID) * TILE + TILE / 2 + 7);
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
