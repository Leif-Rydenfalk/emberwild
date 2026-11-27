// Bond, home and what a pet becomes. Leif: "I want to improve my pets over time and have their effect affect the
// houses positively and fight for me with relatively passive fighting power."
//   bond     0..1, grows with time spent near the owner and with deeds (fights, being fed, rides), never decays,
//            capped; it raises the stats slowly (at most +15% bite and health, +4% pace).
//   stats    genes and quirks (src/pets/genome.js) set a small spread around the classic numbers (0.9x .. 1.1x),
//            the bond adds up to 15%: a pet helps, it never carries a fight.
//   home     a pet that lives at its owner's home adds a little to the area field there (src/magic/field.js hook):
//            dogs ward and comfort, cats comfort and life, horses life and pace, farm animals nourish. A good field
//            makes the pet happier: it mends, bonds faster and ages a little slower.
//   knowing  what the panel shows grows with the bond (knowledge-gated): first only its hearts, then its temper,
//            its build, then its quirks and line.
// Pure logic (no three.js, no document).
import { GENES, QUIRKS, hasQuirk } from './genome.js';

export const BOND = {
  PER_TICK: 1 / (12 * 3600 * 20),   // twelve hours together fill the bond (loyalty 0.5, content); deeds go faster
  NEAR: 16,                          // together: owner within 16 blocks, same realm
  DEED: { fight: 0.01, kill: 0.015, fed: 0.004, tamed: 0.02, ride: 0.0004, home: 0.002 },
  DEED_DAY: 0.06,                    // deeds add at most this much per game day
  CAP: 1,
  MAX_DMG: 0.15, MAX_HP: 0.15, MAX_SPEED: 0.04,   // the most a full bond adds
  REVEAL: [0.02, 0.1, 0.25, 0.45, 0.7],           // knowing: hearts, temper, build, heart and loyalty, quirks and line
};
export const HOME = {
  R: 12,           // a pet's share of the field reaches 12 blocks
  LIVES: 24,       // it lives at a home within 24 blocks of its owner's bed
  CAP: 0.2,        // the most all pets together add to one aspect
  ASPECT: {
    greymaw: { ward: 0.06, comfort: 0.03 },
    hearthcat: { comfort: 0.06, life: 0.02, luck: 0.01 },
    dunrunner: { life: 0.03, swift: 0.03 }, longear: { life: 0.03, nourish: 0.02 }, muleling: { life: 0.03, ward: 0.02 },
    livestock: { nourish: 0.03, life: 0.02 },
  },
  MEND_EVERY: 600, // a content pet at home mends 1 health this often (scaled by its mood)
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- bond ----------
export const loyaltyRate = p => 0.75 + 0.5 * (p.genome?.genes?.loyalty ?? 0.5);
export const moodRate = p => 0.8 + 0.4 * (p.happy ?? 0.5);
export function bondTime(p, ticks) {
  p.bond = clamp((p.bond || 0) + ticks * BOND.PER_TICK * loyaltyRate(p) * moodRate(p), 0, BOND.CAP);
  p.seen = (p.seen || 0) + ticks;
  return p.bond;
}
export function bondDeed(p, kind, day = 0, n = 1) {
  const v = (BOND.DEED[kind] || 0) * n * loyaltyRate(p);
  if (!v) return p.bond || 0;
  if (p.deedDay !== day) { p.deedDay = day; p.deedSum = 0; }
  const room = Math.max(0, BOND.DEED_DAY - (p.deedSum || 0)), add = Math.min(room, v);
  p.deedSum = (p.deedSum || 0) + add;
  p.bond = clamp((p.bond || 0) + add, 0, BOND.CAP);
  return p.bond;
}
export const bondLevel = b => BOND.REVEAL.filter(t => (b || 0) >= t).length;   // 0..5

// ---------- stats: genes + quirks + bond, bounded ----------
// exact classic first: an animal's own build (genes and quirks) only spreads it 0.9x .. 1.1x around the classic
// number (a tamed wolf 18-22 health); the bond adds up to +15% bite and health and +4% pace on top. Horses keep
// their classic stats untouched (rolled and inherited in the classic ranges); only the bond adds to their health.
export const BUILD = { lo: 0.9, hi: 1.1 };
export function statMods(p, elder = false, horse = false) {
  const G = p.genome?.genes || {}, b = p.bond || 0, q = p.genome?.quirks || [];
  let dmg = 0.9 + 0.2 * (G.strength ?? 0.5), hp = 0.9 + 0.2 * (G.vitality ?? 0.5), speed = 0.95 + 0.1 * (G.speed ?? 0.5);
  let reach = 0, home = 1;
  for (const k of q) { const Q = QUIRKS[k]; if (!Q) continue; speed += Q.speed || 0; dmg += Q.dmg || 0; hp += (Q.health || 0) * 0.025; reach += Q.reach || 0; home += Q.home || 0; }
  const build = v => clamp(v, BUILD.lo, BUILD.hi);
  dmg = build(dmg); hp = horse ? 1 : build(hp); speed = horse ? 1 : build(speed);
  if (elder) speed -= 0.05;
  return {
    dmg: +(dmg + BOND.MAX_DMG * b).toFixed(3), hp: +(hp + BOND.MAX_HP * b).toFixed(3), speed: +(speed + (horse ? 0 : BOND.MAX_SPEED * b)).toFixed(3), hpAdd: 0, reach, home,
    skittish: q.includes('skittish'), waterShy: q.includes('water_shy'), lucky: q.includes('lucky'),
    eager: (G.temperament ?? 0.5) > 0.7,   // a fiery temper picks up a foe a little sooner
  };
}
// a farm animal's yield bonus (extra wool, eggs a little sooner): at most 10%, from vitality and strength
export const yieldOf = g => +clamp(((g?.genes?.vitality ?? 0.5) + (g?.genes?.strength ?? 0.5) - 1) * 0.1, 0, 0.1).toFixed(3);

// ---------- the home: a pet's share of the field, and the field's say in its mood ----------
export function petAspects(type, p, mods) {
  const base = HOME.ASPECT[type] || HOME.ASPECT.livestock, k = (0.5 + 0.5 * (p.happy ?? 0.5)) * (0.5 + 0.5 * (p.bond || 0)) * (mods?.home || 1);
  const out = {}; for (const a in base) out[a] = base[a] * k; return out;
}
// the sum of the pets near (x, y, z), each falling off to nothing at HOME.R, every aspect capped at HOME.CAP
export function homeAspectsAt(list, x, y, z) {
  let out = null;
  for (const s of list) {
    const d = Math.hypot(s.x - x, (s.y - y) * 1.5, s.z - z); if (d >= HOME.R) continue;
    const f = 1 - d / HOME.R; out ||= {};
    for (const a in s.asp) out[a] = Math.min(HOME.CAP, (out[a] || 0) + s.asp[a] * f);
  }
  return out;
}
// the field with the pets' share on top (a new frozen field; the block field itself is untouched)
const POL = { ward: 0.2, comfort: 0.25, life: 0.4, luck: 0.3, swift: 0.2, nourish: 0.2 };
export function mergeField(f, add) {
  if (!add) return f;
  const asp = { ...(f.asp || {}) }; let gain = 0, dom = f.dominant, top = dom ? asp[dom] || 0 : 0;
  for (const a in add) { const v = +Math.min(1, (asp[a] || 0) + add[a]).toFixed(4); gain += (v - (asp[a] || 0)) * (POL[a] ?? 0.2); asp[a] = v; if (v > top) { top = v; dom = a; } }
  const good = +clamp((f.good || 0) + gain, 0, 1).toFixed(4);
  return Object.freeze({ ...f, asp: Object.freeze(asp), good, life: asp.life || 0, dominant: dom, mag: +Math.max(f.mag || 0, good, top).toFixed(4), polarity: +(good - (f.dark || 0)).toFixed(4), pets: true });
}
// what a place does to a pet's mood (0..1): good, comfort and life lift it, a dark place weighs on it
export function moodTarget(f, atHome) {
  if (!f) return atHome ? 0.6 : 0.5;
  const a = f.asp || {};
  return +clamp(0.45 + 0.25 * (f.good || 0) + 0.15 * (a.comfort || 0) + 0.1 * (a.life || 0) - 0.35 * (f.dark || 0) + (atHome ? 0.1 : 0), 0, 1).toFixed(3);
}

// ---------- knowing: the panel rows (glyphs only, revealed with the bond) ----------
const PIPS = 5;
export const pips = (v, n = PIPS) => { const k = Math.max(0, Math.min(n, Math.round(v * n))); return '●'.repeat(k) + '○'.repeat(n - k); };
export const GLYPH = { hearts: '♥', bond: 'ᚹ', temper: 'ᛞ', strength: 'ᚦ', speed: 'ᚱ', vitality: 'ᛒ', loyalty: 'ᚷ', jump: 'ᛇ', line: 'ᛟ', age: 'ᛜ', mood: 'ᛊ', home: 'ᚺ' };
// rows: [[glyph, value string, tint?]]; horses show their classic stats (health, speed, jump) as pips on the classic ranges
export function panelRows(e, p, { lifeShare = 0 } = {}) {
  const L = bondLevel(p.bond), rows = [], hpMax = e.maxHealth || e.def?.health || 10;
  rows.push([GLYPH.hearts, pips((e.health || 0) / hpMax), '#e05060']);
  rows.push([GLYPH.bond, pips(p.bond || 0), '#c8a8ff']);
  if (L >= 1) rows.push([GLYPH.mood, pips(p.happy ?? 0.5), '#e8c8a0']);
  if (L >= 2) rows.push([GLYPH.temper, pips(p.genome?.genes?.temperament ?? 0.5), '#e8802a']);
  if (L >= 3) {
    if (e.hs) { rows.push([GLYPH.vitality, pips((e.hs.health - 15) / 15), '#ff7ab0']); rows.push([GLYPH.speed, pips((e.hs.speed - 0.1125) / 0.225), '#7ae0ff']); rows.push([GLYPH.jump, pips((e.hs.jump - 0.4) / 0.6), '#f0e8d8']); }
    rows.push([GLYPH.strength, pips(p.genome?.genes?.strength ?? 0.5), '#ff5a3a']);
    if (!e.hs) rows.push([GLYPH.speed, pips(p.genome?.genes?.speed ?? 0.5), '#7ae0ff']);
  }
  if (L >= 4) { rows.push([GLYPH.vitality, pips(p.genome?.genes?.vitality ?? 0.5), '#6ad060']); rows.push([GLYPH.loyalty, pips(p.genome?.genes?.loyalty ?? 0.5), '#c0c0d8']); }
  if (L >= 5) {
    const q = (p.genome?.quirks || []).map(k => QUIRKS[k]?.glyph || '?').join(' ');
    if (q) rows.push(['ᛉ', q, '#d8d0c0']);
    rows.push([GLYPH.line, '᛫'.repeat(Math.min(9, (p.genome?.gen || 0) + 1)), '#a08a60']);
    rows.push([GLYPH.age, pips(lifeShare), '#9a9a9a']);
  }
  if (p.home) rows.push([GLYPH.home, '', '#e8c8a0']);
  return rows;
}
export { GENES, hasQuirk };
