/**
 * 房间管理器。
 *
 * 负责房间生命周期、玩家身份（session token）、断线重连宽限期与房主迁移。
 * 所有涉及玩家/房间身份的操作都以 socket 在服务端的 tracker 为准，
 * 绝不信任客户端上报的 playerId / roomId / host 状态。
 */

import type { Server, Socket } from "../network/BunSocket";
import { SERVER_EVENTS } from "../../../shared/net/protocol";
import type {
  ChatMessagePayload,
  RoomClosedPayload,
  RoomCreatedPayload,
  RoomErrorCode,
  RoomErrorPayload,
  RoomJoinedPayload,
  RoomListEntry,
  RoomListPayload,
  RoomPlayerJoinedPayload,
  RoomPlayerLeftPayload,
  RoomResumedPayload,
  RoomStatePayload,
} from "../../../shared/net/protocol";
import type { MoveInput } from "../../../shared/sim/types";
import { ARENA } from "../../../shared/sim/config";
import { GameRoom } from "../rooms/GameRoom";

const DISCONNECT_GRACE_MS = 30_000;
const MAX_ROOM_NAME = 24;
const MAX_PASSWORD = 32;
const MAX_PLAYER_NAME = 16;
const MAX_CHAT_MESSAGE = 120;

interface SessionRecord {
  playerId: string;
  roomId: string;
  socketId: string;
}

interface SocketBinding {
  playerId: string;
  roomId: string;
  token: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function sanitizeName(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > maxLength) return null;
  return trimmed;
}

function sanitizePassword(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;
  return trimmed.slice(0, MAX_PASSWORD);
}

function sanitizeMaxPlayers(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return ARENA.defaultPlayers;
  }
  const rounded = Math.floor(value);
  return Math.min(ARENA.maxPlayers, Math.max(2, rounded));
}

function sanitizeColor(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.floor(value) & 0xffffff;
  }
  return Math.floor(Math.random() * 0xffffff);
}

export class RoomManager {
  private readonly io: Server;
  private readonly rooms = new Map<string, GameRoom>();
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly bindings = new Map<string, SocketBinding>();
  private readonly graceTimers = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();

  constructor(io: Server) {
    this.io = io;
  }

  // ============================================================
  // 创建 / 加入 / 离开
  // ============================================================

  public createRoom(socket: Socket, payload: unknown): void {
    if (this.bindings.has(socket.id)) {
      this.emitError(socket, "already_in_room");
      return;
    }
    if (!isRecord(payload)) {
      this.emitError(socket, "invalid_request");
      return;
    }

    const roomName = sanitizeName(payload.roomName, MAX_ROOM_NAME);
    const playerName = sanitizeName(payload.playerName, MAX_PLAYER_NAME);
    if (!roomName || !playerName) {
      this.emitError(socket, "invalid_request");
      return;
    }

    const password = sanitizePassword(payload.password);
    const maxPlayers = sanitizeMaxPlayers(payload.maxPlayers);
    const color = sanitizeColor(payload.color);

    const roomId = this.generateRoomId();
    const playerId = this.generatePlayerId();
    const room = new GameRoom(
      roomId,
      roomName,
      password,
      maxPlayers,
      this.io,
      () => this.broadcastRoomList(),
    );

    if (
      !room.addPlayer(playerId, socket.id, { name: playerName, color }, true)
    ) {
      this.emitError(socket, "room_full");
      return;
    }

    this.rooms.set(roomId, room);

    const token = this.generateToken();
    this.sessions.set(token, { playerId, roomId, socketId: socket.id });
    this.bindings.set(socket.id, { playerId, roomId, token });

    socket.join(roomId);

    socket.emit(SERVER_EVENTS.roomCreated, {
      roomId,
      roomName,
      hasPassword: room.hasPassword(),
      maxPlayers,
      players: room.getPlayersInfo(),
      yourPlayerId: playerId,
      isHost: true,
      sessionToken: token,
      status: room.getStatus(),
    } satisfies RoomCreatedPayload);

    this.broadcastRoomState(room);
    this.broadcastRoomList();
  }

