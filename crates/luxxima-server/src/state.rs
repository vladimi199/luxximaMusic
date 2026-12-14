use luxxima_core::{
    demo_playlists, AccountStore, AppSettings, AuthInfo, AuthSession, CacheStore, CoverArtService,
    DataPaths, HistoryStore, LayoutStore, Playlist, SettingsStore, TokenVault, VkApiClient,
};
use rand::RngCore;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

pub const VERSION: &str = "0.2.0";
pub const SESSION_COOKIE: &str = "vkm_session";
pub const USER_COOKIE: &str = "vkm_user";
pub const VK_USER_AGENT: &str = "KateMobileAndroid/99.1 lite-533 (Android 13; SDK 33; arm64-v8a; Pixel 7; ru)";

pub struct AppState {
    pub paths: DataPaths,
    pub web_root: PathBuf,
    pub app_token: String,
    pub settings: SettingsStore,
    pub history: HistoryStore,
    pub cache: CacheStore,
    pub layouts: LayoutStore,
    pub vault: TokenVault,
    pub accounts: AccountStore,
    pub covers: CoverArtService,
    pub http: reqwest::Client,
    session: Mutex<Option<AuthSession>>,
    pub demo_playlists: Mutex<Vec<Playlist>>,
    on_settings: Mutex<Option<Arc<dyn Fn(&AppSettings) + Send + Sync>>>,
}

impl AppState {
    pub fn new(root: PathBuf, web_root: PathBuf, app_token: Option<String>) -> Result<Arc<Self>, String> {
        let paths = DataPaths::new(root);
        let token = app_token
            .filter(|t| !t.trim().is_empty())
            .unwrap_or_else(|| read_or_create_token(&paths.token_file));

        let settings = SettingsStore::new(paths.settings_file.clone());
        let current_settings = settings.current();
        let history = HistoryStore::new(paths.history_file.clone(), 5000);
        let cache = CacheStore::new(
            paths.cache.clone(),
            (current_settings.cache_limit_mb as u64) * 1024 * 1024,
        );
        let layouts = LayoutStore::new(paths.layouts_file.clone());
        let vault = TokenVault::new(paths.root.join("session.dat"));
        let accounts = AccountStore::open(&paths.database_file)
            .map_err(|e| format!("Failed to initialize SQLite AccountStore: {e}"))?;
        let http = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(30))
            .build()
            .unwrap_or_default();
        let covers = CoverArtService::new(http.clone(), &paths.cache);

        let restored_session = vault.load();

        Ok(Arc::new(Self {
            paths,
            web_root,
            app_token: token,
            settings,
            history,
            cache,
            layouts,
            vault,
            accounts,
            covers,
            http,
            session: Mutex::new(restored_session),
            demo_playlists: Mutex::new(demo_playlists()),
            on_settings: Mutex::new(None),
        }))
    }

    pub fn set_on_settings_changed(&self, cb: Arc<dyn Fn(&AppSettings) + Send + Sync>) {
        if let Ok(mut guard) = self.on_settings.lock() {
            *guard = Some(cb);
        }
    }

    pub fn session(&self) -> Option<AuthSession> {
        self.session.lock().ok().and_then(|g| g.clone())
    }

    pub fn signed_in(&self) -> bool {
        self.session.lock().map(|g| g.is_some()).unwrap_or(false)
    }

    pub fn auth_info(&self) -> AuthInfo {
        match self.session() {
            Some(s) => AuthInfo {
                authenticated: true,
                demo: s.is_demo,
                user: Some(s.user),
                audio_available: s.audio_available,
                provider: s.provider,
                warning: s.warning,
                expires_at: s.expires_at,
            },
            None => AuthInfo::default(),
        }
    }

    pub fn set_session(&self, session: AuthSession) {
        let _ = self.vault.save(&session);
        if let Ok(mut guard) = self.session.lock() {
            *guard = Some(session);
        }
    }

    pub fn logout(&self) {
        self.vault.clear();
        if let Ok(mut guard) = self.session.lock() {
            *guard = None;
        }
    }

    pub fn vk_client(&self, session: &AuthSession) -> VkApiClient {
        VkApiClient::new(self.http.clone(), session.access_token.clone())
    }

    pub fn apply_settings(&self, updated: AppSettings) -> AppSettings {
        let saved = self.settings.save(updated);
        self.cache
            .set_limit_bytes((saved.cache_limit_mb as u64) * 1024 * 1024);
        if let Ok(guard) = self.on_settings.lock() {
            if let Some(cb) = guard.as_ref() {
                cb(&saved);
            }
        }
        saved
    }
}

fn read_or_create_token(path: &PathBuf) -> String {
    if let Ok(raw) = std::fs::read_to_string(path) {
        let existing = raw.trim().trim_start_matches('\u{feff}');
        if existing.len() >= 16 {
            return existing.to_string();
        }
    }
    let mut bytes = [0u8; 24];
    rand::rngs::OsRng.fill_bytes(&mut bytes);
    let token = hex::encode(bytes);
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let _ = std::fs::write(path, &token);
    token
}

pub fn extract_cookie(headers: &axum::http::HeaderMap, name: &str) -> Option<String> {
    for val in headers.get_all(axum::http::header::COOKIE) {
        if let Ok(s) = val.to_str() {
            for part in s.split(';') {
                let part = part.trim();
                if let Some((k, v)) = part.split_once('=') {
                    if k.trim() == name {
                        return Some(v.trim().to_string());
                    }
                }
            }
        }
    }
    None
}
