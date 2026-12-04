//! Particle simulation inner loop (`src/particles.js update()`, 1:1 parity with JS).
//! Runs swap-remove, gravity, air drag, magic swirl, near-eye ambient kill, wind drift + flutter,
//! position integration, size grow/shrink, spin, texel dissolve fade, and sprite frame animation.
//! Records indices of particles that need world block collision (`has_world && grav > 0.5`) along
//! with their pre-step positions so JS resolves rare voxel collisions with exact 1:1 parity.

pub struct ParticlesState {
    pub cap: usize,
    pub pos: Vec<f32>,
    pub vel: Vec<f32>,
    pub col: Vec<f32>,
    pub uv: Vec<f32>,
    pub lit: Vec<f32>,
    pub misc: Vec<f32>,
    pub org: Vec<f32>,
    pub life: Vec<f32>,
    pub life0: Vec<f32>,
    pub size0: Vec<f32>,
    pub grav: Vec<f32>,
    pub drag: Vec<f32>,
    pub spin: Vec<f32>,
    pub swirl: Vec<f32>,
    pub base: Vec<f32>,
    pub anim: Vec<u8>,
    pub flag: Vec<u8>,
    // Collision candidates (particles with grav > 0.5 when has_world != 0):
    // idx[k] = particle index after swap-remove; old_pos[k*3..+3] = position prior to step
    pub col_idx: Vec<u32>,
    pub col_old: Vec<f32>,
    pub col_n: u32,
}

impl ParticlesState {
    pub fn new() -> Self {
        Self {
            cap: 0,
            pos: Vec::new(),
            vel: Vec::new(),
            col: Vec::new(),
            uv: Vec::new(),
            lit: Vec::new(),
            misc: Vec::new(),
            org: Vec::new(),
            life: Vec::new(),
            life0: Vec::new(),
            size0: Vec::new(),
            grav: Vec::new(),
            drag: Vec::new(),
            spin: Vec::new(),
            swirl: Vec::new(),
            base: Vec::new(),
            anim: Vec::new(),
            flag: Vec::new(),
            col_idx: Vec::new(),
            col_old: Vec::new(),
            col_n: 0,
        }
    }

    pub fn ensure(&mut self, n: usize) {
        if self.cap >= n {
            return;
        }
        let c = n.max(256);
        self.cap = c;
        self.pos.resize(c * 3, 0.0);
        self.vel.resize(c * 3, 0.0);
        self.col.resize(c * 3, 0.0);
        self.uv.resize(c * 4, 0.0);
        self.lit.resize(c * 3, 0.0);
        self.misc.resize(c * 3, 0.0);
        self.org.resize(c * 2, 0.0);
        self.life.resize(c, 0.0);
        self.life0.resize(c, 0.0);
        self.size0.resize(c, 0.0);
        self.grav.resize(c, 0.0);
        self.drag.resize(c, 0.0);
        self.spin.resize(c, 0.0);
        self.swirl.resize(c, 0.0);
        self.base.resize(c, 0.0);
        self.anim.resize(c, 0);
        self.flag.resize(c, 0);
        self.col_idx.resize(c, 0);
        self.col_old.resize(c * 3, 0.0);
    }

    #[inline(always)]
    fn swap_slot(&mut self, i: usize, last: usize) {
        let i3 = i * 3;
        let l3 = last * 3;
        self.pos[i3] = self.pos[l3];
        self.pos[i3 + 1] = self.pos[l3 + 1];
        self.pos[i3 + 2] = self.pos[l3 + 2];

        self.vel[i3] = self.vel[l3];
        self.vel[i3 + 1] = self.vel[l3 + 1];
        self.vel[i3 + 2] = self.vel[l3 + 2];

        self.col[i3] = self.col[l3];
        self.col[i3 + 1] = self.col[l3 + 1];
        self.col[i3 + 2] = self.col[l3 + 2];

        self.lit[i3] = self.lit[l3];
        self.lit[i3 + 1] = self.lit[l3 + 1];
        self.lit[i3 + 2] = self.lit[l3 + 2];

        self.misc[i3] = self.misc[l3];
        self.misc[i3 + 1] = self.misc[l3 + 1];
        self.misc[i3 + 2] = self.misc[l3 + 2];

        let i4 = i * 4;
        let l4 = last * 4;
        self.uv[i4] = self.uv[l4];
        self.uv[i4 + 1] = self.uv[l4 + 1];
        self.uv[i4 + 2] = self.uv[l4 + 2];
        self.uv[i4 + 3] = self.uv[l4 + 3];

        let i2 = i * 2;
        let l2 = last * 2;
        self.org[i2] = self.org[l2];
        self.org[i2 + 1] = self.org[l2 + 1];

        self.life[i] = self.life[last];
        self.life0[i] = self.life0[last];
        self.size0[i] = self.size0[last];
        self.grav[i] = self.grav[last];
        self.drag[i] = self.drag[last];
        self.spin[i] = self.spin[last];
        self.swirl[i] = self.swirl[last];
        self.base[i] = self.base[last];
        self.anim[i] = self.anim[last];
        self.flag[i] = self.flag[last];
    }

