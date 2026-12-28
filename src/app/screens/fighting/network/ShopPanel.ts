import type { NetworkClient } from "../../../multiplayer/NetworkClient";
import {
  SHOP_ITEMS,
  shopPrice,
  nearShop,
  type ShopItemDef,
} from "@shared/sim/shop";
import type { PlayerSnapshot } from "@shared/sim/types";

import { gameAudio } from "../../../audio/gameAudio";
import { i18n, t, type TranslationKey } from "../../../i18n";

interface ShopRow {
  item: ShopItemDef;
  root: HTMLElement;
  name: HTMLElement;
  desc: HTMLElement;
  status: HTMLElement;
  price: HTMLElement;
  button: HTMLButtonElement;
}

/** Trading-post menu. Mirrors server-priced purchases from the latest snapshot. */
export class ShopPanel {
  private readonly dialog = document.createElement("dialog");
  private readonly root = document.createElement("div");
  private readonly filter = document.createElement("select");
  private readonly goldText = document.createElement("span");
  private readonly tabs: HTMLButtonElement[] = [];
  private readonly groups = ["shop.skills", "shop.gear", "shop.rides"] as const;
  private readonly rows: ShopRow[] = [];
  private readonly closeButton: HTMLButtonElement;
  private readonly unsubscribers: Array<() => void> = [];
  private readonly resolveClosed: () => void;
  private finished = false;

  public readonly closed: Promise<void>;

