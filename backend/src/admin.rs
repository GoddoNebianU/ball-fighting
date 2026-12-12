//! Admin console: password login, live connection snapshot and IP geolocation.
//!
//! The page is embedded in the binary and served from `/admin`, so the admin
//! surface ships with the server and never depends on the frontend bundle.

use std::collections::{HashMap, HashSet};
use std::convert::Infallible;
use std::net::{IpAddr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::body::Body;
use axum::extract::{ConnectInfo, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::Json;
use futures_util::stream;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tokio::sync::broadcast;

use crate::state::AppState;

const ADMIN_PAGE: &str = include_str!("admin_page.html");

const COOKIE_NAME: &str = "bf_admin";
const SESSION_TTL: Duration = Duration::from_secs(12 * 60 * 60);
const LOGIN_WINDOW: Duration = Duration::from_secs(5 * 60);
const LOGIN_MAX_ATTEMPTS: u32 = 10;

const SNAPSHOT_INTERVAL: Duration = Duration::from_secs(2);
pub const SNAPSHOT_BUFFER: usize = 8;

const GEO_INTERVAL: Duration = Duration::from_secs(10);
const GEO_TTL: Duration = Duration::from_secs(6 * 60 * 60);
const GEO_RETRY: Duration = Duration::from_secs(5 * 60);
const GEO_ERROR_COOLDOWN: Duration = Duration::from_secs(60);
const GEO_BATCH: usize = 100;
const DEFAULT_GEO_ENDPOINT: &str =
    "http://ip-api.com/batch?lang=zh-CN&fields=status,country,regionName,city,isp,query";

/// 12h sessions issued on login, keyed by random token.
pub struct AdminAuth {
    password: Option<String>,
    sessions: Mutex<HashMap<String, Instant>>,
    attempts: Mutex<HashMap<IpAddr, AttemptWindow>>,
}

struct AttemptWindow {
    count: u32,
    started: Instant,
}

impl AdminAuth {
    pub fn from_env() -> Self {
        let password = std::env::var("ADMIN_PASSWORD")
            .ok()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty());
        Self {
            password,
            sessions: Mutex::new(HashMap::new()),
            attempts: Mutex::new(HashMap::new()),
        }
    }

    pub fn enabled(&self) -> bool {
        self.password.is_some()
    }

    fn check_password(&self, candidate: &str) -> bool {
        match &self.password {
            Some(expected) => constant_time_eq(expected.as_bytes(), candidate.trim().as_bytes()),
            None => false,
        }
    }

    fn issue_session(&self) -> String {
        let token = format!(
            "{}{}",
            uuid::Uuid::new_v4().simple(),
            uuid::Uuid::new_v4().simple()
        );
        let now = Instant::now();
        let mut sessions = self.sessions.lock().unwrap();
        sessions.retain(|_, expires| *expires > now);
        sessions.insert(token.clone(), now + SESSION_TTL);
        token
    }

    pub fn authorized(&self, headers: &HeaderMap) -> bool {
        let Some(token) = cookie_value(headers, COOKIE_NAME) else {
            return false;
        };
        let now = Instant::now();
        let mut sessions = self.sessions.lock().unwrap();
        match sessions.get(&token) {
            Some(expires) if *expires > now => true,
            Some(_) => {
                sessions.remove(&token);
                false
            }
            None => false,
        }
    }

    fn revoke(&self, headers: &HeaderMap) {
        let Some(token) = cookie_value(headers, COOKIE_NAME) else {
            return;
        };
        self.sessions.lock().unwrap().remove(&token);
    }

    fn allow_attempt(&self, ip: IpAddr) -> bool {
        let now = Instant::now();
        let mut attempts = self.attempts.lock().unwrap();
        attempts.retain(|_, window| now.duration_since(window.started) < LOGIN_WINDOW);
        attempts
            .get(&ip)
            .is_none_or(|window| window.count < LOGIN_MAX_ATTEMPTS)
    }

    fn record_failure(&self, ip: IpAddr) {
        let now = Instant::now();
        let mut attempts = self.attempts.lock().unwrap();
        let window = attempts.entry(ip).or_insert(AttemptWindow {
            count: 0,
            started: now,
        });
        if now.duration_since(window.started) >= LOGIN_WINDOW {
            *window = AttemptWindow {
                count: 0,
                started: now,
            };
        }
        window.count += 1;
    }

    fn clear_failures(&self, ip: IpAddr) {
        self.attempts.lock().unwrap().remove(&ip);
    }
}

pub fn geo_enabled_from_env() -> bool {
    !std::env::var("GEOIP_DISABLED")
        .map(|value| matches!(value.trim(), "1" | "true" | "yes"))
        .unwrap_or(false)
}

pub fn geo_endpoint_from_env() -> String {
    std::env::var("GEOIP_ENDPOINT")
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| DEFAULT_GEO_ENDPOINT.to_string())
}

