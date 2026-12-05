use std::collections::{BTreeMap, HashMap, HashSet};
use std::f64::consts::TAU;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, RwLock};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use crate::json::{parse_json, JsonVal};
use crate::ws::{ClientMailbox, QuantEnt, OP_PING};

// ---------- Exact Emberwild Protocol Constants (src/net/protocol.js) ----------
pub const PROTO: u8 = 1;
pub const GEN_VERSION: u32 = 23;
pub const TICK_MS: u64 = 50; // 20 Hz simulation tick
pub const PLAYER_ID0: u32 = 0xF000_0000;

pub const MSG_MOVE: u8 = 1;
pub const MSG_SNAP: u8 = 2;
pub const MSG_EDITS: u8 = 3;

pub const KIND_DROP: u8 = 1;
pub const KIND_PLAYER: u8 = 3;

pub const MF_GROUND: u8 = 1;
pub const MF_SNEAK: u8 = 2;
pub const MF_SPRINT: u8 = 4;
pub const MF_FLY: u8 = 8;

#[allow(dead_code)]
pub const EF_HURT: u8 = 1;
pub const EF_DEAD: u8 = 2;
pub const EF_GROUND: u8 = 4;
pub const EF_SNEAK: u8 = 16;

const M_CREATE: u8 = 1;
const M_ABS: u8 = 2;
const M_DELTA: u8 = 4;
const M_ROT: u8 = 8;
const M_HP: u8 = 16;
const M_FLAGS: u8 = 32;
const M_REMOVE: u8 = 64;
const M_COUNT: u8 = 128;

pub const POS_Q: f64 = 64.0;
pub const MOVE_BYTES: usize = 22;

// Anti-cheat bounds matching server-mp/lib/game.js MOVE_LIMITS
const LIMIT_WALK: f64 = 0.75;
const LIMIT_FLY: f64 = 1.25;
const LIMIT_UP: f64 = 0.62;
const LIMIT_SLACK: f64 = 1.2;

pub fn q_yaw(yaw: f64) -> u8 {
    let v = ((yaw / TAU) * 256.0).round() as i64;
    v.rem_euclid(256) as u8
}

pub fn dq_yaw(q: u8) -> f64 {
    (q as f64 / 256.0) * TAU
}

pub fn q_pitch(p: f64) -> i8 {
    let v = ((p / (std::f64::consts::FRAC_PI_2)) * 127.0).round();
    v.clamp(-127.0, 127.0) as i8
}

pub fn dq_pitch(q: i8) -> f64 {
    (q as f64 / 127.0) * std::f64::consts::FRAC_PI_2
}

// ---------- Binary MOVE Codec (22 bytes Big-Endian) ----------
#[derive(Debug, Clone, Copy)]
pub struct MoveInput {
    pub seq: u16,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub yaw: f64,
    pub pitch: f64,
    pub flags: u8,
    pub sel: u8,
}

pub fn encode_move(m: &MoveInput) -> [u8; MOVE_BYTES] {
    let mut b = [0u8; MOVE_BYTES];
    b[0] = MSG_MOVE;
    b[1..3].copy_from_slice(&m.seq.to_be_bytes());
    b[3..7].copy_from_slice(&m.x.to_be_bytes());
    b[7..11].copy_from_slice(&m.y.to_be_bytes());
    b[11..15].copy_from_slice(&m.z.to_be_bytes());
    let norm_yaw = ((m.yaw % TAU) + TAU) % TAU;
    let y_u16 = ((norm_yaw / TAU) * 65535.0).round().clamp(0.0, 65535.0) as u16;
    let p_i16 = ((m.pitch / std::f64::consts::FRAC_PI_2).clamp(-1.0, 1.0) * 32767.0).round() as i16;
    b[15..17].copy_from_slice(&y_u16.to_be_bytes());
    b[17..19].copy_from_slice(&p_i16.to_be_bytes());
    b[19] = m.flags;
    b[20] = m.sel;
    b[21] = PROTO;
    b
}

pub fn decode_move(u8s: &[u8]) -> Option<MoveInput> {
    if u8s.len() < MOVE_BYTES || u8s[0] != MSG_MOVE {
        return None;
    }
    let seq = u16::from_be_bytes([u8s[1], u8s[2]]);
    let x = f32::from_be_bytes([u8s[3], u8s[4], u8s[5], u8s[6]]);
    let y = f32::from_be_bytes([u8s[7], u8s[8], u8s[9], u8s[10]]);
    let z = f32::from_be_bytes([u8s[11], u8s[12], u8s[13], u8s[14]]);
    if !x.is_finite() || !y.is_finite() || !z.is_finite() {
        return None;
    }
    let yaw = (u16::from_be_bytes([u8s[15], u8s[16]]) as f64 / 65535.0) * TAU;
    let pitch =
        (i16::from_be_bytes([u8s[17], u8s[18]]) as f64 / 32767.0) * std::f64::consts::FRAC_PI_2;
    Some(MoveInput {
        seq,
        x,
        y,
        z,
        yaw,
        pitch,
        flags: u8s[19],
        sel: u8s[20],
    })
}

// ---------- Binary SNAP Codec (Exact protocol.js SnapBuilder / decodeSnap) ----------
#[derive(Debug, Clone)]
pub struct SnapEntInput {
    pub id: u32,
    pub kind: u8,
    pub name_type: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub yaw: f64,
    pub pitch: f64,
    pub hp: f64,
    pub flags: u8,
    pub n: u8,
}

impl SnapEntInput {
    pub fn quantize(&self) -> QuantEnt {
        QuantEnt {
            x: (self.x * POS_Q).round() as i32,
            y: (self.y * POS_Q).round() as i32,
            z: (self.z * POS_Q).round() as i32,
            yaw: q_yaw(self.yaw),
            pitch: q_pitch(self.pitch),
            hp: (self.hp * 10.0).round().clamp(0.0, 65535.0) as u16,
            flags: self.flags,
            n: self.n,
        }
    }
}

pub fn build_snap(
    tick: u32,
    ents: &[SnapEntInput],
    prev_base: &HashMap<u32, QuantEnt>,
) -> Option<(Vec<u8>, HashMap<u32, QuantEnt>)> {
    let mut out = Vec::with_capacity(64 + ents.len() * 20);
    out.push(MSG_SNAP);
    out.extend_from_slice(&tick.to_be_bytes());
    let count_at = out.len();
    out.extend_from_slice(&0u16.to_be_bytes());

    let mut next_base = prev_base.clone();
    let mut seen: HashSet<u32> = HashSet::with_capacity(ents.len());
    let mut count: u16 = 0;

    for ent in ents {
        seen.insert(ent.id);
        let q = ent.quantize();
        let prev = prev_base.get(&ent.id);
        let mut mask: u8 = 0;
        if let Some(b) = prev {
            let dx = q.x - b.x;
            let dy = q.y - b.y;
            let dz = q.z - b.z;
            if dx != 0 || dy != 0 || dz != 0 {
                if dx.abs().max(dy.abs()).max(dz.abs()) < 32768 {
                    mask |= M_DELTA;
                } else {
                    mask |= M_ABS;
                }
            }
            if q.yaw != b.yaw || q.pitch != b.pitch {
                mask |= M_ROT;
            }
            if q.hp != b.hp {
                mask |= M_HP;
            }
            if q.flags != b.flags {
                mask |= M_FLAGS;
            }
            if q.n != b.n {
                mask |= M_COUNT;
            }
        } else {
            mask |= M_CREATE | M_ABS | M_ROT | M_HP | M_FLAGS;
            if ent.kind == KIND_DROP {
                mask |= M_COUNT;
            }
        }
        if mask == 0 {
            continue;
        }
        out.extend_from_slice(&ent.id.to_be_bytes());
        out.push(mask);
        if (mask & M_CREATE) != 0 {
            out.push(ent.kind);
            let tb = ent.name_type.as_bytes();
            let tlen = tb.len().min(255);
            out.push(tlen as u8);
            out.extend_from_slice(&tb[..tlen]);
        }
        if (mask & M_ABS) != 0 {
            out.extend_from_slice(&q.x.to_be_bytes());
            out.extend_from_slice(&q.y.to_be_bytes());
            out.extend_from_slice(&q.z.to_be_bytes());
        } else if (mask & M_DELTA) != 0 {
            let b = prev.unwrap();
            out.extend_from_slice(&((q.x - b.x) as i16).to_be_bytes());
            out.extend_from_slice(&((q.y - b.y) as i16).to_be_bytes());
            out.extend_from_slice(&((q.z - b.z) as i16).to_be_bytes());
        }
        if (mask & M_ROT) != 0 {
            out.push(q.yaw);
            out.push(q.pitch as u8);
        }
        if (mask & M_HP) != 0 {
            out.extend_from_slice(&q.hp.to_be_bytes());
        }
        if (mask & M_FLAGS) != 0 {
            out.push(q.flags);
        }
        if (mask & M_COUNT) != 0 {
            out.push(q.n);
        }
        next_base.insert(ent.id, q);
        count = count.saturating_add(1);
    }

    // Prune entities no longer visible
    let removed_ids: Vec<u32> = prev_base
        .keys()
        .copied()
        .filter(|id| !seen.contains(id))
        .collect();
    for id in removed_ids {
        out.extend_from_slice(&id.to_be_bytes());
        out.push(M_REMOVE);
        next_base.remove(&id);
        count = count.saturating_add(1);
    }

    if count == 0 {
        return None;
    }
    out[count_at..count_at + 2].copy_from_slice(&count.to_be_bytes());
    Some((out, next_base))
}

#[derive(Debug, Clone)]
#[allow(dead_code)]
pub struct DecodedSnapEnt {
    pub kind: u8,
    pub name_type: String,
    pub qx: i32,
    pub qy: i32,
    pub qz: i32,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub yaw: f64,
    pub pitch: f64,
    pub hp: f64,
    pub flags: u8,
    pub n: u8,
}

#[allow(dead_code)]
pub struct DecodedSnapMeta {
    pub tick: u32,
    pub created: usize,
    pub updated: usize,
    pub removed: usize,
}

