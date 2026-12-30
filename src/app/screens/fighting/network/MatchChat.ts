import { t } from "../../../i18n";
import { button, element } from "../../../ui/dom";

export class MatchChat {
  private bar: HTMLDivElement | null = null;
  get active() {
    return !!this.bar;
  }
  constructor(
    private readonly send: (message: string) => void,
    private readonly suspend: (open: boolean) => void,
  ) {}
  refreshLanguage() {
    const input = this.bar?.querySelector("input");
    if (input) {
      input.placeholder = t("hud.chatPlaceholder");
      input.setAttribute("aria-label", t("hud.chatAria"));
    }
    const send = this.bar?.querySelector("button");
    if (send) send.textContent = t("chat.send");
    this.bar?.lastElementChild?.setAttribute("aria-label", t("common.cancel"));
  }
  open() {
    if (this.active) return;
    const bar = (this.bar = element("div", "bf-chat-bar"));
    const input = element("input");
    input.maxLength = 120;
    input.autocomplete = "off";
    input.spellcheck = false;
    const submit = () => {
      const value = input.value.trim();
      if (value) this.send(value);
      this.close();
    };
    let composing = false;
    input.addEventListener("compositionstart", () => {
      composing = true;
    });
    input.addEventListener("compositionend", () => {
      composing = false;
    });
    input.onkeydown = (event) => {
      if (
        event.key !== "Enter" ||
        event.isComposing ||
        composing ||
        event.keyCode === 229
      )
        return;
      event.preventDefault();
      submit();
    };
    bar.append(
      input,
      button("", submit),
      button("×", () => this.close()),
    );
    this.refreshLanguage();
    this.suspend(true);
    document.body.append(bar);
    input.focus();
  }
  close() {
    if (!this.bar) return;
    this.bar.remove();
    this.bar = null;
    this.suspend(false);
  }
}
