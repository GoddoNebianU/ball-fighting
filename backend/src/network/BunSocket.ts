/**
 * Bun 原生 WebSocket 适配层
 *
 * 用 Bun.serve 的内置 WebSocket 实现替代 socket.io，保留项目内部使用的
 * 最小 API 子集：socket.emit / socket.on / socket.join / socket.leave，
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

export class GameSocket {
  public readonly id: string;

  private readonly handlers = new Map<string, Set<MessageHandler>>();

  constructor(private readonly ws: Bun.ServerWebSocket<SocketData>) {
    this.id = ws.data.id;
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
}

export class GameServer {
  private readonly sockets = new Map<
    Bun.ServerWebSocket<SocketData>,
    GameSocket
  >();

  private readonly connectionHandlers = new Set<(socket: GameSocket) => void>();

  /** 只允许客户端触发这些事件，防止伪造 disconnect/error 等内部事件 */
  private readonly inboundEvents = new Set<string>();

  private server: Bun.Server<SocketData> | null = null;

  public bind(server: Bun.Server<SocketData>): void {
    this.server = server;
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

  public attach(ws: Bun.ServerWebSocket<SocketData>): GameSocket {
    const socket = new GameSocket(ws);
    this.sockets.set(ws, socket);

    // 告诉客户端服务端分配的连接 id
    socket.emit("session", { id: socket.id });

    for (const handler of this.connectionHandlers) {
      handler(socket);
    }

    return socket;
  }

  public detach(ws: Bun.ServerWebSocket<SocketData>): GameSocket | undefined {
    const socket = this.sockets.get(ws);
    this.sockets.delete(ws);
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
}

export type Server = GameServer;
export type Socket = GameSocket;
