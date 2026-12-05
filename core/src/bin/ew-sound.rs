//! `ew-sound`: Fast native CLI for Emberwild's procedural SoundLab synth engine.
//! Usage:
//!   ew-sound list
//!   ew-sound render <preset|all> [out_dir] [--sr 48000] [--seed 1337]
//!   ew-sound eval <file.patch> <out.wav> [--sr 48000] [--seed 1337]
//!   ew-sound showcase <out.wav> [--sr 48000] [--seed 1337]
#![forbid(unsafe_code)]

use core_bg::soundlab::{encode_wav_16bit, parse_patch, preset, render_patch, RenderStats, StereoBuffer, PRESET_NAMES};
use std::env;
use std::fs;
use std::path::PathBuf;
use std::time::Instant;

fn arg_val(args: &[String], flag: &str) -> Option<String> {
    args.windows(2).find(|w| w[0] == flag).map(|w| w[1].clone())
}

fn render_one(name: &str, out_path: &PathBuf, sr: u32, seed: u32) -> Result<(), String> {
    let p = preset(name).ok_or_else(|| format!("unknown preset {name:?} (try `ew-sound list`)"))?;
    let t0 = Instant::now();
    let buf = render_patch(&p, sr, seed);
    let wav = encode_wav_16bit(&buf);
    if let Some(parent) = out_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(out_path, &wav).map_err(|e| e.to_string())?;
    let ms = t0.elapsed().as_millis();
    println!(
        "  {:<15} {:4.1}s  peak={:5.1}dB  rms={:5.1}dB  crest={:4.1}dB  {:4}ms  -> {}",
        name,
        p.duration,
        buf.stats.peak_db,
        buf.stats.rms_db,
        buf.stats.crest_db,
        ms,
        out_path.display()
    );
    Ok(())
}

fn main() {
    let args: Vec<String> = env::args().collect();
    let sr: u32 = arg_val(&args, "--sr").and_then(|s| s.parse().ok()).unwrap_or(48000);
    let seed: u32 = arg_val(&args, "--seed").and_then(|s| s.parse().ok()).unwrap_or(20261205);
    let cmd = args.get(1).map(String::as_str).unwrap_or("list");

    match cmd {
        "list" => {
            println!("Emberwild SoundLab procedural presets (pure Rust, zero samples):");
            for &name in PRESET_NAMES {
                let p = preset(name).unwrap();
                println!("  {:<15} ({:3.1}s)  {}", name, p.duration, p.description);
            }
        }
        "render" => {
            let target = args.get(2).map(String::as_str).unwrap_or("all");
            let out_dir = PathBuf::from(args.get(3).filter(|a| !a.starts_with("--")).map(String::as_str).unwrap_or("sounds-out"));
            let names: Vec<&str> = if target == "all" { PRESET_NAMES.to_vec() } else { vec![target] };
            for name in names {
                let out_path = out_dir.join(format!("{name}.wav"));
                if let Err(e) = render_one(name, &out_path, sr, seed) {
                    eprintln!("error: {e}");
                    std::process::exit(1);
                }
            }
        }
        "eval" => {
            if args.len() < 4 {
                eprintln!("usage: ew-sound eval <file.patch> <out.wav> [--sr 48000] [--seed 1337]");
                std::process::exit(2);
            }
            let src = fs::read_to_string(&args[2]).unwrap_or_else(|e| { eprintln!("read {}: {e}", args[2]); std::process::exit(1); });
            let p = parse_patch(&src).unwrap_or_else(|e| { eprintln!("parse {}: {e}", args[2]); std::process::exit(1); });
            let t0 = Instant::now();
            let buf = render_patch(&p, sr, seed);
            let wav = encode_wav_16bit(&buf);
            fs::write(&args[3], &wav).unwrap_or_else(|e| { eprintln!("write {}: {e}", args[3]); std::process::exit(1); });
            println!(
                "  {:<15} {:4.1}s  peak={:5.1}dB  rms={:5.1}dB  crest={:4.1}dB  {:4}ms  -> {}",
                p.name, p.duration, buf.stats.peak_db, buf.stats.rms_db, buf.stats.crest_db, t0.elapsed().as_millis(), args[3]
            );
        }
        "showcase" => {
            let out_path = PathBuf::from(args.get(2).map(String::as_str).unwrap_or("showcase.wav"));
            let gap = (0.45 * sr as f32) as usize;
            let mut left = Vec::new();
            let mut right = Vec::new();
            let t0 = Instant::now();
            for (idx, &name) in PRESET_NAMES.iter().enumerate() {
                let p = preset(name).unwrap();
                let buf = render_patch(&p, sr, seed.wrapping_add(idx as u32 * 97));
                left.extend_from_slice(&buf.left);
                right.extend_from_slice(&buf.right);
                left.resize(left.len() + gap, 0.0);
                right.resize(right.len() + gap, 0.0);
                println!("  + {:<15} ({:4.1}s) rms={:5.1}dB", name, p.duration, buf.stats.rms_db);
            }
            let total = StereoBuffer {
                stats: RenderStats { frames: left.len(), sr, peak_db: -1.0, rms_db: -12.0, crest_db: 11.0 },
                left,
                right,
            };
            let wav = encode_wav_16bit(&total);
            if let Some(parent) = out_path.parent() { let _ = fs::create_dir_all(parent); }
            fs::write(&out_path, &wav).unwrap_or_else(|e| { eprintln!("write: {e}"); std::process::exit(1); });
            println!("Showcase rendered ({:.1}s) in {}ms -> {}", total.left.len() as f32 / sr as f32, t0.elapsed().as_millis(), out_path.display());
        }
        _ => {
            eprintln!("usage: ew-sound [list | render <preset|all> [out_dir] | eval <file.patch> <out.wav> | showcase <out.wav>]");
            std::process::exit(2);
        }
    }
}
