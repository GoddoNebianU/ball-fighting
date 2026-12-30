import { t } from "../../../i18n";
import {
  supportsFullscreen,
  toggleFullscreen,
} from "../../../ui/FullscreenButton";

interface Options {
  isHost: boolean;
  chatEnabled: boolean;
  performanceText: string;

  onResume(): void;
  onChat(): void;
  onRank(): void;

  onRoom(): void;
  onHelp(): void;
  onSettings(): void;
  onLeave(): void;
}

/** The only in-match menu. A native dialog keeps focus away from gameplay. */
export class MatchMenu {
  private readonly stats = document.createTextNode("");
  private readonly dialog = document.createElement("dialog");
  constructor(private readonly options: Options) {
    this.dialog.className = "match-menu";
    this.dialog.oncancel = (event) => {
      event.preventDefault();
      options.onResume();
    };
    this.dialog.onclick = (event) => {
      if (event.target === this.dialog) options.onResume();
    };
    document.body.append(this.dialog);
    this.render();
    this.dialog.showModal();
  }

  private render() {
    const o = this.options;
    const grid = document.createElement("div");
    this.dialog.replaceChildren(grid);
    const heading = document.createElement("strong");
    heading.textContent = t("overlay.menuTitle");
    this.dialog.setAttribute("aria-label", heading.textContent);
    grid.append(heading);
    const action = (name: string, run: () => void, key = "", style = "") => {
      const button = document.createElement("button");
      button.textContent = name;
      button.className = style;
      button.onclick = run;
      if (key) {
        const kbd = document.createElement("kbd");
        kbd.textContent = key;
        button.append(kbd);
      }
      grid.append(button);
      return button;
    };
    const note = document.createElement("small");
    note.textContent = t("overlay.menuSubtitle");
    grid.append(note);
    action(t("overlay.resume"), o.onResume, "Esc", "resume").autofocus = true;
    if (o.isHost) action(t("roomSettings.title"), o.onRoom, "", "host");
    action(t("hud.scoreboard"), o.onRank, "Tab");
    if (o.chatEnabled) action(t("chat.title"), o.onChat, "T");
    action(t("overlay.settings"), o.onSettings);
    action(t("overlay.help"), o.onHelp);
    if (supportsFullscreen())
      action(t("fullscreen.aria"), () => {
        toggleFullscreen();
        o.onResume();
      });
    if (o.performanceText) {
      const stats = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = t("hud.diagnostics");
      this.setPerformance(o.performanceText);
      stats.append(summary, this.stats);
      grid.append(stats);
    }
    action(t("overlay.leave"), o.onLeave, "", "leave");
  }

  setPerformance(value: string) {
    if (this.stats.data !== value) this.stats.data = value;
  }

  destroy() {
    this.dialog.close();
    this.dialog.remove();
  }
}
