use crate::models::{AuthProvider, AuthSession, AuthUser, Playlist, Track};
use serde_json::Value;
use std::time::Duration;
use thiserror::Error;

pub const VK_API_VERSION: &str = "5.199";
pub const VK_USER_AGENT: &str =
    "KateMobileAndroid/56 lite-460 (Android 4.4.2; SDK 19; x86; unknown Android SDK built for x86; en)";

#[derive(Debug, Error)]
#[error("VK API ({code}) {method}: {message}")]
pub struct VkApiError {
    pub code: i32,
    pub message: String,
    pub method: String,
}

impl VkApiError {
    pub fn is_audio_denied(&self) -> bool {
        matches!(self.code, 3 | 15 | 200 | 201 | 203)
    }

    pub fn is_auth_invalid(&self) -> bool {
        matches!(self.code, 5 | 17 | 1114 | 1116)
    }
}

pub struct VkApiClient {
    http: reqwest::Client,
    access_token: String,
    api_base: String,
    max_retries: u32,
}

impl VkApiClient {
    pub fn new(http: reqwest::Client, access_token: impl Into<String>) -> Self {
        Self {
            http,
            access_token: access_token.into(),
            api_base: "https://api.vk.com/method".to_string(),
            max_retries: 3,
        }
    }

    pub fn with_base_url(mut self, base: impl Into<String>) -> Self {
        self.api_base = base.into().trim_end_matches('/').to_string();
        self
    }

    pub async fn get_user(&self) -> Result<AuthUser, VkApiError> {
        let doc = self
            .call("users.get", &[("fields", "photo_200,photo_100,domain")], false)
            .await?;
        let user = doc
            .get("response")
            .and_then(Value::as_array)
            .and_then(|arr| arr.first())
            .ok_or_else(|| VkApiError {
                code: -1,
                message: "VK не вернул профиль пользователя".into(),
                method: "users.get".into(),
            })?;
        let first = get_str(user, "first_name").unwrap_or_default();
        let last = get_str(user, "last_name").unwrap_or_default();
        let full_name = format!("{first} {last}").trim().to_string();
        Ok(AuthUser {
            id: get_i64(user, "id"),
            first_name: first,
            last_name: last,
            full_name,
            photo: get_str(user, "photo_200").or_else(|| get_str(user, "photo_100")),
            screen_name: get_str(user, "domain"),
        })
    }

    pub async fn get_audio(
        &self,
        owner_id: i64,
        offset: i32,
        count: i32,
    ) -> Result<Vec<Track>, VkApiError> {
        let owner = owner_id.to_string();
        let off = offset.max(0).to_string();
        let cnt = count.clamp(1, 200).to_string();
        let doc = self
            .call(
                "audio.get",
                &[("owner_id", &owner), ("offset", &off), ("count", &cnt)],
                false,
            )
            .await?;
        Ok(map_audio_items(doc.get("response")))
    }

    pub async fn get_audio_count(&self, owner_id: i64) -> Result<i32, VkApiError> {
        let owner = owner_id.to_string();
        let doc = self
            .call("audio.get", &[("owner_id", &owner), ("count", "1")], false)
            .await?;
        Ok(doc
            .get("response")
            .and_then(|r| r.get("count"))
            .and_then(Value::as_i64)
            .unwrap_or(0) as i32)
    }

    pub async fn get_playlists(
        &self,
        owner_id: i64,
        offset: i32,
        count: i32,
    ) -> Result<Vec<Playlist>, VkApiError> {
        let owner = owner_id.to_string();
        let off = offset.max(0).to_string();
        let cnt = count.clamp(1, 100).to_string();
        let doc = self
            .call(
                "audio.getPlaylists",
                &[("owner_id", &owner), ("offset", &off), ("count", &cnt)],
                false,
            )
            .await?;
        let items = doc
            .get("response")
            .and_then(|r| r.get("items"))
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        Ok(items.iter().map(map_playlist).collect())
    }

