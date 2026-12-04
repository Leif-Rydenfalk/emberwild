//! Deterministic procedural world history, generated on demand (nothing at boot): dynasties, rulers, relics,
//! ruins (coherent with the dynasty that built and lost them), plus the composable item Property kernel
//! (provenance, scars, tempers, blessings, curses, affinities) that folds into combat/craft/enchant/trade/villager
//! multipliers. Every record is a pure function of (world_seed, indices): O(1) per record, no sequential state.
//! Flat C ABI; results are in a static f32 buffer (`lore_out`). Layouts documented per function.
use crate::magic::{Rng, SCHOOLS};

pub const CULTURES: u32 = 8;
pub const CAUSES: u32 = 8;       // 0 conquest 1 plague 2 curse 3 famine 4 schism 5 sorcery 6 flood/quake 7 vanished
pub const RELIC_KINDS: u32 = 12;
pub const RELICS_PER: u32 = 3;
pub const ERA: f32 = 160.0;
pub const LORE_STRIDE: usize = 16;

pub struct Dyn { pub founded: f32, pub fell: f32, pub culture: u32, pub rulers: u32, pub x: f32, pub z: f32,
    pub cause: u32, pub rival: i32, pub school: u32, pub name_seed: u32, pub radius: f32, pub wealth: f32, pub piety: f32, pub cruelty: f32 }

/// closed-form per dynasty: no dependency on its neighbours except the rival lookup, which only reads dyn_span.
fn dyn_span(ws: u32, i: u32) -> (f32, f32) {
    let mut r = Rng::new(ws ^ 0xD1_7A57, i, 1);
    let founded = i as f32 * ERA + r.below(90) as f32;
    (founded, founded + 90.0 + r.below(290) as f32)
}
pub fn dynasty(ws: u32, i: u32, n: u32) -> Dyn {
    let (founded, fell) = dyn_span(ws, i);
    let mut r = Rng::new(ws ^ 0xD1_7A57, i, 2);
    let ang = i as f32 * 2.399_963 + r.f() * 0.6;
    let dist = 300.0 + r.f() * 1500.0;
    // rival: nearest-in-time other dynasty whose life overlaps ours (conquest needs one)
    let mut rival = -1i32;
    for d in [1i32, -1, 2, -2] {
        let j = i as i32 + d;
        if j < 0 || j >= n as i32 { continue; }
        let (f2, e2) = dyn_span(ws, j as u32);
        if f2 < fell && e2 > founded { rival = j; break; }
    }
    let mut cause = r.below(CAUSES);
    if cause == 0 && rival < 0 { cause = 4 + r.below(4); }
    if cause == 0 && rival >= 0 && rival < i as i32 { cause = 1; } // an older rival cannot conquer a younger realm... plague instead
    Dyn { founded, fell, culture: r.below(CULTURES), rulers: 2 + r.below(6), x: ang.cos() * dist, z: ang.sin() * dist, cause, rival,
        school: r.below(SCHOOLS as u32), name_seed: (r.next() >> 40) as u32, radius: 80.0 + r.f() * 260.0,
        wealth: r.f(), piety: r.f(), cruelty: r.f() }
}

/// reign k of dynasty i partitions [founded, fell]; returns (start, end, name_seed, trait 0..7, fate 0..5)
pub fn ruler(ws: u32, i: u32, k: u32, n: u32) -> (f32, f32, u32, u32, u32) {
    let d = dynasty(ws, i, n);
    let mut w = [0f32; 8]; let mut r = Rng::new(ws ^ 0x401E, i, 3); let mut tot = 0.0;
    for j in 0..d.rulers as usize { w[j] = 0.4 + r.f(); tot += w[j]; }
    let span = d.fell - d.founded; let k = k.min(d.rulers - 1);
    let mut s = d.founded; for j in 0..k as usize { s += span * w[j] / tot; }
    let e = if k + 1 == d.rulers { d.fell } else { s + span * w[k as usize] / tot };
    let mut rr = Rng::new(ws ^ 0x401E, i, 100 + k);
    let fate = if k + 1 == d.rulers { 5 } else { rr.below(5) }; // last ruler's fate is the fall
    (s, e, (rr.next() >> 40) as u32, rr.below(8), fate)
}

pub fn present_year(ws: u32, n: u32) -> f32 { let (_, e) = dyn_span(ws, n.saturating_sub(1)); e + 200.0 + (ws % 120) as f32 }

pub struct Relic { pub kind: u32, pub year: f32, pub maker: u32, pub school: u32, pub ench_seed: u32, pub tier: u32,
    pub props: [u32; 3], pub state: u32, pub x: f32, pub z: f32, pub name_seed: u32 }
