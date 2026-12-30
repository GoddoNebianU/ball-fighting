# CrazyGames Platform Integration Implementation Plan

> **For agentic workers:** Execute task-by-task with TDD. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add optional CrazyGames SDK/multiplayer compliance to Ball Fighting while keeping the existing self-hosted domain (`bf.lernu.cc`) and build path unchanged.

**Architecture:** Keep the game fully self-hosted by default. A thin platform adapter activates only when the CrazyGames SDK is present (CG build injects the SDK script). `bun run build` keeps absolute Vite paths, URL room links, `location.origin` invite links and no third-party script. `bun run build:cg` emits `dist-cg/` with relative asset paths, the SDK script, platform invite/room flows and instant-multiplayer support. The Rust server remains the game server; it gains generic origin wildcard matching, room privacy metadata, name-length compatibility (CG usernames up to 20 chars) and chat/name profanity filtering.

**Tech Stack:** Vite 8, TypeScript 7, Bun tests, PixiJS, Rust/Axum/Tokio, GitHub Actions.

**Spec:** `https://docs.crazygames.com/requirements/multiplayer/` + `https://docs.crazygames.com/requirements/technical/` + prior analysis. Key constraints: CG hosts static files only; game servers remain ours. CG integration must not break opening the game on its own domain.

## Global Constraints

- Default build behavior on own domain must remain unchanged: same URLs, invite links, room list, no external script.
- No CG API keys are required for client integration; no secrets committed.
- Use paired `[en, zh]` messages in `src/app/messages/`, registered catalogs only.
- Keep TypeScript style: 2 spaces, double quotes, semicolons. Rust: 4 spaces, snake_case, `cargo fmt` + Clippy clean.
- All new behavior gets a test that fails before implementation.
- Rust snapshot codec/protocol binary layout is unchanged; only JSON room payloads gain compatible fields.

## Tasks

### Task 1: Server origin allowlist with wildcard support

**Files:** `backend/src/main.rs`, `backend/src/state.rs`, `backend/src/realtime.rs`, `deploy/ball-fighting.env.template`, `deploy/render-config.sh`

- Replace `HashSet<String>` origin matching with `AllowedOrigins { exact, wildcards }` supporting `scheme://*.domain` patterns.
- Keep localhost defaults and `ALLOWED_ORIGINS` comma parsing; reject non-matching hosts, ports, and bare domains for wildcard entries.
- Update `AppState`, WS handler and WebTransport check to call `.contains(origin)`.
- Template adds `https://*.game-files.crazygames.com` and `https://*.crazygames.com` (and `capacitor://*.crazygames.com`) alongside existing frontend origin.
- Tests: wildcard subdomain matches; bare domain/other suffix/http scheme/path/port do not.

### Task 2: Server room metadata, private rooms, name length, moderation

**Files:** `backend/src/main.rs`, `backend/src/room.rs`, `backend/src/protocol.rs`, `backend/src/state/membership.rs`, `backend/src/state/delivery.rs`, `backend/src/state.rs`, new `backend/src/moderation.rs`, `shared/net/roomMessages.ts`, `shared/net/protocol.ts`

- Add `has_password` to `RoomStatePayload` and `RoomResumedPayload` (JSON only), populate from room; TS `RoomStatePayload` gets `hasPassword` fallback default false.
- Add `is_private` to `GameRoom` (default false, setter/getter); `create_room` reads optional `isPrivate`; `build_room_list` omits private rooms; direct join by room ID still works.
- Raise `MAX_PLAYER_NAME` from 16 to 20 (CG usernames are 6–20 chars), mirror `PLAYER_NAME_MAX = 20` in client.
- Add `moderation.rs: filter_text(&str) -> String` blocking a curated profanity list with ASCII case-insensitive, word-boundary matching (so benign substrings like "Sussex" remain); apply to chat messages, room names, player names. Add unit tests.

### Task 3: Platform adapter layer

**Files:** new `src/app/platform/` (`types.ts`, `crazygames.ts`, `index.ts`, `roomPresence.ts`, `config.ts`, `crazygamesSdk.d.ts`) and tests

