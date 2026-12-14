use base64::Engine;
use chrono::{DateTime, Duration, Utc};
use hmac::Hmac;
use pbkdf2::pbkdf2;
use rand::RngCore;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;
use std::sync::Mutex;
use thiserror::Error;

const PASSWORD_ITERATIONS: u32 = 120_000;

#[derive(Debug, Error)]
pub enum AccountError {
    #[error("{0}")]
    Message(String),
    #[error("Ошибка базы данных: {0}")]
    Db(#[from] rusqlite::Error),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUser {
    pub id: i64,
    pub email: String,
    pub display_name: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub struct AppSession {
    pub token: String,
    pub user: AppUser,
    pub expires_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserPlaylist {
    pub id: i64,
    pub title: String,
    pub track_keys: Vec<String>,
    pub created_at: DateTime<Utc>,
}

pub struct AccountStore {
    conn: Mutex<Connection>,
}

impl AccountStore {
    pub fn open(path: impl AsRef<Path>) -> Result<Self, AccountError> {
        if let Some(parent) = path.as_ref().parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let conn = Connection::open(path)?;
        conn.execute_batch(
            "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;",
        )?;
        conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT NOT NULL UNIQUE,
                display_name TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                password_salt TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS user_sessions (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                expires_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS likes (
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                track_key TEXT NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY (user_id, track_key)
            );
            CREATE TABLE IF NOT EXISTS user_playlists (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                title TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS playlist_tracks (
                user_id INTEGER NOT NULL,
                playlist_id INTEGER NOT NULL REFERENCES user_playlists(id) ON DELETE CASCADE,
                track_key TEXT NOT NULL,
                position INTEGER NOT NULL,
                PRIMARY KEY (user_id, playlist_id, track_key)
            );
            CREATE TABLE IF NOT EXISTS vk_links (
                user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                vk_user_id INTEGER NOT NULL,
                display_name TEXT,
                linked_at TEXT NOT NULL
            );
            "#,
        )?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn register(
        &self,
        email: &str,
        password: &str,
        display_name: Option<&str>,
    ) -> Result<AppUser, AccountError> {
        let email = normalize_email(email);
        if !email.contains('@') || email.len() < 5 {
            return Err(AccountError::Message("Введите корректный e-mail.".into()));
        }
        if password.len() < 8 {
            return Err(AccountError::Message(
                "Пароль должен быть не короче 8 символов.".into(),
            ));
        }

        let conn = self.conn.lock().unwrap();
        let exists: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM users WHERE email = ?1",
                params![&email],
                |r| r.get(0),
            )
            .optional()?;
        if exists.is_some() {
            return Err(AccountError::Message(
                "Аккаунт с таким e-mail уже существует.".into(),
            ));
        }

        let mut salt = [0u8; 16];
        rand::thread_rng().fill_bytes(&mut salt);
        let hash = hash_password(password, &salt);
        let name = display_name
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| email.split('@').next().unwrap_or("User").to_string());
        let now = Utc::now();

        let b64 = base64::engine::general_purpose::STANDARD;
        conn.execute(
            "INSERT INTO users (email, display_name, password_hash, password_salt, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![&email, &name, b64.encode(hash), b64.encode(salt), now.to_rfc3339()],
        )?;
        let id = conn.last_insert_rowid();
        Ok(AppUser {
            id,
            email,
            display_name: name,
            created_at: now,
        })
    }

    pub fn login(&self, email: &str, password: &str) -> Result<Option<AppUser>, AccountError> {
        let email = normalize_email(email);
        let conn = self.conn.lock().unwrap();
        let row: Option<(i64, String, String, String, String)> = conn
            .query_row(
                "SELECT id, display_name, password_hash, password_salt, created_at FROM users WHERE email = ?1",
                params![&email],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .optional()?;
        let Some((id, display_name, hash_b64, salt_b64, created_str)) = row else {
            return Ok(None);
        };

        let b64 = base64::engine::general_purpose::STANDARD;
        let Ok(expected) = b64.decode(&hash_b64) else {
            return Ok(None);
        };
        let Ok(salt) = b64.decode(&salt_b64) else {
            return Ok(None);
        };
        let actual = hash_password(password, &salt);
        if !constant_time_eq(&actual, &expected) {
            return Ok(None);
        }

        let created_at = DateTime::parse_from_rfc3339(&created_str)
            .map(|d| d.with_timezone(&Utc))
            .unwrap_or_else(|_| Utc::now());
        Ok(Some(AppUser {
            id,
            email,
            display_name,
            created_at,
        }))
    }

    pub fn ensure_demo_user(&self) -> Result<AppUser, AccountError> {
        {
            let conn = self.conn.lock().unwrap();
            let row: Option<(i64, String, String)> = conn
                .query_row(
                    "SELECT id, display_name, created_at FROM users WHERE email = 'demo@vk.local'",
                    [],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?;
            if let Some((id, display_name, created_str)) = row {
                let created_at = DateTime::parse_from_rfc3339(&created_str)
                    .map(|d| d.with_timezone(&Utc))
                    .unwrap_or_else(|_| Utc::now());
                return Ok(AppUser {
                    id,
                    email: "demo@vk.local".to_string(),
                    display_name,
                    created_at,
                });
            }
        }
        let mut rnd = [0u8; 8];
        rand::thread_rng().fill_bytes(&mut rnd);
        self.register(
            "demo@vk.local",
            &format!("local-demo-{}", hex::encode(rnd)),
            Some("Демо"),
        )
    }

    pub fn create_session(&self, user: &AppUser) -> Result<AppSession, AccountError> {
        let mut raw = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut raw);
        let token = hex::encode(raw);
        let expires_at = Utc::now() + Duration::days(30);

        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO user_sessions (token_hash, user_id, expires_at) VALUES (?1, ?2, ?3)",
            params![hash_token(&token), user.id, expires_at.to_rfc3339()],
        )?;
        Ok(AppSession {
            token,
            user: user.clone(),
            expires_at,
        })
    }

    pub fn resolve_session(&self, token: Option<&str>) -> Option<AppUser> {
        let token = token?.trim();
        if token.is_empty() {
            return None;
        }
        let conn = self.conn.lock().unwrap();
        let row: Option<(i64, String, String, String, String)> = conn
            .query_row(
                r#"
                SELECT u.id, u.email, u.display_name, u.created_at, s.expires_at
                FROM user_sessions s JOIN users u ON u.id = s.user_id
                WHERE s.token_hash = ?1
                "#,
                params![hash_token(token)],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .optional()
            .ok()
            .flatten();
        let (id, email, display_name, created_str, expires_str) = row?;
        let expires = DateTime::parse_from_rfc3339(&expires_str)
            .map(|d| d.with_timezone(&Utc))
            .ok()?;
        if expires <= Utc::now() {
            return None;
        }
        let created_at = DateTime::parse_from_rfc3339(&created_str)
            .map(|d| d.with_timezone(&Utc))
            .unwrap_or_else(|_| Utc::now());
        Some(AppUser {
            id,
            email,
            display_name,
            created_at,
        })
    }

    pub fn revoke_session(&self, token: Option<&str>) {
        if let Some(t) = token.map(str::trim).filter(|s| !s.is_empty()) {
            let conn = self.conn.lock().unwrap();
            let _ = conn.execute(
                "DELETE FROM user_sessions WHERE token_hash = ?1",
                params![hash_token(t)],
            );
        }
    }

    pub fn toggle_like(&self, user_id: i64, track_key: &str) -> Result<bool, AccountError> {
        let key = track_key.trim();
        if key.is_empty() {
            return Err(AccountError::Message("Не указан трек.".into()));
        }
        let conn = self.conn.lock().unwrap();
        let exists: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM likes WHERE user_id = ?1 AND track_key = ?2",
                params![user_id, key],
                |r| r.get(0),
            )
            .optional()?;
        if exists.is_some() {
            conn.execute(
                "DELETE FROM likes WHERE user_id = ?1 AND track_key = ?2",
                params![user_id, key],
            )?;
            Ok(false)
        } else {
            conn.execute(
                "INSERT INTO likes (user_id, track_key, created_at) VALUES (?1, ?2, ?3)",
                params![user_id, key, Utc::now().to_rfc3339()],
            )?;
            Ok(true)
        }
    }

    pub fn get_likes(&self, user_id: i64) -> Vec<String> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = match conn.prepare(
            "SELECT track_key FROM likes WHERE user_id = ?1 ORDER BY created_at DESC",
        ) {
            Ok(s) => s,
            Err(_) => return vec![],
        };
        stmt.query_map(params![user_id], |r| r.get::<_, String>(0))
            .ok()
            .map(|rows| rows.filter_map(Result::ok).collect())
            .unwrap_or_default()
    }

    pub fn link_vk(&self, user_id: i64, vk_user_id: i64, display_name: Option<&str>) {
        let conn = self.conn.lock().unwrap();
        let _ = conn.execute(
            r#"
            INSERT INTO vk_links (user_id, vk_user_id, display_name, linked_at)
            VALUES (?1, ?2, ?3, ?4)
            ON CONFLICT(user_id) DO UPDATE SET vk_user_id = excluded.vk_user_id,
                display_name = excluded.display_name, linked_at = excluded.linked_at
            "#,
            params![user_id, vk_user_id, display_name, Utc::now().to_rfc3339()],
        );
    }

    pub fn get_linked_vk_user_id(&self, user_id: i64) -> Option<i64> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT vk_user_id FROM vk_links WHERE user_id = ?1",
            params![user_id],
            |r| r.get::<_, i64>(0),
        )
        .optional()
        .ok()
        .flatten()
    }

