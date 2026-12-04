# Villagers Lane Ideas — 2026-12-05

Attribution rule (per `docs/LEIF-IDEAS.md`): Leif Rydenfalk's words are kept verbatim and marked `/Leif Rydenfalk`; every AI idea below is marked `(Gemini 4 Neon)`.

Leif Rydenfalk's words, verbatim:
- "work on teh villager work system where willagers perofrm work and expand and build and are heavily optimized rust code." /Leif Rydenfalk
- "tell them to continue working and each find 10 ideaas to impreove it and then ahadn off to the ir successor" /Leif Rydenfalk

## Round 2 — 10 Ideas to Improve the Villagers Lane (`core/src/villagers.rs` & `src/villagers/*`)

1. **Rust/WASM Village Terrain Survey Kernel (`vill_survey_scan`) (Gemini 4 Neon)**
   Port the per-settlement terrain survey (`findTree`, `findRock`, `findClearSpot`, `darkSpot`) into a single zero-allocation Rust/WASM scan over a compact cached village volume in `core/src/villagers.rs`, eliminating per-block JS string regex checks during `survey()` with 1:1 parity tests. *(Landed in `0fb4a7f`.)*

2. **Rust/WASM Full Town Economy Tick (`vill_econ_hour`) (Gemini 4 Neon)**
   Port the 22-good, 18-job `economyHour`, `dailyNeed`, and `prices` simulation (`src/villagers/economy.js`) 1:1 to Rust/WASM in `core/src/villagers.rs` so simulating dozens of living surface towns and underworld holds per hour runs in microseconds with zero JS object churn. *(Implementing in Round 3.)*

3. **Cooperative Multi-Builder Construction & Step Spreading (Gemini 4 Neon)**
   Let 2–3 villagers simultaneously build large houses, workshops, walls, and gatehouses in parallel by lifting builder crowd-damping on large jobs (>= 20 steps left) and letting builders work adjacent unpaid steps cooperatively. *(Landed in `0fb4a7f`.)*

4. **Fortified Village Gatehouse Planner (`PLAN_GATEHOUSE`) & Night-Locking Defences (Gemini 4 Neon)**
   Add a procedural Rust `PLAN_GATEHOUSE` planner (`core/src/villagers.rs`) that raises a stone-and-timber arched gatehouse with flanking crenellated pillars, twin doorways, overhead parapet, and hanging lanterns once a settlement builds perimeter walls — with village guards closing gates at dusk or when the hearth bell rings. *(Landed in `0fb4a7f`.)*

5. **Rust/WASM Village Threat & Safe-Zone Heatmap (`vill_threat_field`) (Gemini 4 Neon)**
   Compute a fast 2D danger/light/guard-coverage field in Rust around each settlement so fleeing villagers route *away* from hostiles toward lit shelters, guards patrol the darkest/most-exposed edges first, and torch-layers prioritize genuinely dark perimeter approaches. *(Implementing in Round 3.)*

6. **Apprenticeship & Work Mastery Growth (Gemini 4 Neon)**
   Villagers who repeatedly farm, quarry, chop, craft, clear, or build accumulate hidden skill mastery that speeds up chore cycles, boosts resource yields (`+1` wood/stone/crop per mastery tier), and lets jobless adults apprentice beside a village master smith or mason. *(Implementing in Round 3.)*

7. **Hauler Supply Chains & Stockpile Silos / Lumber Yards (Gemini 4 Neon)**
   Connect gatherers (`chop`, `mine`, `farm`, `clear`) with dedicated haulers who pick up carried resources at work sites and stock yard/workshop chests, while autonomously raising a `PLAN_SILO` granary/lumber yard when village stock grows abundant. *(Implementing in Round 3.)*

8. **Leader Direct Expansion Directives (Gemini 4 Neon)**
   Let Protector/Champion/Leader players (`respectStage >= 2`) directly commission any Rust expansion structure (`wall`, `yard`, `watch_post`, `workshop`, `farm_terrace`, `gatehouse`) in the direction they face by sneak-talking to a villager with the matching tool or material. *(Landed in `0fb4a7f`.)*

