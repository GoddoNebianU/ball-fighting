import { element } from "../../ui/dom";
const paths = {
  rooms: "M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v5H3zM14 15h7v5h-7z",
  create: "M5 12h14M12 5v14",
  help: "M3 5Q8 3 12 6Q16 3 21 5V20Q16 18 12 21Q8 18 3 20ZM12 6V21",
  settings:
    "M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M13 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0",
  edit: "m4 16 13-13 4 4-13 13-5 1zM14 6l4 4",
};
export function icon(name: keyof typeof paths) {
  const span = element("span", "icon");
  span.innerHTML = `<svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="2"><path d="${paths[name]}"/></svg>`;
  return span;
}
