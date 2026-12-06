/**
 * 多人格斗游戏服务器入口。
 *
 * Bun.serve + 原生 WebSocket。服务器权威：
 * - 客户端只发送输入意图；
 * - 服务器固定 60Hz 步进 World，20Hz 广播快照；
 * - 房间/身份/会话全部由服务端 tracker 决定。
 */

import { resolve, sep } from "node:path";

import { CLIENT_EVENTS } from "../../shared/net/protocol";
import { GameServer, type Socket, type SocketData } from "./network/BunSocket";
import { RoomManager } from "./managers/RoomManager";

const gameServer = new GameServer();
const roomManager = new RoomManager(gameServer);

// 只允许客户端发送协议中定义的上行事件。
gameServer.allowInbound(...Object.values(CLIENT_EVENTS));

gameServer.on("connection", (socket: Socket) => {
  console.log(`[Server] 客户端已连接: ${socket.id}`);

  socket.on(CLIENT_EVENTS.roomCreate, (data) => {
    roomManager.createRoom(socket, data);
  });

  socket.on(CLIENT_EVENTS.roomJoin, (data) => {
    roomManager.joinRoom(socket, data);
  });

  socket.on(CLIENT_EVENTS.roomLeave, () => {
    roomManager.leaveRoom(socket);
  });

  socket.on(CLIENT_EVENTS.roomList, () => {
    roomManager.listRooms(socket);
  });

  socket.on(CLIENT_EVENTS.roomChat, (data) => {
    roomManager.handleChat(socket, data);
  });

  socket.on(CLIENT_EVENTS.gameStart, () => {
    roomManager.startGame(socket);
  });

  socket.on(CLIENT_EVENTS.gameRestart, () => {
    roomManager.restartGame(socket);
  });

  socket.on(CLIENT_EVENTS.playerInput, (data) => {
    roomManager.handleInput(socket, data);
  });

  socket.on(CLIENT_EVENTS.sessionResume, (data) => {
    roomManager.resumeSession(socket, data);
  });

  socket.on(CLIENT_EVENTS.pong, () => {
    // handleMessage 已更新 lastSeen；这里显式再次刷新，防止未来的调用路径绕过。
    socket.lastSeen = Date.now();
  });

  socket.on("error", (error) => {
    console.error(`[Server] Socket 错误: ${socket.id}`, error);
  });
});

const PORT = Number(process.env.PORT ?? 3000);

const DEV_ORIGINS = [
  "http://localhost:8080",
  "http://localhost:5173",
  "http://localhost:3000",
];

const ENV_ORIGINS = (process.env.ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter((origin) => origin.length > 0);

const ALLOWED_ORIGINS = new Set<string>([...DEV_ORIGINS, ...ENV_ORIGINS]);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

// 生产构建产物：`bun run build` 后由同一端口托管前端，WebSocket 仍是 /ws。
const STATIC_ROOT = resolve(import.meta.dir, "../../dist");

function isInsideRoot(root: string, target: string): boolean {
  return target === root || target.startsWith(`${root}${sep}`);
}

async function serveStatic(pathname: string): Promise<Response> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return new Response("Bad Request", { status: 400, headers: CORS_HEADERS });
  }

  const relative = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
  const filePath = resolve(STATIC_ROOT, relative);
  if (!isInsideRoot(STATIC_ROOT, filePath)) {
    return new Response("Forbidden", { status: 403, headers: CORS_HEADERS });
  }

  const file = Bun.file(filePath);
  if (!(await file.exists())) {
    return new Response("Not found", {
      status: 404,
      headers: { ...CORS_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const cacheControl = decoded.startsWith("/assets/")
    ? "public, max-age=31536000, immutable"
    : decoded === "/" || decoded.endsWith(".html") || decoded.endsWith(".css")
      ? "no-cache"
      : "public, max-age=3600";

  return new Response(file, {
    headers: {
      ...CORS_HEADERS,
      "Content-Type": file.type || "application/octet-stream",
      "Cache-Control": cacheControl,
    },
  });
}

function healthPayload() {
  return {
    status: "ok",
    service: "ball-fighting-server",
    uptime: process.uptime(),
    rooms: roomManager.getRoomCount(),
    time: Date.now(),
  };
}

const server: Bun.Server<SocketData> = Bun.serve({
  port: PORT,
  async fetch(req, bunServer) {
    const url = new URL(req.url);

    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    // WebSocket 升级：浏览器握手不受同源策略保护，必须先校验 Origin。
    if (url.pathname === "/ws") {
      const origin = req.headers.get("origin");
      if (origin && !ALLOWED_ORIGINS.has(origin)) {
        return new Response("Forbidden", { status: 403 });
      }

      const id = `socket_${crypto.randomUUID()}`;
      const upgraded = bunServer.upgrade(req, { data: { id } });
      if (upgraded) return;
      return new Response("WebSocket upgrade failed", { status: 400 });
    }

    if (url.pathname === "/health") {
      return Response.json(healthPayload(), { headers: CORS_HEADERS });
    }

    if (req.method === "GET" || req.method === "HEAD") {
      return serveStatic(url.pathname);
    }

    return new Response("Method Not Allowed", {
      status: 405,
      headers: CORS_HEADERS,
    });
  },
  websocket: {
    data: {} as SocketData,
    // 游戏消息都是小包，关闭压缩以减少 CPU 开销。
    perMessageDeflate: false,
    // 客户端上行只有输入/聊天，64KB 足够。
    maxPayloadLength: 64 * 1024,
    idleTimeout: 120,
    open(ws) {
      gameServer.attach(ws);
    },
    message(ws, message) {
      gameServer.handleMessage(ws, message);
    },
    close(ws, code, reason) {
      const socket = gameServer.detach(ws);
      if (!socket) return;
      console.log(
        `[Server] 客户端已断开: ${socket.id} (${reason || String(code)})`,
      );
      roomManager.handleDisconnect(socket);
    },
    error(error, ws) {
      const socket = gameServer.detach(ws);
      const id = socket?.id ?? "unknown";
      console.error(`[Server] WebSocket 错误: ${id}`, error);
    },
  },
});

gameServer.bind(server);

console.log("=================================");
console.log("🎮 多人格斗游戏服务器");
console.log("=================================");
console.log(`✅ 服务器运行在端口 ${PORT}`);
console.log(`📍 WebSocket: ws://localhost:${PORT}/ws`);
console.log(`📍 健康检查: http://localhost:${PORT}/health`);
console.log("=================================");

const shutdown = async (signal: string) => {
  console.log(`[Server] 收到 ${signal} 信号，正在关闭服务器...`);
  roomManager.destroyAll();
  // stop(true) 会主动以 1001 关闭所有 WebSocket。
  await server.stop(true);
  console.log("[Server] 服务器已关闭");
  process.exit(0);
};

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
