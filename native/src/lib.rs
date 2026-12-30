#![deny(clippy::all)]

use std::collections::HashMap;
use std::fs::{self, File};
use std::path::Path;

use md5::{Digest, Md5};
use napi::bindgen_prelude::*;
use napi_derive::napi;
use rayon::prelude::*;
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

const BANKS: [&str; 4] = ["", "normal", "soft", "drum"];
const KINDS: [&str; 4] = ["normal", "whistle", "finish", "clap"];

// ============================================================================
// Part 1: Beatmap, BPM, Hitsound & Collection Parsers
// ============================================================================

#[napi(object)]
pub struct TempoInfo {
  pub bpm: f64,
  pub low: Option<f64>,
  pub high: Option<f64>,
}

fn parse_tempo_inner(text: &str) -> Option<TempoInfo> {
  let mut in_timing = false;
  let mut first: Option<f64> = None;
  let mut low = f64::INFINITY;
  let mut high = f64::NEG_INFINITY;

  for raw in text.lines() {
    let line = raw.trim_end_matches('\r');
    if !in_timing {
      if line.trim_end().eq_ignore_ascii_case("[TimingPoints]") {
        in_timing = true;
      }
      continue;
    }
    if line.starts_with('[') {
      break;
    }
    let mut parts = line.split(',');
    let offset = parts.next().and_then(|s| s.trim().parse::<f64>().ok());
    let length = parts.next().and_then(|s| s.trim().parse::<f64>().ok());
    let _meter = parts.next();
    let _set = parts.next();
    let _idx = parts.next();
    let _vol = parts.next();
    let red = parts.next().and_then(|s| s.trim().parse::<f64>().ok());
    let (Some(offset), Some(length)) = (offset, length) else {
      continue;
    };
    if !offset.is_finite() || !(length > 0.0) || red == Some(0.0) {
      continue;
    }
    let bpm = 60000.0 / length;
    if (1.0..=5000.0).contains(&bpm) {
      let rounded = (bpm * 100.0).round() / 100.0;
      if first.is_none() {
        first = Some(rounded);
      }
      if rounded < low {
        low = rounded;
      }
      if rounded > high {
        high = rounded;
      }
    }
  }

  let bpm = first?;
  if (low - high).abs() < f64::EPSILON {
    Some(TempoInfo {
      bpm,
      low: None,
      high: None,
    })
  } else {
    Some(TempoInfo {
      bpm,
      low: Some(low),
      high: Some(high),
    })
  }
}

#[napi]
pub fn parse_tempo(text: String) -> Option<TempoInfo> {
  parse_tempo_inner(&text)
}

#[napi(object)]
pub struct TempoBatchItem {
  pub file: String,
  pub low: Option<f64>,
  pub high: Option<f64>,
  pub no_timing: bool,
  pub skipped: bool,
}

