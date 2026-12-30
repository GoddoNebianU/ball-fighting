# CrazyGames submission

Submission state checked on 2026-12-30.

## Current state

- Portal entry: **Ball Fighting**, Basic Launch draft `ac16dc81-c3be-422f-be70-4bd42635ceea`.
- Uploaded draft build: `5fd17353-0156-4da7-81ba-0f10ce6fc3c8`, built from `b29f3f85df673f77969e27655cd374b2d5465836` (53 files, ~23.5 MiB).
- Upload step is saved. The portal pauses new game submissions from **21 Dec to 10 Jan**; while paused the QA preview has `submissionBlocked=true`, so QA cannot finish and Details/Submit stay locked. Reopen on **2027-01-10**.
- The public listing is not live yet (`https://www.crazygames.com/game/ball-fighting` returns 404).
- Web links: [bf.lernu.cc](https://bf.lernu.cc) · [hansolo.best](https://hansolo.best).

## Build and server

- `bun run build` stays the default self-hosted build; `bun run build:cg` writes `dist-cg/` with relative asset paths, the SDK v3 script, platform room/invite/instant-multiplayer flows and no URL deep links.
- CI uploads `crazygames-build-<sha>.zip` on green `master` pushes when `PUBLIC_BACKEND` is set. For local QA, set `VITE_SERVER_URL=https://<backend-host>:43224 bun run build:cg`.
- CrazyGames hosts static files only; the game keeps using the Rust backend. Allowed origins live in `deploy/ball-fighting.env.template` and include `https://*.game-files.crazygames.com`, `https://*.crazygames.com` and `capacitor://*.crazygames.com`.
- Confirm the live backend revision and WS origin allowlist before uploading. `curl https://<backend-host>:43224/health` returns the running revision.

## Portal upload workflow

Use the reusable `crazygames-publish` skill and `firefox-marionette` with the logged-in profile (`developer.crazygames.com`, `www.crazygames.com`).

1. Download the latest CI artifact and verify `revision.txt` matches `master`.
2. In **Upload**, click **Delete all files**, then upload the extracted folder with `firefox-marionette/upload_dir.py 'input[type=file][webkitdirectory]' dist`. Uploading a zip through the hidden multiple input did not persist in testing; folder upload did.
3. Keep the multiplayer options as configured: mobile supported, orientation BOTH, online multiplayer, lobby size 2–10, private lobbies, instant multiplayer starts a private lobby, SDK mute-audio support, no progress save.
4. Save and verify the new build files in the portal (Apollo cache `GameBuild:<id>.files` or the Upload file list).

## QA preview checks

`Go to QA` opens `www.crazygames.com/<locale>/preview/<submission-id>?gameBuildId=<build-id>&qaTool=true...`. The game runs in two nested `#game-iframe` frames; use `firefox-marionette/frame_eval.py '#game-iframe,#game-iframe' 'return ...'` to inspect it.

Verified on build `5fd17353`:

- Instant Multiplayer creates a private FFA waiting room directly.
- Invite Friends opens an invite URL through the SDK.
- Disable Chat hides waiting-room chat.
- SDK functionality indicators green: Get User, Invite Link, Update multiplayer room, Room join listener, Mute audio support, Gameplay Start/Stop.
- Backend WebSocket reachable; server `/health` reports the room while previewing.

When submissions reopen, click through QA to generate the QA result; keep testing on real iOS/Android devices for the mobile-smoothness requirement. Screenshots and videos are intentionally 16–17 seconds of real gameplay with no audio and the cover as the first frame.

## Details and media

Copy-ready fields are in [`submission.md`](submission.md). Media lives under `media/`:

| Field             | File                                 | Spec                                                     |
| ----------------- | ------------------------------------ | -------------------------------------------------------- |
| Cover 16:9        | `media/covers/cover-landscape.jpg`   | 1920×1080 JPEG                                           |
| Cover 2:3         | `media/covers/cover-portrait.jpg`    | 800×1200 JPEG                                            |
| Cover 1:1         | `media/covers/cover-square.jpg`      | 800×800 JPEG                                             |
| Landscape preview | `media/videos/preview-landscape.mp4` | 1920×1080, 16.0 s, 30 FPS, H.264 High, yuv420p, no audio |
| Portrait preview  | `media/videos/preview-portrait.mp4`  | 1080×1620, 16.5 s, 30 FPS, H.264 High, yuv420p, no audio |

Portal validation additionally requires a category, 1–5 tags, tools used, description (up to 10,000 characters), controls, and all three covers plus both videos. Details validation lives in the portal bundle; fill the actual options shown in the portal when it reopens.

## Environment note

The local Firefox profile routes traffic through `127.0.0.1:7890` and only bypasses `.lernu.cc`. The CrazyGames build currently points at `ws.hansolo.best:43224` (same backend as `ws.bf.lernu.cc`), so QA preview in that profile stalls at "连接中" unless `.hansolo.best` is added to the temporary profile's `network.proxy.no_proxies_on` (or `NO_PROXY_HOSTS=hansolo.best` is passed to `firefox_session.sh`). Do not edit the user's live Firefox profile solely for this.
