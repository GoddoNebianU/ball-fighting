import { OFFENSE, DEFENSE } from "../shared/sim/types";
import { shop } from "../src/app/messages/shop";
import type { GameMap } from "../shared/sim/types";
type Round = {
  seconds: number;
  wallets: number[];
  trades: [number, number, string, number][];
  triggers: Record<string, number>;
  wave: number;
  base: number;
  first_contact: number | null;
  lives: number;
  spawn_hits: number[];
  crossings: number[];
  actions: Record<string, number>;
  breaks: [number, number, number, number[]][];
  winners: string | null;
  actors: [string, number, number, number, number][];
  cells: Record<string, number>[];
};
type Study = { map: GameMap; rounds: Round[]; cols: number; rows: number };
const source = "backend/target/map-survey";
const studies: Study[] = await Bun.file(source + ".json").json();
const layers = {
  presence: "停留时间",
  hits: "命中位置",
  range: "平均交战距离",
  deaths: "阵亡",
  roof: "屋顶停留",
  roof_hits: "屋顶命中",
  driving: "驾驶",
  grove: "树灵活动",
  swings: "树灵挥击",
};
const names = { delta: "潮汐集市", strait: "烬火海峡", bastion: "风暴要塞" };
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
function summarize({ map, rounds, cols, rows }: Study) {
  const total = (field: string) =>
    sum(rounds.map((r) => r.actions[field] ?? 0));
  const heat = rounds[0].cells.map((_, i) => {
    const cell = Object.fromEntries(
      Object.keys(layers).map((key) => [
        key,
        sum(rounds.map((r) => r.cells[i][key])),
      ]),
    );
    cell.range /= cell.hits || 1;
    for (const key of ["presence", "driving", "roof", "grove"]) cell[key] /= 5;
    return cell;
  });
  const count = rounds.length;
  const lanes = rounds[0].crossings.map((_, i) =>
    sum(rounds.map((r) => r.crossings[i])),
  );
  const contact = rounds
    .flatMap((r) => (r.first_contact === null ? [] : [r.first_contact]))
    .sort((a, b) => a - b);
  const median = contact.length
    ? (
        (contact[Math.floor((contact.length - 1) / 2)] +
          contact[Math.floor(contact.length / 2)]) /
        2
      ).toFixed(2) + " 秒"
    : "无";
  const outcomes = rounds.filter((r) => r.winners === "survivors").length;
  const early = rounds
    .flatMap((r) => r.spawn_hits)
    .filter((t) => t <= 2000).length;
  const roles: Record<string, number[]> = {};
  for (const r of rounds)
    for (const [role, , , kills, deaths] of r.actors) {
      const row = (roles[role] ??= [0, 0, 0]);
      row[0]++;
      row[1] += kills;
      row[2] += deaths;
    }
  const players = sum(rounds.map((r) => r.wallets.length));
  const buyers = sum(
    rounds.map((r) => new Set(r.trades.map((t) => t[1])).size),
  );
  const trades = rounds.flatMap((r) => r.trades);
  const modules = [...OFFENSE, ...DEFENSE].map((id) => {
    const orders = trades.filter((t) => t[2] === id);
    const key = id[0].toUpperCase() + id.slice(1);
    return [
      shop[`shop.${id}.name`][1],
      ...[10, 20, 5].map(
        (price) => orders.filter((t) => t[3] === price).length,
      ),
      sum(rounds.map((r) => r.triggers[key] ?? 0)),
    ];
  });
  const info = [
    [((100 * buyers) / players).toFixed(1) + "%", "有购买的玩家占比"],
    [(trades.length / players).toFixed(2), "人均购买次数"],
    [(sum(trades.map((t) => t[3])) / players).toFixed(1), "人均消费"],
    [(sum(rounds.flatMap((r) => r.wallets)) / players).toFixed(1), "人均结余"],
    [count + " 局", "模拟样本"],
    [
      rounds.filter((r) =>
        Object.keys(r.actions).some((a) => a.startsWith("board.")),
      ).length +
        " / " +
        count,
      "有乘员上车的对局",
    ],
    [
      (
        (100 * sum(heat.map((c) => c.driving))) /
        (sum(heat.map((c) => c.presence)) || 1)
      ).toFixed(1) + "%",
      "存活时间中乘车占比",
    ],
    [
      (
        (100 * total("mountedHit")) /
        (sum(heat.map((c) => c.hits)) || 1)
      ).toFixed(1) + "%",
      "命中时攻击者在车上",
    ],
    [total("refit") + " / " + total("wreck"), "改装 / 摧毁载具"],
    [median, "首次命中中位时间"],
    [
      (sum(rounds.map((r) => r.seconds)) / count).toFixed(1) + " 秒",
      "平均局长",
    ],
    [total("claim") + " / " + total("incoming"), "领取 / 投放预告"],
    [total("loot"), "搜屋次数"],
    [total("break") + " / " + total("collapse"), "掩体 / 房屋分区破坏"],
    [
      ((100 * early) / sum(rounds.map((r) => r.lives))).toFixed(1) + "%",
      "出生两秒内受击比例",
    ],
    ...(map.season === "bastion"
      ? [
          [outcomes + " / " + count, "防守成功"],
          [total("pulse") + " / " + total("repair"), "电网放电 / 修复"],
        ]
      : map.season === "strait"
        ? [[total("open"), "吊桥启动"]]
        : []),
  ];
  console.log(
    names[map.season],
    info.map(([v, k]) => k + " " + v).join(" · "),
    "跨岸",
    lanes,
  );
  return {
    name: names[map.season],
    map,
    cols,
    rows,
    heat,
    lanes,
    info,
    roles,
    modules,
  };
}
const data = studies.map(summarize);
const template = await Bun.file(
  new URL("./map-report.html", import.meta.url),
).text();
await Bun.write(
  source + ".html",
  template.replace(/\/\*DATA\*\/\s*null/, () =>
    JSON.stringify({ data, layers }).replaceAll("<", "\\u003c"),
  ),
);
console.log(source + ".html");
