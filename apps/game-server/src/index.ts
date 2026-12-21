import { randomBytes } from "node:crypto";
import { WebSocketServer, type WebSocket } from "ws";
import {
  getArena,
  type ClientMessage,
  type OnlineMatchMode,
  type ServerMessage,
} from "@san-saga/shared";
import { ArenaRoom } from "./rooms/ArenaRoom.js";

const PORT = Number(process.env.PORT ?? 2567);

const rooms = new Map<string, ArenaRoom>();
const clientRoom = new Map<WebSocket, { room: ArenaRoom; playerId: string }>();

function generateRoomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  const bytes = randomBytes(5);
  for (let i = 0; i < 5; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function generatePlayerId(): string {
  return `p_${randomBytes(4).toString("hex")}`;
}

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify(msg));
  }
}

function leaveCurrentRoom(ws: WebSocket): void {
  const entry = clientRoom.get(ws);
  if (!entry) return;
  clientRoom.delete(ws);
  entry.room.removeMember(entry.playerId);
  if (entry.room.members.size === 0) {
    rooms.delete(entry.room.code);
  }
}

const wss = new WebSocketServer({ port: PORT });

wss.on("listening", () => {
  console.log(`[san-saga/game-server] listening on ws://localhost:${PORT}`);
});

wss.on("connection", (ws: WebSocket) => {
  ws.on("message", (raw) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw.toString()) as ClientMessage;
    } catch {
      send(ws, { type: "error", message: "Invalid JSON payload" });
      return;
    }

    switch (msg.type) {
      case "ping": {
        send(ws, {
          type: "pong",
          clientTime: msg.clientTime,
          serverTime: Date.now(),
        });
        break;
      }

      case "list_rooms": {
        const list = Array.from(rooms.values()).map((r) => r.getSummary());
        send(ws, { type: "room_list", rooms: list });
        break;
      }

      case "create_room": {
        leaveCurrentRoom(ws);
        const code = generateRoomCode();
        const validModes = new Set<OnlineMatchMode>([
          "1v1",
          "2v2",
          "prisoner",
          "fight",
        ]);
        const mode: OnlineMatchMode = validModes.has(msg.mode)
          ? msg.mode
          : "1v1";
        const arenaId = getArena(msg.arenaId ?? "colosseum01").id;
        const room = new ArenaRoom(code, mode, arenaId);
        rooms.set(code, room);
        const playerId = generatePlayerId();
        const member = room.addMember(
          playerId,
          msg.name,
          ws,
          msg.roster,
          msg.gearLoadouts
        );
        if (member) {
          clientRoom.set(ws, { room, playerId });
        }
        break;
      }

      case "join_room": {
        const code = msg.code.trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          send(ws, { type: "error", message: `Room ${code} not found` });
          return;
        }
        if (room.phase !== "waiting") {
          send(ws, { type: "error", message: `Room ${code} is already in progress` });
          return;
        }
        leaveCurrentRoom(ws);
        const playerId = generatePlayerId();
        const member = room.addMember(
          playerId,
          msg.name,
          ws,
          msg.roster,
          msg.gearLoadouts
        );
        if (!member) {
          send(ws, { type: "error", message: `Room ${code} is full` });
          return;
        }
        clientRoom.set(ws, { room, playerId });
        break;
      }

      case "leave_room": {
        leaveCurrentRoom(ws);
        break;
      }

      case "set_team": {
        const entry = clientRoom.get(ws);
        if (entry) entry.room.setTeam(entry.playerId, msg.team === 1 ? 1 : 0);
        break;
      }

      case "set_ready": {
        const entry = clientRoom.get(ws);
        if (entry) entry.room.setReady(entry.playerId, Boolean(msg.ready));
        break;
      }

      case "set_roster": {
        const entry = clientRoom.get(ws);
        if (entry) entry.room.setRoster(entry.playerId, msg.roster);
        break;
      }

      case "input": {
        const entry = clientRoom.get(ws);
        if (entry) entry.room.enqueueInput(entry.playerId, msg.frame);
        break;
      }

      case "rematch": {
        const entry = clientRoom.get(ws);
        if (entry) entry.room.requestRematch(entry.playerId);
        break;
      }
    }
  });

  ws.on("close", () => {
    leaveCurrentRoom(ws);
  });

  ws.on("error", () => {
    leaveCurrentRoom(ws);
  });
});

process.on("SIGINT", () => {
  for (const room of rooms.values()) room.stopLoop();
  wss.close(() => process.exit(0));
});