pub fn relic(ws: u32, i: u32, k: u32, n: u32) -> Relic {
    let d = dynasty(ws, i, n);
    let mut r = Rng::new(ws ^ 0x2E71C, i, k);
    let maker = r.below(d.rulers);
    let (rs, re, _, tr, _) = ruler(ws, i, maker, n);
    let year = rs + (re - rs) * r.f();
    // properties follow history: provenance from culture, scar from the fall, blessing/curse from the ruler's nature
    let prov = d.culture;                                  // provenance ids 0..7 (culture-keyed)
    let scar = 8 + d.cause;                                // scar ids 8..15 (cause-keyed)
    let third = if tr < 4 { 24 + tr } else { 32 + (tr - 4) };   // blessing 24..31 (benevolent) / curse 32..39
    let state = { let x = r.f(); if x < 0.35 { 1 } else if x < 0.6 { 2 } else if x < 0.85 { 0 } else { 3 } }; // 1 in ruin, 2 scattered, 0 lost, 3 destroyed
    let off = if state == 2 { 150.0 + r.f() * 700.0 } else { d.radius * 0.3 * r.f() };
    let a = r.f() * 6.283;
    Relic { kind: r.below(RELIC_KINDS), year, maker, school: d.school, ench_seed: (r.next() >> 32) as u32, tier: 2 + r.below(3),
        props: [prov, scar, third], state, x: d.x + a.cos() * off, z: d.z + a.sin() * off, name_seed: (r.next() >> 40) as u32 }
}

/// ruin [x,z,kind,age,decay,hazard,relicsLeft,inscSeed,curseLevel,dyn,floors,sealed,culture,school,fellYear,cause]
pub fn ruin(ws: u32, i: u32, n: u32, o: &mut [f32]) {
    let d = dynasty(ws, i, n); let now = present_year(ws, n);
    let mut r = Rng::new(ws ^ 0x2017, i, 4);
    let age = (now - d.fell).max(1.0);
    let decay = (age / 900.0).min(1.0) * (0.7 + r.f() * 0.3);
    let kind = if d.piety > 0.65 { 0 } else if d.wealth > 0.65 { 1 } else if d.cruelty > 0.6 { 2 } else { 3 + r.below(2) }; // 0 temple 1 keep 2 dungeon-citadel 3 barrow 4 hamlet
    let left = (0..RELICS_PER).filter(|&k| relic(ws, i, k, n).state == 1).count() as f32;
    let curse = if d.cause == 2 || d.cause == 5 { 1.0 + r.f() * 2.0 } else { d.cruelty * r.f() };
    o[0] = d.x; o[1] = d.z; o[2] = kind as f32; o[3] = age; o[4] = decay; o[5] = d.cause as f32; o[6] = left; o[7] = (r.next() >> 40) as f32;
    o[8] = curse; o[9] = i as f32; o[10] = 1.0 + (d.wealth * 3.0).floor() + (kind == 2) as u32 as f32 * 2.0; o[11] = (d.cause == 5 || d.cause == 2) as u32 as f32;
    o[12] = d.culture as f32; o[13] = d.school as f32; o[14] = d.fell; o[15] = d.rival as f32;
}

/// coherence audit: returns number of violations (0 means the history is self-consistent)
pub fn validate(ws: u32, n: u32) -> u32 {
    let mut bad = 0;
    for i in 0..n {
        let d = dynasty(ws, i, n);
        if !(d.fell > d.founded + 80.0) { bad += 1; }
        if d.cause == 0 && d.rival < 0 { bad += 1; }
        let mut prev_end = d.founded;
        for k in 0..d.rulers {
            let (s, e, _, _, _) = ruler(ws, i, k, n);
            if (s - prev_end).abs() > 0.01 || e < s { bad += 1; }
            prev_end = e;
        }
        if (prev_end - d.fell).abs() > 0.01 { bad += 1; }
        for k in 0..RELICS_PER {
            let rl = relic(ws, i, k, n);
            let (rs, re, _, _, _) = ruler(ws, i, rl.maker, n);
            if rl.year < rs - 0.01 || rl.year > re + 0.01 { bad += 1; }
            if rl.year >= present_year(ws, n) { bad += 1; }
        }
        if d.rival >= 0 { let (f2, e2) = dyn_span(ws, d.rival as u32); if !(f2 < d.fell && e2 > d.founded) { bad += 1; } }
    }
    bad
}