struct GeoInfo {
    location: String,
    isp: String,
    expires: Instant,
}

/// Cached geolocation per public IP; failed lookups retry sooner than hits.
#[derive(Default)]
pub struct GeoCache {
    entries: HashMap<String, GeoInfo>,
}

impl GeoCache {
    fn location(&self, ip: &str) -> Option<&GeoInfo> {
        self.entries
            .get(ip)
            .filter(|info| info.expires > Instant::now())
    }

    fn needs_lookup(&self, ip: &str) -> bool {
        self.location(ip).is_none()
    }

    fn insert(&mut self, ip: &str, location: String, isp: String, expires: Instant) {
        self.entries.insert(
            ip.to_string(),
            GeoInfo {
                location,
                isp,
                expires,
            },
        );
    }

    fn prune(&mut self, live: &HashSet<String>) {
        let now = Instant::now();
        self.entries
            .retain(|ip, info| info.expires > now || live.contains(ip));
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AdminConnection {
    id: String,
    ip: String,
    location: String,
    isp: String,
    room: Option<String>,
    player: Option<String>,
    connected_secs: u64,
    idle_secs: u64,
    rtt_ms: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AdminSnapshot {
    online: usize,
    unique_ips: usize,
    rooms: usize,
    uptime_secs: u64,
    geo_enabled: bool,
    connections: Vec<AdminConnection>,
}

impl AppState {
    fn admin_snapshot(&self) -> AdminSnapshot {
        let now = Instant::now();
        let st = self.inner.lock().unwrap();
        let geo = self.geo.lock().unwrap();
        let mut connections = Vec::with_capacity(st.sockets.len());
        let mut ips = HashSet::new();
        for (socket_id, socket) in &st.sockets {
            let ip = socket.ip.to_string();
            ips.insert(ip.clone());
            let binding = st.bindings.get(socket_id);
            let (room, player) = match binding {
                Some(binding) => {
                    let room = st.rooms.get(&binding.room_id);
                    (
                        room.map(|room| room.name().to_string()),
                        room.and_then(|room| room.player_info(&binding.player_id))
                            .map(|info| info.name),
                    )
                }
                None => (None, None),
            };
            let (location, isp) = if !is_public_ip(socket.ip) {
                ("内网".to_string(), String::new())
            } else if let Some(info) = geo.location(&ip) {
                (info.location.clone(), info.isp.clone())
            } else if self.geo_enabled {
                ("查询中".to_string(), String::new())
            } else {
                ("未启用".to_string(), String::new())
            };
            connections.push(AdminConnection {
                id: socket_id.clone(),
                ip,
                location,
                isp,
                room,
                player,
                connected_secs: now.duration_since(socket.connected_at).as_secs(),
                idle_secs: now.duration_since(socket.last_seen).as_secs(),
                rtt_ms: socket.rtt_ms.round() as u64,
            });
        }
        connections.sort_by_key(|connection| connection.connected_secs);
        AdminSnapshot {
            online: st.sockets.len(),
            unique_ips: ips.len(),
            rooms: st.rooms.len(),
            uptime_secs: self.started.elapsed().as_secs(),
            geo_enabled: self.geo_enabled,
            connections,
        }
    }
}

pub fn spawn_tasks(state: Arc<AppState>, geo_endpoint: String) {
    spawn_snapshot_task(Arc::clone(&state));
    if !state.geo_enabled {
        return;
    }
    match reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .user_agent("ball-fighting-admin/1.0")
        .build()
    {
        Ok(client) => spawn_geo_task(state, client, geo_endpoint),
        Err(error) => eprintln!("[admin] geolocation client init failed: {error}"),
    }
}

fn spawn_snapshot_task(state: Arc<AppState>) {
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(SNAPSHOT_INTERVAL);
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            ticker.tick().await;
            if state.admin_tx.receiver_count() == 0 {
                continue;
            }
            if let Ok(payload) = serde_json::to_string(&state.admin_snapshot()) {
                let _ = state.admin_tx.send(payload);
            }
        }
    });
}