pub fn decode_snap(
    u8s: &[u8],
    state: &mut HashMap<u32, DecodedSnapEnt>,
) -> Result<DecodedSnapMeta, String> {
    if u8s.len() < 7 || u8s[0] != MSG_SNAP {
        return Err("not a SNAP frame".into());
    }
    let tick = u32::from_be_bytes([u8s[1], u8s[2], u8s[3], u8s[4]]);
    let n = u16::from_be_bytes([u8s[5], u8s[6]]) as usize;
    let mut o = 7usize;
    let mut created = 0;
    let mut updated = 0;
    let mut removed = 0;

    for _ in 0..n {
        if o + 5 > u8s.len() {
            return Err("truncated snap record".into());
        }
        let id = u32::from_be_bytes([u8s[o], u8s[o + 1], u8s[o + 2], u8s[o + 3]]);
        o += 4;
        let mask = u8s[o];
        o += 1;
        if (mask & M_REMOVE) != 0 {
            state.remove(&id);
            removed += 1;
            continue;
        }
        let ent = if (mask & M_CREATE) != 0 {
            if o + 2 > u8s.len() {
                return Err("truncated snap create".into());
            }
            let kind = u8s[o];
            let slen = u8s[o + 1] as usize;
            o += 2;
            if o + slen > u8s.len() {
                return Err("truncated snap str".into());
            }
            let name_type = String::from_utf8_lossy(&u8s[o..o + slen]).to_string();
            o += slen;
            created += 1;
            state.entry(id).or_insert(DecodedSnapEnt {
                kind,
                name_type,
                qx: 0,
                qy: 0,
                qz: 0,
                x: 0.0,
                y: 0.0,
                z: 0.0,
                yaw: 0.0,
                pitch: 0.0,
                hp: 20.0,
                flags: 0,
                n: 0,
            })
        } else {
            updated += 1;
            state
                .get_mut(&id)
                .ok_or_else(|| format!("snap: update for unknown entity {}", id))?
        };
        if (mask & M_ABS) != 0 {
            if o + 12 > u8s.len() {
                return Err("truncated snap abs".into());
            }
            ent.qx = i32::from_be_bytes([u8s[o], u8s[o + 1], u8s[o + 2], u8s[o + 3]]);
            ent.qy = i32::from_be_bytes([u8s[o + 4], u8s[o + 5], u8s[o + 6], u8s[o + 7]]);
            ent.qz = i32::from_be_bytes([u8s[o + 8], u8s[o + 9], u8s[o + 10], u8s[o + 11]]);
            o += 12;
        } else if (mask & M_DELTA) != 0 {
            if o + 6 > u8s.len() {
                return Err("truncated snap delta".into());
            }
            ent.qx += i16::from_be_bytes([u8s[o], u8s[o + 1]]) as i32;
            ent.qy += i16::from_be_bytes([u8s[o + 2], u8s[o + 3]]) as i32;
            ent.qz += i16::from_be_bytes([u8s[o + 4], u8s[o + 5]]) as i32;
            o += 6;
        }
        if (mask & M_ROT) != 0 {
            if o + 2 > u8s.len() {
                return Err("truncated snap rot".into());
            }
            ent.yaw = dq_yaw(u8s[o]);
            ent.pitch = dq_pitch(u8s[o + 1] as i8);
            o += 2;
        }
        if (mask & M_HP) != 0 {
            if o + 2 > u8s.len() {
                return Err("truncated snap hp".into());
            }
            ent.hp = u16::from_be_bytes([u8s[o], u8s[o + 1]]) as f64 / 10.0;
            o += 2;
        }
        if (mask & M_FLAGS) != 0 {
            if o + 1 > u8s.len() {
                return Err("truncated snap flags".into());
            }
            ent.flags = u8s[o];
            o += 1;
        }
        if (mask & M_COUNT) != 0 {
            if o + 1 > u8s.len() {
                return Err("truncated snap count".into());
            }
            ent.n = u8s[o];
            o += 1;
        }
        ent.x = ent.qx as f64 / POS_Q;
        ent.y = ent.qy as f64 / POS_Q;
        ent.z = ent.qz as f64 / POS_Q;
    }

    Ok(DecodedSnapMeta {
        tick,
        created,
        updated,
        removed,
    })
}

#[allow(dead_code)]
pub fn encode_edits(dim: u8, edits: &[(i32, i32, i32, u16)]) -> Vec<u8> {
    let n = edits.len().min(65535);
    let mut rel = n > 0;
    if rel {
        let (x0, y0, z0, _) = edits[0];
        for &(x, y, z, _) in &edits[..n] {
            if (x - x0).abs() > 32767 || (y - y0).abs() > 32767 || (z - z0).abs() > 32767 {
                rel = false;
                break;
            }
        }
    }
    let mut out = Vec::with_capacity(5 + if rel { 12 + n * 8 } else { n * 14 });
    out.push(MSG_EDITS);
    out.push(dim);
    out.push(if rel { 1 } else { 0 });
    out.extend_from_slice(&(n as u16).to_be_bytes());
    if rel {
        let (x0, y0, z0, _) = edits[0];
        out.extend_from_slice(&x0.to_be_bytes());
        out.extend_from_slice(&y0.to_be_bytes());
        out.extend_from_slice(&z0.to_be_bytes());
        for &(x, y, z, b) in &edits[..n] {
            out.extend_from_slice(&((x - x0) as i16).to_be_bytes());
            out.extend_from_slice(&((y - y0) as i16).to_be_bytes());
            out.extend_from_slice(&((z - z0) as i16).to_be_bytes());
            out.extend_from_slice(&b.to_be_bytes());
        }
    } else {
        for &(x, y, z, b) in &edits[..n] {
            out.extend_from_slice(&x.to_be_bytes());
            out.extend_from_slice(&y.to_be_bytes());
            out.extend_from_slice(&z.to_be_bytes());
            out.extend_from_slice(&b.to_be_bytes());
        }
    }
    out
}

// ---------- Server Events ----------
pub enum ServerEvent {
    Connected {
        conn_id: u64,
        remote: String,
        mailbox: Arc<ClientMailbox>,
        bytes_in: Arc<AtomicU64>,
    },
    Text {
        conn_id: u64,
        text: String,
    },
    Binary {
        conn_id: u64,
        data: Vec<u8>,
    },
    WsPong {
        conn_id: u64,
        payload: Vec<u8>,
        received_us: u64,
    },
    Disconnected {
        conn_id: u64,
    },
}

// ---------- Authoritative World & Session Types ----------
#[derive(Debug, Clone)]
#[allow(dead_code)]
pub struct EditEntry {
    pub seq: u64,
    pub tick: u64,
    pub dim: u8,
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub block: u16,
    pub by_player_id: u32,
}

#[derive(Debug, Clone)]
pub struct PlayerState {
    pub id: u32,
    pub name: String,
    pub client_token: String,
    pub resume_token: String,
    pub op: bool,
    pub dim: u8,
    pub mode: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub vx: f64,
    pub vy: f64,
    pub vz: f64,
    pub yaw: f64,
    pub pitch: f64,
    pub health: f64,
    pub food: f64,
    pub flags: u8,
    pub sel: u8,
    pub rd: i32,
    pub ack_seq: u16,
    pub seq_init: bool,
    pub last_move_tick: u64,
    pub await_teleport: bool,
    pub await_teleport_until: u64,
    pub violations: u64,
    pub last_violation: Option<String>,
    pub state_dirty: bool,
    // RTT & RFC 3550 jitter tracker
    pub rtt_ms: f64,
    pub jitter_ms: f64,
    pub last_rtt_sample: Option<f64>,
    pub rtt_samples: u64,
}

#[allow(dead_code)]
pub struct ActiveConn {
    pub conn_id: u64,
    pub remote: String,
    pub mailbox: Arc<ClientMailbox>,
    pub bytes_in: Arc<AtomicU64>,
    pub player: Option<PlayerState>,
    pub connected_at: Instant,
    pub msg_rate_sec: u64,
    pub msg_rate_count: u32,
}

pub struct ResumableEntry {
    pub state: PlayerState,
    pub disconnected_at: Instant,
}

#[derive(Debug, Clone)]
pub struct PlayerMetric {
    pub id: u32,
    pub name: String,
    pub dim: u8,
    pub pos: [f64; 3],
    pub vel: [f64; 3],
    pub health: f64,
    pub ack_seq: u16,
    pub rtt_ms: f64,
    pub jitter_ms: f64,
    pub kb_in: f64,
    pub kb_out: f64,
    pub dropped_snaps: u64,
    pub queue_depth: usize,
    pub violations: u64,
    pub last_violation: Option<String>,
}

#[derive(Debug, Clone)]
pub struct MetricsSnapshot {
    pub world: String,
    pub seed: String,
    pub host: String,
    pub port: u16,
    pub ticks: u64,
    pub time: u64,
    pub uptime_s: u64,
    pub edit_seq: u64,
    pub total_blocks_modified: usize,
    pub world_edit_hash: u64,
    pub tick_ms_avg: f64,
    pub tick_ms_p50: f64,
    pub tick_ms_p90: f64,
    pub tick_ms_p99: f64,
    pub tick_ms_max: f64,
    pub overruns: u64,
    pub rss_mb: f64,
    pub total_connections: u64,
    pub active_connections: usize,
    pub resumed_sessions: u64,
    pub resumable_pool: usize,
    pub total_moves_accepted: u64,
    pub total_moves_rejected: u64,
    pub total_edits_applied: u64,
    pub total_snaps_sent: u64,
    pub total_dropped_snaps: u64,
    pub total_backpressure_disconnects: u64,
    pub players: Vec<PlayerMetric>,
}