// ---------------- properties ----------------
// axes: 0 damage 1 defence 2 craft 3 enchant-capacity 4 trade value 5 villager regard 6 durability   (percent)
pub const AXES: usize = 7;
pub const PROP_COUNT: usize = 56;
/// ids: 0-7 provenance, 8-15 scars, 16-23 tempers, 24-31 blessings, 32-39 curses, 40-47 affinities(school), 48-55 oddities
pub const PROP: [[i8; AXES]; PROP_COUNT] = [
    // provenance: war-forged royal grave-wrought pilgrim smuggled heirloom tribute salvaged
    [10, 0, 0, 0, -5, -5, 5], [0, 0, 10, 5, 20, 10, 5], [0, 0, 0, 15, -20, -25, 0], [0, 5, 0, 5, 5, 20, 0],
    [0, 0, 0, 0, 15, -20, -5], [0, 0, 5, 5, 25, 15, 5], [0, 0, 0, 0, 10, 10, 0], [0, 0, -10, 0, -15, 0, -10],
    // scars: cracked charred bloodstained rust-eaten frostbitten gnawed soot-black notched
    [0, 0, -10, 0, -20, 0, -20], [5, 0, 0, 5, -10, -5, -5], [10, 0, 0, 5, -5, -20, 0], [-5, -5, 0, 0, -15, 0, -25],
    [0, 5, 0, 10, -10, 0, -5], [0, 0, -5, 0, -15, -5, -10], [0, 0, 5, 0, -10, 0, 0], [5, 0, 5, 0, 5, 5, -5],
    // tempers: keen stout supple hard quicksilver heavy balanced hungering
    [15, 0, 0, 0, 5, 0, -5], [0, 15, 0, 0, 5, 0, 10], [0, 8, 10, 0, 5, 0, 0], [8, 8, 0, 0, 0, 0, 15],
    [10, 0, 5, 0, 0, 0, -10], [12, 5, -5, 0, 0, 0, 10], [5, 5, 10, 5, 10, 0, 0], [20, 0, 0, 10, -10, -15, -10],
    // blessings: hallowed dawn-kissed oathbound gentle-hand hearth-warm saint's-mark lucky pilgrim-borne
    [5, 10, 0, 15, 10, 25, 5], [10, 0, 0, 10, 10, 15, 0], [5, 5, 5, 10, 5, 20, 10], [0, 5, 10, 5, 5, 20, 5],
    [0, 8, 5, 5, 10, 25, 5], [8, 8, 0, 20, 15, 30, 0], [5, 0, 5, 5, 20, 10, 0], [0, 5, 0, 10, 10, 15, 10],
    // curses: hungering-dark whispering widow-made rotten-heart betrayer's cold-grip blood-debt hollow
    [15, 0, 0, 10, -20, -30, -10], [5, 0, 0, 20, -10, -20, 0], [10, 0, 0, 5, -25, -35, 0], [0, -10, 0, 5, -20, -25, -15],
    [10, 0, 0, 0, -30, -40, 0], [0, 5, 0, 15, -15, -20, -5], [20, 0, 0, 5, -35, -45, -10], [0, -5, 0, 25, -10, -15, -20],
    // affinities (one per school): bone blood hex umbral ember rime verdant void
    [5, 0, 0, 10, 0, -5, 0], [10, 0, 0, 5, 0, -10, 0], [0, 0, 0, 15, -5, -5, 0], [0, 5, 0, 10, 0, -5, 0],
    [12, 0, 5, 5, 0, 0, -5], [0, 12, 0, 5, 0, 0, 5], [0, 0, 10, 5, 5, 10, 0], [5, 5, 0, 20, -10, -10, -5],
    // oddities: weeping silvered warm-to-touch humming ash-sweet sleepless feather-light grave-heavy
    [0, 0, 0, 8, 10, 5, 0], [0, 5, 0, 5, 15, 5, 0], [0, 0, 0, 0, 5, 10, 0], [0, 0, 0, 12, 5, 0, 0],
    [0, 0, 5, 0, 5, 10, 0], [5, 0, 0, 0, 5, -5, 5], [0, 0, 0, 0, 0, 0, 10], [10, 0, 0, 0, -5, -10, 10],
];
pub fn prop_cat(id: usize) -> usize { id / 8 }
pub const BLESS: core::ops::Range<usize> = 24..32;
pub const CURSE: core::ops::Range<usize> = 32..40;

