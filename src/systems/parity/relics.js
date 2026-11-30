// Relics and the relic places at play (content: src/content/relics.js; places: src/structgen/relics.js; voice:
// src/lore/voice.js). Every effect is real, bounded and tied to the power model (README "Power: good, evil and souls"):
//   Pilgrim's Ash        use: dread clears at once, a short ward (consumed)
//   Thorn Circlet        worn: kills free half again as many souls; each kill pricks (a short hunger): power has a cost
//   Mourning Bell        use (30 s rest): the undead within 20 blocks slow, weaken and glow; other hostiles glow
//   Funeral Bell (block) touched: the same toll, weaker, within 12 blocks
//   Eclipse Lens         use (60 s rest): night sight for two minutes; it lays a little shadow on you (the pot)
//   Saint's Knucklebone  carried: a small luck while it is in your pack
// Near a relic place a whisper comes once in a while (minimal text, the place's own words), with the dread whisper sound.
import { system } from '../../registry.js';
import { ITEMS, BY_NAME as B } from '../../blocks.js';
import { STATE as SOULS, soulsFor } from './souls.js';
import { potOf } from '../../magic/power.js';
import { WHISPERS } from '../../lore/voice.js';

export const RELIC = { ASH_WARD: 600, BELL_R: 20, BELL_BLOCK_R: 12, BELL_T: 200, BELL_CD: 600, LENS_T: 2400, LENS_CD: 1200, LENS_SHADOW: 0.02, CIRCLET_SOULS: 0.5, CIRCLET_PRICK: 160, BONE_EVERY: 40, WHISPER_R: 26, WHISPER_EVERY: [1800, 4800] };
// which whisper set a relic place speaks with
export const PLACE_WHISPER = { fallen_colossus: 'colossus', god_bones: 'bones', black_spire: 'spire', lone_belfry: 'belfry', candle_ossuary: 'ossuary', pilgrim_graves: 'pilgrim', hollow_god_shrine: 'forgotten_god', thorn_crown: 'thorns' };

// the toll of a bell over the dead (pure enough to test with a fake game)
export function toll(g, x, y, z, r, strength = 2) {
  let n = 0;
  for (const e of g.entities?.list || []) {
    if (e.dead || !e.def?.hostile || !e.fx || !e.pos) continue;
    if (Math.hypot(e.pos.x - x, e.pos.y - y, e.pos.z - z) > r) continue;
    e.fx.add('glow', 1, RELIC.BELL_T);
    if (e.def.undead) { e.fx.add('slow', strength, RELIC.BELL_T); e.fx.add('weakness', 1, RELIC.BELL_T); }
    n++;
  }
  return n;
}
const wornCirclet = p => p?.armor?.[0]?.id === B.thorn_circlet;
const carries = (p, id) => (p?.inv || []).some(s => s && s.id === id) || p?.offhand?.[0]?.id === id;
const rested = (g, st, cd) => !st.cd || (g.ticks | 0) - st.cd >= cd || (g.ticks | 0) < st.cd;

function install() {
  const def = n => ITEMS[B[n]];
  if (def('pilgrim_ash')) def('pilgrim_ash').onUse = ({ game: g }) => {
    const p = g.player; if (!p) return;
    p.dread = 0; p.fx?.add?.('ward', 1, RELIC.ASH_WARD);
    p.consumeHeld?.(1);
    g.particles?.burst?.(p.pos.x, p.pos.y + 1.2, p.pos.z, 0xb8b0a0, 10, 0.05);
    g.audio?.play?.('bell', { pitch: 1.6 });
  };
  if (def('mourning_bell')) def('mourning_bell').onUse = ({ game: g, stack }) => {
    const p = g.player; if (!p || !stack || !rested(g, stack, RELIC.BELL_CD)) return;
    stack.cd = g.ticks | 0;
    toll(g, p.pos.x, p.pos.y, p.pos.z, RELIC.BELL_R, 2);
    g.audio?.play?.('bell', { pitch: 0.45, pos: { x: p.pos.x, y: p.pos.y + 1, z: p.pos.z } });
    g.audio?.playCatalog?.('bell_toll', { vol: 0.25, prio: 1, bus: 'amb', lp: 1800 });
  };
  if (def('eclipse_lens')) def('eclipse_lens').onUse = ({ game: g, stack }) => {
    const p = g.player; if (!p || !stack || !rested(g, stack, RELIC.LENS_CD)) return;
    stack.cd = g.ticks | 0;
    p.fx?.add?.('night_sight', 1, RELIC.LENS_T);
    const pot = potOf(p); if (pot) pot.shadow = Math.min(1, (pot.shadow || 0) + RELIC.LENS_SHADOW);
    g.particles?.burst?.(p.pos.x, p.pos.y + 1.6, p.pos.z, 0x8a5ae8, 8, 0.03);
    g.audio?.play?.('whisper');
  };
}

let installed = null, nextWhisper = 0;
system({
  name: 'relics',
  tick(g) {
    const p = g.player; if (!p) return;
    if (installed !== g) {
      installed = g; install();
      g.events?.on?.('kill', e => {
        if (!wornCirclet(g.player) || e?.playerHitAt === undefined || (g.ticks ?? 0) - e.playerHitAt > 100) return;
        const s = soulsFor(e); if (!s) return;
        SOULS.souls += Math.round(s * RELIC.CIRCLET_SOULS);
        g.player.fx?.add?.('hunger', 1, RELIC.CIRCLET_PRICK);
      });
      g.events?.on?.('funeral_bell', (x, y, z) => toll(g, x + 0.5, y + 0.5, z + 0.5, RELIC.BELL_BLOCK_R, 1));
    }
    const t = g.ticks | 0;
    if (t % RELIC.BONE_EVERY === 0 && carries(p, B.saints_knucklebone)) p.fx?.add?.('luck', 1, RELIC.BONE_EVERY + 20);
    // a whisper near a relic place, now and then (never twice in a row from the same place within the wait)
    if (t % 100 === 0 && (g.world?.dim | 0) === 0 && p.pos) {
      let s = null; try { s = (g.gen?.structureAtSoft || g.gen?.structureAt)?.call(g.gen, 0, Math.floor(p.pos.x), Math.floor(p.pos.z)); } catch { s = null; }
      const k = s && PLACE_WHISPER[s.kind || s.type];
      if (k && Math.hypot(s.x - p.pos.x, s.z - p.pos.z) < RELIC.WHISPER_R && t >= nextWhisper) {
        const W = WHISPERS[k]; nextWhisper = t + RELIC.WHISPER_EVERY[0] + Math.floor(Math.random() * (RELIC.WHISPER_EVERY[1] - RELIC.WHISPER_EVERY[0]));
        g.ui?.toast?.(W[Math.floor(Math.random() * W.length)]);
        try { if (g.audio?.ambience?.whisper) g.audio.ambience.whisper(null); else g.audio?.play?.('whisper'); } catch { /* no audio */ }
      }
    }
  },
});
