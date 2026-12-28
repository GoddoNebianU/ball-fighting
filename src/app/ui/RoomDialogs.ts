import type {
  AiDifficulty,
  RoomListEntry,
  RoomSettingsPayload,
} from "@shared/net/protocol";
import type { NetworkClient } from "../multiplayer/NetworkClient";

import {
  aiDifficultyLabel,
  localizedPlayerName,
  t,
  type TranslationKey,
} from "../i18n";

import {
  openDialog,
  buildFieldLabel,
  buildHint,
  buildActions,
} from "./DomModal";
import "./roomSettings.css";
export interface CreateRoomDialogResult {
  mode: RoomListEntry["mode"];
  mapId: RoomListEntry["mapId"];
  roomName: string;
  maxPlayers: number;
  aiDifficulty: AiDifficulty;
  allowAiTakeover: boolean;
  password?: string;
}

/** Room creation dialog: name, max players (2-10) and an optional password. */
export function createRoomDialog(
  defaultName: string,
  defaultPlayers: number,
): Promise<CreateRoomDialogResult | null> {
  return openDialog<CreateRoomDialogResult>(
    t("createRoom.title"),
    (card, api) => {
      card.appendChild(buildFieldLabel(t("createRoom.name"), "bf-room-name"));
      const nameInput = document.createElement("input");
      nameInput.id = "bf-room-name";
      nameInput.className = "bf-modal-input";
      nameInput.type = "text";
      nameInput.value = defaultName;
      nameInput.maxLength = 24;
      nameInput.autocomplete = "off";
      nameInput.spellcheck = false;
      card.appendChild(nameInput);
      const grid = document.createElement("div");
      grid.className = "bf-room-grid";
      card.appendChild(grid);
      function choice(
        title: TranslationKey,
        id: string,
        options: [string, TranslationKey][],
      ) {
        const field = buildFieldLabel(t(title), id);
        const select = document.createElement("select");
        select.id = id;
        select.className = "bf-modal-select";
        for (const [value, label] of options)
          select.add(new Option(t(label), value));
        field.append(select);
        grid.append(field);
        return select;
      }
      const mode = choice("createRoom.mode", "bf-room-mode", [
        ["ffa", "mode.ffa"],
        ["team", "mode.team"],
        ["zombie", "mode.zombie"],
      ]);
      const maxSelect = choice("createRoom.maxPlayers", "bf-room-max", []);
      for (let count = 2; count <= 10; count++)
        maxSelect.add(
          new Option(t("createRoom.playersOption", { count }), String(count)),
        );
      const safeDefault = Math.min(10, Math.max(2, Math.round(defaultPlayers)));
      maxSelect.value = String(safeDefault);
      const aiSelect = choice("createRoom.aiDifficulty", "bf-room-ai", [
        ["easy", "ai.easy"],
        ["normal", "ai.normal"],
        ["hard", "ai.hard"],
      ]);
      aiSelect.value = "normal";
      const takeoverRow = document.createElement("label");
      takeoverRow.className = "bf-modal-check";
      const takeoverInput = document.createElement("input");
      takeoverInput.type = "checkbox";
      takeoverInput.id = "bf-room-takeover";
      takeoverInput.checked = true;
      const takeoverText = document.createElement("span");
      takeoverText.textContent = t("createRoom.takeover");
      takeoverRow.append(takeoverInput, takeoverText);
      card.appendChild(takeoverRow);

      card.appendChild(
        buildFieldLabel(t("createRoom.password"), "bf-room-password"),
      );
      const passwordInput = document.createElement("input");
      passwordInput.id = "bf-room-password";
      passwordInput.className = "bf-modal-input";
      passwordInput.type = "password";

      passwordInput.maxLength = 32;
      passwordInput.autocomplete = "new-password";
      card.appendChild(passwordInput);

      card.appendChild(buildHint(t("createRoom.hint")));
      card.appendChild(
        buildActions(t("createRoom.create"), t("common.cancel"), api),
      );

      return {
        initialFocus: nameInput,
        submit: () => {
          const rawName = nameInput.value.trim();
          const fallback = defaultName.trim();
          if (rawName.length === 0 && fallback.length === 0) {
            api.setError(t("dialogs.errorRequired"));
            nameInput.focus();
            return null;
          }

          const parsedPlayers = Number.parseInt(maxSelect.value, 10);
          const maxPlayers = Number.isFinite(parsedPlayers)
            ? Math.min(10, Math.max(2, parsedPlayers))
            : safeDefault;

          const aiDifficulty =
            aiSelect.value === "easy" || aiSelect.value === "hard"
              ? aiSelect.value
              : "normal";
          const result: CreateRoomDialogResult = {
            mode:
              mode.value === "zombie" || mode.value === "team"
                ? mode.value
                : "ffa",
            mapId: "strait",
            roomName: (rawName || fallback).slice(0, 24),
            maxPlayers,
            aiDifficulty,
            allowAiTakeover: takeoverInput.checked,
          };
          if (passwordInput.value.length > 0) {
            result.password = passwordInput.value;
          }
          return result;
        },
      };
    },
  );
}

