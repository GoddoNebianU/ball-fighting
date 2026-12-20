# Ball Fighting

[简体中文](README.zh-CN.md)

[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PixiJS](https://img.shields.io/badge/PixiJS-8-FF6F61)](https://pixijs.com/)
[![Rust](https://img.shields.io/badge/Rust-1.93+-000000?logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Bun](https://img.shields.io/badge/Bun-1.4-000000?logo=bun&logoColor=white)](https://bun.sh/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vitejs.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

A server-authoritative top-down multiplayer arena. Open the page, land in the online lobby, and fight real players or server-run AI.

- 60Hz authoritative simulation, 30Hz binary snapshots, 60Hz input
- Client-side prediction with replay by server-acknowledged sequence, so high latency does not rubber-band
- Cream, navy and teal interface with four selectable characters and two illustrated islands
- Synthesised sound effects, hit markers, kill stamps, screen shake and spawn protection
- Twin-stick touch controls for phones and tablets, with in-match chat
- Chinese for browsers preferring Chinese, English otherwise. A manual language choice takes priority on later visits
- One-click invite links; hosts can toggle "AI takeover" to let players join a live match

![Lobby with room actions](screenshots/lobby.png)

![A match in progress, with arena and scoreboard HUD](screenshots/gameplay.png)

![Twin-stick touch controls on a phone](screenshots/mobile.png)

## Gameplay

Hosts select the map and mode when creating a room. The base time limit is three minutes.

- **Free-for-all** rewards the first player to 15 kills or the leader at timeout.
- **Team deathmatch** uses a shared target of 15 kills. Friendly fire is off. The leading team wins at timeout. In both deathmatch modes, players respawn after three seconds with 1.5 seconds of protection that ends on attack.
- **Demolition** gives each player one life in a single round. Red holds E at A without firing for three seconds to plant. Blue has 35 seconds to complete a five-second defuse. Red wins on detonation or elimination of blue. Before planting, blue wins by eliminating red or holding until timeout. Eliminated players spectate.

| Weapon           | Damage | Rate / cooldown | Ammo | Notes                                         |
| ---------------- | -----: | --------------: | ---: | --------------------------------------------- |
| Light punch      |     15 |            0.7s |    ∞ | Melee, 190 knockback                          |
| Heavy punch      |     28 |            1.6s |    ∞ | Melee, 340 knockback                          |
| Pistol           |     15 |           0.52s |   12 | 1.3s reload, reliable mid-range               |
| Machine gun      |      3 |          0.095s |   30 | 2s reload, sustained pressure                 |
| Sniper           |     50 |            4.2s |    3 | 4.2s reload, extremely long range             |
| Katana           |     42 |           1.05s |    ∞ | Sweeping melee strike                         |
| Grenade launcher |     55 |            1.8s |    2 | 3.2s reload, blast damage falls with distance |

Summer Isle and Winter Isle have distinct fixed 3840×2400 layouts with coastal paths, mountains, houses and trees. The minimap marks vehicles, allies, the bomb site and the only trading post (yellow diamond). Press E to enter or leave a buggy. Driving increases speed to 1.8× walking speed.

Melee and ranged monsters patrol and attack nearby players. Walk over a monster drop to collect 10 gold. Defeating an opponent transfers all their unspent gold to you. At the central trading post press F to spend 10 gold per upgrade. Each level adds 20% weapon damage, up to three levels. Gold and upgrades reset each match.

When creating a room you can pick the AI difficulty (Easy / Normal / Hard). AI picks targets by line of sight and memory, switches to a suitable weapon, pathfinds around walls, uses cover, leads shots and dodges bullets. Difficulty only changes reaction time, aim error and perception range; it never changes damage or movement speed.

Rooms have "AI takeover" enabled by default: a player entering during a live match takes over an AI (preferring living bots with the fewest kills) and inherits its position, health and score. Choose Take over AI in the room list. Quick match prefers open waiting rooms before replacing a bot in a public match. Hosts can change AI difficulty, takeover and team assignments from Room settings before, during and after a match. Team and demolition matches require at least one player or bot on each side during play. "Invite friends" in the waiting room produces a `?room=<room id>` link that joins the same room when opened; password rooms ask for the password first.

## Controls

| Input            | Action                                               |
| ---------------- | ---------------------------------------------------- |
| `W` `A` `S` `D`  | Move                                                 |
| Mouse            | Aim                                                  |
| Left click / `J` | Attack (hold to keep firing)                         |
| `Space`          | Block                                                |
| `1`–`7`          | Switch weapon                                        |
| E                | Enter or exit buggy, hold to plant or defuse         |
| F                | Upgrade at the trading post                          |
| M                | Toggle minimap                                       |
| Tab              | Hold for live standings                              |
| `R`              | Reload                                               |
| `Enter` / `T`    | In-match chat                                        |
| `Esc`            | Match menu (resume / how to play / settings / leave) |

Click the name row in the lobby to change your name; the input at the bottom sends room chat. The settings panel adjusts sound volume and saves it locally.

### Touch

| Input              | Action                                                           |
| ------------------ | ---------------------------------------------------------------- |
| Left stick         | Move (analogue)                                                  |
| Right stick        | Aim; auto-fire once pushed outward                               |
| "Block" / "Reload" | Hold to activate                                                 |
| Swap               | Open the weapon picker. Selecting a weapon closes it             |
| Top-right menu     | Standings, minimap, chat, settings, fullscreen and host controls |

## Visuals

The lobby groups identity, skins and matchmaking. Room listings show map and mode. Settings contain sound and language. The live leaderboard opens on demand and interaction prompts appear near their targets. See [design notes](DESIGN.md).

## Quick start

```bash
bun install

# Terminal A: Rust authoritative server (port 3000)
bun run server:dev

# Terminal B: Vite frontend (port 8080)
bun run dev
```

Open `http://localhost:8080` and press "Quick match" to join or create a room. The server fills empty seats with AI when the match starts.

## Tech stack

| Layer           | Technology                                               |
| --------------- | -------------------------------------------------------- |
| Frontend        | PixiJS 8 (fully procedural Graphics / Text)              |
| Build           | Vite 8                                                   |
| Language        | TypeScript 7                                             |
| Backend         | Rust 1.93+, Axum, Tokio, native WebSocket                |
| Shared logic    | `shared/sim` movement constants, weapons, protocol types |
| Deployment      | Caddy, systemd, GitHub Actions                           |
| Package manager | Bun (frontend), Cargo (backend)                          |

## Project structure

```text
.
├── backend/
│   ├── Cargo.toml
│   └── src/
│       ├── main.rs          # Axum HTTP/WebSocket, static hosting, health check
│       ├── protocol.rs      # Wire events and payloads
│       ├── room.rs          # Room: 60Hz step + 30Hz snapshots
│       ├── state.rs         # Rooms/sessions/reconnect/broadcast/heartbeat/chat throttle
│       ├── snapshot_codec.rs # Compact binary game:snapshot encoding
│       ├── rng.rs
│       └── sim/             # Authoritative simulation: movement, weapons, collision, pathfinding, AI, health packs
├── shared/
│   ├── sim/                 # Constants, movement, weapons and types used by client prediction
│   └── net/
│       ├── protocol.ts      # WebSocket event and payload types
│       └── snapshotCodec.ts # Binary snapshot decoder, tested against the server encoder
├── src/
│   ├── app/
│   │   ├── audio/           # WebAudio synthesised sound effects
│   │   ├── multiplayer/     # WebSocket client, reconnects, chat history
│   │   ├── screens/lobby/   # Lobby, room list, waiting room
│   │   ├── screens/fighting/network/  # Snapshot rendering, HUD, input, prediction
│   │   └── ui/              # Design tokens, DOM dialogs, language switch
│   ├── engine/              # PixiJS app, navigation, resizing
│   └── main.ts
├── deploy/                  # Caddy / systemd production config
├── scripts/smoke-multiplayer.ts
├── DESIGN.md                # Visual direction, palette, motion and acceptance checks
└── public/
```

## Networking and latency

```text
Client                              Server
  |  player:input (60Hz)              |
  | --------------------------------> |  60Hz fixed-step World.step()
  |                                   |  Weapons/bullets/blocking/health packs/AI/scoring
  |  game:snapshot (30Hz)             |
  | <-------------------------------- |
  |  game:events (one-shot effects)   |
  | <-------------------------------- |
```

- The client only sends input intent; position, damage, ammo and score are all computed by the server.
- On every snapshot the client starts from the server position and replays inputs the server has not acknowledged yet, using `lastProcessedSeq`; inputs advance one step per sent sequence instead of replaying every render frame. Small errors are absorbed smoothly over subsequent frames; larger disagreements snap immediately.
- After a page refresh the client continues from the snapshot's acknowledged sequence, so reconnects do not discard every input as stale.
- Remote players render about 100ms in the past by interpolating buffered server timestamps; gaps extrapolate for at most 250ms before holding, and a delayed burst is caught up by gently speeding up the playhead.
- Snapshots are compact binary frames on both WebTransport and WebSocket fallback (about 1.1KB for six players instead of ~4.3KB of JSON). The HUD timer shows UDP or WS for the active transport, and fallback reasons are logged to the console.
- If the server receives no new input for 500ms it treats the player as standing still; hidden tabs or open menus do not keep moving or firing.
- Disconnects keep the session for 30 seconds: both the waiting room and a live match can resume by token; the character is frozen and damage-immune during the grace period.
- Room chat works in the waiting room and during a match; the server throttles it to one message every 600ms.

## Scripts

```bash
bun run dev            # Vite dev server (8080)
bun run build          # Type check + build into dist/
bun run typecheck      # TypeScript check
bun run test           # Shared simulation unit tests
bun run smoke          # WebSocket end-to-end smoke test (start the backend first)
bun run server:dev     # Rust server (3000)
bun run server:build   # Release binary
bun run server:check   # cargo clippy -D warnings
bun run server:test    # Rust unit tests
bun run format         # Prettier
```

The smoke test covers: create room → second player joins → host starts → AI fills seats → input/movement → bullets spawn → restart blocked while playing → room settings permissions/toggle → mid-match join takes over an AI → joining refused after takeover is disabled → disconnect and reconnect → leave.

## Deployment

Production uses two port numbers.

| Listener  | Purpose                                                                                           |
| --------- | ------------------------------------------------------------------------------------------------- |
| TCP 43223 | Cloudflare Tunnel origin for Caddy, serving the frontend and proxying the admin API               |
| TCP 43224 | Rust serves HTTPS, WSS and health checks directly. Caddy reaches the admin API via loopback HTTPS |
| UDP 43224 | Browsers connect directly to Rust WebTransport on the backend hostname                            |

Use DNS Only for the backend and allow both TCP and UDP on 43224. Deployment installs the DNS-01 certificate, releases the legacy Caddy backend listener and restarts Rust. Certificate renewal triggers a live reload via SIGHUP.

```bash
bun install --frozen-lockfile
bun run build            # VITE_SERVER_URL is injected at build time; unset means same-origin
bun run server:build
```

Runtime environment variables are supplied by the deployment environment and are not hard-coded in docs:

- `PORT` sets the TCP and default UDP port. Set both `TLS_CERT` and `TLS_KEY` in production. Omit both for local HTTP/WS.
- `ALLOWED_ORIGINS`: comma-separated frontend origins; must match the real address or WebSocket upgrades return 403
- `ADMIN_PASSWORD`: when set, enables the `/admin` console; when unset the admin login returns 503 and the game is unaffected
- `GEOIP_ENDPOINT`: batch IP geolocation endpoint, defaults to ip-api.com; a self-hosted service must accept a JSON array of strings and return an array with `status`, `query`, `country`, `regionName`, `city` and `isp`
- `GEOIP_DISABLED=1`: disables only geolocation; the console still lists live connections

Upload `dist/` and the release binary to the target host and configure a supervisor (systemd) and reverse proxy (Caddy) as needed. `deploy/` and `.github/workflows/deploy.yml` in this repo are reference implementations; replace the domain, directories and ports with your own.

### Admin console

With `ADMIN_PASSWORD` set, open `https://<frontend host>/admin/` (`/admin` 308-redirects to the trailing-slash URL). The page is built with the frontend into `dist/admin/`; only `/admin/api/*` is proxied by the edge to the Rust service. The Rust service has no static file routes, so hitting the backend port directly (including by IP) only returns JSON APIs and WebSocket upgrade responses, never HTML. After entering the password you get live connection data:

- Sessions are 12-hour HttpOnly cookies; 10 consecutive wrong passwords from one IP lock it for 5 minutes.
- The page receives a live snapshot every 2 seconds: connections, unique IPs, rooms, uptime, plus each connection's IP, location, ISP, player name, room, online time and RTT.
- Client IP prefers the `X-Forwarded-For` written by the proxy; forwarding headers are trusted only from a loopback or private-network peer, not from direct public connections.
- Geolocation only queries public addresses, caches in memory for 6 hours, and shows "unknown" on failure without affecting live counts. IPs are sent to the configured `GEOIP_ENDPOINT`; the default endpoint uses plain HTTP, so point it at your own HTTPS service if that matters, or set `GEOIP_DISABLED=1` to disable outbound queries entirely.

To run the console in development (two terminals):

```bash
ADMIN_PASSWORD=dev bun run server:dev   # Terminal A: API and WebSocket
bun run dev                             # Terminal B: pages, /admin/api proxied to 3000
# Open http://localhost:8080/admin/
```

### Automatic deployment

`.github/workflows/deploy.yml` listens for CI completion and deploys only when a push reaches `master` and CI is fully green:

- It diffs against the last successful deployment and skips commits that only touch docs.
- It skips stale runs already superseded by a newer green commit.
- Build, upload, restart and health checks must all pass before a deployment counts as successful.

Required repository secrets: `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_KNOWN_HOSTS`, `CLOUDFLARE_API_TOKEN`, `PUBLIC_FRONTEND`, `PUBLIC_BACKEND`, `PUBLIC_ZONE`, `ORIGIN_IP`, plus optional `ADMIN_PASSWORD` (blank leaves the console disabled). Concrete values live only in repository settings; `deploy/render-config.sh` renders them into the ignored `deploy/generated/` at build time.

## Match transport

Room management, chat, match start and results, and session resume stay on WebSocket/TCP. During play, browsers with WebTransport use QUIC datagrams for inputs and compact binary snapshots. Incomplete snapshots expire when a newer frame arrives. A separate ordered QUIC stream delivers combat events reliably over UDP. On failure the server replays unacknowledged events over WebSocket and keeps the match running there with binary snapshots as well.

- The Rust server listens on UDP at the same port number as TCP by default (3000 locally). Set `UDP_PORT` to override it or use `UDP_PORT=0` for TCP only.
- Use HTTPS or localhost. The browser connects directly to the WebSocket hostname on the advertised UDP port. Set `VITE_UDP_HOST` at build time to a directly reachable hostname if the web host is behind a proxy. Allow the UDP port through the firewall and forward it unchanged. The HTTP reverse proxy does not forward these packets.
- Each match or resume gets a one-use ticket and the current certificate fingerprint over WebSocket. The server rotates its short-lived certificate weekly. Unsupported browsers and blocked UDP networks continue on WebSocket.

## Known limitations

- Snapshots are still full-state broadcasts (compact binary, about 1.1KB for six players at 30Hz); very large player or bullet counts would benefit from delta encoding.
- AI is rule-based, does not learn player habits, and difficulty is a fixed tier rather than dynamic matchmaking.
- Players have no physical collision and may overlap (bullets only hit the nearest target).
- Characters are frozen and damage-immune during the disconnect grace period.

## License

MIT
