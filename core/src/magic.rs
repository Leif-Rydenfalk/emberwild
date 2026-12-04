//! Procedural dark-fantasy magic: schools, runes, catalysts, curses, hidden synergies, world-seed forgotten
//! enchantments and deep active/passive/reactive abilities. Pure, deterministic, allocation-free hot paths.
//! Every generator is a function of (world_seed, item/ability seed, small enums) so it can run on demand
//! (nothing is generated at boot). Flat C ABI: results land in a static f32 out buffer read by
//! `src/magic/procgen.js` (copy out immediately; the buffer address is stable but wasm memory may grow).
//!
//! Layouts (f32 slots, integers are exact below 2^24):
//!   enchant  [0]potency [1]instability [2]primary [3]secondary(255 none) [4]nRunes [5]nCurses [6]synergyMask
//!            [7]forgotten(-1) [8]nameSeed [9]power [10]tier [11]nSyn | runes @12 (id,level,school)x6
//!            | curses @30 (id,severity)x3 | synergies @36 (id,bonus)x6      stride ENCH_STRIDE
//!   forgotten [0]school [1]rune a [2]rune b [3]rune c [4]nameSeed [5]era [6]power [7]cost-in-sanity
//!   ability  [0]kind(0 active,1 passive,2 reactive) [1]effect [2]trigger [3]magnitude [4]resource [5]cost
//!            [6]cooldown [7]range [8]duration [9]shape [10]nMods [11..13]mods [14]school [15]nameSeed
//!            [16]power [17]tier [18]prereqA [19]prereqB                  stride ABIL_STRIDE

pub const SCHOOLS: usize = 8;
pub const RUNES: usize = 32;
pub const CATALYSTS: usize = 12;
pub const CURSES: usize = 16;
pub const EFFECTS: usize = SCHOOLS * 8;
pub const MODS: usize = 10;
pub const FORGOTTEN: usize = 7;
pub const ENCH_STRIDE: usize = 48;
pub const ABIL_STRIDE: usize = 20;

/// Opposed pairs: Bone<->Verdant, Blood<->Rime, Hex<->Ember, Umbral<->Eldritch(void)... (index xor 1 pairs below)
pub const fn opposed(s: usize) -> usize { s ^ 1 }

#[derive(Clone, Copy)]
pub struct Rng(u64);
impl Rng {
    pub fn new(a: u32, b: u32, c: u32) -> Rng {
        let mut r = Rng(((a as u64) << 32 | b as u64) ^ (c as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15));
        r.next(); r.next(); r
    }
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    pub fn f(&mut self) -> f32 { (self.next() >> 40) as f32 / 16_777_216.0 }
    pub fn below(&mut self, n: u32) -> u32 { ((self.next() >> 33) % n.max(1) as u64) as u32 }
    pub fn chance(&mut self, p: f32) -> bool { self.f() < p }
}

/// Stateless pair hash used for world-seeded hidden relations.
pub fn h3(a: u32, b: u32, c: u32) -> u32 { (Rng::new(a, b, c).next() >> 32) as u32 }

// item classes: 0 weapon, 1 armor, 2 tool, 3 trinket
pub fn rune_school(r: usize) -> usize { r / 4 }
pub fn rune_fits(r: usize, class: u32) -> bool { (r as u32 * 5 + class) % 4 != 3 || class == 3 }
fn rune_base(r: usize) -> f32 { 0.7 + ((r * 37 + 11) % 13) as f32 / 13.0 * 0.8 }

/// (school bias or 255, potency mul, curse risk, depth bonus runes)
const CATALYST: [(u8, f32, f32, u8); CATALYSTS] = [
    (255, 1.00, 0.02, 0), // 0 plain ash
    (0, 1.10, 0.10, 0),   // 1 grave dust
    (1, 1.15, 0.18, 0),   // 2 clotted blood
    (2, 1.10, 0.15, 0),   // 3 hag-hair
    (3, 1.05, 0.08, 0),   // 4 umbral pearl
    (4, 1.20, 0.12, 0),   // 5 pyre cinder
    (5, 1.10, 0.06, 0),   // 6 rime shard
    (6, 1.10, 0.07, 0),   // 7 rot-spore
    (7, 1.25, 0.22, 0),   // 8 void-glass
    (255, 1.40, 0.40, 0), // 9 martyr's tooth (costly)
    (255, 1.15, 0.10, 1), // 10 deep-vein salt (extra rune slot)
    (255, 1.55, 0.55, 1), // 11 relic dust (forgotten lure)
];

