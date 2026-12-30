import "./match.css";
import { createFocusTrap, type FocusTrap } from "focus-trap";
import type { GameOverPayload } from "@shared/net/protocol";
import { rankScores, winnerName } from "./matchResult";
import { i18n, localizedPlayerName, t } from "../../../i18n";
import { button, element } from "../../../ui/dom";

interface GameOverOptions extends GameOverPayload {
  localId: string | null;
  isHost: boolean;
  onRestart(): void;
  onRoom(): void;
  onLeave(): void;
}

/** Keep the actions at their native size. Only the results list scrolls. */
export class GameOverOverlay {
  private readonly root = element("div", "bf-modal-backdrop match-result");
  private readonly card = element("section", "bf-modal-card");
  private readonly unsubscribe: () => void;
  private readonly focus: FocusTrap;
  private requested = false;
  constructor(private readonly options: GameOverOptions) {
    this.card.setAttribute("role", "dialog");
    this.card.setAttribute("aria-modal", "true");
    this.root.append(this.card);
    this.render();
    document.body.append(this.root);
    this.focus = createFocusTrap(this.card, {
      initialFocus: () =>
        this.card.querySelector<HTMLButtonElement>("button:not(:disabled)")!,
      escapeDeactivates: false,
      returnFocusOnDeactivate: false,
      delayInitialFocus: false,
      preventScroll: true,
    });
    this.focus.activate();
    this.unsubscribe = i18n.onLanguageChange(() => this.render());
  }
  private render() {
    const o = this.options;
    const winner = winnerName(o);
    const title =
      winner === "平局"
        ? t("result.draw")
        : winner
          ? t("result.win", { name: localizedPlayerName(winner) })
          : t("result.noWinner");
    const heading = element("h2", "", title);
    heading.title = title;
    this.card.setAttribute(
      "aria-label",
      t("overlay.gameOverEyebrow") + " · " + title,
    );
    const scroll = element("div", "result-list");
    scroll.tabIndex = 0;
    const table = element("table");
    const head = table.createTHead().insertRow();
    for (const key of [
      "overlay.playerHeader",
      "overlay.killsHeader",
      "overlay.deathsHeader",
    ] as const)
      head.append(element("th", "", t(key)));
    const body = table.createTBody();
    rankScores(o.scores).forEach((score, index) => {
      const row = body.insertRow();
      if (score.id === o.localId) row.className = "mine";
      const name = row.insertCell();
      name.textContent = index + 1 + ". " + localizedPlayerName(score.name);
      name.title = name.textContent;
      row.insertCell().textContent = String(score.kills);
      row.insertCell().textContent = String(score.deaths);
    });
    scroll.append(table);
    const actions = element("div", "bf-modal-actions");
    if (o.isHost) {
      const restart = button(
        t(this.requested ? "overlay.restartRequested" : "overlay.restart"),
        () => {
          if (this.requested) return;
          this.requested = true;
          restart.disabled = true;
          restart.textContent = t("overlay.restartRequested");
          o.onRestart();
        },
        "bf-modal-btn bf-modal-btn--primary",
      );
      restart.disabled = this.requested;
      actions.append(
        restart,
        button(t("roomSettings.title"), o.onRoom, "bf-modal-btn"),
      );
    } else actions.append(element("small", "", t("overlay.waitingNext")));
    actions.append(
      button(
        t("overlay.leave"),
        o.onLeave,
        "bf-modal-btn bf-modal-btn--danger",
      ),
    );
    this.card.replaceChildren(heading, scroll, actions);
  }
  destroy() {
    this.unsubscribe();
    this.focus.deactivate();
    this.root.remove();
  }
}
