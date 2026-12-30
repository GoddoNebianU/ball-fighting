import type {
  ChatMessagePayload,
  RoomStatePayload,
} from "@shared/net/protocol";
import { ARENA } from "@shared/sim/config";
import { aiDifficultyLabel, localizedPlayerName, t } from "../../i18n";
import { element, button } from "../../ui/dom";
import { roomRoster } from "./RoomViews";

type WaitingState = Pick<
  RoomStatePayload,
  | "roomName"
  | "mode"
  | "mapId"
  | "aiDifficulty"
  | "aiDifficulties"
  | "allowAiTakeover"
  | "maxPlayers"
  | "status"
  | "players"
> & {
  playerId: string | null;
  isHost: boolean;
  chatHistory: readonly ChatMessagePayload[];
};
interface WaitingActions {
  leave(): void;
  settings(): void;
  invite(): void;
  start(): void;
  send(message: string): boolean;
}
export class WaitingRoom {
  private readonly messages = element("div", "messages");
  private readonly chat = element("input");
  constructor(private readonly actions: WaitingActions) {}
  clear() {
    this.chat.value = "";
  }
  blur() {
    this.chat.blur();
  }
  render(content: HTMLElement, net: WaitingState, showChat = true) {
    const bar = element("div", "actions");
    bar.append(
      button("← " + t("common.leave"), this.actions.leave),
      element("h2", "", net.roomName),
    );
    if (net.isHost)
      bar.append(button(t("roomSettings.title"), this.actions.settings));
    const info = element(
      "p",
      "info",
      [
        t(`mode.${net.mode}`),
        t(`map.${net.mapId}`),
        "AI " +
          (new Set(net.aiDifficulties).size > 1
            ? t("ai.mixed")
            : aiDifficultyLabel(net.aiDifficulties[0] ?? net.aiDifficulty)),
        t(net.allowAiTakeover ? "waiting.takeoverOn" : "waiting.takeoverOff"),
      ].join(" · "),
    );
    const panel = element("div", "panel");
    const roster = roomRoster(
      net.players,
      net.playerId,
      net.maxPlayers,
      net.mode === "zombie",
    );
    if (showChat) {
      const chat = element("div", "room-chat");
      this.renderMessages(net.chatHistory);
      this.chat.placeholder = t("chat.placeholder");
      this.chat.setAttribute("aria-label", t("chat.aria"));
      this.chat.maxLength = 120;
      const form = element("form");
      const send = element("button", "", t("chat.send"));
      form.append(this.chat, send);
      form.onsubmit = (event) => {
        event.preventDefault();
        if (!this.actions.send(this.chat.value.trim())) return;
        this.chat.value = "";
        this.chat.focus();
      };
      chat.append(element("h3", "", t("chat.title")), this.messages, form);
      panel.append(roster, chat);
    } else {
      panel.append(roster);
    }
    const actions = element("div", "actions");
    actions.append(button(t("waiting.invite"), this.actions.invite));
    const finished = net.status === "finished";
    actions.append(
      net.isHost
        ? button(
            t(finished ? "waiting.playAgain" : "waiting.start"),
            this.actions.start,
            "primary",
          )
        : element(
            "small",
            "",
            t(finished ? "waiting.waitingNext" : "waiting.waitingHost"),
          ),
    );
    content.append(
      bar,
      info,
      element("p", "info", t(`rules.${net.mode}`, { kills: ARENA.scoreLimit })),
      actions,
      panel,
    );
    this.messages.scrollTop = this.messages.scrollHeight;
  }

  renderMessages(history: readonly ChatMessagePayload[]) {
    this.messages.replaceChildren();
    if (!history.length)
      this.messages.append(element("small", "", t("chat.emptyTitle")));
    for (const msg of history) {
      const line = element("p");
      line.append(
        element("b", "", localizedPlayerName(msg.playerName) + "  "),
        msg.message,
      );
      this.messages.append(line);
    }
    this.messages.scrollTop = this.messages.scrollHeight;
  }
}
