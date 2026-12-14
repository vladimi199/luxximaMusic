use crate::models::{Playlist, Track};
use chrono::{DateTime, Duration, Utc};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tokio::sync::Semaphore;

pub const DEMO_OWNER_ID: i64 = 100;

pub fn demo_tracks() -> Vec<Track> {
    let rows: [(&str, &str, &str, i32, f64, f64, i32); 10] = [
        ("Night Drive", "Neon Tape", "Synthwave", 2024, 0.55, 112.0, 26),
        ("Полёт", "Aurora Waves", "Electronic", 2023, 0.75, 124.0, 26),
        ("Тихий дождь", "Lo-Fi Room", "Lo-Fi", 2022, 0.30, 82.0, 26),
        ("Северный ветер", "Кай", "Indie", 2021, 0.60, 118.0, 26),
        ("Без сна", "Neon Tape", "Synthwave", 2025, 0.65, 116.0, 26),
        ("Летний свет", "Sunfield", "Pop", 2020, 0.70, 120.0, 26),
        ("Глубина", "Aurora Waves", "Electronic", 2024, 0.45, 96.0, 26),
        ("Утро", "Lo-Fi Room", "Lo-Fi", 2019, 0.25, 76.0, 26),
        ("Мираж", "Кай", "Indie", 2023, 0.50, 104.0, 26),
        ("Орбита", "Sunfield", "Pop", 2022, 0.80, 128.0, 26),
    ];

    rows.iter()
        .enumerate()
        .map(|(i, &(title, artist, genre, year, energy, bpm, dur))| {
            let id = (i + 1) as i64;
            Track {
                key: format!("demo_{id}"),
                id,
                owner_id: DEMO_OWNER_ID,
                title: title.into(),
                artist: artist.into(),
                album: Some("Demo Sessions".into()),
                duration_sec: dur,
                genre: Some(genre.into()),
                year: Some(year),
                url: Some(format!("/api/stream/demo_{id}")),
                photo: None,
                is_demo: true,
                energy: Some(energy),
                bpm: Some(bpm),
                available: true,
                cached: false,
            }
        })
        .collect()
}

pub fn demo_playlists() -> Vec<Playlist> {
    let all = demo_tracks();
    let pick = |keys: &[&str]| -> Vec<Track> {
        keys.iter()
            .filter_map(|k| all.iter().find(|t| t.key == *k).cloned())
            .collect()
    };
    vec![
        Playlist {
            key: "demo_pl_1".into(),
            id: 1,
            owner_id: DEMO_OWNER_ID,
            title: "Night Drive".into(),
            description: Some("Синтвейв для ночной дороги".into()),
            photo: None,
            count: 4,
            access_key: None,
            tracks: pick(&["demo_1", "demo_5", "demo_2", "demo_10"]),
        },
        Playlist {
            key: "demo_pl_2".into(),
            id: 2,
            owner_id: DEMO_OWNER_ID,
            title: "Фокус".into(),
            description: Some("Тихий фон для работы".into()),
            photo: None,
            count: 4,
            access_key: None,
            tracks: pick(&["demo_3", "demo_8", "demo_7", "demo_9"]),
        },
        Playlist {
            key: "demo_pl_3".into(),
            id: 3,
            owner_id: DEMO_OWNER_ID,
            title: "Летнее утро".into(),
            description: Some("Тёплое и светлое".into()),
            photo: None,
            count: 4,
            access_key: None,
            tracks: pick(&["demo_6", "demo_8", "demo_4", "demo_10"]),
        },
    ]
}

pub fn find_demo_track(key: &str) -> Option<Track> {
    demo_tracks().into_iter().find(|t| t.key == key)
}

pub fn demo_wav_for(key: &str) -> Vec<u8> {
    static CACHE: OnceLock<Mutex<HashMap<String, Vec<u8>>>> = OnceLock::new();
    let map = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    let mut guard = map.lock().unwrap();
    if let Some(bytes) = guard.get(key) {
        return bytes.clone();
    }
    let idx = find_demo_track(key).map(|t| t.id as usize).unwrap_or(1);
    let wav = generate_wav(idx);
    guard.insert(key.to_string(), wav.clone());
    wav
}