/** The waiting room and the in-game menu share one host editor. */
export async function roomSettingsDialog(net: NetworkClient): Promise<void> {
  const roomId = net.roomId;
  if (!net.isHost || !roomId) return;

  const cleanup: Array<() => void> = [];
  try {
    const patch = await openDialog<RoomSettingsPayload>(
      t("roomSettings.title"),
      (card, api) => {
        card.classList.add("bf-room-settings");
        const difficulty = document.createElement("select");
        difficulty.className = "bf-modal-select";
        difficulty.id = "bf-room-setting-difficulty";
        for (const tier of ["easy", "normal", "hard"] as const)
          difficulty.add(new Option(aiDifficultyLabel(tier), tier));
        difficulty.value = net.aiDifficulty;
        card.append(
          buildFieldLabel(t("createRoom.aiDifficulty"), difficulty.id),
          difficulty,
        );

        const row = document.createElement("label");
        row.className = "bf-modal-check";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.id = "bf-room-setting-takeover";
        checkbox.checked = net.allowAiTakeover;
        row.append(checkbox, t("roomSettings.takeover"));
        card.append(row);

        const roster = document.createElement("div");
        const selections = new Map<string, HTMLSelectElement>();
        if (net.mode === "team") {
          const heading = document.createElement("strong");
          heading.textContent = t("roomSettings.teams");
          roster.className = "bf-team-list";
          card.append(heading, roster);
        }

        // A player may replace a bot while this dialog is open. Never transfer an
        // unsaved assignment to a different identity.
        function refreshRoster() {
          if (!net.isHost || net.roomId !== roomId) return api.close();
          if (net.mode !== "team") return;
          const previous = new Map(selections);
          selections.clear();
          roster.replaceChildren();
          for (const player of net.players) {
            const label = document.createElement("label");
            const name = document.createElement("span");
            name.textContent =
              localizedPlayerName(player.name) +
              (player.id === net.playerId ? " · " + t("badge.you") : "");
            const team = document.createElement("select");
            team.className = "bf-modal-select";
            team.add(new Option(t("roomSettings.red"), "1"));
            team.add(new Option(t("roomSettings.blue"), "2"));
            team.value = previous.get(player.id)?.value ?? String(player.team);
            selections.set(player.id, team);
            label.append(name, team);
            roster.append(label);
          }
        }
        refreshRoster();
        cleanup.push(
          net.on("room:state", refreshRoster),
          net.on("room:closed", api.close),
          net.on("disconnected", api.close),
          net.on("game:over", api.close),
        );
        card.append(buildActions(t("common.save"), t("common.cancel"), api));

        return {
          initialFocus: difficulty,
          submit: () => {
            const changes: RoomSettingsPayload = {};
            if (checkbox.checked !== net.allowAiTakeover)
              changes.allowAiTakeover = checkbox.checked;
            if (difficulty.value !== net.aiDifficulty)
              changes.aiDifficulty = difficulty.value as AiDifficulty;
            const teams: Record<string, 1 | 2> = {};
            const sides = new Set<number>();
            for (const player of net.players) {
              const team = selections.get(player.id);
              if (!team) continue;
              const side = team.value === "1" ? 1 : 2;
              sides.add(side);
              if (side !== player.team) teams[player.id] = side;
            }
            if (Object.keys(teams).length) {
              const needsBoth =
                net.players.length >= net.maxPlayers ||
                net.status === "playing" ||
                net.status === "countdown";
              if (needsBoth && sides.size < 2) {
                api.setError(t("roomSettings.bothTeams"));
                card.scrollTop = 0;
                return null;
              }
              changes.teams = teams;
            }
            return changes;
          },
        };
      },
    );
    if (
      patch &&
      Object.keys(patch).length &&
      net.connected &&
      net.isHost &&
      net.roomId === roomId
    )
      net.updateRoomSettings(patch);
  } finally {
    for (const off of cleanup) off();
  }
}
