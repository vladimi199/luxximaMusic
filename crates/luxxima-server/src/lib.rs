pub mod accounts_api;
pub mod api;
pub mod state;

use crate::accounts_api::CurrentUser;
use crate::state::{extract_cookie, AppState, SESSION_COOKIE, USER_COOKIE};
use axum::{
    body::Body,
    extract::{Query, Request, State},
    http::{header, HeaderValue, StatusCode},
    middleware::{self, Next},
    response::{Html, IntoResponse, Response},
    routing::get,
    Json, Router,
};
use serde::Deserialize;
use serde_json::json;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::net::TcpListener;
use tower_http::services::ServeDir;

pub fn build_router(state: Arc<AppState>) -> Router {
    let static_dir = state.web_root.clone();
    let app = Router::new()
        .route("/", get(index_handler))
        .merge(api::routes())
        .merge(accounts_api::routes())
        .fallback_service(
            ServeDir::new(&static_dir).fallback(get(spa_fallback).with_state(state.clone())),
        )
        .layer(middleware::from_fn_with_state(
            state.clone(),
            auth_middleware,
        ))
        .with_state(state);

    app
}

async fn auth_middleware(
    State(state): State<Arc<AppState>>,
    mut req: Request,
    next: Next,
) -> Response {
    let path = req.uri().path();
    if path.starts_with("/api") && path != "/api/health" {
        let header_tok = req
            .headers()
            .get("X-VKM-Token")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string());
        let cookie_tok = extract_cookie(req.headers(), SESSION_COOKIE);
        let provided = header_tok.or(cookie_tok);
        if provided.as_deref() != Some(state.app_token.as_str()) {
            return (
                StatusCode::UNAUTHORIZED,
                Json(json!({
                    "error": {
                        "code": "unauthorized",
                        "message": "Локальная сессия не подтверждена."
                    }
                })),
            )
                .into_response();
        }
    }

    let user_token = extract_cookie(req.headers(), USER_COOKIE);
    let user = state.accounts.resolve_session(user_token.as_deref());
    req.extensions_mut().insert(CurrentUser(user));

    next.run(req).await
}

#[derive(Deserialize)]
struct IndexQuery {
    k: Option<String>,
}

async fn index_handler(
    State(state): State<Arc<AppState>>,
    Query(q): Query<IndexQuery>,
) -> Response {
    let mut res = serve_index(&state.web_root);
    if q.k.as_deref() == Some(state.app_token.as_str()) {
        let cookie = format!(
            "{SESSION_COOKIE}={}; HttpOnly; SameSite=Lax; Path=/",
            state.app_token
        );
        if let Ok(val) = HeaderValue::from_str(&cookie) {
            res.headers_mut().append(header::SET_COOKIE, val);
        }
    }
    res
}

async fn spa_fallback(State(state): State<Arc<AppState>>, req: Request) -> Response {
    if req.uri().path().starts_with("/api") {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": { "code": "not_found", "message": "Метод не найден." } })),
        )
            .into_response();
    }
    serve_index(&state.web_root)
}

fn serve_index(web_root: &PathBuf) -> Response {
    let index = web_root.join("index.html");
    if let Ok(bytes) = std::fs::read(&index) {
        return Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
            .body(Body::from(bytes))
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    }
    Html(
        "<!doctype html><html lang=\"ru\"><meta charset=\"utf-8\"><title>luxxima</title>\
         <body style=\"background:#050608;color:#e5e7eb;font-family:Segoe UI\">\
         <p>luxxima: фронтенд не собран. Выполните <code>npm run build</code> в папке <code>web</code>.</p>\
         </body></html>",
    )
    .into_response()
}

pub fn resolve_web_root() -> PathBuf {
    if let Ok(env_dir) = std::env::var("LUXXIMA_WEB_ROOT") {
        let p = PathBuf::from(env_dir);
        if p.exists() {
            return p;
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let candidate = dir.join("wwwroot");
            if candidate.exists() {
                return candidate;
            }
        }
    }
    for rel in [
        "wwwroot",
        "web/dist",
        "src/VkMusic.Server/wwwroot",
        "../web/dist",
        "../src/VkMusic.Server/wwwroot",
    ] {
        let p = PathBuf::from(rel);
        if p.join("index.html").exists() {
            return p;
        }
    }
    PathBuf::from("wwwroot")
}

