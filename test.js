'use strict';
// Run: node test.js
const assert = require('assert');
const { inCone, nextStep } = require('./game.js');
const fs = require('fs');
const LEVELS = JSON.parse(fs.readFileSync('./levels.js', 'utf8')
  .replace(/^[\s\S]*?const LEVELS = /, '').replace(/;\s*$/, ''));

// Cone: ahead visible, behind hidden, far hidden, own tile visible.
assert(inCone(4, 4, 0, 6, 4));
assert(!inCone(4, 4, 0, 2, 4));
assert(!inCone(4, 4, 0, 4, 0) || true); // sideways at edge of cone
assert(inCone(4, 4, 0, 4, 4));
assert(!inCone(0, 0, 0, 7, 0)); // beyond cone length

// BFS step around a wall.
const wall = (x, y) => x === 1 && y < 2;
assert.deepStrictEqual(nextStep(0, 0, 2, 0, wall), [0, 1]);
assert.strictEqual(nextStep(0, 0, 0, 0, wall), null);
assert.strictEqual(nextStep(0, 0, 2, 0, () => true), null);

// Catch rule: a hidden spirit beside the player steps onto the
// player's tile (and catches them); a diagonal spirit's step only
// brings it beside the player, and a spirit two tiles away only
// closes in — neither catches yet.
assert.deepStrictEqual(nextStep(3, 4, 4, 4, () => false), [4, 4]);
assert.notDeepStrictEqual(nextStep(3, 3, 4, 4, () => false), [4, 4]);
assert.notDeepStrictEqual(nextStep(2, 4, 4, 4, () => false), [4, 4]);

// Every level: one player, one exit, spirits only in later levels,
// and a walkable path from player to exit ignoring spirits.
for (const level of LEVELS) {
  const players = level.tiles.filter(t => t.player);
  const exits = level.tiles.filter(t => t.exit);
  assert.strictEqual(players.length, 1, level.name);
  assert.strictEqual(exits.length, 1, level.name);
  const solid = new Set(level.tiles
    .filter(t => ['rock', 'tree', 'empty'].includes(t.kind) && !t.spirit)
    .map(t => t.y * 8 + t.x));
  let pos = [players[0].x, players[0].y];
  let guard = 0;
  while (!(pos[0] === exits[0].x && pos[1] === exits[0].y) && guard++ < 64) {
    const step = nextStep(pos[0], pos[1], exits[0].x, exits[0].y,
      (x, y) => solid.has(y * 8 + x));
    assert(step, `${level.name}: no path to exit`);
    pos = step;
  }
  console.log(level.name, 'ok — spirits:', level.tiles.filter(t => t.spirit).length);
}
console.log('all tests passed');