/// curse: (school tie, severity-weighted malus domain 0 hp,1 sanity,2 durability,3 speed)

pub fn forgotten_def(ws: u32, k: usize) -> [f32; 8] {
    let mut r = Rng::new(ws, 0xF0_6077, k as u32);
    let school = (r.below(SCHOOLS as u32) as usize + k) % SCHOOLS;
    // three distinct runes, mostly from the school, so rediscovery is a puzzle not a lottery
    let mut runes = [0usize; 3];
    let mut i = 0;
    while i < 3 {
        let cand = if r.chance(0.7) { school * 4 + r.below(4) as usize } else { r.below(RUNES as u32) as usize };
        if !runes[..i].contains(&cand) { runes[i] = cand; i += 1; }
    }
    runes.sort();
    [school as f32, runes[0] as f32, runes[1] as f32, runes[2] as f32,
     (r.next() >> 40) as f32, (r.below(900) + 100) as f32, 1.8 + r.f() * 1.2, 4.0 + r.f() * 10.0]
}

pub struct Ench {
    pub potency: f32, pub instab: f32, pub primary: usize, pub secondary: usize, pub n_runes: usize,
    pub runes: [(u8, u8); 6], pub n_curses: usize, pub curses: [(u8, u8); 3], pub syn_mask: u32,
    pub syns: [(u8, f32); 6], pub n_syn: usize, pub forgotten: i32, pub name_seed: u32, pub power: f32, pub tier: u32,
}

pub fn gen_enchant(ws: u32, item_seed: u32, class: u32, tier: u32, catalyst: u32, force_forgotten: i32) -> Ench {
    let tier = tier.min(4);
    let cat = CATALYST[(catalyst as usize).min(CATALYSTS - 1)];
    let mut r = Rng::new(ws ^ 0xE_C4A7, item_seed, class * 16 + tier);
    let n_runes = (1 + tier as usize + cat.3 as usize).min(6);
    let primary = if cat.0 != 255 && r.chance(0.8) { cat.0 as usize } else { r.below(SCHOOLS as u32) as usize };
    let secondary = if n_runes >= 3 && r.chance(0.5) { let s = if r.chance(0.35) { opposed(primary) } else { r.below(SCHOOLS as u32) as usize }; if s == primary { 255 } else { s } } else { 255 };
    let mut e = Ench { potency: 0.0, instab: 0.0, primary, secondary, n_runes, runes: [(0, 0); 6], n_curses: 0,
        curses: [(0, 0); 3], syn_mask: 0, syns: [(0, 0.0); 6], n_syn: 0, forgotten: -1, name_seed: 0, power: 0.0, tier };
    let mut have = [false; RUNES];
    let mut i = 0usize;
    // a "forgotten" lure forces its three runes in first
    let lure = if force_forgotten >= 0 { Some(force_forgotten as usize % FORGOTTEN) } else if catalyst == 11 && tier >= 3 && r.chance(0.5) { Some(r.below(FORGOTTEN as u32) as usize) } else { None };
    if let Some(k) = lure {
        let d = forgotten_def(ws, k);
        for j in 1..4 { if i < 6 { let id = d[j] as usize; have[id] = true; e.runes[i] = (id as u8, 1); i += 1; } }
    }
    let mut guard = 0;
    while i < n_runes.max(i.min(6)) && i < 6 && guard < 200 {
        guard += 1;
        let roll = r.f();
        let sch = if roll < 0.65 { primary } else if roll < 0.85 && secondary != 255 { secondary } else { r.below(SCHOOLS as u32) as usize };
        let id = sch * 4 + r.below(4) as usize;
        if have[id] || !rune_fits(id, class) { continue; }
        have[id] = true; e.runes[i] = (id as u8, 1); i += 1;
    }
    e.n_runes = i;
    for k in 0..i {
        let lv = 1 + r.below(tier + 1 + (cat.1 > 1.3) as u32).min(4) as u8;
        e.runes[k].1 = lv.min(5);
    }
    // base potency
    let mut p = 0.0;
    for k in 0..i { p += rune_base(e.runes[k].0 as usize) * (0.6 + 0.4 * e.runes[k].1 as f32); }
    p *= cat.1;
    // synergies
    let mut per_school = [0u32; SCHOOLS];
    for k in 0..i { per_school[rune_school(e.runes[k].0 as usize)] += 1; }
    let add = |e: &mut Ench, id: u8, bonus: f32, p: &mut f32| { if e.n_syn < 6 { e.syns[e.n_syn] = (id, bonus); e.n_syn += 1; e.syn_mask |= 1 << id.min(31); *p *= 1.0 + bonus; } };
    for s in 0..SCHOOLS { if per_school[s] >= 3 { add(&mut e, s as u8, 0.25, &mut p); } }   // 0..7: resonance of school s
    for s in (0..SCHOOLS).step_by(2) { if per_school[s] > 0 && per_school[s + 1] > 0 { add(&mut e, 8 + (s / 2) as u8, 0.4, &mut p); e.instab += 0.3; } } // 8..11 duality
    if cat.0 != 255 && cat.0 as usize == primary { add(&mut e, 12, 0.15, &mut p); }   // catalyst attunement
    for a in 0..i { for b in a + 1..i {                                                 // hidden world-seeded pair synergies 13..
        let (x, y) = (e.runes[a].0 as u32, e.runes[b].0 as u32);
        let hh = h3(ws, x.min(y), x.max(y) + 1000);
        if hh % 9 == 0 { add(&mut e, 13 + ((hh >> 8) % 12) as u8, 0.1 + ((hh >> 16) % 20) as f32 / 100.0, &mut p); }
    } }
    // curses: instability from catalyst risk, mixed schools and sheer ambition; curses bind extra power
    let mixed = per_school.iter().filter(|&&n| n > 0).count() as f32 - 1.0;
    e.instab += cat.2 + 0.05 * mixed.max(0.0) + 0.03 * i as f32 + 0.04 * e.runes[..i].iter().map(|r| r.1 as f32).sum::<f32>() * 0.25;
    let mut nc = 0;
    while nc < 3 && r.chance((e.instab - 0.15 * nc as f32).clamp(0.0, 0.9)) {
        let c = if r.chance(0.5) { primary * 2 + r.below(2) as usize } else { r.below(CURSES as u32) as usize };
        if e.curses[..nc].iter().any(|x| x.0 as usize == c) { break; }
        let sev = 1 + r.below(3) as u8;
        e.curses[nc] = (c as u8, sev); nc += 1;
        p *= 1.0 + 0.1 * sev as f32;
    }
    e.n_curses = nc;
    // forgotten manifestation: all three runes present
    for k in 0..FORGOTTEN {
        let d = forgotten_def(ws, k);
        if (1..4).all(|j| have[d[j] as usize]) { e.forgotten = k as i32; p *= d[6]; break; }
    }
    e.potency = p; e.name_seed = r.next() as u32;
    e.power = p * (1.0 + 0.3 * e.n_syn as f32) / (1.0 + 0.5 * e.instab);
    e
}