/// Fold properties to per-axis multipliers (1+x, soft-capped); context 0 combat 1 craft 2 enchant 3 trade 4 villager.
/// `school` (255 none) amplifies a matching affinity 1.5x; blessing+curse together make a "hallowed scar":
/// part cancels, leaving enchant capacity.  `ench_bonus` = capacity delta for the enchant kernel.
pub fn fold(ids: &[u8], school: u32) -> ([f32; AXES], f32) {
    let mut acc = [0f32; AXES];
    let (mut b, mut c) = (0, 0);
    for &id in ids {
        let id = id as usize; if id >= PROP_COUNT { continue; }
        let mut m = 1.0;
        if (40..48).contains(&id) && (id - 40) as u32 == school { m = 1.5; }
        if BLESS.contains(&id) { b += 1; } if CURSE.contains(&id) { c += 1; }
        for a in 0..AXES { acc[a] += PROP[id][a] as f32 / 100.0 * m; }
    }
    if b > 0 && c > 0 { // hallowed scar: dampen the stronger half, grow capacity
        for a in [0usize, 4, 5] { acc[a] *= 0.7; } acc[3] += 0.1 * b.min(c) as f32;
    }
    // soft cap: x / (1 + |x|/1.2)
    for a in 0..AXES { acc[a] = acc[a] / (1.0 + acc[a].abs() / 1.2); }
    let mut o = [1f32; AXES]; for a in 0..AXES { o[a] = 1.0 + acc[a]; }
    (o, acc[3])
}
pub fn context_score(m: &[f32; AXES], ctx: u32) -> f32 {
    let w: [f32; AXES] = match ctx { 0 => [0.5, 0.3, 0.0, 0.0, 0.0, 0.0, 0.2], 1 => [0.0, 0.0, 0.6, 0.0, 0.0, 0.0, 0.4],
        2 => [0.0, 0.0, 0.1, 0.9, 0.0, 0.0, 0.0], 3 => [0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0], _ => [0.0, 0.0, 0.0, 0.0, 0.2, 0.8, 0.0] };
    (0..AXES).map(|a| w[a] * m[a]).sum()
}

/// roll a coherent property set for loot: one provenance, 0-2 scars, 0-1 temper, blessing or curse by `align` (-1..1), school affinity
pub fn roll_props(ws: u32, item: u32, align: f32, wear: f32, out: &mut [u8; 6]) -> usize {
    let mut r = Rng::new(ws ^ 0x5009, item, 7); let mut n = 0;
    out[n] = r.below(8) as u8; n += 1;
    if r.chance(wear) { out[n] = 8 + r.below(8) as u8; n += 1; }
    if r.chance(0.4) { out[n] = 16 + r.below(8) as u8; n += 1; }
    let x = r.f();
    if x < 0.18 + 0.2 * align.max(0.0) { out[n] = 24 + r.below(8) as u8; n += 1; }
    else if x < 0.3 + 0.2 * (-align).max(0.0) { out[n] = 32 + r.below(8) as u8; n += 1; }
    if r.chance(0.2) { out[n] = 40 + r.below(8) as u8; n += 1; }
    if n < 6 && r.chance(0.07) { out[n] = 48 + r.below(8) as u8; n += 1; }
    n
}