  constructor(private readonly client: NetworkClient) {
    this.dialog.className = "match-menu shop-menu";
    this.dialog.setAttribute("aria-label", t("shop.title"));

    const head = document.createElement("div");
    head.className = "shop-head";
    const title = document.createElement("strong");
    title.textContent = t("shop.title");
    this.goldText.className = "shop-gold";
    head.append(title, this.goldText);
    this.root.append(head);

    const list = document.createElement("div");
    list.className = "shop-list";
    const tabs = document.createElement("div");
    tabs.className = "shop-tabs";
    this.groups.forEach((_, index) => {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.onclick = () => {
        this.select(index);
        list.scrollTop = 0;
        gameAudio.play("click");
      };
      tabs.append(tab);
      this.tabs.push(tab);
    });
    this.filter.className = "shop-filter";
    this.filter.onchange = () => {
      this.select(2);
      list.scrollTop = 0;
    };
    this.root.append(tabs, this.filter);
    const hasGrenade =
      client.snapshot?.players.find((p) => p.id === client.playerId)?.skin ===
      0;
    for (const item of SHOP_ITEMS) {
      if (!hasGrenade && item.id === "barrage") continue;
      const root = document.createElement("div");
      root.className = "shop-item";
      root.dataset.group = String(
        item.vehicle
          ? 2
          : item.id === "damage" || item.id === "vitality"
            ? 1
            : 0,
      );
      const icon = document.createElement("span");
      icon.className = "shop-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = item.id.startsWith("rig")
        ? String(SHOP_ITEMS.indexOf(item) - 9).padStart(2, "0")
        : (
            {
              barrage: "✹",
              storm: "ϟ",
              bless: "✧",
              stoneskin: "◆",
              haste: "➠",
              shield: "⬡",
              frenzy: "»",
              damage: "◎",
              vitality: "✚",
              horse: "♞",
              heli: "✣",
              buggy: "➤",
              tank: "◩",
            } as Record<string, string>
          )[item.id];
      root.append(icon);
      const info = document.createElement("div");
      info.className = "shop-item-info";
      const name = document.createElement("strong");
      const desc = document.createElement("small");
      info.append(name, desc);
      const side = document.createElement("div");
      side.className = "shop-item-side";
      const status = document.createElement("span");
      status.className = "shop-item-status";
      const price = document.createElement("span");
      price.className = "shop-price";
      const button = document.createElement("button");
      button.type = "button";
      button.addEventListener("click", () => {
        gameAudio.play("click");
        this.client.buyShopItem(item.id);
      });
      side.append(status, price, button);
      root.append(info, side);
      list.append(root);
      this.rows.push({ item, root, name, desc, status, price, button });
    }
    this.root.append(list);
    this.select(0);

    const actions = document.createElement("div");
    actions.className = "shop-actions";
    this.closeButton = document.createElement("button");
    this.closeButton.type = "button";
    this.closeButton.className = "resume";
    this.closeButton.textContent = t("common.done");
    this.closeButton.addEventListener("click", () => this.close());
    actions.append(this.closeButton);
    this.root.append(actions);

    this.dialog.append(this.root);
    const { promise, resolve } = Promise.withResolvers<void>();
    this.closed = promise;
    this.resolveClosed = resolve;

    this.dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      this.close();
    });
    this.dialog.addEventListener("click", (event) => {
      if (event.target === this.dialog) this.close();
    });
    this.dialog.addEventListener("close", () => this.finish());

    this.unsubscribers.push(client.on("game:snapshot", () => this.refresh()));
    this.unsubscribers.push(client.on("game:over", () => this.close()));
    this.unsubscribers.push(client.on("room:closed", () => this.close()));
    this.unsubscribers.push(
      i18n.onLanguageChange(() => {
        this.applyLabels();
        this.refresh();
      }),
    );
  }

  public open(): void {
    document.body.append(this.dialog);
    this.applyLabels();
    this.refresh();
    if (this.finished) return;
    this.dialog.showModal();
    this.closeButton.focus({ preventScroll: true });
  }

  public close(): void {
    if (this.finished) return;
    if (this.dialog.open) this.dialog.close();
    else this.finish();
  }

  private finish(): void {
    if (this.finished) return;
    this.finished = true;
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers.length = 0;
    this.dialog.remove();
    this.resolveClosed();
  }

  private select(index: number): void {
    this.tabs.forEach((tab, i) =>
      tab.setAttribute("aria-pressed", String(index === i)),
    );
    this.filter.hidden = index !== 2;
    const category = this.filter.selectedIndex;
    this.rows.forEach(({ root, item }) => {
      const group = item.id.startsWith("rig") ? 2 : 1;
      root.hidden =
        root.dataset.group !== String(index) ||
        (index === 2 && category > 0 && group !== category);
    });
  }

  private applyLabels(): void {
    this.tabs.forEach((tab, i) => {
      tab.textContent = t(this.groups[i]);
    });
    const index = this.filter.selectedIndex;
    this.filter.setAttribute("aria-label", t("shop.rides"));
    this.filter.replaceChildren(
      ...t("shop.categories")
        .split("|")
        .map((name) => new Option(name)),
    );
    this.filter.selectedIndex = Math.max(0, index);
    this.dialog.setAttribute("aria-label", t("shop.title"));
    this.root.querySelector("strong")!.textContent = t("shop.title");
    this.closeButton.textContent = t("common.done");
    for (const row of this.rows) {
      const id = row.item.id;
      row.name.textContent = t(`shop.${id}.name` as TranslationKey);
      row.desc.textContent = t(`shop.${id}.desc` as TranslationKey);
    }
  }

  private refresh(): void {
    if (this.finished) return;
    const snapshot = this.client.snapshot;
    const local = snapshot?.players.find(
      (player) => player.id === this.client.playerId,
    );
    if (
      !local ||
      local.isDead ||
      !snapshot ||
      snapshot.status !== "playing" ||
      !nearShop(local, snapshot.shops)
    ) {
      this.close();
      return;
    }
    this.goldText.textContent = t("shop.gold", { gold: local.gold });
    for (const row of this.rows) {
      const { item, status, price, button } = row;
      const buyable = this.describe(item, local);
      price.textContent = t("shop.gold", {
        gold: shopPrice(item, local.level),
      });
      status.textContent = buyable.blockedReason ?? buyable.status;
      row.root.classList.toggle("affordable", buyable.enabled);
      button.textContent = buyable.maxed
        ? t(
            item.id === local.buff || item.id === "frenzy"
              ? "shop.active"
              : "shop.maxed",
          )
        : t("shop.buy");
      button.disabled = !buyable.enabled;
      if (buyable.blockedReason) {
        button.title = buyable.blockedReason;
      } else {
        button.removeAttribute("title");
      }
    }
  }

  private describe(
    item: ShopItemDef,
    local: PlayerSnapshot,
  ): {
    status: string;
    enabled: boolean;
    maxed: boolean;
    blockedReason?: string;
  } {
    let status = "";
    let maxed = false;
    let blockedReason: string | undefined;
    switch (item.id) {
      case "damage":
        status = t("shop.level", { level: local.level, max: 3 });
        maxed = local.level >= 3;
        break;
      case "vitality": {
        const level = local.vitalityLevel ?? 0;
        status = t("shop.level", { level, max: 2 });
        maxed = level >= 2;
        break;
      }
      case "bless":
      case "stoneskin":
      case "haste":
        maxed = local.buff === item.id;
        status = maxed
          ? t("shop.active")
          : local.buff !== "none"
            ? t("buff.replace")
            : t("buff.focus");
        break;
      case "shield":
      case "frenzy":
      case "storm":
      case "barrage": {
        const count = local[item.id],
          max = item.maxLevel ?? 1;
        status = count + " / " + max;
        maxed = item.id === "frenzy" ? count > 0 : count >= max;
        break;
      }
      default:
        if (local.vehicleKind) {
          blockedReason = t("shop.needExitVehicle");
          status = t(`vehicle.${local.vehicleKind}` as TranslationKey);
        }
        break;
    }
    const canAfford = local.gold >= shopPrice(item, local.level);
    const enabled =
      !local.isDead && !maxed && canAfford && blockedReason === undefined;
    return { status, enabled, maxed, blockedReason };
  }
}
