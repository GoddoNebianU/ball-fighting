mod admin;
mod moderation;
mod protocol;
mod realtime;
mod rng;
mod room;
mod sim;
mod snapshot_codec;
mod state;

use std::collections::HashSet;
use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use axum::body::Body;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::Router;
use axum_server::accept::NoDelayAcceptor;
use axum_server::tls_rustls::{RustlsAcceptor, RustlsConfig};
use futures_util::{SinkExt, StreamExt};
use tower_http::cors::{Any, CorsLayer};

use crate::admin::AdminAuth;
use crate::state::{spawn_heartbeat, AppState, SocketMessage};

#[derive(Clone, Debug, Default)]
pub struct AllowedOrigins {
    exact: HashSet<String>,
    wildcards: Vec<(String, String)>,
}

impl AllowedOrigins {
    pub fn from_patterns<I, S>(entries: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        let mut origins = Self::default();
        for raw in entries {
            let value = raw.as_ref().trim();
            if value.is_empty() {
                continue;
            }
            if let Some(pos) = value.find("://*.") {
                let prefix = value[..pos + 3].to_string();
                let suffix = format!(".{}", &value[pos + 5..]);
                if !suffix.is_empty() && suffix.len() > 1 {
                    origins.wildcards.push((prefix, suffix));
                    continue;
                }
            }
            origins.exact.insert(value.to_string());
        }
        origins
    }

    pub fn contains(&self, origin: &str) -> bool {
        if self.exact.contains(origin) {
            return true;
        }
        self.wildcards.iter().any(|(prefix, suffix)| {
            origin
                .strip_prefix(prefix)
                .and_then(|rest| rest.strip_suffix(suffix))
                .is_some_and(|host| {
                    !host.is_empty()
                        && !host.contains('/')
                        && !host.contains(':')
                        && !host.contains('@')
                })
        })
    }
}

fn allowed_origins() -> AllowedOrigins {
    let mut patterns: Vec<String> = [
        "http://localhost:8080",
        "http://localhost:5173",
        "http://localhost:3000",
        "https://*.game-files.crazygames.com",
        "https://*.crazygames.com",
        "capacitor://*.crazygames.com",
    ]
    .into_iter()
    .map(str::to_string)
    .collect();

    if let Ok(value) = std::env::var("ALLOWED_ORIGINS") {
        for origin in value.split(',').map(str::trim).filter(|v| !v.is_empty()) {
            patterns.push(origin.to_string());
        }
    }
    AllowedOrigins::from_patterns(patterns)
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
    let state = AppState::new(allowed_origins(), admin, geo_enabled);
    let udp_port = std::env::var("UDP_PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(port);
    realtime::start(state.clone(), udp_port);
    spawn_heartbeat(Arc::clone(&state));
    if state.admin.enabled() {
        admin::spawn_tasks(Arc::clone(&state), admin::geo_endpoint_from_env());
    }

    let app = Router::new()
        .route("/ws", get(ws_handler))
        .route("/health", get(health_handler))
        .route("/admin/api/login", post(admin::login_handler))
        .route("/admin/api/logout", post(admin::logout_handler))
        .route("/admin/api/snapshot", get(admin::snapshot_handler))
        .route("/admin/api/stream", get(admin::stream_handler))
        .layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods(Any)
                .allow_headers(Any),
        )
        .with_state(Arc::clone(&state));

    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    let tls = load_tls().await;
    let scheme = if tls.is_some() { "s" } else { "" };

    println!("=================================");
    println!("🎮 多人格斗游戏服务器 (Rust)");
    println!("=================================");
    println!("✅ 服务器运行在端口 {port}");
    println!("📍 WebSocket: ws{scheme}://localhost:{port}/ws");
    println!("📍 健康检查: http{scheme}://localhost:{port}/health");
    if state.admin.enabled() {
        println!("📍 管理后台 API: /admin/api/*（页面由前端 /admin/ 托管）");
        if state.geo_enabled {
            println!("   归属地查询: {}", admin::geo_endpoint_from_env());
        } else {
            println!("   归属地查询: 已关闭 (GEOIP_DISABLED)");
        }
    } else {
        println!("🔒 管理后台未启用（未设置 ADMIN_PASSWORD）");
    }
    println!("=================================");

    let handle = axum_server::Handle::new();
    let stop = handle.clone();
    tokio::spawn(async move {
        shutdown_signal().await;
        stop.graceful_shutdown(Some(std::time::Duration::from_secs(5)));
    });
    let server = axum_server::bind(addr).handle(handle);
    let service = app.into_make_service_with_connect_info::<SocketAddr>();
    if let Some(config) = tls {
        server
            .acceptor(RustlsAcceptor::new(config).acceptor(NoDelayAcceptor::new()))
            .serve(service)
            .await
    } else {
        server.acceptor(NoDelayAcceptor::new()).serve(service).await
    }
    .expect("server failed");
    state.destroy_all();
}

