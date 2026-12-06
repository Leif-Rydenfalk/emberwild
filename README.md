# Emberwild

**Play right now in your browser — zero install:** [https://play.ce-net.com/emberwild/](https://play.ce-net.com/emberwild/)

Open-source 3D voxel dark-fantasy world and zero-dependency Rust authoritative multiplayer engine. You wake in a world whose story already happened: ruins, fallen empires, sealed vaults, continent-scale mountain ranges, and quiet magic running natively in WebGL.

<p align="center">
  <img src="docs/img/emberwild-readme-preview.gif" alt="Emberwild Gameplay Preview" width="760" />
</p>

<p align="center">
  <a href="https://play.ce-net.com/emberwild/"><strong>Play Live in Browser</strong></a> ·
  <a href="https://github.com/Leif-Rydenfalk/emberwild/releases/latest"><strong>Watch 1080p Launch Trailer</strong></a> ·
  <a href="https://play.ce-net.com"><strong>Open Game Hub</strong></a> ·
  <a href="https://github.com/Leif-Rydenfalk/harmony"><strong>Harmony Audio Engine</strong></a>
</p>

---

## World Screenshots

| Ancient Desert Fortress | Dusk Murmuration & Sky |
| :---: | :---: |
| ![Desert Oasis Fortress](docs/img/desert-oasis.jpg) | ![Dusk Murmuration](docs/img/dusk-murmuration.jpg) |

| Mossy Forest Ruins & Vaults | Alpine Cherry Grove & Crater Lake |
| :---: | :---: |
| ![Forest Ruins](docs/img/forest-ruins.jpg) | ![Cherry Grove](docs/img/cherry-grove.jpg) |

| Blood Moon & Aurora Borealis | Continent-Scale Far-LOD Valleys |
| :---: | :---: |
| ![Blood Moon Watchtower](docs/img/blood-moon-watchtower.jpg) | ![Snowy Peaks Valley](docs/img/snowy-peaks.jpg) |

---

## What Is Inside

- **Browser-Native 3D Voxel Engine (`src/`)** — Runs directly in Chrome, Safari, Firefox, and mobile browsers with far-horizon LOD mountains, multi-threaded chunk meshing, water reflections, and dynamic day/night skies (aurora borealis, blood moons, starling murmurations, rain, snow, fog).
- **Full Sandbox Survival Gameplay** — Mining, crafting, smelting, enchanting, farming, villagers, redstone-like circuits, dungeons, ruins, and two bosses across 30+ procedural biomes (including Glimmerwood, Frost Spires, and the subterranean Ember Realm).
- **Zero-Dependency Rust Authoritative Multiplayer Server (`server-mp-rs/`)** — Single static Rust binary with zero external crate dependencies: full RFC 6455 WebSocket + HTTP server, authoritative world state, tick sync, and verified bad-internet stress & reconnect recovery (tested under 14% packet loss and 900ms stalls).
- **Real-Time Synthesized Audio via Harmony** — Powered by our standalone MIT open-source browser DAW and synthesizer engine ([`Leif-Rydenfalk/harmony`](https://github.com/Leif-Rydenfalk/harmony) · [music.ce-net.com](https://music.ce-net.com)).
- **First-Class Modding (`mods/`, [`MODDING.md`](MODDING.md))** — Drop-in mods, custom textures, world generation hooks, and open asset pipelines.

---

## Run Locally in 60 Seconds

### 1. Run the Browser Client
```bash
git clone https://github.com/Leif-Rydenfalk/emberwild.git
cd emberwild
python3 -m http.server 8765
# Open http://localhost:8765/
```

### 2. Run the Zero-Dependency Rust Multiplayer Server
```bash
cd server-mp-rs
cargo run --release
# WebSocket + authoritative multiplayer server listens on port 8768
```

---

## Open-Source License & Creator Commerce

Emberwild is open source under **AGPL-3.0 + Mod Exception + Open Creator Commerce** ([`LICENSE`](LICENSE), [`REVENUE-CIRCLE.md`](REVENUE-CIRCLE.md), [`TRADEMARK-AND-STOREFRONT-POLICY.md`](TRADEMARK-AND-STOREFRONT-POLICY.md)):

- **Play free** in the browser at [play.ce-net.com/emberwild](https://play.ce-net.com/emberwild/).
- **Fork, mod, study, and build** your own worlds and games on top of the engine.
- **Creators can earn and sell** their original games, mods, and worlds with clear `ce-net` & Open Game Marketplace attribution (while anti-clone trademark rules prevent repackaging stock Emberwild as a rip-off store clone).

See [`CONTRIBUTING.md`](CONTRIBUTING.md) to get involved, and [`docs/DEV-ARCHITECTURE-LOG.md`](docs/DEV-ARCHITECTURE-LOG.md) for the complete technical architecture and engineering history.