#[derive(Deserialize)]
struct GeoApiEntry {
    #[serde(default)]
    status: String,
    #[serde(default)]
    country: String,
    #[serde(default, rename = "regionName")]
    region: String,
    #[serde(default)]
    city: String,
    #[serde(default)]
    isp: String,
    #[serde(default)]
    query: String,
}

struct GeoResult {
    ip: String,
    location: String,
    isp: String,
}

async fn lookup_geo(
    client: &reqwest::Client,
    endpoint: &str,
    ips: &[String],
) -> Result<Vec<GeoResult>, String> {
    let response = client
        .post(endpoint)
        .json(ips)
        .send()
        .await
        .map_err(|error| error.to_string())?;
    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status()));
    }
    let entries = response
        .json::<Vec<GeoApiEntry>>()
        .await
        .map_err(|error| error.to_string())?;
    Ok(entries
        .into_iter()
        .filter_map(|entry| {
            if entry.status != "success" || entry.query.is_empty() {
                return None;
            }
            let mut parts: Vec<&str> = Vec::new();
            for part in [&entry.country, &entry.region, &entry.city] {
                let part = part.trim();
                if !part.is_empty() && parts.last().is_none_or(|last| *last != part) {
                    parts.push(part);
                }
            }
            let location = if parts.is_empty() {
                "未知".to_string()
            } else {
                parts.join(" · ")
            };
            Some(GeoResult {
                ip: entry.query,
                location,
                isp: entry.isp.trim().to_string(),
            })
        })
        .collect())
}

fn spawn_geo_task(state: Arc<AppState>, client: reqwest::Client, endpoint: String) {
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(GEO_INTERVAL);
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        let mut cooldown = Instant::now();
        loop {
            ticker.tick().await;
            let now = Instant::now();
            if now < cooldown {
                continue;
            }
            let live: HashSet<String> = {
                let st = state.inner.lock().unwrap();
                st.sockets
                    .values()
                    .filter(|socket| is_public_ip(socket.ip))
                    .map(|socket| socket.ip.to_string())
                    .collect()
            };
            let pending: Vec<String> = {
                let geo = state.geo.lock().unwrap();
                live.iter()
                    .filter(|ip| geo.needs_lookup(ip))
                    .cloned()
                    .collect()
            };
            if !pending.is_empty() {
                let mut failed = false;
                for chunk in pending.chunks(GEO_BATCH) {
                    match lookup_geo(&client, &endpoint, chunk).await {
                        Ok(results) => {
                            let expires = Instant::now() + GEO_TTL;
                            let retry = Instant::now() + GEO_RETRY;
                            let mut geo = state.geo.lock().unwrap();
                            let mut resolved: HashSet<String> = HashSet::new();
                            for result in results {
                                geo.insert(&result.ip, result.location, result.isp, expires);
                                resolved.insert(result.ip);
                            }
                            for ip in chunk {
                                if !resolved.contains(ip) {
                                    geo.insert(ip, "未知".to_string(), String::new(), retry);
                                }
                            }
                        }
                        Err(error) => {
                            eprintln!("[admin] geolocation lookup failed: {error}");
                            cooldown = Instant::now() + GEO_ERROR_COOLDOWN;
                            failed = true;
                            break;
                        }
                    }
                }
                if failed {
                    continue;
                }
            }
            state.geo.lock().unwrap().prune(&live);
        }
    });
}

#[derive(Deserialize)]
pub struct LoginRequest {
    password: String,
}