    pub async fn get_playlist(
        &self,
        owner_id: i64,
        playlist_id: i64,
        access_key: Option<&str>,
    ) -> Result<Playlist, VkApiError> {
        let owner = owner_id.to_string();
        let pid = playlist_id.to_string();
        let mut params: Vec<(&str, &str)> = vec![("owner_id", &owner), ("playlist_id", &pid)];
        if let Some(k) = access_key.filter(|s| !s.trim().is_empty()) {
            params.push(("access_key", k));
        }

        let doc = self.call("audio.getPlaylistById", &params, false).await?;
        let response = doc.get("response").unwrap_or(&Value::Null);
        let playlist_el = response
            .get("playlist")
            .filter(|v| v.is_object())
            .unwrap_or(response);
        let mut mapped = map_playlist(playlist_el);

        if mapped.tracks.is_empty() {
            let mut target_owner = if mapped.owner_id != 0 {
                mapped.owner_id
            } else {
                owner_id
            };
            let mut target_id = if mapped.id != 0 {
                mapped.id
            } else {
                playlist_id
            };
            let mut target_key: Option<String> = mapped
                .access_key
                .clone()
                .filter(|s| !s.trim().is_empty())
                .or_else(|| access_key.map(str::to_string));

            if let Some(orig) = playlist_el.get("original").filter(|v| v.is_object()) {
                let oo = get_i64(orig, "owner_id");
                let oi = get_i64(orig, "playlist_id");
                if oo != 0 && oi != 0 {
                    target_owner = oo;
                    target_id = oi;
                    if let Some(ok) = get_str(orig, "access_key") {
                        target_key = Some(ok);
                    }
                }
            }

            let to_s = target_owner.to_string();
            let ti_s = target_id.to_string();
            let mut audio_params: Vec<(&str, &str)> =
                vec![("owner_id", &to_s), ("album_id", &ti_s), ("count", "200")];
            if let Some(ref k) = target_key {
                if !k.trim().is_empty() {
                    audio_params.push(("access_key", k));
                }
            }
            let audio_doc = self.call("audio.get", &audio_params, false).await?;
            let tracks = map_audio_items(audio_doc.get("response"));
            if mapped.count == 0 {
                mapped.count = tracks.len() as i32;
            }
            mapped.tracks = tracks;
        }

        Ok(mapped)
    }

    pub async fn get_recommendations(
        &self,
        offset: i32,
        count: i32,
    ) -> Result<Vec<Track>, VkApiError> {
        let off = offset.max(0).to_string();
        let cnt = count.clamp(1, 200).to_string();
        let doc = self
            .call(
                "audio.getRecommendations",
                &[("offset", &off), ("count", &cnt)],
                false,
            )
            .await?;
        Ok(map_audio_items(doc.get("response")))
    }

    pub async fn search(
        &self,
        query: &str,
        offset: i32,
        count: i32,
    ) -> Result<Vec<Track>, VkApiError> {
        let off = offset.max(0).to_string();
        let cnt = count.clamp(1, 200).to_string();
        let doc = self
            .call(
                "audio.search",
                &[
                    ("q", query),
                    ("offset", &off),
                    ("count", &cnt),
                    ("auto_complete", "1"),
                    ("lyrics", "0"),
                    ("performer_only", "0"),
                    ("sort", "2"),
                ],
                false,
            )
            .await?;
        Ok(map_audio_items(doc.get("response")))
    }

    pub async fn get_by_id(&self, key: &str) -> Result<Option<Track>, VkApiError> {
        match self.call("audio.getById", &[("audios", key)], false).await {
            Ok(doc) => Ok(doc
                .get("response")
                .and_then(Value::as_array)
                .and_then(|arr| arr.first())
                .map(map_track)),
            Err(e) if e.code == 100 => Ok(None),
            Err(e) => Err(e),
        }
    }

    pub async fn add_audio(&self, audio_id: i64, owner_id: i64) -> Result<(), VkApiError> {
        let a = audio_id.to_string();
        let o = owner_id.to_string();
        self.call("audio.add", &[("audio_id", &a), ("owner_id", &o)], true)
            .await?;
        Ok(())
    }

    pub async fn delete_audio(&self, audio_id: i64, owner_id: i64) -> Result<(), VkApiError> {
        let a = audio_id.to_string();
        let o = owner_id.to_string();
        self.call("audio.delete", &[("audio_id", &a), ("owner_id", &o)], true)
            .await?;
        Ok(())
    }