impl MetricsSnapshot {
    pub fn to_health_json(&self) -> String {
        JsonVal::obj(vec![
            ("ok", JsonVal::Bool(true)),
            ("status", JsonVal::Str("ok".into())),
            ("service", JsonVal::Str("emberwild-mp-rs".into())),
            ("world", JsonVal::Str(self.world.clone())),
            ("proto", JsonVal::Num(PROTO as f64)),
            ("genVersion", JsonVal::Num(GEN_VERSION as f64)),
            ("bind", JsonVal::Str(format!("{}:{}", self.host, self.port))),
            ("uptimeS", JsonVal::Num(self.uptime_s as f64)),
            ("ticks", JsonVal::Num(self.ticks as f64)),
            ("editSeq", JsonVal::Num(self.edit_seq as f64)),
            ("players", JsonVal::Num(self.players.len() as f64)),
            ("tickP99Ms", JsonVal::Num(round3(self.tick_ms_p99))),
            ("rssMB", JsonVal::Num(round2(self.rss_mb))),
        ])
        .to_json_string()
    }

    pub fn to_status_json(&self) -> String {
        let players_arr = self
            .players
            .iter()
            .map(|p| {
                JsonVal::obj(vec![
                    ("id", JsonVal::Num(p.id as f64)),
                    ("name", JsonVal::Str(p.name.clone())),
                    ("dim", JsonVal::Num(p.dim as f64)),
                    (
                        "pos",
                        JsonVal::Arr(vec![
                            JsonVal::Num(round2(p.pos[0])),
                            JsonVal::Num(round2(p.pos[1])),
                            JsonVal::Num(round2(p.pos[2])),
                        ]),
                    ),
                    (
                        "vel",
                        JsonVal::Arr(vec![
                            JsonVal::Num(round2(p.vel[0])),
                            JsonVal::Num(round2(p.vel[1])),
                            JsonVal::Num(round2(p.vel[2])),
                        ]),
                    ),
                    ("health", JsonVal::Num(round2(p.health))),
                    ("ackSeq", JsonVal::Num(p.ack_seq as f64)),
                    ("rttMs", JsonVal::Num(round2(p.rtt_ms))),
                    ("jitterMs", JsonVal::Num(round2(p.jitter_ms))),
                    ("kbIn", JsonVal::Num(round2(p.kb_in))),
                    ("kbOut", JsonVal::Num(round2(p.kb_out))),
                    ("droppedSnaps", JsonVal::Num(p.dropped_snaps as f64)),
                    ("queueDepth", JsonVal::Num(p.queue_depth as f64)),
                    ("violations", JsonVal::Num(p.violations as f64)),
                    (
                        "lastViolation",
                        match &p.last_violation {
                            Some(s) => JsonVal::Str(s.clone()),
                            None => JsonVal::Null,
                        },
                    ),
                ])
            })
            .collect();

        JsonVal::obj(vec![
            ("service", JsonVal::Str("emberwild-mp-rs".into())),
            ("world", JsonVal::Str(self.world.clone())),
            ("seed", JsonVal::Str(self.seed.clone())),
            ("genVersion", JsonVal::Num(GEN_VERSION as f64)),
            ("proto", JsonVal::Num(PROTO as f64)),
            ("ticks", JsonVal::Num(self.ticks as f64)),
            ("time", JsonVal::Num(self.time as f64)),
            ("uptimeS", JsonVal::Num(self.uptime_s as f64)),
            ("editSeq", JsonVal::Num(self.edit_seq as f64)),
            ("edits", JsonVal::Num(self.total_blocks_modified as f64)),
            ("worldEditHash", JsonVal::Str(format!("{:016x}", self.world_edit_hash))),
            ("tickMsAvg", JsonVal::Num(round3(self.tick_ms_avg))),
            (
                "tick",
                JsonVal::obj(vec![
                    ("p50", JsonVal::Num(round3(self.tick_ms_p50))),
                    ("p90", JsonVal::Num(round3(self.tick_ms_p90))),
                    ("p99", JsonVal::Num(round3(self.tick_ms_p99))),
                    ("max", JsonVal::Num(round3(self.tick_ms_max))),
                ]),
            ),
            ("maxTickMs", JsonVal::Num(round3(self.tick_ms_max))),
            ("overruns", JsonVal::Num(self.overruns as f64)),
            ("rssMB", JsonVal::Num(round2(self.rss_mb))),
            (
                "counters",
                JsonVal::obj(vec![
                    ("totalConnections", JsonVal::Num(self.total_connections as f64)),
                    ("activeConnections", JsonVal::Num(self.active_connections as f64)),
                    ("resumedSessions", JsonVal::Num(self.resumed_sessions as f64)),
                    ("resumablePool", JsonVal::Num(self.resumable_pool as f64)),
                    ("movesAccepted", JsonVal::Num(self.total_moves_accepted as f64)),
                    ("movesRejected", JsonVal::Num(self.total_moves_rejected as f64)),
                    ("editsApplied", JsonVal::Num(self.total_edits_applied as f64)),
                    ("snapsSent", JsonVal::Num(self.total_snaps_sent as f64)),
                    ("droppedSnaps", JsonVal::Num(self.total_dropped_snaps as f64)),
                    (
                        "backpressureDisconnects",
                        JsonVal::Num(self.total_backpressure_disconnects as f64),
                    ),
                ]),
            ),
            ("players", JsonVal::Arr(players_arr)),
        ])
        .to_json_string()
    }

    pub fn to_prometheus(&self) -> String {
        format!(
            concat!(
                "# HELP emberwild_mp_ticks Total authoritative 20Hz simulation ticks\n",
                "# TYPE emberwild_mp_ticks counter\n",
                "emberwild_mp_ticks {}\n",
                "# HELP emberwild_mp_tick_p99_ms 99th percentile tick duration in milliseconds\n",
                "# TYPE emberwild_mp_tick_p99_ms gauge\n",
                "emberwild_mp_tick_p99_ms {:.3}\n",
                "# HELP emberwild_mp_tick_overruns Total ticks exceeding 50ms budget\n",
                "# TYPE emberwild_mp_tick_overruns counter\n",
                "emberwild_mp_tick_overruns {}\n",
                "# HELP emberwild_mp_players Active connected players\n",
                "# TYPE emberwild_mp_players gauge\n",
                "emberwild_mp_players {}\n",
                "# HELP emberwild_mp_edit_seq Latest authoritative world block-edit sequence\n",
                "# TYPE emberwild_mp_edit_seq counter\n",
                "emberwild_mp_edit_seq {}\n",
                "# HELP emberwild_mp_resumed_sessions Total gracefully resumed sessions\n",
                "# TYPE emberwild_mp_resumed_sessions counter\n",
                "emberwild_mp_resumed_sessions {}\n",
                "# HELP emberwild_mp_dropped_snaps Total drop-oldest snapshot backpressure drops\n",
                "# TYPE emberwild_mp_dropped_snaps counter\n",
                "emberwild_mp_dropped_snaps {}\n",
                "# HELP emberwild_mp_rss_mb Resident set size in megabytes\n",
                "# TYPE emberwild_mp_rss_mb gauge\n",
                "emberwild_mp_rss_mb {:.2}\n"
            ),
            self.ticks,
            self.tick_ms_p99,
            self.overruns,
            self.players.len(),
            self.edit_seq,
            self.resumed_sessions,
            self.total_dropped_snaps,
            self.rss_mb
        )
    }
}

fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

fn round3(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}

pub fn read_rss_mb() -> f64 {
    if let Ok(s) = std::fs::read_to_string("/proc/self/status") {
        for line in s.lines() {
            if let Some(rest) = line.strip_prefix("VmRSS:") {
                if let Some(kb_str) = rest.split_whitespace().next() {
                    if let Ok(kb) = kb_str.parse::<f64>() {
                        return kb / 1024.0;
                    }
                }
            }
        }
    }
    0.0
}

fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

// ---------- Authoritative World Engine ----------
pub struct WorldEngine {
    pub world_name: String,
    pub seed: String,
    pub host: String,
    pub port: u16,
    pub ops: HashSet<String>,
    pub started_at: Instant,
    pub ticks: u64,
    pub time: u64,
    pub world_spawn: [f64; 3],

    pub next_player_id: u32,
    pub token_rng: u64,
    pub conns: HashMap<u64, ActiveConn>,
    pub resumable: HashMap<String, ResumableEntry>,
    pub client_token_to_resume: HashMap<String, String>,

    // Authoritative sparse block state + reliable ordered edit log
    pub blocks: BTreeMap<(u8, i32, i32, i32), u16>,
    pub edit_log: Vec<EditEntry>,
    pub edit_seq: u64,
    pub tick_edits: Vec<EditEntry>,

    // Telemetry & timing ring buffer
    pub tick_samples_ms: Vec<f64>,
    pub tick_sample_idx: usize,
    pub tick_sum_ms: f64,
    pub max_tick_ms: f64,
    pub overruns: u64,

    pub total_connections: u64,
    pub resumed_sessions: u64,
    pub total_moves_accepted: u64,
    pub total_moves_rejected: u64,
    pub total_edits_applied: u64,
    pub total_snaps_sent: u64,
    pub closed_dropped_snaps: u64,
    pub closed_backpressure_disconnects: u64,

    pub shared_metrics: Arc<RwLock<MetricsSnapshot>>,
}

