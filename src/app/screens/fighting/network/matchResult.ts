import type { GameOverPayload } from "@shared/net/protocol";
import type { GameSnapshot } from "@shared/sim/types";
import { t } from "../../../i18n";

export function resultFromSnapshot(
  snapshot: Pick<GameSnapshot, "winnerId" | "winnerName" | "players">,
): GameOverPayload {
  const { players, winnerId, winnerName } = snapshot;
  return {
    winnerId: winnerId ?? "",
    winnerName:
      winnerName ?? players.find((p) => p.id === winnerId)?.name ?? "",
    scores: players.map(({ id, name, kills, deaths }) => ({
      id,
      name,
      kills,
      deaths,
    })),
  };
}

export function rankScores(scores: GameOverPayload["scores"]) {
  return [...scores].sort(
    (a, b) =>
      b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name),
  );
}

export function wonMatch(
  winner: string,
  localId: string | null,
  team?: number,
) {
  return (
    !!winner &&
    (winner === "survivors" ||
      winner === localId ||
      (team !== undefined && winner === "team" + team))
  );
}

export function winnerName(result: GameOverPayload) {
  switch (result.winnerId) {
    case "survivors":
      return t("hud.survivors");
    case "zombies":
      return t("hud.zombies");
    case "team1":
      return t("result.redTeam");
    case "team2":
      return t("result.blueTeam");
    default:
      return result.winnerName;
  }
}
