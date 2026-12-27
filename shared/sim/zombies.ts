// The server appends the archetype to the stable spawn ID.
const roles = [
  "red_hoodie",
  "cop",
  "runner",
  "chef",
  "bloater",
  "brute",
] as const;

export function zombieRole(id: string) {
  const tag = id.slice(id.lastIndexOf("-") + 1);
  return roles.find((role) => role === tag) ?? "red_hoodie";
}
