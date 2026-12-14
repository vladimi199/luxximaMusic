use crate::state::{extract_cookie, AppState, USER_COOKIE};
use axum::{
    extract::{Extension, Path, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use luxxima_core::{create_demo_session, AppUser, PlaybackEventType};
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::Arc;

#[derive(Clone)]
pub struct CurrentUser(pub Option<AppUser>);

pub fn routes() -> Router<Arc<AppState>> {
    Router::new()
        .route("/api/app/me", get(app_me))
        .route("/api/app/profile", get(app_profile))
        .route("/api/app/register", post(app_register))
        .route("/api/app/login", post(app_login))
        .route("/api/app/demo", post(app_demo))
        .route("/api/app/logout", post(app_logout))
        .route("/api/app/likes", get(app_likes))
        .route("/api/app/likes/{key}", post(app_toggle_like))
        .route("/api/app/playlists", get(app_playlists).post(app_create_playlist))
        .route("/api/app/playlists/{id}/tracks", post(app_add_playlist_track))
        .route("/api/catalog/home", get(catalog_home))
        .route("/api/catalog/search", get(catalog_search))
        .route("/api/catalog/albums/{id}", get(catalog_album))
}

fn bad(msg: impl Into<String>) -> Response {
    (
        StatusCode::BAD_REQUEST,
        Json(json!({ "error": { "code": "bad_request", "message": msg.into() } })),
    )
        .into_response()
}

fn unauthorized() -> Response {
    (
        StatusCode::UNAUTHORIZED,
        Json(json!({ "error": { "code": "unauthorized", "message": "Сначала войдите в аккаунт приложения." } })),
    )
        .into_response()
}

fn with_user_cookie(token: &str, body: Value) -> Response {
    let mut res = (StatusCode::OK, Json(body)).into_response();
    let cookie = format!(
        "{USER_COOKIE}={token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000"
    );
    if let Ok(val) = HeaderValue::from_str(&cookie) {
        res.headers_mut().append(header::SET_COOKIE, val);
    }
    res
}

async fn app_me(
    Extension(CurrentUser(user)): Extension<CurrentUser>,
    State(s): State<Arc<AppState>>,
) -> Response {
    let vk_linked = user
        .as_ref()
        .and_then(|u| s.accounts.get_linked_vk_user_id(u.id))
        .is_some();
    (
        StatusCode::OK,
        Json(json!({
            "authenticated": user.is_some(),
            "user": user,
            "vk": s.auth_info(),
            "vkLinked": vk_linked,
        })),
    )
        .into_response()
}

async fn app_profile(
    Extension(CurrentUser(user)): Extension<CurrentUser>,
    State(s): State<Arc<AppState>>,
) -> Response {
    let Some(user) = user else {
        return unauthorized();
    };
    let likes = s.accounts.get_likes(user.id);
    let playlists = s.accounts.get_playlists(user.id);
    let events = s.history.events();
    let plays_count = events.iter().filter(|e| e.event_type == PlaybackEventType::Play).count();
    let completed_count = events.iter().filter(|e| e.event_type == PlaybackEventType::Complete).count();
    let skips_count = events.iter().filter(|e| e.event_type == PlaybackEventType::Skip).count();

    let is_demo = user.email.eq_ignore_ascii_case("demo@vk.local");
    let vk_linked = s.accounts.get_linked_vk_user_id(user.id).is_some();

    (
        StatusCode::OK,
        Json(json!({
            "user": user,
            "isDemo": is_demo,
            "vkLinked": vk_linked,
            "vk": s.auth_info(),
            "stats": {
                "likesCount": likes.len(),
                "playlistsCount": playlists.len(),
                "cachedCount": s.cache.count(),
                "cachedBytes": s.cache.size_bytes(),
                "playsCount": plays_count,
                "completedCount": completed_count,
                "skipsCount": skips_count,
            }
        })),
    )
        .into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RegisterReq {
    email: Option<String>,
    password: Option<String>,
    display_name: Option<String>,
}

async fn app_register(State(s): State<Arc<AppState>>, Json(body): Json<RegisterReq>) -> Response {
    let email = body.email.unwrap_or_default();
    let password = body.password.unwrap_or_default();
    match s.accounts.register(&email, &password, body.display_name.as_deref()) {
        Ok(user) => match s.accounts.create_session(&user) {
            Ok(session) => with_user_cookie(
                &session.token,
                json!({ "authenticated": true, "user": user, "vk": s.auth_info() }),
            ),
            Err(e) => bad(e.to_string()),
        },
        Err(e) => bad(e.to_string()),
    }
}

#[derive(Deserialize)]
struct LoginReq {
    email: Option<String>,
    password: Option<String>,
}

async fn app_login(State(s): State<Arc<AppState>>, Json(body): Json<LoginReq>) -> Response {
    let email = body.email.unwrap_or_default();
    let password = body.password.unwrap_or_default();
    match s.accounts.login(&email, &password) {
        Ok(Some(user)) => match s.accounts.create_session(&user) {
            Ok(session) => with_user_cookie(
                &session.token,
                json!({ "authenticated": true, "user": user, "vk": s.auth_info() }),
            ),
            Err(e) => bad(e.to_string()),
        },
        Ok(None) => bad("Неверный e-mail или пароль."),
        Err(e) => bad(e.to_string()),
    }
}

async fn app_demo(State(s): State<Arc<AppState>>) -> Response {
    let user = match s.accounts.ensure_demo_user() {
        Ok(u) => u,
        Err(e) => return bad(e.to_string()),
    };
    let session = match s.accounts.create_session(&user) {
        Ok(sess) => sess,
        Err(e) => return bad(e.to_string()),
    };
    if !s.signed_in() {
        s.set_session(create_demo_session());
    }
    if let Some(vk) = s.session() {
        s.accounts.link_vk(user.id, vk.user_id, Some(&vk.user.full_name));
    }
    with_user_cookie(
        &session.token,
        json!({ "authenticated": true, "user": user, "vk": s.auth_info() }),
    )
}

async fn app_logout(headers: HeaderMap, State(s): State<Arc<AppState>>) -> Response {
    if let Some(tok) = extract_cookie(&headers, USER_COOKIE) {
        s.accounts.revoke_session(Some(&tok));
    }
    s.logout();
    let mut res = (StatusCode::OK, Json(json!({ "authenticated": false }))).into_response();
    let expired = format!("{USER_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
    if let Ok(val) = HeaderValue::from_str(&expired) {
        res.headers_mut().append(header::SET_COOKIE, val);
    }
    res
}

async fn app_likes(
    Extension(CurrentUser(user)): Extension<CurrentUser>,
    State(s): State<Arc<AppState>>,
) -> Response {
    let Some(user) = user else {
        return unauthorized();
    };
    (StatusCode::OK, Json(json!({ "keys": s.accounts.get_likes(user.id) }))).into_response()
}

async fn app_toggle_like(
    Path(key): Path<String>,
    Extension(CurrentUser(user)): Extension<CurrentUser>,
    State(s): State<Arc<AppState>>,
) -> Response {
    let Some(user) = user else {
        return unauthorized();
    };
    match s.accounts.toggle_like(user.id, &key) {
        Ok(liked) => (StatusCode::OK, Json(json!({ "liked": liked, "key": key }))).into_response(),
        Err(e) => bad(e.to_string()),
    }
}

async fn app_playlists(
    Extension(CurrentUser(user)): Extension<CurrentUser>,
    State(s): State<Arc<AppState>>,
) -> Response {
    let Some(user) = user else {
        return unauthorized();
    };
    let playlists: Vec<Value> = s
        .accounts
        .get_playlists(user.id)
        .into_iter()
        .map(|p| {
            json!({
                "id": p.id,
                "key": format!("local_{}", p.id),
                "title": p.title,
                "count": p.track_keys.len(),
                "tracks": p.track_keys,
            })
        })
        .collect();
    (StatusCode::OK, Json(json!({ "playlists": playlists }))).into_response()
}

#[derive(Deserialize)]
struct CreatePlaylistReq {
    title: Option<String>,
}

async fn app_create_playlist(
    Extension(CurrentUser(user)): Extension<CurrentUser>,
    State(s): State<Arc<AppState>>,
    Json(body): Json<CreatePlaylistReq>,
) -> Response {
    let Some(user) = user else {
        return unauthorized();
    };
    match s.accounts.create_playlist(user.id, body.title.as_deref().unwrap_or("")) {
        Ok(p) => (
            StatusCode::OK,
            Json(json!({
                "id": p.id,
                "key": format!("local_{}", p.id),
                "title": p.title,
                "count": 0,
            })),
        )
            .into_response(),
        Err(e) => bad(e.to_string()),
    }
}

#[derive(Deserialize)]
struct AddTrackReq {
    key: Option<String>,
}

async fn app_add_playlist_track(
    Path(id): Path<i64>,
    Extension(CurrentUser(user)): Extension<CurrentUser>,
    State(s): State<Arc<AppState>>,
    Json(body): Json<AddTrackReq>,
) -> Response {
    let Some(user) = user else {
        return unauthorized();
    };
    let key = body.key.unwrap_or_default();
    if key.trim().is_empty() {
        return bad("Не указан трек.");
    }
    let _ = s.accounts.add_track_to_playlist(user.id, id, key.trim());
    (StatusCode::OK, Json(json!({ "ok": true, "id": id, "key": key.trim() }))).into_response()
}

#[derive(Deserialize)]
struct CatalogQuery {
    q: Option<String>,
    #[allow(dead_code)]
    limit: Option<usize>,
}

async fn catalog_home(
    Extension(CurrentUser(user)): Extension<CurrentUser>,
    State(s): State<Arc<AppState>>,
) -> Response {
    let likes = user.map(|u| s.accounts.get_likes(u.id)).unwrap_or_default();
    (
        StatusCode::OK,
        Json(json!({
            "albums": [],
            "tracks": luxxima_core::demo_tracks(),
            "likes": likes,
            "source": "local-catalog"
        })),
    )
        .into_response()
}

async fn catalog_search(Query(q): Query<CatalogQuery>) -> Response {
    (
        StatusCode::OK,
        Json(json!({
            "albums": [],
            "tracks": [],
            "query": q.q.unwrap_or_default(),
        })),
    )
        .into_response()
}

async fn catalog_album(Path(id): Path<String>) -> Response {
    (
        StatusCode::NOT_FOUND,
        Json(json!({ "error": { "code": "not_found", "message": format!("Альбом {id} не найден.") } })),
    )
        .into_response()
}
