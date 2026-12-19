import { t } from "../../i18n";

export const skins = [
  { name: "skin.classic", color: 0xffa65e },
  { name: "skin.cat", color: 0x73b9ec },
  { name: "skin.bunny", color: 0xf49cb2 },
  { name: "skin.bear", color: 0xdca16f },
] as const;

export function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 1))}…`;
}

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text = "",
) {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}
export function button(text: string, onClick: () => void, className = "") {
  const node = element("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

const ears = [
  "",
  '<path d="M21 62L24 25Q25 20 30 23L55 40M74 41L100 23Q105 20 106 25L109 65"/>',
  '<ellipse cx="46" cy="31" rx="11" ry="26" transform="rotate(-18 46 31)"/><ellipse cx="81" cy="31" rx="11" ry="26" transform="rotate(18 81 31)"/>',
  '<circle cx="31" cy="43" r="16"/><circle cx="97" cy="43" r="16"/>',
];

export function avatar(index: number, color: number = skins[index]?.color) {
  const box = element("span", "avatar");
  const fur =
    "#" + ((color ?? skins[0].color) & 0xffffff).toString(16).padStart(6, "0");
  box.setAttribute("role", "img");
  box.setAttribute("aria-label", t((skins[index] ?? skins[0]).name));
  box.innerHTML = `<svg viewBox="0 0 128 128" aria-hidden="true">
 <g stroke="#192f40" stroke-width="4.5" fill="${fur}" stroke-linejoin="round">
 ${ears[index] ?? ""}
 <circle cx="64" cy="74" r="44"/>
 <path d="M23 70Q34 119 85 107Q95 104 104 92Q88 124 52 116Q22 106 23 70" fill="#192f40" opacity=".14" stroke="none"/>
 <ellipse cx="42" cy="48" rx="9" ry="4" transform="rotate(-34 42 48)" fill="white" opacity=".48" stroke="none"/>
 <ellipse cx="62" cy="69" rx="13" ry="17" fill="white" stroke-width="3"/>
 <ellipse cx="86" cy="69" rx="12" ry="16" fill="white" stroke-width="3"/>
 <g fill="#192f40" stroke="none"><ellipse cx="67" cy="70" rx="6" ry="9"/><ellipse cx="90" cy="70" rx="6" ry="9"/></g>
 <path d="M67 92Q74 99 81 91" fill="none" stroke-linecap="round" stroke-width="3"/>
 <path d="M40 86h7M96 85h4" stroke="#ed7667" stroke-width="5" stroke-linecap="round"/>
 <ellipse cx="44" cy="111" rx="20" ry="11" transform="rotate(-9 44 111)"/>
 <ellipse cx="95" cy="108" rx="19" ry="11" transform="rotate(-23 95 108)"/>
 </g></svg>`;
  return box;
}