- `PlatformAdapter` interface: `isActive`, `init()`, `username`, `isInstantMultiplayer()`, `consumeStartupInvite()`, `onJoinRequest()`, `updateRoom()`, `leftRoom()`, `inviteLink()`, `settings { disableChat, muteAudio }`, `onSettingsChange()`, `gameplayStart/Stop()`.
- `createCrazyGamesPlatform(sdk)` wraps `window.CrazyGames.SDK` with safe guards: `init()`, `game.getUser()` via `user.isUserAccountAvailable`, settings listener, `updateRoom/leftRoom`, `addJoinRoomListener`, `inviteParams`, `inviteLink`, `isInstantMultiplayer`, `gameplayStart/Stop`. Missing SDK or failed init returns inactive no-op adapter.
- `isRoomJoinable({ hasPassword, status, maxPlayers, allowAiTakeover, players })` mirrors server join rules: no password; waiting/finished requires human count < maxPlayers; countdown/playing requires allowAiTakeover and an AI slot.
- `platformRoomUpdate(...)` returns `{ roomId, isJoinable, inviteParams: { roomId } } | null`.
- Tests: fake SDK drives username/settings/room updates/invite link/startup invite consumption; inactive fallback; joinability cases.

### Task 4: Lobby + NetworkClient integration

**Files:** `src/app/multiplayer/NetworkClient.ts`, `src/app/screens/lobby/LobbyScreen.ts`, `src/app/screens/lobby/LobbyUI.ts`, `src/app/screens/lobby/WaitingRoom.ts`, `src/app/screens/lobby/playerName.ts`, `src/app/platform/invite.ts`, `src/main.ts`

- `NetworkClient` tracks `hasPassword`; calls `platform.updateRoom` on room create/join/state/resume and `platform.leftRoom()` on leave/close/clear.
- `main.ts` awaits `platform.init()` before screens; applies mute setting to `userSettings` and subscribes to settings changes.
- Lobby:
  - Start name from `platform.username` when present; hide rename control for platform username; guests keep editable nickname.
  - Apply `platform.consumeStartupInvite()` and `platform.onJoinRequest()`: join `roomId` directly via `net.joinRoom` without waiting for room list or reload; handle errors.
  - Invite link uses `platform.inviteLink({ roomId })` when active, fallback own URL only when inactive.
  - `isInstantMultiplayer`: auto-create a default private room (`mode: "ffa"`, `maxPlayers: 6`, `allowAiTakeover: true`, `isPrivate: true`) without the create dialog.
  - Respect `settings.disableChat`: hide waiting-room chat, refuse sends; re-render on settings change.
- WaitingRoom takes `showChat` flag.

### Task 5: Match integration

**Files:** `src/app/screens/fighting/network/NetworkFightingGame.ts`, `MatchMenu.ts`, `src/app/audio/gameAudio.ts`, `src/app/utils/userSettings.ts`, `src/app/platform/...`

- `gameAudio.setMuted(bool)` overrides all audio without losing user volume; `userSettings.setPlatformMuted(bool)` applies CG `muteAudio`.
- Platform `disableChat`: block opening chat, ignore incoming chat and initial history, close open chat on settings change; menu hides chat action.
- `gameplayStart` when actually playing and not in menu/dialog/game-over; `gameplayStop` on menu open, game over, leaving/dispose, and lobby return.
- `platform.onJoinRequest` during a match stores pending invite, leaves current room and returns to lobby, which auto-joins the invited room.

### Task 6: Build, CI, deployment config, docs

**Files:** `vite.config.ts`, `package.json`, `.gitignore`, `.github/workflows/ci.yml`, `deploy/ball-fighting.env.template`, `README.md`, `README.zh-CN.md`, `index.html` (only if needed)

- `vite.config.ts` takes `{ mode }`: `mode === "crazygames"` → `base: "./"`, define `import.meta.env.VITE_PLATFORM = "crazygames"`, inject `<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>` in head. Default build unchanged.
- Add `"build:cg": "tsc && vite build --mode crazygames --outDir dist-cg"`, ignore `dist-cg`.
- CI builds `build:cg` every run; on push to `master` with `PUBLIC_BACKEND` secret, stamps `revision.txt`, zips `dist-cg` and uploads an artifact.
- `routes.ts` `showPath` becomes a no-op for CG build so iframe URLs never hit missing static paths.
- README + zh README document dual build and server origin config.

### Task 7: Verification

- `bun test`
- `bun run typecheck`
- `bun run build`
- `VITE_PLATFORM=crazygames bun run build:cg` (check relative paths + SDK script + `dist-cg/index.html`)
- `bun run format:check`
- `cargo fmt --manifest-path backend/Cargo.toml -- --check`
- `cargo clippy --manifest-path backend/Cargo.toml --locked -- -D warnings`
- `cargo test --manifest-path backend/Cargo.toml --locked`
- Start local server and `bun run smoke` (or rely on CI smoke if local port conflicts).