  public joinRoom(socket: Socket, payload: unknown): void {
    if (this.bindings.has(socket.id)) {
      this.emitError(socket, "already_in_room");
      return;
    }
    if (!isRecord(payload)) {
      this.emitError(socket, "invalid_request");
      return;
    }

    const roomId = typeof payload.roomId === "string" ? payload.roomId : "";
    if (!roomId) {
      this.emitError(socket, "invalid_request");
      return;
    }

    const room = this.rooms.get(roomId);
    if (!room) {
      this.emitError(socket, "room_not_found");
      return;
    }

    const playerName = sanitizeName(payload.playerName, MAX_PLAYER_NAME);
    if (!playerName) {
      this.emitError(socket, "invalid_request");
      return;
    }

    const password = sanitizePassword(payload.password);
    if (!room.checkPassword(password)) {
      this.emitError(socket, "wrong_password");
      return;
    }

    const status = room.getStatus();
    if (status === "playing" || status === "countdown") {
      this.emitError(socket, "game_already_started");
      return;
    }

    if (room.isFull()) {
      this.emitError(socket, "room_full");
      return;
    }

    const color = sanitizeColor(payload.color);
    const playerId = this.generatePlayerId();
    if (
      !room.addPlayer(playerId, socket.id, { name: playerName, color }, false)
    ) {
      this.emitError(socket, "room_full");
      return;
    }

    const token = this.generateToken();
    this.sessions.set(token, { playerId, roomId, socketId: socket.id });
    this.bindings.set(socket.id, { playerId, roomId, token });

    socket.join(roomId);

    const player = room.getPlayerInfo(playerId);

    socket.emit(SERVER_EVENTS.roomJoined, {
      roomId,
      roomName: room.getName(),
      hasPassword: room.hasPassword(),
      maxPlayers: room.getMaxPlayers(),
      players: room.getPlayersInfo(),
      yourPlayerId: playerId,
      isHost: false,
      sessionToken: token,
      status: room.getStatus(),
    } satisfies RoomJoinedPayload);

    if (player) {
      this.io.to(roomId).emit(SERVER_EVENTS.roomPlayerJoined, {
        playerId,
        player,
      } satisfies RoomPlayerJoinedPayload);
    }

    this.broadcastRoomState(room);
    this.broadcastRoomList();
  }

  public leaveRoom(socket: Socket): void {
    const binding = this.bindings.get(socket.id);
    if (!binding) return;

    this.bindings.delete(socket.id);
    this.clearGrace(binding.playerId);

    const room = this.rooms.get(binding.roomId);
    if (!room) {
      this.sessions.delete(binding.token);
      return;
    }

    socket.leave(binding.roomId);
    this.detachPlayer(binding.playerId, binding.roomId, binding.token, true);
  }

  // ============================================================
  // 断线 / 重连
  // ============================================================

  public handleDisconnect(socket: Socket): void {
    const binding = this.bindings.get(socket.id);
    if (!binding) return;

    this.bindings.delete(socket.id);

    const room = this.rooms.get(binding.roomId);
    if (!room) {
      this.sessions.delete(binding.token);
      this.clearGrace(binding.playerId);
      return;
    }

    const status = room.getStatus();
    if (status === "playing" || status === "finished") {
      // 比赛期间断线：保留身份并给 30 秒重连窗口。
      room.markConnected(binding.playerId, false);
      if (room.isHost(binding.playerId)) room.transferHost();

      this.broadcastRoomState(room);
      this.broadcastRoomList();

      this.clearGrace(binding.playerId);
      const timer = setTimeout(() => {
        this.graceTimers.delete(binding.playerId);
        this.detachPlayer(
          binding.playerId,
          binding.roomId,
          binding.token,
          true,
        );
      }, DISCONNECT_GRACE_MS);
      this.graceTimers.set(binding.playerId, timer);
      return;
    }

    // 等待/倒计时阶段断线：立即移除。
    this.detachPlayer(binding.playerId, binding.roomId, binding.token, true);
  }