    async fn call(
        &self,
        method: &str,
        params: &[(&str, &str)],
        post: bool,
    ) -> Result<Value, VkApiError> {
        let mut all: Vec<(&str, &str)> = params.to_vec();
        all.push(("access_token", &self.access_token));
        all.push(("v", VK_API_VERSION));
        all.push(("lang", "ru"));

        let url = format!("{}/{}", self.api_base, method);

        for attempt in 0..=self.max_retries {
            let req = if post {
                self.http
                    .post(&url)
                    .header("User-Agent", VK_USER_AGENT)
                    .form(&all)
            } else {
                self.http
                    .get(&url)
                    .header("User-Agent", VK_USER_AGENT)
                    .query(&all)
            };

            let resp = req.send().await.map_err(|e| VkApiError {
                code: -1,
                message: format!("Сетевая ошибка VK API: {e}"),
                method: method.into(),
            })?;

            let text = resp.text().await.map_err(|e| VkApiError {
                code: -1,
                message: format!("Ошибка чтения ответа VK API: {e}"),
                method: method.into(),
            })?;

            let doc: Value = serde_json::from_str(&text).map_err(|_| VkApiError {
                code: -1,
                message: "VK API вернул некорректный JSON".into(),
                method: method.into(),
            })?;

            if let Some(err) = doc.get("error").filter(|v| v.is_object()) {
                let code = err
                    .get("error_code")
                    .and_then(Value::as_i64)
                    .unwrap_or(-1) as i32;
                let message = get_str(err, "error_msg").unwrap_or_else(|| "VK API error".into());
                if code == 6 && attempt < self.max_retries {
                    tokio::time::sleep(Duration::from_millis(350 * (1u64 << attempt))).await;
                    continue;
                }
                return Err(VkApiError {
                    code,
                    message,
                    method: method.into(),
                });
            }

            return Ok(doc);
        }

        Err(VkApiError {
            code: 6,
            message: "Превышен лимит запросов VK API".into(),
            method: method.into(),
        })
    }
}

pub fn create_demo_session() -> AuthSession {
    AuthSession {
        access_token: "demo".into(),
        user_id: 100,
        user: AuthUser {
            id: 100,
            first_name: "Демо".into(),
            last_name: "Профиль".into(),
            full_name: "Демо Профиль".into(),
            photo: None,
            screen_name: Some("demo".into()),
        },
        provider: AuthProvider::Demo,
        is_demo: true,
        audio_available: true,
        warning: None,
        expires_at: None,
    }
}

pub fn extract_vk_token(raw: &str) -> Option<String> {
    let trimmed = raw
        .trim()
        .trim_matches(|c| c == '"' || c == '\'' || c == '`')
        .trim();
    if trimmed.is_empty() {
        return None;
    }

    // Check #fragment or ?query or direct key=value containing access_token=
    if let Some(pos) = trimmed.find("access_token=") {
        let rest = &trimmed[pos + "access_token=".len()..];
        let tok = rest
            .split(|c| c == '&' || c == '#' || c == ' ' || c == '"' || c == '\'' || c == '\r' || c == '\n')
            .next()
            .unwrap_or("")
            .trim();
        if !tok.is_empty() {
            return Some(tok.to_string());
        }
        return None;
    }

    // Reject a bare URL without access_token
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return None;
    }

    Some(trimmed.to_string())
}

pub async fn import_vk_token(
    http: reqwest::Client,
    token: &str,
) -> Result<AuthSession, VkApiError> {
    let clean_token = extract_vk_token(token).ok_or_else(|| VkApiError {
        code: 5,
        message: "Не удалось извлечь access_token из переданной строки.".to_string(),
        method: "auth.token".to_string(),
    })?;
    let client = VkApiClient::new(http, &clean_token);
    let user = client.get_user().await?;
    let mut audio_available = true;
    let mut warning = None;
    if let Err(err) = client.get_audio(user.id, 0, 1).await {
        if err.is_audio_denied() {
            audio_available = false;
            warning = Some(format!(
                "Аккаунт не имеет доступа к аудио (VK вернул ошибку {}). Попробуйте OAuth-вход.",
                err.code
            ));
        } else {
            return Err(err);
        }
    }
    Ok(AuthSession {
        access_token: clean_token,
        user_id: user.id,
        user,
        provider: AuthProvider::ManualToken,
        is_demo: false,
        audio_available,
        warning,
        expires_at: None,
    })
}

