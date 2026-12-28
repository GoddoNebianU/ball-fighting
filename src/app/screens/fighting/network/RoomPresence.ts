import type {
  RoomStatePayload,
  RoomPlayerJoinedPayload,
  RoomPlayerLeftPayload,
} from "@shared/net/protocol";
import { localizedPlayerName, t } from "../../../i18n";

export class RoomPresence {
  private knownConnections = new Map<string, boolean>();
  private localPlayerId: string | null = null;
  constructor(
    private readonly notify: (text: string, tone: "info" | "warning") => void,
    private readonly lookupName: (id: string) => string | undefined,
  ) {}
  reset(localId: string | null, players: RoomStatePayload["players"]) {
    this.localPlayerId = localId;
    this.knownConnections.clear();
    this.sync(players);
  }
  sync(players: RoomStatePayload["players"]) {
    const previous = this.knownConnections;
    const next = new Map<string, boolean>();
    for (const player of players) {
      if (player.isAI) continue;
      next.set(player.id, player.connected);
      if (player.id === this.localPlayerId) continue;
      const before = previous.get(player.id);
      if (before !== undefined && before !== player.connected) {
        this.notify(
          t(
            player.connected
              ? "hud.playerReconnected"
              : "hud.playerDisconnected",
            { name: localizedPlayerName(player.name) },
          ),
          player.connected ? "info" : "warning",
        );
      }
    }
    this.knownConnections = next;
  }
  joined(payload: RoomPlayerJoinedPayload): void {
    if (!payload?.player) return;
    if (payload.playerId === this.localPlayerId) return;
    this.notify(
      t("hud.playerJoined", {
        name: localizedPlayerName(payload.player.name),
      }),
      "info",
    );
  }

  left(payload: RoomPlayerLeftPayload): void {
    if (!payload?.playerId) return;
    if (payload.playerId === this.localPlayerId) return;
    const name = payload.playerName || this.lookupName(payload.playerId);
    if (!name) return;
    this.notify(
      t("hud.playerLeft", { name: localizedPlayerName(name) }),
      "warning",
    );
  }
}
