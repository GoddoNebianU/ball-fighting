/** WebAudio effects and match music. See public/audio/CREDITS.txt. */
import { cueFor, SAMPLE_NAMES, TRACK_LUFS, type SfxName } from "./audioCatalog";
export type { SfxName } from "./audioCatalog";

interface PlayOptions {
  weaponIndex?: number;
  x?: number;
  y?: number;
  volume?: number;
}

const MAX_AUDIBLE_DISTANCE = 920;

class GameAudio {
  private queue: string[] = [];
  private previousTrack = "";
  private nextTrack(): void {
    if (!this.music) return;
    if (!this.queue.length) this.queue = Object.keys(TRACK_LUFS);
    const choices = this.queue.filter((t) => t !== this.previousTrack);
    const track = choices[Math.floor(Math.random() * choices.length)];
    this.queue.splice(this.queue.indexOf(track), 1);
    this.previousTrack = track;
    if (this.ctx && this.musicLevel) {
      const now = this.ctx.currentTime;
      this.musicLevel.gain.cancelScheduledValues(now);
      this.musicLevel.gain.setValueAtTime(0, now);
      this.musicLevel.gain.linearRampToValueAtTime(
        this.trackLevel(),
        now + 0.55,
      );
    }
    this.music.src = import.meta.env.BASE_URL + "audio/" + track + ".mp3";
    if (this.playing) void this.music.play().catch(() => {});
  }
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private volume = 0.7;
  private muted = false;
  private listener = { x: 0, y: 0 };
  private unlockInstalled = false;

  private music?: HTMLAudioElement;
  private playing = false;
  private musicLevel?: GainNode;
  private musicVolume = 0.56;
  private samples = new Map<string, Promise<AudioBuffer | undefined>>();
  private wave = 0;
  private musicDuck?: GainNode;
  private nextImpact = 0;
  private nextDucking = 0;

  private trackLevel(): number {
    if (this.muted) return 0;
    const lufs = TRACK_LUFS[this.previousTrack] ?? -16;
    return this.musicVolume ** 2 * 0.55 * 10 ** ((-16 - lufs) / 20);
  }

  private duck(ctx: AudioContext, depth: number, hold: number): void {
    const now = ctx.currentTime;
    if (!this.musicDuck || (now < this.nextDucking && depth > 0.45)) return;
    this.nextDucking = now + hold;
    const param = this.musicDuck.gain;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(depth, now, 0.025);
    param.setTargetAtTime(1, now + hold, 0.18);
  }

  public setWave(wave: number): void {
    if (wave === this.wave) return;
    this.wave = wave;
    const ctx = this.ctx;
    if (!wave || !ctx) return;
    this.duck(ctx, 0.4, 0.7);
    this.play("wave");
  }

  public setMusicVolume(value: number): void {
    this.musicVolume = Math.max(0, Math.min(1, value));
    if (this.musicLevel && this.ctx) {
      this.musicLevel.gain.cancelScheduledValues(this.ctx.currentTime);
      this.musicLevel.gain.setTargetAtTime(
        this.trackLevel(),
        this.ctx.currentTime,
        0.025,
      );
    }
  }
  public setMusic(active: boolean): void {
    const starting = active && !this.playing;
    this.playing = active;
    if (!active) {
      this.wave = 0;
      this.music?.pause();
      return;
    }
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    if (!this.music) {
      this.music = new Audio();
      this.music.addEventListener("ended", () => {
        if (this.playing) this.nextTrack();
      });
      const level = ctx.createGain();
      this.musicLevel = level;
      this.musicDuck = ctx.createGain();
      ctx
        .createMediaElementSource(this.music)
        .connect(level)
        .connect(this.musicDuck)
        .connect(this.master);
    }
    if (starting || !this.music.src) {
      this.nextTrack();
      return;
    }
    if (this.music.paused)
      void this.music.play().catch(() => {
        /* retry on input */
      });
  }

