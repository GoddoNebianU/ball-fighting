/** WebAudio effects and match music. See public/audio/CREDITS.txt. */
import {
  LONG_BOW,
  VAULT_BOW,
  SEAL,
  THORN,
  BLOOM,
  STORM_LINE,
  SHURIKEN,
  SHADOW_THRUST,
  WHIRLWIND,
} from "@shared/sim/weapons";
export type SfxName =
  | "hover"
  | "click"
  | "shot"
  | "parry"
  | "melee"
  | "wood"
  | "thunder"
  | "crash"
  | "hit"
  | "hurt"
  | "kill"
  | "death"
  | "respawn"
  | "pickup"
  | "reload"
  | "reloadDone"
  | "countdown"
  | "fight"
  | "win"
  | "lose";

interface PlayOptions {
  weaponIndex?: number;
  x?: number;
  y?: number;
  volume?: number;
}
interface ToneOptions {
  type?: OscillatorType;
  gain?: number;
  attack?: number;
  decay?: number;
  slideTo?: number;
  pan?: number;
}
interface NoiseOptions {
  gain?: number;
  attack?: number;
  decay?: number;
  frequency?: number;
  q?: number;
  type?: BiquadFilterType;
  pan?: number;
  slideTo?: number;
}

const MAX_AUDIBLE_DISTANCE = 920;

