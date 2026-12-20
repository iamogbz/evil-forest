# Evil Forest

[ogbizi.com/evil-forest](https://ogbizi.com/evil-forest/)

Find a way out of the forest. Don't let the spirits get you.
They move only when you move. They follow only when hidden.
They look like rock or trees — not all the trees are spirit.
So look around before moving.

## Play

Open `index.html` in a browser (or serve the folder statically).
No build step, no dependencies.

- **Arrows / WASD / on-screen D-pad** — move one tile. Grass and path are
  walkable; trees, rocks and spirits block, and a blocked press
  still counts as a turn for the spirits
- **Mouse / on-screen look pad** — look. Rocks and trees are only visible
  in the half-plane you are looking toward, within a few tiles,
  and a spirit you can see stays frozen in its disguise. A hidden
  spirit steps toward you whenever you move. Spirits are solid
  and never take your tile — the failure state is being boxed in.
  Reach the exit and they show their true form.
- **Menus** — Play, Continue (highest unlocked level), level
  select and How to play on the main menu; pause with the HUD
  button, Esc or P (resume, restart, how to play, main menu);
  level-complete and game-complete screens between levels

Four levels, extracted tile-for-tile from the original export's
`data.json` (`levels.js`), with the original sprite sheet and font.

## Files

- `index.html`, `style.css` — page shell
- `game.js` — the whole game (canvas, input, spirit pathfinding)
- `levels.js` — level layouts from the Construct export
- `images/`, `fonts/`, `icons/` — original sprites, font and icons
- `test.js` — `node test.js` checks the cone, pathfinding and
  that every level has a player, an exit and a walkable route

### Attribution

- [idea](https://en.wikipedia.org/wiki/Blink_(Doctor_Who))
- [art](https://pixel-boy.itch.io/ninja-adventure-asset-pack)
- [code](https://muse.ai/)