  public resumeSession(socket: Socket, payload: unknown): void {
    if (
      !isRecord(payload) ||
      typeof payload.token !== "string" ||
      !payload.token
    ) {
      this.emitError(socket, "room_not_found");
      return;
    }

    if (this.bindings.has(socket.id)) {
      this.emitError(socket, "already_in_room");
      return;
    }

    const token = payload.token;
    const session = this.sessions.get(token);
    if (!session) {
      this.emitError(socket, "room_not_found");
      return;
    }

    const room = this.rooms.get(session.roomId);
    if (!room || !room.getPlayerInfo(session.playerId)) {
      this.sessions.delete(token);
      this.emitError(socket, "room_not_found");
      return;
    }

    this.cancelGrace(session.playerId);

    // 清理该玩家可能残留的旧 socket 绑定。
    for (const [socketId, binding] of this.bindings) {
      if (binding.playerId === session.playerId) {
        this.bindings.delete(socketId);
        this.io.getSocket(socketId)?.leave(binding.roomId);
      }
    }

    socket.join(session.roomId);
    this.sessions.set(token, {
      playerId: session.playerId,
      roomId: session.roomId,
      socketId: socket.id,
    });
    this.bindings.set(socket.id, {
      playerId: session.playerId,
      roomId: session.roomId,
      token,
    });

    room.markConnected(session.playerId, true);
    // 若是唯一的人类玩家在断线期间导致房主空缺，重连后自动恢复房主。
    if (room.getHostId() === null) room.transferHost();

    const status = room.getStatus();
    const snapshot = room.getSnapshot();

    socket.emit(SERVER_EVENTS.roomResumed, {
      roomId: room.getId(),
      roomName: room.getName(),
      maxPlayers: room.getMaxPlayers(),
      players: room.getPlayersInfo(),
      yourPlayerId: session.playerId,
      isHost: room.isHost(session.playerId),
      status,
      ...(status === "playing" || status === "finished" ? { snapshot } : {}),
    } satisfies RoomResumedPayload);

    this.broadcastRoomState(room);
    this.broadcastRoomList();
    socket.emit(SERVER_EVENTS.gameSnapshot, snapshot);
  }

  // ============================================================
  // 游戏控制 / 输入 / 聊天
  // ============================================================

  public startGame(socket: Socket): void {
    const binding = this.bindings.get(socket.id);
    if (!binding) {
      this.emitError(socket, "not_in_room");
      return;
    }

    const room = this.rooms.get(binding.roomId);
    if (!room) {
      this.emitError(socket, "not_in_room");
      return;
    }

    if (!room.isHost(binding.playerId)) {
      this.emitError(socket, "not_host");
      return;
    }

    room.startGame();
    this.broadcastRoomList();
  }

  public restartGame(socket: Socket): void {
    const binding = this.bindings.get(socket.id);
    if (!binding) {
      this.emitError(socket, "not_in_room");
      return;
    }

    const room = this.rooms.get(binding.roomId);
    if (!room) {
      this.emitError(socket, "not_in_room");
      return;
    }

    if (!room.isHost(binding.playerId)) {
      this.emitError(socket, "not_host");
      return;
    }

    room.restartGame();
    this.broadcastRoomList();
  }

  public handleInput(socket: Socket, payload: unknown): void {
    const binding = this.bindings.get(socket.id);
    if (!binding) return;

    const room = this.rooms.get(binding.roomId);
    if (!room) return;

    if (!isRecord(payload)) return;
    const seq = payload.seq;
    if (
      typeof seq !== "number" ||
      !Number.isFinite(seq) ||
      !Number.isInteger(seq)
    ) {
      return;
    }
    if (!isRecord(payload.input)) return;

    room.handleInput(
      binding.playerId,
      seq,
      payload.input as unknown as MoveInput,
    );
  }

