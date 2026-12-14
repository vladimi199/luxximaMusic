use crate::models::{AppSettings, CachedTrack, PlaybackEvent, PlaybackEventType};
use chrono::{DateTime, Utc};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Debug, Clone)]
pub struct DataPaths {
    pub root: PathBuf,
    pub cache: PathBuf,
    pub logs: PathBuf,
    pub settings_file: PathBuf,
    pub history_file: PathBuf,
    pub layouts_file: PathBuf,
    pub token_file: PathBuf,
    pub database_file: PathBuf,
}

impl DataPaths {
    pub fn resolve_root() -> PathBuf {
        if let Ok(env_dir) = std::env::var("VKMUSIC_DATA_DIR") {
            let trimmed = env_dir.trim();
            if !trimmed.is_empty() {
                return PathBuf::from(trimmed);
            }
        }
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            if !local_app_data.trim().is_empty() {
                return PathBuf::from(local_app_data).join("VKMusicDesktop");
            }
        }
        std::env::current_dir()
            .unwrap_or_else(|_| PathBuf::from("."))
            .join(".data")
    }

    pub fn new(root: impl AsRef<Path>) -> Self {
        let root = root.as_ref().to_path_buf();
        let cache = root.join("cache");
        let logs = root.join("logs");
        let _ = fs::create_dir_all(&root);
        let _ = fs::create_dir_all(&cache);
        let _ = fs::create_dir_all(&logs);
        Self {
            settings_file: root.join("settings.json"),
            history_file: root.join("history.json"),
            layouts_file: root.join("layouts.json"),
            token_file: root.join(".app-token"),
            database_file: root.join("vkmusic.db"),
            root,
            cache,
            logs,
        }
    }
}

pub struct SettingsStore {
    path: PathBuf,
    current: Mutex<AppSettings>,
}

impl SettingsStore {
    pub fn new(path: PathBuf) -> Self {
        let loaded = Self::read_from_disk(&path);
        Self {
            path,
            current: Mutex::new(loaded),
        }
    }

    fn read_from_disk(path: &Path) -> AppSettings {
        if let Ok(text) = fs::read_to_string(path) {
            if let Ok(parsed) = serde_json::from_str::<AppSettings>(&text) {
                return parsed.normalize();
            }
            let backup = path.with_file_name(format!(
                "settings.json.corrupt-{}",
                Utc::now().timestamp()
            ));
            let _ = fs::rename(path, backup);
        }
        AppSettings::default().normalize()
    }

    pub fn current(&self) -> AppSettings {
        self.current.lock().unwrap().clone()
    }

    pub fn save(&self, settings: AppSettings) -> AppSettings {
        let normalized = settings.normalize();
        if let Some(parent) = self.path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(&normalized) {
            let _ = fs::write(&self.path, json);
        }
        *self.current.lock().unwrap() = normalized.clone();
        normalized
    }

    pub fn reset(&self) -> AppSettings {
        self.save(AppSettings::default())
    }
}

#[derive(Debug, Default, Clone)]
pub struct TrackStats {
    pub plays: i32,
    pub completes: i32,
    pub skips: i32,
    pub likes: i32,
    pub last_played: Option<DateTime<Utc>>,
}

pub struct HistoryStore {
    path: PathBuf,
    max_events: usize,
    events: Mutex<Vec<PlaybackEvent>>,
}

impl HistoryStore {
    pub fn new(path: PathBuf, max_events: usize) -> Self {
        let loaded = fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str::<Vec<PlaybackEvent>>(&s).ok())
            .unwrap_or_default();
        Self {
            path,
            max_events,
            events: Mutex::new(loaded),
        }
    }

    pub fn events(&self) -> Vec<PlaybackEvent> {
        self.events.lock().unwrap().clone()
    }

    pub fn add(&self, event: PlaybackEvent) {
        let mut guard = self.events.lock().unwrap();
        guard.push(event);
        if guard.len() > self.max_events {
            let excess = guard.len() - self.max_events;
            guard.drain(0..excess);
        }
        if let Ok(json) = serde_json::to_string(&*guard) {
            let _ = fs::write(&self.path, json);
        }
    }

    pub fn build_stats(&self) -> HashMap<String, TrackStats> {
        let guard = self.events.lock().unwrap();
        let mut map: HashMap<String, TrackStats> = HashMap::new();
        for ev in guard.iter() {
            let entry = map.entry(ev.track_key.clone()).or_default();
            match ev.event_type {
                PlaybackEventType::Play => {
                    entry.plays += 1;
                    entry.last_played = Some(ev.at_utc);
                }
                PlaybackEventType::Complete => {
                    entry.completes += 1;
                    entry.last_played = Some(ev.at_utc);
                }
                PlaybackEventType::Skip => {
                    entry.skips += 1;
                }
                PlaybackEventType::Like => {
                    entry.likes += 1;
                }
                PlaybackEventType::Unlike => {
                    entry.likes = (entry.likes - 1).max(0);
                }
                PlaybackEventType::Pause => {}
            }
        }
        map
    }
}

pub struct LayoutStore {
    path: PathBuf,
    map: Mutex<HashMap<String, String>>,
}

