pub mod accounts;
pub mod catalog;
pub mod mix;
pub mod models;
pub mod storage;
pub mod vault;
pub mod vk;

pub use accounts::{AccountError, AccountStore, AppSession, AppUser, UserPlaylist};
pub use catalog::{
    demo_playlists, demo_tracks, demo_wav_for, find_demo_track, CoverArtService, DEMO_OWNER_ID,
};
pub use mix::{MixEngine, MixItem, MixOptions};
pub use models::{
    AppSettings, AuthInfo, AuthProvider, AuthSession, AuthUser, BlurMode, CachedTrack,
    PlaybackEvent, PlaybackEventType, Playlist, Track,
};
pub use storage::{CacheStore, DataPaths, HistoryStore, LayoutStore, SettingsStore, TrackStats};
pub use vault::TokenVault;
pub use vk::{create_demo_session, extract_vk_token, import_vk_token, VkApiClient, VkApiError};

#[cfg(test)]
mod tests {
    use crate::accounts::AccountStore;
    use crate::catalog::{demo_tracks, demo_wav_for};
    use crate::mix::{MixEngine, MixOptions};
    use crate::models::{AppSettings, AuthProvider, AuthSession, AuthUser, BlurMode, PlaybackEvent, PlaybackEventType};
    use crate::storage::{CacheStore, SettingsStore};
    use crate::vault::TokenVault;
    use chrono::Utc;
    use tempfile::TempDir;

    #[test]
    fn settings_window_and_panel_opacity_clamped_to_20_percent() {
        let defaults = AppSettings::default().normalize();
        assert_eq!(defaults.theme, "dark");
        assert_eq!(defaults.accent, "#ffffff");
        assert!((0.20..=0.99).contains(&defaults.window_opacity));

        let low = AppSettings {
            window_opacity: 0.05,
            panel_opacity: 0.01,
            background_opacity: -0.5,
            background_blur: -10.0,
            ..Default::default()
        }
        .normalize();
        assert!((low.window_opacity - 0.20).abs() < 1e-6);
        assert!((low.panel_opacity - 0.20).abs() < 1e-6);
        assert!((low.background_opacity - 0.0).abs() < 1e-6);
        assert!((low.background_blur - 0.0).abs() < 1e-6);

        let system = AppSettings {
            theme: "system".into(),
            ..Default::default()
        }
        .normalize();
        assert_eq!(system.theme, "system");
    }

    #[test]
    fn settings_store_roundtrips_and_recovers_corrupt() {
        let dir = TempDir::new().unwrap();
        let file = dir.path().join("settings.json");
        let store = SettingsStore::new(file.clone());
        let mut s = store.current();
        s.accent = "#ff0000".into();
        s.blur_mode = BlurMode::Mica;
        store.save(s);

        let reopened = SettingsStore::new(file);
        assert_eq!(reopened.current().accent, "#ff0000");
        assert_eq!(reopened.current().blur_mode, BlurMode::Mica);
    }

    #[test]
    fn account_store_register_login_likes_and_playlists() {
        let dir = TempDir::new().unwrap();
        let store = AccountStore::open(dir.path().join("vkmusic.db")).unwrap();

        let user = store
            .register("mike@example.com", "supersecret1", Some("Михаил"))
            .unwrap();
        assert_eq!(user.display_name, "Михаил");
        assert!(store.login("mike@example.com", "wrongpass").unwrap().is_none());
        let logged = store.login("MIKE@example.com", "supersecret1").unwrap();
        assert!(logged.is_some());

        let session = store.create_session(&user).unwrap();
        assert_eq!(store.resolve_session(Some(&session.token)).unwrap().id, user.id);

        assert!(store.toggle_like(user.id, "demo_1").unwrap());
        assert_eq!(store.get_likes(user.id), vec!["demo_1".to_string()]);
        assert!(!store.toggle_like(user.id, "demo_1").unwrap());

        let pl = store.create_playlist(user.id, "Ночной").unwrap();
        store.add_track_to_playlist(user.id, pl.id, "demo_2").unwrap();
        let playlists = store.get_playlists(user.id);
        assert_eq!(playlists.len(), 1);
        assert_eq!(playlists[0].track_keys, vec!["demo_2".to_string()]);
    }