static mut OUT: [f32; ABIL_STRIDE * 64] = [0.0; ABIL_STRIDE * 64];
fn out() -> &'static mut [f32] { unsafe { &mut *core::ptr::addr_of_mut!(OUT) } }

/// kind-weighted ability from a seed, power budget bound to tier.
pub fn gen_ability(ws: u32, school: u32, tier: u32, seed: u32, o: &mut [f32]) {
    let school = (school as usize) % SCHOOLS;
    let tier = tier.min(4);
    let mut r = Rng::new(ws ^ 0xAB11, seed, school as u32 * 8 + tier);
    let kind = { let x = r.f(); if x < 0.55 { 0 } else if x < 0.8 { 1 } else { 2 } };
    let effect = school * 8 + r.below(8) as usize;
    let nm = if tier >= 1 { 1 + (tier >= 3) as usize + (tier == 4 && r.chance(0.5)) as usize } else { 0 };
    let mut mods = [255u32; 3];
    for i in 0..nm { loop { let m = r.below(MODS as u32); if !mods[..i].contains(&m) { mods[i] = m; break; } } }
    let budget = 10.0 * (1.0 + 0.8 * tier as f32);
    let mut cost_scale = 1.0; let mut mag_scale = 1.0; let mut dur_scale = 1.0;
    let mut sanity = false;
    for &m in &mods { match m {
        0 => { mag_scale *= 1.1; }                       // piercing
        1 => { dur_scale *= 1.6; mag_scale *= 0.85; }     // lingering
        2 => { mag_scale *= 0.9; cost_scale *= 0.8; }     // siphon (refund)
        3 => { mag_scale *= 1.4; sanity = true; }         // volatile
        4 => { mag_scale *= 0.7; cost_scale *= 1.2; }     // split
        5 => { mag_scale *= 0.8; dur_scale *= 1.3; }      // echoing
        6 => { mag_scale *= 1.25; cost_scale *= 1.15; }   // ravenous
        7 => { cost_scale *= 0.7; mag_scale *= 0.9; }     // veiled
        8 => { mag_scale *= 1.3; sanity = true; }         // unstable
        9 => { mag_scale *= 1.15; cost_scale *= 0.9; dur_scale *= 1.1; } // ward-bound
        _ => {} } }
    let shape = r.below(6);
    let resource = if sanity { 3 } else if school == 1 { 1 } else if school == 0 || school == 6 { 2 } else { 0 };
    let cost = (budget * 0.5 * cost_scale * (0.8 + r.f() * 0.4)).max(1.0);
    let cooldown = if kind == 1 { 0.0 } else { 2.0 + r.f() * 14.0 * (1.0 + 0.2 * tier as f32) };
    let mag = budget * mag_scale * (0.85 + r.f() * 0.3) * (if kind == 1 { 0.45 } else { 1.0 }) * (1.0 + cooldown * 0.03);
    o[0] = kind as f32; o[1] = effect as f32; o[2] = if kind == 0 { 255.0 } else { r.below(8) as f32 }; o[3] = mag;
    o[4] = resource as f32; o[5] = if kind == 1 { 0.0 } else { cost }; o[6] = cooldown;
    o[7] = if shape == 4 { 0.0 } else { 4.0 + r.f() * 20.0 }; o[8] = (1.0 + r.f() * 9.0) * dur_scale; o[9] = shape as f32;
    o[10] = nm as f32; for i in 0..3 { o[11 + i] = if mods[i] == 255 { -1.0 } else { mods[i] as f32 }; }
    o[14] = school as f32; o[15] = (r.next() >> 40) as f32; o[16] = mag / (1.0 + cost * 0.02 + cooldown * 0.03); o[17] = tier as f32;
    o[18] = -1.0; o[19] = -1.0;
}