impl LayoutStore {
    pub fn new(path: PathBuf) -> Self {
        let loaded = fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str::<HashMap<String, String>>(&s).ok())
            .unwrap_or_default();
        Self {
            path,
            map: Mutex::new(loaded),
        }
    }

    pub fn load(&self, name: &str) -> Option<String> {
        self.map.lock().unwrap().get(name).cloned()
    }

    pub fn save(&self, name: &str, json: String) {
        let mut guard = self.map.lock().unwrap();
        guard.insert(name.to_string(), json);
        if let Ok(serialized) = serde_json::to_string_pretty(&*guard) {
            let _ = fs::write(&self.path, serialized);
        }
    }
}

pub struct CacheStore {
    dir: PathBuf,
    index_path: PathBuf,
    limit_bytes: Mutex<u64>,
    index: Mutex<HashMap<String, CachedTrack>>,
}

impl CacheStore {
    pub fn new(dir: PathBuf, limit_bytes: u64) -> Self {
        let _ = fs::create_dir_all(&dir);
        let index_path = dir.join("index.json");
        let index = fs::read_to_string(&index_path)
            .ok()
            .and_then(|s| serde_json::from_str::<HashMap<String, CachedTrack>>(&s).ok())
            .unwrap_or_default();
        Self {
            dir,
            index_path,
            limit_bytes: Mutex::new(limit_bytes),
            index: Mutex::new(index),
        }
    }

    pub fn set_limit_bytes(&self, limit: u64) {
        *self.limit_bytes.lock().unwrap() = limit;
        let mut idx = self.index.lock().unwrap();
        self.evict_locked(&mut idx, limit);
        self.save_index_locked(&idx);
    }

    pub fn limit_bytes(&self) -> u64 {
        *self.limit_bytes.lock().unwrap()
    }

    pub fn count(&self) -> usize {
        self.index.lock().unwrap().len()
    }

    pub fn size_bytes(&self) -> u64 {
        self.index.lock().unwrap().values().map(|c| c.size_bytes).sum()
    }

    pub fn items(&self) -> Vec<CachedTrack> {
        let mut list: Vec<CachedTrack> = self.index.lock().unwrap().values().cloned().collect();
        list.sort_by(|a, b| b.last_access_utc.cmp(&a.last_access_utc));
        list
    }

    pub fn contains(&self, key: &str) -> bool {
        let guard = self.index.lock().unwrap();
        guard
            .get(key)
            .map(|c| self.dir.join(&c.file_name).exists())
            .unwrap_or(false)
    }

    pub fn get_path(&self, key: &str) -> Option<PathBuf> {
        let mut guard = self.index.lock().unwrap();
        let entry = guard.get_mut(key)?;
        let path = self.dir.join(&entry.file_name);
        if !path.exists() {
            return None;
        }
        entry.last_access_utc = Utc::now();
        self.save_index_locked(&guard);
        Some(path)
    }

    pub fn put(&self, key: &str, bytes: &[u8], ext: &str) -> std::io::Result<CachedTrack> {
        let safe_key: String = key
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
            .collect();
        let clean_ext = if ext.starts_with('.') { ext.to_string() } else { format!(".{ext}") };
        let file_name = format!("{safe_key}{clean_ext}");
        let dest = self.dir.join(&file_name);
        fs::write(&dest, bytes)?;

        let now = Utc::now();
        let entry = CachedTrack {
            key: key.to_string(),
            file_name,
            size_bytes: bytes.len() as u64,
            last_access_utc: now,
            created_utc: now,
        };

        let limit = *self.limit_bytes.lock().unwrap();
        let mut guard = self.index.lock().unwrap();
        guard.insert(key.to_string(), entry.clone());
        self.evict_locked(&mut guard, limit);
        self.save_index_locked(&guard);
        Ok(entry)
    }

    pub fn remove(&self, key: &str) -> bool {
        let mut guard = self.index.lock().unwrap();
        if let Some(entry) = guard.remove(key) {
            let _ = fs::remove_file(self.dir.join(&entry.file_name));
            self.save_index_locked(&guard);
            return true;
        }
        false
    }

    fn evict_locked(&self, index: &mut HashMap<String, CachedTrack>, limit: u64) {
        let mut total: u64 = index.values().map(|c| c.size_bytes).sum();
        if total <= limit {
            return;
        }
        let mut by_lru: Vec<(String, DateTime<Utc>, u64, String)> = index
            .values()
            .map(|c| (c.key.clone(), c.last_access_utc, c.size_bytes, c.file_name.clone()))
            .collect();
        by_lru.sort_by_key(|x| x.1);
        for (key, _, size, file_name) in by_lru {
            if total <= limit {
                break;
            }
            index.remove(&key);
            let _ = fs::remove_file(self.dir.join(file_name));
            total = total.saturating_sub(size);
        }
    }

    fn save_index_locked(&self, index: &HashMap<String, CachedTrack>) {
        if let Ok(json) = serde_json::to_string_pretty(index) {
            let _ = fs::write(&self.index_path, json);
        }
    }
}
