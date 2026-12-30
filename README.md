# Ball Fighting

[Play online](https://bf.lernu.cc) · [简体中文](README.zh-CN.md)

[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PixiJS](https://img.shields.io/badge/PixiJS-8-FF6F61)](https://pixijs.com/)
[![Rust](https://img.shields.io/badge/Rust-1.93+-000000?logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Bun](https://img.shields.io/badge/Bun-1.4-000000?logo=bun&logoColor=white)](https://bun.sh/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vitejs.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

A server-authoritative top-down multiplayer arena. Open the page, land in the online lobby, and fight real players or server-run AI.

- 60Hz authoritative simulation, 30Hz binary snapshots, 60Hz input
- Client-side prediction with replay by server-acknowledged sequence, so high latency does not rubber-band
- Cream, navy and teal interface with eight selectable characters and a 3D battlefield with two islands
- Constant-area camera: every resolution, pixel density and aspect ratio shows the same amount of arena
- Synthesised sound effects, hit markers, kill stamps, screen shake and spawn protection
- In-match notice feed for kills, room joins/leaves and disconnects
- Trading posts with reservations, two module slots, supplies and ten vehicles
- Eldritch monsters, choppable trees, enterable houses and searchable chests
- Twin-stick touch controls for phones and tablets, including throttle-and-steer driving, with in-match chat
- Chinese for browsers preferring Chinese, English otherwise. A manual language choice takes priority on later visits
- One-click invite links; hosts can toggle "AI takeover" to let players join a live match

![Ice left by the Stormcaller’s Frost Lock at the bridge](screenshots/frost-en.jpg)

| Character selection                              | Create a room                             |
| ------------------------------------------------ | ----------------------------------------- |
| ![Character selection](screenshots/lobby-en.jpg) | ![Create a room](screenshots/room-en.jpg) |

## Gameplay

Use a WebGL 2 browser. Snapshot version 12 carries modules, cooldowns, bounties, shield restock times, reload deadlines, monster altitude, summon ownership, concentration, seals and weapon poses. Deploy the client and server together.

Hosts select the game mode when creating a room. The base time limit is three minutes.

- **Free-for-all** rewards the first player to 15 kills or the leader at timeout.
- **Team deathmatch** uses a shared target of 15 kills. Friendly fire is off. The leading team wins at timeout. In both deathmatch modes, players respawn after three seconds with 1.5 seconds of protection that ends on attack.
- **Zombie Survival** puts all players and bots on one team. Hold the east bridgehead for 20 waves within ten minutes. Zombies advance from the west in three lanes. Each breach costs 10 of the base’s 100 HP. Clear the last wave before time runs out with the base still standing. Players respawn after three seconds. There are no starting vehicles or harvestable trees.

All characters start with 180 HP. During the respawn countdown, click or tap a character card or use 1–8 to change class. Classic has seven slots, Fire Mage has six and the others have five.

| Class       | Attacks 1–5                                                | Tactics                                                                                                                           |
| ----------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Ninja       | Shuriken / Shadow Thrust / Whirlwind / Shadow Cut / Recall | Guard with a blade and parry in the first 240 ms. Step behind a foe before recalling stars.                                       |
| Ranger      | Longbow / Splitshot / Backstep / Pierce / Trip Mine        | Charge up to a second to pierce lines. Mine a retreat route and jump away.                                                        |
| Berserker   | Cleave / Grapnel Axe / Blood Rite / Reap / Breach          | Charge a shockwave. Block on grapple impact to reel foes in. Hold to spin, leap to execute and rush through cover.                |
| Paladin     | Maul / Atonement / Oath / Rebuke / Intercept               | Maul consumes seals in a ring. Oath redirects 40% for 5s until cover or 360 range breaks it. Hold Intercept then release to bash. |
| Druid       | Seedthorn / Vine Lash / Bloom / Trample / Leech            | Grapple to seeds. Your guardian pursues Leech targets. Mark a spot to rush there, stomp, sprout seeds and shield nearby allies.   |
| Stormcaller | Bank Shot / Storm Line / Frost Lock / Chain / Discharge    | Bank shots plant up to four nodes. Route Storm Line and Chain through them or detonate them with Discharge.                       |

Frost Lock suspends hostile projectiles for 2.2 seconds, then leaves slippery ice for four seconds. Trample grows vines for four seconds, reducing walking speed to 35%. Both sides are affected. The newest patch takes priority. Fireball and Meteor can clear the patches.

The server samples physical swings through time and sends their pose and reach. Each target can be struck once per swing. Blast falloff uses 3D distance including elevation. Explosions can launch targets. Falls exceeding 100 units incur landing damage. Magic missiles use 3D A* and jerk-limited guidance to climb over or steer around cover.

Concentration costs 10 gold at a shop and lasts 12 seconds. Bless raises personal weapon damage by 20%, Stoneskin reduces incoming damage by 30% on foot and Haste shortens personal cooldowns by 25%. Choosing another replaces the current effect. Losing at least 30 HP in one hit or dying ends concentration.

Pick the **Fire Mage** in the lobby to use a staff with six spells. Press 1–6 or tap Swap to select. They share 100 mana and recover 10 per second. The mage respawns with full mana.

| Key | Spell         | Mana | Effect                                                                                     |
| --- | ------------- | ---: | ------------------------------------------------------------------------------------------ |
| 1   | Fireball      |   35 | Explodes and leaves ground fire for 3.5s.                                                  |
| 2   | Magic Missile |   24 | Three guided shots. Hold for a steerable flame cone at 5 mana per 0.2s.                    |
| 3   | Cinder        |    6 | Applies burn and drops 18 mana for either side for 3s.                                     |
| 4   | Fire Wall     |   40 | Place a line of fire for 3.5s. Flames deal 6 damage and add a burn every half second.      |
| 5   | Burnout       |   15 | Detonate nearby burning foes in sequence for 12 area damage per stack, up to three stacks. |
| 6   | Meteor        |   55 | After 1.45s, strike and spread nearby flames you placed.                                   |

Mages cannot buy grenade barrages. Chests give lightning or overflow gold, and the titan grants a shield and full mana. Tank drivers still operate the mounted cannon.

Classic starts with a pistol. Keys 1–6 select standard weapons. Key 7 deploys two orbiting drones whose shots converge 410 units ahead. Walls can obstruct either drone.

| Weapon           | Damage | Rate / cooldown | Ammo | Notes                                                              |
| ---------------- | -----: | --------------: | ---: | ------------------------------------------------------------------ |
| Shotgun          | 7 × 12 |           0.90s |    5 | 2.15s reload, seven pellets across a 26° fan                       |
| Pistol           |     25 |           0.36s |   12 | 1.25s reload, reliable mid-range, 495 knockback                    |
| Machine gun      |      7 |          0.105s |   30 | 1.9s reload, sustained pressure, 165 push per shot                 |
| Sniper           |     90 |           2.35s |    3 | 46 damage below 200 units of bullet travel, 3.6s reload, 1680 push |
| Katana           |     45 |           0.49s |    ∞ | 15% faster movement while equipped, 270 push                       |
| Grenade launcher |    102 |            1.8s |    2 | 3s reload, 860ms delay plus travel time, radial 1080 push          |
| Tank cannon      |     80 |           2.30s |    ∞ | Tank only; explosive 1620 knockback shell                          |

The machine gun spreads from ±3.2° to ±6° during a burst. The pistol spreads ±3.25° and the sniper ±0.55°.

Rotate with Q/C, right-drag or swipe horizontally outside the sticks. The minimap stays visible until disabled in Settings. Each building has four damage zones. Destroying one opens the walls and drops anyone standing above it.

Each mode has its own 3200 × 2100 battlefield. On touchscreens, tap the nearby action button for E.

- **Free-for-all · Tideway Market** has five crossings linked by a central walkway. Every other drop has a guardian. Kill it before collecting the crate.
- **Team deathmatch · Ember Strait** has three fixed crossings and two drawbridges. Press E on a yellow pad to lower the span for 12 seconds. The light turns orange for the last three seconds. The bridge waits for the central section to clear.
- **Zombie Survival · Stormwatch** has three routes to the eastern base. A charged coil stuns nearby zombies for 2.6 seconds. Press E to recharge it between waves. Picking up a drop also restores 10 base health. Larger squads face denser waves and tougher late enemies. Watch for flank switches in waves 16 and 18, runners overtaking armored zombies in 17 and 19, and a three-lane assault with brutes on multiple bridges in wave 20.

Drops are announced five seconds in advance. Approach on foot to claim one within 14 seconds of landing. Supplies restore up to 35 HP and 32 shield. The team arsenal gives Classic a barrage charge and other classes a lightning charge. Walk or stand in brush around a pine to hide from distant enemies. Attacking or taking a hit reveals you. Blind shots can still hit.

Press E at a yellow ladder to climb or descend, at an apartment roof anchor to ride the one-way cable to the warehouse, or inside a building to loot its chest once for 10–18 gold. Destroying either anchor section cuts the cable. Health packs rotate through eight stations, skipping occupied spots. The minimap shows allies, vehicles, shops and objectives. In Zombie Survival it also marks the base and approaching zombies.

At a trading post, press F and select Vehicles. Filter the [ten vehicles](VEHICLES.zh-CN.md) by type. The driver uses Fire to operate the equipment. Passengers keep their own weapons. Cargo and cooldowns stay with the vehicle.

Free-for-all and team deathmatch start with eight vehicles and three monsters (Star Spawn, Deep One and Shoggoth). Four eldritch trees can be chopped with melee or bullets: each drops two coins (20 gold) and regrows after 40 seconds. Walk over monster and tree drops to collect 10 gold per coin.

### Trading posts and modules

Press F or tap Reserve to plan one purchase. Follow the arrow to a striped stall to auto-buy when you have enough gold. Select the same item to cancel or another to replace it. Death cancels the reservation. During setup and between zombie waves you can buy on the ground anywhere except for vehicles, which require a stall. Combat continues while shopping.

Start with 10 gold and earn 5 every 20 seconds while connected, even while waiting to respawn. Death leaves your wallet intact. Eliminations award 8 plus a bounty of 4, 8 or 12 for ending a streak of two, three or at least four. Tab shows bounties. In team deathmatch, other teammates who hit the victim's HP or shield in the last six seconds earn 4 each. Claiming an airdrop or repairing a coil pays 5. Zombie kills pay 2.

Equip one attack module and one defense module. Each slot costs 10 to fill and 20 to upgrade. Swapping costs 5 and keeps rank and cooldown. The values below show ranks one and two. Upgrades persist through respawns. The HUD level sums both module ranks, firepower and vitality.

| Module   | Effect                                                                                                   | Cooldown |
| -------- | -------------------------------------------------------------------------------------------------------- | -------- |
| Siphon   | Hit within 160 on foot for 8 / 14 shield                                                                 | 3.5s     |
| Siege    | Hit from 320 or more on foot for 8 / 14 extra damage and stronger knockback                              | 3.5s     |
| Pursuit  | Hit a target at half HP or less on foot to gain 2 / 3 Overdrive charges when empty                       | 10s      |
| Brace    | Block on foot to cancel that hit's knockback and gain 1 / 2 Overdrive charges                            | 6s       |
| Lifeline | Survive a hit on foot with at most 35% HP to gain 24 / 38 shield                                         | 20s      |
| Relay    | Kills, drops and coil repairs grant 14 / 22 shield to you and the closest ally missing shield within 360 | 8s       |

Firepower adds 8% weapon damage per level for 10, 20 and 30 gold. Two vitality upgrades cost 15 each and add 25 HP. Spend 10 to fill a 50-point shield once every 12 seconds or 15 for eight attacks with 40% shorter cooldowns. Both skills below cost 20 per charge and stack to three each. Chests award a random charge alongside the gold, or 20 bonus gold when full.

- **Rolling barrage** turns your next grenade into five staggered blasts. Select 6 and hold the left mouse button or J to aim. Release to lob over cover or right-click to cancel. On touch, drag the right stick to choose distance and direction. Release to throw or drag to × to cancel.
- **Chain lightning** marks up to three enemies or monsters within 530 units on pressing block. Dodge the warning circles before the lightning hits after 580 ms.
- **Elite Shoggoth** has 540 HP. Move out of its slam within 850 ms. It drops 60 gold and grants the killer a full shield and one barrage charge. It returns after 45 seconds.

- **Buggy (20 gold)** — nimble two-seat car with responsive steering; both the driver and passenger can fire their own weapons while riding, and moving into enemies rams and launches them away.
- **Horse (15 gold)** — solo ground mount with high agility; the rider can fire personal weapons and ram enemies while moving, but takes 15% more damage.
- **Tank (40 gold)** — sluggish, high-inertia armored vehicle (takes 55% damage, resists knockback) that can pivot slowly; the driver fires a vehicle cannon with Attack instead of personal weapons and can ram enemies while moving.
- **Helicopter (30 gold)** — two-seat flying vehicle that can yaw in place and ignores terrain obstacles; both crew can fire their own weapons and it rams enemies while flying. It has 12 seconds of fuel; when empty both riders are forced to land and the helicopter must refuel (4 seconds) before reuse.

Every vehicle has its own durability shown in the HUD while riding. The vehicle absorbs hits for both occupants. At zero durability it ejects them safely without blast damage. Ground vehicles at ramming speed knock down trees. Direct explosive hits clear trees and rocks until the next round. Vehicles have chassis heading, speed and inertia: they accelerate, brake, coast and steer instead of strafing, and each kind handles differently. Moving vehicles ram players and wild monsters on contact; faster impacts launch targets farther along the vehicle's actual direction of travel, and sustained contact keeps pushing an overlapping target ahead of the bumper instead of passing through it. Ram damage to monsters scales with impact speed, shoggoths take less knockback, and kills still drop coins and respawn the monster. Each kind has its own damage, knockback and cooldown, and ram impacts cost some vehicle speed (friendly crews and protected targets are safe). Vehicles on the map can be shared: press E near a free seat to drive or ride, and E again to exit. A passenger is promoted to driver if the driver leaves. Exiting as driver applies the handbrake and resets the vehicle's motion; if a passenger is promoted, the vehicle keeps its current speed and turn rate. Killing the last crew drops the vehicle, and an unoccupied vehicle stays stopped. Gold, shop upgrades and vehicles reset each match; max-health upgrades persist through respawns within a match.

Each bot rolls one of eight classes independently at kickoff and on mid-match refill. Duplicates are allowed. Respawns keep the class and restarts reroll it. Hosts can set all bots to Easy, Normal or Hard, choose Mixed to cycle through the three tiers, or adjust individual AI numbers in [Create room](screenshots/ai-mixed.jpg) and [Room settings](screenshots/ai-settings.jpg). Vacancies fill in AI number order. Reserve numbers keep their settings for future refills.

AI picks targets by line of sight and memory, switches to a suitable weapon, pathfinds around walls, uses cover, leads shots and dodges bullets. Difficulty adjusts reaction, perception, aim, prediction, judgment and defense without changing weapon damage or movement speed. Bots rotate through five styles by seed and team slot. Assault pushes forward, marksmen maintain distance, brawlers close in, support favors sustained fire and area damage, and skirmishers change direction more often. Weapon choice considers cover, visible enemy groups, motion and the time lost to misses and reloads.

With AI takeover enabled, AI inherits a departing player’s slot during play after explicit leave or reconnect expiry. The lobby uses /, the list /rooms and live games `/rooms/<id>/play`. Legacy ?room= links still work.

Rooms have "AI takeover" enabled by default: a player entering during a live match takes over an AI (preferring living bots with the fewest kills) and inherits its position, health and score. Choose Take over AI in the room list. Quick match joins public waiting rooms first, then public live matches that allow AI takeover; if no joinable room exists it opens the create-room dialog with mode, capacity, AI difficulty, takeover and password choices instead of silently creating a default room. Hosts can change AI difficulty, takeover and team assignments from Room settings before, during and after a match. Only team deathmatch supports team assignments and requires at least one player or bot on each side during play. "Invite friends" in the waiting room produces a `/rooms/<room id>` link that joins the same room when opened; password rooms ask for the password first.

## Controls

| Input               | Action                                                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `W` `A` `S` `D`     | Move on foot; while driving, sets the desired movement direction (throttle and steering are derived from chassis heading) |
| Mouse               | Aim (while riding, aims the crew weapon independently of the chassis)                                                     |
| Left click / `J`    | Hold to fire. Release to throw grenades. Right-click cancels a throw.                                                     |
| `Space`             | Block                                                                                                                     |
| `1`–`6`             | Select a slot                                                                                                             |
| E                   | Enter/exit a vehicle or seat; search a house chest                                                                        |
| F                   | Open the shop or reserve an item                                                                                          |
| Q / C or right-drag | Rotate the camera                                                                                                         |
| Tab                 | Hold for live standings                                                                                                   |
| `R`                 | Reload                                                                                                                    |
| `Enter` / `T`       | In-match chat                                                                                                             |
| `Esc`               | Match menu (resume / how to play / settings / leave)                                                                      |

Click the name row in the lobby to change your name; the input at the bottom sends room chat. The settings panel adjusts master and music volumes and saves it locally.

### Driving

`W` `A` `S` `D` and the left stick only describe the direction you want to move, like on foot. Each tick the game projects that world-space direction onto the chassis: the component along the nose becomes throttle (positive forward, negative braking/reverse), while the sideways component steers toward the stick direction. Steering uses angular acceleration and speed-dependent authority, and the mouse/right stick still aims and fires your crew weapon independently. Each kind has its own acceleration, braking, top speed, steering rate and inertia — buggies are nimble, tanks are sluggish but can pivot slowly, horses are agile, and helicopters can yaw in place and fly over obstacles. Reversing steers opposite to forward motion, collisions with obstacles or the arena edges slow the vehicle, and vehicles cannot strafe sideways. Moving vehicles ram both players and wild monsters; faster hits launch targets farther in the direction of travel, and continuing to drive into them keeps pushing them forward. Tank drivers use the tank cannon while all other crew use their own weapons. Exit a vehicle with `E` (or the Exit button): a passenger is promoted and keeps the coasting speed, while an empty vehicle engages the handbrake and stops.

### Touch

| Input              | Action                                                                                                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Left stick         | Desired movement direction (analogue); while driving, projected onto chassis heading to derive throttle and steering                                                                                   |
| Right stick        | Aim toward the nearest enemy in a weapon-specific cone. Push to fire. When the stick says Release, aim and lift to fire. Drag farther to adjust placement. Hold Pierce to charge. Drag to × to cancel. |
| "Block" / "Reload" | Hold to activate                                                                                                                                                                                       |
| Swap               | Open the available choices for your character. Tap a slot to select it                                                                                                                                 |
| Top-right menu     | Standings, chat, settings, fullscreen and host controls                                                                                                                                                |

On a rooftop, point the right stick toward an enemy on screen. A gold ring marks the lock. Without a target, guns aim down toward the ground. Occupants directly below the roof remain protected.

## Lobby and match

Pick one of eight classes to preview its appearance and play style. Select your nickname to edit it. Quick match looks for a public waiting room first, then an AI seat in an active match. If neither is available, the room form opens. Language and volume settings are shared across the lobby and match menu.

[Desktop](screenshots/lobby-en.jpg) · [Mobile](screenshots/mobile-en.jpg) · [Design notes](DESIGN.md)

## Quick start

```bash
bun install

# Terminal A: Rust authoritative server (port 3000)
bun run server:dev

# Terminal B: Vite frontend (port 8080)
bun run dev
```

Open `http://localhost:8080` and press "Quick match" to join a joinable public room (including AI-takeover live matches), or pick a mode in the create-room dialog when none is available. The server fills empty seats with AI when the match starts.

## Tech stack

| Layer           | Technology                                               |
| --------------- | -------------------------------------------------------- |
| Frontend        | Three.js (WebGL 2) + PixiJS 8 HUD                        |
| Build           | Vite 8                                                   |
| Language        | TypeScript 7                                             |
| Backend         | Rust 1.93+, Axum, Tokio, native WebSocket                |
| Shared logic    | `shared/sim` movement constants, weapons, protocol types |
| Deployment      | Vercel (static frontend), Caddy, systemd, GitHub Actions |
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
│       ├── state.rs         # Connections, command routing and shared state
│       ├── state/           # Membership, delivery and async tasks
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

### Where to make changes

- [roomMessages.ts](shared/net/roomMessages.ts) defines Valibot schemas and derives types for lists, roster changes, room state and chat. NetworkClient decodes these before caching and notifying views. Binary snapshots have their own decoder.
- LobbyScreen coordinates navigation, LobbyUI composes the menu and CharacterPicker updates the preview. Lucide supplies icons. DomModal uses focus-trap for focus management. RoomDialogs and SettingsDialogs own their forms.
- Battlefield owns instance batches and frame lifecycle. PlayerModels, VehicleModels and BuildingModels draw entities. aimGuide computes projections for AimLine to draw. combatFeedback turns simulation events into audio, effects and HUD updates.
- The server uses rand for new match seeds and rng.rs for seeded simulation. See state/membership.rs for binding and reconnects, delivery.rs for fan-out and tasks.rs for heartbeats, grace periods and match loops.
- RoomSession keeps reconnect credentials for the current tab and falls back to memory when storage is blocked. WaitingRoom renders the roster and chat. RoomPresence reports connection changes during play.
- Add paired English and Chinese strings in [messages](src/app/messages). The catalog test checks for duplicate keys and mismatched placeholders.
- BattleCamera tracks the player and keeps shake out of aiming. VitalsPanel draws player status. matchResult ranks scores for GameOverOverlay. Vite splits Three.js core and WebGL into separate chunks loaded with the battle screen.
- [Simulation types](backend/src/sim/types) separate actors, vehicles, environment, events and snapshots. Add regression cases in [world/tests](backend/src/sim/world/tests) alongside the relevant mechanic.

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
- Remote players use a 100–200 ms buffer that adapts to snapshot jitter. Playback can slow down to rebuild the buffer or speed up after a burst. Prediction stops after 250 ms without a fresh player sample.
- Bullet positions interpolate between snapshots and extrapolate for up to 50 ms. Only the server decides hits and removes bullets.
- The timer panel shows render FPS, WebSocket round-trip time, snapshot arrival jitter and the actual simulation steps per second in this room. The server reports timing every two seconds. Missing samples appear as `--`.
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

The smoke test covers: create room with mode → second player joins → host starts → AI fills seats and distinct vehicle kinds spawn → input/movement → bullets spawn → restart blocked while playing → room settings permissions/toggle → mid-match join takes over an AI → joining refused after takeover is disabled → disconnect and reconnect → leave.

### Class training and balance

Run `bun run ai:cycle` to measure all 28 class pairings before and after evolving skill preferences and engagement distances. The default run uses eight generations with nine training seeds each, 60 duel seeds per difficulty and 24 mixed-tier team seeds per pairing. Validation uses separate seeds. Run `bun run ai:retrain` to save a winning candidate for the next server build. See the [balance report and reproduction command](AI-BALANCE.md). The six-weapon and team experiments below run separately.

Run `bun run ai:evaluate` for duels, pairs and eight-player free-for-all matches. Use `bun run ai:autobalance` to write a proposed catalog to `backend/target/autobalance.json` without changing live rules. Run `bun run ai:bench` to measure throughput and set `AI_THREADS` to limit concurrency.

### Offline AI duels

Run `bun run ai:arena` for 3,780 duels with seeds 1–10. Increase the sample with `ARENA_SEEDS=50 bun run ai:arena`. Policy comparisons give both sides the same weapon across all six weapons. Weapon comparisons give both sides the same policy across Rush, Kite and Strafe. Each pairing starts 100, 350 and 750 units apart and swaps sides with the same seed.

Scores average 1 for a win, 0 for a loss and 0.5 for simultaneous deaths or a 15-second timeout. Check timeout counts and scores by distance before interpreting the rankings. These controllers share predictive aim and fight without cover or supplies. Use results to flag matchups for investigation in live play. Extend `Policy` and `POLICIES` in `backend/src/sim/world/arena.rs` to enter another controller.

Run `bun run ai:survival` to simulate Zombie Survival for each room size from 2 to 10 with random bot classes. It reports wins, average winning time and remaining base HP, timeouts and losses by wave. Set `AI_MAP_SEEDS` to change the default of 32 matches per size.

Run `AI_MAP_SEEDS=128 bun run ai:maps` to play 128 matches per mode and open `backend/target/map-survey.html` for interactive heatmaps. Raw rounds are in `map-survey.json` beside it. The default is 16 seeds per mode. Set `AI_THREADS` to limit CPU use. Deploy client and server together for the new map and field events.

Run `bun run ai:balance` on Ember Strait at all three difficulties. For each of 10 seeds per tier, each fixed loadout faces a free-switching team on both sides. A separate game lets both teams switch freely. Games last 24 seconds. The fixed team's cumulative score differential appears as `margin`. Set `AI_TEST_SEEDS` to vary the sample size and `AI_BALANCE_SECONDS=180` for full games up to the score or time limit.

The `free` columns cover unrestricted games. They report living time holding the weapon, attacks, attacks hitting at least one other player, hit percentage, kills, kills per 100 attacks, average distance from firing position to victim at impact, PvP damage events summed by amount and damage per equipped second. Attacks include swings and shots at wildlife. Multiple pellets or blast victims count once for accuracy and separately for damage and distance. Damage includes overkill. A dash indicates a zero denominator.

### Training and difficulty evaluation

Run `bun run ai:train` for 2v2 team training on Strait. Each of four generations compares the incumbent and four mutations on paired seeds, tuning aggression, engagement distance, lead and dodge. Then 80 episodes of tabular Q-learning pit the team against frozen copies of itself, past policies and stock bots. Once per second the team uses injury, visible contact and separation to choose default behavior, cover, healing, regrouping or a weapon switching bias. Rewards combine changes in team score differential and relative health and death costs with the final result.

Each game covers the first 24 seconds. Equal scores count as draws. Evaluation swaps sides on 20 held-out seeds and reports cumulative score differential as `margin`. All candidates face stock Normal bots. Easy and Hard retain their original lead and dodge settings. Every level retains its reaction time and aim noise. Human difficulty still needs playtesting.

Scale up with `AI_GENERATIONS=8 AI_EPISODES=200 AI_TEST_SEEDS=50 bun run ai:train`. Each training run overwrites `backend/target/ai-model.json`. Reload it with `AI_EVAL_ONLY=1 bun run ai:train`. Training hooks compile only in tests. Live servers never load this file.

## Deployment

Production uses two port numbers.

| Listener  | Purpose                                                                                           |
| --------- | ------------------------------------------------------------------------------------------------- |
| TCP 43223 | Cloudflare Tunnel origin for Caddy (VPS warm-standby frontend and local admin proxy)              |
| TCP 43224 | Rust serves HTTPS, WSS and health checks directly. Caddy reaches the admin API via loopback HTTPS |
| UDP 43224 | Browsers connect directly to Rust WebTransport on the backend hostname                            |

Vercel serves the static frontend (`vercel.json` rewrites SPA deep links to `/index.html` and proxies `/admin/api/*` to the Rust listener on TCP 43224). `bf.lernu.cc` uses a DNS Only CNAME in Cloudflare pointing at Vercel's recommended target, so browsers load assets from Vercel and open WebSocket / WebTransport directly to `ws.bf.lernu.cc`. CI also uploads the same `dist/` to the VPS so Caddy on TCP 43223 keeps a matching warm standby; rolling back is repointing the `bf.lernu.cc` CNAME to its original `<tunnel-id>.cfargotunnel.com` record with proxy enabled.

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

Deployment runs the VPS backend update first and deploys the prebuilt frontend (`vercel build` then `vercel deploy --prebuilt --prod`) only after the VPS health checks pass, keeping client and server on the same revision. Required repository secrets: `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_KNOWN_HOSTS`, `CLOUDFLARE_API_TOKEN`, `PUBLIC_FRONTEND`, `PUBLIC_BACKEND`, `PUBLIC_ZONE`, `ORIGIN_IP`, `VERCEL_TOKEN` (a team- or project-scoped token created on Vercel's Account Tokens page, not a `vercel login` OAuth session token), `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`, plus optional `ADMIN_PASSWORD` (blank leaves the console disabled). Concrete values live only in repository settings; `deploy/render-config.sh` renders them into the ignored `deploy/generated/` at build time.

## Match transport

Room management, chat, match start and results, and session resume stay on WebSocket/TCP. During play, browsers with WebTransport use QUIC datagrams for inputs and compact binary snapshots. Incomplete snapshots expire when a newer frame arrives. A separate ordered QUIC stream delivers combat events reliably over UDP. On failure the server replays unacknowledged events over WebSocket and keeps the match running there with binary snapshots as well.

- The Rust server listens on UDP at the same port number as TCP by default (3000 locally). Set `UDP_PORT` to override it or use `UDP_PORT=0` for TCP only.
- Use HTTPS or localhost. The browser connects directly to the WebSocket hostname on the advertised UDP port. Set `VITE_UDP_HOST` at build time to a directly reachable hostname if the web host is behind a proxy. Allow the UDP port through the firewall and forward it unchanged. The HTTP reverse proxy does not forward these packets.
- Each match or resume gets a one-use ticket and the current certificate fingerprint over WebSocket. The server rotates its short-lived certificate weekly. Unsupported browsers and blocked UDP networks continue on WebSocket.

## Known limitations

- Snapshots are still full-state broadcasts (compact binary, about 1.1KB for six players at 30Hz); very large player or bullet counts would benefit from delta encoding.
- AI combines combat rules with offline-trained class weights. It does not learn player habits. Hosts set the difficulty of each bot.
- Players have no physical collision and may overlap (bullets only hit the nearest target).
- Characters are frozen and damage-immune during the disconnect grace period.

## License

MIT

BGM — Exhilarate · Electrodoodle · Kick Shock · Five Armies — Kevin MacLeod · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [Audio credits](public/audio/CREDITS.txt) · [Model credits](public/models/CREDITS.txt)