// Integrated LUFS measured on the bundled masters using FFmpeg ebur128.
const TRACK_LUFS: Record<string, number> = {
  exhilarate: -8.9,
  "Kick-Shock": -16.7,
  Electrodoodle: -16.3,
  sor_op1_1: -22.7,
  sor_op1_2: -21.4,
  sor_op1_3: -21.3,
  sor_op_1_4: -24.6,
  sor_op_1_6: -26.5,
  "Five-Armies": -14.8,
};
const SAMPLES = ["shotgun", "pistol", "automatic", "sniper", "blast"] as const;
type Sample = (typeof SAMPLES)[number];
const GUNS: Partial<Record<number, Sample>> = {
  1: "shotgun",
  2: "pistol",
  3: "automatic",
  4: "sniper",
  7: "blast",
};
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
  private noiseBuffer: AudioBuffer | null = null;
  private volume = 0.7;
  private muted = false;
  private listener = { x: 0, y: 0 };
  private unlockInstalled = false;

  private music?: HTMLAudioElement;
  private playing = false;
  private musicLevel?: GainNode;
  private musicVolume = 0.56;
  private samples = new Map<Sample, AudioBuffer>();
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
    // A rising two-part warning siren above the battle mix.
    for (const hz of [285, 291])
      this.tone(ctx, hz, 0.78, {
        type: "triangle",
        slideTo: hz * 1.65,
        gain: 0.13,
        attack: 0.14,
      });
    this.noise(ctx, 0.46, { frequency: 700, slideTo: 90, gain: 0.28 });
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
    if (starting)
      for (const sample of SAMPLES) {
        if (!this.samples.has(sample)) void this.loadSample(ctx, sample);
      }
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

  private async loadSample(ctx: AudioContext, name: Sample): Promise<void> {
    try {
      const response = await fetch(
        import.meta.env.BASE_URL + "audio/sfx/" + name + ".wav",
      );
      if (response.ok)
        this.samples.set(
          name,
          await ctx.decodeAudioData(await response.arrayBuffer()),
        );
    } catch {
      // Keep the synthesized version if the download or decode fails.
    }
  }

  private sample(
    ctx: AudioContext,
    name: Sample,
    gain: number,
    pan: number,
  ): boolean {
    const buffer = this.samples.get(name);
    if (!buffer || !this.master) return false;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 0.95 + Math.random() * 0.1;
    const amp = ctx.createGain();
    amp.gain.value = gain;
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    source.connect(amp).connect(panner).connect(this.master);
    source.start();
    return true;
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
    const weapon = options.weaponIndex ?? 0;

    switch (name) {
      case "hover":
        this.tone(ctx, 520, 0.035, { type: "sine", gain: 0.035, decay: 0.035 });
        break;
      case "click":
        this.tone(ctx, 260, 0.06, {
          type: "triangle",
          gain: 0.09,
          decay: 0.06,
        });
        break;
      case "thunder":
        this.tone(ctx, 1800, 0.19, {
          type: "sawtooth",
          slideTo: 95,
          gain: 0.095 * gain,
          pan,
        });
        this.noise(ctx, 0.38, {
          frequency: 6700,
          slideTo: 160,
          gain: 0.38 * gain,
          pan,
        });
        this.tone(ctx, 115, 0.38, { slideTo: 40, gain: 0.32 * gain, pan });
        break;
      case "wood":
      case "crash": {
        const wood = name === "wood";
        if (!wood) {
          if (gain > 0.35) this.duck(ctx, 0.65, 0.28);
          this.sample(ctx, "blast", gain * 0.65, pan);
        }
        this.tone(ctx, wood ? 280 : 158, wood ? 0.16 : 0.46, {
          type: wood ? "triangle" : "sine",
          slideTo: wood ? 81 : 32,
          gain: gain * 0.42,
          pan,
        });
        this.noise(ctx, wood ? 0.23 : 0.42, {
          frequency: wood ? 3800 : 2600,
          slideTo: wood ? 490 : 95,
          gain: gain * 0.46,
          pan,
        });
        break;
      }
      case "shot": {
        if (weapon >= LONG_BOW) {
          const bow = weapon <= VAULT_BOW;
          this.noise(ctx, bow ? 0.12 : 0.21, {
            frequency: bow ? 3200 : 1300,
            slideTo: 440,
            gain: 0.09 * gain,
            pan,
          });
          this.tone(
            ctx,
            weapon >= THORN ? 780 : weapon === SEAL ? 460 : 260,
            0.14,
            { type: "sine", slideTo: bow ? 130 : 650, gain: 0.06 * gain, pan },
          );
          break;
        }
        if (weapon === SHURIKEN) {
          this.noise(ctx, 0.11, {
            frequency: 5400,
            slideTo: 1200,
            gain: 0.085 * gain,
            pan,
          });
          this.tone(ctx, 1950, 0.09, {
            type: "sine",
            slideTo: 850,
            gain: 0.035 * gain,
            pan,
          });
          break;
        }
        if (weapon >= 9 && weapon <= 11) {
          this.tone(ctx, weapon === 10 ? 980 : 510, 0.16, {
            type: "sine",
            slideTo: weapon === 10 ? 450 : 95,
            gain: 0.16 * gain,
            pan,
          });
          this.noise(ctx, weapon === 9 ? 0.32 : 0.12, {
            frequency: 2100,
            slideTo: 350,
            gain: 0.11 * gain,
            pan,
          });
          break;
        }
        this.tone(
          ctx,
          175 + Math.random() * 40,
          weapon === 1 || weapon >= 6 ? 0.19 : 0.09,
          { slideTo: 48, gain: 0.21 * gain, pan },
        );
        const sample = GUNS[weapon];
        if (
          !sample ||
          !this.sample(ctx, sample, gain * (weapon === 3 ? 0.48 : 0.88), pan)
        )
          this.weaponShot(ctx, weapon, gain, pan);
        break;
      }
      case "parry":
        this.tone(ctx, 1770, 0.14, {
          type: "sine",
          slideTo: 1260,
          gain: 0.08 * gain,
          pan,
        });
        this.noise(ctx, 0.055, {
          frequency: 4200,
          slideTo: 1800,
          gain: 0.12 * gain,
          pan,
        });
        break;
      case "melee":
        this.melee(ctx, weapon, gain, pan);
        break;
      case "hit":
        // Several pellets can land in the same simulation tick.
        if (ctx.currentTime < this.nextImpact) break;
        this.nextImpact = ctx.currentTime + 0.032;
        this.tone(ctx, 155, 0.19, { slideTo: 42, gain: 0.3 * gain, pan });
        this.noise(ctx, 0.075, {
          frequency: 3200,
          slideTo: 550,
          gain: 0.24 * gain,
          pan,
        });
        this.tone(ctx, 340 + Math.random() * 50, 0.12, {
          type: "triangle",
          slideTo: 62,
          gain: 0.27 * gain,
          pan,
        });
        this.tone(ctx, 1500, 0.035, {
          type: "square",
          gain: 0.05 * gain,
          decay: 0.035,
          pan,
        });
        break;
      case "hurt":
        this.duck(ctx, 0.66, 0.18);
        this.noise(ctx, 0.16, {
          frequency: 1350,
          slideTo: 175,
          gain: 0.26 * gain,
          pan,
        });
        this.tone(ctx, 130, 0.16, {
          type: "sine",
          gain: 0.12 * gain,
          slideTo: 70,
          decay: 0.16,
          pan,
        });
        break;
      case "kill":
        this.sequence(ctx, [784, 1175], 0.065, {
          type: "triangle",
          gain: 0.09 * gain,
          pan,
        });
        break;
      case "death":
        this.tone(ctx, 240, 0.38, {
          type: "sawtooth",
          gain: 0.09 * gain,
          slideTo: 70,
          decay: 0.38,
          pan,
        });
        break;
      case "respawn":
        this.tone(ctx, 440, 0.28, {
          type: "sine",
          gain: 0.08 * gain,
          slideTo: 940,
          attack: 0.03,
          pan,
        });
        break;
      case "pickup":
        this.sequence(ctx, [740, 988, 1318], 0.055, {
          type: "sine",
          gain: 0.075 * gain,
          pan,
        });
        break;
      case "reload":
        this.noise(ctx, 0.09, {
          gain: 0.05 * gain,
          frequency: 2400,
          q: 1.4,
          pan,
        });
        this.tone(ctx, 190, 0.06, {
          type: "square",
          gain: 0.04 * gain,
          pan,
        });
        break;
      case "reloadDone":
        this.tone(ctx, 880, 0.06, {
          type: "triangle",
          gain: 0.06 * gain,
          pan,
        });
        break;
      case "countdown":
        this.tone(ctx, 660, 0.12, {
          type: "sine",
          gain: 0.1,
          decay: 0.12,
        });
        break;
      case "fight":
        this.sequence(ctx, [392, 523, 784], 0.11, {
          type: "triangle",
          gain: 0.11,
        });
        break;
      case "win":
        this.sequence(ctx, [523, 659, 784, 1046], 0.12, {
          type: "triangle",
          gain: 0.12,
        });
        break;
      case "lose":
        this.sequence(ctx, [392, 330, 262], 0.16, {
          type: "sine",
          gain: 0.1,
        });
        break;
    }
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
    this.noiseBuffer = this.buildNoise(ctx);
    return ctx;
  }

  private buildNoise(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private weaponShot(
    ctx: AudioContext,
    weapon: number,
    gain: number,
    pan: number,
  ): void {
    if (weapon === 7) {
      this.tone(ctx, 105, 0.42, {
        type: "sawtooth",
        gain: 0.2 * gain,
        slideTo: 34,
        pan,
      });
      this.noise(ctx, 0.28, {
        gain: 0.16 * gain,
        frequency: 420,
        q: 0.8,
        pan,
        slideTo: 70,
      });
      return;
    }
    if (weapon === 6) {
      this.tone(ctx, 155, 0.25, {
        type: "sine",
        gain: 0.22 * gain,
        slideTo: 38,
        pan,
      });
      this.noise(ctx, 0.12, {
        gain: 0.12 * gain,
        frequency: 590,
        q: 1,
        pan,
        slideTo: 110,
      });
      return;
    }
    if (weapon === 4) {
      this.noise(ctx, 0.34, {
        gain: 0.2 * gain,
        frequency: 900,
        q: 0.6,
        pan,
        slideTo: 180,
      });
      this.tone(ctx, 120, 0.3, {
        type: "sine",
        gain: 0.16 * gain,
        slideTo: 48,
        pan,
      });
      return;
    }
    if (weapon === 1) {
      this.noise(ctx, 0.19, {
        gain: 0.17 * gain,
        frequency: 1550,
        q: 0.7,
        pan,
        slideTo: 280,
      });
      this.tone(ctx, 125, 0.16, {
        type: "triangle",
        gain: 0.13 * gain,
        slideTo: 45,
        pan,
      });
      return;
    }
    if (weapon === 3) {
      this.noise(ctx, 0.045, {
        gain: 0.07 * gain,
        frequency: 2600,
        q: 1.2,
        pan,
      });
      this.tone(ctx, 170, 0.05, {
        type: "square",
        gain: 0.035 * gain,
        slideTo: 90,
        pan,
      });
      return;
    }
    this.noise(ctx, 0.085, {
      gain: 0.11 * gain,
      frequency: 2200,
      q: 0.9,
      pan,
      slideTo: 700,
    });
    this.tone(ctx, 210, 0.08, {
      type: "triangle",
      gain: 0.07 * gain,
      slideTo: 80,
      pan,
    });
  }

  private melee(
    ctx: AudioContext,
    weapon: number,
    gain: number,
    pan: number,
  ): void {
    if (weapon >= LONG_BOW) {
      this.noise(ctx, 0.25, {
        frequency: weapon >= STORM_LINE ? 3000 : 730,
        slideTo: 175,
        gain: 0.12 * gain,
        pan,
      });
      this.tone(ctx, weapon === BLOOM ? 530 : 210, 0.26, {
        type: "sine",
        slideTo: weapon === BLOOM ? 1050 : 69,
        gain: 0.08 * gain,
        pan,
      });
      return;
    }
    if (weapon === SHADOW_THRUST || weapon === WHIRLWIND) {
      const spin = weapon === WHIRLWIND;
      this.noise(ctx, spin ? 0.38 : 0.18, {
        frequency: spin ? 850 : 4100,
        slideTo: spin ? 3400 : 390,
        gain: 0.16 * gain,
        pan,
        q: 1.8,
      });
      this.tone(ctx, spin ? 610 : 1300, 0.18, {
        type: "sine",
        slideTo: spin ? 210 : 820,
        gain: 0.04 * gain,
        pan,
      });
      return;
    }
    if (weapon === 5) {
      this.noise(ctx, 0.21, {
        gain: 0.1 * gain,
        frequency: 2800,
        q: 2,
        pan,
        slideTo: 650,
      });
      this.tone(ctx, 1340, 0.2, {
        type: "sine",
        gain: 0.025 * gain,
        slideTo: 1040,
        pan,
      });
      return;
    }

    this.noise(ctx, 0.1, {
      gain: 0.07 * gain,
      frequency: 900,
      q: 1.4,
      type: "bandpass",
      pan,
      slideTo: 420,
    });
  }

  private tone(
    ctx: AudioContext,
    frequency: number,
    duration: number,
    options: ToneOptions = {},
  ): void {
    const now = ctx.currentTime;
    const attack = options.attack ?? 0.004;
    const decay = options.decay ?? duration;
    const oscillator = ctx.createOscillator();
    const amp = ctx.createGain();
    const panner = ctx.createStereoPanner();

    oscillator.type = options.type ?? "sine";
    oscillator.frequency.setValueAtTime(frequency, now);
    if (options.slideTo !== undefined) {
      oscillator.frequency.exponentialRampToValueAtTime(
        Math.max(20, options.slideTo),
        now + duration,
      );
    }

    const peak = Math.max(0.0001, options.gain ?? 0.08);
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.exponentialRampToValueAtTime(peak, now + attack);
    amp.gain.exponentialRampToValueAtTime(
      0.0001,
      now + Math.max(attack, decay),
    );

    panner.pan.value = options.pan ?? 0;
    oscillator.connect(amp).connect(panner).connect(this.master!);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.02);
  }

  private noise(
    ctx: AudioContext,
    duration: number,
    options: NoiseOptions = {},
  ): void {
    if (!this.noiseBuffer) return;
    const now = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.playbackRate.value = 0.93 + Math.random() * 0.14;

    const filter = ctx.createBiquadFilter();
    filter.type = options.type ?? "lowpass";
    filter.frequency.setValueAtTime(options.frequency ?? 1800, now);
    filter.Q.value = options.q ?? 0.8;
    if (options.slideTo !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(40, options.slideTo),
        now + duration,
      );
    }

    const amp = ctx.createGain();
    const attack = options.attack ?? 0.002;
    const peak = Math.max(0.0001, options.gain ?? 0.08);
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.exponentialRampToValueAtTime(peak, now + attack);
    amp.gain.exponentialRampToValueAtTime(
      0.0001,
      now + Math.max(attack, options.decay ?? duration),
    );

    const panner = ctx.createStereoPanner();
    panner.pan.value = options.pan ?? 0;

    source.connect(filter).connect(amp).connect(panner).connect(this.master!);
    source.start(now);
    source.stop(now + duration + 0.02);
  }

  private sequence(
    ctx: AudioContext,
    notes: number[],
    step: number,
    options: ToneOptions = {},
  ): void {
    notes.forEach((note, index) => {
      const start = ctx.currentTime + index * step;
      const oscillator = ctx.createOscillator();
      const amp = ctx.createGain();
      const panner = ctx.createStereoPanner();
      const duration = step * 2.2;

      oscillator.type = options.type ?? "triangle";
      oscillator.frequency.setValueAtTime(note, start);
      amp.gain.setValueAtTime(0.0001, start);
      amp.gain.exponentialRampToValueAtTime(
        Math.max(0.0001, options.gain ?? 0.08),
        start + 0.008,
      );
      amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      panner.pan.value = options.pan ?? 0;

      oscillator.connect(amp).connect(panner).connect(this.master!);
      oscillator.start(start);
      oscillator.stop(start + duration + 0.02);
    });
  }
}

export const gameAudio = new GameAudio();
