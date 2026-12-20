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
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAFIAAAA7CAYAAADo190JAAAGu0lEQVR42u2bS28bVRiG8w8iNgikqna7g00XrFGWLCOWiEUlJJYQdkig1pSmotBcEIgqqIKEpE2TUDAl9zieyT2xk3hsJ9CmabCT0MRjI/knHOY91jHHkzPjsePxzBhb+lS1devM4+/9rue0tDTQS1HVq3FV7d06OGhtab6qe8VU9Uoy9w+BxTPZVCyTaW9SqQJiPJvLR4+OydrBXySuZgtA1VwwdnLiaxKy8IKMqQeenJLwzi41+c8nZPP47wJMDbCSyXY0SZWBqKhZBRCl3T+KIJktP9snSkalQOn7TnNtTWqCF6QLGcMD9RCZAfBG+pAU42czGekgZrL9gLjw5KkhRN7wvq0XJ0W5N5MRyhwt5gEIpGsFIm+lyUiV/5fJiGZnTZqAsPL8oGKIvNz5ZIT/t/HhaRKkMtYemMU5xDwzUNPbMTIZ3SSzStz0fUt7z2gySqi5QINmYnQouSADxwzZGdI0AjMXT5DfVlbJo4XFov26tEzGNyIUrpF3RtJHvY3hdVqcQtxDzNLDgwQhY1F5w9tEJEp+WVwqgSiyx6trZGpzi0Jn/3Zxb09umDLmv/IkS9ChWE0kMzGFel05gCILLq/QLwBfUmNIWYtTiHuIWVYTRiiRpN5VDUCRfR8KtXo+mVRaxiCRWJFxJTYmSd7uerZPM/1WAULGkGMtATIbleWrnga5nk7nrcj49/UNWwAWIE6R78IfBhpa1siwtZYxb/fkTvK59BoJzPu8m7nRpRgBRDGtrwlracPyI3JHeot8JvmoBUK+lGdBbqSPUiIZo4C2CyCDCC9kEJl5tm/W98voPqqtCSu1W9IbZ0Bem3ulzZOyZt2KqLWz276V3j8D8vr8Re9l7kjqUGGtnf4hH4bmyc/ygq0gf5R7SiB+Lb1LBsL3vNVzo7fGoFUv4zFJJgPjE9SGZ+fqIu+78kc0ZtIyKBz2VuaejEY7jB5uaGqaghycnKqr1Jl5CuSYLCuGxXFYIiOatJ2ACBuRJG8MeTEcOF9PLJMHM7Pkp4lJMjofrjlILfHlMeh1/YIMPW0lwCBzHhi8lcXR+9MztnglplGYyLsaqCbroNEDIFMjYyM+MliwIR0weKOdIDEcYftw1wI1ewCA5AHyBg/lvZL/fa0NvT06LDQMPFDXLMm0QN5e7iHgZSKQkHk9kw7qW7bTWU+l6eTeNUuyvnCgv2zW5GKg3uwu0vVLs7Mr3OOgK0DeCL+et/IQeoCIicNzobqChGGEV3KWaH/f+QnRtZmXr6AVQ2vGZ2YAoqC4ToZla8jcjhKnWq/EKthxkNdDF3pZT0tHWRo4vefxSafe3meWwfkDBY6faMPgFCAxB2SDCT3Ihw52NEaGqRTvlfOHj507a/np5Ks+ftKC8b6o1IHE3QZySB4kD5Sb5Iedd0jv7mXSnbzc7wjEzpgGcaEga2bd0tslpQ6LkXbWhpUswhDHEYLY8PfWmp9ChPUk/Erd4H2VvNDWnfT34kPx4V9E/GeGqPiBnR5Q8F7XJ39SssPRW3fiUhGmrV7XlbjYobl9kH0YbyKQkLfTAOF5opWDyPAM7HngKDWDt/RiqR1e15X0p0TwyoFk8nZaxqIlmNBkH+lJFrwSTnPuPTR/4GnmaICUg2gEksnbaZiYkFsCqdmXm/7zJxysB/jDnsxGnn9QBHYndona7aifwkOQvrnsIzcWfEKPdAPISrwSz0E9UlPhObZ+uSDOKqKBh+GEBApU2N3V9yx/qzAEdjeVONV45cdbL7VWKems6WHPwUhn2R8CgR0Z0o21olWQUFhVCYferNIkbeXo3eB6l3H54BIpG539qURRCF/dO/7KRmo4CI/7KVZPi+EH4z8UP6QbSh3RsRV8uZUALCpLi/0o9axLWmvQy92sEh36RFeAD7wtvelKKdN1hdxnWoCX9cptiwmHXZZEYqnmtBi80I1SFsVH9sWLDIoCcBjeh8QEG1W+IZb2OBir8zdO63lazCmpw0uZsVmp4VRoda38SI1dItcfjrf70KfTJtpimg1Sgstr5h0OruTyt6vsPvTplAEaBidmW0yzpduYLBt3OIWLQ4WasVFlzC/Y9Dtz0RbTBKRi2gaiZqznoc96toMiz+Plix0R/3cAayZv4f0cXGHDrSsvyBhQWB2IX/mlmlG5w9e0GCRDtiJI8FKrZzTP3M/BRcrFp3ue8EKjbgR/hhJFD5XvpVHG1DZByYGSE2Lj0c28F0oUq0U0+nocbxa9nx0srcmNMVkO8geb+t0OEV5VaU9sZGwlXCOPzFOI98Nhn9s7D7SatQDIh4Badl1g+C9JGvcVt/TkswAAAC10RVh0U29mdHdhcmUAYnkuYmxvb2RkeS5jcnlwdG8uaW1hZ2UuUE5HMjRFbmNvZGVyqAZ/7gAAAABJRU5ErkJggg==',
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
      ['playing', 'paused', 'revealed'].includes(screen) ? '' : 'none';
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
  // Kenney Tiny Town + Tiny Dungeon (CC0) pixel sprites.
  const px = {};
  const pxSrc = {"grass": ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAAXNSR0IArs4c6QAAAB1JREFUOI1jbDmW+Z+BAsBEieZRA0YNGDVgMBkAADGOAtL5/cdYAAAAAElFTkSuQmCC", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQAgMAAABinRfyAAAABGdBTUEAALGPC/xhBQAAAAlQTFRFi9h9ZaVWhMZpfk5vCQAAADJJREFUCNdjWAUEDAuaYMTSaUBiVRaIAEmsWpYFJFbCuUjEgiaGmSBi2aql00BiWWAJAFxUKK1jXEsRAAAAAElFTkSuQmCC", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQBAMAAADt3eJSAAAABGdBTUEAALGPC/xhBQAAAA9QTFRF////44YoZaVW/b5ThMZpiQPwCAAAAEpJREFUCNdNjdEJQCEMAwNvBFfoAApOELP/TKY+UfPTg4QrtAON7hMBlWagMOrXV3WApcUzTmBsOJ6M6x/sWpCKC6Qf2AXFO7ZrAoI2Hifwpi13AAAAAElFTkSuQmCC", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQAgMAAABinRfyAAAABGdBTUEAALGPC/xhBQAAAAxQTFRFZaVWz4JUhMZp6qVshpmMhAAAACZJREFUCNdjWP3//38GBLEIRKwDESsQEvdRlICJVffhSq7DCSAXAA7tOeScGDE8AAAAAElFTkSuQmCC"], "path": ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQBAMAAADt3eJSAAAABGdBTUEAALGPC/xhBQAAAA9QTFRFAAAAvWxKhMZpR59KPyYx59IpKwAAAAF0Uk5TAEDm2GYAAABOSURBVAjXVc3BDYAwDAPAPDoCE5hO0DBACd5/JkJckPDrZEeKmRlplUbOAqOrIkAtiWdrAe8/MIC65sDYFyA44EJG04uvudwP1otzyxc3W0URVJw+qQQAAAAASUVORK5CYII=", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQBAMAAADt3eJSAAAABGdBTUEAALGPC/xhBQAAABVQTFRFAAAA/3BtvWxK6qVs////6EU3PyYxJrjr2gAAAAF0Uk5TAEDm2GYAAABOSURBVAjXY2DABGlpaWCaDchIAAukhoaBhdJEQwIhjNDQULCyNJdQV7AyICM0LRWoDCwl6ghkpCmlATlpQHOMIQwGECNJDWp6slkCpt0A808Zk5WzH6cAAAAASUVORK5CYII=", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQBAMAAADt3eJSAAAABGdBTUEAALGPC/xhBQAAAA9QTFRFz4JU/smcZaVWhMZp6qVsuhys/QAAACdJREFUCNdjcAEDZ2MGEOUoYgxnGIEZDixKKgwuUABlsLigi1CPAQDj+CB+SKXFrwAAAABJRU5ErkJggg==", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQAgMAAABinRfyAAAABGdBTUEAALGPC/xhBQAAAAxQTFRFZaVWz4JUhMZp6qVshpmMhAAAAB1JREFUCNdj+A8EDCQQ8XACxP2+GsRaBSK0QMQrAMS1POYVdyyEAAAAAElFTkSuQmCC"], "tree": ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQAgMAAABinRfyAAAABGdBTUEAALGPC/xhBQAAAAxQTFRFAAAAR59KhMZpPyYxgawHvQAAAAF0Uk5TAEDm2GYAAABBSURBVAjXY2BgPsDAwMD/AUjY/wESdnuAxL/9DAzMv9YDiVsg4uf6AwzMr1aDiGwoi//V6g8M/KtW/QERNXDWBwDj6h2kkfzYkQAAAABJRU5ErkJggg==", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQAgMAAABinRfyAAAABGdBTUEAALGPC/xhBQAAAAxQTFRFAAAAR59KhMZpPyYxgawHvQAAAAF0Uk5TAEDm2GYAAABXSURBVAjXHcarDYAwAEXRmzBAR+oUDQmmHoboHhgUgmc6AizBELiaIpryC+bkgEnA80BzhQ1zDAkjJaxUuaWVIkVK9zNGzkUTuV882blvbvZcbg7Yva0vvlAmggrmYVsAAAAASUVORK5CYII=", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQBAMAAADt3eJSAAAABGdBTUEAALGPC/xhBQAAABJQTFRFAAAAvWxK6qVshMZpR59KPyYxx2fPCgAAAAF0Uk5TAEDm2GYAAABMSURBVAjXY2ANNXExNg4NYGANMTExNnYFM1ygDGNjMCMUzjBxNjY2AYu4AAFYDQYjFMQAGsgQCmSFhjIwAIUCRUECQFaQKpjGwoAAADEaGSPbFoGXAAAAAElFTkSuQmCC", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQAgMAAABinRfyAAAABGdBTUEAALGPC/xhBQAAAAxQTFRFAAAAhMZpR59KPyYxpCIyrAAAAAF0Uk5TAEDm2GYAAABDSURBVAjXY2CAA/4/QML+P5D4G3+AgeFr9P8PDN9W///D8Ov113qG/6+fxjPYv341n4H59ev1IOI/iPgDJA4gzGAAAIygHl4nfpDxAAAAAElFTkSuQmCC"], "rock": ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQBAMAAADt3eJSAAAABGdBTUEAALGPC/xhBQAAAA9QTFRFAAAAWmmIwMvci5u0JitEz9Hs1QAAAAF0Uk5TAEDm2GYAAAA/SURBVAjXY2BAABYXFwcwwwUIILSSEojFAmE4MLA4KRkbK6kgM5yNgcAEmeHiIigINsnFxdgYahCQwUCAAQEA7QsRI05T6lEAAAAASUVORK5CYII=", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQBAMAAADt3eJSAAAABGdBTUEAALGPC/xhBQAAAA9QTFRFAAAAWmmIwMvcJitEi5u0dCpiwQAAAAF0Uk5TAEDm2GYAAABASURBVAjXY2CAA2ZjIDAAMozBACTgpKSkAhRiNgIxlFEYLkAAYpiAGM4ghqOgoAiE4eIigiqCUOMogiYCZcAAAB+BE3YUl1PbAAAAAElFTkSuQmCC", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQBAMAAADt3eJSAAAABGdBTUEAALGPC/xhBQAAABJQTFRFAAAA5O35wMvci5u0UmB8JitEVPxIMAAAAAF0Uk5TAEDm2GYAAABbSURBVAjXNY2xEYAwDANNkRFYAJIFYrNAHHrOifZfhbMDavT3hURECQ9FAEQnHEvBekGI3JurZB2hkt2YzWEUIGBWIIfRYhIg9VQHsAr70D5Er7XI/H38rxtcvC1mFoyRrkNTAAAAAElFTkSuQmCC", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQBAMAAADt3eJSAAAABGdBTUEAALGPC/xhBQAAAA9QTFRFAAAAdjs26qVsvWxKPyYxWHQ6vwAAAAF0Uk5TAEDm2GYAAABPSURBVAjXZY3BDYAwDAP96AJIncBhgoYBKO3+M2FX6gfudbpIMVCmuAHMBRRSKJWRZF6Sp5FhGY0R37Ilf7JP/nMuES7dUrXaD1G1DgvwAj9WFHXntWD2AAAAAElFTkSuQmCC"], "player": ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQBAMAAADt3eJSAAAABGdBTUEAALGPC/xhBQAAAB5QTFRFAAAA6qVsJitE4Zpldjs20XbQm0yj98KCvWxKPyYxwZOybwAAAAF0Uk5TAEDm2GYAAABuSURBVAjXRc2xDYAwDATAtBmBCRiAgg2QGAAkFjCiR3IYAOXpUiDgt8Wm4Ruf/guH8IcWv9FRvDgTeq+YM0BfkAwlxBPIqTc8qLU+HNlQfdBWvwaqq4E3mqbbGKhJxlkdz7BPDl4ii72NFBkXlheWKDJppxZU3AAAAABJRU5ErkJggg=="], "spirit": ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQAgMAAABinRfyAAAABGdBTUEAALGPC/xhBQAAAAxQTFRFAAAAi5u0wMvcPyYxKaGK/AAAAAF0Uk5TAEDm2GYAAABPSURBVAjXY2AAg///GRiY//8/wMB/a/kHBv6slUBi1SogsX4flLBfteoPw//Vv/4z/F796z3Dr+yd6xl+Za0EEq9Wr2f49zV8P4P9q/V/AJcrKOLbimK6AAAAAElFTkSuQmCC"], "exit": ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQBAMAAADt3eJSAAAABGdBTUEAALGPC/xhBQAAAA9QTFRFAAAAUmB8wMvci5u0JitEqzeITQAAAAF0Uk5TAEDm2GYAAABaSURBVAjXJczRFcAgCANAVvDhBNEF2jhAtdl/pkabHw4Qo5yQQTLBoQ26HshBlHSrCwFq9TS8B3I/HguQahSjT3VPJrQO3vpD78ibLVK+25Om87PPjWdjGOF8sZAYkVUlPCsAAAAASUVORK5CYII="]};
  for (const [kind, srcs] of Object.entries(pxSrc)) {
    px[kind] = srcs.map(src => { const i = new Image(); i.src = src; return i; });
  }
  function drawPx(kind, x, y, size, gx = 0, gy = 0, opacity = 1, scale = 1) {
    const imgs = px[kind];
    const img = imgs[Math.floor(hash2(gx, gy) * imgs.length) % imgs.length];
    if (!img.complete || !img.naturalWidth) return false;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = opacity;
    const w = size * scale, h = size * scale;
    ctx.drawImage(img, x + (size - w) / 2, y + size - h, w, h);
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
    ctx.fillStyle = '#14261a'; ctx.fillRect(x, y, size, size);
    const u = size / 64;
    // faint distant canopy silhouettes in the dark
    ellipse(x + (18 + hash2(gx, gy) * 28) * u, y + 26 * u, 17 * u, 14 * u, 'rgba(30,70,42,0.55)');
    ellipse(x + (14 + hash2(gy, gx) * 36) * u, y + 44 * u, 14 * u, 11 * u, 'rgba(24,58,36,0.5)');
  }
  function drawTree(x, y, size, gx, gy, opacity = 1) {
    const u = size / 64;
    if (drawPx('tree', x, y - size * 0.18, size, gx, gy, opacity, 1.3)) return;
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
    if (drawPx('rock', x, y, size, gx, gy, opacity, 0.92)) return;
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
  function drawSpirit(x, y, size, opacity = 1) {
    if (px.spirit[0].complete && px.spirit[0].naturalWidth) {
      const u = size / 64;
      const float = Math.sin(frameNow / 380 + x * 0.7) * 3 * u;
      ctx.save();
      ctx.globalAlpha = opacity;
      ellipse(x + 32 * u, y + 58 * u, 15 * u, 4.5 * u, 'rgba(0,0,0,0.35)');
      const aura = ctx.createRadialGradient(x + 32 * u, y + 30 * u, 4,
        x + 32 * u, y + 30 * u, 36 * u);
      aura.addColorStop(0, 'rgba(140,200,255,0.4)');
      aura.addColorStop(1, 'rgba(140,200,255,0)');
      ctx.fillStyle = aura;
      ctx.beginPath(); ctx.arc(x + 32 * u, y + 30 * u, 36 * u, 0, Math.PI * 2); ctx.fill();
      ctx.imageSmoothingEnabled = false;
      ctx.filter = 'brightness(1.15) contrast(1.1)';
      ctx.drawImage(px.spirit[0], x - size * 0.14, y + float - size * 0.22,
        size * 1.28, size * 1.28);
      ctx.restore();
      return;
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
    if (px.player[0].complete && px.player[0].naturalWidth) {
      const moving = !!player.anim;
      const bob = moving ? Math.abs(Math.sin(frameNow / 70)) * -4 * u
        : Math.sin(frameNow / 650) * 1.4 * u;
      ellipse(x + 32 * u, y + 57 * u, 15 * u, 4.5 * u, 'rgba(0,0,0,0.3)');
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(x + size / 2, 0);
      if (Math.cos(lookAngle) < -0.25) ctx.scale(-1, 1);
      ctx.drawImage(px.player[0], -size * 0.52, y + bob - size * 0.08,
        size * 1.04, size * 1.04);
      ctx.restore();
      return;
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
    const u = size / 64;
    drawPx('exit', x, y - size * 0.12, size, 3, 3, 1, 1.18);
    const pulse = 0.5 + Math.sin(frameNow / 480) * 0.5;
    const cx = x + 32 * u, cy = y + 32 * u;
    ellipse(cx, y + 55 * u, 17 * u, 5 * u, 'rgba(0,0,0,0.35)');
    ellipse(cx, y + 53 * u, 13 * u, 3.6 * u, 'rgba(120,255,190,0.4)');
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
    // Forest backdrop behind the menu panel.
    for (let gy = 0; gy < GRID; gy++)
      for (let gx = 0; gx < GRID; gx++)
        drawGrass(gx * TILE, gy * TILE, TILE, gx, gy);
    for (let gx = 0; gx < GRID; gx++) {
      drawTree(gx * TILE, -TILE * 0.35, TILE, gx, 0);
      if (gx % 2 === 0) drawTree(gx * TILE, VIEW - TILE * 1.05, TILE, gx, 7);
    }
    drawRock(TILE * 0.4, VIEW - TILE * 1.1, TILE, 0, 7);
    drawRock(VIEW - TILE * 1.4, VIEW - TILE * 1.1, TILE, 7, 7);
    drawSprite('player', 0, TILE * 0.35, VIEW - TILE * 1.25, TILE);
    drawSpirit(VIEW - TILE * 1.35, VIEW - TILE * 1.35, TILE, 0.92);
    for (let i = 0; i < 18; i++) {
      const fx = (hash2(i, 5) * VIEW + Math.sin(frameNow / 1500 + i) * 18 + VIEW) % VIEW;
      const fy = (hash2(9, i) * VIEW + Math.cos(frameNow / 1800 + i * 1.3) * 14 + VIEW) % VIEW;
      ellipse(fx, fy, 2.2, 2.2, 'rgba(255,236,150,0.6)');
    }
    ctx.fillStyle = 'rgba(3,10,5,0.45)';
    ctx.fillRect(0, 0, VIEW, VIEW);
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
    for (const s of spirits)
      if (!ground.some(t => t.x === s.x && t.y === s.y))
        drawGrass(s.x * TILE, s.y * TILE, TILE, s.x, s.y);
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
    const needle = document.getElementById('look-needle');
    if (needle) needle.style.transform = `rotate(${lookAngle}rad)`;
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
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse((editor.start % GRID + 0.5) * TILE,
      (Math.floor(editor.start / GRID) + 0.82) * TILE,
      TILE * 0.34, TILE * 0.13, 0, 0, Math.PI * 2);
    ctx.stroke();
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