impl WorldEngine {
    pub fn new(
        world_name: String,
        seed: String,
        host: String,
        port: u16,
        ops: Vec<String>,
    ) -> Self {
        let initial_metrics = MetricsSnapshot {
            world: world_name.clone(),
            seed: seed.clone(),
            host: host.clone(),
            port,
            ticks: 0,
            time: 1000,
            uptime_s: 0,
            edit_seq: 0,
            total_blocks_modified: 0,
            world_edit_hash: 0xcbf29ce484222325,
            tick_ms_avg: 0.0,
            tick_ms_p50: 0.0,
            tick_ms_p90: 0.0,
            tick_ms_p99: 0.0,
            tick_ms_max: 0.0,
            overruns: 0,
            rss_mb: read_rss_mb(),
            total_connections: 0,
            active_connections: 0,
            resumed_sessions: 0,
            resumable_pool: 0,
            total_moves_accepted: 0,
            total_moves_rejected: 0,
            total_edits_applied: 0,
            total_snaps_sent: 0,
            total_dropped_snaps: 0,
            total_backpressure_disconnects: 0,
            players: Vec::new(),
        };

        let rng_seed = now_unix_ms() ^ 0x9E37_79B9_7F4A_7C15;
        Self {
            world_name,
            seed,
            host,
            port,
            ops: ops.into_iter().map(|s| s.to_lowercase()).collect(),
            started_at: Instant::now(),
            ticks: 0,
            time: 1000,
            world_spawn: [0.5, 128.0, 0.5],
            next_player_id: 1,
            token_rng: rng_seed,
            conns: HashMap::new(),
            resumable: HashMap::new(),
            client_token_to_resume: HashMap::new(),
            blocks: BTreeMap::new(),
            edit_log: Vec::with_capacity(4096),
            edit_seq: 0,
            tick_edits: Vec::with_capacity(256),
            tick_samples_ms: Vec::with_capacity(1024),
            tick_sample_idx: 0,
            tick_sum_ms: 0.0,
            max_tick_ms: 0.0,
            overruns: 0,
            total_connections: 0,
            resumed_sessions: 0,
            total_moves_accepted: 0,
            total_moves_rejected: 0,
            total_edits_applied: 0,
            total_snaps_sent: 0,
            closed_dropped_snaps: 0,
            closed_backpressure_disconnects: 0,
            shared_metrics: Arc::new(RwLock::new(initial_metrics)),
        }
    }

    fn next_u64(&mut self) -> u64 {
        let mut x = self.token_rng;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.token_rng = x;
        x
    }

    fn mint_resume_token(&mut self) -> String {
        let a = self.next_u64();
        let b = self.next_u64();
        format!("ewr_{:016x}{:016x}", a, b)
    }

    pub fn world_edit_hash(&self) -> u64 {
        let mut h: u64 = 0xcbf29ce484222325;
        for (&(dim, x, y, z), &b) in &self.blocks {
            let mut mix = |bytes: &[u8]| {
                for &byte in bytes {
                    h ^= byte as u64;
                    h = h.wrapping_mul(0x100000001b3);
                }
            };
            mix(&[dim]);
            mix(&x.to_le_bytes());
            mix(&y.to_le_bytes());
            mix(&z.to_le_bytes());
            mix(&b.to_le_bytes());
        }
        h
    }

    pub fn handle_event(&mut self, ev: ServerEvent) {
        match ev {
            ServerEvent::Connected {
                conn_id,
                remote,
                mailbox,
                bytes_in,
            } => {
                self.total_connections += 1;
                self.conns.insert(
                    conn_id,
                    ActiveConn {
                        conn_id,
                        remote,
                        mailbox,
                        bytes_in,
                        player: None,
                        connected_at: Instant::now(),
                        msg_rate_sec: 0,
                        msg_rate_count: 0,
                    },
                );
            }
            ServerEvent::Disconnected { conn_id } => {
                self.handle_disconnect(conn_id);
            }
            ServerEvent::WsPong {
                conn_id,
                payload,
                received_us,
            } => {
                if payload.len() == 8 {
                    let sent_us = u64::from_be_bytes([
                        payload[0], payload[1], payload[2], payload[3], payload[4], payload[5],
                        payload[6], payload[7],
                    ]);
                    if received_us >= sent_us {
                        let sample_ms = (received_us - sent_us) as f64 / 1000.0;
                        if let Some(c) = self.conns.get_mut(&conn_id) {
                            if let Some(ref mut p) = c.player {
                                update_rtt_jitter(p, sample_ms);
                            }
                        }
                    }
                }
            }
            ServerEvent::Binary { conn_id, data } => {
                if !self.check_rate(conn_id) {
                    return;
                }
                if let Some(mv) = decode_move(&data) {
                    self.handle_move(conn_id, mv);
                }
            }
            ServerEvent::Text { conn_id, text } => {
                if !self.check_rate(conn_id) {
                    return;
                }
                if let Ok(val) = parse_json(&text) {
                    self.handle_json(conn_id, val);
                }
            }
        }
    }

    fn check_rate(&mut self, conn_id: u64) -> bool {
        let sec = self.started_at.elapsed().as_secs();
        if let Some(c) = self.conns.get_mut(&conn_id) {
            if c.msg_rate_sec != sec {
                c.msg_rate_sec = sec;
                c.msg_rate_count = 0;
            }
            c.msg_rate_count += 1;
            // Generous cap (300/sec) to absorb mobile 3G burst flushes while blocking floods
            if c.msg_rate_count > 300 {
                let err = JsonVal::obj(vec![
                    ("t", JsonVal::Str("err".into())),
                    ("why", JsonVal::Str("rate limit exceeded".into())),
                ])
                .to_json_string();
                c.mailbox.push_text(err);
                c.mailbox.close();
                return false;
            }
            true
        } else {
            false
        }
    }

    fn handle_disconnect(&mut self, conn_id: u64) {
        if let Some(conn) = self.conns.remove(&conn_id) {
            self.closed_dropped_snaps += conn.mailbox.dropped_snaps.load(Ordering::Relaxed);
            self.closed_backpressure_disconnects +=
                conn.mailbox.backpressure_events.load(Ordering::Relaxed);
            conn.mailbox.close();
            if let Some(player) = conn.player {
                let name = player.name.clone();
                let rtok = player.resume_token.clone();
                let ctok = player.client_token.clone();
                self.resumable.insert(
                    rtok.clone(),
                    ResumableEntry {
                        state: player,
                        disconnected_at: Instant::now(),
                    },
                );
                if !ctok.is_empty() {
                    self.client_token_to_resume.insert(ctok, rtok);
                }
                self.broadcast_chat(&format!("{} disconnected (resumable)", name), "sys", None);
            }
        }
    }

