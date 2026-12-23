#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod native;

use global_hotkey::{
    hotkey::{Code, HotKey, Modifiers},
    GlobalHotKeyEvent, GlobalHotKeyManager,
};
use luxxima_core::{AppSettings, DataPaths};
use luxxima_server::{resolve_web_root, spawn_server, state::AppState};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Arc;
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy},
    platform::windows::WindowExtWindows,
    window::{Icon as WindowIcon, Window, WindowBuilder},
};
use tray_icon::{
    menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem},
    Icon as TrayIconImg, MouseButton, TrayIconBuilder, TrayIconEvent,
};
use wry::{WebContext, WebView, WebViewBuilder};

const VK_OAUTH_URL: &str = "https://id.vk.ru/auth?return_auth_hash=809a60fc6fdf7e35c8&redirect_uri=https%3A%2F%2Foauth.vk.ru%2Fblank.html&redirect_uri_hash=8b1d8273e9b1de37a7&force_hash=1&app_id=6287487&response_type=token&code_challenge=&code_challenge_method=&scope=408861919&state=";

const OAUTH_TOKEN_WATCHER: &str = r#"
(function() {
  let sent = false;
  function check() {
    if (sent) return;
    const href = String(window.location.href || '');
    const m = href.match(/access_token=([^&#\s]+)/);
    if (m && m[1]) {
      sent = true;
      try { window.ipc.postMessage('oauth_token:' + decodeURIComponent(m[1])); } catch (_) {}
    }
  }
  check();
  window.addEventListener('hashchange', check);
  setInterval(check, 200);
})();
"#;

/// Bridges `web/src/bridge.ts` (`window.chrome.webview.postMessage` / `addEventListener('message', ...)`)
/// to `wry`'s IPC (`window.ipc.postMessage`) and host event dispatch (`window.__luxximaHostEmit`).
const BRIDGE_SHIM: &str = r#"
(function() {
  const listeners = new Set();
  window.__luxximaHostEmit = function(payload) {
    const ev = { data: payload };
    listeners.forEach((fn) => { try { fn(ev); } catch (_) {} });
  };
  const chromeObj = (window.chrome = window.chrome || {});
  const existing = chromeObj.webview;
  const nativePost = existing && typeof existing.postMessage === 'function'
    ? existing.postMessage.bind(existing)
    : null;
  const send = function(msg) {
    const text = typeof msg === 'string' ? msg : JSON.stringify(msg);
    if (nativePost) {
      nativePost(text);
    }
  };
  const proxy = {
    postMessage: send,
    addEventListener: function(type, fn) {
      if (type === 'message' && typeof fn === 'function') listeners.add(fn);
    },
    removeEventListener: function(type, fn) {
      if (type === 'message') listeners.delete(fn);
    }
  };
  try {
    chromeObj.webview = proxy;
  } catch (_) {
    try {
      Object.defineProperty(chromeObj, 'webview', { value: proxy, configurable: true });
    } catch (_) {}
  }
})();
"#;

#[derive(Debug, Clone)]
enum UserEvent {
    Ipc(String),
    Command(String),
    ShowWindow,
    ExitApp,
    SettingsUpdated(AppSettings),
    OAuthToken(String),
}

fn load_logo_rgba() -> Option<(Vec<u8>, u32, u32)> {
    let bytes = include_bytes!("../logo.png");
    let img = image::load_from_memory(bytes).ok()?.into_rgba8();
    let (w, h) = img.dimensions();
    Some((img.into_raw(), w, h))
}

fn log_startup(msg: &str) {
    let dir = DataPaths::resolve_root().join("logs");
    let _ = std::fs::create_dir_all(&dir);
    let path = dir.join("desktop.log");
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
        use std::io::Write;
        let _ = writeln!(f, "{msg}");
    }
}

fn main() {
    std::panic::set_hook(Box::new(|info| {
        log_startup(&format!("PANIC: {info}"));
    }));
    log_startup("luxxima starting...");
    let _mutex = match native::acquire_single_instance("Local\\LuxximaMusicDesktop") {
        Some(h) => h,
        None => {
            log_startup("Single-instance mutex already held; exiting.");
            return;
        }
    };

    let data_dir = std::env::var("VKMUSIC_DATA_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| DataPaths::resolve_root());
    let web_root = resolve_web_root();

    let state = AppState::new(data_dir.clone(), web_root, None)
        .expect("Failed to initialize luxxima state");
    let app_token = state.app_token.clone();
    let initial_settings = state.settings.current();

    // Start in-process Axum HTTP server on a background Tokio runtime.
    let rt = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .expect("Failed to build Tokio runtime");
    let server_state = state.clone();
    let (addr, _server_handle) = rt
        .block_on(async move { spawn_server(server_state, "127.0.0.1:0").await })
        .expect("Failed to start local HTTP server");

    let base_url = format!("http://{addr}");
    let start_url = format!("{base_url}/?k={app_token}");

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    // Live-react when settings change via PUT /api/settings
    {
        let proxy_cb = proxy.clone();
        state.set_on_settings_changed(Arc::new(move |s: &AppSettings| {
            let _ = proxy_cb.send_event(UserEvent::SettingsUpdated(s.clone()));
        }));
    }

    let logo_rgba = load_logo_rgba();
    let win_icon = logo_rgba
        .as_ref()
        .and_then(|(rgba, w, h)| WindowIcon::from_rgba(rgba.clone(), *w, *h).ok());

    let mut wb = WindowBuilder::new()
        .with_title("luxxima")
        .with_decorations(false)
        .with_transparent(true)
        .with_resizable(true)
        .with_inner_size(LogicalSize::new(1280.0, 820.0))
        .with_min_inner_size(LogicalSize::new(960.0, 620.0))
        .with_always_on_top(initial_settings.always_on_top)
        .with_visible(!initial_settings.start_minimized);
    if let Some(icon) = win_icon {
        wb = wb.with_window_icon(Some(icon));
    }

    let window = wb.build(&event_loop).expect("Failed to create window");
    let hwnd = window.hwnd();

    native::round_corners(hwnd);

    let mut cur_opacity = initial_settings.window_opacity.clamp(0.20, 1.0);
    let mut cur_blur_strength = initial_settings.blur_strength.clamp(0.0, 60.0);
    let mut cur_blur = serde_json::to_string(&initial_settings.blur_mode)
        .unwrap_or_else(|_| "\"acrylic\"".into())
        .trim_matches('"')
        .to_string();
    let mut cur_tint = initial_settings.tint_color.clone();
    let mut cur_theme = initial_settings.theme.clone();
    apply_vibrancy(
        &window,
        hwnd,
        cur_opacity,
        cur_blur_strength,
        &cur_blur,
        &cur_tint,
        &cur_theme,
    );

    let webview_data_dir = data_dir.join("WebView2");
    let _ = std::fs::create_dir_all(&webview_data_dir);
    let mut web_context = WebContext::new(Some(webview_data_dir));

    let ipc_proxy = proxy.clone();
    let webview = WebViewBuilder::with_web_context(&mut web_context)
        .with_transparent(true)
        .with_background_color((0, 0, 0, 0))
        .with_initialization_script(BRIDGE_SHIM)
        .with_ipc_handler(move |req| {
            let _ = ipc_proxy.send_event(UserEvent::Ipc(req.body().to_string()));
        })
        .with_url(&start_url)
        .build(&window)
        .expect("Failed to create WebView2");

    // System Tray
    let tray_menu = Menu::new();
    let mi_show = MenuItem::new("Открыть luxxima", true, None);
    let mi_toggle = MenuItem::new("Играть / пауза", true, None);
    let mi_next = MenuItem::new("Следующий трек", true, None);
    let mi_prev = MenuItem::new("Предыдущий трек", true, None);
    let mi_quit = MenuItem::new("Выход", true, None);
    let _ = tray_menu.append(&mi_show);
    let _ = tray_menu.append(&PredefinedMenuItem::separator());
    let _ = tray_menu.append(&mi_toggle);
    let _ = tray_menu.append(&mi_next);
    let _ = tray_menu.append(&mi_prev);
    let _ = tray_menu.append(&PredefinedMenuItem::separator());
    let _ = tray_menu.append(&mi_quit);

    let id_show = mi_show.id().clone();
    let id_toggle = mi_toggle.id().clone();
    let id_next = mi_next.id().clone();
    let id_prev = mi_prev.id().clone();
    let id_quit = mi_quit.id().clone();

    let _tray_icon = logo_rgba
        .as_ref()
        .and_then(|(rgba, w, h)| TrayIconImg::from_rgba(rgba.clone(), *w, *h).ok())
        .and_then(|icon| {
            TrayIconBuilder::new()
                .with_menu(Box::new(tray_menu))
                .with_tooltip("luxxima")
                .with_icon(icon)
                .build()
                .ok()
        });

    {
        let p = proxy.clone();
        MenuEvent::set_event_handler(Some(move |ev: MenuEvent| {
            if ev.id == id_show {
                let _ = p.send_event(UserEvent::ShowWindow);
            } else if ev.id == id_toggle {
                let _ = p.send_event(UserEvent::Command("toggle".into()));
            } else if ev.id == id_next {
                let _ = p.send_event(UserEvent::Command("next".into()));
            } else if ev.id == id_prev {
                let _ = p.send_event(UserEvent::Command("prev".into()));
            } else if ev.id == id_quit {
                let _ = p.send_event(UserEvent::ExitApp);
            }
        }));
    }
    {
        let p = proxy.clone();
        TrayIconEvent::set_event_handler(Some(move |ev: TrayIconEvent| {
            if let TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } = ev
            {
                let _ = p.send_event(UserEvent::ShowWindow);
            }
        }));
    }

    // Global Hotkeys: Ctrl+Alt+Space, Ctrl+Alt+Right, Ctrl+Alt+Left
    let hotkey_manager = GlobalHotKeyManager::new().ok();
    let hk_toggle = HotKey::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space);
    let hk_next = HotKey::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::ArrowRight);
    let hk_prev = HotKey::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::ArrowLeft);
    if let Some(ref mgr) = hotkey_manager {
        let _ = mgr.register(hk_toggle);
        let _ = mgr.register(hk_next);
        let _ = mgr.register(hk_prev);
    }
    {
        let p = proxy.clone();
        let tid = hk_toggle.id();
        let nid = hk_next.id();
        let pid = hk_prev.id();
        GlobalHotKeyEvent::set_event_handler(Some(move |ev: GlobalHotKeyEvent| {
            if ev.state == global_hotkey::HotKeyState::Pressed {
                if ev.id == tid {
                    let _ = p.send_event(UserEvent::Command("toggle".into()));
                } else if ev.id == nid {
                    let _ = p.send_event(UserEvent::Command("next".into()));
                } else if ev.id == pid {
                    let _ = p.send_event(UserEvent::Command("prev".into()));
                }
            }
        }));
    }

    let mut oauth_window: Option<(Window, WebView)> = None;
    let main_window_id = window.id();

    event_loop.run(move |event, target, control_flow| {
        *control_flow = ControlFlow::Wait;
        let _ = &oauth_window;

        match event {
            Event::WindowEvent {
                window_id,
                event: WindowEvent::CloseRequested,
                ..
            } => {
                if window_id == main_window_id {
                    // Hide to tray instead of quitting
                    window.set_visible(false);
                } else {
                    oauth_window = None;
                }
            }
            Event::UserEvent(UserEvent::ShowWindow) => {
                window.set_visible(true);
                window.set_minimized(false);
                window.set_focus();
            }
            Event::UserEvent(UserEvent::ExitApp) => {
                *control_flow = ControlFlow::Exit;
            }
            Event::UserEvent(UserEvent::Command(cmd)) => {
                let script = format!(
                    "window.dispatchEvent(new CustomEvent('vkm-command', {{ detail: '{cmd}' }}));"
                );
                let _ = webview.evaluate_script(&script);
            }
            Event::UserEvent(UserEvent::SettingsUpdated(s)) => {
                window.set_always_on_top(s.always_on_top);
                cur_opacity = s.window_opacity.clamp(0.20, 1.0);
                cur_blur_strength = s.blur_strength.clamp(0.0, 60.0);
                cur_blur = serde_json::to_string(&s.blur_mode)
                    .unwrap_or_else(|_| "\"acrylic\"".into())
                    .trim_matches('"')
                    .to_string();
                cur_tint = s.tint_color;
                cur_theme = s.theme;
                apply_vibrancy(
                    &window,
                    hwnd,
                    cur_opacity,
                    cur_blur_strength,
                    &cur_blur,
                    &cur_tint,
                    &cur_theme,
                );
            }
            Event::UserEvent(UserEvent::OAuthToken(token)) => {
                oauth_window = None;
                let url = format!("{base_url}/api/auth/token");
                let app_tok = app_token.clone();
                let res = rt.block_on(async move {
                    reqwest::Client::new()
                        .post(&url)
                        .header("X-VKM-Token", app_tok)
                        .json(&serde_json::json!({ "token": token }))
                        .send()
                        .await
                });
                if res.is_ok() {
                    let _ = webview.evaluate_script(
                        "window.__luxximaHostEmit && window.__luxximaHostEmit({ type: 'auth-changed' });",
                    );
                }
            }
            Event::UserEvent(UserEvent::Ipc(raw)) => {
                let Ok(val) = serde_json::from_str::<Value>(&raw) else {
                    return;
                };
                let msg_type = val.get("type").and_then(|v| v.as_str()).unwrap_or("");
                let action = val.get("action").and_then(|v| v.as_str()).unwrap_or("");

                match (msg_type, action) {
                    ("window", "minimize") => window.set_minimized(true),
                    ("window", "maximize") => window.set_maximized(!window.is_maximized()),
                    ("window", "close") => window.set_visible(false),
                    ("window", "drag") => native::start_window_drag(hwnd),
                    ("window", "alwaysOnTop") => {
                        if let Some(v) = val.get("value").and_then(|v| v.as_bool()) {
                            window.set_always_on_top(v);
                        }
                    }
                    ("window", "opacity") => {
                        if let Some(v) = val.get("value").and_then(|v| v.as_f64()) {
                            cur_opacity = v.clamp(0.20, 1.0);
                            apply_vibrancy(
                                &window,
                                hwnd,
                                cur_opacity,
                                cur_blur_strength,
                                &cur_blur,
                                &cur_tint,
                                &cur_theme,
                            );
                        }
                    }
                    ("window", "appearance") => {
                        if let Some(v) = val.get("opacity").and_then(|v| v.as_f64()) {
                            cur_opacity = v.clamp(0.20, 1.0);
                        }
                        if let Some(v) = val.get("blurStrength").and_then(|v| v.as_f64()) {
                            cur_blur_strength = v.clamp(0.0, 60.0);
                        }
                        if let Some(v) = val.get("blurMode").and_then(|v| v.as_str()) {
                            cur_blur = v.to_string();
                        }
                        if let Some(v) = val.get("tintColor").and_then(|v| v.as_str()) {
                            cur_tint = v.to_string();
                        }
                        if let Some(v) = val.get("theme").and_then(|v| v.as_str()) {
                            cur_theme = v.to_string();
                        }
                        apply_vibrancy(
                            &window,
                            hwnd,
                            cur_opacity,
                            cur_blur_strength,
                            &cur_blur,
                            &cur_tint,
                            &cur_theme,
                        );
                    }
                    ("auth", "oauth") => {
                        if let Ok((ow, ov)) = open_oauth_window(target, proxy.clone()) {
                            oauth_window = Some((ow, ov));
                        }
                    }
                    _ => {}
                }
            }
            _ => {}
        }
    });
}

