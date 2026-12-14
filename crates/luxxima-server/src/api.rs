use crate::accounts_api::CurrentUser;
use crate::state::{AppState, VERSION, VK_USER_AGENT};
use axum::{
    body::Body,
    extract::{DefaultBodyLimit, Extension, Multipart, Path, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{delete, get, post},
    Json, Router,
};
use chrono::Utc;
use luxxima_core::{
    create_demo_session, demo_tracks, demo_wav_for, find_demo_track, import_vk_token, AppSettings,
    AuthSession, MixEngine, MixOptions, PlaybackEvent, PlaybackEventType, Playlist, Track,
    VkApiError, DEMO_OWNER_ID,
};
use rand::Rng;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::path::Path as StdPath;
use std::sync::Arc;

pub fn routes() -> Router<Arc<AppState>> {
    Router::new()
        .route("/api/health", get(health))
        .route("/api/auth/status", get(auth_status))
        .route("/api/auth/demo", post(auth_demo))
        .route("/api/auth/password/start", post(auth_password_start))
        .route("/api/auth/password/code", post(auth_password_code))
        .route("/api/auth/token", post(auth_token))
        .route("/api/auth/logout", post(auth_logout))
        .route("/api/library", get(library))
        .route("/api/playlists/{id}", get(get_playlist))
        .route("/api/playlists/{id}/tracks", post(add_playlist_tracks))
        .route("/api/playlists/{id}/tracks/{track_id}", delete(remove_playlist_track))
        .route("/api/search", get(search))
        .route("/api/mix/queue", get(mix_queue))
        .route("/api/playback/event", post(playback_event))
        .route("/api/history", get(history))
        .route("/api/stream/{key}", get(stream_audio))
        .route("/api/cache", get(get_cache))
        .route("/api/cache/{key}", post(cache_track).delete(remove_cache))
        .route("/api/settings", get(get_settings).put(put_settings))
        .route("/api/layouts/{name}", get(get_layout).put(put_layout))
        .route("/api/fonts", get(get_fonts))
        .route("/api/cover", get(get_cover))
        .route(
            "/api/background",
            get(get_background)
                .post(upload_background)
                .delete(delete_background)
                .layer(DefaultBodyLimit::max(55 * 1024 * 1024)),
        )
}

fn bad(msg: impl Into<String>) -> Response {
    (
        StatusCode::BAD_REQUEST,
        Json(json!({ "error": { "code": "bad_request", "message": msg.into() } })),
    )
        .into_response()
}

fn unauthorized(msg: impl Into<String>) -> Response {
    (
        StatusCode::UNAUTHORIZED,
        Json(json!({ "error": { "code": "unauthorized", "message": msg.into() } })),
    )
        .into_response()
}

fn not_found(msg: impl Into<String>) -> Response {
    (
        StatusCode::NOT_FOUND,
        Json(json!({ "error": { "code": "not_found", "message": msg.into() } })),
    )
        .into_response()
}

fn vk_error(err: VkApiError) -> Response {
    let message = match err.code {
        3 => "ВКонтакте не разрешает этому приложению доступ к аудио (ошибка 3). Токен VFeed не подойдёт — нужен токен Kate Mobile или VK Me.".to_string(),
        5 => "ВКонтакте не принял токен (ошибка 5). Вставьте только значение access_token — без access_token=, кавычек и &expires_in; токен мог истечь или быть отозван.".to_string(),
        6 => "ВКонтакте ограничил частоту запросов. Подождите несколько секунд.".to_string(),
        9 => "Слишком много попыток входа. Подождите 30–60 минут и не повторяйте вход.".to_string(),
        18 => "Аккаунт ВКонтакте заблокирован или удалён.".to_string(),
        200 | 201 | 203 => "У аккаунта нет доступа к аудио ВКонтакте. Попробуйте OAuth-вход или другой аккаунт.".to_string(),
        _ => format!("ВКонтакте вернул ошибку {}. {}", err.code, err.message),
    };
    let status = if err.code == 6 {
        StatusCode::TOO_MANY_REQUESTS
    } else {
        StatusCode::BAD_GATEWAY
    };
    (
        status,
        Json(json!({
            "error": {
                "code": "vk_error",
                "message": message,
                "vkCode": err.code,
                "method": err.method,
            }
        })),
    )
        .into_response()
}

fn link_vk_if_signed_in(user: &Option<luxxima_core::AppUser>, s: &AppState) {
    if let (Some(u), Some(sess)) = (user, s.session()) {
        s.accounts.link_vk(u.id, sess.user_id, Some(&sess.user.full_name));
    }
}

async fn health() -> Response {
    (
        StatusCode::OK,
        Json(json!({ "status": "ok", "version": VERSION, "mode": "desktop" })),
    )
        .into_response()
}

async fn auth_status(State(s): State<Arc<AppState>>) -> Response {
    (StatusCode::OK, Json(s.auth_info())).into_response()
}

async fn auth_demo(
    Extension(CurrentUser(user)): Extension<CurrentUser>,
    State(s): State<Arc<AppState>>,
) -> Response {
    s.set_session(create_demo_session());
    link_vk_if_signed_in(&user, &s);
    (StatusCode::OK, Json(s.auth_info())).into_response()
}

async fn auth_password_start() -> Response {
    bad("Используйте OAuth-вход ВКонтакте или вставьте access_token.")
}

async fn auth_password_code() -> Response {
    bad("Используйте OAuth-вход ВКонтакте или вставьте access_token.")
}

#[derive(Deserialize)]
struct TokenReq {
    token: Option<String>,
}

async fn auth_token(
    Extension(CurrentUser(user)): Extension<CurrentUser>,
    State(s): State<Arc<AppState>>,
    Json(body): Json<TokenReq>,
) -> Response {
    let raw = body.token.unwrap_or_default();
    if raw.trim().is_empty() {
        return bad("Вставьте access_token.");
    }
    let mut session = match import_vk_token(s.http.clone(), raw.trim()).await {
        Ok(sess) => sess,
        Err(e) => return vk_error(e),
    };
    if let Err(e) = s.vk_client(&session).get_audio(session.user_id, 0, 1).await {
        if e.is_audio_denied() {
            session.audio_available = false;
            session.warning = Some(format!(
                "Аккаунт не имеет доступа к аудио (VK вернул ошибку {}). Попробуйте OAuth-вход.",
                e.code
            ));
        }
    }
    s.set_session(session);
    link_vk_if_signed_in(&user, &s);
    (StatusCode::OK, Json(s.auth_info())).into_response()
}

async fn auth_logout(State(s): State<Arc<AppState>>) -> Response {
    s.logout();
    (StatusCode::OK, Json(s.auth_info())).into_response()
}

#[derive(Deserialize)]
struct PageQuery {
    offset: Option<i64>,
    count: Option<i64>,
}

async fn library(State(s): State<Arc<AppState>>, Query(q): Query<PageQuery>) -> Response {
    let Some(session) = s.session() else {
        return unauthorized("Сначала войдите в аккаунт.");
    };
    let offset = q.offset.unwrap_or(0).max(0) as usize;
    let count = q.count.unwrap_or(100).clamp(1, 500) as usize;

    if session.is_demo {
        let mut all = demo_tracks();
        for t in &mut all {
            t.cached = s.cache.contains(&t.key);
        }
        let total_tracks = all.len();
        let page_tracks: Vec<Track> = all.iter().skip(offset).take(count).cloned().collect();
        let mut recs = all.clone();
        recs.sort_by(|a, b| b.year.unwrap_or(0).cmp(&a.year.unwrap_or(0)));
        recs.truncate(10);
        let playlists = s.demo_playlists.lock().map(|g| g.clone()).unwrap_or_default();
        let total_playlists = playlists.len();
        return (
            StatusCode::OK,
            Json(json!({
                "tracks": page_tracks,
                "playlists": playlists,
                "recommendations": recs,
                "totalTracks": total_tracks,
                "totalPlaylists": total_playlists,
                "counts": {
                    "tracks": total_tracks,
                    "playlists": total_playlists,
                    "cached": s.cache.count(),
                }
            })),
        )
            .into_response();
    }

    let client = s.vk_client(&session);
    let total = match client.get_audio_count(session.user_id).await {
        Ok(c) => c,
        Err(e) => return vk_error(e),
    };
    let mut tracks = match client.get_audio(session.user_id, offset as i32, count as i32).await {
        Ok(t) => t,
        Err(e) => return vk_error(e),
    };
    for t in &mut tracks {
        t.cached = s.cache.contains(&t.key);
    }
    let playlists = match client.get_playlists(session.user_id, 0, 50).await {
        Ok(p) => p,
        Err(e) => return vk_error(e),
    };
    let mut recs = client.get_recommendations(0, 10).await.unwrap_or_default();
    for t in &mut recs {
        t.cached = s.cache.contains(&t.key);
    }
    let total_playlists = playlists.len();
    (
        StatusCode::OK,
        Json(json!({
            "tracks": tracks,
            "playlists": playlists,
            "recommendations": recs,
            "totalTracks": total,
            "totalPlaylists": total_playlists,
            "counts": {
                "tracks": total,
                "playlists": total_playlists,
                "cached": s.cache.count(),
            }
        })),
    )
        .into_response()
}

fn split_playlist_key(key: &str, fallback_owner: i64) -> (i64, i64, Option<String>) {
    let parts: Vec<&str> = key.splitn(3, '_').collect();
    if parts.len() >= 2 {
        if let (Ok(owner), Ok(pid)) = (parts[0].parse::<i64>(), parts[1].parse::<i64>()) {
            let access = parts
                .get(2)
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string());
            return (owner, pid, access);
        }
    }
    (fallback_owner, key.parse::<i64>().unwrap_or(0), None)
}

