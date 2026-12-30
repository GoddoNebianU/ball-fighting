# Repository Guidelines

## Project Structure

- `src/main.ts` starts the PixiJS client. Screens live in `src/app/screens/`, reusable UI in `src/app/ui/`, and engine utilities in `src/engine/`. Pair English and Chinese strings as `[en, zh]` in `src/app/messages/`. Register each catalog in `src/app/i18n.ts` and `i18n.test.ts`.
- `backend/src/sim/` owns authoritative gameplay. Edit handcrafted maps in `backend/src/sim/map/`. `room.rs` owns a room. `state.rs` routes commands to `state/membership.rs`, `state/delivery.rs` and `state/tasks.rs`.
- `shared/sim/` contains TypeScript prediction rules and types. Spawn selection belongs to Rust. Keep room message schemas in `shared/net/roomMessages.ts` and validate before updating NetworkClient caches.
- Keep screen orchestration separate from model drawing, aiming math and dialog forms. See the README for module ownership. Before adding dependencies, check existing coverage and compare the production build. Run `bunx knip --include dependencies,unlisted,files,exports` to investigate unused code.
- `public/` contains static assets and global CSS. Follow `DESIGN.md` and reuse tokens from `src/app/ui/theme.ts`.

## Gameplay and Rendering

- Clients send inputs and intentions. The server decides positions, damage, currency and world state. Reconcile client prediction with authoritative snapshots and events.
- Keep TypeScript prediction, unlock rules and shared constants aligned with Rust. Change both snapshot codecs, protocol versions and matching fixture bytes together when the binary layout changes.
- Use `cameraScaleForViewport` with logical CSS dimensions from `app.screen` to preserve `WORLD_VIEW_AREA` across displays. Device pixel ratio affects rendering resolution only.
- Use the same server map for the battlefield, minimap, movement prediction and aiming.

## Task Guides

Read only the sections relevant to the change.

- [Cross-client and server changes](.agents/skills/ball-fighting-dev/SKILL.md) covers snapshots, events, matchmaking and multiplayer verification.
- For subsystem rules, go directly to [vehicles](.agents/skills/ball-fighting-dev/references/vehicles.md), [weapons and touch controls](.agents/skills/ball-fighting-dev/references/weapons.md) or [rendering](.agents/skills/ball-fighting-dev/references/rendering.md).
- [Maps and collisions](.agents/skills/authoritative-sim-content/SKILL.md) covers spawns, pickups, pathfinding and line of sight.
- [CrazyGames submission](docs/crazygames/README.md) covers the platform build, portal upload/QA checks, media and current submission state.

## Local Development and Builds

Run commands from the repository root with Bun and Rust installed.

- `bun install --frozen-lockfile` installs dependencies and configures Git hooks.
- `bun run server:dev` starts the Rust server on port 3000. Run `bun run dev` in another terminal for Vite.
- `bun run typecheck` checks strict TypeScript. `bun run build` checks types and bundles the client into `dist/`.
- `bun run server:build` builds the release server with locked dependencies.

## Coding Style

Use two spaces, double quotes, and semicolons in TypeScript. Use PascalCase for classes and their files, camelCase for functions, and UPPER_SNAKE_CASE for constants. Use four spaces and snake_case for Rust modules and functions.

Run `bun run format:check` for Prettier, `cargo fmt --manifest-path backend/Cargo.toml` for Rust formatting, and `bun run server:check` for Clippy. CI treats Clippy warnings as errors.

## Testing

Place Bun tests beside source files as `*.test.ts`. Add Rust regression cases to the relevant module’s `#[cfg(test)]` block or `backend/src/sim/world/tests/` for gameplay. Run `bun test` and `bun run server:test`. CI has no numeric coverage threshold.

With the server running, use `bun run smoke` for multiplayer flows. For touch changes, open `/scripts/smoke-touch.html` through Vite and verify both firing modes.

## Commits and Pull Requests

Follow recent history with an imperative subject such as `fix: scale ram knockback by speed`. Use `feat:`, `fix:`, `test:`, or `perf:` as appropriate.

Describe the player-visible change, link related issues, and list checks run. Include screenshots for visual changes and flag any client/server compatibility concerns.
