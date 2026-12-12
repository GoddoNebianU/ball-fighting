mod admin;
mod protocol;
mod rng;
mod room;
mod sim;
mod state;

use std::collections::HashSet;
use std::net::{IpAddr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use axum::body::Body;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, State};
use axum::http::{header, HeaderMap, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::Router;
use futures_util::{SinkExt, StreamExt};
use percent_encoding::percent_decode_str;
use tower_http::cors::{Any, CorsLayer};

use crate::admin::AdminAuth;
use crate::state::{spawn_heartbeat, AppState, SocketMessage};

fn allowed_origins() -> HashSet<String> {
    let mut origins: HashSet<String> = [
        "http://localhost:8080",
        "http://localhost:5173",
        "http://localhost:3000",
    ]
    .into_iter()
    .map(str::to_string)
    .collect();

    if let Ok(value) = std::env::var("ALLOWED_ORIGINS") {
        for origin in value.split(',').map(str::trim).filter(|v| !v.is_empty()) {
            origins.insert(origin.to_string());
        }
    }
    origins
}

fn static_root() -> PathBuf {
    std::env::var("STATIC_ROOT")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../dist"))
}

fn unix_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

#[tokio::main]
async fn main() {
    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(3000);
    let admin = AdminAuth::from_env();
    let geo_enabled = admin::geo_enabled_from_env();
    let state = AppState::new(allowed_origins(), static_root(), admin, geo_enabled);
    spawn_heartbeat(Arc::clone(&state));
    if state.admin.enabled() {
        admin::spawn_tasks(Arc::clone(&state), admin::geo_endpoint_from_env());
    }

    let app = Router::new()
        .route("/ws", get(ws_handler))
        .route("/health", get(health_handler))
        .route("/admin", get(admin::page_handler))
        .route("/admin/", get(admin::page_handler))
        .route("/admin/api/login", post(admin::login_handler))
        .route("/admin/api/logout", post(admin::logout_handler))
        .route("/admin/api/snapshot", get(admin::snapshot_handler))
        .route("/admin/api/stream", get(admin::stream_handler))
        .fallback(get(static_handler))
        .layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods(Any)
                .allow_headers(Any),
        )
        .with_state(Arc::clone(&state));

    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .unwrap_or_else(|error| panic!("failed to bind {addr}: {error}"));

    println!("=================================");
    println!("🎮 多人格斗游戏服务器 (Rust)");
    println!("=================================");
    println!("✅ 服务器运行在端口 {port}");
    println!("📍 WebSocket: ws://localhost:{port}/ws");
    println!("📍 健康检查: http://localhost:{port}/health");
    if state.admin.enabled() {
        println!("📍 管理后台: http://localhost:{port}/admin");
        if state.geo_enabled {
            println!("   归属地查询: {}", admin::geo_endpoint_from_env());
        } else {
            println!("   归属地查询: 已关闭 (GEOIP_DISABLED)");
        }
    } else {
        println!("🔒 管理后台未启用（未设置 ADMIN_PASSWORD）");
    }
    println!("=================================");

    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown_signal(Arc::clone(&state)))
    .await
    .expect("server failed");

    state.destroy_all();
}

async fn shutdown_signal(state: Arc<AppState>) {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut signal) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            signal.recv().await;
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
    println!("[Server] 收到退出信号，正在关闭…");
    // destroy_all is called after axum::serve returns; this keeps the signal
    // future owning a state reference so shutdown order is explicit.
    let _ = state;
}

async fn health_handler(State(state): State<Arc<AppState>>) -> Response {
    let (rooms, online) = {
        let st = state.inner.lock().unwrap();
        (st.rooms.len(), st.sockets.len())
    };
    let payload = serde_json::json!({
        "status": "ok",
        "service": "ball-fighting-server",
        "uptime": state.started.elapsed().as_secs_f64(),
        "rooms": rooms,
        "online": online,
        "time": unix_ms(),
    });
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(Body::from(payload.to_string()))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn ws_handler(
    ws: WebSocketUpgrade,
    State(state): State<Arc<AppState>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Response {
    if let Some(origin) = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok()) {
        if !state.allowed_origins.contains(origin) {
            return StatusCode::FORBIDDEN.into_response();
        }
    }
    let ip = admin::client_ip(&headers, peer);
    ws.on_upgrade(move |socket| handle_socket(socket, state, ip))
}

async fn handle_socket(socket: WebSocket, state: Arc<AppState>, ip: IpAddr) {
    let (mut sender, mut receiver) = socket.split();
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<SocketMessage>();
    let socket_id = format!("socket_{}", uuid::Uuid::new_v4());
    state.register_socket(&socket_id, tx, ip);

    let writer = tokio::spawn(async move {
        while let Some(message) = rx.recv().await {
            match message {
                SocketMessage::Text(text) => {
                    if sender.send(Message::Text(text.into())).await.is_err() {
                        break;
                    }
                }
                SocketMessage::Close => {
                    let _ = sender.send(Message::Close(None)).await;
                    break;
                }
            }
        }
    });

    while let Some(Ok(message)) = receiver.next().await {
        match message {
            Message::Text(text) => state.handle_message(&socket_id, text.as_str()),
            Message::Binary(bytes) => {
                if let Ok(text) = String::from_utf8(bytes.to_vec()) {
                    state.handle_message(&socket_id, &text);
                }
            }
            Message::Close(_) => break,
            Message::Ping(_) | Message::Pong(_) => {}
        }
    }

    state.disconnect_socket(&socket_id);
    writer.abort();
}

async fn static_handler(State(state): State<Arc<AppState>>, uri: Uri) -> Response {
    let path = uri.path();
    let decoded = percent_decode_str(path).decode_utf8_lossy();
    let relative = if decoded == "/" {
        "index.html".to_string()
    } else {
        decoded.trim_start_matches('/').to_string()
    };

    if relative.is_empty()
        || relative
            .split('/')
            .any(|part| part == ".." || part == "." || part.is_empty())
    {
        return text_response(StatusCode::FORBIDDEN, "Forbidden");
    }

    let file_path = state.static_root.join(&relative);
    if !path_is_inside(&state.static_root, &file_path) {
        return text_response(StatusCode::FORBIDDEN, "Forbidden");
    }

    let Ok(bytes) = tokio::fs::read(&file_path).await else {
        return text_response(StatusCode::NOT_FOUND, "Not found");
    };

    let mime = mime_guess::from_path(&file_path)
        .first_or_octet_stream()
        .to_string();
    let cache_control = if relative.starts_with("assets/") {
        "public, max-age=31536000, immutable"
    } else if relative == "index.html" || relative.ends_with(".html") || relative.ends_with(".css")
    {
        "no-cache"
    } else {
        "public, max-age=3600"
    };

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::CACHE_CONTROL, cache_control)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(Body::from(bytes))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

fn path_is_inside(root: &Path, target: &Path) -> bool {
    let Ok(root) = std::fs::canonicalize(root) else {
        return false;
    };
    let Ok(target) = std::fs::canonicalize(target) else {
        return false;
    };
    target.starts_with(root)
}

fn text_response(status: StatusCode, body: &'static str) -> Response {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(Body::from(body))
        .unwrap_or_else(|_| status.into_response())
}