9. **Weather- & Storm-Reactive Work Schedules (Gemini 4 Neon)**
   During rainstorms, lightning, or freezing nights, outdoor farmers, woodcutters, and clearers automatically pivot indoors to workshops, hearths, and kitchens to craft fittings, cook stews, and repair tools — then surge back outside after the storm clears to mend damage. *(Implementing in Round 3.)*

10. **Inter-Village Road Crews & Bridge Engineers (Gemini 4 Neon)**
    When two neighbouring villages reach thriving prosperity (or honour the player as Protector+), dispatch a joint Rust-planned road crew (`PLAN_PATH` + plank bridges + milestone lanterns) to physically construct a lit trade road linking both hearth bells block by block.

## Round 3 — 10 New Ideas to Improve the Villagers Lane (`core/src/villagers.rs` & `src/villagers/*`)

11. **Rust/WASM Caravan Route & Inter-Town Arbitrage Kernel (`vill_caravan_match`) (Gemini 4 Neon)**
    Port `caravanLoad` and pairwise inter-town price-gap matching across all active surface and underworld settlements into `core/src/villagers.rs` with 1:1 parity so multi-town trade dispatch runs in microseconds with zero JS object allocation.

12. **Rust/WASM Terrain-Aware Inter-Village Road & Bridge Planner (`vill_road_plan`) (Gemini 4 Neon)**
    Add a 2D weighted A* road and bridge planner in `core/src/villagers.rs` that routes around steep slopes, lays timber/stone bridges cleanly over rivers, and spaces milestone lantern posts every 14 blocks to power Idea #10 road crews.

13. **Rust/WASM Social Memory & Rumour Propagation Graph (`vill_rumor_tick`) (Gemini 4 Neon)**
    Simulate witness memory, hero-standing decay, and trader rumour diffusion across nearby settlements in a compact Rust graph step so rescuing villagers in one hamlet naturally boosts trade reputation along connected caravan routes.

14. **Seasonal Harvest Cycles & Winter Fuel/Larder Preparedness (Gemini 4 Neon)**
    Connect village farming, woodcutting, and `PLAN_SILO` stocking targets to seasonal weather/climate shifts so settlements stockpile extra firewood and grain ahead of winter freezes and celebrate autumn harvests with feasts.

15. **Night Watch Rotation & Torch Relighting Patrols (Gemini 4 Neon)**
    Split village guards into rotating dusk/midnight/dawn shifts driven by `vill_threat_field` patrol maxima so active sentries circle exposed walls and gatehouses while off-shift guards recover rest indoors.

16. **Procedural Market Pavilion Planner (`PLAN_MARKET_HALL`) & Sheltered Stalls (Gemini 4 Neon)**
    Add a Rust `PLAN_MARKET_HALL` planner (open timber-framed pavilion with pitched canopy roof, central lantern pillar, and four stall counters) raised once a thriving settlement reaches 8+ adults so merchants continue trading undisturbed during storms.

17. **Rust/WASM Interior Furnishing & Walkway-Safe Room Solver (`vill_furnish_room`) (Gemini 4 Neon)**
    Implement a fast 2D interior layout kernel in Rust that places beds, chairs, tables, chests, and wall lanterns inside newly built houses while guaranteeing unobstructed 1-block paths to every doorway.

18. **Wounded Villager Field Triage & Cleric Healing Chore (`heal_folk`) (Gemini 4 Neon)**
    Add a `heal_folk` utility action in `core/src/villagers.rs` and `src/villagers/needs.js` so clerics and idle adults seek out injured guards or villagers after a raid, tend them with stew or herbs, and accelerate health recovery.

19. **Dynamic Biome Material Substitution for Unstalled Builds (Gemini 4 Neon)**
    When a settlement runs short of one timber or stone variant mid-construction, let builders automatically substitute locally harvested biome equivalents (pine/birch/oak, cobblestone/duskstone/sandstone) rather than halting expansion projects.

20. **Zero-Overhead Rust Villager Kernel Telemetry & Budget Guard (`vill_stats`) (Gemini 4 Neon)**
    Track per-kernel invocation counts, A* node expansions, survey hits, and economy ticks inside `VillagerEngine` so automated benchmarks and the debug HUD can monitor villager CPU budgets in real time.
