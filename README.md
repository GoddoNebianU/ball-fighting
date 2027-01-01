# Ball Fighting

[Play](https://bf.lernu.cc) · [Alternate site](https://hansolo.best) · [简体中文](README.zh-CN.md)

Pick one of eight classes, join a match or invite friends. Rooms take 2–10 players with optional bots. Requires WebGL 2.

- Free-for-all and team deathmatch end at 15 kills or after three minutes. Highest score wins.
- In Zombie Survival, defend the base through 20 waves in ten minutes.
- Tap a class card or press `1–8` during the three-second respawn countdown to switch classes.

[Lobby](screenshots/lobby-en.jpg) · [Mobile](screenshots/mobile-en.jpg) · [Match](screenshots/match-en.jpg) · [UI guide](DESIGN.md)

## Controls

| Action          | Keyboard and mouse | Touch                 |
| --------------- | ------------------ | --------------------- |
| Move, aim       | WASD, mouse        | Left and right sticks |
| Attack          | Left click or J    | Push right stick      |
| Block, reload   | Space, R           | Block, Reload         |
| Switch weapon   | 1–7                | Swap, then tap a slot |
| Rotate camera   | Q, C or right-drag | Swipe empty space     |
| Interact, shop  | E, F               | Action button, coins  |
| Standings, chat | Tab, Enter or T    | Top-right menu        |
| Menu            | Esc                | Top-right menu        |

When the stick says Release, drag to aim and lift to fire. Drag to × to cancel. Right-click cancels a throw.

### Driving

Hold Block to brake and pivot. Aim independently. Press E to enter or exit. See the [vehicle guide](VEHICLES.zh-CN.md).

### Trading posts and modules

Tap coins to reserve one item. Follow the arrow to buy it at a stall. Tap again to cancel. Death clears the reservation. Equip one attack and one defense module. Swaps keep rank and cooldown. Shopping leaves the match running.

## Wild camps

Free-for-all and team deathmatch each have three camps. The room seed picks the opening creatures. Each kill advances that camp through its own rotation. Gold arcs on the minimap show respawn progress. Anyone can collect dropped coins. Wild kills give no match points.

| Marker      | Rotation                                | Last-hit reward                                                                          | Respawn |
| ----------- | --------------------------------------- | ---------------------------------------------------------------------------------------- | ------- |
| Blue shield | Pallmoth → Widow → Lantern → Puffcap    | +16 shield, capped at 50                                                                 | 14s     |
| Green cross | Splitjaw → Dredger → Bonecrab → Lamprey | +22 HP, capped at full health                                                            | 14s     |
| Purple dot  | Knell ↔ Hydra                           | 50 shield plus barrage for Classic, full mana for casters or lightning for other classes | 38s     |

[All ten creatures](screenshots/wildlife.jpg) · [Hydra in a live match](screenshots/wild-hydra.jpg)

Watch the ground warnings. When the mint ring appears, hit the exposed creature for 35% extra damage. Disengaged monsters return to camp and gradually heal.

- **Pallmoth** leads a three-shot fan. Reverse after the lanes appear. Only one shot per volley can hurt you.
- **Widow** alternates between fencing off the approach and laying silk at your feet. Walk around the ends. The first crossing triggers a knockback.
- **Lantern** hurts anyone facing its flash. Aim away or take cover.
- **Puffcap** seeds a fixed patch of spores. Leave the circle for two seconds before picking up coins.
- **Splitjaw** rushes in a straight line. Sidestep or bait it into a wall for a 1.25s opening.
- **Dredger** reels in the first player in its hook lane. It also guards some free-for-all drops. Defeat the guard and claim the crate in person. The guard grants no direct heal.
- **Bonecrab** deflects 65% of damage from the front. Get behind its pincer arc or hit it during recovery.
- **Lamprey** heals from actual HP drained. Break the link with distance or cover. Shields deny healing.
- **Knell** strikes a ring. Step inside or outside it. At half health or below, it hits the center next.
- **Hydra** bites three times down a line, 0.38s apart. Move sideways to clear all three markers.

## Quick start

```sh
bun install --frozen-lockfile
bun run server:dev  # A · 3000
bun run dev         # B · 8080
```

Open [localhost:8080](http://localhost:8080). Check touch controls at [/scripts/smoke-touch.html](http://localhost:8080/scripts/smoke-touch.html).

### Where to make changes

- [Lobby](src/app/screens/lobby) — LobbyScreen handles navigation, LobbyUI composes the menu, CharacterPicker updates previews and WaitingRoom manages roster and chat. [Shared UI](src/app/ui) owns dialogs and theme. Pair English and Chinese in [messages](src/app/messages).
- [Match](src/app/screens/fighting/network) — Battlefield schedules model draws, BattleCamera tracks players, aimGuide computes aim and combatFeedback routes effects. hudLayout positions DOM and Pixi elements. matchResult ranks players.
- [Room messages](shared/net/roomMessages.ts) are validated before NetworkClient caches them. RoomSession holds per-tab reconnect credentials. RoomPresence reports connection changes.
- [Server](backend/src) — room owns a room. The state modules membership, delivery and tasks handle players, fan-out and loops. [Simulation](backend/src/sim) decides positions, damage and currency. [Shared rules](shared/sim) support prediction.

### Scripts

```sh
bun run typecheck
bun run format:check
bun test
bun run server:test
bun run server:check
bun run smoke
```

Start the backend before smoke tests. Use `bun run ai:cycle` for class matchups and `bun run ai:maps` for map reports. See [AI balance](AI-BALANCE.md) and [scripts](package.json).

## Match transport

The server simulates at 60 Hz and sends binary snapshots at 30 Hz. Clients replay unacknowledged inputs after lastProcessedSeq. Rooms and chat use WebSocket. Matches use WebTransport for inputs, snapshots and events with WebSocket fallback. Snapshot v14 carries wild attack origins, targets and timing. Deploy matching client and server builds.

## Deployment

`bun run build` writes static files to dist. `bun run server:build` builds Rust. Set VITE_SERVER_URL at build time or use the same origin. The [CrazyGames build](docs/crazygames/README.md) writes dist-cg.

- Vercel and the Caddy tunnel origin on TCP 43223 serve the same frontend. Include both sites in [ALLOWED_ORIGINS](deploy/ball-fighting.env.template).
- Enable [Web Analytics](https://vercel.com/docs/analytics/quickstart) in the Vercel project before deploying. The production client on both sites and Vercel deployment URLs counts lobby, room list, waiting room and match views. Page paths omit room IDs, queries and fragments. Local development and CrazyGames skip analytics. Caddy forwards the script and pageviews to `analytics.bf.lernu.cc`. Keep this [Vercel project domain](https://vercel.com/docs/domains/working-with-domains/add-a-domain) on a DNS-only CNAME to the target in Vercel Domains. A proxy [can affect unique visitor and country estimates](https://vercel.com/docs/analytics/troubleshooting).
- Rust listens directly on TCP and UDP 43224. Set PORT and supply both TLS_CERT and TLS_KEY. UDP_PORT defaults to PORT. Set it to 0 to disable UDP. Set VITE_UDP_HOST to a directly reachable host behind a proxy.

### Admin console

Set ADMIN_PASSWORD to enable `/admin/`. The frontend proxies `/admin/api/*` to Rust. Sessions use 12-hour HttpOnly cookies. Ten consecutive failures lock an IP for five minutes. Forwarded headers are trusted only from local and private peers.

Public IPs go to ip-api.com over HTTP by default. Results are cached for six hours. Set GEOIP_DISABLED=1 to stop outbound lookups or GEOIP_ENDPOINT to use a compatible HTTPS batch endpoint.

### Automatic deployment

The [deployment workflow](.github/workflows/deploy.yml) runs after green master pushes, skipping docs-only changes and superseded builds. Backend health checks precede frontend deployment. Store secrets in repository settings. The [render script](deploy/render-config.sh) generates local configuration.

`VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_KNOWN_HOSTS`, `CLOUDFLARE_API_TOKEN`, `PUBLIC_FRONTEND`, `PUBLIC_BACKEND`, `PUBLIC_ZONE`, `ORIGIN_IP`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`.

## License

The project code uses the [MIT license](LICENSE).

Music and sound effects come from [Mindustry v146](https://github.com/Anuken/Mindustry/tree/v146) by Anuken and contributors. See the [upstream GPL v3 license](public/audio/GPL-3.0.txt), [audio credits and modifications](public/audio/CREDITS.txt) and [model credits](public/models/CREDITS.txt).
