import type { RoomListEntry, RoomPlayerInfo } from "@shared/net/protocol";
import { button, element } from "../../ui/dom";
import { localizedPlayerName, t } from "../../i18n";
import { avatar } from "../../ui/Characters";
import { isJoinable } from "./matchmaking";

export function renderRoomList(
  content: HTMLElement,
  rooms: readonly RoomListEntry[],
  loaded: boolean,
  actions: {
    back(): void;
    create(): void;
    quickMatch(): void;
    join(room: RoomListEntry): void;
  },
): void {
  const row = element("div", "actions");
  row.append(
    button("← " + t("common.back"), actions.back),
    element("h2", "", t("roomList.title")),
    button(t("lobby.createRoom"), actions.create, "primary"),
  );
  content.append(row);
  if (!rooms.length) {
    const empty = element("div", "empty");
    empty.append(
      element("h3", "", t(loaded ? "roomList.emptyTitle" : "roomList.loading")),
    );
    if (loaded) empty.append(button(t("lobby.quickMatch"), actions.quickMatch));
    content.append(empty);
    return;
  }
  for (const room of rooms) {
    const line = element("div", "room");
    const title = element("div");
    title.append(
      element("b", "", room.name),
      element(
        "small",
        "",
        [
          t(`mode.${room.mode}`),
          t(`map.${room.mapId}`),
          room.hasPassword ? t("roomList.password") : "",
        ]
          .filter(Boolean)
          .join(" · "),
      ),
    );
    const join = button(
      t(
        room.canTakeOverAi
          ? "roomList.takeOverAi"
          : isJoinable(room)
            ? "common.join"
            : room.status === "waiting"
              ? "roomList.full"
              : "roomList.inProgress",
      ),
      () => actions.join(room),
    );
    join.disabled = !isJoinable(room);
    line.append(
      title,
      element("span", "", room.playerCount + "/" + room.maxPlayers),
      join,
    );
    content.append(line);
  }
}

export function roomRoster(
  players: readonly RoomPlayerInfo[],
  localId: string | null,
  maxPlayers: number,
  cooperative: boolean,
) {
  const roster = element("div", "roster");
  roster.append(
    element(
      "h3",
      "",
      t("waiting.lineup") + "  " + players.length + "/" + maxPlayers,
    ),
  );
  for (const player of players) {
    const row = element("div", "person");
    const badges = [
      cooperative
        ? t("hud.survivors")
        : player.team === 1
          ? t("roomSettings.red")
          : player.team === 2
            ? t("roomSettings.blue")
            : "",
      player.isHost ? t("badge.host") : "",
      player.id === localId ? t("badge.you") : "",
      !player.connected && !player.isAI ? t("badge.offline") : "",
    ];
    row.append(
      avatar(player.skin, player.color),
      element("b", "", localizedPlayerName(player.name)),
      element("small", "", badges.filter(Boolean).join(" · ")),
    );
    roster.append(row);
  }
  if (players.length < maxPlayers)
    roster.append(element("small", "", t("lobby.aiNote")));
  return roster;
}