pub async fn page_handler() -> Response {
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
        .header(header::CACHE_CONTROL, "no-store")
        .header("x-frame-options", "DENY")
        .header("referrer-policy", "no-referrer")
        .header(
            "content-security-policy",
            "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'none'; font-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        )
        .body(Body::from(ADMIN_PAGE))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

pub async fn login_handler(
    State(state): State<Arc<AppState>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<LoginRequest>,
) -> Response {
    if !state.admin.enabled() {
        return json_error(StatusCode::SERVICE_UNAVAILABLE, "admin_disabled");
    }
    let ip = client_ip(&headers, peer);
    if !state.admin.allow_attempt(ip) {
        return json_error(StatusCode::TOO_MANY_REQUESTS, "too_many_attempts");
    }
    if !state.admin.check_password(&body.password) {
        state.admin.record_failure(ip);
        return json_error(StatusCode::UNAUTHORIZED, "invalid_password");
    }
    state.admin.clear_failures(ip);
    let token = state.admin.issue_session();
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::CACHE_CONTROL, "no-store")
        .header(
            header::SET_COOKIE,
            session_cookie(&token, request_is_secure(&headers)),
        )
        .body(Body::from(r#"{"ok":true}"#))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

pub async fn logout_handler(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    state.admin.revoke(&headers);
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::CACHE_CONTROL, "no-store")
        .header(
            header::SET_COOKIE,
            clear_cookie(request_is_secure(&headers)),
        )
        .body(Body::from(r#"{"ok":true}"#))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

pub async fn snapshot_handler(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    if !state.admin.authorized(&headers) {
        return json_error(StatusCode::UNAUTHORIZED, "unauthorized");
    }
    no_store_json(&state.admin_snapshot())
}

pub async fn stream_handler(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    if !state.admin.authorized(&headers) {
        return json_error(StatusCode::UNAUTHORIZED, "unauthorized");
    }
    let receiver = state.admin_tx.subscribe();
    let initial = serde_json::to_string(&state.admin_snapshot()).unwrap_or_default();
    let stream = stream::unfold((initial, receiver), |(initial, mut receiver)| async move {
        if !initial.is_empty() {
            let event = Event::default().event("snapshot").data(initial);
            return Some((Ok::<Event, Infallible>(event), (String::new(), receiver)));
        }
        loop {
            match receiver.recv().await {
                Ok(payload) => {
                    let event = Event::default().event("snapshot").data(payload);
                    return Some((Ok(event), (String::new(), receiver)));
                }
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(broadcast::error::RecvError::Closed) => return None,
            }
        }
    });
    Sse::new(stream)
        .keep_alive(KeepAlive::new().interval(Duration::from_secs(20)))
        .into_response()
}

fn json_error(status: StatusCode, error: &str) -> Response {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::CACHE_CONTROL, "no-store")
        .body(Body::from(
            json!({ "ok": false, "error": error }).to_string(),
        ))
        .unwrap_or_else(|_| status.into_response())
}

fn no_store_json<T: Serialize>(value: &T) -> Response {
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::CACHE_CONTROL, "no-store")
        .body(Body::from(serde_json::to_string(value).unwrap_or_default()))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

fn session_cookie(token: &str, secure: bool) -> String {
    let mut cookie = format!(
        "{COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={}",
        SESSION_TTL.as_secs()
    );
    if secure {
        cookie.push_str("; Secure");
    }
    cookie
}

fn clear_cookie(secure: bool) -> String {
    let mut cookie = format!("{COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0");
    if secure {
        cookie.push_str("; Secure");
    }
    cookie
}

fn request_is_secure(headers: &HeaderMap) -> bool {
    headers
        .get("x-forwarded-proto")
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.eq_ignore_ascii_case("https"))
}

fn cookie_value(headers: &HeaderMap, name: &str) -> Option<String> {
    headers
        .get(header::COOKIE)?
        .to_str()
        .ok()?
        .split(';')
        .filter_map(|part| part.trim().split_once('='))
        .find(|(key, _)| *key == name)
        .map(|(_, value)| value.to_string())
}

/// Resolve the client address, trusting proxy headers only from a local peer.
///
/// The server listens on a private port behind Caddy, so the leftmost
/// `X-Forwarded-For` entry is attacker-controlled; walk from the right and
/// take the first hop that is not itself a proxy.
pub fn client_ip(headers: &HeaderMap, peer: SocketAddr) -> IpAddr {
    let peer_ip = peer.ip().to_canonical();
    if !is_private_ip(peer_ip) {
        return peer_ip;
    }
    if let Some(forwarded) = headers
        .get("x-forwarded-for")
        .and_then(|value| value.to_str().ok())
    {
        for part in forwarded.rsplit(',') {
            if let Ok(ip) = part.trim().parse::<IpAddr>() {
                let ip = ip.to_canonical();
                if !is_private_ip(ip) {
                    return ip;
                }
            }
        }
    }
    if let Some(real) = headers
        .get("x-real-ip")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.trim().parse::<IpAddr>().ok())
    {
        let real = real.to_canonical();
        if !is_private_ip(real) {
            return real;
        }
    }
    peer_ip
}

/// Public addresses are geolocated; private/reserved ranges are labeled 内网.
pub fn is_public_ip(ip: IpAddr) -> bool {
    !is_private_ip(ip) && !is_reserved_ip(ip)
}

fn is_private_ip(ip: IpAddr) -> bool {
    match ip.to_canonical() {
        IpAddr::V4(ip) => {
            ip.is_private() || ip.is_loopback() || ip.is_link_local() || ip.is_unspecified()
        }
        IpAddr::V6(ip) => {
            let segments = ip.segments();
            ip.is_loopback()
                || ip.is_unspecified()
                || (segments[0] & 0xfe00) == 0xfc00
                || (segments[0] & 0xffc0) == 0xfe80
        }
    }
}

fn is_reserved_ip(ip: IpAddr) -> bool {
    match ip.to_canonical() {
        IpAddr::V4(ip) => {
            let octets = ip.octets();
            ip.is_broadcast()
                || ip.is_documentation()
                || octets[0] >= 224
                || (octets[0] == 100 && (64..128).contains(&octets[1]))
        }
        IpAddr::V6(ip) => {
            let segments = ip.segments();
            (segments[0] & 0xff00) == 0xff00 || (segments[0] == 0x2001 && segments[1] == 0x0db8)
        }
    }
}

fn constant_time_eq(left: &[u8], right: &[u8]) -> bool {
    let mut diff = left.len() ^ right.len();
    for (a, b) in left.iter().zip(right) {
        diff |= usize::from(a ^ b);
    }
    diff == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn headers(pairs: &[(&'static str, &str)]) -> HeaderMap {
        let mut headers = HeaderMap::new();
        for (name, value) in pairs {
            headers.insert(*name, value.parse().unwrap());
        }
        headers
    }

    #[test]
    fn ignores_forwarded_headers_from_public_peers() {
        let peer = SocketAddr::from(([203, 0, 113, 9], 5000));
        let headers = headers(&[("x-forwarded-for", "1.2.3.4")]);
        assert_eq!(client_ip(&headers, peer), IpAddr::from([203, 0, 113, 9]));
    }

    #[test]
    fn trusts_proxy_chain_from_local_peer() {
        let peer = SocketAddr::from(([127, 0, 0, 1], 5000));
        let headers = headers(&[("x-forwarded-for", "1.2.3.4, 198.51.100.7")]);
        assert_eq!(client_ip(&headers, peer), IpAddr::from([198, 51, 100, 7]));
    }

    #[test]
    fn skips_private_hops_so_spoofed_entries_lose() {
        let peer = SocketAddr::from(([127, 0, 0, 1], 5000));
        let headers = headers(&[("x-forwarded-for", "9.9.9.9, 198.51.100.7, 127.0.0.1")]);
        assert_eq!(client_ip(&headers, peer), IpAddr::from([198, 51, 100, 7]));
    }

    #[test]
    fn normalizes_ipv4_mapped_peers() {
        let peer: SocketAddr = "[::ffff:198.51.100.7]:5000".parse().unwrap();
        assert_eq!(
            client_ip(&HeaderMap::new(), peer),
            IpAddr::from([198, 51, 100, 7])
        );
    }

    #[test]
    fn classifies_private_and_public_addresses() {
        for private in [
            "10.1.2.3",
            "192.168.1.9",
            "172.16.5.4",
            "::ffff:10.1.2.3",
            "fd00::1",
            "fe80::1",
        ] {
            assert!(
                !is_public_ip(private.parse().unwrap()),
                "{private} must not be geolocated"
            );
        }
        for public in ["1.1.1.1", "2001:4860:4860::8888"] {
            assert!(is_public_ip(public.parse().unwrap()), "{public} is public");
        }
    }

    #[test]
    fn password_comparison_matches_only_identical_values() {
        assert!(constant_time_eq(b"hunter2", b"hunter2"));
        assert!(!constant_time_eq(b"hunter2", b"hunter3"));
        assert!(!constant_time_eq(b"hunter2", b"hunter22"));
    }

    #[test]
    fn reads_session_cookie_among_others() {
        let headers = headers(&[("cookie", "theme=dark; bf_admin=token-value; lang=zh")]);
        assert_eq!(
            cookie_value(&headers, COOKIE_NAME),
            Some("token-value".to_string())
        );
    }
}
