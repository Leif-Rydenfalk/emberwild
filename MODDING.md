# Modding Emberwild (for people and agents)

Mods are plain ES modules in `mods/`, listed in `mods/index.json`:

```json
{ "mods": ["builders-kit.js", "my-mod.js"] }
```

The game polls the list every 2 seconds. When a file's content changes, the old version is unloaded, which removes its hooks, recipes, commands and structures. The new version is then imported into the running game. Blocks keep their ids across reloads, so worlds stay valid. You never restart the game.

```js
export const version = 1;
export default function (api) {
  const { B } = api;                         // block/item ids by name, e.g. B.oak_planks
  const lamp = api.block({ name: 'sea_lamp', light: 15, hardness: 0.3, sound: 'glass',
    texture: (px, rng) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, [90, 220 + rng() * 35, 230]); } });
  api.shaped(['GDG', 'DGD', 'GDG'], { G: B.glass, D: B.azurite }, lamp, 4);
  api.on('tick', (game) => { /* 20 times per second */ });
  api.command('hello', (args, game) => api.chat('hi ' + args.join(' ')));
  api.structure('ring', (set, x, y, z) => { for (let a = 0; a < 64; a++) set(x + Math.round(Math.cos(a / 10) * 8), y, z + Math.round(Math.sin(a / 10) * 8), lamp); });
  return () => { /* optional cleanup on unload */ };
}
```

## API

| call | what it does |
|---|---|
| `api.block({ name, texture, light, hardness, tool, tier, sound, opaque, cutout, solid, shape, boxes, drop, onUse, onBreak, onPlace })` | Registers or updates a block and returns its id. `texture` is a painter `(px, rng)`, or `{ top, side, bottom, front }`, each a painter or an existing texture name. |
| `api.item({ name, texture, food, durability, damage, tool, speed, tier, onUse })` | Registers an item. |
| `api.shaped(pattern, key, out, n)` / `api.shapeless(ids, out, n)` | Crafting recipes. A key value may be an id or an array of ids. |
| `api.smelt(input, output)`, `api.fuel(id, items)` | Kiln recipes and fuel. |
| `api.on(event, fn)` | Events: `tick(game)`, `place(x, y, z, id)`, `break(x, y, z, id)`, `use(hit, stack)`, `chat(text)`. Returning `false` from place, break or use cancels the action. |
| `api.command(name, fn, help)` | Adds a chat command `/name`. |
| `api.structure(name, fn(set, x, y, z, game))` | Builder, run with `/structure name`. |
| `api.mob(name, def)` / `api.spawn(type, x, y, z)` | New mob types (see `MOBS` in `src/entities.js` for the def shape). |
| `api.get(x, y, z)`, `api.set(x, y, z, id)`, `api.setMany([[x, y, z, id], ...])` | World access. Batch large edits with `setMany`. |
| `api.give(id, n)`, `api.player`, `api.toast(msg)`, `api.chat(msg)`, `api.sound(name)`, `api.particles` | Player and feedback. |
| `api.game`, `api.THREE` | Full engine access when you need it. |

Errors appear as a red toast and on the Mods screen (Esc, then Mods). The previous version stays unloaded until the file is fixed.

## Testing a change headlessly

Open `/?autoplay&mode=creative` in headless Chromium and evaluate `game.command('/structure ring')`. You can drive the player with `game.forceInput = { forward: 1, jump: true }`.