fn split_key(key: &str, fallback_owner: i64) -> (i64, i64) {
    if let Some(rest) = key.strip_prefix("demo_") {
        return (DEMO_OWNER_ID, rest.parse::<i64>().unwrap_or(0));
    }
    let parts: Vec<&str> = key.split('_').collect();
    if parts.len() == 2 {
        if let (Ok(owner), Ok(id)) = (parts[0].parse::<i64>(), parts[1].parse::<i64>()) {
            return (owner, id);
        }
    }
    (fallback_owner, key.parse::<i64>().unwrap_or(0))
}

async fn get_playlist(Path(id): Path<String>, State(s): State<Arc<AppState>>) -> Response {
    let Some(session) = s.session() else {
        return unauthorized("Сначала войдите в аккаунт.");
    };
    if session.is_demo {
        let found = s
            .demo_playlists
            .lock()
            .ok()
            .and_then(|g| g.iter().find(|p| p.key == id || p.id.to_string() == id).cloned());
        return match found {
            Some(p) => (StatusCode::OK, Json(p)).into_response(),
            None => not_found("Плейлист не найден."),
        };
    }

    let (owner_id, playlist_id, access_key) = split_playlist_key(&id, session.user_id);
    match s
        .vk_client(&session)
        .get_playlist(owner_id, playlist_id, access_key.as_deref())
        .await
    {
        Ok(mut pl) => {
            for t in &mut pl.tracks {
                t.cached = s.cache.contains(&t.key);
            }
            (StatusCode::OK, Json(pl)).into_response()
        }
        Err(e) => vk_error(e),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AddTracksReq {
    track_ids: Option<Vec<String>>,
}

async fn add_playlist_tracks(
    Path(id): Path<String>,
    State(s): State<Arc<AppState>>,
    Json(body): Json<AddTracksReq>,
) -> Response {
    let Some(session) = s.session() else {
        return unauthorized("Сначала войдите в аккаунт.");
    };
    let keys: Vec<String> = body
        .track_ids
        .unwrap_or_default()
        .into_iter()
        .filter(|k| !k.trim().is_empty())
        .collect();

    if session.is_demo {
        let mut guard = match s.demo_playlists.lock() {
            Ok(g) => g,
            Err(_) => return not_found("Плейлист не найден."),
        };
        let Some(pl) = guard.iter_mut().find(|p| p.key == id || p.id.to_string() == id) else {
            return not_found("Плейлист не найден.");
        };
        for key in keys {
            if let Some(track) = find_demo_track(&key) {
                if pl.tracks.iter().all(|t| t.key != track.key) {
                    pl.tracks.push(track);
                }
            }
        }
        pl.count = pl.tracks.len() as i32;
        return (StatusCode::OK, Json(pl.clone())).into_response();
    }

    let (owner_id, playlist_id, access_key) = split_playlist_key(&id, session.user_id);
    let client = s.vk_client(&session);
    for key in keys {
        let (track_owner, track_id) = split_key(&key, session.user_id);
        if let Err(e) = client.add_audio(track_id, track_owner).await {
            return vk_error(e);
        }
    }
    match client.get_playlist(owner_id, playlist_id, access_key.as_deref()).await {
        Ok(pl) => (StatusCode::OK, Json(pl)).into_response(),
        Err(e) => vk_error(e),
    }
}

async fn remove_playlist_track(
    Path((id, track_id)): Path<(String, String)>,
    State(s): State<Arc<AppState>>,
) -> Response {
    let Some(session) = s.session() else {
        return unauthorized("Сначала войдите в аккаунт.");
    };
    if session.is_demo {
        let mut guard = match s.demo_playlists.lock() {
            Ok(g) => g,
            Err(_) => return not_found("Плейлист не найден."),
        };
        let Some(pl) = guard.iter_mut().find(|p| p.key == id || p.id.to_string() == id) else {
            return not_found("Плейлист не найден.");
        };
        pl.tracks
            .retain(|t| t.key != track_id && t.id.to_string() != track_id);
        pl.count = pl.tracks.len() as i32;
        return (StatusCode::OK, Json(pl.clone())).into_response();
    }

    let (owner_id, audio_id) = split_key(&track_id, session.user_id);
    let client = s.vk_client(&session);
    if let Err(e) = client.delete_audio(audio_id, owner_id).await {
        return vk_error(e);
    }
    let (pl_owner, pl_id, access_key) = split_playlist_key(&id, session.user_id);
    match client.get_playlist(pl_owner, pl_id, access_key.as_deref()).await {
        Ok(pl) => (StatusCode::OK, Json(pl)).into_response(),
        Err(e) => vk_error(e),
    }
}

#[derive(Deserialize)]
struct SearchQuery {
    q: Option<String>,
    offset: Option<i64>,
    count: Option<i64>,
}

async fn search(State(s): State<Arc<AppState>>, Query(q): Query<SearchQuery>) -> Response {
    let Some(session) = s.session() else {
        return unauthorized("Сначала войдите в аккаунт.");
    };
    let query = q.q.unwrap_or_default().trim().to_string();
    let skip = q.offset.unwrap_or(0).max(0) as usize;
    let take = q.count.unwrap_or(50).clamp(1, 200) as usize;

    if session.is_demo {
        let ql = query.to_lowercase();
        let all: Vec<Track> = demo_tracks()
            .into_iter()
            .filter(|t| {
                ql.is_empty()
                    || t.title.to_lowercase().contains(&ql)
                    || t.artist.to_lowercase().contains(&ql)
                    || t.genre
                        .as_deref()
                        .unwrap_or("")
                        .to_lowercase()
                        .contains(&ql)
            })
            .collect();
        let total = all.len();
        let tracks: Vec<Track> = all.into_iter().skip(skip).take(take).collect();
        return (
            StatusCode::OK,
            Json(json!({ "tracks": tracks, "total": total, "query": query })),
        )
            .into_response();
    }

    if query.is_empty() {
        return (
            StatusCode::OK,
            Json(json!({ "tracks": Vec::<Track>::new(), "total": 0, "query": query })),
        )
            .into_response();
    }

    match s.vk_client(&session).search(&query, skip as i32, take as i32).await {
        Ok(mut tracks) => {
            for t in &mut tracks {
                t.cached = s.cache.contains(&t.key);
            }
            let total = tracks.len();
            (
                StatusCode::OK,
                Json(json!({ "tracks": tracks, "total": total, "query": query })),
            )
                .into_response()
        }
        Err(e) => vk_error(e),
    }
}

#[derive(Deserialize)]
struct MixQuery {
    count: Option<usize>,
    novelty: Option<f64>,
    seed: Option<i32>,
    source: Option<String>,
}

async fn load_candidates(s: &AppState, session: &AuthSession) -> Result<Vec<Track>, VkApiError> {
    if session.is_demo {
        return Ok(demo_tracks());
    }
    let client = s.vk_client(session);
    let mut library = client.get_audio(session.user_id, 0, 200).await?;
    if let Ok(recs) = client.get_recommendations(0, 50).await {
        for rec in recs {
            if library.iter().all(|t| t.key != rec.key) {
                library.push(rec);
            }
        }
    }
    Ok(library)
}

async fn mix_queue(
    Extension(CurrentUser(user)): Extension<CurrentUser>,
    State(s): State<Arc<AppState>>,
    Query(q): Query<MixQuery>,
) -> Response {
    let mode = match q.source.as_deref().unwrap_or("mixed").trim().to_lowercase().as_str() {
        "likes" => "likes",
        "vk" => "vk",
        _ => "mixed",
    };

    let mut candidates = match s.session() {
        None => demo_tracks(),
        Some(sess) => match load_candidates(&s, &sess).await {
            Ok(c) => c,
            Err(e) => return vk_error(e),
        },
    };
    for t in &mut candidates {
        t.cached = s.cache.contains(&t.key);
    }

    let seed = q.seed.unwrap_or_else(|| rand::thread_rng().gen_range(1..i32::MAX));
    let novelty = q.novelty.unwrap_or(s.settings.current().novelty).clamp(0.0, 1.0);
    let count = q.count.unwrap_or(40).clamp(1, 100);

    let stats = s.history.build_stats();
    let mut liked: HashSet<String> = HashSet::new();
    if mode != "vk" {
        for (k, st) in &stats {
            if st.likes > 0 {
                liked.insert(k.clone());
            }
        }
        if let Some(u) = &user {
            for k in s.accounts.get_likes(u.id) {
                liked.insert(k);
            }
        }
    }

    if mode == "likes" && !liked.is_empty() {
        let liked_tracks: Vec<&Track> = candidates.iter().filter(|t| liked.contains(&t.key)).collect();
        let liked_artists: HashSet<String> = liked_tracks
            .iter()
            .map(|t| t.artist.trim().to_lowercase())
            .filter(|a| !a.is_empty())
            .collect();
        let liked_genres: HashSet<String> = liked_tracks
            .iter()
            .filter_map(|t| t.genre.as_deref())
            .map(|g| g.trim().to_lowercase())
            .filter(|g| !g.is_empty())
            .collect();

        let focused: Vec<Track> = candidates
            .iter()
            .filter(|t| {
                liked.contains(&t.key)
                    || liked_artists.contains(&t.artist.trim().to_lowercase())
                    || t.genre
                        .as_deref()
                        .map(|g| liked_genres.contains(&g.trim().to_lowercase()))
                        .unwrap_or(false)
            })
            .cloned()
            .collect();
        if !focused.is_empty() {
            candidates = focused;
        }
    }

    let options = MixOptions {
        count,
        novelty,
        seed,
        liked_keys: liked.into_iter().collect(),
    };
    let events = s.history.events();
    let queue = MixEngine::build_queue(&candidates, &events, &options);

    (
        StatusCode::OK,
        Json(json!({
            "queue": queue,
            "seed": options.seed,
            "novelty": options.novelty,
            "candidates": candidates.len(),
            "source": mode,
        })),
    )
        .into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PlaybackReq {
    track_id: Option<String>,
    #[serde(rename = "type")]
    event_type: Option<String>,
    position: Option<f64>,
}

async fn playback_event(State(s): State<Arc<AppState>>, Json(body): Json<PlaybackReq>) -> Response {
    let track_id = body.track_id.unwrap_or_default();
    if track_id.trim().is_empty() {
        return bad("Не указан трек.");
    }
    let event_type = match body
        .event_type
        .unwrap_or_default()
        .trim()
        .to_lowercase()
        .as_str()
    {
        "play" => PlaybackEventType::Play,
        "pause" => PlaybackEventType::Pause,
        "complete" => PlaybackEventType::Complete,
        "skip" => PlaybackEventType::Skip,
        "like" => PlaybackEventType::Like,
        "unlike" | "dislike" => PlaybackEventType::Unlike,
        _ => return bad("Неизвестный тип события."),
    };

    s.history.add(PlaybackEvent {
        track_key: track_id,
        event_type,
        position_sec: body.position.unwrap_or(0.0).max(0.0),
        at_utc: Utc::now(),
    });
    (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
}

async fn history(State(s): State<Arc<AppState>>) -> Response {
    let mut events = s.history.events();
    if events.len() > 100 {
        events = events.split_off(events.len() - 100);
    }
    events.reverse();
    (StatusCode::OK, Json(json!({ "events": events }))).into_response()
}

fn serve_bytes_with_range(bytes: Vec<u8>, content_type: &str, headers: &HeaderMap) -> Response {
    let total = bytes.len();
    if total == 0 {
        return StatusCode::NOT_FOUND.into_response();
    }
    if let Some(range_val) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
        if let Some(spec) = range_val.strip_prefix("bytes=") {
            let mut parts = spec.splitn(2, '-');
            let start_s = parts.next().unwrap_or("").trim();
            let end_s = parts.next().unwrap_or("").trim();
            let (start, end) = if start_s.is_empty() {
                let suffix: usize = end_s.parse().unwrap_or(0);
                (total.saturating_sub(suffix), total - 1)
            } else {
                let st: usize = start_s.parse().unwrap_or(0);
                let en: usize = if end_s.is_empty() {
                    total - 1
                } else {
                    end_s.parse().unwrap_or(total - 1).min(total - 1)
                };
                (st, en)
            };
            if start < total && start <= end {
                let slice = bytes[start..=end].to_vec();
                let len = slice.len();
                return Response::builder()
                    .status(StatusCode::PARTIAL_CONTENT)
                    .header(header::CONTENT_TYPE, content_type)
                    .header(header::ACCEPT_RANGES, "bytes")
                    .header(header::CONTENT_LENGTH, len.to_string())
                    .header(
                        header::CONTENT_RANGE,
                        format!("bytes {start}-{end}/{total}"),
                    )
                    .body(Body::from(slice))
                    .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
            } else {
                return Response::builder()
                    .status(StatusCode::RANGE_NOT_SATISFIABLE)
                    .header(header::CONTENT_RANGE, format!("bytes */{total}"))
                    .body(Body::empty())
                    .unwrap_or_else(|_| StatusCode::RANGE_NOT_SATISFIABLE.into_response());
            }
        }
    }

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, total.to_string())
        .body(Body::from(bytes))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn ensure_cached(s: &AppState, track: &Track) -> Result<Option<std::path::PathBuf>, String> {
    if let Some(p) = s.cache.get_path(&track.key) {
        return Ok(Some(p));
    }
    let Some(url) = track.url.as_deref().filter(|u| !u.trim().is_empty()) else {
        return Ok(None);
    };
    let resp = s
        .http
        .get(url)
        .header("User-Agent", VK_USER_AGENT)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    let bytes = resp.bytes().await.map_err(|e| e.to_string())?;
    let entry = s
        .cache
        .put(&track.key, &bytes, "mp3")
        .map_err(|e| e.to_string())?;
    Ok(Some(s.paths.cache.join(entry.file_name)))
}

async fn stream_audio(
    Path(key): Path<String>,
    headers: HeaderMap,
    State(s): State<Arc<AppState>>,
) -> Response {
    let Some(session) = s.session() else {
        return unauthorized("Сначала войдите в аккаунт.");
    };

    if key.starts_with("demo_") {
        if find_demo_track(&key).is_none() {
            return not_found("Демо-трек не найден.");
        }
        return serve_bytes_with_range(demo_wav_for(&key), "audio/wav", &headers);
    }

    if let Some(path) = s.cache.get_path(&key) {
        if let Ok(bytes) = std::fs::read(&path) {
            return serve_bytes_with_range(bytes, "audio/mpeg", &headers);
        }
    }

    match s.vk_client(&session).get_by_id(&key).await {
        Ok(Some(track)) => {
            if track.url.as_deref().unwrap_or("").trim().is_empty() {
                return not_found("Трек недоступен.");
            }
            match ensure_cached(&s, &track).await {
                Ok(Some(path)) => match std::fs::read(&path) {
                    Ok(bytes) => serve_bytes_with_range(bytes, "audio/mpeg", &headers),
                    Err(_) => not_found("Не удалось прочитать аудио."),
                },
                Ok(None) => not_found("Не удалось получить аудио."),
                Err(_) => bad("VK не отдал аудиофайл. Возможно, ссылка устарела — обновите библиотеку."),
            }
        }
        Ok(None) => not_found("Трек недоступен."),
        Err(e) => vk_error(e),
    }
}

async fn get_cache(State(s): State<Arc<AppState>>) -> Response {
    (
        StatusCode::OK,
        Json(json!({
            "items": s.cache.items(),
            "count": s.cache.count(),
            "sizeBytes": s.cache.size_bytes(),
            "limitBytes": s.cache.limit_bytes(),
        })),
    )
        .into_response()
}

async fn cache_track(Path(key): Path<String>, State(s): State<Arc<AppState>>) -> Response {
    let Some(session) = s.session() else {
        return unauthorized("Сначала войдите в аккаунт.");
    };
    if !s.cache.contains(&key) {
        if key.starts_with("demo_") {
            let bytes = demo_wav_for(&key);
            if let Err(e) = s.cache.put(&key, &bytes, "wav") {
                return bad(e.to_string());
            }
        } else {
            match s.vk_client(&session).get_by_id(&key).await {
                Ok(Some(track)) => match ensure_cached(&s, &track).await {
                    Ok(Some(_)) => {}
                    Ok(None) => return bad("Не удалось скачать трек."),
                    Err(e) => return bad(e),
                },
                Ok(None) => return not_found("Трек не найден."),
                Err(e) => return vk_error(e),
            }
        }
    }
    let size = s
        .cache
        .items()
        .into_iter()
        .find(|i| i.key == key)
        .map(|i| i.size_bytes)
        .unwrap_or(0);
    (
        StatusCode::OK,
        Json(json!({ "cached": true, "key": key, "sizeBytes": size })),
    )
        .into_response()
}

async fn remove_cache(Path(key): Path<String>, State(s): State<Arc<AppState>>) -> Response {
    s.cache.remove(&key);
    (
        StatusCode::OK,
        Json(json!({ "cached": false, "key": key, "sizeBytes": s.cache.size_bytes() })),
    )
        .into_response()
}

async fn get_settings(State(s): State<Arc<AppState>>) -> Response {
    (StatusCode::OK, Json(s.settings.current())).into_response()
}

async fn put_settings(State(s): State<Arc<AppState>>, Json(patch): Json<Value>) -> Response {
    let current = s.settings.current();
    let mut base = serde_json::to_value(&current).unwrap_or(json!({}));
    if let (Some(base_obj), Some(patch_obj)) = (base.as_object_mut(), patch.as_object()) {
        for (k, v) in patch_obj {
            base_obj.insert(k.clone(), v.clone());
        }
    }
    let merged: AppSettings = serde_json::from_value(base).unwrap_or(current).normalize();
    let saved = s.apply_settings(merged);
    (StatusCode::OK, Json(saved)).into_response()
}

async fn get_layout(Path(name): Path<String>, State(s): State<Arc<AppState>>) -> Response {
    match s.layouts.load(&name) {
        Some(json_str) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(json_str))
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response()),
        None => not_found("Раскладка не найдена."),
    }
}

async fn put_layout(
    Path(name): Path<String>,
    State(s): State<Arc<AppState>>,
    body: String,
) -> Response {
    if body.trim().is_empty() {
        return bad("Пустая раскладка.");
    }
    if serde_json::from_str::<Value>(&body).is_err() {
        return bad("Раскладка должна быть валидным JSON.");
    }
    s.layouts.save(&name, body);
    (StatusCode::OK, Json(json!({ "saved": true, "name": name }))).into_response()
}

async fn get_fonts() -> Response {
    let fonts = [
        "Candara",
        "Segoe UI Variable Display",
        "Segoe UI",
        "Segoe UI Semibold",
        "Arial",
        "Georgia",
        "Tahoma",
        "Verdana",
        "Times New Roman",
        "Consolas",
        "Cascadia Code",
        "Cascadia Mono",
        "Calibri",
        "Cambria",
        "Trebuchet MS",
        "Comic Sans MS",
        "Impact",
        "Bahnschrift",
        "Bahnschrift Light",
        "Bahnschrift SemiBold",
    ];
    (StatusCode::OK, Json(json!({ "fonts": fonts }))).into_response()
}

#[derive(Deserialize)]
struct CoverQuery {
    artist: Option<String>,
    title: Option<String>,
    url: Option<String>,
}

async fn get_cover(State(s): State<Arc<AppState>>, Query(q): Query<CoverQuery>) -> Response {
    let artist = q.artist.as_deref().unwrap_or("");
    let title = q.title.as_deref().unwrap_or("");
    let url = q.url.as_deref().unwrap_or("");
    if artist.trim().is_empty() && title.trim().is_empty() && url.trim().is_empty() {
        return bad("Укажите artist/title или url обложки.");
    }
    match s.covers.get_cover(Some(artist), Some(title), Some(url)).await {
        Some(art) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, art.content_type)
            .header(header::CACHE_CONTROL, "public, max-age=604800")
            .body(Body::from(art.bytes))
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response()),
        None => not_found("Обложка не найдена."),
    }
}

