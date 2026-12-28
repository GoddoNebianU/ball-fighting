import type { VehicleSnapshot } from "@shared/sim/types";

import { steel, rubber, olive, type ModelBrush } from "./BattleParts";
export function drawRig(
  brush: ModelBrush,
  v: VehicleSnapshot,
  aim: number,
  now: number,
) {
  const e = v.equipment!;
  const b = brush.part;
  const active = e.active > now;
  const gold = 0xe09926,
    fire = 0xd54326,
    blue = 0x328ca6,
    ice = 0x99efff,
    white = 0xf6f1df;
  const paint =
    e.id === "rigMedic" || e.id === "rigRescue"
      ? white
      : ["rigFlame", "rigWater", "rigJet", "rigDrifter"].includes(e.id)
        ? fire
        : [
              "rigHive",
              "rigArc",
              "rigRail",
              "rigShield",
              "rigRadar",
              "rigHover",
            ].includes(e.id)
          ? blue
          : gold;
  const tracks = [
    "rigHammer",
    "rigPlow",
    "rigRescue",
    "rigShield",
    "rigMortar",
  ].includes(e.id);
  const spin = now * 0.012;
  const turret = aim - brush.yaw;
  b(rubber, 0, 0, 18, 91, 55, 19, "panel");
  b(paint, 0, 0, 32, 94, 57, 19, "panel");
  b(0x243742, 2, 0, 44, 31, 47, 17, "glass");
  for (const s of [-1, 1]) {
    if (tracks || e.id === "rigHover")
      b(rubber, 0, s * 30, 15, 102, 18, 28, "panel");
    if (e.id !== "rigHover")
      for (const j of tracks ? [-2, -1, 0, 1, 2] : [-1, 1]) {
        const x = j * (tracks ? 17 : 29);
        b(
          rubber,
          x,
          s * 31,
          14,
          tracks ? 19 : 28,
          14,
          tracks ? 19 : 28,
          "tire",
        );
        b(steel, x, s * 39, 14, 12, 2, 12, "tire");
      }
    b(white, 46, s * 19, 32, 6, 12, 7);
    b(active ? ice : paint, 0, s * 26, 48, 38, 4, 8, "panel");
  }
  const gun = (y: number, len: number, width: number, color = steel) => {
    b(
      color,
      Math.cos(turret) * len * 0.62 - Math.sin(turret) * y,
      Math.sin(turret) * len * 0.62 + Math.cos(turret) * y,
      52,
      len,
      width,
      width,
      "panel",
      turret,
    );
  };
  const cross = (x: number, z: number) => {
    b(fire, x, 0, z, 9, 29, 4);
    b(fire, x, 0, z, 24, 9, 4);
  };
  switch (e.id) {
    case "rigPlow":
      for (const s of [-1, 1])
        b(gold, 58, s * 24, active ? 17 : 30, 10, 55, 35, "panel", s * 0.45);
      break;
    case "rigRoller":
      b(steel, 55, 0, 21, 45, 95, 45, "tire");
      for (const s of [-1, 1]) b(gold, 55, 47 * s, 21, 24, 5, 24, "tire");
      break;
    case "rigFork":
      for (const s of [-1, 1]) {
        b(steel, 42, s * 18, 38, 7, 7, 70);
        b(rubber, 68, s * 18, e.cargo ? 42 : 10, 60, 6, 5);
      }
      break;
    case "rigTow":
      b(gold, -41, 0, 62, 60, 12, 13, "panel", 0, -0.8);
      b(rubber, -62, 0, 70, 4, 4, 35);
      b(steel, -62, 0, 54, 15, 15, 10, "ring");
      break;
    case "rigBrush":
      for (const s of [-1, 1]) {
        b(steel, 25, s * 44, 15, 43, 43, 19, "round");
        b(gold, 25, s * 44, 27, 37, 6, 5, "box", spin * s);
      }
      break;
    case "rigHammer":
      b(steel, 35, 0, 65, 16, 17, 100);
      b(
        gold,
        35,
        0,
        active ? 48 + Math.min(60, (e.active - now) * 0.08) : 65,
        38,
        43,
        27,
        "panel",
      );
      break;
    case "rigHopper":
      for (const s of [-1, 1])
        for (let i = 0; i < 5; i++)
          b(gold, -4, s * 37, 18 + i * 6, 21, 21, 4, "ring");
      break;
    case "rigDrifter":
      b(rubber, -45, 0, 55, 18, 95, 7, "panel");
      b(fire, -43, 0, 45, 5, 12, 19);
      break;
    case "rigJet":
      for (const s of [-1, 1])
        b(steel, -29, s * 19, 51, 28, 28, 47, "cone", 0, Math.PI / 2);
      break;
    case "rigRescue":
      b(white, -33, 0, 47, 35, 60, 22, "panel");
      cross(-33, 60);
      b(steel, -57, 0, 31, 27, 50, 5, "box", 0, 0.48);
      break;
    case "rigCable":
      for (const s of [-1, 1]) b(steel, 0, 29 * s, 61, 7, 7, 70);
      b(gold, 0, 0, 97, 30, 74, 7);
      b(rubber, 0, 0, 106, 22, 13, 22, "tire");
      break;
    case "rigHover":
      b(steel, -36, 0, 53, 59, 59, 12, "ring");
      b(white, -36, 0, 60, 49, 6, 5, "box", spin);
      break;
    case "rigMortar":
      b(rubber, -27, 0, 61, 26, 26, 63, "round", turret, 0.44);
      b(olive, -25, 0, 45, 37, 37, 18, "round");
      break;
    case "rigBroadside":
      for (const s of [-1, 1])
        for (const j of [-1, 0, 1])
          b(steel, 32 * j, s * 39, 45, 12, 48, 12, "panel");
      break;
    case "rigRail":
      gun(-9, 92, 9);
      gun(9, 92, 9);
      gun(0, 85, 4, ice);
      break;
    case "rigFlame":
    case "rigWater":
      b(e.id === "rigWater" ? blue : fire, -31, 0, 52, 32, 58, 32, "tire");
      gun(0, 57, 13);
      break;
    case "rigArc":
      for (const s of [-1, 1]) {
        b(steel, -31, 23 * s, 62, 6, 6, 49);
        b(ice, -31, 23 * s, 89, 17, 17, 17, "ball");
      }
      break;
    case "rigSaw":
      b(steel, 41, 0, 44, 48, 48, 7, "round");
      for (let i = 0; i < 4; i++)
        b(white, 41, 0, 44, 54, 6, 6, "box", spin + i * 0.785);
      break;
    case "rigShield":
      b(blue, 51, 0, 36, 9, 88, 63, "panel");
      b(ice, 57, 0, 50, 3, 68, 7);
      break;
    case "rigNet":
      b(olive, -35, 0, 49, 28, 77, 28, "tire");
      for (let i = -3; i <= 3; i++)
        b(white, -35, i * 10, 49, 30, 2, 30, "tire");
      break;
    case "rigMagnet":
      for (const s of [-1, 1]) {
        b(fire, 48, s * 18, 49, 47, 14, 14, "panel");
        b(white, 70, s * 18, 49, 12, 14, 14);
      }
      break;
    case "rigBarrier":
      for (let j = 0; j < 3; j++)
        b(j === 1 ? white : gold, -26 - j * 9, 0, 53, 7, 77, 34, "panel");
      break;
    case "rigHive":
      for (let j = 0; j < 3; j++) {
        const a = spin * 0.2 + j * 2.094;
        const r = active && j < e.cargo ? 83 : 19;
        b(
          ice,
          Math.cos(a) * r - 15,
          Math.sin(a) * r,
          r + 43,
          23,
          23,
          9,
          "round",
        );
      }
      break;
    case "rigMedic":
      b(white, -31, 0, 48, 36, 61, 38, "panel");
      cross(-31, 69);
      for (const s of [-1, 1])
        b(s > 0 ? blue : fire, 17, s * 19, 59, 11, 15, 9);
      break;
    case "rigWeld":
      gun(0, 63, 7, gold);
      b(blue, -32, 0, 56, 25, 25, 40, "round");
      break;
    case "rigSupply":
      for (const s of [-1, 1]) {
        b(olive, -30, s * 16, 51, 30, 29, 24, "panel");
        b(white, -30, s * 16, 65, 15, 6, 3);
        b(white, -30, s * 16, 65, 6, 17, 3);
      }
      break;
    case "rigLure":
      b(steel, -29, 0, 60, 7, 7, 54);
      b(fire, -29, 0, 87, 42, 42, 32, "cone", turret, 1.57);
      break;
    case "rigRadar":
      b(steel, -31, 0, 65, 6, 6, 48);
      b(white, -31, 0, 90, 15, 62, 30, "panel", spin * 0.18, 0.3);
      break;
    case "rigSalvage":
      b(gold, -40, 0, 47, 50, 66, 21, "panel", 0, 0.24);
      b(rubber, -40, 0, 59, 42, 52, 5);
      if (e.cargo) b(0xffca32, -40, 0, 66, 32, 37, 18, "ball");
      break;
  }
  if (!active && !(e.id === "rigCable" && e.cargo === 2)) return;
  const fixed = [
    "rigArc",
    "rigRail",
    "rigCable",
    "rigNet",
    "rigHammer",
  ].includes(e.id);
  const from = fixed ? e.origin : v;
  const dx = e.target.x - from.x,
    dy = e.target.y - from.y;
  const ox =
    (from.x - v.x) * Math.cos(brush.yaw) + (from.y - v.y) * Math.sin(brush.yaw);
  const oy =
    (from.y - v.y) * Math.cos(brush.yaw) - (from.x - v.x) * Math.sin(brush.yaw);
  const direction = e.direction - brush.yaw;
  const x = dx * Math.cos(brush.yaw) + dy * Math.sin(brush.yaw),
    y = dy * Math.cos(brush.yaw) - dx * Math.sin(brush.yaw);
  const a = Math.atan2(y, x),
    length = Math.hypot(x, y);
  switch (e.id) {
    case "rigShield":
      b(
        ice,
        56 * Math.cos(direction),
        56 * Math.sin(direction),
        34,
        6,
        154,
        54,
        "panel",
        direction,
      );
      break;
    case "rigBarrier":
      b(ice, x, y, 34, 6, 154, 54, "panel", direction);
      break;
    case "rigSaw":
      b(white, x, y, 28, 52, 52, 12, "round");
      b(fire, x, y, 37, 47, 6, 4, "box", spin);
      break;
    case "rigLure":
      b(fire, x, y, 24, 35, 35, 45, "cone");
      b(white, x, y, 4, 90, 90, 4, "ring");
      break;
    case "rigHammer":
    case "rigRadar":
    case "rigMedic":
      b(e.id === "rigHammer" ? fire : ice, ox, oy, 4, 245, 245, 5, "ring");
      break;
    case "rigNet":
      for (let i = -3; i <= 3; i++)
        b(
          white,
          ox + x / 2 + i * 11 * Math.cos(a),
          oy + y / 2 + i * 11 * Math.sin(a),
          6,
          3,
          80,
          4,
          "box",
          a,
        );
      break;
    case "rigFlame":
    case "rigWater":
      if (e.id === "rigFlame" && e.active - now <= 2000) {
        for (let i = 0; i < 7; i++)
          b(
            i % 2 ? fire : gold,
            x + Math.cos(i) * 34,
            y + Math.sin(i) * 34,
            15,
            29,
            28,
            41 + 12 * Math.sin(spin + i),
            "cone",
          );
        break;
      }
      for (let j = 1; j <= 6; j++)
        b(
          e.id === "rigFlame" ? 0xff8120 : ice,
          (x * j) / 6,
          (y * j) / 6,
          38 + 6 * Math.sin(spin + j),
          40,
          10 + j * 7,
          22,
          "ball",
          a,
        );
      break;
    case "rigWeld":
    case "rigRail":
    case "rigArc":
    case "rigBroadside":
    case "rigTow":
    case "rigCable":
      b(
        e.id === "rigTow" ? steel : ice,
        ox + x / 2,
        oy + y / 2,
        36,
        length,
        5,
        5,
        "box",
        a,
      );
      break;
  }
}
export function drawVehicle(
  brush: ModelBrush,
  v: VehicleSnapshot,
  aim: number,
  time: number,
) {
  const b = brush.part;
  if (v.kind === "horse") {
    b(0x6e422a, 0, 0, 40, 72, 28, 34, "ball");
    b(0x32241e, 0, 0, 54, 32, 35, 12, "panel");
    for (const side of [-1, 1]) {
      b(0x452e20, 34, side * 7, 88, 8, 7, 14, "cone");
      b(rubber, 43, side * 8, 81, 4, 4, 4, "ball");
      b(0x251d17, 1, side * 15, 39, 4, 4, 28);
    }
    b(0x573325, 29, 0, 59, 21, 22, 46, "ball", 0, 0.35);
    b(0x855135, 40, 0, 77, 34, 17, 22, "ball");
    b(0x302720, -35, 0, 37, 10, 12, 42, "ball", 0, -0.4);
    for (const i of [-1, 1])
      for (const j of [-1, 1])
        b(
          0x4e3121,
          i * 20,
          j * 9,
          18,
          9,
          9,
          38,
          "round",
          0,
          Math.sin(time * 0.016) *
            i *
            j *
            Math.min(0.55, Math.abs(v.speed) / 550),
        );
  } else if (v.kind === "heli") {
    b(olive, 0, 0, 36, 103, 56, 52, "ball");
    b(steel, 0, 0, 76, 9, 9, 35, "round");
    for (const side of [-1, 1]) {
      b(0x52666b, 12, side * 21, 47, 25, 7, 20, "panel");
      b(0x485444, -19, side * 19, 56, 36, 14, 11, "panel");
      b(0x1c2423, -36, side * 19, 56, 8, 12, 9, "panel");
      for (const x of [-18, 17]) b(steel, x, side * 22, 17, 4, 5, 18);
      b(side > 0 ? 0xdd4a2b : 0x36e98e, -38, side * 22, 42, 5, 5, 5, "ball");
    }
    b(0x324950, 26, 0, 42, 60, 52, 37, "ball");
    b(olive, -74, 0, 39, 86, 13, 14);
    b(olive, -110, 0, 57, 17, 9, 43);
    for (const i of [-1, 1]) b(steel, 0, 25 * i, 9, 80, 5, 5);
    for (const i of [0, 1])
      b(
        rubber,
        0,
        0,
        93,
        190,
        7,
        3,
        "box",
        (i * Math.PI) / 2 + (v.driverId ? time * 0.025 : 0),
      );
  } else if (v.kind === "tank") {
    for (const i of [-1, 1]) {
      b(rubber, 0, i * 33, 15, 104, 19, 29, "panel");
      for (let j = -2; j <= 2; j++) {
        b(0x484c39, j * 19, i * 42, 15, 17, 5, 17, "tire");
        b(0x8c8867, j * 19, i * 45, 15, 8, 2, 8, "tire");
      }
      b(0x828265, -32, i * 18, 47, 25, 12, 9, "panel");
      for (let j = -3; j <= 3; j++) b(steel, -32 + j * 3, i * 18, 52, 1, 10, 1);
      for (let j = -4; j <= 4; j++) b(steel, j * 11, i * 33, 30, 8, 19, 3);
    }
    b(olive, 0, 0, 29, 103, 56, 34, "panel");
    for (const side of [-1, 1])
      b(0xffdcc0, 48, side * 19, 45, 9, 9, 5, "panel");
    b(steel, -29, -19, 71, 2, 2, 46, "round");
    b(0x51583e, -6, 0, 51, 54, 47, 25, "round");
    brush.yaw = aim;
    // Sloped cheek armor, commander hatch, periscope and smoke launchers.
    b(0x39412f, -7, 0, 63, 47, 41, 5, "round");
    b(0x777e51, -8, 0, 66, 43, 38, 5, "round");
    b(0x272f2d, -12, -5, 69, 23, 23, 5, "round");
    b(0x92936c, -12, -5, 72, 19, 19, 4, "round");
    b(steel, -12, -5, 75, 11, 3, 3);
    b(0x35443a, 4, 9, 70, 13, 9, 8, "panel");
    b(0x93d7e0, 10, 9, 71, 2, 7, 4);
    for (const side of [-1, 1]) {
      b(0x666f4a, 9, side * 18, 55, 31, 11, 20, "panel", -side * 0.33, -0.08);
      for (let j = 0; j < 3; j++)
        b(0x313a30, -16 + 7 * j, side * 23, 61, 6, 6, 10, "round", 0, 0.42);
      b(0xafaa77, 1, side * 19, 64, 12, 2, 3);
    }
    b(steel, 51, 0, 55, 86, 8, 9, "panel");
    b(olive, 31, 0, 55, 24, 17, 14, "panel");
    for (let i = 0; i < 4; i++)
      b(0x595d4d, 46 + i * 6, 0, 55, 3, 10, 11, "panel");
    b(rubber, 90, 0, 55, 14, 11, 12);
    b(0x141915, 97, 0, 55, 2, 8, 8);
    for (const x of [86, 91]) b(steel, x, 0, 62, 2, 9, 1);
  } else {
    b(0x8b7c57, 0, 0, 23, 91, 49, 27, "panel");
    b(0x293e42, -4, 0, 42, 52, 44, 24, "panel");
    b(steel, -44, 0, 37, 26, 26, 12, "round");
    b(olive, -44, 0, 44, 13, 13, 3, "round");
    b(olive, 30, 0, 36, 21, 40, 6, "panel");
    for (let i = -3; i <= 3; i++) b(rubber, 46, i * 3, 23, 3, 2, 13);
    for (const side of [-1, 1]) {
      b(0x982d20, -45, side * 18, 25, 4, 9, 6);
      b(olive, 15, side * 26, 46, 8, 6, 5, "panel");
      b(olive, -4, side * 22, 44, 4, 3, 20);
      b(steel, 0, side * 22, 35, 77, 4, 3);
    }

    b(olive, -6, 0, 56, 42, 47, 5);
    for (const i of [-1, 1]) {
      b(0xffeabd, 46, i * 16, 27, 4, 11, 8);
      for (const j of [-1, 1]) {
        b(rubber, j * 28, i * 28, 15, 30, 15, 30, "tire");
        b(0x706e62, j * 28, i * 36, 15, 19, 3, 19, "tire");
        b(steel, j * 28, i * 38, 15, 9, 2, 9, "tire");
      }
    }
  }
}
// Face the camera, then move the pupils independently toward the weapon.
// Keep the volume approximately constant as the body lands and compresses.
