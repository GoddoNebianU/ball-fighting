/**
 * 原生 WebSocket 客户端
 *
 * 用浏览器内置 WebSocket 替代 socket.io-client，保留项目内部使用的
 * 最小 API 子集：socket.on / socket.emit / socket.id / socket.disconnect。
 *
 * 线上协议为 JSON：{ "event": string, "data"?: unknown }
 */

type EventHandler<T> = (data: T) => void;

type WireMessage = {
  event: string;
  data?: unknown;
};

export class GameClientSocket {
  public id = "";
  public connected = false;

  private ws: WebSocket | null = null;
  private readonly handlers = new Map<
    string,
    Set<(data: unknown) => void>
  >();
  private readonly queue: string[] = [];
  private readonly reconnection: boolean;
  private readonly maxReconnectAttempts: number;
  private readonly reconnectDelay: number;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private closedByUser = false;

  constructor(
    serverUrl: string,
    options: {
      reconnection?: boolean;
      reconnectionAttempts?: number;
      reconnectionDelay?: number;
    } = {},
  ) {
    this.url = GameClientSocket.toWebSocketUrl(serverUrl);
    this.reconnection = options.reconnection ?? true;
    this.maxReconnectAttempts = options.reconnectionAttempts ?? 3;
    this.reconnectDelay = options.reconnectionDelay ?? 2000;
    this.open();
  }

  private readonly url: string;

  public on<T = unknown>(event: string, handler: EventHandler<T>): void {
    let handlers = this.handlers.get(event);
    if (!handlers) {
      handlers = new Set<(data: unknown) => void>();
      this.handlers.set(event, handlers);
    }
    handlers.add(handler as (data: unknown) => void);
  }

  public off<T = unknown>(event: string, handler: EventHandler<T>): void {
    this.handlers.get(event)?.delete(handler as (data: unknown) => void);
  }

  public emit(event: string, data?: unknown): void {
    const payload = JSON.stringify({ event, data } satisfies WireMessage);
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(payload);
      return;
    }
    this.queue.push(payload);
  }

  public disconnect(): void {
    this.closedByUser = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.connected = false;
    this.id = "";
    this.ws?.close();
    this.ws = null;
  }

  private static toWebSocketUrl(serverUrl: string): string {
    const wsUrl = serverUrl.replace(/^http/, "ws");
    return wsUrl.endsWith("/ws") ? wsUrl : `${wsUrl}/ws`;
  }

  private open(): void {
    const ws = new WebSocket(this.url);
    this.ws = ws;

    ws.onopen = () => {
      this.connected = true;
      this.reconnectAttempts = 0;
      this.flushQueue();
      this.dispatch("connect", undefined);
    };

    ws.onmessage = (event: MessageEvent) => {
      try {
        const message = JSON.parse(String(event.data)) as WireMessage;
        if (typeof message.event !== "string") return;
        if (message.event === "session") {
          const session = message.data as { id?: string } | undefined;
          if (session?.id) this.id = session.id;
          return;
        }
        this.dispatch(message.event, message.data);
      } catch (error) {
        this.dispatch("connect_error", error);
      }
    };

    ws.onerror = () => {
      this.dispatch("connect_error", new Error("WebSocket connection error"));
    };

    ws.onclose = () => {
      this.connected = false;
      this.id = "";
      this.dispatch(
        "disconnect",
        this.closedByUser ? "io client disconnect" : "transport close",
      );
      if (!this.closedByUser && this.reconnection) {
        this.scheduleReconnect();
      }
    };
  }

  private scheduleReconnect(): void {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) return;
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.open();
    }, this.reconnectDelay);
  }

  private flushQueue(): void {
    while (this.queue.length > 0) {
      const payload = this.queue.shift();
      if (payload !== undefined) this.ws?.send(payload);
    }
  }

  private dispatch(event: string, data: unknown): void {
    const handlers = this.handlers.get(event);
    if (!handlers) return;
    for (const handler of handlers) {
      handler(data);
    }
  }
}

export type Socket = GameClientSocket;
