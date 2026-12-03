/**
 * 单个多人房间。
 *
 * 这是一个围绕 shared/sim/world.ts 中权威 World 的适配器：
 * - 房间只负责玩家身份/房主/会话相关的簿记；
 * - 真正的战斗、AI、碰撞、计分全部由 World 负责；
 * - 服务器以固定 60Hz 步进 World，并以 20Hz 广播快照与一次性事件。
 */

import type { Server } from "../network/BunSocket";
import { SERVER_EVENTS } from "../../../shared/net/protocol";
import type {
  GameEventsPayload,
  GameOverPayload,
  GameStartedPayload,
  GameStartingPayload,
  RoomPlayerInfo,
  RoomStatePayload,
} from "../../../shared/net/protocol";
import type {
  GameSnapshot,
  GameStatus,
  MoveInput,
} from "../../../shared/sim/types";
import { World } from "../../../shared/sim/world";

export interface RoomPlayerConfig {
  name: string;
  color: number;
}

/** 固定模拟步长（秒），60Hz */
const FIXED_STEP_SECONDS = 1 / 60;
/** 单帧最多补 5 步，避免长时间卡顿后的死亡螺旋 */
const MAX_STEPS_PER_FRAME = 5;
/** 循环间隔（毫秒） */
const LOOP_INTERVAL_MS = 1000 / 60;
/** 每 3 个 tick 广播一次快照，即 20Hz */
const SNAPSHOT_EVERY_TICKS = 3;
const COUNTDOWN_SECONDS = 3;

/** AI 使用互不相同的颜色，按顺序分配 */
const AI_COLORS: readonly number[] = [
  0xff6b6b, 0x4ecdc4, 0xffe66d, 0x9b5de5, 0xf15bb5, 0x00bbf9, 0x00f5d4,
  0xfee440, 0xf3722c, 0x90be6d,
];

export class GameRoom {
  private readonly id: string;
  private readonly name: string;
  private readonly password: string | undefined;
  private readonly maxPlayers: number;
  private readonly io: Server;
  private readonly onStateChange: (() => void) | undefined;

  private readonly world: World;
  private hostId: string | null = null;

  private loopTimer: ReturnType<typeof setInterval> | null = null;
  private accumulator = 0;
  private lastTime = 0;
  private snapshotTick = 0;

  private countdownTimers: Array<ReturnType<typeof setTimeout>> = [];

  private lastSnapshot: GameSnapshot | null = null;
  private gameOverEmitted = false;

  constructor(
    id: string,
    name: string,
    password: string | undefined,
    maxPlayers: number,
    io: Server,
    onStateChange?: () => void,
  ) {
    this.id = id;
    this.name = name;
    this.password = password;
    this.maxPlayers = maxPlayers;
    this.io = io;
    this.onStateChange = onStateChange;
    this.world = new World({ maxPlayers });
  }

  // ============================================================
  // 基础访问器
  // ============================================================

  public getId(): string {
    return this.id;
  }

  public getName(): string {
    return this.name;
  }

  public getMaxPlayers(): number {
    return this.maxPlayers;
  }

  public checkPassword(password?: string): boolean {
    if (!this.password) return true;
    return this.password === password;
  }

  public getHostId(): string | null {
    return this.hostId;
  }

  public isHost(playerId: string): boolean {
    return this.hostId === playerId;
  }

  public getStatus(): GameStatus {
    return this.world.status;
  }

  public isPlaying(): boolean {
    return this.world.isPlaying();
  }

  public isFull(): boolean {
    return this.world.getHumanCount() >= this.maxPlayers;
  }

  public getPlayerCount(): number {
    return this.world.getHumanCount();
  }

  public hasPassword(): boolean {
    return !!this.password;
  }

  public getSnapshot(): GameSnapshot {
    return this.world.getSnapshot();
  }

  // ============================================================
  // 玩家/房主
  // ============================================================

  public addPlayer(
    playerId: string,
    socketId: string,
    config: RoomPlayerConfig,
    isHost: boolean,
  ): boolean {
    // socketId 由 RoomManager 的 tracker 管理，这里只记录到 World。
    void socketId;

    const player = this.world.addPlayer({
      id: playerId,
      name: config.name,
      color: config.color,
      isAI: false,
      isHost,
      connected: true,
      spawnIndex: this.world.getPlayers().length,
    });

    if (!player) return false;

    if (isHost || this.hostId === null) {
      this.setHost(playerId);
    }

    return true;
  }