    pub fn create_playlist(&self, user_id: i64, title: &str) -> Result<UserPlaylist, AccountError> {
        let clean = title.trim();
        if clean.is_empty() {
            return Err(AccountError::Message("Введите название плейлиста.".into()));
        }
        let now = Utc::now();
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO user_playlists (user_id, title, created_at) VALUES (?1, ?2, ?3)",
            params![user_id, clean, now.to_rfc3339()],
        )?;
        let id = conn.last_insert_rowid();
        Ok(UserPlaylist {
            id,
            title: clean.to_string(),
            track_keys: vec![],
            created_at: now,
        })
    }

    pub fn get_playlists(&self, user_id: i64) -> Vec<UserPlaylist> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = match conn.prepare(
            "SELECT id, title, created_at FROM user_playlists WHERE user_id = ?1 ORDER BY id DESC",
        ) {
            Ok(s) => s,
            Err(_) => return vec![],
        };
        let rows: Vec<(i64, String, String)> = stmt
            .query_map(params![user_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .ok()
            .map(|iter| iter.filter_map(Result::ok).collect())
            .unwrap_or_default();

        rows.into_iter()
            .map(|(id, title, created_str)| {
                let mut tstmt = conn
                    .prepare(
                        "SELECT track_key FROM playlist_tracks WHERE user_id = ?1 AND playlist_id = ?2 ORDER BY position",
                    )
                    .ok();
                let track_keys = tstmt
                    .as_mut()
                    .and_then(|s| {
                        s.query_map(params![user_id, id], |r| r.get::<_, String>(0))
                            .ok()
                            .map(|iter| iter.filter_map(Result::ok).collect())
                    })
                    .unwrap_or_default();
                let created_at = DateTime::parse_from_rfc3339(&created_str)
                    .map(|d| d.with_timezone(&Utc))
                    .unwrap_or_else(|_| Utc::now());
                UserPlaylist {
                    id,
                    title,
                    track_keys,
                    created_at,
                }
            })
            .collect()
    }

    pub fn add_track_to_playlist(
        &self,
        user_id: i64,
        playlist_id: i64,
        track_key: &str,
    ) -> Result<(), AccountError> {
        let conn = self.conn.lock().unwrap();
        let pos: i32 = conn.query_row(
            "SELECT COALESCE(MAX(position), -1) + 1 FROM playlist_tracks WHERE user_id = ?1 AND playlist_id = ?2",
            params![user_id, playlist_id],
            |r| r.get(0),
        )?;
        conn.execute(
            "INSERT OR IGNORE INTO playlist_tracks (user_id, playlist_id, track_key, position) VALUES (?1, ?2, ?3, ?4)",
            params![user_id, playlist_id, track_key, pos],
        )?;
        Ok(())
    }
}

fn normalize_email(email: &str) -> String {
    email.trim().to_ascii_lowercase()
}

fn hash_password(password: &str, salt: &[u8]) -> [u8; 32] {
    let mut out = [0u8; 32];
    let _ = pbkdf2::<Hmac<Sha256>>(password.as_bytes(), salt, PASSWORD_ITERATIONS, &mut out);
    out
}

fn hash_token(token: &str) -> String {
    hex::encode(Sha256::digest(token.as_bytes()))
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}