fn generate_wav(index: usize) -> Vec<u8> {
    let sample_rate: u32 = 22_050;
    let seconds: u32 = 26;
    let sample_count = (sample_rate * seconds) as usize;
    let data_size = (sample_count * 2) as u32;

    let mut out = Vec::with_capacity(44 + data_size as usize);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + data_size).to_le_bytes());
    out.extend_from_slice(b"WAVE");
    out.extend_from_slice(b"fmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes()); // PCM
    out.extend_from_slice(&1u16.to_le_bytes()); // mono
    out.extend_from_slice(&sample_rate.to_le_bytes());
    out.extend_from_slice(&(sample_rate * 2).to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_size.to_le_bytes());

    let roots = [220.0, 246.94, 261.63, 293.66, 329.63, 196.0, 233.08, 277.18, 311.13, 349.23];
    let root = roots[index.saturating_sub(1) % roots.len()];
    let chord = [1.0, 1.2, 1.5, 2.0];

    for i in 0..sample_count {
        let t = i as f64 / sample_rate as f64;
        let note_idx = ((t * 2.0) as usize) % chord.len();
        let freq = root * chord[note_idx];
        let env = (1.0 - (t * 2.0).fract()).powf(1.5) * 0.22;
        let sample = (2.0 * std::f64::consts::PI * freq * t).sin() * env;
        let pcm = (sample.clamp(-1.0, 1.0) * 32767.0) as i16;
        out.extend_from_slice(&pcm.to_le_bytes());
    }
    out
}

#[derive(Debug, Clone)]
pub struct CoverArtResult {
    pub bytes: Vec<u8>,
    pub content_type: String,
}

pub struct CoverArtService {
    http: reqwest::Client,
    cache_dir: PathBuf,
    misses: Mutex<HashMap<String, DateTime<Utc>>>,
    gate: Semaphore,
    itunes_base: String,
    deezer_base: String,
}

impl CoverArtService {
    pub fn new(http: reqwest::Client, cache_root: impl AsRef<Path>) -> Self {
        let cache_dir = cache_root.as_ref().join("covers");
        let _ = fs::create_dir_all(&cache_dir);
        Self {
            http,
            cache_dir,
            misses: Mutex::new(HashMap::new()),
            gate: Semaphore::new(6),
            itunes_base: "https://itunes.apple.com".to_string(),
            deezer_base: "https://api.deezer.com".to_string(),
        }
    }

    pub fn with_endpoints(mut self, itunes: impl Into<String>, deezer: impl Into<String>) -> Self {
        self.itunes_base = itunes.into().trim_end_matches('/').to_string();
        self.deezer_base = deezer.into().trim_end_matches('/').to_string();
        self
    }

    pub async fn get_cover(
        &self,
        artist: Option<&str>,
        title: Option<&str>,
        direct_url: Option<&str>,
    ) -> Option<CoverArtResult> {
        let clean_url = direct_url.map(str::trim).filter(|s| !s.is_empty());
        let clean_artist = artist.unwrap_or("").trim();
        let clean_title = title.unwrap_or("").trim();

        if clean_url.is_none() && clean_artist.is_empty() && clean_title.is_empty() {
            return None;
        }

        let key_source = match clean_url {
            Some(u) => format!("url:{u}"),
            None => format!(
                "meta:{}|{}",
                clean_artist.to_lowercase(),
                clean_title.to_lowercase()
            ),
        };
        let hash = hex::encode(&Sha256::digest(key_source.as_bytes())[0..16]);

        if let Some(hit) = self.read_disk(&hash) {
            return Some(hit);
        }

        {
            let guard = self.misses.lock().unwrap();
            if let Some(at) = guard.get(&hash) {
                if Utc::now() - *at < Duration::hours(6) {
                    return None;
                }
            }
        }

        let _permit = self.gate.acquire().await.ok()?;
        if let Some(hit) = self.read_disk(&hash) {
            return Some(hit);
        }

        let mut artwork_url = clean_url
            .filter(|u| u.starts_with("http://") || u.starts_with("https://"))
            .map(str::to_string);

        if artwork_url.is_none() {
            artwork_url = self.lookup_itunes(clean_artist, clean_title).await;
        }
        if artwork_url.is_none() {
            artwork_url = self.lookup_deezer(clean_artist, clean_title).await;
        }

        let Some(url) = artwork_url else {
            self.misses.lock().unwrap().insert(hash, Utc::now());
            return None;
        };

        let Some(downloaded) = self.download_image(&url).await else {
            self.misses.lock().unwrap().insert(hash, Utc::now());
            return None;
        };

        self.write_disk(&hash, &downloaded);
        Some(downloaded)
    }

