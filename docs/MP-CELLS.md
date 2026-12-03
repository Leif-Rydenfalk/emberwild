# Emberwild multiplayer as ce-net cells

Leif, 2026-12-03: "making emberwild multiplayer and allow real time hot reloading of mods and running across machines
using ce-os and scale infinitely with infinite users and have the server be fully cell network ce-net capability
based". Owner: foreman/lead.emberwild. Status: phase 1 built, phases 2-5 designed.

## Where it starts (server-mp today)
- One Node process (`server-mp/main.js`, deployed as `emberwild-mp.service` on ops-1, 127.0.0.1:8766, reached through
  the Rust static server's `/mp` proxy, tailnet only). An unused `--workers N` mode already splits the world into
  256-block regions on worker threads (`lib/gateway.js`, `lib/region-worker.js`) with hand-off between them.
- Authoritative: the server replays each player's inputs through the browser game's own gameplay code (`lib/game.js`);
  clients generate terrain from the seed and only edits travel (protocol `src/net/protocol.js`, PROTO 1: binary MOVE
  20 Hz, SNAP 10 Hz delta, EDITS; JSON control messages).
- Identity: a name plus a random browser token. With `EW_MP_NAME_ONLY=1` (deployed) the name alone was the identity
  and `EW_MP_OPS=Leif` made whoever typed "Leif" operator. Closed in phase 1.
- Mods: loaded once at start on the server (`lib/game.js`); the browser hot-reloads only on `?dev`.

## The cells
| cell (api) | one instance per | holds | ops (typed contract) | scales by |
|---|---|---|---|---|
| `emberwild.gate` | node with players (the door the browser reaches through `wire-ws-door`) | sockets, grant check, the player's session | Join, Leave, Input (stream), Snap (stream) | `node.pick` near the players |
| `emberwild.shard` | world region (dim, 256x256 blocks; hot regions split to 128) | blocks, edits log, block entities, mobs, drops, ticks of its region | Attach, Detach (hand-off), Inputs, Edits, Snapshot (stream), Save | one cell per region, placed by `node.pick` (cores, RAM, near the region's players), moved by drain + Attach elsewhere |
| `emberwild.world` | world | the region map (which shard owns what, where it runs), world meta, time, player records, the grant root key | Locate, Assign, Players, Meta | one; small (a directory, not a simulation) |
| `emberwild.mod.<id>` | mod | one mod's code and its state | the mod's own typed ops (OnTick, OnBlock, ...) | swapped behind its contract (phase 4) |

Capabilities (ce_cap abilities, matched by `ability_covers`): `emberwild.world:join`, `emberwild.world:op`,
`emberwild.shard:<world>/<dim>/<rx>,<rz>:sim` (a gate may feed inputs to that shard), `emberwild.mod.<id>:load`,
`emberwild.mod.<id>:<op>`. A player's grant is a chain: world root key -> player (join, maybe op). A gate holds
an attenuated chain per shard it talks to; a mod holds only the abilities its manifest asks for (a mod cannot edit
blocks outside what it declares).

Budget (CES-1): shards and gates are the only cells that tick (20 Hz while players are in them; `[[budget.timer]]`
declared, and a shard with no player and nothing scheduled sleeps on its event channel, no idle tick). One ce-wire
link per peer (gate to shard, shard to world), never a connection per message. Snapshots stream over Sub/Item; the
per-player input stream rides one Datagram path when net.mesh UDP is up.

## Phases
1. **Player grants (built 2026-12-03).** `server-mp/lib/grants.js`: Ed25519 grants in the ce-cap shape signed by the
   world key, `ewg1.<payload>.<sig>`, delivered in the page fragment `#ewg=` and kept on the device. Operator needs
   `emberwild.world:op` in name-only mode; a name that joined with a grant is claimed and cannot be typed away.
   `node server-mp/main.js grant --world shared --name Leif --op` prints the link. Tests: `test/mp-grants.test.mjs`.
   **Deploy needs Leif:** after the service restarts Leif is operator only with his link opened once per device.
2. **Region servers as processes, then as cells.** Swap the worker-thread channel in `gateway.js` /
   `region-worker.js` (it already speaks attach / in / out / handoff) for one ce-wire link per shard; a shard runs the
   existing region-worker code (Node) behind a small Rust door cell first (`cell-forge new-cell emberwild.shard`), so
   ce_gate checks every call. Test: the existing `mp-gateway.test.mjs` hand-off cases over the link instead of threads.
   Open problem carried over: mobs and drops near a region border are seen only from the owning shard (gateway.js:14);
   fix with a 32-block ghost band each shard streams to its neighbours.
3. **Placement across machines.** `emberwild.world` asks `node.pick` (`Pick {cores, ram, near: "cell:emberwild.gate@<node>"}`)
   for each new or hot shard and starts it there (`ce cell start --on`); load per shard (tick ms, players) decides
   splits. Uses the ce-dx tools as they land (ce top, ce where, scheduler); breakage goes to their owners (BOARD.md).
4. **Mods as cells, hot reload.** A mod is `emberwild.mod.<id>` with a typed contract generated from its manifest; the
   shard calls it per event. Hot reload = ce-cells-dx hot swap (DX item 51: new calls to the new build, drain the old,
   roll back on a failed Health); players stay connected because only the mod cell changes. Until hot swap lands:
   the server reloads a mod module in place (import with a version query) when its file hash changes, behind the
   same ops, test-first.
5. **Infinite users.** Interest management already exists (64-block grid); with shards per region and gates per node,
   capacity grows with machines. Measure with `server-mp/load/` bots per phase (players per shard at 20 Hz, tick ms).

## Not decided here
- Open-sourcing the server (LICENSE-DECISION.md waits for Leif).
- Whether shards move from Node to Rust: only after phase 2 measures the Node shard's cost.