// Development uses plain HTTP. A broken production certificate must never
// silently downgrade the public listener to plaintext.
async fn load_tls() -> Option<RustlsConfig> {
    let (cert, key) = match (std::env::var_os("TLS_CERT"), std::env::var_os("TLS_KEY")) {
        (None, None) => return None,
        (Some(cert), Some(key)) => (cert, key),
        _ => panic!("TLS_CERT and TLS_KEY must be set together"),
    };
    let config = RustlsConfig::from_pem_file(&cert, &key)
        .await
        .expect("invalid server certificate or key");
    #[cfg(unix)]
    {
        use tokio::signal::unix::{signal, SignalKind};
        let mut hup = signal(SignalKind::hangup()).expect("cannot listen for SIGHUP");
        let active = config.clone();
        tokio::spawn(async move {
            while hup.recv().await.is_some() {
                match active.reload_from_pem_file(&cert, &key).await {
                    Ok(()) => println!("TLS certificate reloaded"),
                    Err(error) => eprintln!("Keeping previous TLS certificate: {error}"),
                }
            }
        });
    }
    Some(config)
}

async fn shutdown_signal() {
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
}

async fn health_handler(State(state): State<Arc<AppState>>) -> Response {
    let (rooms, online) = {
        let st = state.inner.lock().unwrap();
        (st.rooms.len(), st.sockets.len())
    };
    let payload = serde_json::json!({
        "status": "ok",
        "service": "ball-fighting-server",
    "revision":option_env!("BALL_REVISION").unwrap_or("dev"),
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
                SocketMessage::Binary(bytes) => {
                    if sender.send(Message::Binary(bytes.into())).await.is_err() {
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

#[cfg(test)]
mod origin_tests {
    use super::*;

    #[test]
    fn wildcard_matches_only_subdomains_on_the_same_scheme() {
        let origins = AllowedOrigins::from_patterns([
            "https://bf.example.com",
            "https://*.game-files.crazygames.com",
            "capacitor://*.crazygames.com",
        ]);
        assert!(origins.contains("https://bf.example.com"));
        assert!(origins.contains("https://abc.game-files.crazygames.com"));
        assert!(origins.contains("https://a.b.game-files.crazygames.com"));
        assert!(origins.contains("capacitor://app.crazygames.com"));
        assert!(!origins.contains("https://game-files.crazygames.com"));
        assert!(!origins.contains("capacitor://crazygames.com"));
        assert!(!origins.contains("http://abc.game-files.crazygames.com"));
        assert!(!origins.contains("https://abc.game-files.crazygames.com.evil.com"));
        assert!(!origins.contains("https://evilcrazygames.com"));
        assert!(!origins.contains("https://abc.game-files.crazygames.com:8443"));
        assert!(!origins.contains("https://abc.game-files.crazygames.com/path"));
    }

    #[test]
    fn default_origins_include_crazygames_hosts() {
        let origins = allowed_origins();
        assert!(origins.contains("https://abc.game-files.crazygames.com"));
        assert!(origins.contains("https://games.crazygames.com"));
        assert!(origins.contains("capacitor://app.crazygames.com"));
    }
}