    /// Runs the 1:1 particle update loop for `n_in` particles.
    /// Returns the new live particle count `n_out`.
    #[allow(clippy::too_many_arguments)]
    pub fn step(
        &mut self,
        n_in: usize,
        dt: f64,
        has_world: bool,
        has_near_kill: bool,
        nk_x: f64,
        nk_y: f64,
        nk_z: f64,
        nk_d_sq: f64,
        wind_x: f64,
        wind_z: f64,
    ) -> u32 {
        self.ensure(n_in);
        let step = dt * 20.0;
        let wind_blend = (dt * 2.0).min(1.0);
        let mut n = n_in;
        let mut col_n = 0usize;
        let mut i = 0usize;

        while i < n {
            let l = (self.life[i] as f64 - dt) as f32;
            self.life[i] = l;
            if l <= 0.0 {
                n -= 1;
                self.swap_slot(i, n);
                continue;
            }
            let j = i * 3;
            let fl = self.flag[i];

            let mut vx = self.vel[j] as f64;
            let mut vy = (self.vel[j + 1] as f64 - dt * self.grav[i] as f64) as f32 as f64;
            let mut vz = self.vel[j + 2] as f64;

            let dr = self.drag[i] as f64;
            if dr > 0.0 {
                let k = (1.0 - dt * dr).max(0.0);
                vx = (vx * k) as f32 as f64;
                vy = (vy * k) as f32 as f64;
                vz = (vz * k) as f32 as f64;
            }

            let sw = self.swirl[i] as f64;
            if sw > 0.0 {
                let dx = self.pos[j] as f64 - self.org[i * 2] as f64;
                let dz = self.pos[j + 2] as f64 - self.org[i * 2 + 1] as f64;
                let s = sw * dt * 0.05;
                vx = (vx - dz * s) as f32 as f64;
                vz = (vz + dx * s) as f32 as f64;
            }

            if (fl & 4) != 0 && has_near_kill {
                let ex = self.pos[j] as f64 - nk_x;
                let ey = self.pos[j + 1] as f64 - nk_y;
                let ez = self.pos[j + 2] as f64 - nk_z;
                if ex * ex + ey * ey + ez * ez < nk_d_sq {
                    if (self.life[i] as f64) > 0.001 {
                        self.life[i] = 0.001f32;
                    }
                }
            }

            if (fl & 2) != 0 {
                let ph = (i as f64) * 1.7 + (self.life[i] as f64) * 3.1;
                vx = (vx + (wind_x * 0.05 + ph.sin() * 0.012 - vx) * wind_blend) as f32 as f64;
                vz = (vz + (wind_z * 0.05 + (ph * 1.3).cos() * 0.012 - vz) * wind_blend) as f32 as f64;
                if vy < -0.035 {
                    vy = -0.035f32 as f64;
                }
            }

            self.vel[j] = vx as f32;
            self.vel[j + 1] = vy as f32;
            self.vel[j + 2] = vz as f32;

            let ox = self.pos[j];
            let oy = self.pos[j + 1];
            let oz = self.pos[j + 2];

            let nx = (ox as f64 + (self.vel[j] as f64) * step) as f32;
            let ny = (oy as f64 + (self.vel[j + 1] as f64) * step) as f32;
            let nz = (oz as f64 + (self.vel[j + 2] as f64) * step) as f32;

            if has_world && self.grav[i] > 0.5 {
                self.col_idx[col_n] = i as u32;
                let co = col_n * 3;
                self.col_old[co] = ox;
                self.col_old[co + 1] = oy;
                self.col_old[co + 2] = oz;
                col_n += 1;
            }

            self.pos[j] = nx;
            self.pos[j + 1] = ny;
            self.pos[j + 2] = nz;

            let f = (self.life[i] as f64) / (self.life0[i] as f64);
            let u = 1.0 - f;
            let mut s = self.size0[i] as f64;
            if (fl & 16) != 0 {
                if f < 0.3 {
                    s *= f / 0.3;
                }
            }
            if (fl & 8) != 0 {
                s *= 1.0 + u * 0.9;
            }
            self.misc[j] = s as f32;
            self.misc[j + 1] = (self.misc[j + 1] as f64 + (self.spin[i] as f64) * dt) as f32;
            self.misc[j + 2] = if (fl & 32) != 0 {
                1.0
            } else if f < 0.35 {
                (f / 0.35) as f32
            } else {
                1.0
            };
            let an = self.anim[i];
            if an > 1 {
                let frame = (u * (an as f64)).floor().min((an - 1) as f64);
                self.uv[i * 4] = (self.base[i] as f64 + frame) as f32;
            }

            i += 1;
        }

        self.col_n = col_n as u32;
        n as u32
    }
}
