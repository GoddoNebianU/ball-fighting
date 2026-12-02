/**
 * 多人格斗游戏服务器
 * Bun.serve + 原生 WebSocket
 */

import { GameServer, type Socket, type SocketData } from "./network/BunSocket";
import { RoomManager } from "./managers/RoomManager";
import {
  CreateRoomEvent,
  JoinRoomEvent,
  LeaveRoomEvent,
  StartGameEvent,
  RestartGameEvent,
  PlayerInputEvent,
  PlayerActionEvent,
  ChatMessageEvent,
} from "./types";

// 创建房间管理器
const gameServer = new GameServer();
const roomManager = new RoomManager(gameServer);

gameServer.allowInbound(
  "room:create",
  "room:join",
  "room:leave",
  "room:list",
  "game:start",
  "game:restart",
  "player:input",
  "player:action",
  "chat:message",
);

// WebSocket 连接处理
gameServer.on("connection", (socket: Socket) => {
  console.log(`[Server] 客户端已连接: ${socket.id}`);

  // ============ 房间管理事件 ============

  // 创建房间
  socket.on("room:create", (data) => {
    const event = data as CreateRoomEvent;
    console.log(`[Server] 收到创建房间请求: ${event.roomName}`);
    roomManager.createRoom(socket, event);
  });

  // 加入房间
  socket.on("room:join", (data) => {
    const event = data as JoinRoomEvent;
    console.log(`[Server] 收到加入房间请求: ${event.roomId}`);
    roomManager.joinRoom(socket, event);
  });

  // 离开房间
  socket.on("room:leave", (data) => {
    const event = data as LeaveRoomEvent;
    console.log(`[Server] 收到离开房间请求: ${event.roomId}`);
    roomManager.leaveRoom(socket, event);
  });

  // 获取房间列表
  socket.on("room:list", () => {
    console.log("[Server] 收到获取房间列表请求");
    roomManager.listRooms(socket);
  });

  // ============ 游戏控制事件 ============

  // 开始游戏
  socket.on("game:start", (data) => {
    const event = data as StartGameEvent;
    console.log(`[Server] 收到开始游戏请求: ${event.roomId}`);
    roomManager.startGame(socket, event);
  });

  // 重新开始游戏
  socket.on("game:restart", (data) => {
    const event = data as RestartGameEvent;
    console.log(`[Server] 收到重新开始游戏请求: ${event.roomId}`);
    roomManager.restartGame(socket, event);
  });

  // ============ 玩家输入事件 ============

  // 玩家输入（移动、攻击、格挡）
  socket.on("player:input", (data) => {
    // 不打印每帧的输入，避免日志过多
    roomManager.handlePlayerInput(socket, data as PlayerInputEvent);
  });

  // 玩家动作（换武器等）
  socket.on("player:action", (data) => {
    roomManager.handlePlayerAction(socket, data as PlayerActionEvent);
  });

  // ============ 聊天事件 ============

  socket.on("chat:message", (data) => {
    const event = data as ChatMessageEvent;
    console.log(`[Server] 收到聊天消息: ${event.message}`);
    roomManager.handleChatMessage(socket, event);
  });

  // ============ 断开连接 ============

  socket.on("disconnect", (reason) => {
    console.log(`[Server] 客户端已断开: ${socket.id} (${String(reason)})`);
    roomManager.handleDisconnect(socket);
  });

  socket.on("error", (error) => {
    console.error(`[Server] Socket 错误: ${socket.id}`, error);
  });
});

// 启动服务器
const PORT = Number(process.env.PORT ?? 3000);

const ALLOWED_ORIGINS = new Set([
  "http://localhost:8080",
  "http://localhost:3000",
]);

const server: Bun.Server<SocketData> = Bun.serve({
  port: PORT,
  fetch(req, bunServer) {
    const url = new URL(req.url);

    // WebSocket 升级
    if (url.pathname === "/ws") {
      // WebSocket 握手不受同源策略保护，必须在升级前自行校验 Origin
      const origin = req.headers.get("origin");
      if (origin && !ALLOWED_ORIGINS.has(origin)) {
        return new Response("Forbidden", { status: 403 });
      }

      const id = `socket_${crypto.randomUUID()}`;
      const upgraded = bunServer.upgrade(req, { data: { id } });
      if (upgraded) return;
      return new Response("WebSocket upgrade failed", { status: 400 });
    }

    // 简单健康检查
    if (req.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        },
      });
    }

    return new Response("Ball Fighting server is running", {
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  },
  websocket: {
    // 官方推荐的 ws.data 类型声明方式
    data: {} as SocketData,
    // 游戏消息都是小包，关闭压缩以减少 CPU 开销
    perMessageDeflate: false,
    // 客户端上行只有输入/动作/聊天，64KB 足够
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
      socket.dispatch("disconnect", reason || String(code));
    },
  },
});

gameServer.bind(server);

console.log("=================================");
console.log("🎮 多人格斗游戏服务器");
console.log("=================================");
console.log(`✅ 服务器运行在端口 ${PORT}`);
console.log(`📍 WebSocket: ws://localhost:${PORT}/ws`);
console.log(`📍 HTTP API: http://localhost:${PORT}`);
console.log("=================================");

// 优雅关闭
const shutdown = async (signal: string) => {
  console.log(`[Server] 收到 ${signal} 信号，正在关闭服务器...`);
  // stop() 不会主动关闭 WebSocket，stop(true) 才会以 1001 关闭
  await server.stop(true);
  console.log("[Server] 服务器已关闭");
  process.exit(0);
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
