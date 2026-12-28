import {
  FIRE_MAGE,
  NINJA,
  RANGER,
  BERSERKER,
  WARDEN,
  DRUID,
  TEMPEST,
} from "@shared/sim/weapons";
import { element } from "../../ui/dom";
import { t } from "../../i18n";

export const skins = [
  { id: 0, name: "skin.classic", hint: null, color: 0xffa65e },
  { id: FIRE_MAGE, name: "skin.mage", hint: "mage.hint", color: 0xff784e },
  { id: NINJA, name: "skin.ninja", hint: "ninja.hint", color: 0x454875 },
  { id: RANGER, name: "skin.ranger", color: 0x449770, hint: "ranger.hint" },
  {
    id: BERSERKER,
    name: "skin.berserker",
    color: 0xc55b46,
    hint: "berserker.hint",
  },
  { id: WARDEN, name: "skin.warden", color: 0x6489bc, hint: "warden.hint" },
  { id: DRUID, name: "skin.druid", color: 0x89b64b, hint: "druid.hint" },
  { id: TEMPEST, name: "skin.tempest", color: 0x8867ce, hint: "tempest.hint" },
] as const;

const headgear: Record<number, string> = {
  [RANGER]: `<path fill="#225843" d="M14 70Q16 18 86 13L77 23Q105 26 113 66L71 48Z"/><path fill="#ffcf4f" d="M36 46Q8 41 6 10Q36 15 36 46Z"/><path fill="none" stroke="#93532d" d="M106 42Q136 79 99 117Z"/>`,
  [BERSERKER]: `<path fill="#743223" d="M21 55L12 26L37 31L44 9L62 27L87 7L91 28L113 23L105 54Z"/><path fill="#ffe4a2" d="M28 58Q1 55 7 17Q10 39 37 38ZM97 51L96 32Q117 33 120 16Q127 45 97 51Z"/><path stroke="#fbe1b4" d="M31 78L45 67M33 88L45 78"/>`,
  [WARDEN]: `<path fill="#3c5274" d="M17 59Q18 22 62 15Q107 18 111 55L96 49L96 94L76 107L76 48L39 56L40 99L21 85Z"/><path fill="#ffcc66" d="M57 12L73 12L82 48L64 53Z"/><path fill="#6fa0c9" d="M6 77L32 70L53 80Q55 108 30 121Q5 109 6 77Z"/><path stroke="#ffde84" d="M30 83V108M19 93H41"/>`,
  [DRUID]: `<path fill="none" stroke="#784125" stroke-width="7" d="M39 44L27 30L25 8M27 30L9 22L7 12M88 41L100 28L100 9M100 28L118 21L120 12"/><path fill="#38794f" d="M61 49Q23 56 13 32Q42 24 61 49Q81 21 112 31Q98 52 61 49Z"/><circle cx="62" cy="39" r="12" fill="#ffe687"/><circle cx="62" cy="39" r="5" fill="#ee794c"/>`,
  [TEMPEST]: `<path fill="#453581" d="M25 55L8 17L43 35L63 5L83 35L114 14L100 54Z"/><path fill="#96faff" d="M63 9L46 39H60L53 63L83 29H67L75 9Z"/><path fill="none" stroke="#82eeff" d="M16 65L4 85L17 81L11 104M108 54L122 74L111 71L122 96"/>`,
};
export function character(id: number) {
  return skins.find((s) => s.id === id) ?? skins[0];
}

export function avatar(index: number, color: number = character(index).color) {
  const box = element("span", "avatar");
  const fur =
    "#" + ((color ?? skins[0].color) & 0xffffff).toString(16).padStart(6, "0");
  box.setAttribute("role", "img");
  box.setAttribute("aria-label", t(character(index).name));
  box.innerHTML = `<svg viewBox="0 0 128 128" aria-hidden="true">
 <g stroke="#192f40" stroke-width="4.5" fill="${fur}" stroke-linejoin="round">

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
 ${
   index === NINJA
     ? `<path fill="#ef4356" d="M28 54L4 38L12 58L3 72L31 64ZM20 52Q60 35 105 49L109 60Q62 49 20 65Z"/>
<path fill="#202442" d="M23 78Q64 86 107 77Q101 112 65 115Q33 111 23 78Z"/>
<path fill="#ffe6a0" d="M68 41L77 50L68 59L59 50Z"/>`
     : index === FIRE_MAGE
       ? `<path fill="#443572" d="M24 45 Q37 22 55 7 Q64 0 89 11 L74 16 L97 45Z"/>
 <path fill="#f89b36" d="M30 33 Q58 26 87 32 L93 41 L28 44Z"/>
 <path fill="#63539b" d="M7 48 Q8 38 64 38 Q117 38 121 47 Q119 55 66 51 Q10 55 7 48Z"/>
 <path fill="#ffe694" stroke-width="3" d="M65 25 L72 36 L65 46 L58 36Z"/>
 <g transform="rotate(13 108 86)" stroke-width="3"><rect x="106" y="72" width="7" height="45" rx="3" fill="#9d512e"/>
 <path fill="#ffc947" d="M99 66 L110 52 L121 66 L110 81Z"/><path stroke="none" fill="#ff5433" d="M105 67 L110 59 L115 67 L110 74Z"/></g>`
       : (headgear[index] ?? "")
 }
 </g></svg>`;
  return box;
}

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
