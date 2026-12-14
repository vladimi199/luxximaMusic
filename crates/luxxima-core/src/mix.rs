use crate::models::{PlaybackEvent, PlaybackEventType, Track};
use chrono::Utc;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone)]
pub struct MixOptions {
    pub count: usize,
    pub novelty: f64,
    pub seed: i32,
    pub liked_keys: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MixItem {
    pub track: Track,
    pub score: f64,
    pub reason: String,
}

pub struct MixEngine;

impl MixEngine {
    pub fn build_queue(
        candidates: &[Track],
        events: &[PlaybackEvent],
        options: &MixOptions,
    ) -> Vec<MixItem> {
        if candidates.is_empty() || options.count == 0 {
            return vec![];
        }

        let liked_set: HashSet<&str> = options.liked_keys.iter().map(String::as_str).collect();
        let now = Utc::now();

        let mut plays: HashMap<&str, i32> = HashMap::new();
        let mut completes: HashMap<&str, i32> = HashMap::new();
        let mut skips: HashMap<&str, i32> = HashMap::new();
        let mut last_played: HashMap<&str, f64> = HashMap::new();

        for ev in events {
            let key = ev.track_key.as_str();
            let hours = (now - ev.at_utc).num_seconds().max(0) as f64 / 3600.0;
            match ev.event_type {
                PlaybackEventType::Play => {
                    *plays.entry(key).or_default() += 1;
                    last_played.insert(key, hours);
                }
                PlaybackEventType::Complete => {
                    *completes.entry(key).or_default() += 1;
                    last_played.insert(key, hours);
                }
                PlaybackEventType::Skip => {
                    *skips.entry(key).or_default() += 1;
                }
                _ => {}
            }
        }

        // Последние 5 сидов для схожести по жанру/артисту
        let mut seed_artists: HashSet<String> = HashSet::new();
        let mut seed_genres: HashSet<String> = HashSet::new();
        for t in candidates {
            if liked_set.contains(t.key.as_str()) {
                seed_artists.insert(t.artist.to_lowercase());
                if let Some(g) = &t.genre {
                    seed_genres.insert(g.to_lowercase());
                }
            }
        }

        let mut prng = DeterministicPrng::new(options.seed);
        let mut scored: Vec<(Track, f64, String)> = candidates
            .iter()
            .filter(|t| t.available)
            .map(|track| {
                let k = track.key.as_str();
                let is_liked = liked_set.contains(k);
                let p = *plays.get(k).unwrap_or(&0);
                let c = *completes.get(k).unwrap_or(&0);
                let sk = *skips.get(k).unwrap_or(&0);

                let affinity = (if is_liked { 2.0 } else { 0.0 })
                    + (c as f64 * 0.4)
                    + (p as f64 * 0.15)
                    - (sk as f64 * 1.2);
                let is_familiar = p > 0 || is_liked;
                let novelty_bonus = if !is_familiar {
                    options.novelty * 2.0
                } else {
                    (1.0 - options.novelty) * 0.8
                };
                let mut similarity = 0.0;
                if seed_artists.contains(&track.artist.to_lowercase()) {
                    similarity += 0.35;
                }
                if let Some(g) = &track.genre {
                    if seed_genres.contains(&g.to_lowercase()) {
                        similarity += 0.6;
                    }
                }
                let recency = last_played
                    .get(k)
                    .map(|h| -(-h / 168.0).exp() * 0.4)
                    .unwrap_or(0.0);
                let jitter = prng.next_f64() * 0.35;
                let score = affinity + novelty_bonus + similarity + recency + jitter;

                let reason = if is_liked {
                    "Из ваших лайков".to_string()
                } else if similarity >= 0.6 {
                    "Похоже на ваши любимые треки".to_string()
                } else if !is_familiar {
                    "Новое для вас".to_string()
                } else {
                    "Знакомый трек".to_string()
                };

                (track.clone(), (score * 100.0).round() / 100.0, reason)
            })
            .collect();

        scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));

        let mut queue: Vec<MixItem> = Vec::with_capacity(options.count);
        let mut used_keys: HashSet<String> = HashSet::new();
        let mut recent_artists: Vec<String> = Vec::new();

        while queue.len() < options.count && !scored.is_empty() {
            let pick_idx = scored
                .iter()
                .position(|(t, _, _)| {
                    if used_keys.contains(&t.key) {
                        return false;
                    }
                    let art = t.artist.to_lowercase();
                    !recent_artists.iter().rev().take(2).any(|a| a == &art)
                })
                .or_else(|| scored.iter().position(|(t, _, _)| !used_keys.contains(&t.key)));

            let Some(idx) = pick_idx else {
                break;
            };
            let (track, score, reason) = scored.remove(idx);
            used_keys.insert(track.key.clone());
            recent_artists.push(track.artist.to_lowercase());
            queue.push(MixItem {
                track,
                score,
                reason,
            });
        }

        queue
    }
}

struct DeterministicPrng {
    state: u64,
}

impl DeterministicPrng {
    fn new(seed: i32) -> Self {
        let digest = Sha256::digest(seed.to_le_bytes());
        let mut arr = [0u8; 8];
        arr.copy_from_slice(&digest[0..8]);
        Self {
            state: u64::from_le_bytes(arr) | 1,
        }
    }

    fn next_f64(&mut self) -> f64 {
        let mut x = self.state;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.state = x;
        (x as f64) / (u64::MAX as f64)
    }
}