fn background_content_type(ext: &str) -> &'static str {
    match ext.to_lowercase().as_str() {
        ".gif" => "image/gif",
        ".png" => "image/png",
        ".jpg" | ".jpeg" => "image/jpeg",
        ".webp" => "image/webp",
        ".mp4" => "video/mp4",
        ".webm" => "video/webm",
        _ => "application/octet-stream",
    }
}

fn cleanup_backgrounds(root: &StdPath) {
    if let Ok(entries) = std::fs::read_dir(root) {
        for entry in entries.flatten() {
            if let Some(name) = entry.file_name().to_str() {
                if name.starts_with("background-") {
                    let _ = std::fs::remove_file(entry.path());
                }
            }
        }
    }
}

async fn get_background(headers: HeaderMap, State(s): State<Arc<AppState>>) -> Response {
    let settings = s.settings.current();
    let Some(file_name) = settings.background_file_name.as_deref().filter(|f| !f.trim().is_empty()) else {
        return not_found("Фон не установлен.");
    };
    let Some(safe_name) = StdPath::new(file_name).file_name().and_then(|n| n.to_str()) else {
        return not_found("Файл фона не найден.");
    };
    let full_path = s.paths.root.join(safe_name);
    let Ok(bytes) = std::fs::read(&full_path) else {
        return not_found("Файл фона не найден.");
    };
    let ext = StdPath::new(safe_name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| format!(".{e}"))
        .unwrap_or_default();
    let mut res = serve_bytes_with_range(bytes, background_content_type(&ext), &headers);
    res.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=86400"),
    );
    res
}