  public handleChat(socket: Socket, payload: unknown): void {
    const binding = this.bindings.get(socket.id);
    if (!binding) return;

    const room = this.rooms.get(binding.roomId);
    if (!room) return;

    if (!isRecord(payload) || typeof payload.message !== "string") return;
    const message = payload.message.trim().slice(0, MAX_CHAT_MESSAGE);
    if (message.length === 0) return;

    const player = room.getPlayerInfo(binding.playerId);

    this.io.to(binding.roomId).emit(SERVER_EVENTS.chatMessage, {
      roomId: binding.roomId,
      playerId: binding.playerId,
      playerName: player?.name ?? "Unknown",
      message,
      timestamp: Date.now(),
    } satisfies ChatMessagePayload);
  }

  // ============================================================
  // 房间列表 / 状态广播
  // ============================================================

  public listRooms(socket: Socket): void {
    socket.emit(SERVER_EVENTS.roomList, {
      rooms: this.buildRoomList(),
    } satisfies RoomListPayload);
  }

  public broadcastRoomList(): void {
    this.io.emit(SERVER_EVENTS.roomList, {
      rooms: this.buildRoomList(),
    } satisfies RoomListPayload);
  }

  public broadcastRoomState(room: GameRoom): void {
    this.io.to(room.getId()).emit(SERVER_EVENTS.roomState, {
      roomId: room.getId(),
      roomName: room.getName(),
      maxPlayers: room.getMaxPlayers(),
      hostId: room.getHostId(),
      status: room.getStatus(),
      players: room.getPlayersInfo(),
    } satisfies RoomStatePayload);
  }

  private buildRoomList(): RoomListEntry[] {
    const entries: RoomListEntry[] = [];
    for (const [roomId, room] of this.rooms) {
      entries.push({
        id: roomId,
        name: room.getName(),
        hasPassword: room.hasPassword(),
        playerCount: room.getPlayerCount(),
        maxPlayers: room.getMaxPlayers(),
        status: room.getStatus(),
      });
    }
    return entries;
  }

  // ============================================================
  // 内部：移除玩家 / 清理
  // ============================================================

  private detachPlayer(
    playerId: string,
    roomId: string,
    token: string,
    emitLeave: boolean,
  ): void {
    this.clearGrace(playerId);
    this.sessions.delete(token);

    const room = this.rooms.get(roomId);
    if (!room) return;

    if (room.isHost(playerId)) room.transferHost();
    room.removePlayer(playerId);

    if (emitLeave) {
      this.io.to(roomId).emit(SERVER_EVENTS.roomPlayerLeft, {
        playerId,
      } satisfies RoomPlayerLeftPayload);
    }

    if (room.getPlayerCount() === 0) {
      this.io.to(roomId).emit(SERVER_EVENTS.roomClosed, {
        roomId,
        reason: "empty",
      } satisfies RoomClosedPayload);
      room.destroy();
      this.rooms.delete(roomId);
    } else {
      this.broadcastRoomState(room);
    }

    this.broadcastRoomList();
  }

  private clearGrace(playerId: string): void {
    const timer = this.graceTimers.get(playerId);
    if (!timer) return;
    clearTimeout(timer);
    this.graceTimers.delete(playerId);
  }

  private cancelGrace(playerId: string): void {
    this.clearGrace(playerId);
  }

  private emitError(socket: Socket, error: RoomErrorCode): void {
    socket.emit(SERVER_EVENTS.roomError, { error } satisfies RoomErrorPayload);
  }

  private generateRoomId(): string {
    return `room_${crypto.randomUUID().slice(0, 8)}`;
  }

  private generatePlayerId(): string {
    return `player_${crypto.randomUUID().slice(0, 8)}`;
  }

  private generateToken(): string {
    return crypto.randomUUID();
  }

  // ============================================================
  // 关闭
  // ============================================================

  public getRoomCount(): number {
    return this.rooms.size;
  }

  public destroyAll(): void {
    for (const room of this.rooms.values()) {
      this.io.to(room.getId()).emit(SERVER_EVENTS.roomClosed, {
        roomId: room.getId(),
        reason: "server_shutdown",
      } satisfies RoomClosedPayload);
      room.destroy();
    }
    this.rooms.clear();

    for (const timer of this.graceTimers.values()) {
      clearTimeout(timer);
    }
    this.graceTimers.clear();
    this.sessions.clear();
    this.bindings.clear();
  }
}
