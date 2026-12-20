//! Each match gets a one-use WebTransport ticket over its existing WebSocket.
//! Only inputs and probes travel upstream. Downstream snapshots may expire,
//! while one ordered QUIC stream carries events independently of snapshots.
use std::{collections::VecDeque, sync::Arc, time::Duration};

use serde::Deserialize;
use serde_json::json;
use tokio::{sync::mpsc, time::timeout};
use wtransport::{endpoint::IncomingSession, Connection, Endpoint, Identity, ServerConfig};

use crate::{
    protocol::wire,
    sim::types::MoveInput,
    state::{AppState, ServerState, SocketHandle, SocketMessage},
};

const TIMEOUT: Duration = Duration::from_secs(3);
const MAX_PENDING: usize = 64;
const CHUNK: usize = 1100;

pub struct Advertisement {
    port: u16,
    hash: [u8; 32],
}

fn config(port: u16) -> (ServerConfig, Advertisement) {
    let identity = Identity::self_signed(["localhost"]).expect("valid WebTransport identity");
    let hash = *identity.certificate_chain().as_slice()[0].hash().as_ref();
    // Bound the stale datagram backlog if the downstream link saturates.
    let mut transport = wtransport::config::QuicTransportConfig::default();
    transport.datagram_send_buffer_size(64 * 1024);
    let config = ServerConfig::builder()
        .with_bind_default(port)
        .with_custom_transport(identity, transport)
        .build();
    (config, Advertisement { port, hash })
}

pub fn start(state: Arc<AppState>, port: u16) {
    if port == 0 {
        return;
    }
    let (initial, ad) = config(port);
    let endpoint = match Endpoint::server(initial) {
        Ok(endpoint) => endpoint,
        Err(error) => {
            eprintln!("UDP {port} unavailable, using WebSocket: {error}");
            return;
        }
    };
    println!("WebTransport UDP {port}");
    state.inner.lock().unwrap().advertisement = Some(ad);
    tokio::spawn(async move {
        // Browser-pinned certificates have a maximum lifetime of 14 days.
        let mut rotate = tokio::time::interval(Duration::from_secs(7 * 86400));
        rotate.tick().await;
        loop {
            tokio::select! {
                incoming = endpoint.accept() => {
                    tokio::spawn(serve(state.clone(), incoming));
                }
                _ = rotate.tick() => {
                    let (next, ad) = config(port);
                    if endpoint.reload_config(next, false).is_ok() {
                        state.inner.lock().unwrap().advertisement = Some(ad);
                    }
                }
            }
        }
    });
}

impl ServerState {
    pub fn offer(&mut self, id: &str) {
        let (Some(ad), Some(socket)) = (&self.advertisement, self.sockets.get_mut(id)) else {
            return;
        };
        let ticket = uuid::Uuid::new_v4().to_string();
        socket.ticket = Some(ticket.clone());
        let data =
            json!({"port": ad.port, "hash": ad.hash, "path": format!("/play/{id}/{ticket}")});
        let _ = socket
            .tx
            .send(SocketMessage::Text(wire("game:transport", &data)));
    }

    pub fn stop_transport(&mut self, id: &str) {
        if let Some(socket) = self.sockets.get_mut(id) {
            socket.fallback();
        }
    }
}

pub struct Lane {
    connection: Connection,
    events: mpsc::Sender<String>,
    pending: VecDeque<(u64, String)>,
    serial: u64,
    frame: u32,
    ready: bool,
}

impl Drop for Lane {
    fn drop(&mut self) {
        self.connection.close(0u32.into(), b"end");
    }
}

impl Lane {
    fn snapshot(&mut self, bytes: &[u8]) -> bool {
        let count = bytes.len().div_ceil(CHUNK);
        if count == 0 || count > 56 {
            return false;
        }
        self.frame = self.frame.wrapping_add(1);
        // Big endian frame id, fragment index, fragment count, payload bytes.
        let mut packet = Vec::with_capacity(CHUNK + 6);
        for (index, bytes) in bytes.chunks(CHUNK).enumerate() {
            packet.clear();
            packet.extend(self.frame.to_be_bytes());
            packet.extend([index as u8, count as u8]);
            packet.extend(bytes);
            if self.connection.send_datagram(&packet).is_err() {
                return false;
            }
        }
        true
    }