async fn upload_background(State(s): State<Arc<AppState>>, mut multipart: Multipart) -> Response {
    let mut file_name_in: Option<String> = None;
    let mut data: Vec<u8> = Vec::new();

    while let Ok(Some(field)) = multipart.next_field().await {
        let is_file = field.name() == Some("file") || field.file_name().is_some();
        if is_file {
            file_name_in = field.file_name().map(|s| s.to_string());
            match field.bytes().await {
                Ok(b) => data = b.to_vec(),
                Err(_) => return bad("Не удалось прочитать файл."),
            }
            break;
        }
    }

    if data.is_empty() {
        return bad("Файл не выбран или пуст.");
    }
    if data.len() > 50 * 1024 * 1024 {
        return bad("Размер файла фона не должен превышать 50 МБ.");
    }

    let ext = file_name_in
        .as_deref()
        .and_then(|n| StdPath::new(n).extension().and_then(|e| e.to_str()))
        .map(|e| format!(".{}", e.to_lowercase()))
        .unwrap_or_default();

    let kind = match ext.as_str() {
        ".gif" | ".png" | ".jpg" | ".jpeg" | ".webp" => "image",
        ".mp4" | ".webm" => "video",
        _ => return bad("Поддерживаются только GIF, PNG, JPG, WebP, MP4 и WebM."),
    };

    cleanup_backgrounds(&s.paths.root);
    let _ = std::fs::create_dir_all(&s.paths.root);
    let file_name = format!("background-{}{}", Utc::now().timestamp_millis(), ext);
    let dest = s.paths.root.join(&file_name);
    if std::fs::write(&dest, &data).is_err() {
        return bad("Не удалось сохранить файл фона.");
    }

    let mut updated = s.settings.current();
    updated.background_file_name = Some(file_name);
    updated.background_kind = kind.to_string();
    let saved = s.apply_settings(updated);
    (StatusCode::OK, Json(saved)).into_response()
}

async fn delete_background(State(s): State<Arc<AppState>>) -> Response {
    cleanup_backgrounds(&s.paths.root);
    let mut updated = s.settings.current();
    updated.background_file_name = None;
    updated.background_kind = "none".to_string();
    let saved = s.apply_settings(updated);
    (StatusCode::OK, Json(saved)).into_response()
}

// Keep Playlist import used by tests/handlers
#[allow(dead_code)]
fn _playlist_marker(_: Playlist) {}
