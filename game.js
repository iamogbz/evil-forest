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
 * it stays put — a hidden spirit steps toward you on your move,
 * and if that step lands on your tile, it catches you.
 */

const VIEW = 512;          // canvas px (original viewport)
const GRID = 8;            // tiles per side (64px layout / 8px tiles)
const TILE = VIEW / GRID;  // 64 display px per tile
const CONE_LENGTH = 4;     // tiles; objects seen within ~3-4 tiles in play
const CONE_HALF_ANGLE = Math.atan2(41, 42) / 2 + 0.15; // drawn cone + small grace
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
  // Visible if even an edge of the tile touches the light.
  if (dist > CONE_LENGTH + 0.45) return false;
  let diff = Math.atan2(dy, dx) - angle;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  return Math.abs(diff) <= CONE_HALF_ANGLE + Math.atan2(0.45, dist);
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
  // Kenney Foliage Pack (CC0) tree/rock silhouettes.
  const kenney = { tree: [], rock: [] };
  for (const src of [
    'data:image/png;base64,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',
    'data:image/png;base64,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',
    'data:image/png;base64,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',
    'data:image/png;base64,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'
  ]) { const img = new Image(); img.src = src; kenney.tree.push(img); }
  for (const src of [
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEQAAAA2CAYAAAB++T94AAAD6ElEQVR42u2aa1LaUBiG3UGXwBJYQpfgEroEl+AS+N1fvWht1Vq8gQqGoFwFSQKidtoiIC0S6IxLOM0bGz2JBwiShByAmXfGGzPk8bzf5XzfwgIHL1lV35zXaq8WZv0FEEqnW6/0/hJ8PQehgTCkff9uDoIG0u3dzwwIqdNZ7AeClqSqwekGcdd7raiqOAwEdNa8JXGlEpppEMXWb5L68ZNEiudk6+SUbAhCfeZASO07kq3dEPHqmkQ1EN9OU+Rr8uRRq4IQmHoQNAThokoOJZmEU2kTCEMborjEfeawAwGKKWWyk8kyQVBAZK6BKGovbECQOyrJ1RsmCFC8XCF7+bOBIKbCNlK7HQCEfKNJktffTRAMRQpFPWDahQGtiyKfVat4cbXEgmDECWvAtCvNNmEugRyXq7IVxJGskO105kUgaL2Nx/lq9iKSFLDGid1cfmwQhr4kEotcAREuL5cNEPtnhZHjhA3b8NXsaWV2nVVYOaVNUeSn2dtKpYJOxImpsY2WFkNuw/iffvlo9tCEeQGEi2ZPO8ZBL2BQtgnO7WIOrstzu/DS7HltF983e17bxfd3JCiWJgQk7Ee7LE4Chm+bPfQWkwTiuzuSSdnFl7aZtF181+xN2i6+a/acssv6sUBWogdk7SjG7x2Jk3b5dHhE3u/t69oUk3w1e7hRL6u95ZhScaxU30iIZOXgkHyOH78IiOfNHrZ49JUFagp3UJKIH+KHp3ckWEPAwgp2NOjJW/pXjexkc+6nVO3kwE7W2LIuJMiqdqLwe9dt8zBk6i7RexuK2n02dOo3gx0/jSZ163yMRB/jCh1bAMH4GaC42uzhNNBz2PM/bf00sAZObp2KD/sREwhDgPT44BoIFpDdXC7kaJwYNIe1Dp3cArIWizOB4MTQp4gVfLczWX0FC0F/7O1FBM1+p8EKw+lZi9UyLCAQHTP6CdamF/ZevI6l2SM8DAbmsm7CsFrCekJQwA17L4bohduWeXFPy44jr3fmGo37QTAwfPIshWpZhA6cdkDQwr4JLP8MjJYokDCG2gnbgNjp8gMMQwiidizCEkaoxmcHGNgImfJpX6U7+Kat1O6E/ARjXMHW1udIVC/1ZAEwstodfEGdb9zW/QqDrkvQANp9Hz4765kMMMLVTaBvNcrKLqOsOrmtUTMNhGE7oCCesMDEymW2beAnUKP/2Ml9DidrE7uZxipU1fgHo2R42lsps21TaDZlP8Og+xqn4gueEadnK5MJPKtOsSLpdxiezXVQrBgl+qzBYI5Di61WGKtPbnWuPMjUIadrN/ezDMM010F16sUlDwe2eZjrREul0KzDoMeh/wC3QPdKH5xLkQAAAC10RVh0U29mdHdhcmUAYnkuYmxvb2RkeS5jcnlwdG8uaW1hZ2UuUE5HMjRFbmNvZGVyqAZ/7gAAAABJRU5ErkJggg==',
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAFIAAAA7CAYAAADo190JAAAFPElEQVR42u1bWVYaQRR1By4hS3AJWYJLcAkuIUvwO18m0ThlwHlCaHBiUhrnOaAmQEPOYQmVvkWKlGVX0w30mO5z7keOmGNf3n33vVevhoZC9KiaNlbStImjh4fhoejp7Slq2shp8zcBSvVGuVivj0as9EBiqdFs5Z+eyeHDD1LSGm1CtWasWK2+iRiy8EDGNAKrNZI4O6dQLq9I4flnm0ydYLXeGI+Y6kKiqjVUkJg8v+gQybB3e0fUukYJpZ+rNd9GrBk8kC5kjAgUSWQAwdnKI+nkz8iMBBLrjUmQmLq6lpLIA587+lXtyD0yI5Q5es4DIZCuFRJ5vDQjTfkvzYi6sy5NkLB//2CbRF7uvBnh/w0/eboEqYz1F2Z5DjnPjKiN4yJZyxfIlloy/dzuzS01oxOt+S6kTowOpRljxDHAnSFNGTHbpROyuH9AvqbSHXzf3SMr2RwlVxaducrTRDiiTs9TyHvIWSJ5kCBkbFTe8FjN5cm39O4LEo2wdHBI1gtHlHT2u+mbGyU0Zcy/8qRB0KFYNZLNokqjrhuBRojt7dMvAF9SOKSs5ynkPeQsq4YRPzml0dULgUaYTiTeBN5M7JYxMBIrMraDhWQy2F3Pca0+aZVAyBhyHCSBDF8UJdjOnalUWlZkvJzJOkJgJyIVZTLUsobDDlrGRphPJILr3OhSZASimBZrQqcRWCKzlaeykYxRQLtJYKCdG/2t2C+j++i1JhwE5pLJ0UDKmnUrRq2dFwikc+fKjypr7cQXmo3v6C+Vcp1I3bljgeutMWgVZbyQVMiHlVWKma1tL4hUA0XkWj4/LnuZqfUNSuSntXVP5B0oIvHNy+u5JJnTpe2h4QRjyPs+Hh/urydWyOfNLfJxdY3M7yQGTqRufC0Men1/QDavKGN2CIPMecIQrSyPTm9sOhKVmEZhIu9rQuGM8vIjRR0b+ZGRBUwJhCEanSQSwxF2Hu5bQs3ruNQLAnkgQvmo5P89aKC3R4eFhoEn1DeHZOgcurZpepQZEQmZu2k6mHmyM51MuUIn9745JMOoqqtrcjlQhJtFOmrc10e4z/4o2PUWrGXlJUQCkRNntuOudzsY4b3YJbq7K/tB1iNGzgyCKFFcJ8PcGjJ3osSxCvT/4lKW56ajlz0T/B8J4sTI403Hi15b5uD8uqDnG20LiURZHEyIRM562NHIgCMOPiqPazXvDAcDUyulDiTuNyL/djsdInOVJ28MB5Oe5UxmwqzUYTnSydqwH2Bi74nhII+g5sKWLIpZ5eLSlwMKuwW644ZDd3ew+CRsjTHIiAwSMIB2xHDEqDNDGIjkC/S+OxyjXUUrCAORfIGeLVcm+5KvGYFo7rGjjTU89KYA8glaq8UBLju5evQgmB/WZUDkwf1970cSWL1jJGHZE5tjgGxvESXDUkAJ5KsJowIdU6HeJa01ui57Orkt5gWR4lCZLari4M624dCbVbqkrazeObkt5iZAHqIRPb9RbQu12b5NBnNB7vN6W8xvbaMtw0H4drtZFXQZ91qg799ZNBx2WRLmItsWC4OMe8XO6Zk1w0HRyd849cO2mNulD2al0lmlbjpdDYddIheX491a+vRuier1KabZICW2d2huOGj7+NtVXix9ugGQhsGJ2WjP7NDNdF26fXGoXTOGVcb8AZt4Zm50iml76Yq1gagZvV76dFrCsjNz1JD8z0CsmbyxgmO0/Kng1lUYZSwCg2RZwY0otbqj+ep+DuaJ6eub0EahK1u+CM+VfKEVEdPnlq+VDYgI0ohsSU/4Iti/VvIHDkJF1deDOfIAAAAtdEVYdFNvZnR3YXJlAGJ5LmJsb29kZHkuY3J5cHRvLmltYWdlLlBORzI0RW5jb2RlcqgGf+4AAAAASUVORK5CYII=',
    'data:image/png;base64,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',
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAFIAAAA8CAYAAAD10u2xAAAE30lEQVR42u1bWU7bUBRlByyBJbCELoElsASWwBLy3S/aQhnbUlSmEByHqYVQMGOgLSKoaUEBFItSEaUJvPpYvOhhnkcc28/4SleCKEjx4Zw7p60tRnZ3dzfeaDS62hLzbre3t33k3rSf5Xq9/iJBxaVpLOwmHANDq9VqR4KQAwPziI2BrZVKpT1By8TANo11KnFgeJ8GaG8CqMEAiCZphbg07W+KCAUJgpzk4sUA6LNPSJAo8cmebYZHnUhaYGD4swCwVqt1golOk4sXi3My6QZTEM9IABY71iFukRAsDsmjp9Ws2y+ekN8XF/EGstUgrh8ckne5BTKxtEzU6+t4Agk5txLEnLKlg0g9s/6V1Or1+AHpZ03IGpgH0FgQqYOhsQPSrM07rVTIcblMzq+uyJ+bG8cA/q1Wm1K28u+lUnyAxNCBBwaAk3b3Hvi0xq6ZtTVdqkgcPDdjoJkb46XQ2ZoH5MbxcRPAua1t8nF5xRVATh3Jh42XsZI1JA0AM9s7ZHIt3xIAeT4my6qwnYsRxH+NBlnYL5CZjU3yYXEpMBCpv8xk2kVk46P1wEHpF5lY+Rw4gNRHs1nxpkDYpxjLlfcLi6GBeC/vXuFlzRbOI1I2HEbKcp/Qsi6end1LSyavJ6fIq0+TZCgzHziQI5IkCytrlB8oQ+jD9E/P6EAC0DBYKRSQLBu3fhwZWJHV2Tgm5wIFEMU8OqIBSeoQRdZdbILx8tDDGtADM7N6KPALSIQXuhTTGoVU5A8LLlQ1da6qBG6czDzMoDkymJ7TJT4yLzVfB1shffjb2bRvHY7ZpUZkV7fIjNYBP6uzjYIFx+/se+jrb6amfQHSbBrErm4jx1K0YuYFsfwAQNbZmAlp+10iTX9ZbcrbZtuYCh3E4Wy2y+6B+g1spA6ZB5F07NiJLWboQI7IcsruQdgYyHqQ5ZDdbif0+6FRSSo6eRAekH5nabtSyMpCvczQZN1plVyGmU6GJhvIPIyakjf0NcTJnsjIGgDRdtAoXQAXFPvs6koTIHvDLHsU9oMOzmUeyZetF8N2rC6sDq9CARFtF+IO21ODdUYg0WeLACTqykAXW/R2ByUDhhPGD8sW3sY4GWUgW7rfsTt6oqOyKAwo/Kgnfcvc98B1odJ3coK8srsXObCsHHMAm7bRew+O/wIyltvbbZ6sRXCbVtFb5jb7LosT48laBLfqcDAZ8gqk54ux1cKBkECuFQpW0lYCPXQSUda0mhicTZterrnO3EgqXu+2IWmr4W3UgYTvHB2Zk6RW63TDxj63DMSlF+Z7IspZL8u0DgstKybw44tLpqx0XAK5OQLFOR0WWWz3EhfHcz0pczs5isfuxck9ouiO5/T03Ryrb53i2OmkXCZpl/eIIjtClVHijoYXZuUOzu7mFSX0O53WH1TJ+oTK2O3QDSi8VrcpgXjFN1i4oWWwMM7tgjuiyum9P7aTNGtbzUWn8vkeV+UOKC1tKrEDbsiwjeSN9qx255ZHV7ziW8Ra0O5SozkDNezMBzhbTAsg+dLePD3t2Lm4VE8uL3Up06wcRwmzQLHyRQ3pZunGvfLdKpfl/M+SfvxOF+YYcMYxHmJPDtnyQHKzdHt05auUy90Lh99inUxafuULen7Kr6sJMJ6ufMcdHzYl7uBrJdjwJYA8cVqkYfgfiDsVqWV9GBkAAAAtdEVYdFNvZnR3YXJlAGJ5LmJsb29kZHkuY3J5cHRvLmltYWdlLlBORzI0RW5jb2RlcqgGf+4AAAAASUVORK5CYII='
  ]) { const img = new Image(); img.src = src; kenney.rock.push(img); }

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
  // Replay recording: a snapshot at level start and after every
  // move — player tile, look angle, spirit tiles and disguises.
  // View escape plays it back over the revealed forest.
  let replay = [];
  let levelKey = null; // campaign:N or custom:<code>
  // Completed levels remember their most recent escape path;
  // revisiting one shows the complete screen, and View escape
  // replays that path. Restarting plays it fresh.
  let completions = {};
  try {
    completions = JSON.parse(
      localStorage.getItem('evil-forest-completions') || '{}');
  } catch { completions = {}; }
  // Achievements: a small set, no grind. Earned ones persist;
  // a toast announces each unlock without blocking play.
  const ACHIEVEMENTS = [
    ['first-steps', 'First steps', 'Escape Level 1', '\u2605'],
    ['out-of-the-woods', 'Out of the woods', 'Escape all four campaign levels', '\u2726'],
    ['daily-ritual', 'Daily ritual', 'Escape a daily level', '\u2600'],
    ['one-shot', 'One shot', 'Escape a daily level on the first try', '\u25CE'],
    ['three-dawns', 'Three dawns', 'Escape daily levels on three different days', '\u2600\u2600\u2600'],
    ['into-the-unknown', 'Into the unknown', 'Escape a random level', '?'],
    ['guest', 'Guest in the forest', 'Escape a shared level', '\u2691'],
    ['cartographer', 'Cartographer', 'Escape a level you built in the editor', '\u270E'],
    ['close-call', 'Close call', 'Escape after being boxed in on three sides', '\u26A0'],
    ['held-breath', 'Held breath', 'Escape with a spirit on an adjacent tile', '\u2766'],
    ['see-no-evil', 'See no evil', 'Escape without ever shining your light on a spirit', '\u25D0'],
    ['wall-whisperer', 'Wall whisperer', 'Bump into walls 25 times', '\u25A6'],
    ['relive-it', 'Relive it', 'Watch a full View escape replay', '\u21BA'],
  ];
  let earned = {};
  let stats = { bumps: 0, dailyDays: [], attempts: {} };
  try {
    earned = JSON.parse(localStorage.getItem('evil-forest-achievements') || '{}');
    stats = { ...stats,
      ...JSON.parse(localStorage.getItem('evil-forest-stats') || '{}') };
  } catch {}
  const saveStats = () => {
    try { localStorage.setItem('evil-forest-stats', JSON.stringify(stats)); } catch {}
  };
  const toastQueue = [];
  let toastShowing = false;
  function showNextToast() {
    const el = document.getElementById('achievement-toast');
    const next = toastQueue.shift();
    if (!next) { toastShowing = false; el.hidden = true; return; }
    toastShowing = true;
    el.innerHTML = `<span class="toast-icon">${next[3]}</span>` +
      `<span><strong>Achievement</strong><br>${next[1]}</span>`;
    el.hidden = false;
    playSound('click', 0.3);
    setTimeout(showNextToast, 3600);
  }
  function unlock(id) {
    if (earned[id]) return;
    earned[id] = Date.now();
    try {
      localStorage.setItem('evil-forest-achievements', JSON.stringify(earned));
    } catch {}
    toastQueue.push(ACHIEVEMENTS.find(a => a[0] === id));
    if (!toastShowing) showNextToast();
  }
  // Backfill everything the saved record can prove. Runs at
  // startup (see below); grants are silent, no toast.
  function backfillAchievements() {
    const grant = (id) => { earned[id] ??= Date.now(); };
    // Unlocked past Level 1 proves it was escaped, even from
    // before completions were recorded.
    if (unlocked >= 1 || completions['campaign:0']) grant('first-steps');
    if ([0, 1, 2, 3].every(i => completions[`campaign:${i}`]))
      grant('out-of-the-woods');
    // Saved paths prove Close call and Held breath exactly.
    for (const [key, path] of Object.entries(completions)) {
      if (!Array.isArray(path) || path.length < 2) continue;
      let tiles = null;
      if (key.startsWith('campaign:'))
        tiles = LEVELS[Number(key.slice(9))]?.tiles;
      else if (key.startsWith('custom:')) {
        const level = decodeLevel(key.slice(7));
        if (level) tiles = levelToTiles(level).tiles;
      }
      if (!tiles) continue;
      const solid = new Set(tiles
        .filter(t => ['tree', 'rock', 'empty'].includes(t.kind))
        .map(t => t.y * GRID + t.x));
      for (const snap of path) {
        const spiritsAt = new Set(snap.spirits.map(sp => sp.y * GRID + sp.x));
        const blocked = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([bx, by]) => {
          const x = snap.x + bx, y = snap.y + by;
          return x < 0 || y < 0 || x >= GRID || y >= GRID ||
            solid.has(y * GRID + x) || spiritsAt.has(y * GRID + x);
        }).length;
        if (blocked === 3) grant('close-call');
      }
      const last = path[path.length - 1];
      if (last.spirits.some(sp =>
          Math.abs(sp.x - last.x) + Math.abs(sp.y - last.y) === 1))
        grant('held-breath');
    }
    // Daily levels are date-seeded, so past dailies can be
    // regenerated and matched against saved custom completions.
    const dailyDays = new Set(stats.dailyDays);
    for (let back = 0; back < 370; back++) {
      const d = new Date();
      d.setDate(d.getDate() - back);
      let seed = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
      const rand = () => {
        seed |= 0; seed = seed + 0x6D2B79F5 | 0;
        let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
      };
      const code = encodeLevel(generateRandomLevel(rand));
      if (completions[`custom:${code}`]) {
        dailyDays.add(`${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`);
        if (stats.attempts[`custom:${code}`] === 1) grant('one-shot');
      }
    }
    if (dailyDays.size >= 1) grant('daily-ritual');
    if (dailyDays.size >= 3) grant('three-dawns');
    stats.dailyDays = [...dailyDays];
    saveStats();
    try {
      localStorage.setItem('evil-forest-achievements', JSON.stringify(earned));
    } catch {}
  }
  let levelSource = 'campaign'; // campaign|daily|random|custom|editor
  let dailyDate = null;
  const levelLabel = () => {
    if (levelSource === 'campaign') return levelName(levelIndex);
    if (levelSource === 'daily' && dailyDate)
      return `Level ${dailyDate.toLocaleDateString('en-GB',
        { day: 'numeric', month: 'short', year: 'numeric' })}`;
    return 'Level #';
  };
  let attempt = { sawSpirit: false, closeCall: false };
  const todayKey = () => {
    const d = new Date();
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  };
  let replaying = false;
  let replayStart = 0;
  const snapshot = () => ({
    x: player.x, y: player.y, look: lookAngle,
    spirits: spirits.map(sp => ({ x: sp.x, y: sp.y, kind: sp.kind })),
  });
  function replayState(now) {
    if (!replaying || !replay.length) return null;
    if (replay.length === 1) return { ...replay[0], move: 0 };
    const STEP = 650; // ms per recorded move
    const cycle = replay.length - 1 + 2.5; // hold, then loop
    let t = ((now - replayStart) / STEP) % cycle;
    if (t >= replay.length - 1) unlock('relive-it');
    const idx = Math.min(replay.length - 2, Math.floor(t));
    const frac = Math.min(1, (t - idx) / 0.6);
    const ease = frac * frac * (3 - 2 * frac);
    const a = replay[idx], b = replay[idx + 1];
    let dLook = b.look - a.look;
    while (dLook > Math.PI) dLook -= 2 * Math.PI;
    while (dLook < -Math.PI) dLook += 2 * Math.PI;
    lookAngle = a.look + dLook * ease;
    return {
      x: a.x + (b.x - a.x) * ease,
      y: a.y + (b.y - a.y) * ease,
      look: lookAngle,
      spirits: (t - idx < 0.5 ? a : b).spirits,
      move: Math.min(idx + 1, replay.length - 1),
    };
  }
  let customCodes = null; // tile codes when playing a shared/editor level
  // Highest level reached; beating a level unlocks the next for
  // the level selector, remembered between visits.
  let unlocked = Math.min(LEVELS.length - 1,
    Math.max(0, parseInt(localStorage.getItem('evil-forest-unlocked') || '0', 10) || 0));
  const levelSelect = document.getElementById('level-select');
  const levelName = (i) => `Level ${i + 1}`;
  const levelButtons = LEVELS.map((level, i) => {
    const btn = document.createElement('button');
    btn.className = 'level-btn';
    btn.textContent = i + 1;
    btn.setAttribute('aria-label', `Play ${levelName(i)}`);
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
      btn.title = i > unlocked ? `Beat ${levelName(i - 1)} to unlock` : `Play ${levelName(i)}`;
    });
  }
  const dailyBtn = document.getElementById('btn-daily');
  dailyBtn.title = "Play today's daily level";
  dailyBtn.addEventListener('click', () => {
    const d = new Date();
    dailyDate = d;
    let seed = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
    const rand = () => { // mulberry32, seeded by the day
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
    editor = generateRandomLevel(rand);
    loadCustom(cloneEditor(editor), { source: 'daily' });
  });
  const randomBtn = document.getElementById('btn-random');
  randomBtn.title = 'Play a random level';
  randomBtn.addEventListener('click', () => {
    editor = generateRandomLevel();
    loadCustom(cloneEditor(editor), { source: 'random' });
  });
  refreshLevelSelect();

  const panels = {};
  for (const name of ['menu', 'levels', 'achievements', 'howto', 'pause', 'complete', 'lose', 'exit']) {
    panels[name] = document.getElementById(`panel-${name}`);
  }
  const hud = document.getElementById('hud');
  const hudLevel = document.getElementById('hud-level');
  let howtoReturn = 'menu';
  // Navigation lives in the URL: #menu #levels #achievements
  // #howto #editor=<code> #level=<code>. Browser Back walks the
  // same stack the in-app Back buttons do.
  let routing = false; // applying a hash, do not push it again
  let navPushed = 0;   // entries we pushed this session
  function pushHash(hash) {
    if (routing || location.hash === hash) return;
    history.pushState(null, '', location.pathname + hash);
    navPushed += 1;
  }
  function navBack(fallback) {
    if (navPushed > 0) history.back();
    else { screen = 'menu'; showPanel(fallback); }
  }
  function refreshAchievements() {
    const list = document.getElementById('achievement-list');
    list.innerHTML = '';
    for (const [id, name, desc, icon] of ACHIEVEMENTS) {
      const row = document.createElement('div');
      row.className = 'achievement' + (earned[id] ? ' earned' : ' locked');
      row.tabIndex = -1; // arrow/D-pad navigable like everything else
      row.innerHTML = `<span class="achievement-icon">${earned[id] ? icon : '?'}</span>` +
        `<span class="achievement-text"><strong>${name}</strong><br>${desc}</span>`;
      list.appendChild(row);
    }
    document.getElementById('achievement-count').textContent =
      `${Object.keys(earned).filter(id => ACHIEVEMENTS.some(a => a[0] === id)).length}` +
      ` of ${ACHIEVEMENTS.length}`;
  }
  function showPanel(name) {
    if (['menu', 'levels', 'achievements', 'howto'].includes(name))
      pushHash('#' + name);
    for (const [key, el] of Object.entries(panels)) {
      el.hidden = key !== name;
      el.style.display = key === name ? 'flex' : 'none';
    }
    hud.hidden = !['playing', 'paused', 'revealed'].includes(screen);
    hudLevel.textContent = levelLabel();
    document.getElementById('editor-bar').hidden = screen !== 'editor';
    for (const id of ['btn-pause-editor', 'btn-complete-editor',
                      'btn-lose-editor'])
      document.getElementById(id).hidden = !customCodes;
    // Controls stay up everywhere: in menus the D-pad navigates
    // and the look pad confirms; in play they move and look.
    document.getElementById('controls').style.display =
      screen === 'paused' ? 'none' : '';
    const labels = document.querySelectorAll('.cluster-label');
    if (labels[0]) labels[0].textContent =
      screen === 'playing' ? 'Move' : screen === 'editor' ? 'Cursor' : 'Navigate';
    if (labels[1]) labels[1].textContent =
      screen === 'playing' ? 'Look' : screen === 'editor' ? 'Paint' : 'Select';
    const cont = document.getElementById('btn-continue');
    cont.hidden = unlocked === 0;
    cont.textContent = `Continue — ${levelName(unlocked)}`;
    refreshLevelSelect();
    if (typeof focusPrimary === 'function')
      requestAnimationFrame(() => focusPrimary(name));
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
  on('btn-levels', () => showPanel('levels'));
  on('btn-levels-back', () => navBack('menu'));
  on('btn-achievements', () => { refreshAchievements(); showPanel('achievements'); });
  on('btn-achievements-back', () => navBack('menu'));
  on('btn-howto', () => { howtoReturn = 'menu'; showPanel('howto'); });
  on('btn-pause-howto', () => { howtoReturn = 'pause'; showPanel('howto'); });
  on('btn-howto-back', () => navBack(howtoReturn));
  on('btn-pause', () => {
    if (viewing) exitView();
    else pauseGame();
  });
  on('btn-resume', resumeGame);
  on('btn-restart', () => customCodes ? loadCustom(customCodes, { fresh: true }) : loadLevel(levelIndex, { fresh: true }));
  on('btn-pause-restart', () => customCodes ? loadCustom(customCodes, { fresh: true }) : loadLevel(levelIndex, { fresh: true }));
  on('btn-quit', toMenu);
  on('btn-next', () => loadLevel(levelIndex + 1));
  on('btn-replay', () => customCodes ? loadCustom(customCodes, { fresh: true }) : loadLevel(levelIndex, { fresh: true }));
  on('btn-complete-menu', toMenu);
  let viewReturn = 'complete';
  let viewing = false; // in View escape; pause button returns to its menu
  const viewLevel = (from) => () => {
    viewReturn = from; screen = 'revealed'; viewing = true; showPanel(null);
    replaying = replay.length > 1;
    replayStart = performance.now();
  };
  on('btn-view-complete', viewLevel('complete'));
  on('btn-view-lose', viewLevel('lose'));
  on('btn-view-exit', viewLevel('exit'));
  // No Back button in View escape: the HUD pause button returns
  // to the menu the view came from (complete / lose / exit).
  function exitView() {
    replaying = false; viewing = false;
    screen = viewReturn; showPanel(viewReturn);
  }
  on('btn-retry', () => customCodes ? loadCustom(customCodes) : loadLevel(levelIndex));
  on('btn-lose-menu', toMenu);
  on('btn-again', () => { levelIndex = 0; loadLevel(0); });
  on('btn-exit-menu', toMenu);

  function loadLevel(index, opts) {
    levelIndex = index;
    customCodes = null;
    levelKey = `campaign:${index}`; levelSource = 'campaign';
    loadLevelData(LEVELS[index], opts);
    syncUrlToLevel();
  }
  function showComplete() {
    if (customCodes) {
      screen = 'complete';
      document.getElementById('complete-title').textContent = `${levelLabel()} complete`;
      document.getElementById('btn-next').hidden = true;
      document.getElementById('btn-share-complete').hidden = false;
      showPanel('complete');
      return;
    }
    document.getElementById('btn-next').hidden = false;
    document.getElementById('btn-share-complete').hidden = true;
    if (levelIndex + 1 < LEVELS.length) {
      screen = 'complete';
      document.getElementById('complete-title').textContent =
        `${levelLabel()} complete`;
      showPanel('complete');
    } else { screen = 'exit'; showPanel('exit'); }
  }
  // The URL always encodes the currently loaded level, so the
  // share button (and a copied address bar) match what is playing.
  function syncUrlToLevel() {
    pushHash(`#level=${encodeLevel(currentLevelModel())}`);
  }
  function loadLevelData(level, opts = {}) {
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
    replaying = false; viewing = false;
    busyUntil = 0;
    transitionAt = 0;
    const saved = !opts.fresh && levelKey && completions[levelKey];
    if (saved && saved.length > 1) {
      // Already escaped: show the complete screen over the
      // revealed forest, final positions from the saved path.
      replay = saved;
      const last = saved[saved.length - 1];
      player = { x: last.x, y: last.y, rx: last.x, ry: last.y, anim: null };
      lookAngle = last.look;
      spirits = last.spirits.map(sp => ({
        x: sp.x, y: sp.y, rx: sp.x, ry: sp.y,
        kind: sp.kind, opacity: 1, anim: null }));
      showComplete();
      return;
    }
    screen = 'playing';
    attempt = { sawSpirit: false, closeCall: false };
    // Attempts are tracked for every level, any mode: a fresh
    // start (including Restart) is an attempt, revisiting a
    // completed level is not.
    if (levelKey) {
      stats.attempts[levelKey] = (stats.attempts[levelKey] || 0) + 1;
      saveStats();
    }
    replay = [snapshot()];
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

  // Pack sounds; muted state remembered. Audio unlocks on first input.
  let muted = localStorage.getItem('evil-forest-muted') === '1';
  const soundCache = {};
  function playSound(name, vol = 0.5) {
    if (muted || typeof SOUND_SRC === 'undefined') return;
    try {
      const a = soundCache[name] || (soundCache[name] = new Audio(SOUND_SRC[name]));
      a.volume = vol; a.currentTime = 0; a.play().catch(() => {});
    } catch {}
  }
  function tryMove(dx, dy) {
    const now = performance.now();
    if (screen !== 'playing' || now < busyUntil || transitionAt) return;
    const nx = player.x + dx, ny = player.y + dy;
    // Grass and path are walkable; trees, rocks, spirits and the
    // empty barrier tiles block. A blocked press is not a move:
    // no movement, no sound the spirits can hunt, no turn for
    // them. (It used to count, which let players bait hidden
    // spirits by bumping a wall while standing still.)
    const moved = nx >= 0 && ny >= 0 && nx < GRID && ny < GRID &&
      !solidAt(nx, ny);
    busyUntil = now + MOVE_MS;
    if (!moved) {
      playSound('blocked', 0.22);
      stats.bumps += 1; saveStats();
      if (stats.bumps >= 25) unlock('wall-whisperer');
      return;
    }
    animate(player, nx, ny, now); playSound('step', 0.35);

    // Spirits move only when you move, and follow only when hidden.
    // A hidden spirit beside you steps onto your tile and catches
    // you; one further away only closes in. (A diagonal spirit's
    // step brings it beside you, not onto you — one move's grace.)
    let caught = false;
    for (const s of spirits) {
      if (spiritSeen(s)) continue;
      const step = nextStep(s.x, s.y, player.x, player.y,
        (x, y) => solidAt(x, y, s));
      if (step) {
        // Snap, never slide: the player's sliding vision cone can
        // sweep across a spirit mid-slide and catch it in motion.
        s.x = s.rx = step[0];
        s.y = s.ry = step[1];
        s.anim = null;
        if (step[0] === player.x && step[1] === player.y) {
          caught = true;
          break; // it has you; the others need not move
        }
        chooseDisguise(s); // re-blend for the new spot, still unseen
      }
    }

    replay.push(snapshot());
    if (spirits.some(sp => spiritSeen(sp))) attempt.sawSpirit = true;
    const blockedSides = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([bx, by]) => {
      const x = player.x + bx, y = player.y + by;
      return x < 0 || y < 0 || x >= GRID || y >= GRID || solidAt(x, y);
    }).length;
    if (blockedSides === 3) attempt.closeCall = true;
    if (caught) {
      // Caught beats reaching the exit: the spirits get their
      // move, even on the threshold. Reveal as on a win.
      outcome = 'lose'; playSound('lose', 0.6);
      document.getElementById('lose-reason').textContent =
        'It caught you while you weren’t looking.';
      screen = 'revealed';
      transitionAt = now + NEXT_LEVEL_DELAY;
      busyUntil = transitionAt;
    } else if (moved && nx === exitTile.x && ny === exitTile.y) {
      outcome = 'win'; playSound('win', 0.6);
      if (levelSource === 'campaign' && levelIndex === 0) unlock('first-steps');
      if (levelSource === 'daily') {
        unlock('daily-ritual');
        if ((stats.attempts[levelKey] || 0) <= 1) unlock('one-shot');
        if (!stats.dailyDays.includes(todayKey())) {
          stats.dailyDays.push(todayKey()); saveStats();
        }
        if (stats.dailyDays.length >= 3) unlock('three-dawns');
      }
      if (levelSource === 'random') unlock('into-the-unknown');
      if (levelSource === 'custom') unlock('guest');
      if (levelSource === 'editor') unlock('cartographer');
      if (attempt.closeCall) unlock('close-call');
      if (spirits.some(sp =>
          Math.abs(sp.x - player.x) + Math.abs(sp.y - player.y) === 1))
        unlock('held-breath');
      if (spirits.length && !attempt.sawSpirit) unlock('see-no-evil');
      if (levelKey) {
        completions[levelKey] = replay;
        try {
          localStorage.setItem('evil-forest-completions',
            JSON.stringify(completions));
        } catch {}
      }
      if ([0, 1, 2, 3].every(i => completions[`campaign:${i}`]))
        unlock('out-of-the-woods');
      screen = 'revealed'; // spirits show their true form, then next level
      transitionAt = now + NEXT_LEVEL_DELAY;
      busyUntil = transitionAt;
    } else if (trapped()) {
      // No move on any side: spirits/obstacles (or the edge) box
      // the player in. Reveal the spirits just like a win.
      outcome = 'lose'; playSound('lose', 0.6);
      document.getElementById('lose-reason').textContent =
        'Nowhere left to move.';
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
    if (lookPoint && !replaying) {
      lookAngle = Math.atan2(
        lookPoint.y - (player.ry + 0.5) * TILE,
        lookPoint.x - (player.rx + 0.5) * TILE);
    }
    // Reveal/fade rocks, trees and disguised spirits with the cone.
    if (screen === 'playing' &&
        spirits.some(sp => inCone(player.x, player.y, lookAngle, sp.x, sp.y)))
      attempt.sawSpirit = true;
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
      if (!customCodes && levelIndex + 1 > unlocked) {
        unlocked = Math.min(LEVELS.length - 1, levelIndex + 1);
        localStorage.setItem('evil-forest-unlocked', String(unlocked));
      }
      showComplete();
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
  // Kenney Tiny Town + Tiny Dungeon (CC0) pixel sprites.
  const px = {};
  const pxSrc = {"grass": ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAARElEQVR4nGMsWWzyn4ECwESJ5kFqwLU74pQZoKXykiRDsHpBS+UlZQaQAog2AJe3iDLg2h1xnN4iygB8YTIIE9LQMwAA248OapFtSXsAAAAASUVORK5CYII="], "path": ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAARElEQVR4nGP8vzb2PwMFgIkSzYPUgOfnn1NmgKShJEmGYPWCpKEkZQaQAog2AJe3iDLg+fnnOL1FlAH4wmQQJqShZwAAteEPKLbL+04AAAAASUVORK5CYII="], "tree": ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAACG0lEQVR4nOWXP0vDQBjGn4TaqRCHYgkZulSQunSqVPwAGcShX8AOBaHg3tmpn0AQHOro4lAcih+gpU4VoRTsIhhCSweFTjUQh3rn5XKJF9tUwWfJv/fe53fv5S4X4L9LkQ1MG4YrGzu1LOm8CVnTSkOXzYlmHbTddzDCh8T44iorbRqkk+Nnei6C8dxYpXEYDAtCT9KG4cZlLAIhECoxjzLGy6rS0Gm1VfZB157HZtq158L8dBaU9GRs5mx+HkIh5Y8bgFfXnqNZt71D8BtSAaBZt2Mdf16k9xRg3UNQ0pN0ZaVDsM4KsPob7wBRXFXg87LX6tSyFPJCyDT+iUp6kuYhx2bdxtSyFDVtGG6xWsBglPEZdu255+UUwUQBZGPJcuwZAhZimZ7z7cNyKcDXZ7hYLQAA8rlxqIFoWQ1aalkNRhnkc2O6BkwtS/F8jqNARBWp7v1ln5oD3Cwg5mwD/lyUNCxuMMp47rMePoCwxjyQDFRQDCvhloylTPRcOHvSm9xQ8eUXApwd7AIA2m+hG2YfVKLnwtQc3O5s0GuROo8PHoBAF1NzcLQ1AwDUnjZhao43YAgKamoO2p+pDofviweavxOm5qDD+dCItGG4/XIWwAytSYqaA8D59msQJwASuzi2JimfKYEEgH45i8INXOEsIGLNVyG2ejwgBYjyOyWSCNo3bAKvQNOX033pf0Eivnesatd3q5lKq9YHtOsJkbN07jUAAAAASUVORK5CYII=", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAACE0lEQVR4nMWXMUvDQBTH/wlSRNEpgzVCwYLgJjh101lwcBSknSq4C36EgoODk50a3B38At3s6taphQ4hS6YWRIIQh3LXl+u7y6W29U3Ju5f3+12OJBfgn8MpUuz5fmpTF4ehdd+NItBGqyzztXIpU9eLEnnceYC8Jk9GOyjAFKqDcxIzmcgoMpfkwNxsbXN5IpkTz/dTE1gH5OAmESohD4rAFwmdhCvgL0FFQpcNpz1r5RJegopcaldXuIrgejti9v8Rt/XR/B1Yd7gA//yuOgTTjcPQ6TxEa5XoRYl8Elx1YB1wGi59/k1vsmUBBaPRKsPz/dRVB9Tiv0jo3pA0N/c1VC9SJfLeE6ZaTmhDHaRAVcQm6PdBleLGHGD6Km7Wq0iOv9iiIgIqlBMr9bfQDgaIw9Bhl0DX0FaC66Hr6wLTb3Q7GKDU32KLRL4XJbIRd4vpuKmXmL0U4GC6cx2Qm6FNr7kNCQA061XWPjn+YvN5YBHtYAAA/IZkGSJFwEYBKnJ2sZ3JHXl7pktk3E1+AAAnbyPjzti4K366PpXnk+EYl/vTde5uejj/jjP1Itfd9AAgM26SYPcDFD4ZjgEAO4e7clyF0+DEPq8q2p8a44ZkMhxnwKagsy8SrEAcho4KFzOzgQgZuizWPyZcvN5fpqIRJ0JvO4XePL7n9i/0c8qJUKg4tgEvJKDKALPZHzx/LNTrF/heVwhlKAR4AAAAAElFTkSuQmCC", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAACR0lEQVR4nMWWu0pjURSG/2hAQSGoQdEDYhGbiGg1gghaDfoE08rgQ1hb+QRWQXwGC02pjWAqZcBGBZEch0hUhBEUHI6FWdu1d9ba52LEH1Ls6/rWbZ8A36xc1oPFIIj4uBmGme7KZzX8Y23Wmq9VEGUBSbW5GAQRGS6XGtba2cVIC+QkFUTijWTcNezq7GIkFUSiTcUgiFY3R5NsNdpZ/5sIwruB8p3WOIcA/HUhLvBCiwt5nCglGkiOGyRphfYZCAAGhNQMw5xpQ9vbzhjmKpcaKLdSyaPSJZHGzSUVneWRdO+zAGgD/9FhDcSd5+NyqWGNpTvywHsuahVE7uumHeJgcVCSA/ydsKqSinFicQ4AsLRy7b1Ug9TgpLZsA5CMd0oH++O4Ojy2AXgL8hR0ov+lO3gHAK0akHL/lSJ7tcqJ/jmWik+Lis/bOLW1oU9Sy9Fc1vfCPMVSGm7PezA8+dI27/a3ptvzHgAQ76BWNNXIO4AkHUwrguDinWBS0AzD3NXhceZLk8ptQwMgRUAyrKUlqSYW56yvr/dPqeSpz3iWyFg1wBd80dAgfABuetVvwfz0DADg6eEOANA3MGTWbwZ7VQhuvHAZqiCn9bpVA2oK+gaGsFx4RfXxY27s/tmA8Fog42SYoJ8e7iwHAAD1ujW0UrCxMAUAqD7msVx4Vb0AgO3ufms8dv/cAv7wiQBckKM/pyYKYgTijAPA7///LNiqp57bosBkvQOxVj2SoDXD6v8Brq1fPyNtTRMPv6vd6t6nHPwyvQERXjhJzMkG8AAAAABJRU5ErkJggg=="], "rock": ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAACSklEQVR4nOWXPUgDMRTH/1e6uLjY7YZuFhfBIrgLBUEEpzo4KOjiKE6Ci1Do6ORmwY/Jm4QiCIK7IC10Ke3WoVtvueXGuvjOl+Qluaujb2kvzcv/l/eRXIH/bkFRh0oYzvnzbDotvMZCACR8eXWqjLdbd38C8TrZhHVrt+4WgnA6VMJw7hMmG4wneI3eC0OUfBPWahtYq214xQFge6du1MjCAJUwnD8+3XpBSDxN4iK6fgCbcQhJnKKQNxJivvTdS/bcfTHEl5ZXlDmv0TsAd4dYIzAc9b3i3HRxANhtNrDbbDgj4kzBcNR3ggDA8eGJKG4DKQTgAznY288+6XtRswJQgeUB4UAuECkKRnHww4cg1lerBhgfs50Teq2kSYyPt55SlAoAr36+Uz0aXJybC4R3C4fIUiAdPJKgTZygfUWrW0kS90H4jINILWsAuIwgpKLMA0Jma9Uyn6znUArnYDwRo5GnTiSIAFArn0PYAHQRCcoXMbq6A8q/LkYg+ri0MPW+D1iCyGrA1kK+9wHXeTAYT5AmsfOqLgG/5Hr4+Y4kCBKX5pG4z7IISBAcZDjqi/nX/SXxrc26MZ9+L/NB1yHiEuf+NE+q+PXVqgFXNmYJouTgu3b1e4KeeZfoaSn/nMnGPa22VhWfXz2kSWyFkC4p2jEAfH71RL8SAFycXSuXktTXXNjWWlJqbOmKOt1gNp0GivDR+XEWCekKTpMYUacb8Hl5xHjeo05X0TTeB2hxPY8A8HBzL75cSkD6Bmy+zn8xfGHbAn/1/Qa9NHvfS2wjpAAAAABJRU5ErkJggg==", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABn0lEQVR4nO2Wv0vDQBTHX8QlS5ZkuyFbxaVgENwLQsHdpSiFuvkXCI6Cf4GbgigOdhKkUCh0L5QILqKbw23JkiVjHMqF+52fFwT9jnf33veTl/cuAfjXX5dV5bCHUFb2bIRxqdyFh2jTi8uzsv5wfXVbCkS76SGUVTHVgahglABtmBPt7uwBAMDpybkAsWXanNbD443QRwKAh1B2dHzYurlK0gq0rY/Pt2oA/Z5vBOT+6a4cAGkaExoMA6YPOnkFRLbjCmtKAJNVUAJ4CGWDYWAE4vn1Rbq+LVskzTIeTRgIXTer9P71rd0XAGzHhTSJc5DxaJLv8RWRAekMN9Plw3IeqgF4kWrIGqiKNg8ljnchAJugHgiJXa1DIV4KYDtufhmt1iGzXtdcFZ9/mfgJaFJy2lSWL01iWM5DiDC2lK8gTeLaELo4Ho65B/hA2ZM0Ub/nw8F+wKwVNmGT5uNzkCmgc2nvAXkSUSo4PqbSFNAJ6LLRU8Eb8cnLVI35P+vyb2g2XUCEsdXp55g3B+CmIMLYmk0XnZkLAKYhePNfoR8oI6kdVDVVkQAAAABJRU5ErkJggg=="], "exit": ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAZklEQVR4nGP8L3mdYSAB04DaPuqAUQeMOmDUAYPBASxk6Xqm8R+ruNQNRlKNIj0EcFlOSI4qDiDGAhIdMeBpYNQBow4gzQHE5HMSywLSQwCfBWQURIyjjdJRB4w6YNQBow4YaAcAAIjsEx8CDAfkAAAAAElFTkSuQmCC", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAArElEQVR4nO2W0Q2AMAhEqXEJncD9l9EJXEO/TIzScpAaSOS+C7weLaEc00qeGlyrJwARjarT+3JA5+atoCkL9AjRwgYQuQXW4mBs2wEugXQrZUwd4JlI0VdNPPYLtMUVMTzAnd5SnIutvAf3OfAG6HV7LgfjQkAHEiABEgCYXioJcyWgA0T9XACmKuaABQKMCbyQtBJqJADLLei1D1SEbcWX3NbyDxV0DvwJ4ASG21GzbF0O+AAAAABJRU5ErkJggg==", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAtElEQVR4nO1XyxWAIAwDn0voBO6/jE7gGnhFDf0A2h7IldckpLwCMS17sMRkqu7BwKyuOLdErq9H1NBF0RngRBvM8C2oFRfW0gkgAm5XypqygSeRsrfSetyCVnFUU2gHfwZqxBW1bwO50xZxxAFSMB9EdwO9d4+4Hik4S2AYGAaGAWZqVYOYL84SCKF/Csx0NX8RYQPCu1wlXrhbHD/JKEINGMPmLyLZvyCHycfkQzgcRD/jAmICXbPf9sNRAAAAAElFTkSuQmCC", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAwklEQVR4nO2X0Q2AIAxED+MSOgH7L6MTuAZ+GBLUQttQAh/cr+C9HqRVF7YDPbV0dQewqndcPhSf76ezB0hNOQPNWgCOvQOXD9qqNHvLd6DGHHgSYI4sD1BrLoSgAazMBRB/AGtzBqJ7H3gDtKo+ikhhoARaVx/1SWGgBCbABJgAgtFpok+/GSgBoH0KRLcdLAGgXQqZWUMnYA1RGHT5I7CCYKZs+Q7UQghGPP9fEF+UQlmtFQPkDCgpP2r0AMbq3gduGspp64uwyKgAAAAASUVORK5CYII="], "playerDown": ["data:image/png;base64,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", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAKMGlDQ1BJQ0MgUHJvZmlsZQAAeJydlndUVNcWh8+9d3qhzTAUKUPvvQ0gvTep0kRhmBlgKAMOMzSxIaICEUVEBBVBgiIGjIYisSKKhYBgwR6QIKDEYBRRUXkzslZ05eW9l5ffH2d9a5+99z1n733WugCQvP25vHRYCoA0noAf4uVKj4yKpmP7AQzwAAPMAGCyMjMCQj3DgEg+Hm70TJET+CIIgDd3xCsAN428g+h08P9JmpXBF4jSBInYgs3JZIm4UMSp2YIMsX1GxNT4FDHDKDHzRQcUsbyYExfZ8LPPIjuLmZ3GY4tYfOYMdhpbzD0i3pol5IgY8RdxURaXky3iWyLWTBWmcUX8VhybxmFmAoAiie0CDitJxKYiJvHDQtxEvBQAHCnxK47/igWcHIH4Um7pGbl8bmKSgK7L0qOb2doy6N6c7FSOQGAUxGSlMPlsult6WgaTlwvA4p0/S0ZcW7qoyNZmttbWRubGZl8V6r9u/k2Je7tIr4I/9wyi9X2x/ZVfej0AjFlRbXZ8scXvBaBjMwDy97/YNA8CICnqW/vAV/ehieclSSDIsDMxyc7ONuZyWMbigv6h/+nwN/TV94zF6f4oD92dk8AUpgro4rqx0lPThXx6ZgaTxaEb/XmI/3HgX5/DMISTwOFzeKKIcNGUcXmJonbz2FwBN51H5/L+UxP/YdiftDjXIlEaPgFqrDGQGqAC5Nc+gKIQARJzQLQD/dE3f3w4EL+8CNWJxbn/LOjfs8Jl4iWTm/g5zi0kjM4S8rMW98TPEqABAUgCKlAAKkAD6AIjYA5sgD1wBh7AFwSCMBAFVgEWSAJpgA+yQT7YCIpACdgBdoNqUAsaQBNoASdABzgNLoDL4Dq4AW6DB2AEjIPnYAa8AfMQBGEhMkSBFCBVSAsygMwhBuQIeUD+UAgUBcVBiRAPEkL50CaoBCqHqqE6qAn6HjoFXYCuQoPQPWgUmoJ+h97DCEyCqbAyrA2bwAzYBfaDw+CVcCK8Gs6DC+HtcBVcDx+D2+EL8HX4NjwCP4dnEYAQERqihhghDMQNCUSikQSEj6xDipFKpB5pQbqQXuQmMoJMI+9QGBQFRUcZoexR3qjlKBZqNWodqhRVjTqCakf1oG6iRlEzqE9oMloJbYC2Q/ugI9GJ6Gx0EboS3YhuQ19C30aPo99gMBgaRgdjg/HGRGGSMWswpZj9mFbMecwgZgwzi8ViFbAGWAdsIJaJFWCLsHuxx7DnsEPYcexbHBGnijPHeeKicTxcAa4SdxR3FjeEm8DN46XwWng7fCCejc/Fl+Eb8F34Afw4fp4gTdAhOBDCCMmEjYQqQgvhEuEh4RWRSFQn2hKDiVziBmIV8TjxCnGU+I4kQ9InuZFiSELSdtJh0nnSPdIrMpmsTXYmR5MF5O3kJvJF8mPyWwmKhLGEjwRbYr1EjUS7xJDEC0m8pJaki+QqyTzJSsmTkgOS01J4KW0pNymm1DqpGqlTUsNSs9IUaTPpQOk06VLpo9JXpSdlsDLaMh4ybJlCmUMyF2XGKAhFg+JGYVE2URoolyjjVAxVh+pDTaaWUL+j9lNnZGVkLWXDZXNka2TPyI7QEJo2zYeWSiujnaDdob2XU5ZzkePIbZNrkRuSm5NfIu8sz5Evlm+Vvy3/XoGu4KGQorBToUPhkSJKUV8xWDFb8YDiJcXpJdQl9ktYS4qXnFhyXwlW0lcKUVqjdEipT2lWWUXZSzlDea/yReVpFZqKs0qySoXKWZUpVYqqoypXtUL1nOozuizdhZ5Kr6L30GfUlNS81YRqdWr9avPqOurL1QvUW9UfaRA0GBoJGhUa3RozmqqaAZr5ms2a97XwWgytJK09Wr1ac9o62hHaW7Q7tCd15HV8dPJ0mnUe6pJ1nXRX69br3tLD6DH0UvT2693Qh/Wt9JP0a/QHDGADawOuwX6DQUO0oa0hz7DecNiIZORilGXUbDRqTDP2Ny4w7jB+YaJpEm2y06TX5JOplWmqaYPpAzMZM1+zArMus9/N9c1Z5jXmtyzIFp4W6y06LV5aGlhyLA9Y3rWiWAVYbbHqtvpobWPNt26xnrLRtImz2WczzKAyghiljCu2aFtX2/W2p23f2VnbCexO2P1mb2SfYn/UfnKpzlLO0oalYw7qDkyHOocRR7pjnONBxxEnNSemU73TE2cNZ7Zzo/OEi55Lsssxlxeupq581zbXOTc7t7Vu590Rdy/3Yvd+DxmP5R7VHo891T0TPZs9Z7ysvNZ4nfdGe/t57/Qe9lH2Yfk0+cz42viu9e3xI/mF+lX7PfHX9+f7dwXAAb4BuwIeLtNaxlvWEQgCfQJ3BT4K0glaHfRjMCY4KLgm+GmIWUh+SG8oJTQ29GjomzDXsLKwB8t1lwuXd4dLhseEN4XPRbhHlEeMRJpEro28HqUYxY3qjMZGh0c3Rs+u8Fixe8V4jFVMUcydlTorc1ZeXaW4KnXVmVjJWGbsyTh0XETc0bgPzEBmPXM23id+X/wMy421h/Wc7cyuYE9xHDjlnIkEh4TyhMlEh8RdiVNJTkmVSdNcN24192Wyd3Jt8lxKYMrhlIXUiNTWNFxaXNopngwvhdeTrpKekz6YYZBRlDGy2m717tUzfD9+YyaUuTKzU0AV/Uz1CXWFm4WjWY5ZNVlvs8OzT+ZI5/By+nL1c7flTuR55n27BrWGtaY7Xy1/Y/7oWpe1deugdfHrutdrrC9cP77Ba8ORjYSNKRt/KjAtKC94vSliU1ehcuGGwrHNXpubiySK+EXDW+y31G5FbeVu7d9msW3vtk/F7OJrJaYllSUfSlml174x+6bqm4XtCdv7y6zLDuzA7ODtuLPTaeeRcunyvPKxXQG72ivoFcUVr3fH7r5aaVlZu4ewR7hnpMq/qnOv5t4dez9UJ1XfrnGtad2ntG/bvrn97P1DB5wPtNQq15bUvj/IPXi3zquuvV67vvIQ5lDWoacN4Q293zK+bWpUbCxp/HiYd3jkSMiRniabpqajSkfLmuFmYfPUsZhjN75z/66zxailrpXWWnIcHBcef/Z93Pd3Tvid6D7JONnyg9YP+9oobcXtUHtu+0xHUsdIZ1Tn4CnfU91d9l1tPxr/ePi02umaM7Jnys4SzhaeXTiXd272fMb56QuJF8a6Y7sfXIy8eKsnuKf/kt+lK5c9L1/sdek9d8XhyumrdldPXWNc67hufb29z6qv7Sern9r6rfvbB2wGOm/Y3ugaXDp4dshp6MJN95uXb/ncun572e3BO8vv3B2OGR65y747eS/13sv7WffnH2x4iH5Y/EjqUeVjpcf1P+v93DpiPXJm1H2070nokwdjrLHnv2T+8mG88Cn5aeWE6kTTpPnk6SnPqRvPVjwbf57xfH666FfpX/e90H3xw2/Ov/XNRM6Mv+S/XPi99JXCq8OvLV93zwbNPn6T9mZ+rvitwtsj7xjvet9HvJ+Yz/6A/VD1Ue9j1ye/Tw8X0hYW/gUDmPP8uaxzGQAAAWFJREFUeJylk89KAlEYxX93cFUqFLrQmVoo4kokSkqhhbvoBYSewoK2vkCLoodo4QO4bSGIkBFii0RwETO40IQ0gla3xTC3uTNZRGczc88959zvu3/gnxBSyp8FQgCQME0lnDmOAJBSEgkakpalJSZME4De9o7i9kB6IZGguVIohqq4fjXYuMipce/cDQGEamGV2R+iKnh+YOY4Qkrp7sFv5u/QGfSZ2rYwghMv8w/tu4rzEAr4K7SAo/X30IrB1T2Nh4gQQh0VwNB5AuDyZFcTnt7cuz9bOY03EqapbWDQ6Id/rlIokrQsqVroDPoh4XK8YDlehMx+reER7XqRRnekDACxTJxYJq7Gy/GCRnekVaXugUe060Vuu/pGAVQP1gBIl/Nka00AprYtIgDzyUQAbKZSMl3OU2VIK1oC4PjtThn98N6CdoxT2xbZWpPH/TPFtaIlDq++es7Wmu4NNFzrJ0bbk8wt94sjAAAAAElFTkSuQmCC", "data:image/png;base64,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", "data:image/png;base64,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"], "playerUp": ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAKMGlDQ1BJQ0MgUHJvZmlsZQAAeJydlndUVNcWh8+9d3qhzTAUKUPvvQ0gvTep0kRhmBlgKAMOMzSxIaICEUVEBBVBgiIGjIYisSKKhYBgwR6QIKDEYBRRUXkzslZ05eW9l5ffH2d9a5+99z1n733WugCQvP25vHRYCoA0noAf4uVKj4yKpmP7AQzwAAPMAGCyMjMCQj3DgEg+Hm70TJET+CIIgDd3xCsAN428g+h08P9JmpXBF4jSBInYgs3JZIm4UMSp2YIMsX1GxNT4FDHDKDHzRQcUsbyYExfZ8LPPIjuLmZ3GY4tYfOYMdhpbzD0i3pol5IgY8RdxURaXky3iWyLWTBWmcUX8VhybxmFmAoAiie0CDitJxKYiJvHDQtxEvBQAHCnxK47/igWcHIH4Um7pGbl8bmKSgK7L0qOb2doy6N6c7FSOQGAUxGSlMPlsult6WgaTlwvA4p0/S0ZcW7qoyNZmttbWRubGZl8V6r9u/k2Je7tIr4I/9wyi9X2x/ZVfej0AjFlRbXZ8scXvBaBjMwDy97/YNA8CICnqW/vAV/ehieclSSDIsDMxyc7ONuZyWMbigv6h/+nwN/TV94zF6f4oD92dk8AUpgro4rqx0lPThXx6ZgaTxaEb/XmI/3HgX5/DMISTwOFzeKKIcNGUcXmJonbz2FwBN51H5/L+UxP/YdiftDjXIlEaPgFqrDGQGqAC5Nc+gKIQARJzQLQD/dE3f3w4EL+8CNWJxbn/LOjfs8Jl4iWTm/g5zi0kjM4S8rMW98TPEqABAUgCKlAAKkAD6AIjYA5sgD1wBh7AFwSCMBAFVgEWSAJpgA+yQT7YCIpACdgBdoNqUAsaQBNoASdABzgNLoDL4Dq4AW6DB2AEjIPnYAa8AfMQBGEhMkSBFCBVSAsygMwhBuQIeUD+UAgUBcVBiRAPEkL50CaoBCqHqqE6qAn6HjoFXYCuQoPQPWgUmoJ+h97DCEyCqbAyrA2bwAzYBfaDw+CVcCK8Gs6DC+HtcBVcDx+D2+EL8HX4NjwCP4dnEYAQERqihhghDMQNCUSikQSEj6xDipFKpB5pQbqQXuQmMoJMI+9QGBQFRUcZoexR3qjlKBZqNWodqhRVjTqCakf1oG6iRlEzqE9oMloJbYC2Q/ugI9GJ6Gx0EboS3YhuQ19C30aPo99gMBgaRgdjg/HGRGGSMWswpZj9mFbMecwgZgwzi8ViFbAGWAdsIJaJFWCLsHuxx7DnsEPYcexbHBGnijPHeeKicTxcAa4SdxR3FjeEm8DN46XwWng7fCCejc/Fl+Eb8F34Afw4fp4gTdAhOBDCCMmEjYQqQgvhEuEh4RWRSFQn2hKDiVziBmIV8TjxCnGU+I4kQ9InuZFiSELSdtJh0nnSPdIrMpmsTXYmR5MF5O3kJvJF8mPyWwmKhLGEjwRbYr1EjUS7xJDEC0m8pJaki+QqyTzJSsmTkgOS01J4KW0pNymm1DqpGqlTUsNSs9IUaTPpQOk06VLpo9JXpSdlsDLaMh4ybJlCmUMyF2XGKAhFg+JGYVE2URoolyjjVAxVh+pDTaaWUL+j9lNnZGVkLWXDZXNka2TPyI7QEJo2zYeWSiujnaDdob2XU5ZzkePIbZNrkRuSm5NfIu8sz5Evlm+Vvy3/XoGu4KGQorBToUPhkSJKUV8xWDFb8YDiJcXpJdQl9ktYS4qXnFhyXwlW0lcKUVqjdEipT2lWWUXZSzlDea/yReVpFZqKs0qySoXKWZUpVYqqoypXtUL1nOozuizdhZ5Kr6L30GfUlNS81YRqdWr9avPqOurL1QvUW9UfaRA0GBoJGhUa3RozmqqaAZr5ms2a97XwWgytJK09Wr1ac9o62hHaW7Q7tCd15HV8dPJ0mnUe6pJ1nXRX69br3tLD6DH0UvT2693Qh/Wt9JP0a/QHDGADawOuwX6DQUO0oa0hz7DecNiIZORilGXUbDRqTDP2Ny4w7jB+YaJpEm2y06TX5JOplWmqaYPpAzMZM1+zArMus9/N9c1Z5jXmtyzIFp4W6y06LV5aGlhyLA9Y3rWiWAVYbbHqtvpobWPNt26xnrLRtImz2WczzKAyghiljCu2aFtX2/W2p23f2VnbCexO2P1mb2SfYn/UfnKpzlLO0oalYw7qDkyHOocRR7pjnONBxxEnNSemU73TE2cNZ7Zzo/OEi55Lsssxlxeupq581zbXOTc7t7Vu590Rdy/3Yvd+DxmP5R7VHo891T0TPZs9Z7ysvNZ4nfdGe/t57/Qe9lH2Yfk0+cz42viu9e3xI/mF+lX7PfHX9+f7dwXAAb4BuwIeLtNaxlvWEQgCfQJ3BT4K0glaHfRjMCY4KLgm+GmIWUh+SG8oJTQ29GjomzDXsLKwB8t1lwuXd4dLhseEN4XPRbhHlEeMRJpEro28HqUYxY3qjMZGh0c3Rs+u8Fixe8V4jFVMUcydlTorc1ZeXaW4KnXVmVjJWGbsyTh0XETc0bgPzEBmPXM23id+X/wMy421h/Wc7cyuYE9xHDjlnIkEh4TyhMlEh8RdiVNJTkmVSdNcN24192Wyd3Jt8lxKYMrhlIXUiNTWNFxaXNopngwvhdeTrpKekz6YYZBRlDGy2m717tUzfD9+YyaUuTKzU0AV/Uz1CXWFm4WjWY5ZNVlvs8OzT+ZI5/By+nL1c7flTuR55n27BrWGtaY7Xy1/Y/7oWpe1deugdfHrutdrrC9cP77Ba8ORjYSNKRt/KjAtKC94vSliU1ehcuGGwrHNXpubiySK+EXDW+y31G5FbeVu7d9msW3vtk/F7OJrJaYllSUfSlml174x+6bqm4XtCdv7y6zLDuzA7ODtuLPTaeeRcunyvPKxXQG72ivoFcUVr3fH7r5aaVlZu4ewR7hnpMq/qnOv5t4dez9UJ1XfrnGtad2ntG/bvrn97P1DB5wPtNQq15bUvj/IPXi3zquuvV67vvIQ5lDWoacN4Q293zK+bWpUbCxp/HiYd3jkSMiRniabpqajSkfLmuFmYfPUsZhjN75z/66zxailrpXWWnIcHBcef/Z93Pd3Tvid6D7JONnyg9YP+9oobcXtUHtu+0xHUsdIZ1Tn4CnfU91d9l1tPxr/ePi02umaM7Jnys4SzhaeXTiXd272fMb56QuJF8a6Y7sfXIy8eKsnuKf/kt+lK5c9L1/sdek9d8XhyumrdldPXWNc67hufb29z6qv7Sern9r6rfvbB2wGOm/Y3ugaXDp4dshp6MJN95uXb/ncun572e3BO8vv3B2OGR65y747eS/13sv7WffnH2x4iH5Y/EjqUeVjpcf1P+v93DpiPXJm1H2070nokwdjrLHnv2T+8mG88Cn5aeWE6kTTpPnk6SnPqRvPVjwbf57xfH666FfpX/e90H3xw2/Ov/XNRM6Mv+S/XPi99JXCq8OvLV93zwbNPn6T9mZ+rvitwtsj7xjvet9HvJ+Yz/6A/VD1Ue9j1ye/Tw8X0hYW/gUDmPP8uaxzGQAAAS1JREFUeJylkr1KA0EUhb8JC2lEm93GGdImhSEE0hjwCSwEf0BIJQh2YusTpBF8Ad/A3sJKENQiIGKTbUPWLdT0FpNrkd1hN1nzg6eZuXfOuXMu9yoRQSkFgK+1kOAripR/0ElDuod77n7WOQbAWouXJn2tpVdpOlILhJcHF18m9+7VtUrFAEpECIyRXqXJ+caYRXh6f+NzOFRpXErttgavC8UA7XqDwBjXqnPQrjeWKpB1MopjVZp++B795M6/crkWponzMM3x5pGKXGRhrWWmhVXx7wJKZDKRwBip6tpSojDqM4pj5TZxFTFAVdcIQYDZMa4KVyCM+kuLslwvMEYeLyZbuLld5eM55PS2eB9ujsoJpwxMWs/twf14l8HaOvsnxT/fAZXxDluELvcLdNl62pYa7+oAAAAASUVORK5CYII=", "data:image/png;base64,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", "data:image/png;base64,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", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAKMGlDQ1BJQ0MgUHJvZmlsZQAAeJydlndUVNcWh8+9d3qhzTAUKUPvvQ0gvTep0kRhmBlgKAMOMzSxIaICEUVEBBVBgiIGjIYisSKKhYBgwR6QIKDEYBRRUXkzslZ05eW9l5ffH2d9a5+99z1n733WugCQvP25vHRYCoA0noAf4uVKj4yKpmP7AQzwAAPMAGCyMjMCQj3DgEg+Hm70TJET+CIIgDd3xCsAN428g+h08P9JmpXBF4jSBInYgs3JZIm4UMSp2YIMsX1GxNT4FDHDKDHzRQcUsbyYExfZ8LPPIjuLmZ3GY4tYfOYMdhpbzD0i3pol5IgY8RdxURaXky3iWyLWTBWmcUX8VhybxmFmAoAiie0CDitJxKYiJvHDQtxEvBQAHCnxK47/igWcHIH4Um7pGbl8bmKSgK7L0qOb2doy6N6c7FSOQGAUxGSlMPlsult6WgaTlwvA4p0/S0ZcW7qoyNZmttbWRubGZl8V6r9u/k2Je7tIr4I/9wyi9X2x/ZVfej0AjFlRbXZ8scXvBaBjMwDy97/YNA8CICnqW/vAV/ehieclSSDIsDMxyc7ONuZyWMbigv6h/+nwN/TV94zF6f4oD92dk8AUpgro4rqx0lPThXx6ZgaTxaEb/XmI/3HgX5/DMISTwOFzeKKIcNGUcXmJonbz2FwBN51H5/L+UxP/YdiftDjXIlEaPgFqrDGQGqAC5Nc+gKIQARJzQLQD/dE3f3w4EL+8CNWJxbn/LOjfs8Jl4iWTm/g5zi0kjM4S8rMW98TPEqABAUgCKlAAKkAD6AIjYA5sgD1wBh7AFwSCMBAFVgEWSAJpgA+yQT7YCIpACdgBdoNqUAsaQBNoASdABzgNLoDL4Dq4AW6DB2AEjIPnYAa8AfMQBGEhMkSBFCBVSAsygMwhBuQIeUD+UAgUBcVBiRAPEkL50CaoBCqHqqE6qAn6HjoFXYCuQoPQPWgUmoJ+h97DCEyCqbAyrA2bwAzYBfaDw+CVcCK8Gs6DC+HtcBVcDx+D2+EL8HX4NjwCP4dnEYAQERqihhghDMQNCUSikQSEj6xDipFKpB5pQbqQXuQmMoJMI+9QGBQFRUcZoexR3qjlKBZqNWodqhRVjTqCakf1oG6iRlEzqE9oMloJbYC2Q/ugI9GJ6Gx0EboS3YhuQ19C30aPo99gMBgaRgdjg/HGRGGSMWswpZj9mFbMecwgZgwzi8ViFbAGWAdsIJaJFWCLsHuxx7DnsEPYcexbHBGnijPHeeKicTxcAa4SdxR3FjeEm8DN46XwWng7fCCejc/Fl+Eb8F34Afw4fp4gTdAhOBDCCMmEjYQqQgvhEuEh4RWRSFQn2hKDiVziBmIV8TjxCnGU+I4kQ9InuZFiSELSdtJh0nnSPdIrMpmsTXYmR5MF5O3kJvJF8mPyWwmKhLGEjwRbYr1EjUS7xJDEC0m8pJaki+QqyTzJSsmTkgOS01J4KW0pNymm1DqpGqlTUsNSs9IUaTPpQOk06VLpo9JXpSdlsDLaMh4ybJlCmUMyF2XGKAhFg+JGYVE2URoolyjjVAxVh+pDTaaWUL+j9lNnZGVkLWXDZXNka2TPyI7QEJo2zYeWSiujnaDdob2XU5ZzkePIbZNrkRuSm5NfIu8sz5Evlm+Vvy3/XoGu4KGQorBToUPhkSJKUV8xWDFb8YDiJcXpJdQl9ktYS4qXnFhyXwlW0lcKUVqjdEipT2lWWUXZSzlDea/yReVpFZqKs0qySoXKWZUpVYqqoypXtUL1nOozuizdhZ5Kr6L30GfUlNS81YRqdWr9avPqOurL1QvUW9UfaRA0GBoJGhUa3RozmqqaAZr5ms2a97XwWgytJK09Wr1ac9o62hHaW7Q7tCd15HV8dPJ0mnUe6pJ1nXRX69br3tLD6DH0UvT2693Qh/Wt9JP0a/QHDGADawOuwX6DQUO0oa0hz7DecNiIZORilGXUbDRqTDP2Ny4w7jB+YaJpEm2y06TX5JOplWmqaYPpAzMZM1+zArMus9/N9c1Z5jXmtyzIFp4W6y06LV5aGlhyLA9Y3rWiWAVYbbHqtvpobWPNt26xnrLRtImz2WczzKAyghiljCu2aFtX2/W2p23f2VnbCexO2P1mb2SfYn/UfnKpzlLO0oalYw7qDkyHOocRR7pjnONBxxEnNSemU73TE2cNZ7Zzo/OEi55Lsssxlxeupq581zbXOTc7t7Vu590Rdy/3Yvd+DxmP5R7VHo891T0TPZs9Z7ysvNZ4nfdGe/t57/Qe9lH2Yfk0+cz42viu9e3xI/mF+lX7PfHX9+f7dwXAAb4BuwIeLtNaxlvWEQgCfQJ3BT4K0glaHfRjMCY4KLgm+GmIWUh+SG8oJTQ29GjomzDXsLKwB8t1lwuXd4dLhseEN4XPRbhHlEeMRJpEro28HqUYxY3qjMZGh0c3Rs+u8Fixe8V4jFVMUcydlTorc1ZeXaW4KnXVmVjJWGbsyTh0XETc0bgPzEBmPXM23id+X/wMy421h/Wc7cyuYE9xHDjlnIkEh4TyhMlEh8RdiVNJTkmVSdNcN24192Wyd3Jt8lxKYMrhlIXUiNTWNFxaXNopngwvhdeTrpKekz6YYZBRlDGy2m717tUzfD9+YyaUuTKzU0AV/Uz1CXWFm4WjWY5ZNVlvs8OzT+ZI5/By+nL1c7flTuR55n27BrWGtaY7Xy1/Y/7oWpe1deugdfHrutdrrC9cP77Ba8ORjYSNKRt/KjAtKC94vSliU1ehcuGGwrHNXpubiySK+EXDW+y31G5FbeVu7d9msW3vtk/F7OJrJaYllSUfSlml174x+6bqm4XtCdv7y6zLDuzA7ODtuLPTaeeRcunyvPKxXQG72ivoFcUVr3fH7r5aaVlZu4ewR7hnpMq/qnOv5t4dez9UJ1XfrnGtad2ntG/bvrn97P1DB5wPtNQq15bUvj/IPXi3zquuvV67vvIQ5lDWoacN4Q293zK+bWpUbCxp/HiYd3jkSMiRniabpqajSkfLmuFmYfPUsZhjN75z/66zxailrpXWWnIcHBcef/Z93Pd3Tvid6D7JONnyg9YP+9oobcXtUHtu+0xHUsdIZ1Tn4CnfU91d9l1tPxr/ePi02umaM7Jnys4SzhaeXTiXd272fMb56QuJF8a6Y7sfXIy8eKsnuKf/kt+lK5c9L1/sdek9d8XhyumrdldPXWNc67hufb29z6qv7Sern9r6rfvbB2wGOm/Y3ugaXDp4dshp6MJN95uXb/ncun572e3BO8vv3B2OGR65y747eS/13sv7WffnH2x4iH5Y/EjqUeVjpcf1P+v93DpiPXJm1H2070nokwdjrLHnv2T+8mG88Cn5aeWE6kTTpPnk6SnPqRvPVjwbf57xfH666FfpX/e90H3xw2/Ov/XNRM6Mv+S/XPi99JXCq8OvLV93zwbNPn6T9mZ+rvitwtsj7xjvet9HvJ+Yz/6A/VD1Ue9j1ye/Tw8X0hYW/gUDmPP8uaxzGQAAAQhJREFUeJxj/P//PwMDAwODqIwMhEEAvH7yhBGZzwLTfEbOEEVhHv8/rAaIysj8RzaEEdkFVrr6xDiC4djli3CXMDIxMTEISUoSrRndECZ0ibfvfqLQuMRgAMUAbApwWQA34O/fvzgVvX33E6/tGC4gB1BuADMzM8makKORSUhS8v/hAn2GY5cvEm2AurQGPOXCvXC4gLR0AAPwhHR3ZRgDAwMDg1fRJYKabj69wcDAAMkXTH///mV49/w5o3L4KgYGBgaGOaHsDHNC2XFq3tanxwCzjIEBmplgYNc/bwYdhptwg4jywv///xlgMSEkKfm/siYFr4b2ljkMDAwMDO+eP2f8+/cvAwDKNnOWUbdF+gAAAABJRU5ErkJggg=="], "playerLeft": ["data:image/png;base64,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", "data:image/png;base64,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", "data:image/png;base64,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", "data:image/png;base64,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"], "playerRight": ["data:image/png;base64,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", "data:image/png;base64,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", "data:image/png;base64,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", "data:image/png;base64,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"], "spiritDown": ["data:image/png;base64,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", "data:image/png;base64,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", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAKMGlDQ1BJQ0MgUHJvZmlsZQAAeJydlndUVNcWh8+9d3qhzTAUKUPvvQ0gvTep0kRhmBlgKAMOMzSxIaICEUVEBBVBgiIGjIYisSKKhYBgwR6QIKDEYBRRUXkzslZ05eW9l5ffH2d9a5+99z1n733WugCQvP25vHRYCoA0noAf4uVKj4yKpmP7AQzwAAPMAGCyMjMCQj3DgEg+Hm70TJET+CIIgDd3xCsAN428g+h08P9JmpXBF4jSBInYgs3JZIm4UMSp2YIMsX1GxNT4FDHDKDHzRQcUsbyYExfZ8LPPIjuLmZ3GY4tYfOYMdhpbzD0i3pol5IgY8RdxURaXky3iWyLWTBWmcUX8VhybxmFmAoAiie0CDitJxKYiJvHDQtxEvBQAHCnxK47/igWcHIH4Um7pGbl8bmKSgK7L0qOb2doy6N6c7FSOQGAUxGSlMPlsult6WgaTlwvA4p0/S0ZcW7qoyNZmttbWRubGZl8V6r9u/k2Je7tIr4I/9wyi9X2x/ZVfej0AjFlRbXZ8scXvBaBjMwDy97/YNA8CICnqW/vAV/ehieclSSDIsDMxyc7ONuZyWMbigv6h/+nwN/TV94zF6f4oD92dk8AUpgro4rqx0lPThXx6ZgaTxaEb/XmI/3HgX5/DMISTwOFzeKKIcNGUcXmJonbz2FwBN51H5/L+UxP/YdiftDjXIlEaPgFqrDGQGqAC5Nc+gKIQARJzQLQD/dE3f3w4EL+8CNWJxbn/LOjfs8Jl4iWTm/g5zi0kjM4S8rMW98TPEqABAUgCKlAAKkAD6AIjYA5sgD1wBh7AFwSCMBAFVgEWSAJpgA+yQT7YCIpACdgBdoNqUAsaQBNoASdABzgNLoDL4Dq4AW6DB2AEjIPnYAa8AfMQBGEhMkSBFCBVSAsygMwhBuQIeUD+UAgUBcVBiRAPEkL50CaoBCqHqqE6qAn6HjoFXYCuQoPQPWgUmoJ+h97DCEyCqbAyrA2bwAzYBfaDw+CVcCK8Gs6DC+HtcBVcDx+D2+EL8HX4NjwCP4dnEYAQERqihhghDMQNCUSikQSEj6xDipFKpB5pQbqQXuQmMoJMI+9QGBQFRUcZoexR3qjlKBZqNWodqhRVjTqCakf1oG6iRlEzqE9oMloJbYC2Q/ugI9GJ6Gx0EboS3YhuQ19C30aPo99gMBgaRgdjg/HGRGGSMWswpZj9mFbMecwgZgwzi8ViFbAGWAdsIJaJFWCLsHuxx7DnsEPYcexbHBGnijPHeeKicTxcAa4SdxR3FjeEm8DN46XwWng7fCCejc/Fl+Eb8F34Afw4fp4gTdAhOBDCCMmEjYQqQgvhEuEh4RWRSFQn2hKDiVziBmIV8TjxCnGU+I4kQ9InuZFiSELSdtJh0nnSPdIrMpmsTXYmR5MF5O3kJvJF8mPyWwmKhLGEjwRbYr1EjUS7xJDEC0m8pJaki+QqyTzJSsmTkgOS01J4KW0pNymm1DqpGqlTUsNSs9IUaTPpQOk06VLpo9JXpSdlsDLaMh4ybJlCmUMyF2XGKAhFg+JGYVE2URoolyjjVAxVh+pDTaaWUL+j9lNnZGVkLWXDZXNka2TPyI7QEJo2zYeWSiujnaDdob2XU5ZzkePIbZNrkRuSm5NfIu8sz5Evlm+Vvy3/XoGu4KGQorBToUPhkSJKUV8xWDFb8YDiJcXpJdQl9ktYS4qXnFhyXwlW0lcKUVqjdEipT2lWWUXZSzlDea/yReVpFZqKs0qySoXKWZUpVYqqoypXtUL1nOozuizdhZ5Kr6L30GfUlNS81YRqdWr9avPqOurL1QvUW9UfaRA0GBoJGhUa3RozmqqaAZr5ms2a97XwWgytJK09Wr1ac9o62hHaW7Q7tCd15HV8dPJ0mnUe6pJ1nXRX69br3tLD6DH0UvT2693Qh/Wt9JP0a/QHDGADawOuwX6DQUO0oa0hz7DecNiIZORilGXUbDRqTDP2Ny4w7jB+YaJpEm2y06TX5JOplWmqaYPpAzMZM1+zArMus9/N9c1Z5jXmtyzIFp4W6y06LV5aGlhyLA9Y3rWiWAVYbbHqtvpobWPNt26xnrLRtImz2WczzKAyghiljCu2aFtX2/W2p23f2VnbCexO2P1mb2SfYn/UfnKpzlLO0oalYw7qDkyHOocRR7pjnONBxxEnNSemU73TE2cNZ7Zzo/OEi55Lsssxlxeupq581zbXOTc7t7Vu590Rdy/3Yvd+DxmP5R7VHo891T0TPZs9Z7ysvNZ4nfdGe/t57/Qe9lH2Yfk0+cz42viu9e3xI/mF+lX7PfHX9+f7dwXAAb4BuwIeLtNaxlvWEQgCfQJ3BT4K0glaHfRjMCY4KLgm+GmIWUh+SG8oJTQ29GjomzDXsLKwB8t1lwuXd4dLhseEN4XPRbhHlEeMRJpEro28HqUYxY3qjMZGh0c3Rs+u8Fixe8V4jFVMUcydlTorc1ZeXaW4KnXVmVjJWGbsyTh0XETc0bgPzEBmPXM23id+X/wMy421h/Wc7cyuYE9xHDjlnIkEh4TyhMlEh8RdiVNJTkmVSdNcN24192Wyd3Jt8lxKYMrhlIXUiNTWNFxaXNopngwvhdeTrpKekz6YYZBRlDGy2m717tUzfD9+YyaUuTKzU0AV/Uz1CXWFm4WjWY5ZNVlvs8OzT+ZI5/By+nL1c7flTuR55n27BrWGtaY7Xy1/Y/7oWpe1deugdfHrutdrrC9cP77Ba8ORjYSNKRt/KjAtKC94vSliU1ehcuGGwrHNXpubiySK+EXDW+y31G5FbeVu7d9msW3vtk/F7OJrJaYllSUfSlml174x+6bqm4XtCdv7y6zLDuzA7ODtuLPTaeeRcunyvPKxXQG72ivoFcUVr3fH7r5aaVlZu4ewR7hnpMq/qnOv5t4dez9UJ1XfrnGtad2ntG/bvrn97P1DB5wPtNQq15bUvj/IPXi3zquuvV67vvIQ5lDWoacN4Q293zK+bWpUbCxp/HiYd3jkSMiRniabpqajSkfLmuFmYfPUsZhjN75z/66zxailrpXWWnIcHBcef/Z93Pd3Tvid6D7JONnyg9YP+9oobcXtUHtu+0xHUsdIZ1Tn4CnfU91d9l1tPxr/ePi02umaM7Jnys4SzhaeXTiXd272fMb56QuJF8a6Y7sfXIy8eKsnuKf/kt+lK5c9L1/sdek9d8XhyumrdldPXWNc67hufb29z6qv7Sern9r6rfvbB2wGOm/Y3ugaXDp4dshp6MJN95uXb/ncun572e3BO8vv3B2OGR65y747eS/13sv7WffnH2x4iH5Y/EjqUeVjpcf1P+v93DpiPXJm1H2070nokwdjrLHnv2T+8mG88Cn5aeWE6kTTpPnk6SnPqRvPVjwbf57xfH666FfpX/e90H3xw2/Ov/XNRM6Mv+S/XPi99JXCq8OvLV93zwbNPn6T9mZ+rvitwtsj7xjvet9HvJ+Yz/6A/VD1Ue9j1ye/Tw8X0hYW/gUDmPP8uaxzGQAAAPVJREFUeJylk70KwjAUhb9In0C6BSo4OhnISzgJrj6Lk+/jkwTq5ChYyFYcnIU6lJvGNC2CZ8nfveee3B9FhFLrTvat9yo9k0GRXrjKAGChS885kkWONYfrYUWpdRerAgiMpdadRCvsE4C3W4a94O2W2KYOX1Kps23qWSWxXeu9Uqnzvb7NEqzN5osk5MA2NdfDatYZ+lzEKkdVkChiDLC9PACy6n6uwhRGCp774yjS/TS8FXZCgatMkPo674DhK2uzCXfbyyMkEWDReq8kKa4yIUHiICv0iR6VUR5/6YXUGaJOFJLYMIUQxzORnbC03wVTE/kXPjczef2qxgRWAAAAAElFTkSuQmCC", "data:image/png;base64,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"], "spiritUp": ["data:image/png;base64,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", "data:image/png;base64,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", "data:image/png;base64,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", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAKMGlDQ1BJQ0MgUHJvZmlsZQAAeJydlndUVNcWh8+9d3qhzTAUKUPvvQ0gvTep0kRhmBlgKAMOMzSxIaICEUVEBBVBgiIGjIYisSKKhYBgwR6QIKDEYBRRUXkzslZ05eW9l5ffH2d9a5+99z1n733WugCQvP25vHRYCoA0noAf4uVKj4yKpmP7AQzwAAPMAGCyMjMCQj3DgEg+Hm70TJET+CIIgDd3xCsAN428g+h08P9JmpXBF4jSBInYgs3JZIm4UMSp2YIMsX1GxNT4FDHDKDHzRQcUsbyYExfZ8LPPIjuLmZ3GY4tYfOYMdhpbzD0i3pol5IgY8RdxURaXky3iWyLWTBWmcUX8VhybxmFmAoAiie0CDitJxKYiJvHDQtxEvBQAHCnxK47/igWcHIH4Um7pGbl8bmKSgK7L0qOb2doy6N6c7FSOQGAUxGSlMPlsult6WgaTlwvA4p0/S0ZcW7qoyNZmttbWRubGZl8V6r9u/k2Je7tIr4I/9wyi9X2x/ZVfej0AjFlRbXZ8scXvBaBjMwDy97/YNA8CICnqW/vAV/ehieclSSDIsDMxyc7ONuZyWMbigv6h/+nwN/TV94zF6f4oD92dk8AUpgro4rqx0lPThXx6ZgaTxaEb/XmI/3HgX5/DMISTwOFzeKKIcNGUcXmJonbz2FwBN51H5/L+UxP/YdiftDjXIlEaPgFqrDGQGqAC5Nc+gKIQARJzQLQD/dE3f3w4EL+8CNWJxbn/LOjfs8Jl4iWTm/g5zi0kjM4S8rMW98TPEqABAUgCKlAAKkAD6AIjYA5sgD1wBh7AFwSCMBAFVgEWSAJpgA+yQT7YCIpACdgBdoNqUAsaQBNoASdABzgNLoDL4Dq4AW6DB2AEjIPnYAa8AfMQBGEhMkSBFCBVSAsygMwhBuQIeUD+UAgUBcVBiRAPEkL50CaoBCqHqqE6qAn6HjoFXYCuQoPQPWgUmoJ+h97DCEyCqbAyrA2bwAzYBfaDw+CVcCK8Gs6DC+HtcBVcDx+D2+EL8HX4NjwCP4dnEYAQERqihhghDMQNCUSikQSEj6xDipFKpB5pQbqQXuQmMoJMI+9QGBQFRUcZoexR3qjlKBZqNWodqhRVjTqCakf1oG6iRlEzqE9oMloJbYC2Q/ugI9GJ6Gx0EboS3YhuQ19C30aPo99gMBgaRgdjg/HGRGGSMWswpZj9mFbMecwgZgwzi8ViFbAGWAdsIJaJFWCLsHuxx7DnsEPYcexbHBGnijPHeeKicTxcAa4SdxR3FjeEm8DN46XwWng7fCCejc/Fl+Eb8F34Afw4fp4gTdAhOBDCCMmEjYQqQgvhEuEh4RWRSFQn2hKDiVziBmIV8TjxCnGU+I4kQ9InuZFiSELSdtJh0nnSPdIrMpmsTXYmR5MF5O3kJvJF8mPyWwmKhLGEjwRbYr1EjUS7xJDEC0m8pJaki+QqyTzJSsmTkgOS01J4KW0pNymm1DqpGqlTUsNSs9IUaTPpQOk06VLpo9JXpSdlsDLaMh4ybJlCmUMyF2XGKAhFg+JGYVE2URoolyjjVAxVh+pDTaaWUL+j9lNnZGVkLWXDZXNka2TPyI7QEJo2zYeWSiujnaDdob2XU5ZzkePIbZNrkRuSm5NfIu8sz5Evlm+Vvy3/XoGu4KGQorBToUPhkSJKUV8xWDFb8YDiJcXpJdQl9ktYS4qXnFhyXwlW0lcKUVqjdEipT2lWWUXZSzlDea/yReVpFZqKs0qySoXKWZUpVYqqoypXtUL1nOozuizdhZ5Kr6L30GfUlNS81YRqdWr9avPqOurL1QvUW9UfaRA0GBoJGhUa3RozmqqaAZr5ms2a97XwWgytJK09Wr1ac9o62hHaW7Q7tCd15HV8dPJ0mnUe6pJ1nXRX69br3tLD6DH0UvT2693Qh/Wt9JP0a/QHDGADawOuwX6DQUO0oa0hz7DecNiIZORilGXUbDRqTDP2Ny4w7jB+YaJpEm2y06TX5JOplWmqaYPpAzMZM1+zArMus9/N9c1Z5jXmtyzIFp4W6y06LV5aGlhyLA9Y3rWiWAVYbbHqtvpobWPNt26xnrLRtImz2WczzKAyghiljCu2aFtX2/W2p23f2VnbCexO2P1mb2SfYn/UfnKpzlLO0oalYw7qDkyHOocRR7pjnONBxxEnNSemU73TE2cNZ7Zzo/OEi55Lsssxlxeupq581zbXOTc7t7Vu590Rdy/3Yvd+DxmP5R7VHo891T0TPZs9Z7ysvNZ4nfdGe/t57/Qe9lH2Yfk0+cz42viu9e3xI/mF+lX7PfHX9+f7dwXAAb4BuwIeLtNaxlvWEQgCfQJ3BT4K0glaHfRjMCY4KLgm+GmIWUh+SG8oJTQ29GjomzDXsLKwB8t1lwuXd4dLhseEN4XPRbhHlEeMRJpEro28HqUYxY3qjMZGh0c3Rs+u8Fixe8V4jFVMUcydlTorc1ZeXaW4KnXVmVjJWGbsyTh0XETc0bgPzEBmPXM23id+X/wMy421h/Wc7cyuYE9xHDjlnIkEh4TyhMlEh8RdiVNJTkmVSdNcN24192Wyd3Jt8lxKYMrhlIXUiNTWNFxaXNopngwvhdeTrpKekz6YYZBRlDGy2m717tUzfD9+YyaUuTKzU0AV/Uz1CXWFm4WjWY5ZNVlvs8OzT+ZI5/By+nL1c7flTuR55n27BrWGtaY7Xy1/Y/7oWpe1deugdfHrutdrrC9cP77Ba8ORjYSNKRt/KjAtKC94vSliU1ehcuGGwrHNXpubiySK+EXDW+y31G5FbeVu7d9msW3vtk/F7OJrJaYllSUfSlml174x+6bqm4XtCdv7y6zLDuzA7ODtuLPTaeeRcunyvPKxXQG72ivoFcUVr3fH7r5aaVlZu4ewR7hnpMq/qnOv5t4dez9UJ1XfrnGtad2ntG/bvrn97P1DB5wPtNQq15bUvj/IPXi3zquuvV67vvIQ5lDWoacN4Q293zK+bWpUbCxp/HiYd3jkSMiRniabpqajSkfLmuFmYfPUsZhjN75z/66zxailrpXWWnIcHBcef/Z93Pd3Tvid6D7JONnyg9YP+9oobcXtUHtu+0xHUsdIZ1Tn4CnfU91d9l1tPxr/ePi02umaM7Jnys4SzhaeXTiXd272fMb56QuJF8a6Y7sfXIy8eKsnuKf/kt+lK5c9L1/sdek9d8XhyumrdldPXWNc67hufb29z6qv7Sern9r6rfvbB2wGOm/Y3ugaXDp4dshp6MJN95uXb/ncun572e3BO8vv3B2OGR65y747eS/13sv7WffnH2x4iH5Y/EjqUeVjpcf1P+v93DpiPXJm1H2070nokwdjrLHnv2T+8mG88Cn5aeWE6kTTpPnk6SnPqRvPVjwbf57xfH666FfpX/e90H3xw2/Ov/XNRM6Mv+S/XPi99JXCq8OvLV93zwbNPn6T9mZ+rvitwtsj7xjvet9HvJ+Yz/6A/VD1Ue9j1ye/Tw8X0hYW/gUDmPP8uaxzGQAAANhJREFUeJylUzsKwzAMfQ6ZO4RuAQc6dorBl8hUyNqzdOp9svYSBmfqWGjAW8jQC7STUv/iNuRNsqT3bJknYCNYLLkvyzfFozHMztGZkMXIigsoLoJcDJndRI25nBxy31YAAMXF3OeMYN8gB704L4lQ32gMYz75oe9JgYM4OiLzCHLQoKem0LeV88rgE9ditcDuctsm8Lo2aYHpdF4kx2o5BYoL1J2G4kVwyxcF6u7pmCwbjWH0q4qLpA/koEMfUPEfM/lkwFsmsuiS70nYXqif22jD30QA+ABkjmZzbkwmmAAAAABJRU5ErkJggg=="], "spiritLeft": ["data:image/png;base64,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", "data:image/png;base64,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", "data:image/png;base64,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", "data:image/png;base64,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"], "spiritRight": ["data:image/png;base64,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", "data:image/png;base64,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", "data:image/png;base64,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", "data:image/png;base64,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"], "barrier": ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAADR0lEQVR4nLVXPWsbQRB9u2sImGAbERWHDhIRCBidcJHOqI9/QrqUqlIYUguiOpAu4br4X7hIKdy5MJJwGqMEJK4wiIsLgUHHppBnPTe3J53j5IEQ7M7Om6+dnVPWWjwW9TC0AHA9nSpjDLIsK+zNk0TJc1mWYcuniA5wRRxHL14ierqEAvAtzWw3aiIeTWCMyckZY1ALAnSjJmLA+nTmDACAbtQEAMSANcaoWhA470jmfHlrz9O8PKEWBLYehjl5CR4VDQAfouduMx5NnOJaEFgiqIehrYehJS+7UfPe2NEkR9jvtHLR5PrqYWj7nZZb1wDwafQLxhjMk0TNk0RxIyQZALzeeuJkCDL8/U4LtSCwUh8nB0QKeLjJA8ovrUsi3/neYIx+p4V+p4XeALlI9AZjAPdFqflhso6HmVCW06HacedlpMrAb0ShCLkyYJXfeZK4iNSCAAAUJ5fGShy2DzAEcDa8cPrpRmgqLn5AKjveD3Pr58tbe9g+AO6Ucvl4NAHt+XRRampBYI0xqxTIwiCQhyd3d517tIl8li4wSxelUaFb4WqAGzFUO46ceyPB96TnPD3roOdJoqgy/zW4I4A/0lq2xn6n5YrFh27UXLtPOBteVJLTvkVphEyDr+K5zNnwouDt0e6y3IDr6bSQBk7Stjd+8yvgaHdZIOfFqYFV4/nY2s4ZwXMXjybut8ko6X1vMAbXS+TUX9SzRsM7EMiQUkumyJCB0pDG3nZBV28wLlxX6oZbQD7cpOD0d9EoaUQVYgneugEgFwGpmIRlw+HpadubUnJfD+ERi0cTKK21G6HqYWgfaoTPAB+5TBXVk9I6fxP5Q8TJ2vbG/UsDgPsUzNJFoQtKrwH2HGdZhuP90D04NEBwr6pcw029n8jf7RnFn2NlrQWfZO8GyUIUJHg0yva5A0T++XKak9PAajw2xuDLm1com4QlysirPEJZlrmf5ovvv195C7GK8k3E3aiJkzQr9JxcBVYJ/WNAM0CpARKNve3KxVi1HiTcTMjn9Vm6yBH7Gg2BZN2ZdP2NoW8GGnK9EVhH+LegKMir6gxY9ylVBdLodSnhXKrs6/jr2zcP/mzm3sm8317+UABw+vPqoWr/L/4AKazwOoWOxwsAAAAASUVORK5CYII="], "shadow": ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAwAAAAHCAYAAAA8sqwkAAAAOUlEQVR4nGNkQAMi0tL/kflvnj5lROYzYlOEC7x5+pSRkVjFMMBEimLyNKB7Ch948/QpI4ZiQqEEABfEEsKYQ9lvAAAAAElFTkSuQmCC"]};
  for (const [kind, srcs] of Object.entries(pxSrc)) {
    px[kind] = srcs.map(src => { const i = new Image(); i.src = src; return i; });
  }
  function drawPx(kind, x, y, size, gx = 0, gy = 0, opacity = 1, scale = 1) {
    const imgs = px[kind];
    const img = imgs[Math.floor(hash2(gx, gy) * imgs.length) % imgs.length];
    if (!img.complete || !img.naturalWidth) return false;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = opacity * 0.55;
    const w = size * scale, h = size * scale;
    ctx.drawImage(img, x + (size - w) / 2, y + (size - h) / 2, w, h);
    ctx.restore();
    return true;
  }
  function drawGrass(x, y, size, gx, gy) {
    if (drawPx('grass', x, y, size, gx, gy)) return;
    ctx.fillStyle = '#2c5a38';
    ctx.fillRect(x, y, size, size);
    const u0 = size / 64;
    ellipse(x + (16 + hash2(gx, gy) * 32) * u0, y + (16 + hash2(gy, gx) * 32) * u0,
      20 * u0, 11 * u0, 'rgba(70,140,80,0.10)');
    if (hash2(gx * 3, gy * 5) > 0.55)
      ellipse(x + (14 + hash2(gy * 7, gx) * 36) * u0,
        y + (18 + hash2(gx, gy * 11) * 30) * u0,
        17 * u0, 9 * u0, 'rgba(8,26,14,0.22)');
    const u = size / 64;
    const blades = 3 + Math.floor(hash2(gx * 11, gy * 7) * 8);
    for (let i = 0; i < blades; i++) {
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
    if (drawPx('path', x, y, size, gx, gy)) return;
    const u = size / 64;
    ctx.fillStyle = '#b99a68';
    ctx.fillRect(x, y, size, size);
    ellipse(x + 32 * u, y + 32 * u, 30 * u, 25 * u, 'rgba(199,168,115,0.55)');
    const stones = [[24 + hash2(gx, gy) * 16, 20, 8, 5],
      [16 + hash2(gy, gx) * 10, 44, 7, 4.5],
      [42 + hash2(gx + 4, gy) * 10, 40, 7.5, 5]];
    for (const [sx, sy, rx, ry] of stones) {
      const jx = (hash2(gx + sx, gy) - 0.5) * 5, jy = (hash2(gy + sy, gx) - 0.5) * 4;
      ellipse(x + (sx + jx) * u, y + (sy + jy + 2) * u, rx * u, ry * u, 'rgba(0,0,0,0.18)');
      ellipse(x + (sx + jx) * u, y + (sy + jy) * u, rx * 0.8 * u, ry * 0.8 * u, '#a98f66');
      ellipse(x + (sx + jx - 4) * u, y + (sy + jy - 3) * u, rx * 0.45 * u, ry * 0.4 * u, '#cbb086');
    }
  }
  function drawBarrier(x, y, size, gx, gy) {
    if (drawPx('barrier', x, y, size, gx, gy, 1, 1)) return;
    ctx.fillStyle = '#14261a'; ctx.fillRect(x, y, size, size);
    const u = size / 64;
    // faint distant canopy silhouettes in the dark
    ellipse(x + (18 + hash2(gx, gy) * 28) * u, y + 26 * u, 17 * u, 14 * u, 'rgba(30,70,42,0.55)');
    ellipse(x + (14 + hash2(gy, gx) * 36) * u, y + 44 * u, 14 * u, 11 * u, 'rgba(24,58,36,0.5)');
  }
  function drawTree(x, y, size, gx, gy, opacity = 1) {
    const u = size / 64;
    if (drawPx('tree', x, y, size, gx, gy, opacity, 1)) return;
    const img = kenney.tree[Math.floor(hash2(gx, gy) * 4) % 4];
    if (img.complete && img.naturalWidth) {
      const sway = Math.sin(frameNow / 900 + gx * 1.7 + gy) * 0.012;
      ctx.globalAlpha = opacity;
      ellipse(x + 32 * u, y + 57 * u, 19 * u, 5.5 * u, 'rgba(0,0,0,0.28)');
      const h = size * 1.24, w = h * img.naturalWidth / img.naturalHeight;
      ctx.save();
      ctx.translate(x + size / 2, y + size * 0.94);
      ctx.rotate(sway);
      ctx.filter = 'saturate(0.72) brightness(0.92)';
      ctx.drawImage(img, -w / 2, -h, w, h);
      ctx.filter = 'none';
      ctx.restore();
      ctx.globalAlpha = 1;
      return;
    }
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
    if (drawPx('rock', x, y, size, gx, gy, opacity, 1)) return;
    const img = kenney.rock[Math.floor(hash2(gy, gx) * 4) % 4];
    if (img.complete && img.naturalWidth) {
      ctx.globalAlpha = opacity;
      ellipse(x + 32 * u, y + 56 * u, 21 * u, 5.5 * u, 'rgba(0,0,0,0.28)');
      const w = size * 1.06, h = w * img.naturalHeight / img.naturalWidth;
      ctx.filter = 'saturate(0.8) brightness(0.95)';
      ctx.drawImage(img, x + (size - w) / 2, y + size * 0.92 - h, w, h);
      ctx.filter = 'none';
      ctx.globalAlpha = 1;
      return;
    }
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
  function drawSpirit(x, y, size, opacity = 1, faceFrom) {
    {
      // Spirits always look toward the player, wherever they
      // stand relative to them.
      const dx = faceFrom ? faceFrom.x - x / TILE : 0;
      const dy = faceFrom ? faceFrom.y - y / TILE : 1;
      const sdir = Math.abs(dx) > Math.abs(dy)
        ? (dx > 0 ? 'Right' : 'Left')
        : (dy > 0 ? 'Down' : 'Up');
      const simg = px['spirit' + sdir][Math.floor(frameNow / 220) % 4];
      if (simg.complete && simg.naturalWidth) {
      const u = size / 64;
      const float = Math.sin(frameNow / 380 + x * 0.7) * 3 * u;
      ctx.save();
      ctx.globalAlpha = opacity;
      ctx.imageSmoothingEnabled = false;
      ctx.filter = 'brightness(1.1) contrast(1.15) saturate(1.2)';
      const sw = size * 0.82;
      ctx.drawImage(simg, x + (size - sw) / 2, y + (size - sw) / 2 + float, sw, sw);
      ctx.restore();
      return;
      }
    }
    drawSpiritFallback(x, y, size, opacity);
  }
  function drawSpiritFallback(x, y, size, opacity = 1) {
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
    aura.addColorStop(1, 'rgba(255,90,40,0)');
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
  function drawPlayer(x, y, size, forceDir) {
    const u = size / 64;
    {
      const dir = forceDir || (Math.abs(Math.cos(lookAngle)) > Math.abs(Math.sin(lookAngle))
        ? (Math.cos(lookAngle) > 0 ? 'Right' : 'Left')
        : (Math.sin(lookAngle) > 0 ? 'Down' : 'Up'));
      const frames = px['player' + dir];
      const moving = !!player.anim;
      const frame = moving ? Math.floor(frameNow / 140) % 4 : 0;
      const img = frames[frame];
      if (img.complete && img.naturalWidth) {
        const bob = moving ? Math.abs(Math.sin(frameNow / 70)) * -2 * u : 0;
        ctx.save(); ctx.imageSmoothingEnabled = false;
        const w = size * 0.68;
        ctx.drawImage(img, x + (size - w) / 2, y + (size - w) / 2 + bob, w, w);
        ctx.restore();
        return;
      }
    }
    const moving = !!player.anim;
    const bob = moving
      ? Math.abs(Math.sin(frameNow / 70)) * -4 * u
      : Math.sin(frameNow / 650) * 1.4 * u;
    const lean = (moving ? Math.sin(frameNow / 70) * 0.06 : 0) + Math.cos(lookAngle) * 0.07;
    const lookX = Math.cos(lookAngle) * 4.6 * u;
    const lookY = Math.sin(lookAngle) * 2.6 * u;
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
    const profile = Math.abs(Math.cos(lookAngle));
    ellipse(x + 32 * u + lookX, y + 25 * u + bob + lookY, (10.5 - profile * 3.2) * u, 9.5 * u, '#ffd9b3');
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
    // arm reaching toward the look direction, lantern in hand
    const lx = x + (32 + Math.cos(lookAngle) * 19) * u;
    const ly = y + (40 + Math.sin(lookAngle) * 7) * u + bob;
    ctx.strokeStyle = '#b63a1f'; ctx.lineWidth = 6 * u; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x + 32 * u, y + 38 * u + bob);
    ctx.lineTo(lx, ly);
    ctx.stroke();
    ellipse(lx, ly, 3.4 * u, 3.4 * u, '#ffd9b3');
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
    const pulse = 0.5 + Math.sin(frameNow / 480) * 0.5;
    const cx = x + size / 2, cy = y + size / 2;
    const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, size * 0.62);
    glow.addColorStop(0, `rgba(170,255,210,${0.34 + pulse * 0.18})`);
    glow.addColorStop(1, 'rgba(170,255,210,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(cx, cy, size * 0.62, 0, Math.PI * 2); ctx.fill();
    const eimg = px.exit[Math.floor(frameNow / 240) % px.exit.length];
    if (eimg.complete && eimg.naturalWidth) {
      ctx.save(); ctx.imageSmoothingEnabled = false;
      ctx.drawImage(eimg, x, y, size, size);
      ctx.restore();
    }
  }
  function drawShadow(x, y, size, scale = 1, opacity = 1) {
    const img = px.shadow[0];
    if (!img.complete || !img.naturalWidth) return;
    const w = size * 0.62 * scale, h = w * 7 / 12;
    ctx.save(); ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = opacity;
    ctx.drawImage(img, x + (size - w) / 2, y + size * 0.80 - h / 2, w, h);
    ctx.restore();
  }
  function drawSprite(kind, frame, x, y, size, opacity = 1, faceFrom) {
    if (['tree', 'rock', 'empty', 'spirit'].includes(kind))
      drawShadow(x, y, size, kind === 'spirit' ? 0.8 : 1.05, opacity);
    const gx = Math.round(x / TILE), gy = Math.round(y / TILE);
    if (kind === 'grass') drawGrass(x, y, size, gx, gy);
    else if (kind === 'path') drawPath(x, y, size, gx, gy);
    else if (kind === 'empty') drawBarrier(x, y, size, gx, gy);
    else if (kind === 'tree') drawTree(x, y, size, gx, gy, opacity);
    else if (kind === 'rock') drawRock(x, y, size, gx, gy, opacity);
    else if (kind === 'spirit') drawSpirit(x, y, size, opacity, faceFrom);
    else if (kind === 'player') drawPlayer(x, y, size);
  }

  function drawText(lines, y, size, colour, lineHeight = 1.5) {
    ctx.fillStyle = colour;
    ctx.font = `${size}px monospace`;
    ctx.textAlign = 'center';
    lines.forEach((line, i) => ctx.fillText(line, VIEW / 2, y + i * size * lineHeight));
  }

  function drawIntro() {
    // Forest backdrop behind the menu panel.
    for (let gy = 0; gy < GRID; gy++)
      for (let gx = 0; gx < GRID; gx++)
        drawGrass(gx * TILE, gy * TILE, TILE, gx, gy);
    drawSprite('player', 0, TILE * 0.35, VIEW - TILE * 1.05, TILE);
    drawSpirit(VIEW - TILE * 1.35, VIEW - TILE * 1.05, TILE, 0.92);
    ctx.fillStyle = 'rgba(3,10,5,0.45)';
    ctx.fillRect(0, 0, VIEW, VIEW);
  }

  function drawExit() {
    ctx.fillStyle = '#e8f5e0';
    ctx.fillRect(0, 0, VIEW, VIEW);
    drawText(['✨ CONGRATS ✨'], 120, 24, '#000', 1.6);
    drawSprite('player', 0, 116, 372, 24);
    drawSprite('tree', 0, 201, 372, 24);
    drawSprite('rock', 0, 287, 372, 24);
    drawSprite('spirit', 0, 372, 372, 24);
  }

  function drawLevel() {
    const rp = replayState(frameNow);
    const px = rp ? rp.x : player.rx, py = rp ? rp.y : player.ry;
    const pTileX = rp ? Math.round(rp.x) : player.x;
    const pTileY = rp ? Math.round(rp.y) : player.y;
    const spiritList = rp ? rp.spirits : spirits;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, VIEW, VIEW);
    // Grass under real tiles; path replaces it; objects on top.
    // Barrier and absent/outside tiles render as nothing at all.
    const present = new Set();
    for (const t of ground) if (t.kind !== 'empty') present.add(t.y * GRID + t.x);
    for (const o of obstacles) present.add(o.y * GRID + o.x);
    for (const sp of spiritList) present.add(sp.y * GRID + sp.x);
    present.add(pTileY * GRID + pTileX);
    present.add(exitTile.y * GRID + exitTile.x);
    for (let gy = 0; gy < GRID; gy++)
      for (let gx = 0; gx < GRID; gx++)
        if (present.has(gy * GRID + gx))
          drawGrass(gx * TILE, gy * TILE, TILE, gx, gy);
    for (const t of ground)
      if (t.kind === 'path') drawPath(t.x * TILE, t.y * TILE, TILE, t.x, t.y);

    // Obstacles are cone-only during play; once the level ends
    // (revealed / View escape) every obstacle shows, so the
    // level's full shape reads without affecting gameplay.
    for (const o of obstacles) {
      const op = screen === 'revealed' ? 1 : o.opacity;
      if (op > 0) drawSprite(o.kind, 0, o.x * TILE, o.y * TILE, TILE, op);
    }
    for (const s of spiritList) {
      if (!rp && s.opacity <= 0 && screen !== 'revealed') continue;
      // True form once revealed — but in the replay, a spirit
      // inside the cone shows its disguise, as it did in play;
      // only spirits outside the light show their real form.
      // The spirit that caught you shares your tile and always
      // shows its true form, never a tree standing on you.
      const kind = screen === 'revealed' &&
          !(rp && inCone(rp.x, rp.y, rp.look, s.x, s.y) &&
            !(s.x === pTileX && s.y === pTileY))
        ? 'spirit' : s.kind;
      drawSprite(kind, 0, (s.rx ?? s.x) * TILE, (s.ry ?? s.y) * TILE, TILE,
        screen === 'revealed' ? 1 : s.opacity, { x: px, y: py });
    }
    drawExitPortal(exitTile.x * TILE, exitTile.y * TILE, TILE);
    if (screen === 'revealed') {
      // Level over: no darkness, the whole forest shows. During
      // the replay the cone still shows where the player looked.
      if (rp) {
        const cx = (px + 0.5) * TILE, cy = (py + 0.5) * TILE;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, 3.5 * TILE,
          rp.look - DRAWN_CONE_HALF_ANGLE, rp.look + DRAWN_CONE_HALF_ANGLE);
        ctx.closePath();
        const g = ctx.createRadialGradient(cx, cy, TILE * 0.4, cx, cy, 3.5 * TILE);
        g.addColorStop(0, 'rgba(255, 240, 180, 0.42)');
        g.addColorStop(1, 'rgba(255, 240, 180, 0.06)');
        ctx.fillStyle = g;
        ctx.fill();
      }
      ctx.save();
      ctx.translate((px + 0.5) * TILE, (py + 0.5) * TILE);
      ctx.scale(1.18, 1.18);
      ctx.translate(-TILE / 2, -TILE / 2);
      drawShadow(0, 0, TILE, 0.72);
      drawPlayer(0, 0, TILE);
      ctx.restore();
      // A spirit that caught you shares your tile and would be
      // hidden behind you: draw it over you, in true form, so
      // the reveal and the replay show what got you.
      for (const s of spiritList) {
        if (s.x === pTileX && s.y === pTileY)
          drawSprite('spirit', 0, s.x * TILE, s.y * TILE, TILE, 1,
            { x: px, y: py });
      }
      if (rp) {
        const label = `Replay · move ${rp.move}/${replay.length - 1}`;
        ctx.font = 'bold 17px monospace';
        ctx.fillStyle = 'rgba(5, 14, 4, 0.72)';
        ctx.fillRect(8, 8, ctx.measureText(label).width + 16, 30);
        ctx.fillStyle = '#ffe9a8';
        ctx.fillText(label, 16, 29);
      }
      return;
    }
    // Vision cone, faintly lit.
    const cx = (px + 0.5) * TILE, cy = (py + 0.5) * TILE;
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
    // darkness outside the cone, so unseen things fade into night
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, VIEW, VIEW);
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, 3.6 * TILE,
      lookAngle + DRAWN_CONE_HALF_ANGLE, lookAngle - DRAWN_CONE_HALF_ANGLE, true);
    ctx.closePath();
    ctx.clip('evenodd');
    const dark = ctx.createRadialGradient(cx, cy, TILE * 0.8, cx, cy, TILE * 5);
    dark.addColorStop(0, 'rgba(3,10,5,0.18)');
    dark.addColorStop(1, 'rgba(3,10,5,0.52)');
    ctx.fillStyle = dark;
    ctx.fillRect(0, 0, VIEW, VIEW);
    ctx.restore();
    // Player above the cone and darkness.
    ctx.save();
    ctx.translate((px + 0.5) * TILE, (py + 0.5) * TILE);
    ctx.scale(1.18, 1.18);
    ctx.translate(-TILE / 2, -TILE / 2);
    drawShadow(0, 0, TILE, 0.72);
    drawPlayer(0, 0, TILE);
    ctx.restore();
  }

  function frame(now) {
    frameNow = now;
    update(now);
    if (screen === 'editor') drawEditor();
    else if (screen === 'menu') drawIntro();
    else if (screen === 'exit') drawExit();
    else drawLevel();
    const needle = document.getElementById('look-needle');
    if (needle) needle.style.transform = `rotate(${lookAngle}rad)`;
    requestAnimationFrame(frame);
  }
  routing = true; // initial panel must not overwrite a deep link
  showPanel('menu');
  routing = false;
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
    W: [0, -1], S: [0, 1], A: [-1, 0], D: [1, 0],
  };

  // ---------- keyboard / D-pad navigation ----------
  // Every screen is navigable without a pointer: arrows/WASD (or
  // the on-screen D-pad) move focus spatially, Tab cycles, Enter
  // or Space (or tapping the look pad) confirms, Escape goes
  // back. Focus moves, confirms and dead ends each have a cue:
  // soft click, click, blocked thud. In play, arrows move the
  // player until Tab puts focus on the HUD; Q/E turn the look.
  const isVisible = (el) =>
    !el.hidden && !el.disabled && el.getClientRects().length > 0;
  function focusables() {
    const els = [...document.querySelectorAll(
      '.panel button, .panel .achievement, #hud button, #editor-bar button')];
    return els.filter(el => isVisible(el) &&
      !(screen === 'paused' && el.closest('#hud')));
  }
  function focusEl(el) {
    if (!el) return false;
    el.focus({ preventScroll: true });
    if (el.classList.contains('achievement'))
      el.scrollIntoView({ block: 'nearest' });
    return document.activeElement === el;
  }
  function focusPrimary(panelName) {
    if (screen === 'playing') {
      if (document.activeElement?.tagName === 'BUTTON')
        document.activeElement.blur();
      return;
    }
    if (screen === 'editor') { focusEl(canvas); return; }
    const pool = focusables();
    const primary = pool.find(el => el.classList.contains('primary')) ||
      pool.find(el => el.id === 'btn-pause') || pool[0];
    focusEl(primary);
  }
  function navigateFocus(dx, dy) {
    const pool = focusables();
    if (!pool.length) { playSound('blocked', 0.18); return; }
    const cur = pool.includes(document.activeElement)
      ? document.activeElement : null;
    if (!cur) {
      if (focusEl(pool.find(el => el.classList.contains('primary')) || pool[0]))
        playSound('click', 0.15);
      return;
    }
    // Spatial in every direction: menus are columns, the
    // levels screen and editor tools are grids.
    const r = cur.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let best = null, bestScore = Infinity;
    for (const el of pool) {
      if (el === cur) continue;
      const b = el.getBoundingClientRect();
      const ex = b.left + b.width / 2 - cx, ey = b.top + b.height / 2 - cy;
      const along = ex * dx + ey * dy;
      if (along <= 4) continue;
      const across = Math.abs(ex * dy - ey * dx);
      const score = along + across * 2.5;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (best && focusEl(best)) playSound('click', 0.15);
    else playSound('blocked', 0.18); // dead end in that direction
  }
  function cycleFocus(backwards) {
    const pool = focusables();
    if (screen === 'editor') pool.unshift(canvas);
    if (!pool.length) return;
    const i = pool.indexOf(document.activeElement);
    if (screen === 'playing' && i >= 0 &&
        (backwards ? i === 0 : i === pool.length - 1)) {
      document.activeElement.blur(); // Tab past the HUD returns to the game
      playSound('click', 0.15);
      return;
    }
    const next = pool[(i + (backwards ? -1 : 1) + pool.length) % pool.length];
    if (focusEl(next)) playSound('click', 0.15);
  }
  function moveEditorCursor(dx, dy) {
    const x = Math.min(GRID - 1, Math.max(0, editorCursor % GRID + dx));
    const y = Math.min(GRID - 1,
      Math.max(0, Math.floor(editorCursor / GRID) + dy));
    const next = y * GRID + x;
    if (next === editorCursor) { playSound('blocked', 0.18); return; }
    editorCursor = next;
    playSound('click', 0.12);
  }
  function confirmFocused() {
    if (screen === 'editor' &&
        !document.activeElement?.closest?.('#editor-bar')) {
      strokeTiles = new Set();
      paintTile(editorCursor, true);
      syncEditorUrl();
      playSound('click', 0.25);
      return;
    }
    const el = document.activeElement;
    if (el && el.tagName === 'BUTTON' && isVisible(el)) { el.click(); return; }
    const pool = focusables();
    const primary = pool.find(b => b.classList.contains('primary')) || pool[0];
    if (primary && primary.tagName === 'BUTTON') primary.click();
    else playSound('blocked', 0.18);
  }
  function goBack() {
    if (screen === 'playing') pauseGame();
    else if (screen === 'paused') resumeGame();
    else if (!panels.howto.hidden) { navBack(howtoReturn); playSound('click', 0.15); }
    else if (!panels.levels.hidden) { navBack('menu'); playSound('click', 0.15); }
    else if (!panels.achievements.hidden) { navBack('menu'); playSound('click', 0.15); }
    else if (screen === 'editor') { navBack('levels'); playSound('click', 0.15); }
    else if (viewing) exitView();
    else playSound('blocked', 0.18);
  }
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') { e.preventDefault(); cycleFocus(e.shiftKey); return; }
    if (e.key === 'Escape' || ((e.key === 'p' || e.key === 'P') &&
        (screen === 'playing' || screen === 'paused'))) {
      e.preventDefault(); goBack(); return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (screen === 'playing' &&
          document.activeElement?.tagName !== 'BUTTON') return;
      confirmFocused();
      return;
    }
    if ((e.key === 'q' || e.key === 'Q' || e.key === 'e' || e.key === 'E' ||
         e.key === ',' || e.key === '.') && screen === 'playing') {
      const dir = (e.key === 'q' || e.key === 'Q' || e.key === ',') ? -1 : 1;
      lookAngle += dir * Math.PI / 12; // 15 degrees a press
      lookPoint = null;
      playSound('click', 0.1);
      return;
    }
    const move = KEYS[e.key];
    if (!move) return;
    e.preventDefault();
    const onButton = document.activeElement?.tagName === 'BUTTON' ||
      document.activeElement?.id === 'look-pad';
    if (screen === 'playing' && !onButton) tryMove(move[0], move[1]);
    else if (screen === 'editor' && !onButton) moveEditorCursor(move[0], move[1]);
    else navigateFocus(move[0], move[1]);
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
  // Random level in the editor's own model: carve a winding path
  // from a left-edge start to a right-edge exit, scatter trees and
  // rocks off the path, hide spirits in the surroundings.
  function generateRandomLevel(rand = Math.random) {
    const G = GRID, codes = new Array(G * G).fill(0); // grass
    const startY = Math.floor(rand() * G);
    let x = 0, y = startY;
    const path = new Set([y * G]);
    while (x < G - 1) {
      const r = rand();
      if (r < 0.55) x++;
      else if (r < 0.775 && y > 0) y--;
      else if (y < G - 1) y++;
      else x++;
      path.add(y * G + x);
    }
    const exit = y * G + x, start = startY * G;
    for (const i of path) codes[i] = 1; // path
    for (let i = 0; i < G * G; i++) {
      if (path.has(i)) continue;
      const r = rand();
      if (r < 0.34) codes[i] = 2;       // tree
      else if (r < 0.46) codes[i] = 3;  // rock
    }
    // Spirits on walkable ground near (not on) the path.
    const spots = [];
    for (let i = 0; i < G * G; i++) {
      if (codes[i] > 1 || i === start || i === exit) continue;
      const px = i % G, py = Math.floor(i / G);
      const nearPath = [...path].some(j =>
        Math.abs(j % G - px) + Math.abs(Math.floor(j / G) - py) <= 2);
      if (nearPath && Math.abs(px) + Math.abs(py - startY) > 2) spots.push(i);
    }
    const spirits = [];
    while (spirits.length < 3 && spots.length) {
      spirits.push(spots.splice(Math.floor(rand() * spots.length), 1)[0]);
    }
    return { codes, start, exit, spirits };
  }
  function loadCustom(level, opts = {}) {
    customCodes = level;
    levelSource = opts.source || 'custom';
    if (levelSource === 'custom') {
      // A shared link to today's daily is still today's daily.
      const d = new Date();
      let seed = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
      const rand = () => {
        seed |= 0; seed = seed + 0x6D2B79F5 | 0;
        let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
      };
      if (encodeLevel(generateRandomLevel(rand)) === encodeLevel(level)) {
        levelSource = 'daily'; dailyDate = d;
      }
    }
    levelKey = `custom:${encodeLevel(level)}`;
    loadLevelData(levelToTiles(level), opts);
    syncUrlToLevel();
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
  function syncEditorUrl(push = false) {
    const code = encodeLevel(editor);
    if (push) pushHash(`#editor=${code}`);
    else history.replaceState(null, '', `${location.pathname}#editor=${code}`);
    // Last edited level survives reloads.
    try { localStorage.setItem('evil-forest-editor', code); } catch {}
  }
  function openEditor() {
    const urlHasLevel = /#(?:level|editor)=/.test(location.hash);
    if (customCodes && urlHasLevel) editor = cloneEditor(customCodes);
    else if (!urlHasLevel) {
      const saved = decodeLevel(localStorage.getItem('evil-forest-editor') || '');
      editor = saved ? cloneEditor(saved) : (editor || blankEditor());
    } else if (!editor) editor = blankEditor();
    screen = 'editor';
    syncEditorUrl(true);
    editorStatus.textContent = 'Paint the forest, place start, exit and spirits, then test or share.';
    showPanel(null);
  }
  on('btn-editor', openEditor);
  on('btn-editor-back', () => navBack('levels'));
  on('btn-editor-clear', () => { editor = blankEditor(); syncEditorUrl(); });
  on('btn-pause-editor', openEditor);
  on('btn-complete-editor', openEditor);
  on('btn-lose-editor', openEditor);
  on('btn-editor-test', () => {
    if (!exitReachable(editor)) {
      editorStatus.textContent = 'The exit is not reachable from the start.';
      return;
    }
    loadCustom(cloneEditor(editor), { fresh: true, source: 'editor' });
  });
  on('btn-editor-share', () => {
    if (!exitReachable(editor)) {
      editorStatus.textContent = 'The exit is not reachable from the start.';
      return;
    }
    copyShare(editor, editorStatus);
  });
  on('btn-share-complete', () => copyShare(customCodes, null));
  // Any level can be encoded and shared, campaign included.
  function currentLevelModel() {
    if (customCodes) return customCodes;
    // Campaign levels are not all a full 8x8: tiles may sit outside
    // the grid (border scenery) and some grid tiles may be absent.
    // Encode into the 8x8 model with barriers where a tile is absent
    // and border tiles dropped, so every level round-trips.
    const codes = new Array(GRID * GRID).fill(BASE_CODES.indexOf('empty'));
    let start = 0, exit = GRID * GRID - 1;
    const spirits = [];
    for (const t of LEVELS[levelIndex].tiles) {
      if (t.x < 0 || t.y < 0 || t.x >= GRID || t.y >= GRID) continue;
      const i = t.y * GRID + t.x;
      if (t.spirit) { codes[i] = 0; spirits.push(i); continue; }
      if (t.player) { start = i; continue; }
      codes[i] = Math.max(0, BASE_CODES.indexOf(t.kind));
      if (t.exit) exit = i;
    }
    if (codes[start] > 1) codes[start] = 0; // start sits on walkable ground
    return { codes, start, exit, spirits };
  }
  document.querySelectorAll('button').forEach(b =>
    b.addEventListener('click', () => playSound('click', 0.25)));
  // Ambient wind + rain loops, started on first interaction.
  let ambient = null;
  function startAmbient() {
    if (ambient || muted || typeof SOUND_SRC === 'undefined') return;
    ambient = [['wind', 0.45], ['rain', 0.30]].map(([name, vol]) => {
      const a = new Audio(SOUND_SRC[name]);
      a.loop = true; a.volume = vol; a.play().catch(() => {});
      return a;
    });
  }
  addEventListener('pointerdown', startAmbient);
  addEventListener('click', startAmbient);
  addEventListener('keydown', startAmbient);
  on('btn-mute', () => {
    muted = !muted;
    localStorage.setItem('evil-forest-muted', muted ? '1' : '0');
    document.getElementById('btn-mute').textContent = muted ? '\u{1F507}' : '\u{1F50A}';
    if (muted && ambient) { ambient.forEach(a => a.pause()); ambient = null; }
    else if (!muted) startAmbient();
  });
  if (muted) document.getElementById('btn-mute').textContent = '\u{1F507}';
  on('btn-share', async () => {
    const btn = document.getElementById('btn-share');
    await copyShare(currentLevelModel(), null);
    const old = btn.textContent;
    btn.textContent = '\u2713';
    setTimeout(() => { btn.textContent = old; }, 1500);
  });
  let painting = false;
  let editorCursor = 0; // keyboard/D-pad cursor tile in the editor
  let strokeTiles = new Set();
  const markerAt = (i) => i === editor.start || i === editor.exit ||
    editor.spirits.includes(i);
  function paintAt(e, isDown) {
    const r = canvas.getBoundingClientRect();
    const x = Math.floor((e.clientX - r.left) / r.width * GRID);
    const y = Math.floor((e.clientY - r.top) / r.height * GRID);
    if (x < 0 || y < 0 || x >= GRID || y >= GRID) return;
    paintTile(y * GRID + x, isDown);
  }
  function paintTile(i, isDown) {
    if (strokeTiles.has(i)) return; // one action per tile per stroke
    strokeTiles.add(i);
    if (editorTool === 'player' || editorTool === 'exit' ||
        editorTool === 'spirit') {
      if (editorTool === 'spirit' && editor.spirits.includes(i)) {
        if (isDown) editor.spirits = editor.spirits.filter(j => j !== i);
        return;
      }
      // Same-space replacement: a marker replaces a spirit, and
      // sits on grass where it replaces an unwalkable base tile.
      if (editor.spirits.includes(i))
        editor.spirits = editor.spirits.filter(j => j !== i);
      else if (editorTool === 'spirit' && (i === editor.start || i === editor.exit)) {
        // Spirit takes the tile; start/exit moves to nearest free ground.
        const key = i === editor.start ? 'start' : 'exit';
        const free = editor.codes.findIndex((c, j) =>
          c <= 1 && !markerAt(j));
        if (free < 0) { editorStatus.textContent = 'No free ground.'; return; }
        editor[key] = free;
      }
      if (editor.codes[i] > 1) editor.codes[i] = BASE_CODES.indexOf('grass');
      if (editorTool === 'spirit') editor.spirits.push(i);
      else editor[editorTool === 'player' ? 'start' : 'exit'] = i;
      return;
    }
    // Base tile replaces a spirit occupying the same space; under
    // start/exit it must stay grass or path.
    if (editor.spirits.includes(i) && !['grass', 'path'].includes(editorTool))
      editor.spirits = editor.spirits.filter(j => j !== i);
    if ((i === editor.start || i === editor.exit) &&
        !['grass', 'path'].includes(editorTool)) {
      editorStatus.textContent = 'Markers need grass or path underneath.';
      return;
    }
    // Clicking a tile with its own item selected removes it (to grass).
    editor.codes[i] = editor.codes[i] === BASE_CODES.indexOf(editorTool)
      && editorTool !== 'grass'
      ? BASE_CODES.indexOf('grass')
      : BASE_CODES.indexOf(editorTool);
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (screen !== 'editor') return;
    painting = true; strokeTiles = new Set(); paintAt(e, true); syncEditorUrl();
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
      if (BASE_CODES[c] !== 'empty')
        drawGrass(x, y, TILE, i % GRID, Math.floor(i / GRID));
      if (BASE_CODES[c] !== 'grass')
        drawSprite(BASE_CODES[c], 0, x, y, TILE);
      ctx.strokeStyle = 'rgba(255,255,255,0.15)';
      ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
    });
    for (const i of editor.spirits)
      drawSprite('spirit', 0, (i % GRID) * TILE,
        Math.floor(i / GRID) * TILE, TILE);
    drawShadow((editor.start % GRID) * TILE, Math.floor(editor.start / GRID) * TILE, TILE, 0.72);
    drawPlayer((editor.start % GRID) * TILE,
      Math.floor(editor.start / GRID) * TILE, TILE, 'Down');
    drawExitPortal((editor.exit % GRID) * TILE,
      Math.floor(editor.exit / GRID) * TILE, TILE);
    // Keyboard/D-pad cursor.
    ctx.strokeStyle = '#ffe9a8'; ctx.lineWidth = 3;
    ctx.strokeRect((editorCursor % GRID) * TILE + 2,
      Math.floor(editorCursor / GRID) * TILE + 2, TILE - 4, TILE - 4);
    ctx.lineWidth = 1;
  }
  // Editor state lives in the URL so a refresh loses nothing.
  // The hash is the navigation stack: Back returns to wherever
  // you came from (editor -> levels, howto -> pause, ...).
  function loadFromHash() {
    routing = true;
    try {
      const editing = location.hash.match(/#editor=([A-Za-z0-9_-]+)/);
      if (editing) {
        const level = decodeLevel(editing[1]);
        if (level) { editor = cloneEditor(level); openEditor(); }
        return;
      }
      const shared = location.hash.match(/#level=([A-Za-z0-9_-]+)/);
      if (shared) {
        // Back to the level already loaded (e.g. from the
        // editor): resume it, do not restart or recount it.
        if (screen === 'editor' &&
            encodeLevel(currentLevelModel()) === shared[1]) {
          screen = 'paused'; showPanel('pause');
          return;
        }
        const level = decodeLevel(shared[1]);
        if (level) { editor = cloneEditor(level); loadCustom(level); }
        return;
      }
      const panel = location.hash.replace('#', '');
      if (['menu', 'levels', 'achievements'].includes(panel)) {
        screen = 'menu';
        if (panel === 'achievements') refreshAchievements();
        showPanel(panel);
      } else if (panel === 'howto') {
        showPanel('howto');
      } else if (!location.hash) {
        screen = 'menu'; showPanel('menu');
      }
    } finally { routing = false; }
  }
  backfillAchievements();
  loadFromHash();
  // Editing/pasting a new level in the URL reloads it in place.
  // (Editor painting uses replaceState, which does not fire this.)
  addEventListener('hashchange', loadFromHash);

  let repeatTimer = null;
  for (const btn of document.querySelectorAll('[data-move]')) {
    const [dx, dy] = btn.dataset.move.split(',').map(Number);
    let lastStep = 0;
    const step = () => {
      const now = performance.now();
      if (now - lastStep < 90) return; // pointer + touch both fire
      lastStep = now;
      if (screen === 'playing') tryMove(dx, dy);
      else if (screen === 'editor' && !document.activeElement?.closest?.('#editor-bar'))
        moveEditorCursor(dx, dy);
      else navigateFocus(dx, dy);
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
    if (screen !== 'playing') { confirmFocused(); return; }
    looking = true;
    lookPad.setPointerCapture(e.pointerId);
    aimLook(e);
  });
  lookPad.addEventListener('pointermove', (e) => { if (looking) aimLook(e); });
  const endLook = () => { looking = false; };
  lookPad.addEventListener('touchstart', (e) => {
    e.preventDefault();
    if (screen !== 'playing') { confirmFocused(); return; }
    looking = true; aimLook(e.changedTouches[0]);
  }, { passive: false });
  lookPad.addEventListener('touchmove', (e) => {
    e.preventDefault(); if (looking) aimLook(e.changedTouches[0]);
  }, { passive: false });
  lookPad.addEventListener('touchend', endLook);
  lookPad.addEventListener('pointerup', endLook);
  lookPad.addEventListener('pointercancel', endLook);
}
