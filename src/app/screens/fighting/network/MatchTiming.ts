import type { BulletSnapshot } from "@shared/sim/types";
import { ARENA } from "@shared/sim/config";

// Estimate variation in delivery time, independent of snapshot spacing.
export class MatchTiming {
  private receivedAt?: number;
  private serverTime = 0;
  jitterMs = 0;

  receive(serverTime: number, now: number) {
    if (this.receivedAt !== undefined) {
      const elapsed = now - this.receivedAt;
      const span = serverTime - this.serverTime;
      if (span <= 0) return;
      if (elapsed > 1000 || span > 1000) this.jitterMs = 0;
      else this.jitterMs += (Math.abs(elapsed - span) - this.jitterMs) / 16;
    }
    this.receivedAt = now;
    this.serverTime = serverTime;
  }

  get delayMs() {
    return 100 + Math.min(100, 2 * this.jitterMs);
  }
}

// Straight projectiles share one clock. Keep a short interpolation window and
// never keep a projectile alive once the authoritative snapshot removes it.
export class BulletPlayback {
  private readonly previous = new Map<string, BulletSnapshot>();
  private readonly firstSeen = new Map<string, number>();
  private latest: readonly BulletSnapshot[] = [];
  private rate = 1;
  private time?: number;
  private span = 0;
  private cursor = 0;

  push(time: number, bullets: readonly BulletSnapshot[]) {
    if (this.time !== undefined && time <= this.time) return;
    this.span = this.time === undefined ? 0 : time - this.time;
    this.previous.clear();
    const target = time - 1000 / ARENA.snapshotRate;
    if (this.span > 0 && this.span <= 250) {
      for (const b of this.latest) this.previous.set(b.id, b);
      this.rate = Math.max(
        0.75,
        Math.min(1.4, 1 + (target - this.cursor) * 0.008),
      );
    } else {
      this.cursor = target;
      this.rate = 1;
    }
    for (const id of this.firstSeen.keys()) {
      if (!this.previous.has(id)) this.firstSeen.delete(id);
    }
    for (const b of bullets) {
      if (!this.firstSeen.has(b.id)) this.firstSeen.set(b.id, time);
    }
    this.latest = bullets;
    this.time = time;
  }

  advance(dt: number) {
    if (this.time === undefined) return;
    this.cursor = Math.min(
      this.time + 50,
      Math.max(this.time - 100, this.cursor + dt * 1000 * this.rate),
    );
  }

  pose(b: BulletSnapshot) {
    if (this.time === undefined) return b;
    const age = this.cursor - this.time;
    const prev = this.previous.get(b.id);
    if (age <= 0) {
      if (!prev) return b;
      // A burst can put the cursor before both samples. Continue the straight
      // segment back only as far as the first observed position.
      const start = this.firstSeen.get(b.id) ?? this.time;
      const t = 1 + (Math.max(start, this.cursor) - this.time) / this.span;
      return {
        x: prev.x + (b.x - prev.x) * t,
        y: prev.y + (b.y - prev.y) * t,
        z: prev.z + (b.z - prev.z) * t,
      };
    }
    return {
      x: b.x + (b.vx * age) / 1000,
      y: b.y + (b.vy * age) / 1000,
      z: b.z + (prev ? ((b.z - prev.z) * age) / this.span : 0),
    };
  }
}
