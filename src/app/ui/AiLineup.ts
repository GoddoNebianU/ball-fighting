import type { AiDifficulty, RoomPlayerInfo } from "@shared/net/protocol";
import { aiDifficultyLabel, t } from "../i18n";
import { avatar, character } from "./Characters";
import { button, element } from "./dom";
import { buildHint } from "./DomModal";

const tiers = ["easy", "normal", "hard"] as const;
type Preset = AiDifficulty | "mixed";
const mixed = (i: number) => tiers[i % tiers.length];

/** AI numbers stay stable across team edits, takeovers and refills. */
export function aiLineup(
  card: HTMLElement,
  capacity: number,
  fallback: AiDifficulty,
  saved: AiDifficulty[],
  players?: readonly RoomPlayerInfo[],
) {
  let size = capacity - 1;
  let expanded = !!players && size > 1;
  const values = Array.from({ length: 9 }, (_, i) => saved[i] ?? fallback);
  const panel = element("section", "bf-ai");
  const header = element("div", "bf-ai-heading");
  const title = t("createRoom.aiDifficulty");
  const toggle = button(
    "",
    () => {
      expanded = !expanded;
      paint();
    },
    "bf-ai-edit",
  );
  toggle.setAttribute("aria-controls", "bf-ai-rows");
  header.append(element("strong", "", title), toggle);
  const bar = element("div", "bf-ai-options");
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", title);
  const rows = element("div", "bf-ai-rows");
  rows.id = "bf-ai-rows";
  const counts = element("div", "bf-ai-counts");
  counts.setAttribute("aria-live", "polite");
  panel.append(header, bar, counts, rows, buildHint(t("ai.hint")));
  card.append(panel);

  const presets: Preset[] = [...tiers, "mixed"];
  const buttons = presets.map((preset) => {
    const option = button(
      preset === "mixed" ? t("ai.mixed") : aiDifficultyLabel(preset),
      () => {
        for (let i = 0; i < values.length; i++)
          values[i] = preset === "mixed" ? mixed(i) : preset;
        if (preset === "mixed") expanded = true;
        paint();
      },
    );
    bar.append(option);
    return option;
  });
  const slots = values.map((_, i) => {
    const row = element("div", "bf-ai-row");
    const label = element("div", "bf-ai-label");
    const group = element("div", "bf-ai-options");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "AI " + (i + 1));
    const choices = tiers.map((tier) => {
      const select = button(aiDifficultyLabel(tier), () => {
        values[i] = tier;
        paint();
      });
      group.append(select);
      return select;
    });
    row.append(label, group);
    rows.append(row);
    return { row, label, choices };
  });

  function refresh(roster: readonly RoomPlayerInfo[]) {
    let vacant = capacity - roster.length;
    slots.forEach(({ label }, i) => {
      const bot = roster.find((p) => p.isAI && p.aiSlot === i);
      label.replaceChildren();
      if (bot) label.append(avatar(bot.skin, bot.color));
      const name = element("span", "", "AI " + (i + 1));
      if (bot) name.append(element("small", "", t(character(bot.skin).name)));
      else if (--vacant < 0) name.append(element("small", "", t("ai.reserve")));
      label.append(name);
    });
  }

  function paint() {
    const current = values.slice(0, size);
    toggle.hidden = size === 1;
    toggle.textContent = t(expanded ? "ai.collapse" : "ai.customize");
    toggle.setAttribute("aria-expanded", String(expanded));
    rows.hidden = !expanded || size === 1;
    buttons.forEach((b, i) => {
      const preset = presets[i];
      b.hidden = preset === "mixed" && size === 1;
      b.setAttribute(
        "aria-pressed",
        String(
          preset === "mixed"
            ? new Set(current).size > 1
            : current.every((tier) => tier === preset),
        ),
      );
    });
    slots.forEach(({ row, choices }, i) => {
      row.hidden = i >= size;
      choices.forEach((c, j) =>
        c.setAttribute("aria-pressed", String(values[i] === tiers[j])),
      );
    });
    counts.hidden = size === 1 || expanded;
    counts.textContent = tiers
      .map(
        (tier) =>
          aiDifficultyLabel(tier) +
          " × " +
          current.filter((v) => v === tier).length,
      )
      .join("　");
  }

  refresh(players ?? []);
  paint();
  return {
    focus:
      buttons.find((b) => b.getAttribute("aria-pressed") === "true") ??
      buttons[0],
    refresh,
    resize(n: number) {
      size = n - 1;
      capacity = n;
      refresh([]);
      paint();
    },
    value() {
      const current = values.slice(0, size);
      const uniform = current.every((v) => v === current[0]);
      return {
        aiDifficulty: uniform ? current[0] : fallback,
        aiDifficulties: uniform ? [] : current,
      };
    },
  };
}
