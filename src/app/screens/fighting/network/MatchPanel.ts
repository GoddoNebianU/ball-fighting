import type { GameSnapshot, PlayerSnapshot, Vec2 } from "@shared/sim/types";
import { i18n, localizedPlayerName, t } from "../../../i18n";
import type { NetworkInputController } from "./NetworkInputController";
import "./match.css";

function label(zh: string, en: string) {
  return i18n.language === "zh" ? zh : en;
}
function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  parent: HTMLElement,
  cls: string,
) {
  const el = document.createElement(tag);
  el.className = cls;
  parent.append(el);
  return el;
}
function set(el: HTMLElement, text: string) {
  if (el.textContent !== text) el.textContent = text;
}

/** Transient match UI. Server snapshots determine which interactions are offered. */
export class MatchPanel {
  private root = node("div", document.body, "match-panel");
  private toggle = node("button", this.root, "match-toggle");
  private board = node("div", this.root, "match-board");
  private actions = node("div", this.root, "match-actions");
  private use = node("button", this.actions, "");
  private buy = node("button", this.actions, "");
  private abort = new AbortController();
  private open = false;
  private lastRows = "";
  constructor(
    private input: NetworkInputController,
    onMenu: () => void,
  ) {
    this.root.hidden = true;
    this.board.hidden = true;
    this.toggle.onclick = () => {
      if (!this.dismissRank()) onMenu();
    };
    this.toggle.setAttribute("aria-haspopup", "dialog");
    this.board.onclick = () => (this.open = false);
    const options = { signal: this.abort.signal };
    window.addEventListener(
      "keydown",
      (e) => {
        if (
          e.code !== "Tab" ||
          e.altKey ||
          e.ctrlKey ||
          e.defaultPrevented ||
          this.root.hidden ||
          document.querySelector("dialog[open], .bf-modal-backdrop")
        )
          return;
        e.preventDefault();
        this.open = true;
      },
      options,
    );
    window.addEventListener(
      "keyup",
      (e) => {
        if (e.code === "Tab") this.open = false;
      },
      options,
    );
    window.addEventListener("blur", () => (this.open = false), options);
    for (const [button, key] of [
      [this.use, "KeyE"],
      [this.buy, "KeyF"],
    ] as const) {
      button.onpointerdown = (e) => {
        e.preventDefault();
        button.setPointerCapture(e.pointerId);
        this.input.action(key, true);
      };
      button.onlostpointercapture = () => this.input.action(key, false);
    }
  }
  get rankVisible() {
    return this.open;
  }
  showRank() {
    this.open = true;
  }
  dismissRank() {
    const wasOpen = this.open;
    this.open = false;
    return wasOpen;
  }
  destroy() {
    this.abort.abort();
    this.root.remove();
  }
  update(
    s: GameSnapshot | null,
    p: PlayerSnapshot | undefined,
    paused: boolean,
    room: string,
  ) {
    this.root.hidden = paused;
    set(this.toggle, this.open ? "×" : "☰");
    const labelText = this.open ? t("overlay.resume") : t("touch.menu");
    if (this.toggle.getAttribute("aria-label") !== labelText)
      this.toggle.setAttribute("aria-label", labelText);
    if (!s || !p || this.root.hidden || s.status !== "playing") {
      this.actions.hidden = this.board.hidden = true;
      this.open = false;
      return;
    }
    this.board.hidden = !this.open;

    if (this.open) this.rank(s, p, room);
    const near = (v: Vec2, r: number) => Math.hypot(p.x - v.x, p.y - v.y) <= r;
    const atSite = s.mode === "bomb" && near(s.bomb.site, 100);
    const bomb = atSite && p.team === (s.bomb.planted ? 2 : 1);
    const car = !atSite && (p.driving || s.vehicles.some((v) => near(v, 70)));
    this.actions.hidden = p.isDead || this.open;
    this.use.hidden = !bomb && !car;
    this.buy.hidden = !near(s.shop, 100);
    if (!this.use.hidden) {
      let text = p.driving ? label("下车", "Exit") : label("驾驶", "Drive");
      if (bomb)
        text =
          (s.bomb.planted
            ? label("按住拆弹", "Hold to defuse")
            : label("按住安装", "Hold to plant")) +
          (s.bomb.actorId === p.id
            ? " " + Math.floor(s.bomb.progress * 100) + "%"
            : "");
      set(this.use, "E   " + text);
    }
    if (!this.buy.hidden) {
      this.buy.disabled = p.gold < 10 || p.level >= 3;
      set(
        this.buy,
        p.level >= 3
          ? label("装备已满级", "Max level")
          : label("F   升级伤害 +20% · 10 金币", "F   Damage +20% · 10 gold"),
      );
    }
  }
  private rank(s: GameSnapshot, me: PlayerSnapshot, room: string) {
    const sorted = [...s.players].sort(
      (a, b) =>
        b.kills - a.kills ||
        a.deaths - b.deaths ||
        b.gold - a.gold ||
        a.name.localeCompare(b.name),
    );
    const rows = sorted.map((p, i) => [
      String(i + 1),
      localizedPlayerName(p.name),
      String(p.kills),
      String(p.deaths),
      String(p.gold),
      String(p.level),
    ]);
    const key = JSON.stringify([
      room,
      i18n.language,
      rows,
      sorted.map((p) => [p.id, p.team, p.isDead]),
    ]);
    if (key === this.lastRows) return;
    this.lastRows = key;
    this.board.replaceChildren();
    set(node("strong", this.board, ""), room + "  ·  " + t("hud.scoreboard"));
    const table = node("table", this.board, "");
    const head = node("tr", table, "");
    for (const name of [
      "#",
      label("玩家", "Player"),
      label("击杀", "Kills"),
      label("死亡", "Deaths"),
      label("金币", "Gold"),
      label("等级", "Level"),
    ])
      set(node("th", head, ""), name);
    for (const [i, values] of rows.entries()) {
      const player = sorted[i];
      const tr = node("tr", table, player === me ? "mine" : "");
      tr.dataset.team = String(player.team);
      if (player.isDead) tr.classList.add("fallen");
      for (const val of values) set(node("td", tr, ""), val);
    }
  }
}
