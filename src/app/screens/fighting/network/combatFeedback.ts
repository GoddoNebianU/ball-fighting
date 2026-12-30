import { elevation, sectionAt } from "@shared/sim/terrain";
import type { SnapshotIndex } from "./SnapshotIndex";
import type { Battlefield } from "./Battlefield";
import type { GameMap, SimEvent } from "@shared/sim/types";
import {
  FIRE_WALL,
  SEAL,
  CHAIN,
  DISCHARGE,
  FIREBALL,
  VEHICLE_RAM_WEAPON_INDEX,
  getWeapon,
} from "@shared/sim/weapons";

import { gameAudio } from "../../../audio/gameAudio";
import { localizedPlayerName, t, type TranslationKey } from "../../../i18n";

import type { NetworkEffects } from "./NetworkEffects";
import type { NetworkHud } from "./NetworkHud";
import { NETWORK_THEME } from "./NetworkTheme";

import type { RoomPlayerInfo } from "@shared/net/protocol";
interface FeedbackFrame {
  field: Pick<Battlefield, "impact" | "collapse">;
  effectLayer: NetworkEffects;
  hud: Pick<
    NetworkHud,
    "flashDamage" | "pushNotice" | "showHitmarker" | "showKillConfirm"
  >;
  index: Pick<SnapshotIndex, "player">;
  players: readonly RoomPlayerInfo[];
  map: GameMap | null;
  yaw: number;
  localPlayerId: string | null;
  lastLocalShotPreviewAt: number;
  applyShake(intensity: number, duration: number): void;
}