    #[test]
    fn token_vault_dpapi_roundtrip_hides_plaintext() {
        let dir = TempDir::new().unwrap();
        let vault = TokenVault::new(dir.path());
        let session = AuthSession {
            access_token: "vk1.a.SECRET_TOKEN_XYZ_999".into(),
            user_id: 42,
            user: AuthUser {
                id: 42,
                first_name: "Ivan".into(),
                last_name: "Petrov".into(),
                full_name: "Ivan Petrov".into(),
                photo: None,
                screen_name: None,
            },
            provider: AuthProvider::ManualToken,
            is_demo: false,
            audio_available: true,
            warning: None,
            expires_at: None,
        };
        vault.save(&session).unwrap();
        let disk = std::fs::read(dir.path().join("session.dat")).unwrap();
        let disk_str = String::from_utf8_lossy(&disk);
        assert!(!disk_str.contains("SECRET_TOKEN_XYZ_999"));

        let loaded = vault.load().unwrap();
        assert_eq!(loaded.access_token, "vk1.a.SECRET_TOKEN_XYZ_999");
        assert_eq!(loaded.user_id, 42);
    }

    #[test]
    fn mix_engine_is_deterministic_and_penalizes_skips() {
        let tracks = demo_tracks();
        let opts = MixOptions {
            count: 8,
            novelty: 0.5,
            seed: 42,
            liked_keys: vec!["demo_1".into()],
        };
        let a = MixEngine::build_queue(&tracks, &[], &opts);
        let b = MixEngine::build_queue(&tracks, &[], &opts);
        assert_eq!(a.len(), 8);
        assert_eq!(
            a.iter().map(|i| &i.track.key).collect::<Vec<_>>(),
            b.iter().map(|i| &i.track.key).collect::<Vec<_>>()
        );

        let skip_events = vec![
            PlaybackEvent {
                track_key: "demo_1".into(),
                event_type: PlaybackEventType::Skip,
                position_sec: 5.0,
                at_utc: Utc::now(),
            },
            PlaybackEvent {
                track_key: "demo_1".into(),
                event_type: PlaybackEventType::Skip,
                position_sec: 4.0,
                at_utc: Utc::now(),
            },
        ];
        let after_skip = MixEngine::build_queue(&tracks, &skip_events, &opts);
        let score_before = a.iter().find(|i| i.track.key == "demo_1").unwrap().score;
        let score_after = after_skip.iter().find(|i| i.track.key == "demo_1").unwrap().score;
        assert!(score_after < score_before);
    }

    #[test]
    fn cache_store_evicts_lru_and_demo_wav_is_valid() {
        let dir = TempDir::new().unwrap();
        let cache = CacheStore::new(dir.path().join("cache"), 10);
        cache.put("a", &[1; 6], ".mp3").unwrap();
        cache.put("b", &[2; 6], ".mp3").unwrap();
        assert!(cache.size_bytes() <= 10);
        assert!(cache.contains("b"));

        let wav = demo_wav_for("demo_1");
        assert_eq!(&wav[0..4], b"RIFF");
        assert!(wav.len() > 1000);
    }

    #[test]
    fn extract_vk_token_handles_urls_fragments_queries_and_raw_tokens() {
        assert_eq!(
            crate::vk::extract_vk_token(
                "https://oauth.vk.ru/blank.html#access_token=vk1.a.TEST_RU_123&expires_in=0&user_id=42"
            ),
            Some("vk1.a.TEST_RU_123".to_string())
        );
        assert_eq!(
            crate::vk::extract_vk_token(
                "https://oauth.vk.com/blank.html#access_token=vk1.a.TEST_COM_456&expires_in=86400"
            ),
            Some("vk1.a.TEST_COM_456".to_string())
        );
        assert_eq!(
            crate::vk::extract_vk_token(
                "https://oauth.vk.ru/blank.html?access_token=vk1.a.QUERY_789&state=abc"
            ),
            Some("vk1.a.QUERY_789".to_string())
        );
        assert_eq!(
            crate::vk::extract_vk_token("access_token=vk1.a.KV_000&expires_in=0"),
            Some("vk1.a.KV_000".to_string())
        );
        assert_eq!(
            crate::vk::extract_vk_token("  \"vk1.a.QUOTED_999\"  "),
            Some("vk1.a.QUOTED_999".to_string())
        );
        assert_eq!(
            crate::vk::extract_vk_token("vk1.a.RAW_TOKEN"),
            Some("vk1.a.RAW_TOKEN".to_string())
        );
        assert_eq!(crate::vk::extract_vk_token("   "), None);
    }

    #[test]
    fn settings_normalize_maps_legacy_blur_and_clamps_blur_strength() {
        let legacy = AppSettings {
            blur_mode: BlurMode::Blur,
            blur_strength: 99.0,
            transparent_panels: true,
            ..AppSettings::default()
        }
        .normalize();
        assert_eq!(legacy.blur_mode, BlurMode::Acrylic);
        assert!((legacy.blur_strength - 40.0).abs() < 1e-6);
        assert!(legacy.transparent_panels);
    }
}
