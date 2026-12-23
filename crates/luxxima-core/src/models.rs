use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

pub const APP_VERSION: &str = "0.2.0";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub key: String,
    pub id: i64,
    pub owner_id: i64,
    pub title: String,
    pub artist: String,
    #[serde(default)]
    pub album: Option<String>,
    pub duration_sec: i32,
    #[serde(default)]
    pub genre: Option<String>,
    #[serde(default)]
    pub year: Option<i32>,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub photo: Option<String>,
    #[serde(default)]
    pub is_demo: bool,
    #[serde(default)]
    pub energy: Option<f64>,
    #[serde(default)]
    pub bpm: Option<f64>,
    #[serde(default = "default_true")]
    pub available: bool,
    #[serde(default)]
    pub cached: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Playlist {
    pub key: String,
    pub id: i64,
    pub owner_id: i64,
    pub title: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub photo: Option<String>,
    pub count: i32,
    #[serde(default)]
    pub access_key: Option<String>,
    #[serde(default)]
    pub tracks: Vec<Track>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthUser {
    pub id: i64,
    pub first_name: String,
    pub last_name: String,
    pub full_name: String,
    #[serde(default)]
    pub photo: Option<String>,
    #[serde(default)]
    pub screen_name: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum AuthProvider {
    Demo,
    OAuth,
    Password,
    ManualToken,
}

impl Default for AuthProvider {
    fn default() -> Self {
        Self::Demo
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthSession {
    pub access_token: String,
    pub user_id: i64,
    pub user: AuthUser,
    pub provider: AuthProvider,
    pub is_demo: bool,
    pub audio_available: bool,
    #[serde(default)]
    pub warning: Option<String>,
    #[serde(default)]
    pub expires_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthInfo {
    pub authenticated: bool,
    pub demo: bool,
    #[serde(default)]
    pub user: Option<AuthUser>,
    pub audio_available: bool,
    pub provider: AuthProvider,
    #[serde(default)]
    pub warning: Option<String>,
    #[serde(default)]
    pub expires_at: Option<DateTime<Utc>>,
}

impl Default for AuthInfo {
    fn default() -> Self {
        Self {
            authenticated: false,
            demo: false,
            user: None,
            audio_available: false,
            provider: AuthProvider::Demo,
            warning: None,
            expires_at: None,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum BlurMode {
    Off,
    Blur,
    Acrylic,
    Mica,
}

impl Default for BlurMode {
    fn default() -> Self {
        Self::Acrylic
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    pub theme: String,
    pub accent: String,
    pub accent_secondary: String,
    pub window_opacity: f64,
    pub panel_opacity: f64,
    pub blur_mode: BlurMode,
    pub blur_strength: f64,
    pub glass_saturation: f64,
    pub texture: bool,
    pub tint_color: String,
    pub font_family: String,
    pub font_size: f64,
    pub density: String,
    pub reduce_motion: bool,
    pub novelty: f64,
    pub crossfade_sec: f64,
    pub cache_limit_mb: i32,
    pub start_minimized: bool,
    pub always_on_top: bool,
    pub language: String,
    pub background_file_name: Option<String>,
    pub background_kind: String,
    pub background_opacity: f64,
    pub background_blur: f64,
    #[serde(default)]
    pub transparent_panels: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: "dark".to_string(),
            accent: "#ffffff".to_string(),
            accent_secondary: "#a1a1aa".to_string(),
            window_opacity: 0.72,
            panel_opacity: 0.52,
            blur_mode: BlurMode::Acrylic,
            blur_strength: 28.0,
            glass_saturation: 1.2,
            texture: true,
            tint_color: "#0a0a0c".to_string(),
            font_family: "Segoe UI Variable Display".to_string(),
            font_size: 15.0,
            density: "normal".to_string(),
            reduce_motion: false,
            novelty: 0.5,
            crossfade_sec: 0.0,
            cache_limit_mb: 2048,
            start_minimized: false,
            always_on_top: false,
            language: "ru".to_string(),
            background_file_name: None,
            background_kind: "none".to_string(),
            background_opacity: 0.65,
            background_blur: 6.0,
            transparent_panels: false,
        }
    }
}

impl AppSettings {
    pub fn normalize(mut self) -> Self {
        let was_legacy_green =
            self.theme == "glass" || self.accent.eq_ignore_ascii_case("#9be56a");
        self.theme = match self.theme.as_str() {
            "glass" | "noir" => "dark".to_string(),
            "frost" | "paper" => "light".to_string(),
            "dark" | "light" | "system" => self.theme,
            _ => "dark".to_string(),
        };

        if was_legacy_green {
            let is_light = self.theme == "light";
            self.accent = if is_light { "#111114" } else { "#ffffff" }.to_string();
            self.accent_secondary = if is_light { "#71717a" } else { "#a1a1aa" }.to_string();
            self.tint_color = if is_light { "#f5f5f7" } else { "#0a0a0c" }.to_string();
            self.blur_mode = BlurMode::Acrylic;
        }

        let is_light = self.theme == "light";
        self.accent = normalize_color(&self.accent, if is_light { "#111114" } else { "#ffffff" });
        self.accent_secondary =
            normalize_color(&self.accent_secondary, if is_light { "#71717a" } else { "#a1a1aa" });
        self.tint_color =
            normalize_color(&self.tint_color, if is_light { "#f5f5f7" } else { "#0a0a0c" });

        if self.blur_mode == BlurMode::Blur {
            self.blur_mode = BlurMode::Acrylic;
        }
        self.window_opacity = self.window_opacity.clamp(0.20, 1.0);
        self.panel_opacity = self.panel_opacity.clamp(0.20, 1.0);
        self.blur_strength = self.blur_strength.clamp(0.0, 40.0);
        self.glass_saturation = self.glass_saturation.clamp(1.0, 2.0);
        self.font_size = self.font_size.clamp(11.0, 22.0);
        self.novelty = self.novelty.clamp(0.0, 1.0);
        self.crossfade_sec = self.crossfade_sec.clamp(0.0, 12.0);
        self.cache_limit_mb = self.cache_limit_mb.clamp(128, 51200);
        if !matches!(self.density.as_str(), "compact" | "normal" | "comfortable") {
            self.density = "normal".to_string();
        }
        if !matches!(self.background_kind.as_str(), "image" | "video") {
            self.background_kind = "none".to_string();
        }
        if self
            .background_file_name
            .as_deref()
            .map(str::trim)
            .unwrap_or("")
            .is_empty()
        {
            self.background_file_name = None;
            self.background_kind = "none".to_string();
        }
        self.background_opacity = self.background_opacity.clamp(0.0, 1.0);
        self.background_blur = self.background_blur.clamp(0.0, 40.0);
        if self.font_family.trim().is_empty() {
            self.font_family = "Segoe UI Variable Display".to_string();
        }
        if self.language.trim().is_empty() {
            self.language = "ru".to_string();
        }
        self
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum PlaybackEventType {
    Play,
    Pause,
    Complete,
    Skip,
    Like,
    Unlike,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackEvent {
    pub track_key: String,
    #[serde(rename = "type")]
    pub event_type: PlaybackEventType,
    #[serde(default)]
    pub position_sec: f64,
    pub at_utc: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CachedTrack {
    pub key: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub last_access_utc: DateTime<Utc>,
    pub created_utc: DateTime<Utc>,
}

fn default_true() -> bool {
    true
}

fn normalize_color(value: &str, fallback: &str) -> String {
    let v = value.trim();
    if v.len() == 7 && v.starts_with('#') && v.bytes().skip(1).all(|b| b.is_ascii_hexdigit()) {
        v.to_ascii_lowercase()
    } else {
        fallback.to_string()
    }
}
