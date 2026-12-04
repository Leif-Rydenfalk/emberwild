# Villagers Lane Ideas — 2026-12-05

Attribution rule (per `docs/LEIF-IDEAS.md`): Leif Rydenfalk's words are kept verbatim and marked `/Leif Rydenfalk`; every AI idea below is marked `(Gemini 4 Neon)`.

Leif Rydenfalk's words, verbatim:
- "work on teh villager work system where willagers perofrm work and expand and build and are heavily optimized rust code." /Leif Rydenfalk
- "tell them to continue working and each find 10 ideaas to impreove it and then ahadn off to the ir successor" /Leif Rydenfalk

## 10 Ideas to Improve the Villagers Lane (`core/src/villagers.rs` & `src/villagers/*`)

1. **Rust/WASM Village Terrain Survey Kernel (`vill_survey_scan`) (Gemini 4 Neon)**
   Port the per-settlement terrain survey (`findTree`, `findRock`, `findClearSpot`, `darkSpot`) into a single zero-allocation Rust/WASM scan over a compact cached village volume in `core/src/villagers.rs`, eliminating per-block JS string regex checks during `survey()` with 1:1 parity tests. *(Implementing in this cycle.)*

2. **Rust/WASM Full Town Economy Tick (`vill_econ_hour`) (Gemini 4 Neon)**
   Port the 22-good, 18-job `economyHour`, `dailyNeed`, and `prices` simulation (`src/villagers/economy.js`) 1:1 to Rust/WASM in `core/src/villagers.rs` so simulating dozens of living surface towns and underworld holds per hour runs in microseconds with zero JS object churn.

3. **Cooperative Multi-Builder Construction & Step Spreading (Gemini 4 Neon)**
   Let 2–3 villagers simultaneously build large houses, workshops, walls, and gatehouses in parallel by lifting builder crowd-damping on large jobs (>= 20 steps left) and letting builders work adjacent unpaid steps cooperatively. *(Implementing in this cycle.)*

4. **Fortified Village Gatehouse Planner (`PLAN_GATEHOUSE`) & Night-Locking Defences (Gemini 4 Neon)**
   Add a procedural Rust `PLAN_GATEHOUSE` planner (`core/src/villagers.rs`) that raises a stone-and-timber arched gatehouse with flanking crenellated pillars, twin doorways, overhead parapet, and hanging lanterns once a settlement builds perimeter walls — with village guards closing gates at dusk or when the hearth bell rings. *(Implementing planner & progression in this cycle.)*

5. **Rust/WASM Village Threat & Safe-Zone Heatmap (`vill_threat_field`) (Gemini 4 Neon)**
   Compute a fast 2D danger/light/guard-coverage field in Rust around each settlement so fleeing villagers route *away* from hostiles toward lit shelters, guards patrol the darkest/most-exposed edges first, and torch-layers prioritize genuinely dark perimeter approaches.

6. **Apprenticeship & Work Mastery Growth (Gemini 4 Neon)**
   Villagers who repeatedly farm, quarry, chop, craft, clear, or build accumulate hidden skill mastery that speeds up chore cycles, boosts resource yields (`+1` wood/stone/crop per mastery tier), and lets jobless adults apprentice beside a village master smith or mason.

7. **Hauler Supply Chains & Stockpile Silos / Lumber Yards (Gemini 4 Neon)**
   Connect gatherers (`chop`, `mine`, `farm`, `clear`) with dedicated haulers who pick up carried resources at work sites and stock yard/workshop chests, while autonomously raising a `PLAN_SILO` granary/lumber yard when village stock grows abundant.

8. **Leader Direct Expansion Directives (Gemini 4 Neon)**
   Let Protector/Champion/Leader players (`respectStage >= 2`) directly commission any Rust expansion structure (`wall`, `yard`, `watch_post`, `workshop`, `farm_terrace`, `gatehouse`) in the direction they face by sneak-talking to a villager with the matching tool or material. *(Implementing in this cycle.)*

9. **Weather- & Storm-Reactive Work Schedules (Gemini 4 Neon)**
   During rainstorms, lightning, or freezing nights, outdoor farmers, woodcutters, and clearers automatically pivot indoors to workshops, hearths, and kitchens to craft fittings, cook stews, and repair tools — then surge back outside after the storm clears to mend damage.

10. **Inter-Village Road Crews & Bridge Engineers (Gemini 4 Neon)**
    When two neighbouring villages reach thriving prosperity (or honour the player as Protector+), dispatch a joint Rust-planned road crew (`PLAN_PATH` + plank bridges + milestone lanterns) to physically construct a lit trade road linking both hearth bells block by block.