  public removePlayer(playerId: string): void {
    const wasHost = this.hostId === playerId;
    this.world.removePlayer(playerId);
    if (wasHost) {
      this.hostId = null;
      this.transferHost();
    }
  }

  public markConnected(playerId: string, connected: boolean): void {
    this.world.setConnected(playerId, connected);
  }

  /**
   * 房主迁移：优先选择第一个仍在线的人类，否则选择第一个人类。
   * 排除当前房主，方便“先迁移再移除”的调用顺序。
   */
  public transferHost(): void {
    const current = this.hostId;
    const humans = this.world
      .getPlayers()
      .filter((player) => !player.isAI && player.id !== current);
    const next = humans.find((player) => player.connected) ?? humans[0];

    if (!next) {
      if (current) this.world.setHost(current, false);
      this.hostId = null;
      return;
    }

    this.setHost(next.id);
  }

  private setHost(playerId: string): void {
    if (this.hostId && this.hostId !== playerId) {
      this.world.setHost(this.hostId, false);
    }
    this.hostId = playerId;
    this.world.setHost(playerId, true);
  }

  public getPlayersInfo(): RoomPlayerInfo[] {
    return this.world
      .getPlayers()
      .map((player) => this.toPlayerInfo(player.id));
  }

  public getPlayerInfo(playerId: string): RoomPlayerInfo | null {
    const player = this.world.getPlayer(playerId);
    if (!player) return null;
    return this.toPlayerInfo(playerId);
  }

  private toPlayerInfo(playerId: string): RoomPlayerInfo {
    const player = this.world.getPlayer(playerId);
    // 调用方通常刚确认过玩家存在；这里保证类型安全并避免崩溃。
    if (!player) {
      return {
        id: playerId,
        name: "Unknown",
        color: 0xffffff,
        isAI: false,
        isHost: this.hostId === playerId,
        connected: false,
        kills: 0,
        deaths: 0,
      };
    }
    return {
      id: player.id,
      name: player.name,
      color: player.color,
      isAI: player.isAI,
      isHost: this.hostId === player.id,
      connected: player.connected,
      kills: player.kills,
      deaths: player.deaths,
    };
  }

  // ============================================================
  // 开局 / 重开
  // ============================================================

  public startGame(): void {
    if (this.world.status === "playing" || this.world.status === "countdown") {
      return;
    }
    this.resetForMatch();
  }

  public restartGame(): void {
    this.resetForMatch();
  }

  private resetForMatch(): void {
    this.stopLoop();
    this.clearCountdown();

    this.gameOverEmitted = false;
    this.lastSnapshot = null;

    this.fillWithAI();
    this.world.resetToWaiting();
    // resetToWaiting 会把状态设为 waiting；倒计时阶段对外显示 countdown。
    this.world.status = "countdown";

    this.broadcastState();
    this.notifyStateChange();

    this.io.to(this.id).emit(SERVER_EVENTS.gameStarting, {
      countdown: COUNTDOWN_SECONDS,
    } satisfies GameStartingPayload);

    for (
      let remaining = COUNTDOWN_SECONDS - 1;
      remaining >= 1;
      remaining -= 1
    ) {
      const elapsed = (COUNTDOWN_SECONDS - remaining) * 1000;
      this.countdownTimers.push(
        setTimeout(() => {
          if (this.world.status !== "countdown") return;
          this.io.to(this.id).emit(SERVER_EVENTS.gameStarting, {
            countdown: remaining,
          } satisfies GameStartingPayload);
        }, elapsed),
      );
    }

    this.countdownTimers.push(
      setTimeout(() => {
        this.beginMatch();
      }, COUNTDOWN_SECONDS * 1000),
    );
  }

  private beginMatch(): void {
    if (this.world.status !== "countdown") return;

    this.world.startMatch();
    this.gameOverEmitted = false;

    const snapshot = this.world.getSnapshot();
    this.lastSnapshot = snapshot;

    this.io.to(this.id).emit(SERVER_EVENTS.gameStarted, {
      roomId: this.id,
      status: this.world.status,
      snapshot,
    } satisfies GameStartedPayload);

    this.broadcastState();
    this.notifyStateChange();
    this.startLoop();
  }