fn map_audio_items(response: Option<&Value>) -> Vec<Track> {
    let Some(resp) = response else {
        return vec![];
    };
    if let Some(items) = resp.get("items").and_then(Value::as_array) {
        return items.iter().map(map_track).collect();
    }
    if let Some(arr) = resp.as_array() {
        return arr.iter().map(map_track).collect();
    }
    vec![]
}

fn map_track(item: &Value) -> Track {
    let owner_id = get_i64(item, "owner_id");
    let id = get_i64(item, "id");
    let url = get_str(item, "url").filter(|s| !s.is_empty());
    let photo = item
        .get("album")
        .and_then(|a| a.get("thumb"))
        .and_then(|t| {
            get_str(t, "photo_300")
                .or_else(|| get_str(t, "photo_270"))
                .or_else(|| get_str(t, "photo_135"))
                .or_else(|| get_str(t, "photo_68"))
        })
        .or_else(|| get_str(item, "photo_300"))
        .or_else(|| get_str(item, "photo_200"))
        .or_else(|| get_str(item, "photo_100"));
    let album = item
        .get("album")
        .and_then(|a| get_str(a, "title"));
    let genre_id = item.get("genre_id").and_then(Value::as_i64).map(|g| g as i32);

    Track {
        key: format!("{owner_id}_{id}"),
        id,
        owner_id,
        title: get_str(item, "title").unwrap_or_else(|| "Без названия".into()),
        artist: get_str(item, "artist").unwrap_or_else(|| "Неизвестный".into()),
        album,
        duration_sec: get_i64(item, "duration") as i32,
        genre: map_genre(genre_id).map(str::to_string),
        year: None,
        available: url.is_some(),
        url,
        photo,
        is_demo: false,
        energy: None,
        bpm: None,
        cached: false,
    }
}

fn map_playlist(item: &Value) -> Playlist {
    let owner_id = get_i64(item, "owner_id");
    let id = get_i64(item, "id");
    let access_key = get_str(item, "access_key").filter(|s| !s.is_empty());
    let key = match &access_key {
        Some(ak) => format!("{owner_id}_{id}_{ak}"),
        None => format!("{owner_id}_{id}"),
    };
    let photo = item
        .get("photo")
        .and_then(|p| {
            get_str(p, "photo_300")
                .or_else(|| get_str(p, "photo_200"))
                .or_else(|| get_str(p, "photo_100"))
        });
    let tracks = item
        .get("tracks")
        .and_then(Value::as_array)
        .map(|arr| arr.iter().map(map_track).collect())
        .unwrap_or_default();

    Playlist {
        key,
        id,
        owner_id,
        title: get_str(item, "title").unwrap_or_default(),
        description: get_str(item, "description"),
        photo,
        count: get_i64(item, "count") as i32,
        access_key,
        tracks,
    }
}

fn map_genre(id: Option<i32>) -> Option<&'static str> {
    match id? {
        1 => Some("Rock"),
        2 => Some("Pop"),
        3 => Some("Hip-Hop"),
        4 => Some("Alternative"),
        5 => Some("Electronic"),
        6 => Some("Jazz"),
        7 => Some("Reggae"),
        8 => Some("Religious"),
        9 => Some("Metal"),
        10 => Some("Country"),
        11 => Some("Soundtrack"),
        12 => Some("Drum & Bass"),
        13 => Some("Trance"),
        14 => Some("Dubstep"),
        15 => Some("Indie"),
        16 => Some("Other"),
        _ => None,
    }
}

fn get_str(v: &Value, key: &str) -> Option<String> {
    v.get(key).and_then(Value::as_str).map(str::to_string)
}

fn get_i64(v: &Value, key: &str) -> i64 {
    v.get(key).and_then(Value::as_i64).unwrap_or(0)
}