    fn event(&mut self, text: &str) -> bool {
        if self.pending.len() >= MAX_PENDING {
            return false;
        }
        self.serial += 1;
        let line = format!("[{},{}]\n", self.serial, text);
        if self.events.try_send(line.clone()).is_err() {
            return false;
        }
        self.pending.push_back((self.serial, line));
        true
    }
}

impl SocketHandle {
    pub fn snapshot(&mut self, bytes: &[u8]) {
        if let Some(lane) = self.lane.as_mut().filter(|lane| lane.ready) {
            if lane.snapshot(bytes) {
                return;
            }
            self.fallback();
        }
        let _ = self.tx.send(SocketMessage::Binary(bytes.to_vec()));
    }

    pub fn event(&mut self, text: &str) {
        if let Some(lane) = self.lane.as_mut().filter(|lane| lane.ready) {
            if lane.event(text) {
                return;
            }
            self.fallback();
        }
        let _ = self.tx.send(SocketMessage::Text(text.to_owned()));
    }

    pub fn fallback(&mut self) {
        self.ticket = None;
        if let Some(mut lane) = self.lane.take() {
            // A stream write is not a delivery receipt. Replay unconfirmed
            // events before subsequent WS traffic, including game:over.
            for (_, line) in lane.pending.drain(..) {
                let _ = self.tx.send(SocketMessage::Text(format!(
                    r#"{{"event":"game:replay","data":{line}}}"#
                )));
            }
        }
    }
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Packet {
    Probe { ack: u64, ready: bool },
    Input { seq: i64, input: MoveInput },
}

async fn serve(state: Arc<AppState>, incoming: IncomingSession) {
    let Ok(Ok(request)) = timeout(TIMEOUT, incoming).await else {
        return;
    };
    let path = request.path().to_owned();
    let Some((id, ticket)) = path.strip_prefix("/play/").and_then(|p| p.split_once('/')) else {
        return request.not_found().await;
    };
    let valid = request
        .origin()
        .is_some_and(|o| state.allowed_origins.contains(o))
        && state
            .inner
            .lock()
            .unwrap()
            .sockets
            .get(id)
            .is_some_and(|s| s.ticket.as_deref() == Some(ticket));
    if !valid {
        return request.forbidden().await;
    }
    let Ok(Ok(connection)) = timeout(TIMEOUT, request.accept()).await else {
        return;
    };
    let (tx, mut rx) = mpsc::channel::<String>(MAX_PENDING);
    {
        let mut st = state.inner.lock().unwrap();
        let Some(socket) = st.sockets.get_mut(id) else {
            return;
        };
        if socket
            .ticket
            .take_if(|expected| expected == ticket)
            .is_none()
            || socket.lane.is_some()
        {
            return;
        }
        socket.lane = Some(Lane {
            connection: connection.clone(),
            events: tx,
            pending: VecDeque::new(),
            serial: 0,
            frame: 0,
            ready: false,
        });
    }
    let writer = async {
        let Ok(opening) = connection.open_uni().await else {
            return;
        };
        let Ok(mut stream) = opening.await else {
            return;
        };
        while let Some(line) = rx.recv().await {
            if stream.write_all(line.as_bytes()).await.is_err() {
                break;
            }
        }
    };
    let reader = async {
        while let Ok(Ok(bytes)) = timeout(TIMEOUT, connection.receive_datagram()).await {
            let mut st = state.inner.lock().unwrap();
            let Some(socket) = st.sockets.get_mut(id) else {
                break;
            };
            if !socket.allow_inbound(std::time::Instant::now()) {
                continue;
            }
            let Some(lane) = socket.lane.as_mut() else {
                break;
            };
            if lane.connection.stable_id() != connection.stable_id() {
                break;
            }
            match serde_json::from_slice::<Packet>(&bytes) {
                Ok(Packet::Probe { ack, ready }) => {
                    if connection.send_datagram([0]).is_err() {
                        break;
                    }
                    lane.ready |= ready;
                    while lane.pending.front().is_some_and(|(seq, _)| *seq <= ack) {
                        lane.pending.pop_front();
                    }
                }
                Ok(Packet::Input { seq, input }) => {
                    lane.ready = true;
                    st.input(id, seq, &input);
                }
                _ => {}
            }
        }
    };
    tokio::select! { _ = writer => {}, _ = reader => {} }
    let mut st = state.inner.lock().unwrap();
    if let Some(socket) = st.sockets.get_mut(id) {
        if socket
            .lane
            .as_ref()
            .is_some_and(|l| l.connection.stable_id() == connection.stable_id())
        {
            socket.fallback();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use wtransport::{endpoint::ConnectOptions, ClientConfig};

    #[tokio::test]
    async fn ticket_datagrams_stream_and_failover() {
        timeout(Duration::from_secs(5), exercise_transport())
            .await
            .unwrap();
    }

    async fn exercise_transport() {
        let state = AppState::new(
            crate::allowed_origins(),
            crate::AdminAuth::from_env(),
            false,
        );
        let (cfg, ad) = config(0);
        let server = Endpoint::server(cfg).unwrap();
        let port = server.local_addr().unwrap().port();
        let client = Endpoint::client(
            ClientConfig::builder()
                .with_bind_default()
                .with_server_certificate_hashes([ad.hash.into()])
                .build(),
        )
        .unwrap();
        let (tx, mut ws) = mpsc::unbounded_channel();
        state.register_socket("test", tx, "127.0.0.1".parse().unwrap());
        ws.recv().await.unwrap();
        let ticket = {
            let mut st = state.inner.lock().unwrap();
            st.advertisement = Some(ad);
            st.offer("test");
            st.sockets["test"].ticket.clone().unwrap()
        };
        ws.recv().await.unwrap();
        let service = state.clone();
        let accept = tokio::spawn(async move {
            loop {
                tokio::spawn(serve(service.clone(), server.accept().await));
            }
        });
        let options =
            ConnectOptions::builder(format!("https://127.0.0.1:{port}/play/test/{ticket}"))
                .add_header("origin", "http://localhost:8080")
                .build();
        let conn = client.connect(options.clone()).await.unwrap();
        conn.send_datagram(br#"{"ack":0,"ready":true}"#).unwrap();
        conn.receive_datagram().await.unwrap();
        assert!(client.connect(options).await.is_err());
        {
            let mut st = state.inner.lock().unwrap();
            let socket = st.sockets.get_mut("test").unwrap();
            socket.snapshot("x".repeat(CHUNK + 1).as_bytes());
            socket.event("{}");
        }
        let mut parts = [
            conn.receive_datagram().await.unwrap(),
            conn.receive_datagram().await.unwrap(),
        ];
        parts.sort_by_key(|bytes| bytes[4]);
        assert_eq!(&parts[0][..6], &[0, 0, 0, 1, 0, 2]);
        assert_eq!(&parts[1][..], &[0, 0, 0, 1, 1, 2, b'x']);
        let mut events = conn.accept_uni().await.unwrap();
        let mut line = [0; 7];
        events.read_exact(&mut line).await.unwrap();
        assert_eq!(&line, b"[1,{}]\n");
        conn.send_datagram(br#"{"ack":1,"ready":true}"#).unwrap();
        conn.receive_datagram().await.unwrap();
        {
            let mut st = state.inner.lock().unwrap();
            let socket = st.sockets.get_mut("test").unwrap();
            socket.event("{}");
            socket.fallback();
            socket.snapshot(b"final");
        }
        let SocketMessage::Text(replay) = ws.recv().await.unwrap() else {
            panic!()
        };
        let replay: serde_json::Value = serde_json::from_str(&replay).unwrap();
        assert_eq!(replay["event"], "game:replay");
        assert_eq!(replay["data"][0], 2);
        assert!(matches!(ws.recv().await,Some(SocketMessage::Binary(bytes)) if bytes==b"final"));
        accept.abort();
    }
}