fn apply_vibrancy(
    _window: &Window,
    hwnd: isize,
    opacity: f64,
    blur_strength: f64,
    blur_mode: &str,
    tint_color: &str,
    theme: &str,
) {
    native::apply_appearance(hwnd, opacity, blur_strength, blur_mode, tint_color, theme);
}

fn open_oauth_window(
    target: &tao::event_loop::EventLoopWindowTarget<UserEvent>,
    proxy: EventLoopProxy<UserEvent>,
) -> Result<(Window, WebView), String> {
    let win = WindowBuilder::new()
        .with_title("Вход VK ID — luxxima")
        .with_inner_size(LogicalSize::new(520.0, 740.0))
        .build(target)
        .map_err(|e| e.to_string())?;

    let nav_proxy = proxy.clone();
    let ipc_proxy = proxy;
    let wv = WebViewBuilder::new()
        .with_url(VK_OAUTH_URL)
        .with_initialization_script(OAUTH_TOKEN_WATCHER)
        .with_ipc_handler(move |req| {
            let body = req.body();
            if let Some(tok) = body.strip_prefix("oauth_token:") {
                if let Some(clean) = luxxima_core::extract_vk_token(tok) {
                    let _ = ipc_proxy.send_event(UserEvent::OAuthToken(clean));
                }
            }
        })
        .with_navigation_handler(move |url: String| {
            if url.contains("access_token=") {
                if let Some(tok) = luxxima_core::extract_vk_token(&url) {
                    let _ = nav_proxy.send_event(UserEvent::OAuthToken(tok));
                    return false;
                }
            }
            true
        })
        .build(&win)
        .map_err(|e| e.to_string())?;

    Ok((win, wv))
}
