import { test, expect } from "bun:test";
import { i18n } from "../../../i18n";
import { rankScores, wonMatch, winnerName } from "./matchResult";

test("ranking breaks kill ties by deaths then name without mutating server order", () => {
  const scores = ["B", "A", "C", "D"].map((name, i) => ({
    id: name,
    name,
    kills: i === 3 ? 4 : 3,
    deaths: i === 2 ? 2 : 1,
  }));
  expect(rankScores(scores).map((s) => s.name)).toEqual(["D", "A", "B", "C"]);
  expect(scores[0].name).toBe("B");
});
test("personal, team and missing winners", () => {
  expect(wonMatch("p", "p")).toBe(true);
  expect(wonMatch("team1", "p", 1)).toBe(true);
  expect(wonMatch("team1", "p", 2)).toBe(false);
  expect(wonMatch("", null)).toBe(false);
});
test("team names follow live language changes", () => {
  const lang = i18n.language;
  const result = { winnerId: "team1", winnerName: "server", scores: [] };
  try {
    i18n.setLanguage("zh");
    expect(winnerName(result)).toBe("红队");
    i18n.setLanguage("en");
    expect(winnerName(result)).toBe("Red team");
  } finally {
    i18n.setLanguage(lang);
  }
});