// ---------------- C ABI ----------------
static mut OUT: [f32; LORE_STRIDE * 128] = [0.0; LORE_STRIDE * 128];
static mut IN: [u8; 64] = [0; 64];
fn out() -> &'static mut [f32] { unsafe { &mut *core::ptr::addr_of_mut!(OUT) } }
#[no_mangle] pub extern "C" fn lore_out() -> *const f32 { out().as_ptr() }
#[no_mangle] pub extern "C" fn lore_in() -> *mut u8 { core::ptr::addr_of_mut!(IN) as *mut u8 }
#[no_mangle] pub extern "C" fn lore_const(i: u32) -> u32 { [CULTURES, CAUSES, RELIC_KINDS, RELICS_PER, PROP_COUNT as u32, AXES as u32, LORE_STRIDE as u32][(i as usize).min(6)] }
/// dynasty [founded,fell,culture,rulers,x,z,cause,rival,school,nameSeed,radius,wealth,piety,cruelty,present,index]
#[no_mangle] pub extern "C" fn lore_dynasty(ws: u32, i: u32, n: u32) -> u32 {
    let d = dynasty(ws, i, n); let o = out();
    o[..16].copy_from_slice(&[d.founded, d.fell, d.culture as f32, d.rulers as f32, d.x, d.z, d.cause as f32, d.rival as f32, d.school as f32, d.name_seed as f32,
        d.radius, d.wealth, d.piety, d.cruelty, present_year(ws, n), i as f32]); 16
}
/// ruler [start,end,nameSeed,trait,fate]
#[no_mangle] pub extern "C" fn lore_ruler(ws: u32, i: u32, k: u32, n: u32) -> u32 {
    let (s, e, ns, t, f) = ruler(ws, i, k, n); out()[..5].copy_from_slice(&[s, e, ns as f32, t as f32, f as f32]); 5
}
/// relic [kind,year,maker,school,enchSeed(24b),tier,prov,scar,third,state,x,z,nameSeed]
#[no_mangle] pub extern "C" fn lore_relic(ws: u32, i: u32, k: u32, n: u32) -> u32 {
    let r = relic(ws, i, k, n);
    out()[..13].copy_from_slice(&[r.kind as f32, r.year, r.maker as f32, r.school as f32, (r.ench_seed >> 8) as f32, r.tier as f32,
        r.props[0] as f32, r.props[1] as f32, r.props[2] as f32, r.state as f32, r.x, r.z, r.name_seed as f32]); 13
}
#[no_mangle] pub extern "C" fn lore_ruin(ws: u32, i: u32, n: u32) -> u32 { ruin(ws, i, n, out()); 16 }
#[no_mangle] pub extern "C" fn lore_validate(ws: u32, n: u32) -> u32 { validate(ws, n) }
/// nearest ruin to (x,z) among n dynasties -> out[0]=index, out[1]=distance
#[no_mangle] pub extern "C" fn lore_nearest_ruin(ws: u32, n: u32, x: f32, z: f32) -> u32 {
    let (mut bi, mut bd) = (0u32, f32::MAX);
    for i in 0..n { let d = dynasty(ws, i, n); let dd = ((d.x - x).powi(2) + (d.z - z).powi(2)).sqrt(); if dd < bd { bd = dd; bi = i; } }
    out()[0] = bi as f32; out()[1] = bd; 2
}
/// property ids written to lore_in(); out[0..7]=axis multipliers, out[7]=enchant bonus, out[8]=context score
#[no_mangle] pub extern "C" fn lore_props_fold(n: u32, school: u32, ctx: u32) -> u32 {
    let ids = unsafe { core::slice::from_raw_parts(core::ptr::addr_of!(IN) as *const u8, (n as usize).min(64)) };
    let (m, eb) = fold(ids, school); let o = out();
    o[..7].copy_from_slice(&m); o[7] = eb; o[8] = context_score(&m, ctx); 9
}
/// roll props for loot; ids appear at out[1..=n], out[0]=n
#[no_mangle] pub extern "C" fn lore_props_roll(ws: u32, item: u32, align: f32, wear: f32) -> u32 {
    let mut ids = [0u8; 6]; let n = roll_props(ws, item, align, wear, &mut ids);
    out()[0] = n as f32; for i in 0..n { out()[1 + i] = ids[i] as f32; } n as u32
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn history_is_coherent_for_many_worlds() {
        for ws in 0..300u32 { for n in [4, 9, 16] { assert_eq!(validate(ws.wrapping_mul(2654435761), n), 0, "ws {} n {}", ws, n); } }
    }
    #[test] fn deterministic_and_seed_sensitive() {
        let a = dynasty(1, 3, 10); let b = dynasty(1, 3, 10); let c = dynasty(2, 3, 10);
        assert_eq!(a.founded, b.founded); assert_ne!(a.name_seed, c.name_seed);
    }
    #[test] fn ruin_matches_dynasty() {
        let mut o = [0f32; 16]; ruin(5, 2, 8, &mut o); let d = dynasty(5, 2, 8);
        assert_eq!(o[0], d.x); assert_eq!(o[14], d.fell); assert!(o[3] > 0.0);
    }
    #[test] fn props_fold_rules() {
        let (m, _) = fold(&[24], 255); assert!(m[5] > 1.0);
        let (m, _) = fold(&[32], 255); assert!(m[5] < 1.0);
        let (_, e0) = fold(&[24], 255); let (_, e1) = fold(&[24, 32], 255); assert!(e1 > e0);
        let (a, _) = fold(&[44], 4); let (b, _) = fold(&[44], 0); assert!(a[0] > b[0]);
        let (huge, _) = fold(&[39; 20], 255); assert!(huge.iter().all(|v| *v > 0.0 && *v < 3.0));
    }
    #[test] fn roll_props_valid() {
        for i in 0..500 { let mut o = [0u8; 6]; let n = roll_props(3, i, 0.0, 0.5, &mut o); assert!(n >= 1 && n <= 6);
            assert!(o[0] < 8); assert!(o[..n].iter().all(|&x| (x as usize) < PROP_COUNT)); }
    }
    #[test] fn fast_on_demand() {
        let t = std::time::Instant::now(); let mut s = 0.0; for i in 0..20000 { s += relic(1, i % 12, i % 3, 12).year; } assert!(s > 0.0);
        assert!(t.elapsed().as_millis() < 2000);
    }
}