fn is_hex64(s: &str) -> bool {
  s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

fn is_osu_without_timing(text: &str) -> bool {
  let trimmed = text.trim_start_matches(|c: char| c.is_whitespace() || c == '\u{feff}');
  let lower = trimmed.get(..16).unwrap_or("");
  if !lower.eq_ignore_ascii_case("osu file format ") {
    return false;
  }
  let rest = &trimmed[16..];
  if !rest.starts_with('v') && !rest.starts_with('V') {
    return false;
  }
  if !rest.as_bytes().get(1).is_some_and(|b| b.is_ascii_digit()) {
    return false;
  }
  !text
    .lines()
    .any(|l| l.trim_end_matches('\r').eq_ignore_ascii_case("[TimingPoints]"))
}

#[napi]
pub fn read_tempos_batch(root: String, hashes: Vec<String>) -> Vec<TempoBatchItem> {
  let base = Path::new(&root).join("files");
  hashes
    .into_par_iter()
    .map(|id| {
      if !is_hex64(&id) {
        return TempoBatchItem {
          file: id,
          low: None,
          high: None,
          no_timing: false,
          skipped: true,
        };
      }
      let file = base.join(&id[0..1]).join(&id[0..2]).join(&id);
      let Ok(meta) = fs::symlink_metadata(&file) else {
        return TempoBatchItem {
          file: id,
          low: None,
          high: None,
          no_timing: false,
          skipped: true,
        };
      };
      if !meta.is_file() || meta.len() > 8 * 1024 * 1024 {
        return TempoBatchItem {
          file: id,
          low: None,
          high: None,
          no_timing: false,
          skipped: true,
        };
      }
      let Ok(bytes) = fs::read(&file) else {
        return TempoBatchItem {
          file: id,
          low: None,
          high: None,
          no_timing: false,
          skipped: true,
        };
      };
      let text = String::from_utf8_lossy(&bytes);
      if let Some(info) = parse_tempo_inner(&text) {
        return TempoBatchItem {
          file: id,
          low: Some(info.low.unwrap_or(info.bpm)),
          high: Some(info.high.unwrap_or(info.bpm)),
          no_timing: false,
          skipped: false,
        };
      }
      if is_osu_without_timing(&text) {
        return TempoBatchItem {
          file: id,
          low: None,
          high: None,
          no_timing: true,
          skipped: false,
        };
      }
      TempoBatchItem {
        file: id,
        low: None,
        high: None,
        no_timing: false,
        skipped: true,
      }
    })
    .collect()
}

#[napi(object)]
pub struct HitsoundDef {
  pub bank: String,
  pub kind: String,
  pub index: i32,
  pub filename: String,
}

#[napi(object)]
pub struct HitsoundEvent {
  pub time: f64,
  pub volume: f64,
  pub keys: Vec<u32>,
}

#[napi(object)]
pub struct HitsoundResult {
  pub sounds: Vec<HitsoundDef>,
  pub events: Vec<HitsoundEvent>,
}

fn valid_sample_file(name: &str) -> bool {
  if name.is_empty() || name.len() > 184 {
    return false;
  }
  let Some((stem, ext)) = name.rsplit_once('.') else {
    return false;
  };
  if stem.is_empty() || stem.len() > 180 {
    return false;
  }
  let ext_ok = ext.eq_ignore_ascii_case("wav")
    || ext.eq_ignore_ascii_case("ogg")
    || ext.eq_ignore_ascii_case("mp3");
  if !ext_ok {
    return false;
  }
  !stem
    .bytes()
    .any(|b| matches!(b, b'\\' | b'/' | b':' | b'*' | b'?' | b'"' | b'<' | b'>' | b'|' | 0))
}

#[derive(Clone, Copy)]
struct TimingPoint {
  at: f64,
  ms: f64,
  bank: usize,
  index: i32,
  volume: f64,
  red: bool,
  beat: f64,
  sv: f64,
}

fn parse_js_num(s: Option<&str>) -> f64 {
  let Some(raw) = s else {
    return f64::NAN;
  };
  let t = raw.trim();
  if t.is_empty() {
    return 0.0;
  }
  t.parse::<f64>().unwrap_or(f64::NAN)
}

#[napi]
pub fn parse_hitsounds(text: String) -> Result<HitsoundResult> {
  let mut mode: i32 = 0;
  let mut base: usize = 0;
  let mut multiplier: f64 = 1.4;
  let mut section = 0u8; // 1 = TimingPoints, 2 = HitObjects
  let mut timing_lines: Vec<&str> = Vec::new();
  let mut hit_lines: Vec<&str> = Vec::new();

  for raw in text.lines() {
    let line = raw.trim_end_matches('\r');
    if line.starts_with('[') {
      let trimmed = line.trim_end();
      if trimmed.eq_ignore_ascii_case("[TimingPoints]") {
        section = 1;
      } else if trimmed.eq_ignore_ascii_case("[HitObjects]") {
        section = 2;
      } else {
        section = 0;
      }
      continue;
    }
    if section == 1 {
      timing_lines.push(line);
    } else if section == 2 {
      hit_lines.push(line);
    } else if let Some((k, v)) = line.split_once(':') {
      let val = v.trim();
      if k.eq_ignore_ascii_case("Mode") {
        if let Ok(m) = val.parse::<f64>() {
          if m.is_finite() {
            mode = m as i32;
          }
        }
      } else if k.eq_ignore_ascii_case("SampleSet") {
        let lower = val.to_ascii_lowercase();
        if let Some(pos) = BANKS.iter().position(|&b| b == lower) {
          base = pos;
        }
      } else if k.eq_ignore_ascii_case("SliderMultiplier") {
        if let Ok(m) = val.parse::<f64>() {
          if m.is_finite() && m != 0.0 {
            multiplier = m.clamp(0.1, 10.0);
          }
        }
      }
    }
  }

  let default_bank = base.max(1);
  let mut timing: Vec<TimingPoint> = Vec::with_capacity(timing_lines.len().min(256));
  for line in timing_lines {
    if line.is_empty() {
      continue;
    }
    let mut cols = line.split(',');
    let at = parse_js_num(cols.next());
    let ms = parse_js_num(cols.next());
    let _meter = cols.next();
    let bank_raw = parse_js_num(cols.next());
    let idx_raw = parse_js_num(cols.next());
    let vol_raw = parse_js_num(cols.next());
    let red_raw = parse_js_num(cols.next());
    if !at.is_finite() || !ms.is_finite() || ms == 0.0 {
      continue;
    }
    let bank_i = if bank_raw.is_finite() && bank_raw >= 1.0 && bank_raw <= 3.0 {
      bank_raw as usize
    } else {
      default_bank
    };
    let index = if idx_raw.is_finite() { idx_raw as i32 } else { 0 };
    let volume = if vol_raw.is_finite() {
      vol_raw.clamp(0.0, 100.0)
    } else {
      100.0
    };
    let red = red_raw != 0.0 && ms > 0.0;
    timing.push(TimingPoint {
      at,
      ms,
      bank: bank_i,
      index,
      volume,
      red,
      beat: 500.0,
      sv: 1.0,
    });
    if timing.len() > 50_000 {
      return Err(Error::from_reason("Timing point limit"));
    }
  }

  timing.sort_by(|a, b| a.at.total_cmp(&b.at));
  let mut beat = 500.0;
  for p in &mut timing {
    if p.red {
      beat = p.ms.clamp(10.0, 60_000.0);
    }
    p.beat = beat;
    p.sv = if p.ms < 0.0 {
      (-100.0 / p.ms).clamp(0.1, 10.0)
    } else {
      1.0
    };
  }

  let default_tp = TimingPoint {
    at: 0.0,
    ms: 500.0,
    bank: default_bank,
    index: 0,
    volume: 100.0,
    red: true,
    beat: 500.0,
    sv: 1.0,
  };

  let point_at = |at: f64| -> TimingPoint {
    let mut lo = 0usize;
    let mut hi = timing.len();
    while lo < hi {
      let m = (lo + hi) >> 1;
      if timing[m].at <= at {
        lo = m + 1;
      } else {
        hi = m;
      }
    }
    if lo == 0 {
      default_tp
    } else {
      timing[lo - 1]
    }
  };

  let mut sounds: Vec<HitsoundDef> = Vec::new();
  let mut ids: HashMap<String, u32> = HashMap::new();
  let mut events: Vec<HitsoundEvent> = Vec::new();

  let mut add_hit = |at: f64, flags: u32, spec: &[&str], edge: &str| -> Result<()> {
    if !at.is_finite() || !(0.0..=24.0 * 3_600_000.0).contains(&at) {
      return Ok(());
    }
    if events.len() >= 50_000 {
      return Err(Error::from_reason("Hit limit"));
    }
    let p = point_at(at);
    let b_num = parse_js_num(spec.first().copied());
    let a_num = parse_js_num(spec.get(1).copied());
    let i_num = parse_js_num(spec.get(2).copied());
    let v_num = parse_js_num(spec.get(3).copied());
    let f_str = spec.get(4).copied().unwrap_or("");

    let mut edge_parts = edge.split(':');
    let n_num = parse_js_num(edge_parts.next());
    let add_num = parse_js_num(edge_parts.next());

    let pick_bank = |n: f64| -> Option<usize> {
      if n.is_finite() && (1.0..=3.0).contains(&n) {
        Some(n as usize)
      } else {
        None
      }
    };
    let normal_idx = pick_bank(n_num).or_else(|| pick_bank(b_num)).unwrap_or(p.bank);
    let extra_idx = pick_bank(add_num)
      .or_else(|| pick_bank(a_num))
      .unwrap_or(normal_idx);

    let index = {
      let raw = if i_num.is_finite() && i_num != 0.0 {
        i_num
      } else {
        p.index as f64
      };
      (raw.trunc() as i32).clamp(0, 10_000)
    };
    let volume = {
      let raw = if v_num.is_finite() && v_num != 0.0 {
        v_num
      } else {
        p.volume
      };
      raw.clamp(0.0, 100.0)
    };
    if volume == 0.0 {
      return Ok(());
    }

    let mut keys: Vec<u32> = Vec::new();
    let mut push_sound = |bank_idx: usize, kind_idx: usize, filename: &str| {
      let bank = BANKS[bank_idx];
      let kind = KINDS[kind_idx];
      let id = format!("{}|{}|{}|{}", bank, kind, index, filename);
      if let Some(&existing) = ids.get(&id) {
        keys.push(existing);
      } else {
        if sounds.len() >= 512 {
          return;
        }
        let next = sounds.len() as u32;
        ids.insert(id, next);
        sounds.push(HitsoundDef {
          bank: bank.to_string(),
          kind: kind.to_string(),
          index,
          filename: filename.to_string(),
        });
        keys.push(next);
      }
    };

    let custom = if !f_str.is_empty() && valid_sample_file(f_str) {
      f_str.to_ascii_lowercase()
    } else {
      String::new()
    };
    if mode != 3 || flags == 0 || (flags & 1) != 0 {
      push_sound(normal_idx, 0, &custom);
    } else if !custom.is_empty() {
      push_sound(normal_idx, 0, &custom);
    }
    for k in 1..=3usize {
      if (flags & (1 << k)) != 0 {
        push_sound(extra_idx, k, "");
      }
    }
    if !keys.is_empty() {
      events.push(HitsoundEvent {
        time: at,
        volume,
        keys,
      });
    }
    Ok(())
  };

  for line in hit_lines {
    if line.is_empty() || line.starts_with("//") || line.len() > 65_536 {
      continue;
    }
    let row: Vec<&str> = line.split(',').collect();
    let time = parse_js_num(row.get(2).copied());
    let obj_type = parse_js_num(row.get(3).copied());
    let flags_num = parse_js_num(row.get(4).copied());
    if !time.is_finite() {
      continue;
    }
    let obj_bits = if obj_type.is_finite() {
      obj_type as i64 as u32
    } else {
      0
    };
    let flags = if flags_num.is_finite() {
      (flags_num as i64 as u32) & 15
    } else {
      0
    };

    if (obj_bits & 2) != 0 {
      let count_raw = parse_js_num(row.get(6).copied());
      let count = if count_raw.is_finite() && count_raw != 0.0 {
        (count_raw.trunc() as i32).clamp(1, 256)
      } else {
        1
      };
      let p = point_at(time);
      let len_raw = parse_js_num(row.get(7).copied());
      let length = if len_raw.is_finite() { len_raw } else { 0.0 };
      let span = length / (multiplier * 100.0 * p.sv) * p.beat;
      let flags_by_edge: Vec<&str> = row.get(8).copied().unwrap_or("").split('|').collect();
      let sets: Vec<&str> = row.get(9).copied().unwrap_or("").split('|').collect();
      let spec: Vec<&str> = row.get(10).copied().unwrap_or("").split(':').collect();
      let max_j = if span > 0.0 { count } else { 0 };
      for j in 0..=max_j {
        let edge_flag = flags_by_edge
          .get(j as usize)
          .copied()
          .and_then(|s| if s.is_empty() { None } else { s.trim().parse::<i64>().ok() })
          .map(|v| (v as u32) & 15)
          .unwrap_or(flags);
        let edge_set = sets.get(j as usize).copied().unwrap_or("");
        add_hit(time + (j as f64) * span, edge_flag, &spec, edge_set)?;
      }
    } else if (obj_bits & 8) != 0 {
      let end_time = parse_js_num(row.get(5).copied());
      let spec: Vec<&str> = row.get(6).copied().unwrap_or("").split(':').collect();
      add_hit(end_time, flags, &spec, "")?;
    } else if (obj_bits & 128) != 0 {
      let spec_full: Vec<&str> = row.get(5).copied().unwrap_or("").split(':').collect();
      let spec = if spec_full.len() > 1 {
        &spec_full[1..]
      } else {
        &[]
      };
      add_hit(time, flags, spec, "")?;
    } else if (obj_bits & 1) != 0 {
      let spec: Vec<&str> = row.get(5).copied().unwrap_or("").split(':').collect();
      add_hit(time, flags, &spec, "")?;
    }
  }

  events.sort_by(|a, b| a.time.total_cmp(&b.time));
  Ok(HitsoundResult { sounds, events })
}

#[napi(object)]
pub struct CollectionRow {
  pub name: String,
  pub hashes: Vec<String>,
}

#[napi]
pub fn parse_stable_collections(data: Buffer) -> Result<Vec<CollectionRow>> {
  let bytes = data.as_ref();
  if bytes.len() < 8 {
    return Err(Error::from_reason("Invalid collection.db count"));
  }
  let mut offset = 4usize;

  let read_count = |off: &mut usize| -> Result<usize> {
    if *off + 4 > bytes.len() {
      return Err(Error::from_reason("Invalid collection.db count"));
    }
    let n = i32::from_le_bytes(bytes[*off..*off + 4].try_into().unwrap());
    *off += 4;
    if n < 0 || (n as usize) > bytes.len() - *off {
      return Err(Error::from_reason("Invalid collection.db count"));
    }
    Ok(n as usize)
  };

  let read_string = |off: &mut usize| -> Result<String> {
    if *off >= bytes.len() {
      return Err(Error::from_reason("Invalid collection.db string"));
    }
    let flag = bytes[*off];
    *off += 1;
    if flag == 0 {
      return Ok(String::new());
    }
    if flag != 11 {
      return Err(Error::from_reason("Invalid collection.db string"));
    }
    let mut length: usize = 0;
    let mut shift = 0u32;
    while shift <= 28 {
      if *off >= bytes.len() {
        return Err(Error::from_reason("Invalid collection.db length"));
      }
      let byte = bytes[*off];
      *off += 1;
      length += ((byte & 127) as usize) << shift;
      if (byte & 128) != 0 {
        shift += 7;
        continue;
      }
      if length > bytes.len() - *off {
        break;
      }
      let start = *off;
      *off += length;
      return Ok(String::from_utf8_lossy(&bytes[start..*off]).into_owned());
    }
    Err(Error::from_reason("Invalid collection.db length"))
  };

  let total = read_count(&mut offset)?;
  let mut rows = Vec::with_capacity(total.min(1024));
  for _ in 0..total {
    let name = read_string(&mut offset)?;
    let count = read_count(&mut offset)?;
    let mut hashes = Vec::with_capacity(count.min(1024));
    for _ in 0..count {
      hashes.push(read_string(&mut offset)?);
    }
    rows.push(CollectionRow { name, hashes });
  }
  Ok(rows)
}

#[napi]
pub fn parse_installed_charts(data: Buffer) -> Vec<String> {
  let bytes = data.as_ref();
  let mut out = Vec::new();
  if bytes.len() < 35 {
    return out;
  }
  let mut i = 0usize;
  let limit = bytes.len() - 34;
  while i < limit {
    if bytes[i] == 11 && bytes[i + 1] == 32 && bytes[i + 34] == 11 {
      let slice = &bytes[i + 2..i + 34];
      if slice.iter().all(|b| b.is_ascii_hexdigit()) {
        if let Ok(s) = std::str::from_utf8(slice) {
          out.push(s.to_ascii_lowercase());
        }
      }
      i += 2;
    } else {
      i += 1;
    }
  }
  out
}

#[napi(object)]
pub struct OsuMeta {
  pub audio_filename: Option<String>,
  pub cover: Option<String>,
  pub title: Option<String>,
  pub title_unicode: Option<String>,
  pub artist: Option<String>,
  pub artist_unicode: Option<String>,
  pub creator: Option<String>,
  pub version: Option<String>,
  pub mode: i32,
  pub set_id: i64,
  pub map_id: i64,
  pub tags: String,
  pub tempo: Option<TempoInfo>,
  pub md5: Option<String>,
}

#[napi]
pub fn parse_osu_metadata(data: Buffer, compute_md5: bool) -> OsuMeta {
  let bytes = data.as_ref();
  let md5 = if compute_md5 {
    let digest = Md5::digest(bytes);
    let mut hex = String::with_capacity(32);
    for b in digest {
      use std::fmt::Write;
      let _ = write!(&mut hex, "{:02x}", b);
    }
    Some(hex)
  } else {
    None
  };

  let text = String::from_utf8_lossy(bytes);
  let mut audio_filename = None;
  let mut cover = None;
  let mut title = None;
  let mut title_unicode = None;
  let mut artist = None;
  let mut artist_unicode = None;
  let mut creator = None;
  let mut version = None;
  let mut mode = 0i32;
  let mut set_id = 0i64;
  let mut map_id = 0i64;
  let mut tags = String::new();
  let mut genre = String::new();
  let mut lang = String::new();

  let mut in_events = false;
  for raw in text.lines() {
    let line = raw.trim_end_matches('\r');
    if line.starts_with('[') {
      in_events = line.trim_end().eq_ignore_ascii_case("[Events]");
      continue;
    }
    if in_events && cover.is_none() {
      let mut parts = line.splitn(3, ',');
      let kind = parts.next().map(|s| s.trim()).unwrap_or("");
      let second = parts.next().map(|s| s.trim()).unwrap_or("");
      let rest = parts.next().map(|s| s.trim()).unwrap_or("");
      if (kind == "0" || kind.eq_ignore_ascii_case("Background"))
        && second == "0"
        && rest.starts_with('"')
      {
        if let Some(end) = rest[1..].find('"') {
          let name = &rest[1..1 + end];
          if !name.is_empty() {
            cover = Some(name.to_string());
          }
        }
      }
      continue;
    }
    if let Some((k, v)) = line.split_once(':') {
      let val = v.trim();
      if audio_filename.is_none() && k.eq_ignore_ascii_case("AudioFilename") {
        let stripped = val
          .strip_prefix('"')
          .unwrap_or(val)
          .strip_suffix('"')
          .unwrap_or(val);
        if !stripped.is_empty() {
          audio_filename = Some(stripped.to_string());
        }
      } else if title.is_none() && k.eq_ignore_ascii_case("Title") && !val.is_empty() {
        title = Some(val.to_string());
      } else if title_unicode.is_none()
        && k.eq_ignore_ascii_case("TitleUnicode")
        && !val.is_empty()
      {
        title_unicode = Some(val.to_string());
      } else if artist.is_none() && k.eq_ignore_ascii_case("Artist") && !val.is_empty() {
        artist = Some(val.to_string());
      } else if artist_unicode.is_none()
        && k.eq_ignore_ascii_case("ArtistUnicode")
        && !val.is_empty()
      {
        artist_unicode = Some(val.to_string());
      } else if creator.is_none() && k.eq_ignore_ascii_case("Creator") && !val.is_empty() {
        creator = Some(val.to_string());
      } else if version.is_none() && k.eq_ignore_ascii_case("Version") && !val.is_empty() {
        version = Some(val.to_string());
      } else if k.eq_ignore_ascii_case("Mode") {
        if let Ok(m) = val.parse::<i32>() {
          mode = m;
        }
      } else if set_id == 0 && k.eq_ignore_ascii_case("BeatmapSetID") {
        if let Ok(n) = val.parse::<i64>() {
          if n > 0 {
            set_id = n;
          }
        }
      } else if map_id == 0 && k.eq_ignore_ascii_case("BeatmapID") {
        if let Ok(n) = val.parse::<i64>() {
          if n > 0 {
            map_id = n;
          }
        }
      } else if tags.is_empty() && k.eq_ignore_ascii_case("Tags") {
        tags = val.to_string();
      } else if genre.is_empty() && k.eq_ignore_ascii_case("Genre") {
        genre = val.to_string();
      } else if lang.is_empty() && k.eq_ignore_ascii_case("Language") {
        lang = val.to_string();
      }
    }
  }

  let combined_tags = format!("{} {} {}", tags, genre, lang);
  let tempo = parse_tempo_inner(&text);
  OsuMeta {
    audio_filename,
    cover,
    title,
    title_unicode,
    artist,
    artist_unicode,
    creator,
    version,
    mode,
    set_id,
    map_id,
    tags: combined_tags,
    tempo,
    md5,
  }
}

// ============================================================================
// Part 2: Audio Fingerprinting, Recording Matching & Native Waveform Decoding
// ============================================================================

#[napi]
pub fn sample_waveform(pcm: Float32Array) -> Option<Float32Array> {
  let slice = pcm.as_ref();
  if slice.len() < 8000 * 12 || slice.len() > 8000 * 600 {
    return None;
  }
  let len = slice.len() / 4;
  let mut wave = vec![0.0f32; len];
  let mut power = 0.0f64;
  let mut sum = 0.0f64;
  for i in 0..len {
    let n = i * 4;
    let x = ((slice[n] + slice[n + 1] + slice[n + 2] + slice[n + 3]) * 0.25) as f64;
    wave[i] = x as f32;
    power += x * x;
    sum += x;
  }
  let mean = sum / (len as f64);
  if power / (len as f64) - mean * mean < 1e-8 {
    return None;
  }
  let mean32 = mean as f32;
  for v in &mut wave {
    *v -= mean32;
  }
  for i in 0..len.saturating_sub(3) {
    wave[i] = (wave[i] + 3.0 * (wave[i + 1] + wave[i + 2]) + wave[i + 3]) / 8.0;
  }
  Some(Float32Array::new(wave))
}

#[inline]
fn correlation(a: &[f32], b: &[f32], start: usize, offset: isize, length: usize, stride: usize) -> f64 {
  let mut xx = 0.0f64;
  let mut yy = 0.0f64;
  let mut xy = 0.0f64;
  let end = start + length;
  let mut i = start;
  let b_len = b.len() as isize;
  while i < end {
    let bi = (i as isize) + offset;
    if i < a.len() && bi >= 0 && bi < b_len {
      let x = a[i] as f64;
      let y = b[bi as usize] as f64;
      xx += x * x;
      yy += y * y;
      xy += x * y;
    } else {
      return 0.0;
    }
    i += stride;
  }
  if xx > 1e-7 && yy > 1e-7 {
    xy / (xx * yy).sqrt()
  } else {
    0.0
  }
}

#[napi]
pub fn same_recording(a: Float32Array, b: Float32Array, scaled: Option<bool>) -> bool {
  let a = a.as_ref();
  let b = b.as_ref();
  let scaled = scaled.unwrap_or(false);
  let len = a.len().min(b.len());
  let diff = a.len().abs_diff(b.len()) as f64;
  if diff > (6000.0f64).min((len as f64) * 0.05) {
    return false;
  }
  let mut best = 0.0f64;
  let mut shift = 0isize;
  for fraction in [0.34f64, 0.68f64] {
    let start = ((len as f64) * fraction).floor() as usize;
    for d in -3000isize..=3000isize {
      let score = correlation(a, b, start, d, 1600, 11);
      if score > best {
        best = score;
        shift = d;
      }
    }
    if best > 0.9 {
      break;
    }
  }
  if best < 0.8 {
    return false;
  }
  let start = (-shift).max(0) as usize;
  let end = (a.len() as isize).min((b.len() as isize) - shift).max(0) as usize;
  let mut good = 0usize;
  let mut bad = 0usize;
  let mut total = 0.0f64;
  let mut divergent = 0usize;
  let mut i = start;
  while i + 1000 <= end {
    let score = correlation(a, b, i, shift, 1000, 7);
    if score == 0.0
      && correlation(a, a, i, 0, 1000, 7) == 0.0
      && correlation(b, b, (i as isize + shift) as usize, 0, 1000, 7) == 0.0
    {
      i += 1000;
      continue;
    }
    total += score;
    if score < 0.35 && i >= start + 2000 && i + 3000 <= end {
      divergent += 1;
      if divergent >= 3 {
        return false;
      }
    } else {
      divergent = 0;
    }
    if score >= 0.76 {
      good += 1;
    } else {
      bad += 1;
    }
    i += 1000;
  }
  good >= 16
    && (bad as f64) <= (1.0f64).max((good as f64) * 0.035)
    && total / ((good + bad) as f64) >= if scaled { 0.9 } else { 0.93 }
}

#[napi]
pub fn extract_bands(pcm: Float32Array) -> Float32Array {
  let slice = pcm.as_ref();
  let frames = slice.len() / 160;
  let mut energy = vec![0.0f32; frames * 6];
  let mut tmp = [0.0f32; 160];

  for i in 0..frames {
    tmp.copy_from_slice(&slice[i * 160..(i + 1) * 160]);
    let mut n = 160usize;
    for k in 0..6usize {
      let mut sum = 0.0f64;
      if k == 5 {
        for &v in &tmp[..n] {
          let vf = v as f64;
          sum += vf * vf;
        }
      } else {
        let mut j = 0usize;
        while j < n {
          let x = tmp[j] as f64;
          let y = tmp[j + 1] as f64;
          let d = x - y;
          sum += d * d;
          tmp[j / 2] = ((x + y) * 0.5) as f32;
          j += 2;
        }
      }
      energy[i * 6 + k] = (0.000001f64 + sum / (n as f64)).ln() as f32;
      n >>= 1;
    }
  }

  let mut out = vec![0.0f32; frames * 6];
  for k in 0..6usize {
    let mut total = 0.0f64;
    let frames_i = frames as isize;
    for i in -25isize..frames_i {
      if i + 25 < frames_i {
        total += energy[((i + 25) as usize) * 6 + k] as f64;
      }
      if i < 0 {
        continue;
      }
      if i > 25 {
        total -= energy[((i - 26) as usize) * 6 + k] as f64;
      }
      let win = ((i + 26).min(frames_i) - (i - 25).max(0)) as f64;
      let mean = total / win;
      let iu = i as usize;
      out[iu * 6 + k] = ((energy[iu * 6 + k] as f64) - mean).clamp(-3.0, 3.0) as f32;
    }
  }
  Float32Array::new(out)
}

#[inline]
fn band_similarity(
  a: &[f32],
  b: &[f32],
  rate: f64,
  delay: isize,
  start: usize,
  end: usize,
  step: usize,
) -> f64 {
  let mut xx = 0.0f64;
  let mut yy = 0.0f64;
  let mut xy = 0.0f64;
  let b_frames = (b.len() / 6) as isize;
  let mut i = start;
  while i < end {
    let pos = (i as f64) / rate + (delay as f64);
    let j = pos.floor() as isize;
    if j >= 0 && j + 1 < b_frames {
      let frac = pos - (j as f64);
      let a_base = i * 6;
      let b_base = (j as usize) * 6;
      for k in 0..6usize {
        let x = a[a_base + k] as f64;
        let b0 = b[b_base + k] as f64;
        let b1 = b[b_base + 6 + k] as f64;
        let y = b0 + (b1 - b0) * frac;
        xx += x * x;
        yy += y * y;
        xy += x * y;
      }
    }
    i += step;
  }
  if xx > 1.0 && yy > 1.0 {
    xy / (xx * yy).sqrt()
  } else {
    0.0
  }
}

#[napi]
pub fn stretched_match(a: Float32Array, b: Float32Array, rate: f64, charted: bool) -> bool {
  let a = a.as_ref();
  let b = b.as_ref();
  let frames = a.len() / 6;
  if frames == 0 {
    return false;
  }
  let stride = ((frames as f64) / 240.0).ceil().max(1.0) as usize;
  let mut peak = 0.0f64;
  let mut delay = 0isize;
  for d in -70isize..=70isize {
    let s = band_similarity(a, b, rate, d, 0, frames, stride);
    if s > peak {
      peak = s;
      delay = d;
    }
  }
  if peak < 0.62 {
    return false;
  }
  let count = frames / 150;
  if count == 0 {
    return false;
  }
  let mut total = 0.0f64;
  let mut weak = 0usize;
  let mut prev_weak = false;
  for i in 0..count {
    let start = i * 150;
    let end = if i == count - 1 { frames } else { start + 150 };
    let mut best = 0.0f64;
    for d in (delay - 2)..=(delay + 2) {
      let s = band_similarity(a, b, rate, d, start, end, 1);
      if s > best {
        best = s;
      }
    }
    if best < 0.48 {
      weak += 1;
      if (weak as f64) > (count as f64) * 0.1 {
        return false;
      }
    }
    if best < 0.35 && prev_weak {
      return false;
    }
    prev_weak = best < 0.35;
    total += best;
  }
  let avg = total / (count as f64);
  if avg >= 0.71 {
    return true;
  }
  if !charted || count < 15 || avg < 0.61 {
    return false;
  }
  let left = band_similarity(a, b, rate, delay - 9, 0, frames, stride);
  let right = band_similarity(a, b, rate, delay + 9, 0, frames, stride);
  peak - left.max(right) > 0.28
}

#[napi(object)]
pub struct AudioAnalysis {
  pub peaks: Float32Array,
  #[napi(js_name = "mono8k")]
  pub mono_8k: Float32Array,
  pub sample_rate: u32,
  pub duration: f64,
}

pub struct DecodedAudio {
  peaks: Vec<f32>,
  mono_8k: Vec<f32>,
  sample_rate: u32,
  duration: f64,
}

fn decode_audio_inner(file_path: &str) -> Option<DecodedAudio> {
  let meta = fs::metadata(file_path).ok()?;
  if !meta.is_file() || meta.len() == 0 || meta.len() > 33_554_432 {
    return None;
  }
  let file = File::open(file_path).ok()?;
  let mss = MediaSourceStream::new(Box::new(file), Default::default());
  let mut hint = Hint::new();
  if let Some(ext) = Path::new(file_path).extension().and_then(|e| e.to_str()) {
    hint.with_extension(ext);
  }
  let probed = symphonia::default::get_probe()
    .format(
      &hint,
      mss,
      &FormatOptions::default(),
      &MetadataOptions::default(),
    )
    .ok()?;
  let mut format = probed.format;
  let track = format
    .tracks()
    .iter()
    .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)?;
  let track_id = track.id;
  let sample_rate = track.codec_params.sample_rate?;
  if sample_rate == 0 {
    return None;
  }
  let mut decoder = symphonia::default::get_codecs()
    .make(&track.codec_params, &DecoderOptions::default())
    .ok()?;

  let mut mono: Vec<f32> = Vec::new();
  let mut stereo_power: Vec<f32> = Vec::new();
  let mut sample_buf: Option<SampleBuffer<f32>> = None;

  loop {
    let packet = match format.next_packet() {
      Ok(p) => p,
      Err(SymphoniaError::IoError(e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => break,
      Err(SymphoniaError::ResetRequired) => {
        decoder.reset();
        continue;
      }
      Err(_) => break,
    };
    if packet.track_id() != track_id {
      continue;
    }
    let decoded = match decoder.decode(&packet) {
      Ok(d) => d,
      Err(SymphoniaError::DecodeError(_)) => continue,
      Err(_) => break,
    };
    let spec = *decoded.spec();
    let channels = spec.channels.count().max(1);
    let buf = sample_buf.get_or_insert_with(|| SampleBuffer::new(decoded.capacity() as u64, spec));
    if buf.capacity() < decoded.frames() * channels {
      *buf = SampleBuffer::new(decoded.capacity() as u64, spec);
    }
    buf.copy_interleaved_ref(decoded);
    let interleaved = buf.samples();
    let frames = interleaved.len() / channels;
    mono.reserve(frames);
    stereo_power.reserve(frames);
    for f in 0..frames {
      let base = f * channels;
      let l = interleaved[base];
      if channels > 1 {
        let r = interleaved[base + 1];
        mono.push((l + r) * 0.5);
        stereo_power.push((l * l + r * r) * 0.5);
      } else {
        mono.push(l);
        stereo_power.push(l * l);
      }
    }
    // Cap at 10 minutes of decoded audio to bound memory.
    if mono.len() > (sample_rate as usize) * 600 {
      break;
    }
  }

  if mono.is_empty() {
    return None;
  }

  // 1200-bar RMS envelope matching surface.js envelope()
  let mut peaks = vec![0.0f32; 1200];
  let stride = (stereo_power.len() / 1200).max(1);
  let mut max_val = 0.001f64;
  for i in 0..1200usize {
    let start = i * stride;
    let end = stereo_power.len().min((i + 1) * stride);
    let mut total = 0.0f64;
    let mut j = start;
    while j < end {
      total += stereo_power[j] as f64;
      j += 3;
    }
    let rms = (total / (stride as f64)).sqrt();
    peaks[i] = rms as f32;
    if rms > max_val {
      max_val = rms;
    }
  }
  for p in &mut peaks {
    *p = ((*p as f64) / max_val).powf(1.7) as f32;
  }

  // Linear resample to 8 kHz mono for recordings.js fingerprinting
  let out_len = ((mono.len() as f64) * 8000.0 / (sample_rate as f64)).round() as usize;
  let mut mono_8k = vec![0.0f32; out_len];
  let ratio = (sample_rate as f64) / 8000.0;
  for i in 0..out_len {
    let pos = (i as f64) * ratio;
    let n = pos.floor() as usize;
    let frac = (pos - (n as f64)) as f32;
    let a = mono[n.min(mono.len() - 1)];
    let b = mono[(n + 1).min(mono.len() - 1)];
    mono_8k[i] = a + (b - a) * frac;
  }

  let duration = (mono.len() as f64) / (sample_rate as f64);
  Some(DecodedAudio {
    peaks,
    mono_8k,
    sample_rate,
    duration,
  })
}

pub struct DecodeAudioTask {
  file_path: String,
}

#[napi]
impl Task for DecodeAudioTask {
  type Output = Option<DecodedAudio>;
  type JsValue = Option<AudioAnalysis>;

  fn compute(&mut self) -> Result<Self::Output> {
    Ok(decode_audio_inner(&self.file_path))
  }

  fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
    Ok(output.map(|d| AudioAnalysis {
      peaks: Float32Array::new(d.peaks),
      mono_8k: Float32Array::new(d.mono_8k),
      sample_rate: d.sample_rate,
      duration: d.duration,
    }))
  }
}

#[napi]
pub fn decode_audio_file(file_path: String) -> AsyncTask<DecodeAudioTask> {
  AsyncTask::new(DecodeAudioTask { file_path })
}