/// Bind and spawn the HTTP server on `bind_addr` (use `127.0.0.1:0` for ephemeral port).
/// Returns the actual bound `SocketAddr` and the `JoinHandle`.
pub async fn spawn_server(
    state: Arc<AppState>,
    bind_addr: &str,
) -> Result<(SocketAddr, tokio::task::JoinHandle<()>), String> {
    let listener = TcpListener::bind(bind_addr)
        .await
        .map_err(|e| format!("Failed to bind {bind_addr}: {e}"))?;
    let addr = listener
        .local_addr()
        .map_err(|e| format!("Failed to read local_addr: {e}"))?;
    let router = build_router(state);
    let handle = tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });
    Ok((addr, handle))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::Method;
    use http_body_util::BodyExt;
    use luxxima_core::DataPaths;
    use tower::ServiceExt;

    fn test_app() -> (Router, Arc<AppState>, PathBuf) {
        let dir = std::env::temp_dir().join(format!(
            "luxxima_srv_test_{}",
            rand::random::<u64>()
        ));
        let web_root = dir.join("wwwroot");
        let _ = std::fs::create_dir_all(&web_root);
        let _ = std::fs::write(web_root.join("index.html"), "<html>luxxima</html>");
        let state = AppState::new(dir.clone(), web_root, Some("test-secret-token-123456".into()))
            .expect("state");
        let router = build_router(state.clone());
        (router, state, dir)
    }

    async fn body_json(res: Response) -> serde_json::Value {
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        serde_json::from_slice(&bytes).unwrap()
    }

    #[tokio::test]
    async fn health_public_and_api_protected() {
        let (app, _state, dir) = test_app();

        let res = app
            .clone()
            .oneshot(Request::builder().uri("/api/health").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let v = body_json(res).await;
        assert_eq!(v["status"], "ok");

        let unauth = app
            .clone()
            .oneshot(Request::builder().uri("/api/settings").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(unauth.status(), StatusCode::UNAUTHORIZED);

        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn settings_partial_patch_and_opacity_clamp() {
        let (app, state, dir) = test_app();

        let req = Request::builder()
            .method(Method::PUT)
            .uri("/api/settings")
            .header("X-VKM-Token", &state.app_token)
            .header("Content-Type", "application/json")
            .body(Body::from(r#"{"windowOpacity": 0.05, "theme": "light"}"#))
            .unwrap();
        let res = app.clone().oneshot(req).await.unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let v = body_json(res).await;
        assert!((v["windowOpacity"].as_f64().unwrap() - 0.20).abs() < 1e-6);
        assert_eq!(v["theme"], "light");
        assert_eq!(v["accent"], "#ffffff");

        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn demo_library_stream_range_and_profile_mix() {
        let (app, state, dir) = test_app();

        // Start demo VK session
        let res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri("/api/auth/demo")
                    .header("X-VKM-Token", &state.app_token)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);

        // Stream with Range 206
        let res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/stream/demo_1")
                    .header("X-VKM-Token", &state.app_token)
                    .header("Range", "bytes=0-1023")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(
            res.headers().get(header::CONTENT_LENGTH).unwrap(),
            "1024"
        );

        // Register app user + toggle like + mix
        let res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri("/api/app/register")
                    .header("X-VKM-Token", &state.app_token)
                    .header("Content-Type", "application/json")
                    .body(Body::from(
                        r#"{"email":"rust@luxxima.local","password":"password123","displayName":"Rusty"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let set_cookie = res
            .headers()
            .get(header::SET_COOKIE)
            .unwrap()
            .to_str()
            .unwrap()
            .split(';')
            .next()
            .unwrap()
            .to_string();

        let like_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri("/api/app/likes/demo_1")
                    .header("X-VKM-Token", &state.app_token)
                    .header("Cookie", &set_cookie)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(like_res.status(), StatusCode::OK);
        assert_eq!(body_json(like_res).await["liked"], true);

        let mix_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/mix/queue?count=5&novelty=0.2&seed=42&source=likes")
                    .header("X-VKM-Token", &state.app_token)
                    .header("Cookie", &set_cookie)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(mix_res.status(), StatusCode::OK);
        let mv = body_json(mix_res).await;
        assert_eq!(mv["source"], "likes");
        assert!(!mv["queue"].as_array().unwrap().is_empty());

        let _ = DataPaths::new(dir.clone());
        let _ = std::fs::remove_dir_all(dir);
    }
}