    fn handle_json(&mut self, conn_id: u64, m: JsonVal) {
        let msg_type = match m.get("t").and_then(|v| v.as_str()) {
            Some(t) => t.to_string(),
            None => return,
        };

        let is_joined = self
            .conns
            .get(&conn_id)
            .map(|c| c.player.is_some())
            .unwrap_or(false);

        if !is_joined {
            if msg_type == "join" || msg_type == "hello" {
                self.handle_join(conn_id, &m);
            }
            return;
        }

        match msg_type.as_str() {
            "move" => {
                let seq = m.get("seq").and_then(|v| v.as_u64()).unwrap_or(0) as u16;
                let x = match m.get("x").and_then(|v| v.as_f64()) {
                    Some(v) => v as f32,
                    None => return,
                };
                let y = match m.get("y").and_then(|v| v.as_f64()) {
                    Some(v) => v as f32,
                    None => return,
                };
                let z = match m.get("z").and_then(|v| v.as_f64()) {
                    Some(v) => v as f32,
                    None => return,
                };
                let yaw = m.get("yaw").and_then(|v| v.as_f64()).unwrap_or(0.0);
                let pitch = m.get("pitch").and_then(|v| v.as_f64()).unwrap_or(0.0);
                let flags = m.get("flags").and_then(|v| v.as_u64()).unwrap_or(MF_GROUND as u64) as u8;
                let sel = m.get("sel").and_then(|v| v.as_u64()).unwrap_or(0) as u8;
                self.handle_move(
                    conn_id,
                    MoveInput {
                        seq,
                        x,
                        y,
                        z,
                        yaw,
                        pitch,
                        flags,
                        sel,
                    },
                );
            }
            "ack" => {
                if let Some(c) = self.conns.get_mut(&conn_id) {
                    if let Some(ref mut p) = c.player {
                        p.await_teleport = false;
                    }
                }
            }
            "ping" => {
                let client_c = m.get("c").cloned().unwrap_or(JsonVal::Num(0.0));
                if let Some(reported_rtt) = m.get("rtt").and_then(|v| v.as_f64()) {
                    if reported_rtt >= 0.0 && reported_rtt < 60_000.0 {
                        if let Some(c) = self.conns.get_mut(&conn_id) {
                            if let Some(ref mut p) = c.player {
                                update_rtt_jitter(p, reported_rtt);
                            }
                        }
                    }
                }
                if let Some(c) = self.conns.get(&conn_id) {
                    if let Some(ref p) = c.player {
                        let pong = JsonVal::obj(vec![
                            ("t", JsonVal::Str("pong".into())),
                            ("c", client_c),
                            ("tick", JsonVal::Num(self.ticks as f64)),
                            ("serverTime", JsonVal::Num(now_unix_ms() as f64)),
                            ("editSeq", JsonVal::Num(self.edit_seq as f64)),
                            ("ackSeq", JsonVal::Num(p.ack_seq as f64)),
                            ("rttMs", JsonVal::Num(round2(p.rtt_ms))),
                            ("jitterMs", JsonVal::Num(round2(p.jitter_ms))),
                        ])
                        .to_json_string();
                        c.mailbox.push_text(pong);
                    }
                }
            }
            "block" => {
                let dim = m.get("dim").and_then(|v| v.as_u64()).unwrap_or(0) as u8;
                let x = match m.get("x").and_then(|v| v.as_i64()) {
                    Some(v) => v as i32,
                    None => return,
                };
                let y = match m.get("y").and_then(|v| v.as_i64()) {
                    Some(v) => v as i32,
                    None => return,
                };
                let z = match m.get("z").and_then(|v| v.as_i64()) {
                    Some(v) => v as i32,
                    None => return,
                };
                let block = m
                    .get("b")
                    .or_else(|| m.get("id"))
                    .or_else(|| m.get("block"))
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0) as u16;
                let pid = self
                    .conns
                    .get(&conn_id)
                    .and_then(|c| c.player.as_ref())
                    .map(|p| p.id)
                    .unwrap_or(0);
                self.apply_block_edit(dim, x, y, z, block, pid);
            }
            "wedit" => {
                let dim = m.get("dim").and_then(|v| v.as_u64()).unwrap_or(0) as u8;
                let pid = self
                    .conns
                    .get(&conn_id)
                    .and_then(|c| c.player.as_ref())
                    .map(|p| p.id)
                    .unwrap_or(0);
                if let Some(arr) = m.get("list").and_then(|v| v.as_arr()) {
                    let max_items = arr.len().min(4 * 4096);
                    let mut i = 0;
                    while i + 3 < max_items {
                        if let (Some(x), Some(y), Some(z), Some(b)) = (
                            arr[i].as_i64(),
                            arr[i + 1].as_i64(),
                            arr[i + 2].as_i64(),
                            arr[i + 3].as_u64(),
                        ) {
                            self.apply_block_edit(dim, x as i32, y as i32, z as i32, b as u16, pid);
                        }
                        i += 4;
                    }
                }
            }
            "pred" => {
                // Client predicted block edits: [[x,y,z,b], ...]
                let dim = m.get("dim").and_then(|v| v.as_u64()).unwrap_or(0) as u8;
                let pid = self
                    .conns
                    .get(&conn_id)
                    .and_then(|c| c.player.as_ref())
                    .map(|p| p.id)
                    .unwrap_or(0);
                if let Some(arr) = m.get("list").and_then(|v| v.as_arr()) {
                    for item in arr.iter().take(1024) {
                        if let Some(tuple) = item.as_arr() {
                            if tuple.len() >= 4 {
                                if let (Some(x), Some(y), Some(z), Some(b)) = (
                                    tuple[0].as_i64(),
                                    tuple[1].as_i64(),
                                    tuple[2].as_i64(),
                                    tuple[3].as_u64(),
                                ) {
                                    self.apply_block_edit(
                                        dim,
                                        x as i32,
                                        y as i32,
                                        z as i32,
                                        b as u16,
                                        pid,
                                    );
                                }
                            }
                        }
                    }
                }
            }
            "sync_edits" => {
                let from_seq = m.get("fromSeq").and_then(|v| v.as_u64()).unwrap_or(0);
                self.replay_edits_to(conn_id, from_seq);
            }
            "need" => {
                let dim = m.get("dim").and_then(|v| v.as_u64()).unwrap_or(0) as u8;
                if let Some(cols_arr) = m.get("cols").and_then(|v| v.as_arr()) {
                    self.send_columns(conn_id, dim, cols_arr);
                }
            }
            "world_hash" => {
                if let Some(c) = self.conns.get(&conn_id) {
                    let resp = JsonVal::obj(vec![
                        ("t", JsonVal::Str("world_hash".into())),
                        ("editSeq", JsonVal::Num(self.edit_seq as f64)),
                        ("count", JsonVal::Num(self.blocks.len() as f64)),
                        ("hash", JsonVal::Str(format!("{:016x}", self.world_edit_hash()))),
                    ])
                    .to_json_string();
                    c.mailbox.push_text(resp);
                }
            }
            "chat" => {
                let raw = m.get("text").and_then(|v| v.as_str()).unwrap_or("");
                let text: String = raw.chars().take(256).collect();
                if !text.is_empty() {
                    self.handle_chat(conn_id, &text);
                }
            }
            "act" => {
                if let Some(c) = self.conns.get_mut(&conn_id) {
                    if let Some(ref mut p) = c.player {
                        if let Some(yaw) = m.get("yaw").and_then(|v| v.as_f64()) {
                            p.yaw = yaw;
                        }
                        if let Some(pitch) = m.get("pitch").and_then(|v| v.as_f64()) {
                            p.pitch = pitch.clamp(
                                -std::f64::consts::FRAC_PI_2,
                                std::f64::consts::FRAC_PI_2,
                            );
                        }
                        if let Some(sel) = m.get("sel").and_then(|v| v.as_u64()) {
                            p.sel = (sel as u8).min(8);
                        }
                    }
                }
            }
            "respawn" => {
                let spawn = self.world_spawn;
                if let Some(c) = self.conns.get_mut(&conn_id) {
                    if let Some(ref mut p) = c.player {
                        p.x = spawn[0];
                        p.y = spawn[1];
                        p.z = spawn[2];
                        p.vx = 0.0;
                        p.vy = 0.0;
                        p.vz = 0.0;
                        p.health = 20.0;
                        p.await_teleport = true;
                        p.await_teleport_until = self.ticks + 40;
                        let pos_msg = JsonVal::obj(vec![
                            ("t", JsonVal::Str("pos".into())),
                            ("x", JsonVal::Num(p.x)),
                            ("y", JsonVal::Num(p.y)),
                            ("z", JsonVal::Num(p.z)),
                            ("yaw", JsonVal::Num(p.yaw)),
                            ("tp", JsonVal::Num(1.0)),
                            ("tick", JsonVal::Num(self.ticks as f64)),
                            ("ackSeq", JsonVal::Num(p.ack_seq as f64)),
                        ])
                        .to_json_string();
                        c.mailbox.push_text(pos_msg);
                    }
                }
            }
            _ => {}
        }
    }

    fn handle_join(&mut self, conn_id: u64, m: &JsonVal) {
        let proto = m.get("proto").and_then(|v| v.as_u64()).unwrap_or(PROTO as u64) as u8;
        if proto != PROTO {
            if let Some(c) = self.conns.get(&conn_id) {
                let err = JsonVal::obj(vec![
                    ("t", JsonVal::Str("err".into())),
                    ("why", JsonVal::Str(format!("protocol mismatch: got {}, need {}", proto, PROTO))),
                ])
                .to_json_string();
                c.mailbox.push_text(err);
                c.mailbox.close();
            }
            return;
        }

        let requested_name = m
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("Player")
            .trim();
        let name: String = if requested_name.is_empty() {
            format!("Player{}", conn_id)
        } else {
            requested_name.chars().take(16).collect()
        };
        let client_token = m
            .get("token")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let resume_token_req = m
            .get("resumeToken")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let last_edit_seq = m.get("lastEditSeq").and_then(|v| v.as_u64()).unwrap_or(0);
        let rd = m.get("rd").and_then(|v| v.as_i64()).unwrap_or(8).clamp(2, 32) as i32;

        // Check if resuming from resumable pool (by explicit resumeToken or matching client_token)
        let mut resumed = false;
        let lookup_rtok = if !resume_token_req.is_empty() && self.resumable.contains_key(&resume_token_req) {
            Some(resume_token_req.clone())
        } else if !client_token.is_empty() {
            self.client_token_to_resume
                .get(&client_token)
                .filter(|rt| self.resumable.contains_key(*rt))
                .cloned()
        } else {
            None
        };

        // Also check if an active connection holds that exact resumeToken (client reconnected before old TCP timed out!)
        let mut hijacked_state: Option<PlayerState> = None;
        if lookup_rtok.is_none() && !resume_token_req.is_empty() {
            let old_cid = self
                .conns
                .iter()
                .find(|(&cid, c)| {
                    cid != conn_id
                        && c.player
                            .as_ref()
                            .map(|p| p.resume_token == resume_token_req)
                            .unwrap_or(false)
                })
                .map(|(&cid, _)| cid);
            if let Some(old_id) = old_cid {
                if let Some(old_conn) = self.conns.remove(&old_id) {
                    self.closed_dropped_snaps +=
                        old_conn.mailbox.dropped_snaps.load(Ordering::Relaxed);
                    old_conn.mailbox.close();
                    hijacked_state = old_conn.player;
                }
            }
        }

        let player = if let Some(rtok) = lookup_rtok {
            let mut st = self.resumable.remove(&rtok).unwrap().state;
            st.rd = rd;
            st.last_move_tick = self.ticks;
            st.await_teleport = false;
            st.state_dirty = true;
            resumed = true;
            self.resumed_sessions += 1;
            st
        } else if let Some(mut st) = hijacked_state {
            st.rd = rd;
            st.last_move_tick = self.ticks;
            st.await_teleport = false;
            st.state_dirty = true;
            resumed = true;
            self.resumed_sessions += 1;
            st
        } else {
            let pid = self.next_player_id;
            self.next_player_id += 1;
            let rtok = self.mint_resume_token();
            let op = self.ops.is_empty() || self.ops.contains(&name.to_lowercase());
            PlayerState {
                id: pid,
                name: name.clone(),
                client_token: client_token.clone(),
                resume_token: rtok,
                op,
                dim: 0,
                mode: "survival".into(),
                x: self.world_spawn[0],
                y: self.world_spawn[1],
                z: self.world_spawn[2],
                vx: 0.0,
                vy: 0.0,
                vz: 0.0,
                yaw: std::f64::consts::PI,
                pitch: 0.0,
                health: 20.0,
                food: 20.0,
                flags: MF_GROUND,
                sel: 0,
                rd,
                ack_seq: 0,
                seq_init: false,
                last_move_tick: self.ticks,
                await_teleport: false,
                await_teleport_until: 0,
                violations: 0,
                last_violation: None,
                state_dirty: true,
                rtt_ms: 0.0,
                jitter_ms: 0.0,
                last_rtt_sample: None,
                rtt_samples: 0,
            }
        };

        let other_players: Vec<JsonVal> = self
            .conns
            .values()
            .filter_map(|c| c.player.as_ref())
            .map(|p| JsonVal::Str(p.name.clone()))
            .collect();

        let missed_edits = self
            .edit_log
            .iter()
            .filter(|e| e.seq > last_edit_seq)
            .count();

        let empty_inv: Vec<JsonVal> = (0..36).map(|_| JsonVal::Null).collect();
        let empty_armor: Vec<JsonVal> = (0..4).map(|_| JsonVal::Null).collect();
        let player_json = JsonVal::obj(vec![
            (
                "pos",
                JsonVal::Arr(vec![
                    JsonVal::Num(player.x),
                    JsonVal::Num(player.y),
                    JsonVal::Num(player.z),
                ]),
            ),
            ("yaw", JsonVal::Num(player.yaw)),
            ("pitch", JsonVal::Num(player.pitch)),
            ("mode", JsonVal::Str(player.mode.clone())),
            ("health", JsonVal::Num(player.health)),
            ("food", JsonVal::Num(player.food)),
            ("saturation", JsonVal::Num(5.0)),
            ("air", JsonVal::Num(300.0)),
            ("xp", JsonVal::Num(0.0)),
            ("level", JsonVal::Num(0.0)),
            ("sel", JsonVal::Num(player.sel as f64)),
            ("inv", JsonVal::Arr(empty_inv)),
            ("armor", JsonVal::Arr(empty_armor)),
            ("offhand", JsonVal::Arr(vec![JsonVal::Null])),
        ]);

        let welcome = JsonVal::obj(vec![
            ("t", JsonVal::Str("welcome".into())),
            ("id", JsonVal::Num(player.id as f64)),
            ("world", JsonVal::Str(self.world_name.clone())),
            ("seed", JsonVal::Str(self.seed.clone())),
            ("siteRules", JsonVal::Num(0.0)),
            ("genVersion", JsonVal::Num(GEN_VERSION as f64)),
            ("proto", JsonVal::Num(PROTO as f64)),
            ("op", JsonVal::Bool(player.op)),
            ("dim", JsonVal::Num(player.dim as f64)),
            ("time", JsonVal::Num(self.time as f64)),
            ("ticks", JsonVal::Num(self.ticks as f64)),
            ("tick", JsonVal::Num(self.ticks as f64)),
            ("editSeq", JsonVal::Num(self.edit_seq as f64)),
            ("resumeToken", JsonVal::Str(player.resume_token.clone())),
            ("resumed", JsonVal::Bool(resumed)),
            ("missedEdits", JsonVal::Num(missed_edits as f64)),
            ("player", player_json),
            ("health", JsonVal::Num(player.health)),
            ("weather", JsonVal::Null),
            ("flags", JsonVal::Obj(Vec::new())),
            ("dawnRestored", JsonVal::Bool(false)),
            (
                "worldSpawn",
                JsonVal::Arr(vec![
                    JsonVal::Num(self.world_spawn[0]),
                    JsonVal::Num(self.world_spawn[1]),
                    JsonVal::Num(self.world_spawn[2]),
                ]),
            ),
            ("mods", JsonVal::Arr(Vec::new())),
            ("packs", JsonVal::Arr(Vec::new())),
            ("wl", JsonVal::Arr(Vec::new())),
            ("players", JsonVal::Arr(other_players)),
        ])
        .to_json_string();

        let pos_msg = JsonVal::obj(vec![
            ("t", JsonVal::Str("pos".into())),
            ("x", JsonVal::Num(player.x)),
            ("y", JsonVal::Num(player.y)),
            ("z", JsonVal::Num(player.z)),
            ("yaw", JsonVal::Num(player.yaw)),
            ("tp", JsonVal::Num(1.0)),
            ("tick", JsonVal::Num(self.ticks as f64)),
            ("ackSeq", JsonVal::Num(player.ack_seq as f64)),
        ])
        .to_json_string();

        let joined_name = player.name.clone();
        if let Some(c) = self.conns.get_mut(&conn_id) {
            c.mailbox.reset_snap_baseline();
            c.player = Some(player);
            c.mailbox.push_text(welcome);
            c.mailbox.push_text(pos_msg);
        }

        // Lossless ordered edit catch-up for both late-joining and reconnecting clients!
        if missed_edits > 0 {
            self.replay_edits_to(conn_id, last_edit_seq);
        }

        let join_msg = if resumed {
            format!("{} reconnected (resumed)", joined_name)
        } else {
            format!("{} joined", joined_name)
        };
        self.broadcast_chat(&join_msg, "sys", Some(conn_id));
    }

    fn handle_move(&mut self, conn_id: u64, mv: MoveInput) {
        let current_tick = self.ticks;
        let conn = match self.conns.get_mut(&conn_id) {
            Some(c) => c,
            None => return,
        };
        let p = match conn.player.as_mut() {
            Some(p) => p,
            None => return,
        };

        // Always keep look orientation & selected hotbar fresh
        p.yaw = mv.yaw;
        p.pitch = mv.pitch.clamp(-std::f64::consts::FRAC_PI_2, std::f64::consts::FRAC_PI_2);
        p.sel = mv.sel.min(8);

        if p.await_teleport {
            if current_tick >= p.await_teleport_until {
                p.await_teleport = false;
            } else {
                return;
            }
        }

        // Sequence ordering check (wrap-safe u16)
        let seq_gap: u16 = if p.seq_init {
            let diff = mv.seq.wrapping_sub(p.ack_seq);
            if diff == 0 || diff > 32768 {
                // Out-of-order / duplicate old move packet
                return;
            }
            diff
        } else {
            1
        };

        let dt_server = current_tick.saturating_sub(p.last_move_tick).clamp(1, 40);
        // On severe jitter / burst stalls, absorb missing packets cleanly via seq_gap
        let effective_dt = dt_server.max((seq_gap as u64).min(40)) as f64;

        let nx = mv.x as f64;
        let ny = mv.y as f64;
        let nz = mv.z as f64;

        let dx = nx - p.x;
        let dy = ny - p.y;
        let dz = nz - p.z;
        let h_dist = (dx * dx + dz * dz).sqrt();

        let creative = p.mode == "creative" || p.mode == "spectator";
        let flying = (mv.flags & MF_FLY) != 0 && (creative || p.op);
        let sprint_mul = if (mv.flags & MF_SPRINT) != 0 { 1.35 } else { 1.0 };
        let max_h = if flying {
            LIMIT_FLY * (if (mv.flags & MF_SPRINT) != 0 { 2.0 } else { 1.0 }) * effective_dt
                + LIMIT_SLACK
        } else {
            LIMIT_WALK * sprint_mul * effective_dt + LIMIT_SLACK
        };
        let max_up = if flying {
            LIMIT_FLY * effective_dt + LIMIT_SLACK
        } else {
            LIMIT_UP * effective_dt + LIMIT_SLACK
        };

        let mut reject_why: Option<String> = None;
        if !nx.is_finite() || !ny.is_finite() || !nz.is_finite() || ny < -1200.0 || ny > 600.0 {
            reject_why = Some(format!("bounds y={:.2}", ny));
        } else if h_dist > max_h {
            reject_why = Some(format!("speed {:.2}>{:.2}", h_dist, max_h));
        } else if dy > max_up {
            reject_why = Some(format!("rise {:.2}>{:.2}", dy, max_up));
        }

        if let Some(why) = reject_why {
            p.violations += 1;
            p.last_violation = Some(why.clone());
            p.await_teleport = true;
            p.await_teleport_until = current_tick + 40;
            self.total_moves_rejected += 1;
            let corr = JsonVal::obj(vec![
                ("t", JsonVal::Str("pos".into())),
                ("x", JsonVal::Num(p.x)),
                ("y", JsonVal::Num(p.y)),
                ("z", JsonVal::Num(p.z)),
                ("tp", JsonVal::Num(0.0)),
                ("tick", JsonVal::Num(current_tick as f64)),
                ("ackSeq", JsonVal::Num(p.ack_seq as f64)),
                ("why", JsonVal::Str(why)),
            ])
            .to_json_string();
            conn.mailbox.push_text(corr);
            return;
        }

        let dt_secs = (effective_dt * (TICK_MS as f64)) / 1000.0;
        p.vx = dx / dt_secs;
        p.vy = dy / dt_secs;
        p.vz = dz / dt_secs;
        p.x = nx;
        p.y = ny;
        p.z = nz;
        p.flags = mv.flags;
        p.ack_seq = mv.seq;
        p.seq_init = true;
        p.last_move_tick = current_tick;
        p.state_dirty = true;
        self.total_moves_accepted += 1;
    }

    fn apply_block_edit(&mut self, dim: u8, x: i32, y: i32, z: i32, block: u16, by_player_id: u32) {
        if y < -1088 || y > 512 {
            return;
        }
        self.edit_seq += 1;
        let seq = self.edit_seq;
        self.blocks.insert((dim, x, y, z), block);
        let entry = EditEntry {
            seq,
            tick: self.ticks,
            dim,
            x,
            y,
            z,
            block,
            by_player_id,
        };
        self.edit_log.push(entry.clone());
        self.tick_edits.push(entry);
        self.total_edits_applied += 1;
    }

    fn replay_edits_to(&self, conn_id: u64, from_seq: u64) {
        let conn = match self.conns.get(&conn_id) {
            Some(c) => c,
            None => return,
        };
        // Group missed edits by dimension preserving strict monotonic seq order
        let missed: Vec<&EditEntry> = self
            .edit_log
            .iter()
            .filter(|e| e.seq > from_seq)
            .collect();
        if missed.is_empty() {
            return;
        }
        // Send in batches of up to 512 edits
        for chunk in missed.chunks(512) {
            let dim = chunk[0].dim;
            let seq_from = chunk[0].seq;
            let seq_to = chunk.last().unwrap().seq;
            let mut flat = Vec::with_capacity(chunk.len() * 4);
            for e in chunk {
                if e.dim == dim {
                    flat.push(JsonVal::Num(e.x as f64));
                    flat.push(JsonVal::Num(e.y as f64));
                    flat.push(JsonVal::Num(e.z as f64));
                    flat.push(JsonVal::Num(e.block as f64));
                }
            }
            let msg = JsonVal::obj(vec![
                ("t", JsonVal::Str("edits".into())),
                ("dim", JsonVal::Num(dim as f64)),
                ("fromSeq", JsonVal::Num(seq_from as f64)),
                ("editSeq", JsonVal::Num(seq_to as f64)),
                ("replay", JsonVal::Bool(true)),
                ("tick", JsonVal::Num(self.ticks as f64)),
                ("list", JsonVal::Arr(flat)),
            ])
            .to_json_string();
            conn.mailbox.push_text(msg);
        }
    }

    fn send_columns(&self, conn_id: u64, dim: u8, cols_arr: &[JsonVal]) {
        let conn = match self.conns.get(&conn_id) {
            Some(c) => c,
            None => return,
        };
        let mut requested: HashSet<(i32, i32)> = HashSet::new();
        for item in cols_arr.iter().take(1024) {
            if let Some(pair) = item.as_arr() {
                if pair.len() >= 2 {
                    if let (Some(cx), Some(cz)) = (pair[0].as_i64(), pair[1].as_i64()) {
                        requested.insert((cx as i32, cz as i32));
                    }
                }
            }
        }
        let mut by_col: HashMap<(i32, i32), HashMap<(i32, i32, i32), Vec<JsonVal>>> = HashMap::new();
        for (&(d, x, y, z), &b) in &self.blocks {
            if d != dim {
                continue;
            }
            let cx = x >> 4;
            let cz = z >> 4;
            if !requested.contains(&(cx, cz)) {
                continue;
            }
            let cy = y >> 4;
            let local_idx = (x & 15) + ((z & 15) << 4) + ((y & 15) << 8);
            let entry = by_col
                .entry((cx, cz))
                .or_default()
                .entry((cx, cy, cz))
                .or_default();
            entry.push(JsonVal::Num(local_idx as f64));
            entry.push(JsonVal::Num(b as f64));
        }

        let mut cols_obj = Vec::new();
        for (cx, cz) in requested {
            let mut secs_obj = Vec::new();
            if let Some(secs) = by_col.remove(&(cx, cz)) {
                for ((sx, sy, sz), arr) in secs {
                    secs_obj.push((format!("{},{},{}", sx, sy, sz), JsonVal::Arr(arr)));
                }
            }
            cols_obj.push((format!("{},{}", cx, cz), JsonVal::Obj(secs_obj)));
        }

        let resp = JsonVal::obj(vec![
            ("t", JsonVal::Str("cols".into())),
            ("dim", JsonVal::Num(dim as f64)),
            ("editSeq", JsonVal::Num(self.edit_seq as f64)),
            ("cols", JsonVal::Obj(cols_obj)),
        ])
        .to_json_string();
        conn.mailbox.push_text(resp);
    }

    fn handle_chat(&mut self, conn_id: u64, text: &str) {
        let (name, is_op) = match self.conns.get(&conn_id).and_then(|c| c.player.as_ref()) {
            Some(p) => (p.name.clone(), p.op),
            None => return,
        };
        if !text.starts_with('/') {
            self.broadcast_chat(&format!("<{}> {}", name, text), "", None);
            return;
        }
        let parts: Vec<&str> = text[1..].split_whitespace().collect();
        let cmd = parts.first().copied().unwrap_or("");
        let reply = |c: &ActiveConn, s: String| {
            let j = JsonVal::obj(vec![
                ("t", JsonVal::Str("chat".into())),
                ("text", JsonVal::Str(s)),
                ("cls", JsonVal::Str("sys".into())),
            ])
            .to_json_string();
            c.mailbox.push_text(j);
        };
        match cmd {
            "who" | "list" => {
                let names: Vec<String> = self
                    .conns
                    .values()
                    .filter_map(|c| c.player.as_ref().map(|p| p.name.clone()))
                    .collect();
                if let Some(c) = self.conns.get(&conn_id) {
                    reply(c, format!("Online: {}", names.join(", ")));
                }
            }
            "seed" => {
                if let Some(c) = self.conns.get(&conn_id) {
                    reply(c, format!("Seed: {}", self.seed));
                }
            }
            "gamemode" if is_op => {
                if let Some(&mode) = parts.get(1) {
                    if matches!(mode, "survival" | "creative" | "spectator") {
                        if let Some(c) = self.conns.get_mut(&conn_id) {
                            if let Some(ref mut p) = c.player {
                                p.mode = mode.to_string();
                                reply(c, format!("Gamemode set to {}", mode));
                            }
                        }
                    }
                }
            }
            "tp" if is_op && parts.len() >= 4 => {
                if let (Ok(x), Ok(y), Ok(z)) = (
                    parts[1].parse::<f64>(),
                    parts[2].parse::<f64>(),
                    parts[3].parse::<f64>(),
                ) {
                    if x.is_finite() && y.is_finite() && z.is_finite() {
                        if let Some(c) = self.conns.get_mut(&conn_id) {
                            if let Some(ref mut p) = c.player {
                                p.x = x;
                                p.y = y;
                                p.z = z;
                                p.vx = 0.0;
                                p.vy = 0.0;
                                p.vz = 0.0;
                                p.await_teleport = true;
                                p.await_teleport_until = self.ticks + 40;
                                let pos_msg = JsonVal::obj(vec![
                                    ("t", JsonVal::Str("pos".into())),
                                    ("x", JsonVal::Num(p.x)),
                                    ("y", JsonVal::Num(p.y)),
                                    ("z", JsonVal::Num(p.z)),
                                    ("yaw", JsonVal::Num(p.yaw)),
                                    ("tp", JsonVal::Num(1.0)),
                                    ("tick", JsonVal::Num(self.ticks as f64)),
                                    ("ackSeq", JsonVal::Num(p.ack_seq as f64)),
                                ])
                                .to_json_string();
                                c.mailbox.push_text(pos_msg);
                            }
                        }
                    }
                }
            }
            _ => {
                if let Some(c) = self.conns.get(&conn_id) {
                    reply(c, format!("Unknown or restricted command: /{}", cmd));
                }
            }
        }
    }

    fn broadcast_chat(&self, text: &str, cls: &str, except: Option<u64>) {
        let payload = JsonVal::obj(vec![
            ("t", JsonVal::Str("chat".into())),
            ("text", JsonVal::Str(text.into())),
            ("cls", JsonVal::Str(cls.into())),
            ("tick", JsonVal::Num(self.ticks as f64)),
        ])
        .to_json_string();
        for (&cid, c) in &self.conns {
            if c.player.is_some() && Some(cid) != except {
                c.mailbox.push_text(payload.clone());
            }
        }
    }

    /// Execute one authoritative 20 Hz simulation tick (50 ms budget).
    pub fn step_tick(&mut self) {
        let t0 = Instant::now();
        self.ticks += 1;
        self.time = (self.time + 1) % 24000;

        // 1. Broadcast authoritative block edits accumulated this tick (strictly ordered with editSeq)
        if !self.tick_edits.is_empty() {
            let drained: Vec<EditEntry> = std::mem::take(&mut self.tick_edits);
            let mut by_dim: BTreeMap<u8, Vec<EditEntry>> = BTreeMap::new();
            for e in drained {
                by_dim.entry(e.dim).or_default().push(e);
            }
            for (dim, list) in by_dim {
                let seq_from = list.first().unwrap().seq;
                let seq_to = list.last().unwrap().seq;
                let mut flat = Vec::with_capacity(list.len() * 4);
                for e in &list {
                    flat.push(JsonVal::Num(e.x as f64));
                    flat.push(JsonVal::Num(e.y as f64));
                    flat.push(JsonVal::Num(e.z as f64));
                    flat.push(JsonVal::Num(e.block as f64));
                }
                let msg = JsonVal::obj(vec![
                    ("t", JsonVal::Str("edits".into())),
                    ("dim", JsonVal::Num(dim as f64)),
                    ("fromSeq", JsonVal::Num(seq_from as f64)),
                    ("editSeq", JsonVal::Num(seq_to as f64)),
                    ("tick", JsonVal::Num(self.ticks as f64)),
                    ("list", JsonVal::Arr(flat)),
                ])
                .to_json_string();
                for c in self.conns.values() {
                    if c.player.is_some() {
                        c.mailbox.push_text(msg.clone());
                    }
                }
            }
        }

        // 2. Send compact authoritative reconciliation state (`ackSeq` + server `tick` + `editSeq`)
        if self.ticks % 2 == 0 {
            for c in self.conns.values_mut() {
                if let Some(ref mut p) = c.player {
                    if p.state_dirty || self.ticks % 20 == 0 {
                        p.state_dirty = false;
                        let st = JsonVal::obj(vec![
                            ("t", JsonVal::Str("state".into())),
                            ("tick", JsonVal::Num(self.ticks as f64)),
                            ("ackSeq", JsonVal::Num(p.ack_seq as f64)),
                            ("editSeq", JsonVal::Num(self.edit_seq as f64)),
                            ("x", JsonVal::Num(round3(p.x))),
                            ("y", JsonVal::Num(round3(p.y))),
                            ("z", JsonVal::Num(round3(p.z))),
                            ("vx", JsonVal::Num(round2(p.vx))),
                            ("vy", JsonVal::Num(round2(p.vy))),
                            ("vz", JsonVal::Num(round2(p.vz))),
                            ("rttMs", JsonVal::Num(round2(p.rtt_ms))),
                            ("jitterMs", JsonVal::Num(round2(p.jitter_ms))),
                        ])
                        .to_json_string();
                        c.mailbox.push_text(st);
                    }
                }
            }
        }

        // 3. 10 Hz Delta-Compressed Binary SNAP (every 2 ticks) with Drop-Oldest Backpressure Protection!
        if self.ticks % 2 == 0 && self.conns.len() > 1 {
            let all_players: Vec<(u64, u8, SnapEntInput)> = self
                .conns
                .iter()
                .filter_map(|(&cid, c)| {
                    c.player.as_ref().map(|p| {
                        let eflags = (if (p.flags & MF_GROUND) != 0 { EF_GROUND } else { 0 })
                            | (if (p.flags & MF_SNEAK) != 0 { EF_SNEAK } else { 0 })
                            | (if p.health <= 0.0 { EF_DEAD } else { 0 });
                        (
                            cid,
                            p.dim,
                            SnapEntInput {
                                id: PLAYER_ID0.wrapping_add(p.id),
                                kind: KIND_PLAYER,
                                name_type: p.name.clone(),
                                x: p.x,
                                y: p.y,
                                z: p.z,
                                yaw: p.yaw,
                                pitch: p.pitch,
                                hp: p.health,
                                flags: eflags,
                                n: 0,
                            },
                        )
                    })
                })
                .collect();

            let tick32 = self.ticks as u32;
            for (&cid, c) in &self.conns {
                let me = match c.player.as_ref() {
                    Some(p) => p,
                    None => continue,
                };
                let max_r = (me.rd * 16).min(256) as f64;
                let max_r2 = max_r * max_r;
                let visible: Vec<SnapEntInput> = all_players
                    .iter()
                    .filter(|(other_cid, dim, ent)| {
                        *other_cid != cid
                            && *dim == me.dim
                            && ((ent.x - me.x).powi(2) + (ent.z - me.z).powi(2)) <= max_r2
                            && (ent.y - me.y).abs() <= 96.0
                    })
                    .map(|(_, _, ent)| ent.clone())
                    .collect();

                if c.mailbox
                    .enqueue_snap_with(|base| build_snap(tick32, &visible, base))
                {
                    self.total_snaps_sent += 1;
                }
            }
        }

        // 4. 1 Hz Time broadcast
        if self.ticks % 20 == 0 {
            let tmsg = JsonVal::obj(vec![
                ("t", JsonVal::Str("time".into())),
                ("time", JsonVal::Num(self.time as f64)),
                ("dawn", JsonVal::Bool(false)),
                ("weather", JsonVal::Null),
            ])
            .to_json_string();
            for c in self.conns.values() {
                if c.player.is_some() {
                    c.mailbox.push_text(tmsg.clone());
                }
            }
        }

        // 5. 0.5 Hz RFC 6455 WebSocket Wire Ping for automatic RTT + Jitter tracking
        if self.ticks % 40 == 0 {
            let now_us = self.started_at.elapsed().as_micros() as u64;
            let payload = now_us.to_be_bytes().to_vec();
            for c in self.conns.values() {
                if c.player.is_some() {
                    c.mailbox.push_reliable(OP_PING, payload.clone());
                }
            }
        }

        // 6. Expire stale unjoined sockets (>15s) and expired resumable sessions (>300s)
        if self.ticks % 100 == 0 {
            let stale_unjoined: Vec<u64> = self
                .conns
                .iter()
                .filter(|(_, c)| c.player.is_none() && c.connected_at.elapsed().as_secs() > 15)
                .map(|(&cid, _)| cid)
                .collect();
            for cid in stale_unjoined {
                self.handle_disconnect(cid);
            }
            self.resumable
                .retain(|_, entry| entry.disconnected_at.elapsed().as_secs() <= 300);
        }

        // 7. Record tick duration and refresh shared lock-free HTTP metrics snapshot
        let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
        if self.tick_samples_ms.len() < 1024 {
            self.tick_samples_ms.push(elapsed_ms);
        } else {
            self.tick_samples_ms[self.tick_sample_idx] = elapsed_ms;
            self.tick_sample_idx = (self.tick_sample_idx + 1) % 1024;
        }
        self.tick_sum_ms += elapsed_ms;
        if elapsed_ms > self.max_tick_ms {
            self.max_tick_ms = elapsed_ms;
        }
        if elapsed_ms > TICK_MS as f64 {
            self.overruns += 1;
        }

        if self.ticks % 5 == 0 {
            self.refresh_metrics();
        }
    }

    pub fn refresh_metrics(&self) {
        let mut sorted = self.tick_samples_ms.clone();
        sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let q = |f: f64| -> f64 {
            if sorted.is_empty() {
                0.0
            } else {
                let idx = ((sorted.len() as f64) * f).floor() as usize;
                sorted[idx.min(sorted.len() - 1)]
            }
        };

        let mut active_dropped = self.closed_dropped_snaps;
        let mut active_bp = self.closed_backpressure_disconnects;
        let mut players = Vec::new();
        for c in self.conns.values() {
            let ds = c.mailbox.dropped_snaps.load(Ordering::Relaxed);
            let bp = c.mailbox.backpressure_events.load(Ordering::Relaxed);
            active_dropped += ds;
            active_bp += bp;
            if let Some(ref p) = c.player {
                players.push(PlayerMetric {
                    id: p.id,
                    name: p.name.clone(),
                    dim: p.dim,
                    pos: [p.x, p.y, p.z],
                    vel: [p.vx, p.vy, p.vz],
                    health: p.health,
                    ack_seq: p.ack_seq,
                    rtt_ms: p.rtt_ms,
                    jitter_ms: p.jitter_ms,
                    kb_in: c.bytes_in.load(Ordering::Relaxed) as f64 / 1024.0,
                    kb_out: c.mailbox.bytes_out.load(Ordering::Relaxed) as f64 / 1024.0,
                    dropped_snaps: ds,
                    queue_depth: c.mailbox.queue_depth(),
                    violations: p.violations,
                    last_violation: p.last_violation.clone(),
                });
            }
        }
        players.sort_by_key(|p| p.id);

        let snap = MetricsSnapshot {
            world: self.world_name.clone(),
            seed: self.seed.clone(),
            host: self.host.clone(),
            port: self.port,
            ticks: self.ticks,
            time: self.time,
            uptime_s: self.started_at.elapsed().as_secs(),
            edit_seq: self.edit_seq,
            total_blocks_modified: self.blocks.len(),
            world_edit_hash: self.world_edit_hash(),
            tick_ms_avg: if self.ticks > 0 {
                self.tick_sum_ms / self.ticks as f64
            } else {
                0.0
            },
            tick_ms_p50: q(0.50),
            tick_ms_p90: q(0.90),
            tick_ms_p99: q(0.99),
            tick_ms_max: self.max_tick_ms,
            overruns: self.overruns,
            rss_mb: read_rss_mb(),
            total_connections: self.total_connections,
            active_connections: self.conns.len(),
            resumed_sessions: self.resumed_sessions,
            resumable_pool: self.resumable.len(),
            total_moves_accepted: self.total_moves_accepted,
            total_moves_rejected: self.total_moves_rejected,
            total_edits_applied: self.total_edits_applied,
            total_snaps_sent: self.total_snaps_sent,
            total_dropped_snaps: active_dropped,
            total_backpressure_disconnects: active_bp,
            players,
        };

        if let Ok(mut w) = self.shared_metrics.write() {
            *w = snap;
        }
    }
}

