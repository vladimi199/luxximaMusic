use luxxima_core::DataPaths;
use luxxima_server::{build_router, resolve_web_root, state::AppState};
use std::path::PathBuf;
use tokio::net::TcpListener;

#[tokio::main]
async fn main() {
    let data_dir = std::env::var("VKMUSIC_DATA_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| DataPaths::resolve_root());
    let app_token = std::env::var("VKMUSIC_APP_TOKEN").ok();
    let web_root = resolve_web_root();

    let raw_url = std::env::var("LUXXIMA_URLS")
        .or_else(|_| std::env::var("ASPNETCORE_URLS"))
        .unwrap_or_else(|_| "http://127.0.0.1:5099".to_string());
    let bind_addr = raw_url
        .split(';')
        .next()
        .unwrap_or("http://127.0.0.1:5099")
        .trim()
        .trim_start_matches("http://")
        .trim_start_matches("https://")
        .trim_end_matches('/')
        .to_string();

    let state = AppState::new(data_dir, web_root.clone(), app_token)
        .expect("Failed to initialize luxxima-server state");
    let token = state.app_token.clone();

    let listener = TcpListener::bind(&bind_addr)
        .await
        .unwrap_or_else(|e| panic!("Failed to bind {bind_addr}: {e}"));
    let addr = listener.local_addr().expect("local_addr");
    println!(
        "luxxima-server listening on http://{addr}/?k={token} (wwwroot: {})",
        web_root.display()
    );

    let router = build_router(state);
    axum::serve(listener, router).await.expect("server error");
}
