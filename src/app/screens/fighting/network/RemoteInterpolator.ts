/**
 * Server-time snapshot interpolation for remote players.
 *
 * Snapshot delivery over the public network arrives in bursts. Interpolating
 * between buffered server timestamps with a short playout delay keeps the
 * rendered position continuous; bounded extrapolation covers short gaps, and
 * a smoothed playhead catches up after a burst without teleporting.
 */

export interface RemotePose {
  x: number;
  y: number;
  aim: number;
  /** Vehicle chassis heading; equals aim when on foot. */
  heading: number;
}

interface RemoteSample extends RemotePose {
  time: number;
}

const INTERPOLATION_DELAY_MS = 100;
const MAX_EXTRAPOLATION_MS = 250;
const CLOCK_GAIN = 0.006;
const MIN_PLAYBACK_RATE = 0.8;
const MAX_PLAYBACK_RATE = 1.6;
const MAX_BUFFER = 48;
const TELEPORT_DISTANCE = 500;
const TELEPORT_GAP_MS = 1000;

function lerpAngle(from: number, to: number, t: number): number {
  let diff = to - from;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return from + diff * t;
}

export class RemoteInterpolator {
  private readonly samples: RemoteSample[] = [];
  private sampledTime?: number;
  private rate = 1;
  private playhead: number | null = null;

  public reset(): void {
    this.samples.length = 0;
    this.playhead = null;
  }

  /** Add a snapshot; returns true when the buffer reset and the caller should snap. */
  public push(
    time: number,
    x: number,
    y: number,
    aim: number,
    heading: number = aim,
  ): boolean {
    const last = this.samples[this.samples.length - 1];
    if (last) {
      if (time <= last.time) return false;
      const gap = time - last.time;
      const distance = Math.hypot(x - last.x, y - last.y);
      if (gap > TELEPORT_GAP_MS || distance > TELEPORT_DISTANCE) {
        this.samples.length = 0;
        this.playhead = null;
      }
    }
    const reset = this.samples.length === 0;
    this.samples.push({ time, x, y, aim, heading });
    if (this.samples.length > MAX_BUFFER) {
      this.samples.splice(0, this.samples.length - MAX_BUFFER);
    }
    return reset;
  }

  public advance(
    dtSeconds: number,
    delayMs = INTERPOLATION_DELAY_MS,
  ): RemotePose | null {
    const count = this.samples.length;
    if (count === 0) return null;
    const latest = this.samples[count - 1];
    const desired = latest.time - delayMs;
    const dtMs = Math.max(0, Math.min(100, dtSeconds * 1000));
    if (this.playhead === null) {
      this.playhead = desired;
      this.sampledTime = latest.time;
      this.rate = 1;
    } else {
      // A frozen packet timestamp is not drift. Adjust once per delivery.
      if (this.sampledTime !== latest.time) {
        this.sampledTime = latest.time;
        const error = desired - this.playhead;
        this.rate = Math.max(
          MIN_PLAYBACK_RATE,
          Math.min(MAX_PLAYBACK_RATE, 1 + error * CLOCK_GAIN),
        );
      }
      this.playhead += dtMs * this.rate;
      const maxTime = latest.time + MAX_EXTRAPOLATION_MS;
      if (this.playhead > maxTime) this.playhead = maxTime;
    }
    return this.poseAt(this.playhead);
  }

  private poseAt(time: number): RemotePose {
    const samples = this.samples;
    const first = samples[0];
    if (time <= first.time) {
      return {
        x: first.x,
        y: first.y,
        aim: first.aim,
        heading: first.heading,
      };
    }
    const last = samples[samples.length - 1];
    if (time >= last.time) {
      if (samples.length < 2) {
        return {
          x: last.x,
          y: last.y,
          aim: last.aim,
          heading: last.heading,
        };
      }
      const previous = samples[samples.length - 2];
      const span = last.time - previous.time;
      if (span <= 0.001) {
        return {
          x: last.x,
          y: last.y,
          aim: last.aim,
          heading: last.heading,
        };
      }
      const age = Math.min(MAX_EXTRAPOLATION_MS, time - last.time) / 1000;
      return {
        x: last.x + ((last.x - previous.x) / span) * 1000 * age,
        y: last.y + ((last.y - previous.y) / span) * 1000 * age,
        aim: last.aim,
        heading: last.heading,
      };
    }
    let low = 0;
    let high = samples.length - 1;
    while (low + 1 < high) {
      const mid = (low + high) >> 1;
      if (samples[mid].time <= time) low = mid;
      else high = mid;
    }
    const from = samples[low];
    const to = samples[high];
    const span = to.time - from.time;
    const alpha = span <= 0.001 ? 0 : (time - from.time) / span;
    return {
      x: from.x + (to.x - from.x) * alpha,
      y: from.y + (to.y - from.y) * alpha,
      aim: lerpAngle(from.aim, to.aim, alpha),
      heading: lerpAngle(from.heading, to.heading, alpha),
    };
  }
}
