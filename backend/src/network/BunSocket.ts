/**
 * Bun 原生 WebSocket 适配层
 *
 * 用 Bun.serve 的内置 WebSocket 实现替代 socket.io，保留项目内部使用的
 * 最小 API 子集：socket.emit / socket.on / socket.join / socket.leave / socket.dispatch，
 * 以及 server.io.to(room).emit / server.emit。
 *
 * 线上协议为 JSON：{ "event": string, "data"?: unknown }
 */

export type SocketData = {
  id: string;
};

type WireMessage = {
  event: string;
  data?: unknown;
};

type MessageHandler = (data?: unknown) => void;

/** ServerWebSocket 只可能是 1 (OPEN) 或 3 (CLOSED)，见 Bun 官方文档 */
const WS_OPEN = 1;

/** 入站消息频率上限（每秒），超出后丢弃多余消息 */
const INBOUND_RATE_LIMIT = 200;
const INBOUND_RATE_WINDOW_MS = 1000;

/** 心跳：每 10 秒 ping 一次，30 秒无上行流量即关闭 */
const HEARTBEAT_INTERVAL_MS = 10_000;
const HEARTBEAT_TIMEOUT_MS = 30_000;

export class GameSocket {
  public readonly id: string;
  /** 最近一次收到有效上行消息的时间（Date.now 毫秒） */
  public lastSeen: number;

  private readonly handlers = new Map<string, Set<MessageHandler>>();
  private rateWindowStart = 0;
  private rateCount = 0;

  constructor(private readonly ws: Bun.ServerWebSocket<SocketData>) {
    this.id = ws.data.id;
    this.lastSeen = Date.now();
  }

  public emit(event: string, data?: unknown): void {
    this.emitRaw(JSON.stringify({ event, data } satisfies WireMessage));
  }

  public emitRaw(payload: string): void {
    if (this.ws.readyState !== WS_OPEN) return;
    this.ws.send(payload);
  }

  public join(roomId: string): void {
    this.ws.subscribe(roomId);
  }

  public leave(roomId: string): void {
    this.ws.unsubscribe(roomId);
  }

  public close(code?: number, reason?: string): void {
    try {
      this.ws.close(code, reason);
    } catch (error) {
      // 已经关闭/正在关闭时 close 可能抛错，这里只记录，不向上传播。
      console.warn(`[BunSocket] close(${this.id}) failed:`, error);
    }
  }

  public on(event: string, handler: MessageHandler): void {
    let handlers = this.handlers.get(event);
    if (!handlers) {
      handlers = new Set<MessageHandler>();
      this.handlers.set(event, handlers);
    }
    handlers.add(handler);
  }

  public dispatch(event: string, data?: unknown): void {
    const handlers = this.handlers.get(event);
    if (!handlers) return;
    for (const handler of handlers) {
      handler(data);
    }
  }

  /**
   * 入站限流。返回 false 表示本秒内消息过多，应忽略。
   * 注意：调用方应先更新 lastSeen，再根据返回值决定是否处理。
   */
  public allowInboundMessage(now: number): boolean {
    if (now - this.rateWindowStart >= INBOUND_RATE_WINDOW_MS) {
      this.rateWindowStart = now;
      this.rateCount = 0;
    }
    this.rateCount += 1;
    return this.rateCount <= INBOUND_RATE_LIMIT;
  }
}

export class GameServer {
  private readonly sockets = new Map<
    Bun.ServerWebSocket<SocketData>,
    GameSocket
  >();

  private readonly socketsById = new Map<string, GameSocket>();

  private readonly connectionHandlers = new Set<(socket: GameSocket) => void>();

  /** 只允许客户端触发这些事件，防止伪造 disconnect/error 等内部事件 */
  private readonly inboundEvents = new Set<string>();

  private server: Bun.Server<SocketData> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  public bind(server: Bun.Server<SocketData>): void {
    this.server = server;
    this.startHeartbeat();
  }

  public allowInbound(...events: string[]): void {
    for (const event of events) {
      this.inboundEvents.add(event);
    }
  }

  public on(event: "connection", handler: (socket: GameSocket) => void): void {
    if (event === "connection") {
      this.connectionHandlers.add(handler);
    }
  }

  public getSocket(socketId: string): GameSocket | undefined {
    return this.socketsById.get(socketId);
  }

  public attach(ws: Bun.ServerWebSocket<SocketData>): GameSocket {
    const socket = new GameSocket(ws);
    this.sockets.set(ws, socket);
    this.socketsById.set(socket.id, socket);

    // 告诉客户端服务端分配的连接 id
    socket.emit("session", { id: socket.id });

    for (const handler of this.connectionHandlers) {
      handler(socket);
    }

    return socket;
  }

  public detach(ws: Bun.ServerWebSocket<SocketData>): GameSocket | undefined {
    const socket = this.sockets.get(ws);
    if (!socket) return undefined;
    this.sockets.delete(ws);
    this.socketsById.delete(socket.id);
    return socket;
  }

  public handleMessage(
    ws: Bun.ServerWebSocket<SocketData>,
    message: string | Buffer,
  ): void {
    const socket = this.sockets.get(ws);
    if (!socket) return;

    try {
      const raw = typeof message === "string" ? message : message.toString();
      const parsed = JSON.parse(raw) as WireMessage;
      if (!parsed || typeof parsed.event !== "string") return;
      // 事件白名单：未注册的客户端事件直接忽略
      if (!this.inboundEvents.has(parsed.event)) return;

      const now = Date.now();
      // 任何有效上行消息都算存活信号，即使随后被限流丢弃。
      socket.lastSeen = now;
      if (!socket.allowInboundMessage(now)) return;

      socket.dispatch(parsed.event, parsed.data);
    } catch (error) {
      socket.dispatch("error", error);
    }
  }

  /** 广播给所有连接 */
  public emit(event: string, data?: unknown): void {
    const payload = JSON.stringify({ event, data } satisfies WireMessage);
    for (const socket of this.sockets.values()) {
      socket.emitRaw(payload);
    }
  }

  /** 按房间广播（包含发送者，等价于 socket.io 的 io.to(room).emit） */
  public to(roomId: string): {
    emit: (event: string, data?: unknown) => void;
  } {
    return {
      emit: (event, data) => {
        // 官方文档：server.publish 的 compress 默认是 true，
        // 高频小包游戏消息必须显式传 false，避免压缩开销。
        this.server?.publish(
          roomId,
          JSON.stringify({ event, data } satisfies WireMessage),
          false,
        );
      },
    };
  }

  private startHeartbeat(): void {
    if (this.heartbeatTimer) return;
    this.heartbeatTimer = setInterval(() => {
      const now = Date.now();
      const t = now;
      for (const socket of this.socketsById.values()) {
        if (now - socket.lastSeen > HEARTBEAT_TIMEOUT_MS) {
          socket.close(4000, "heartbeat timeout");
          continue;
        }
        socket.emit("ping", { t });
      }
    }, HEARTBEAT_INTERVAL_MS);
  }
}

export type Server = GameServer;
export type Socket = GameSocket;
