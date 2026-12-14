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

const VK_OAUTH_URL: &str = "https://oauth.vk.com/authorize?client_id=2685278&scope=audio,offline&redirect_uri=https://oauth.vk.com/blank.html&display=page&response_type=token&revoke=1";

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
    let mut cur_blur = serde_json::to_string(&initial_settings.blur_mode)
        .unwrap_or_else(|_| "\"acrylic\"".into())
        .trim_matches('"')
        .to_string();
    let mut cur_tint = initial_settings.tint_color.clone();
    let mut cur_theme = initial_settings.theme.clone();
    apply_vibrancy(&window, hwnd, cur_opacity, &cur_blur, &cur_tint, &cur_theme);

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

    #[allow(unused_assignments, unused_variables)]
    let mut oauth_window: Option<(Window, WebView)> = None;
    let main_window_id = window.id();

    event_loop.run(move |event, target, control_flow| {
        *control_flow = ControlFlow::Wait;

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
                cur_blur = serde_json::to_string(&s.blur_mode)
                    .unwrap_or_else(|_| "\"acrylic\"".into())
                    .trim_matches('"')
                    .to_string();
                cur_tint = s.tint_color;
                cur_theme = s.theme;
                apply_vibrancy(&window, hwnd, cur_opacity, &cur_blur, &cur_tint, &cur_theme);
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
                        "window.__luxximaHostEmit && window.__luxximaHostEmit({ type: 'auth', action: 'changed' });",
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

fn parse_rgb(hex: &str, fallback: (u8, u8, u8)) -> (u8, u8, u8) {
    let v = hex.trim().trim_start_matches('#');
    if v.len() != 6 {
        return fallback;
    }
    match (
        u8::from_str_radix(&v[0..2], 16).ok(),
        u8::from_str_radix(&v[2..4], 16).ok(),
        u8::from_str_radix(&v[4..6], 16).ok(),
    ) {
        (Some(r), Some(g), Some(b)) => (r, g, b),
        _ => fallback,
    }
}

fn apply_vibrancy(
    window: &Window,
    hwnd: isize,
    opacity: f64,
    blur_mode: &str,
    tint_color: &str,
    theme: &str,
) {
    let clamped = opacity.clamp(0.20, 1.0);
    let theme_l = theme.trim().to_lowercase();
    let blur_l = blur_mode.trim().to_lowercase();
    let is_light = matches!(theme_l.as_str(), "light" | "frost" | "paper");
    native::use_immersive_dark_mode(hwnd, !is_light);

    let (r, g, b) = if is_light {
        (0xF5u8, 0xF5u8, 0xF7u8)
    } else {
        parse_rgb(tint_color, (0x0A, 0x0A, 0x0C))
    };

    let _ = window_vibrancy::clear_acrylic(window);
    let _ = window_vibrancy::clear_blur(window);
    let _ = window_vibrancy::clear_mica(window);

    let t = ((clamped - 0.20) / 0.80).clamp(0.0, 1.0);
    let alpha = (18.0 + t * 182.0).round().clamp(16.0, 200.0) as u8;

    let res = match blur_l.as_str() {
        "off" => Ok(()),
        "mica" => window_vibrancy::apply_mica(window, Some(!is_light)),
        "blur" => window_vibrancy::apply_blur(window, Some((r, g, b, alpha))),
        _ => window_vibrancy::apply_acrylic(window, Some((r, g, b, alpha))),
    };
    if let Err(e) = res {
        log_startup(&format!("window_vibrancy({blur_l}) error: {e}"));
    }
}

fn open_oauth_window(
    target: &tao::event_loop::EventLoopWindowTarget<UserEvent>,
    proxy: EventLoopProxy<UserEvent>,
) -> Result<(Window, WebView), String> {
    let win = WindowBuilder::new()
        .with_title("Вход ВКонтакте — luxxima")
        .with_inner_size(LogicalSize::new(520.0, 720.0))
        .build(target)
        .map_err(|e| e.to_string())?;

    let wv = WebViewBuilder::new()
        .with_url(VK_OAUTH_URL)
        .with_navigation_handler(move |url: String| {
            if let Some(tok) = extract_access_token(&url) {
                let _ = proxy.send_event(UserEvent::OAuthToken(tok));
                return false;
            }
            true
        })
        .build(&win)
        .map_err(|e| e.to_string())?;

    Ok((win, wv))
}

fn extract_access_token(url: &str) -> Option<String> {
    let (_, frag) = url.split_once('#')?;
    for pair in frag.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == "access_token" && !v.is_empty() {
                return Some(v.to_string());
            }
        }
    }
    None
}