fn update_rtt_jitter(p: &mut PlayerState, sample_ms: f64) {
    if p.rtt_samples == 0 {
        p.rtt_ms = sample_ms;
        p.jitter_ms = 0.0;
    } else {
        let prev = p.last_rtt_sample.unwrap_or(sample_ms);
        let diff = (sample_ms - prev).abs();
        // RFC 3550 smoothed jitter estimator
        p.jitter_ms = p.jitter_ms + (diff - p.jitter_ms) / 16.0;
        p.rtt_ms = p.rtt_ms * 0.8 + sample_ms * 0.2;
    }
    p.last_rtt_sample = Some(sample_ms);
    p.rtt_samples += 1;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ws::ClientMailbox;

    #[test]
    fn test_move_codec_roundtrip() {
        let inp = MoveInput {
            seq: 4242,
            x: 123.5,
            y: 128.25,
            z: -45.75,
            yaw: 1.57,
            pitch: -0.45,
            flags: MF_GROUND | MF_SPRINT,
            sel: 3,
        };
        let bytes = encode_move(&inp);
        assert_eq!(bytes.len(), MOVE_BYTES);
        assert_eq!(bytes[0], MSG_MOVE);
        let out = decode_move(&bytes).expect("decode_move");
        assert_eq!(out.seq, 4242);
        assert!((out.x - 123.5).abs() < 1e-4);
        assert!((out.y - 128.25).abs() < 1e-4);
        assert!((out.z - (-45.75)).abs() < 1e-4);
        assert!((out.yaw - 1.57).abs() < 1e-3);
        assert!((out.pitch - (-0.45)).abs() < 1e-3);
        assert_eq!(out.flags, MF_GROUND | MF_SPRINT);
        assert_eq!(out.sel, 3);
    }

    #[test]
    fn test_drop_oldest_snapshot_preserves_delta_baseline() {
        let mb = ClientMailbox::new();
        let mut client_state: HashMap<u32, DecodedSnapEnt> = HashMap::new();

        // Snapshot 1: entity created, writer pops & commits baseline
        let e1 = vec![SnapEntInput {
            id: PLAYER_ID0 + 1,
            kind: KIND_PLAYER,
            name_type: "Alice".into(),
            x: 1.0,
            y: 128.0,
            z: 2.0,
            yaw: 0.0,
            pitch: 0.0,
            hp: 20.0,
            flags: EF_GROUND,
            n: 0,
        }];
        assert!(mb.enqueue_snap_with(|base| build_snap(1, &e1, base)));
        let wire1 = {
            let mut g = mb.inner.lock().unwrap();
            let s = g.pending_snap.take().unwrap();
            g.committed_base = g.pending_snap_base.take().unwrap();
            s
        };
        let m1 = decode_snap(&wire1, &mut client_state).expect("snap 1");
        assert_eq!(m1.created, 1);

        // Now simulate slow 3G client: 25 snapshots enqueued while writer is stalled!
        for step in 2..=26u32 {
            let e_step = vec![SnapEntInput {
                id: PLAYER_ID0 + 1,
                kind: KIND_PLAYER,
                name_type: "Alice".into(),
                x: 1.0 + step as f64 * 0.5,
                y: 128.0,
                z: 2.0 - step as f64 * 0.25,
                yaw: 0.5,
                pitch: 0.0,
                hp: 20.0,
                flags: EF_GROUND,
                n: 0,
            }];
            assert!(mb.enqueue_snap_with(|base| build_snap(step, &e_step, base)));
        }
        assert_eq!(mb.dropped_snaps.load(Ordering::Relaxed), 24);

        // Writer unblocks and pops ONLY the latest (26th) snapshot!
        let wire26 = {
            let mut g = mb.inner.lock().unwrap();
            let s = g.pending_snap.take().unwrap();
            g.committed_base = g.pending_snap_base.take().unwrap();
            s
        };
        let m26 = decode_snap(&wire26, &mut client_state).expect("snap 26 after 24 drops");
        assert_eq!(m26.tick, 26);
        assert_eq!(m26.updated, 1);
        let ent = client_state.get(&(PLAYER_ID0 + 1)).unwrap();
        assert!((ent.x - (1.0 + 26.0 * 0.5)).abs() < 0.05);
        assert!((ent.z - (2.0 - 26.0 * 0.25)).abs() < 0.05);
    }
}
