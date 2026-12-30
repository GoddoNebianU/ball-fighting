# CrazyGames submission — prepared metadata

Status checked 2026-12-30:

- Draft: `Ball Fighting` (Basic Launch), id `ac16dc81-c3be-422f-be70-4bd42635ceea`
- Uploaded build: `5fd17353-0156-4da7-81ba-0f10ce6fc3c8` (revision `b29f3f85df673f77969e27655cd374b2d5465836`, 53 files, ~23.5 MiB)
- Upload step saved; QA preview tested:
  - Instant Multiplayer creates a private FFA room directly (2–10 players, min 2 / max 10)
  - Invite link button works and produces a CrazyGames invite URL
  - SDK detected: Get User, Invite Link, Update multiplayer room, Room join listener, Mute audio support, Gameplay Start/Stop
  - Disable Chat setting hides waiting-room chat
- Portal blocks QA → Details → Submit until submissions reopen on 2027-01-10 (portal shows `submissionBlocked`; no Continue button).

## Details step copy

**Game name:** Ball Fighting

**Short description / tagline (if asked):**
Fast top-down multiplayer arena battles with eight characters, seven-weapon loadouts, vehicles and three game modes. Play with friends or AI.

**Description:**
Ball Fighting is a fast, server-authoritative top-down multiplayer arena for up to 10 players. Join a public room, invite friends to a private lobby, or play with AI teammates and opponents. Choose from eight characters with distinct weapons and abilities, fight across two islands, shop at trading posts, drive or ride ten vehicles, and use cover, airdrops and map objectives to win.

Modes:

- Free-for-all — first to 15 eliminations wins.
- Team deathmatch — shared 15-kill target on Ember Strait with drawbridges and team assignments.
- Zombie Survival — hold the Stormwatch base through 20 escalating waves.

Play in English or Chinese with keyboard and mouse, or twin-stick touch controls on phones and tablets. No account or download is needed. Room invites, private lobbies and AI takeover let friends join mid-match.

**Controls:**
Desktop:

- WASD — move / steer
- Mouse — aim
- Left click or J — fire (hold; release to throw grenades)
- Right click — cancel grenade throw
- Space — block / brake
- 1–6 — select weapon or ability
- E — enter/exit vehicle, search chest, interact
- F — open shop or reserve item
- Q / C or right-drag — rotate camera
- Tab — hold for live standings
- R — reload
- Enter / T — in-match chat
- Esc — match menu

Touch:

- Left stick — move / throttle and steer
- Right stick — aim / fire / use equipment
- On-screen buttons — block, interact, shop, reserve, brake

**Category (suggested):** Action / Shooter / Multiplayer (pick what the portal offers; Shooter or Multiplayer is closest)
**Tags (suggested, max 5 total):** Multiplayer, PvP, Shooter, 3D, Survival

**Tools used:** Custom code with TypeScript, PixiJS, Three.js, Vite and Rust (Axum/Tokio); AI coding assistant. Choose the closest available options plus "other" if needed.

**Platforms / options already set in portal:**

- HTML5, supports mobile devices, orientation BOTH (landscape + portrait)
- Online multiplayer, lobby size 2–10
- Private lobbies supported
- Instant multiplayer launches in a private lobby
- CrazyGames mute-audio setting supported
- Save progress: No (no persistent game progression; match state resets each match)

## Media ready to upload in Details

| Portal field    | File                                 | Spec                                                                         |
| --------------- | ------------------------------------ | ---------------------------------------------------------------------------- |
| Cover 16:9      | `media/covers/cover-landscape.jpg`   | 1920×1080 JPEG, 541 KB                                                       |
| Cover 2:3       | `media/covers/cover-portrait.jpg`    | 800×1200 JPEG, 204 KB                                                        |
| Cover 1:1       | `media/covers/cover-square.jpg`      | 800×800 JPEG, 221 KB                                                         |
| Landscape video | `media/videos/preview-landscape.mp4` | 1920×1080, 16.0 s, 30 FPS, H.264 High, 18 MB, no audio, cover as first frame |
| Portrait video  | `media/videos/preview-portrait.mp4`  | 1080×1620, 16.5 s, 30 FPS, H.264 High, 13 MB, no audio, cover as first frame |

## Remaining steps after 2027-01-10

1. In portal: `Upload` → `Go to QA` → continue once QA result is available.
2. `Details`: paste description/controls, choose category and 1–5 tags, tools used, upload 3 covers and 2 videos, set orientation.
3. `Submit`; wait for CrazyGames review, then Basic Launch / Full Launch as selected.
