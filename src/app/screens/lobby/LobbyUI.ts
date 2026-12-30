import {
  BookOpen,
  createElement,
  LayoutGrid,
  Pencil,
  Plus,
  SlidersHorizontal,
  ArrowRight,
} from "lucide";
import { t } from "../../i18n";
import { button, element } from "../../ui/dom";
import { characterPicker } from "./CharacterPicker";

const icons = {
  rooms: LayoutGrid,
  create: Plus,
  help: BookOpen,
  settings: SlidersHorizontal,
  edit: Pencil,
  quick: ArrowRight,
};

export function iconButton(
  name: keyof typeof icons,
  label: string,
  action: () => void,
  className = "",
) {
  const node = button(label, action, className);
  const icon = createElement(icons[name], {
    width: 19,
    height: 19,
    "aria-hidden": "true",
  });
  if (name === "help" || name === "settings") {
    node.setAttribute("aria-label", label);
    node.title = label;
    node.replaceChildren(icon);
    return node;
  }
  if (name === "edit" || name === "quick") node.append(icon);
  else node.prepend(icon);
  return node;
}

interface MenuActions {
  select(id: number): void;
  rename?: () => void;
  quick(): void;
  rooms(): void;
  create(): void;
}

export function lobbyMenu(name: string, skin: number, actions: MenuActions) {
  const menu = document.createDocumentFragment();
  const { scene, caption, choices } = characterPicker(skin, actions.select);
  const hero = element("div", "hero");
  const title = element("h1", "", t("lobby.titleTop"));
  title.append(element("span", "", t("lobby.titleBottom")));
  hero.append(title, scene, caption);
  const play = element("div", "play");
  const player = actions.rename
    ? iconButton("edit", name, actions.rename, "rename")
    : element("div", "rename");
  if (actions.rename) {
    player.title = t("lobby.rename");
    player.setAttribute("aria-label", t("lobby.rename") + " · " + name);
  } else {
    player.append(
      element("span", "", t("lobby.nameLabel")),
      element("strong", "", name),
    );
  }
  const links = element("div", "links");
  links.append(
    iconButton("rooms", t("lobby.findRoom"), actions.rooms),
    iconButton("create", t("lobby.createRoom"), actions.create),
  );
  play.append(
    player,
    choices,
    iconButton("quick", t("lobby.quickMatch"), actions.quick, "primary"),
    links,
  );
  menu.append(hero, play);
  return menu;
}