/// A tradition's ability tree: node i unlocks from up to two earlier nodes; tier rises with depth.
pub fn gen_tree(ws: u32, tradition: u32, n: usize, o: &mut [f32]) {
    let n = n.min(64);
    let school = tradition % SCHOOLS as u32;
    let mut r = Rng::new(ws ^ 0x7EE, tradition, n as u32);
    for i in 0..n {
        let tier = ((i * 5) / n.max(1)).min(4) as u32;
        let seed = (r.next() >> 32) as u32;
        let b = &mut o[i * ABIL_STRIDE..(i + 1) * ABIL_STRIDE];
        gen_ability(ws, school, tier, seed, b);
        if i > 0 {
            b[18] = r.below(i as u32) as f32;
            b[19] = if i > 2 && r.chance(0.4) { r.below(i as u32) as f32 } else { -1.0 };
            if b[19] == b[18] { b[19] = -1.0; }
        }
    }
}

// ---------------- C ABI ----------------
#[no_mangle] pub extern "C" fn magic_out() -> *const f32 { out().as_ptr() }
#[no_mangle] pub extern "C" fn magic_counts(i: u32) -> u32 { [SCHOOLS, RUNES, CATALYSTS, CURSES, EFFECTS, MODS, FORGOTTEN, ENCH_STRIDE, ABIL_STRIDE][(i as usize).min(8)] as u32 }
fn fill_ench(o: &mut [f32], e: &Ench) {
    for v in o[..ENCH_STRIDE].iter_mut() { *v = 0.0; }
    o[0] = e.potency; o[1] = e.instab; o[2] = e.primary as f32; o[3] = e.secondary as f32; o[4] = e.n_runes as f32;
    o[5] = e.n_curses as f32; o[6] = e.syn_mask as f32; o[7] = e.forgotten as f32; o[8] = (e.name_seed >> 8) as f32;
    o[9] = e.power; o[10] = e.tier as f32; o[11] = e.n_syn as f32;
    for i in 0..e.n_runes { o[12 + i * 3] = e.runes[i].0 as f32; o[13 + i * 3] = e.runes[i].1 as f32; o[14 + i * 3] = rune_school(e.runes[i].0 as usize) as f32; }
    for i in 0..e.n_curses { o[30 + i * 2] = e.curses[i].0 as f32; o[31 + i * 2] = e.curses[i].1 as f32; }
    for i in 0..e.n_syn { o[36 + i * 2] = e.syns[i].0 as f32; o[37 + i * 2] = e.syns[i].1; }
}
#[no_mangle] pub extern "C" fn magic_enchant(ws: u32, item: u32, class: u32, tier: u32, catalyst: u32, force_forgotten: i32) -> u32 {
    fill_ench(out(), &gen_enchant(ws, item, class, tier, catalyst, force_forgotten)); ENCH_STRIDE as u32
}
/// batch: n enchants for consecutive item seeds (loot tables, shop stock), record k at k*ENCH_STRIDE
#[no_mangle] pub extern "C" fn magic_enchant_batch(ws: u32, item0: u32, n: u32, class: u32, tier: u32, catalyst: u32) -> u32 {
    let n = (n as usize).min(out().len() / ENCH_STRIDE);
    for k in 0..n { fill_ench(&mut out()[k * ENCH_STRIDE..], &gen_enchant(ws, item0.wrapping_add(k as u32), class, tier, catalyst, -1)); }
    n as u32
}
#[no_mangle] pub extern "C" fn magic_forgotten(ws: u32, k: u32) -> u32 { let d = forgotten_def(ws, k as usize % FORGOTTEN); out()[..8].copy_from_slice(&d); 8 }
#[no_mangle] pub extern "C" fn magic_ability(ws: u32, school: u32, tier: u32, seed: u32) -> u32 { gen_ability(ws, school, tier, seed, &mut out()[..ABIL_STRIDE]); ABIL_STRIDE as u32 }
#[no_mangle] pub extern "C" fn magic_tree(ws: u32, tradition: u32, n: u32) -> u32 { let n = (n as usize).min(64); gen_tree(ws, tradition, n, out()); n as u32 }

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn deterministic() {
        let a = gen_enchant(42, 7, 0, 3, 5, -1); let b = gen_enchant(42, 7, 0, 3, 5, -1);
        assert_eq!(a.potency, b.potency); assert_eq!(a.runes, b.runes);
    }
    #[test] fn world_seed_changes_forgotten() {
        assert_ne!(forgotten_def(1, 0), forgotten_def(2, 0));
        for k in 0..FORGOTTEN { let d = forgotten_def(9, k); assert!(d[1] < d[2] && d[2] < d[3]); }
    }
    #[test] fn forgotten_manifests() {
        for k in 0..FORGOTTEN { let e = gen_enchant(77, 3, 0, 4, 11, k as i32); assert_eq!(e.forgotten, k as i32); }
    }
    #[test] fn runes_distinct_and_fit() {
        for s in 0..400 { let e = gen_enchant(5, s, s % 4, s % 5, s % 12, -1);
            for i in 0..e.n_runes { for j in i + 1..e.n_runes { assert_ne!(e.runes[i].0, e.runes[j].0); } }
            assert!(e.n_runes >= 1 && e.n_runes <= 6 && e.potency > 0.0 && e.n_curses <= 3); }
    }
    #[test] fn tier_scales_power() {
        let avg = |t| (0..300).map(|s| gen_enchant(11, s, 0, t, 0, -1).power).sum::<f32>() / 300.0;
        assert!(avg(4) > avg(2) && avg(2) > avg(0), "{} {} {}", avg(0), avg(2), avg(4));
    }
    #[test] fn abilities_bounded_and_tree_connected() {
        let mut o = vec![0f32; ABIL_STRIDE * 64];
        gen_tree(3, 5, 40, &mut o);
        for i in 0..40 { let b = &o[i * ABIL_STRIDE..]; assert!(b[3] > 0.0 && b[16].is_finite() && b[16] < 200.0);
            if i > 0 { assert!((b[18] as usize) < i); } else { assert_eq!(b[18], -1.0); } }
        let t4 = |s| { let mut a = [0f32; ABIL_STRIDE]; gen_ability(1, 2, 4, s, &mut a); a[16] };
        let t0 = |s| { let mut a = [0f32; ABIL_STRIDE]; gen_ability(1, 2, 0, s, &mut a); a[16] };
        assert!((0..100).map(t4).sum::<f32>() > (0..100).map(t0).sum::<f32>());
    }
    #[test] fn synergies_fire() {
        let n = (0..500).filter(|&s| gen_enchant(1, s, 0, 4, 0, -1).n_syn > 0).count();
        assert!(n > 100, "{}", n);
    }
}