  /** 用 AI 补足到 maxPlayers；先移除旧 AI，保证人数精确且颜色/名字稳定。 */
  private fillWithAI(): void {
    for (const player of this.world.getPlayers()) {
      if (player.isAI) this.world.removePlayer(player.id);
    }

    const humanCount = this.world.getHumanCount();
    const aiNeeded = Math.max(0, this.maxPlayers - humanCount);
    const baseSpawn = this.world.getPlayers().length;

    for (let i = 0; i < aiNeeded; i += 1) {
      this.world.addPlayer({
        id: `ai_${this.id}_${i}`,
        name: `AI ${i + 1}`,
        color: AI_COLORS[i % AI_COLORS.length],
        isAI: true,
        isHost: false,
        connected: true,
        spawnIndex: baseSpawn + i,
      });
    }
  }

  // ============================================================
  // 输入
  // ============================================================

  public handleInput(playerId: string, seq: number, input: MoveInput): void {
    if (!this.world.isPlaying()) return;
    // playerId 来自服务端 tracker，绝不由客户端提供。
    this.world.setInput(playerId, seq, input);
  }

  // ============================================================
  // 固定步长循环
  // ============================================================

  private startLoop(): void {
    if (this.loopTimer) return;
    this.accumulator = 0;
    this.lastTime = performance.now();
    this.snapshotTick = 0;
    this.loopTimer = setInterval(() => this.tick(), LOOP_INTERVAL_MS);
  }

  private stopLoop(): void {
    if (!this.loopTimer) return;
    clearInterval(this.loopTimer);
    this.loopTimer = null;
  }

  private tick(): void {
    const now = performance.now();
    let frameSeconds = (now - this.lastTime) / 1000;
    this.lastTime = now;
    if (!Number.isFinite(frameSeconds) || frameSeconds < 0) frameSeconds = 0;

    this.accumulator += frameSeconds;

    let steps = 0;
    while (
      this.accumulator >= FIXED_STEP_SECONDS &&
      steps < MAX_STEPS_PER_FRAME
    ) {
      if (!this.world.isPlaying()) break;
      this.world.step(FIXED_STEP_SECONDS);
      this.accumulator -= FIXED_STEP_SECONDS;
      steps += 1;
    }

    // 丢弃积压的时间，避免追上时连续狂奔。
    if (steps >= MAX_STEPS_PER_FRAME) this.accumulator = 0;

    this.snapshotTick += 1;
    if (this.snapshotTick % SNAPSHOT_EVERY_TICKS === 0) {
      this.emitSnapshotAndEvents();
    }

    if (this.world.isFinished() && !this.gameOverEmitted) {
      this.gameOverEmitted = true;
      this.emitSnapshotAndEvents();
      this.emitGameOver();
      this.stopLoop();
      this.broadcastState();
      this.notifyStateChange();
    }
  }

  private emitSnapshotAndEvents(): void {
    const snapshot = this.world.getSnapshot();
    this.lastSnapshot = snapshot;
    this.io.to(this.id).emit(SERVER_EVENTS.gameSnapshot, snapshot);

    const events = this.world.drainEvents();
    if (events.length > 0) {
      this.io.to(this.id).emit(SERVER_EVENTS.gameEvents, {
        events,
      } satisfies GameEventsPayload);
    }
  }

  private emitGameOver(): void {
    const snapshot = this.lastSnapshot ?? this.world.getSnapshot();
    const scores = snapshot.players.map((player) => ({
      id: player.id,
      name: player.name,
      kills: player.kills,
      deaths: player.deaths,
    }));

    this.io.to(this.id).emit(SERVER_EVENTS.gameOver, {
      winnerId: this.world.winnerId ?? "",
      winnerName: this.world.winnerName ?? "",
      scores,
    } satisfies GameOverPayload);
  }

  private clearCountdown(): void {
    for (const timer of this.countdownTimers) {
      clearTimeout(timer);
    }
    this.countdownTimers = [];
  }

  // ============================================================
  // 广播 / 销毁
  // ============================================================

  private broadcastState(): void {
    this.io.to(this.id).emit(SERVER_EVENTS.roomState, {
      roomId: this.id,
      roomName: this.name,
      maxPlayers: this.maxPlayers,
      hostId: this.hostId,
      status: this.world.status,
      players: this.getPlayersInfo(),
    } satisfies RoomStatePayload);
  }

  private notifyStateChange(): void {
    this.onStateChange?.();
  }

  public destroy(): void {
    this.stopLoop();
    this.clearCountdown();
    this.gameOverEmitted = true;
    this.lastSnapshot = null;
    this.world.resetToWaiting();
  }
}