    async fn lookup_itunes(&self, artist: &str, title: &str) -> Option<String> {
        let query = format!("{artist} {title}").trim().to_string();
        if query.is_empty() {
            return None;
        }
        let url = format!(
            "{}/search?term={}&media=music&entity=song&limit=1",
            self.itunes_base,
            urlencoding::encode(&query)
        );
        let resp = self.http.get(&url).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let doc: Value = resp.json().await.ok()?;
        let art = doc
            .get("results")
            .and_then(Value::as_array)
            .and_then(|arr| arr.first())
            .and_then(|r| r.get("artworkUrl100"))
            .and_then(Value::as_str)?;
        Some(art.replace("100x100bb", "300x300bb"))
    }

    async fn lookup_deezer(&self, artist: &str, title: &str) -> Option<String> {
        let query = format!("{artist} {title}").trim().to_string();
        if query.is_empty() {
            return None;
        }
        let url = format!(
            "{}/search?q={}&limit=1",
            self.deezer_base,
            urlencoding::encode(&query)
        );
        let resp = self.http.get(&url).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let doc: Value = resp.json().await.ok()?;
        let album = doc
            .get("data")
            .and_then(Value::as_array)
            .and_then(|arr| arr.first())
            .and_then(|r| r.get("album"))?;
        album
            .get("cover_medium")
            .and_then(Value::as_str)
            .or_else(|| album.get("cover_big").and_then(Value::as_str))
            .map(str::to_string)
    }

    async fn download_image(&self, url: &str) -> Option<CoverArtResult> {
        let resp = self.http.get(url).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let ct = resp
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.split(';').next().unwrap_or(s).trim().to_string());
        let bytes = resp.bytes().await.ok()?.to_vec();
        if bytes.is_empty() || bytes.len() > 5 * 1024 * 1024 {
            return None;
        }
        let content_type = match ct {
            Some(c) if c.starts_with("image/") => c,
            _ => guess_image_mime(&bytes).to_string(),
        };
        Some(CoverArtResult {
            bytes,
            content_type,
        })
    }

    fn read_disk(&self, hash: &str) -> Option<CoverArtResult> {
        for (ext, mime) in [
            (".jpg", "image/jpeg"),
            (".png", "image/png"),
            (".webp", "image/webp"),
        ] {
            let p = self.cache_dir.join(format!("{hash}{ext}"));
            if let Ok(bytes) = fs::read(&p) {
                return Some(CoverArtResult {
                    bytes,
                    content_type: mime.to_string(),
                });
            }
        }
        None
    }

    fn write_disk(&self, hash: &str, art: &CoverArtResult) {
        let ext = match art.content_type.as_str() {
            "image/png" => ".png",
            "image/webp" => ".webp",
            _ => ".jpg",
        };
        let _ = fs::write(self.cache_dir.join(format!("{hash}{ext}")), &art.bytes);
    }
}

fn guess_image_mime(bytes: &[u8]) -> &'static str {
    if bytes.len() >= 4 && bytes[0..4] == [0x89, 0x50, 0x4E, 0x47] {
        return "image/png";
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return "image/webp";
    }
    "image/jpeg"
}