  private loadSample(
    ctx: AudioContext,
    name: string,
  ): Promise<AudioBuffer | undefined> {
    const cached = this.samples.get(name);
    if (cached) return cached;
    const pending = fetch(
      import.meta.env.BASE_URL + "audio/sfx/" + name + ".wav",
    )
      .then((response) => {
        if (!response.ok) throw new Error(response.statusText);
        return response.arrayBuffer();
      })
      .then((data) => ctx.decodeAudioData(data))
      .catch(() => {
        // A transient failure can be retried the next time this cue is used.
        this.samples.delete(name);
        return undefined;
      });
    this.samples.set(name, pending);
    return pending;
  }

  public installUnlockHandlers(): void {
    if (this.unlockInstalled) return;
    this.unlockInstalled = true;
    const unlock = (): void => {
      void this.resume();
      if (this.playing && this.music?.paused) this.setMusic(true);
    };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock);
    window.addEventListener("touchstart", unlock, { passive: true });
  }

  public async resume(): Promise<void> {
    const ctx = this.ensure();
    if (ctx && ctx.state === "suspended") {
      try {
        await ctx.resume();
      } catch {
        // Browser refused to resume; the next gesture retries.
      }
    }
  }

  public setVolume(value: number): void {
    this.volume = Math.max(0, Math.min(1, value));
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(
        this.muted ? 0 : this.volume * this.volume,
        this.ctx.currentTime,
        0.02,
      );
    }
  }

  public setMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(
        this.muted ? 0 : this.volume * this.volume,
        this.ctx.currentTime,
        0.02,
      );
    }
    if (this.musicLevel && this.ctx) {
      this.musicLevel.gain.cancelScheduledValues(this.ctx.currentTime);
      this.musicLevel.gain.setTargetAtTime(
        this.trackLevel(),
        this.ctx.currentTime,
        0.025,
      );
    }
  }

  public setListener(x: number, y: number): void {
    this.listener.x = x;
    this.listener.y = y;
  }

  public play(name: SfxName, options: PlayOptions = {}): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;

    let spatialGain = 1;
    let pan = 0;
    if (options.x !== undefined && options.y !== undefined) {
      const dx = options.x - this.listener.x;
      const dy = options.y - this.listener.y;
      const distance = Math.hypot(dx, dy);
      spatialGain = Math.max(0, 1 - distance / MAX_AUDIBLE_DISTANCE) ** 1.5;
      if (spatialGain <= 0.01) return;
      pan = Math.max(-0.75, Math.min(0.75, dx / 460));
    }
    const gain = spatialGain * (options.volume ?? 1);
    if (name === "hit") {
      // Several pellets can land in the same simulation tick.
      if (ctx.currentTime < this.nextImpact) return;
      this.nextImpact = ctx.currentTime + 0.032;
    }
    if (name === "hurt") this.duck(ctx, 0.66, 0.18);
    if (name === "crash" && gain > 0.35) this.duck(ctx, 0.65, 0.28);

    const [sample, level, rate = 1] = cueFor(name, options.weaponIndex);
    const master = this.master;
    const now = ctx.currentTime;
    void this.loadSample(ctx, sample).then((buffer) => {
      // Don't replay a backlog of missed shots after a slow initial download.
      if (!buffer || ctx.currentTime - now > 0.2) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const vary = name === "shot" || name === "melee" || name === "hit";
      source.playbackRate.value =
        rate * (vary ? 0.95 + Math.random() * 0.1 : 1);
      const amp = ctx.createGain();
      amp.gain.value = gain * level;
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      source.connect(amp).connect(panner).connect(master);
      source.start();
    });
  }

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor =
      window.AudioContext ??
      (
        window as Window & {
          webkitAudioContext?: typeof AudioContext;
        }
      ).webkitAudioContext;
    if (!Ctor) return null;

    const ctx = new Ctor();
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume * this.volume;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.release.value = 0.14;
    limiter.knee.value = 6;
    limiter.attack.value = 0.003;
    master.connect(limiter).connect(ctx.destination);

    this.ctx = ctx;
    this.master = master;
    for (const name of SAMPLE_NAMES) void this.loadSample(ctx, name);
    return ctx;
  }
}

export const gameAudio = new GameAudio();
