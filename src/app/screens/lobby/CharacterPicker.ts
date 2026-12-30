import { t } from "../../i18n";
import { avatar, character, skins } from "../../ui/Characters";
import { button, element } from "../../ui/dom";

export function characterPicker(
  selected: number,
  select: (id: number) => void,
) {
  const scene = element("div", "scene");
  scene.setAttribute("aria-hidden", "true");
  const caption = element("div", "role-caption");
  caption.setAttribute("aria-live", "polite");
  const choices = element("div", "skins");
  choices.setAttribute("role", "group");
  choices.setAttribute("role", "group");
  choices.setAttribute("aria-label", t("lobby.skin"));
  const buttons = skins.map(({ id, name }) => {
    const choice = button("", () => {
      if (selected === id) return;
      selected = id;
      select(id);
      update();
    });
    choice.title = t(name) + " · " + t(character(id).hint);
    choice.setAttribute("aria-label", t(name));
    choice.append(avatar(id));
    choices.append(choice);
    return choice;
  });
  function update() {
    const current = character(selected);
    scene.replaceChildren(avatar(current.id));
    caption.replaceChildren(element("strong", "", t(current.name)));
    buttons.forEach((choice, i) =>
      choice.setAttribute("aria-pressed", String(current.id === skins[i].id)),
    );
  }
  update();
  return { scene, caption, choices };
}