export function presentCombatEvents(
  events: readonly SimEvent[],
  frame: FeedbackFrame,
) {
  const {
    field,
    effectLayer,
    hud,
    index,
    players,
    map,
    yaw,
    localPlayerId,
    lastLocalShotPreviewAt,
    applyShake,
  } = frame;
  for (const event of events) {
    switch (event.type) {
      case "trade":
        if (event.playerId === localPlayerId) {
          hud.pushNotice(
            t("shop.receipt", {
              name: t(`shop.${event.item}.name`),
              n: event.cost,
            }),
          );
          gameAudio.play("pickup");
        }
        break;
      case "reward":
        if (event.playerId === localPlayerId)
          hud.pushNotice(
            t(`shop.reward.${event.reason}`) +
              "  +" +
              t("shop.gold", { gold: event.gold }),
          );
        break;
      case "cast_path": {
        const start = effectPoint(yaw, ...event.from),
          end = effectPoint(yaw, ...event.to);
        effectLayer.castPath(start, end, event.weaponIndex, event.hop);
        if (
          event.hop === 0 &&
          (event.weaponIndex === CHAIN || event.weaponIndex === DISCHARGE)
        )
          gameAudio.play("thunder", {
            x: event.from[0],
            y: event.from[1],
            volume: 0.45,
          });
        break;
      }
      case "damage": {
        field.impact(event.targetId, event.x, event.y);
        // Rigs and rams share a damage source. Scale by impact so repeated
        // flame ticks and glancing contacts don't shake like a head-on hit.
        const vehicleHit = event.weaponIndex === VEHICLE_RAM_WEAPON_INDEX;
        const impact = Math.min(1, event.amount / 54);
        const color = getWeapon(event.weaponIndex).projectileColor;
        const hitLocal = event.targetId === localPlayerId;
        const hitByLocal = event.attackerId === localPlayerId;
        effectLayer.spawnHitSpark(
          ...effectPoint(
            yaw,
            event.x,
            event.y,
            (index.player(event.targetId)?.z ?? 0) + 32,
          ),
          color,
        );

        if (hitLocal) {
          const local = index.player(localPlayerId);
          const attacker = index.player(event.attackerId);
          const angle =
            local && attacker
              ? Math.atan2(attacker.y - local.y, attacker.x - local.x) - yaw
              : null;
          hud.flashDamage(angle);
          applyShake(
            vehicleHit ? 12 * impact : 7,
            vehicleHit ? 0.1 + 0.22 * impact : 0.22,
          );
          gameAudio.play("hurt", { volume: 0.8 });
        }
        if (hitByLocal) {
          hud.showHitmarker();
          if (vehicleHit && impact >= 0.25) applyShake(6 * impact, 0.2);
          gameAudio.play("hit", {
            x: event.x,
            y: event.y,
            volume: 0.75,
          });
        } else if (!hitLocal) {
          gameAudio.play("hit", { x: event.x, y: event.y, volume: 0.35 });
        }
        break;
      }
      case "death": {
        const victim = index.player(event.playerId);
        effectLayer.spawnDeathBurst(
          ...effectPoint(yaw, event.x, event.y, victim?.z),
          victim?.color ?? NETWORK_THEME.colors.danger,
        );
        if (event.playerId === localPlayerId) {
          gameAudio.play("death", { volume: 0.9 });
        } else {
          gameAudio.play("death", { x: event.x, y: event.y, volume: 0.6 });
        }

        if (event.killerId === localPlayerId) {
          hud.showHitmarker(true);
          hud.showKillConfirm(event.victimName);
          gameAudio.play("kill", { volume: 0.9 });
          applyShake(5, 0.18);
        }
        if (event.playerId === localPlayerId) {
          applyShake(10, 0.34);
        }
        const victimName = localizedPlayerName(event.victimName);
        const killerName =
          event.killerId && event.killerName
            ? localizedPlayerName(event.killerName)
            : "";
        hud.pushNotice(
          killerName
            ? t("hud.killFeedEntry", { killer: killerName, victim: victimName })
            : t("hud.killFeedEnv", { victim: victimName }),
          event.killerId === localPlayerId || event.playerId === localPlayerId
            ? "danger"
            : "info",
        );
        break;
      }
      case "respawn":
        effectLayer.spawnPickup(...effectPoint(yaw, event.x, event.y));
        gameAudio.play(
          event.playerId === localPlayerId ? "respawn" : "pickup",
          { x: event.x, y: event.y, volume: 0.6 },
        );
        break;
      case "shot":
      case "melee": {
        // Local fire is previewed on the input frame; server confirmation only
        // fills in remote players so a shot never flashes twice.
        const localPreviewed =
          event.weaponIndex < FIRE_WALL &&
          event.weaponIndex !== SEAL &&
          event.playerId === localPlayerId &&
          performance.now() - lastLocalShotPreviewAt < 220;
        if (localPreviewed) break;

        effectLayer.spawnMuzzleFlash(
          ...effectPoint(
            yaw,
            event.x,
            event.y,
            (index.player(event.playerId)?.z ?? 0) + 32,
          ),
          event.aim,
          event.weaponIndex,
        );
        gameAudio.play(event.type === "shot" ? "shot" : "melee", {
          weaponIndex: event.weaponIndex,
          x: event.x,
          y: event.y,
          volume: 0.7,
        });
        break;
      }
      case "deflect": {
        const z = index.player(event.playerId)?.z ?? 0;
        effectLayer.spawnHitSpark(
          ...effectPoint(yaw, event.x, event.y, z + 32),
          event.reflected ? 0xffd467 : 0x76eaff,
        );
        gameAudio.play("parry", {
          ...event,
          volume: event.reflected ? 0.85 : 0.45,
        });
        break;
      }
      case "impact": {
        if (
          event.weaponIndex === 6 ||
          event.weaponIndex === 7 ||
          event.weaponIndex === FIREBALL
        ) {
          effectLayer.explosion(
            ...effectPoint(yaw, event.x, event.y),
            event.weaponIndex === 7 ? 175 : 155,
          );
          gameAudio.play("crash", event);
        }
        const color = getWeapon(event.weaponIndex).projectileColor;
        effectLayer.spawnHitSpark(...effectPoint(yaw, event.x, event.y), color);
        break;
      }
      case "vehicle_out_of_fuel": {
        const owner =
          index.player(event.playerId) ??
          players.find((p) => p.id === event.playerId);
        hud.pushNotice(
          t("hud.vehicleOutOfFuel", {
            name: owner ? localizedPlayerName(owner.name) : event.playerId,
          }),
          "warning",
        );
        break;
      }
      case "vehicle_destroyed": {
        effectLayer.explosion(...effectPoint(yaw, event.x, event.y), 190);
        gameAudio.play("crash", {
          x: event.x,
          y: event.y,
          volume: 0.9,
        });
        if (
          localPlayerId !== null &&
          event.occupantIds.includes(localPlayerId)
        ) {
          applyShake(12, 0.36);
        }
        hud.pushNotice(
          t("hud.vehicleDestroyed", {
            name: localizedPlayerName(event.playerName || "?"),
            vehicle: t(`vehicle.${event.kind}` as TranslationKey),
          }),
          "danger",
        );
        break;
      }
      case "elite_slain": {
        hud.pushNotice(
          t(
            event.lightning
              ? "ninja.elite"
              : event.mage
                ? "mage.elite"
                : "hud.elite",
            {
              name: localizedPlayerName(event.playerName),
            },
          ),
          "warning",
        );
        effectLayer.explosion(...effectPoint(yaw, event.x, event.y), 210);
        gameAudio.play("crash", event);
        break;
      }
      case "strike_landed": {
        const roof = map?.houses.find(
          (h) =>
            Math.abs(h.x - event.x) < h.width / 2 &&
            Math.abs(h.y - event.y) < h.height / 2 &&
            h.integrity[sectionAt(h, event.x, event.y)],
        );
        const impact = effectPoint(yaw, event.x, event.y, roof?.roofHeight);
        if (event.kind === 2 || event.kind === 5 || event.kind === 6)
          effectLayer.lightning(...impact);
        effectLayer.explosion(...impact, 155);
        gameAudio.play(
          event.kind === 2 || event.kind === 5 || event.kind === 6
            ? "thunder"
            : "crash",
          event,
        );
        const local = index.player(localPlayerId);
        if (local) {
          const d = Math.hypot(event.x - local.x, event.y - local.y);
          if (d < 480) applyShake((1 - d / 480) * 10, 0.22);
        }
        break;
      }
      case "house_searched": {
        hud.pushNotice(
          t("hud.houseSearched", {
            name: localizedPlayerName(event.playerName),
            gold: event.gold,
            reward: t(`shop.${event.reward}.name` as TranslationKey),
          }),
          "info",
        );
        effectLayer.spawnPickup(...effectPoint(yaw, event.x, event.y));
        gameAudio.play("pickup", {
          x: event.x,
          y: event.y,
          volume: event.playerId === localPlayerId ? 0.9 : 0.45,
        });
        break;
      }
      case "field_changed": {
        if (event.reason !== "expire") {
          const kind = event.state.drop?.kind;
          const key =
            event.reason === "incoming" && kind && kind !== "supplies"
              ? kind
              : event.reason === "repair"
                ? "repaired"
                : event.reason;
          hud.pushNotice(t(`hud.${key}`), "info");
        }
        break;
      }
      case "building_damaged": {
        const { house, section } = event;
        if (!house.integrity[section]) {
          field.collapse(house.id, section);
          gameAudio.play("crash", house);
          const me = index.player(localPlayerId);
          if (me && Math.hypot(me.x - house.x, me.y - house.y) < 600)
            applyShake(7, 0.35);
        }
        break;
      }
      case "cover_destroyed": {
        const wood = event.kind === "pine";

        effectLayer.breakCover(...effectPoint(yaw, event.x, event.y), wood);
        gameAudio.play(wood ? "wood" : "crash", event);
        break;
      }
      case "tree_chopped": {
        hud.pushNotice(
          t("hud.treeChopped", {
            name: localizedPlayerName(event.playerName),
          }),
          "info",
        );
        effectLayer.breakCover(...effectPoint(yaw, event.x, event.y), true);
        gameAudio.play("wood", {
          x: event.x,
          y: event.y,
          volume: event.playerId === localPlayerId ? 1 : 0.7,
        });
        break;
      }
      case "pack_pickup":
        effectLayer.spawnPickup(...effectPoint(yaw, event.x, event.y));
        gameAudio.play("pickup", {
          x: event.x,
          y: event.y,
          volume: event.playerId === localPlayerId ? 0.9 : 0.5,
        });
        break;
      default:
        break;
    }
  }
}
// Pixi rotates this layer with the map. Apply the height offset in the
// inverse direction so that a raised muzzle always moves up on screen.
export function effectPoint(
  yaw: number,
  x: number,
  y: number,
  z = 0,
): [number, number] {
  const lift = 0.75 * (elevation(x, y) + z);
  return [x + Math.sin(yaw) * lift, y - Math.cos(yaw) * lift];
}
