import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';

type Difficulty = 'easy' | 'medium' | 'hard';
type BiomeType = 'day' | 'night' | 'sunset' | 'cyberpunk' | 'volcano' | 'winter';
type MultiplayerPhase = 'WAITING' | 'COUNTDOWN' | 'PLAYING' | 'FINISHED';

interface ServerPlayer {
  id: string;
  name: string;
  skinId: string;
  ready: boolean;
  isHost: boolean;
  alive: boolean;
  score: number;
  yRatio: number;
  rotation: number;
  flapFrame: number;
  eliminatedAt: number | null;
  socket: WebSocket;
}

interface ServerRoom {
  code: string;
  hostId: string;
  difficulty: Difficulty;
  biome: BiomeType;
  phase: MultiplayerPhase;
  seed: number;
  countdownEndsAt: number | null;
  startedAt: number | null;
  winnerId: string | null;
  countdownTimer: ReturnType<typeof setTimeout> | null;
  players: Map<string, ServerPlayer>;
}

const VALID_DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard'];
const VALID_BIOMES: BiomeType[] = ['day', 'night', 'sunset', 'cyberpunk', 'volcano', 'winter'];
const MAX_PLAYERS_PER_ROOM = 6;
const COUNTDOWN_MS = 3000;
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const rooms = new Map<string, ServerRoom>();
const socketMeta = new Map<WebSocket, { playerId: string; roomCode: string | null }>();

function generatePlayerId(): string {
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return `R${Math.floor(100 + Math.random() * 899)}`;
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'PILOT';
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9 _-]/g, '').slice(0, 14);
  return cleaned.length > 0 ? cleaned.toUpperCase() : 'PILOT';
}

function sanitizeSkinId(raw: unknown): string {
  if (typeof raw !== 'string') return 'pip';
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
  return cleaned.length > 0 ? cleaned : 'pip';
}

function sanitizeDifficulty(raw: unknown): Difficulty {
  if (typeof raw === 'string' && VALID_DIFFICULTIES.includes(raw as Difficulty)) {
    return raw as Difficulty;
  }
  return 'medium';
}

function sanitizeBiome(raw: unknown): BiomeType {
  if (typeof raw === 'string' && VALID_BIOMES.includes(raw as BiomeType)) {
    return raw as BiomeType;
  }
  return 'day';
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function computeStandings(room: ServerRoom) {
  const list = Array.from(room.players.values()).sort((a, b) => {
    if (a.alive !== b.alive) return a.alive ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    if (a.eliminatedAt !== null && b.eliminatedAt !== null) {
      return b.eliminatedAt - a.eliminatedAt;
    }
    return a.name.localeCompare(b.name);
  });

  return list.map((p, idx) => ({
    playerId: p.id,
    name: p.name,
    skinId: p.skinId,
    score: p.score,
    rank: idx + 1,
    alive: p.alive,
  }));
}

function serializeRoom(room: ServerRoom) {
  const standings = computeStandings(room);
  return {
    code: room.code,
    hostId: room.hostId,
    difficulty: room.difficulty,
    biome: room.biome,
    phase: room.phase,
    seed: room.seed,
    countdownEndsAt: room.countdownEndsAt,
    startedAt: room.startedAt,
    winnerId: room.winnerId,
    players: Array.from(room.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      skinId: p.skinId,
      ready: p.ready,
      isHost: p.id === room.hostId,
      alive: p.alive,
      score: p.score,
      yRatio: p.yRatio,
      rotation: p.rotation,
      flapFrame: p.flapFrame,
      eliminatedAt: p.eliminatedAt,
    })),
    standings,
  };
}

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoom(room: ServerRoom, payload: unknown, exclude?: WebSocket) {
  const encoded = JSON.stringify(payload);
  for (const player of room.players.values()) {
    if (player.socket !== exclude && player.socket.readyState === WebSocket.OPEN) {
      player.socket.send(encoded);
    }
  }
}

function broadcastRoomState(room: ServerRoom) {
  broadcastRoom(room, {
    type: 'room:state',
    room: serializeRoom(room),
  });
}

function checkMatchCompletion(room: ServerRoom) {
  if (room.phase !== 'PLAYING') return;
  const players = Array.from(room.players.values());
  if (players.length === 0) return;

  const alivePlayers = players.filter((p) => p.alive);
  if (alivePlayers.length === 0) {
    room.phase = 'FINISHED';
    const standings = computeStandings(room);
    room.winnerId = standings.length > 0 ? standings[0].playerId : null;
    broadcastRoom(room, {
      type: 'match:finished',
      room: serializeRoom(room),
    });
  }
}

function removePlayerFromRoom(ws: WebSocket) {
  const meta = socketMeta.get(ws);
  if (!meta || !meta.roomCode) return;

  const room = rooms.get(meta.roomCode);
  meta.roomCode = null;
  if (!room) return;

  room.players.delete(meta.playerId);

  if (room.players.size === 0) {
    if (room.countdownTimer) {
      clearTimeout(room.countdownTimer);
      room.countdownTimer = null;
    }
    rooms.delete(room.code);
    return;
  }

  // Migrate host if host disconnected or left
  if (room.hostId === meta.playerId) {
    const nextHost = room.players.values().next().value;
    if (nextHost) {
      room.hostId = nextHost.id;
      nextHost.isHost = true;
    }
  }

  broadcastRoomState(room);
  checkMatchCompletion(room);
}

async function startServer() {
  const app = express();
  app.use(express.json());

  // Public open rooms listing API
  app.get('/api/multiplayer/rooms', (_req, res) => {
    const list = Array.from(rooms.values())
      .filter((r) => r.players.size > 0 && r.players.size < MAX_PLAYERS_PER_ROOM)
      .map((r) => {
        const host = r.players.get(r.hostId);
        return {
          code: r.code,
          hostName: host ? host.name : 'PILOT',
          playerCount: r.players.size,
          maxPlayers: MAX_PLAYERS_PER_ROOM,
          difficulty: r.difficulty,
          biome: r.biome,
          phase: r.phase,
        };
      });
    res.json({ rooms: list });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/multiplayer' });

  wss.on('connection', (ws) => {
    const playerId = generatePlayerId();
    socketMeta.set(ws, { playerId, roomCode: null });

    sendJson(ws, {
      type: 'session:init',
      playerId,
    });

    ws.on('message', (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const meta = socketMeta.get(ws);
      if (!meta) return;

      const eventType = typeof msg.type === 'string' ? msg.type : '';

      if (eventType === 'ping') {
        sendJson(ws, { type: 'pong', ts: Date.now() });
        return;
      }

      if (eventType === 'room:create') {
        removePlayerFromRoom(ws);

        const code = generateRoomCode();
        const player: ServerPlayer = {
          id: meta.playerId,
          name: sanitizeName(msg.name),
          skinId: sanitizeSkinId(msg.skinId),
          ready: true,
          isHost: true,
          alive: true,
          score: 0,
          yRatio: 0.45,
          rotation: 0,
          flapFrame: 0,
          eliminatedAt: null,
          socket: ws,
        };

        const room: ServerRoom = {
          code,
          hostId: player.id,
          difficulty: sanitizeDifficulty(msg.difficulty),
          biome: sanitizeBiome(msg.biome),
          phase: 'WAITING',
          seed: Math.floor(Math.random() * 2147483647),
          countdownEndsAt: null,
          startedAt: null,
          winnerId: null,
          countdownTimer: null,
          players: new Map([[player.id, player]]),
        };

        rooms.set(code, room);
        meta.roomCode = code;
        broadcastRoomState(room);
        return;
      }

      if (eventType === 'room:join') {
        const rawCode = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
        const room = rooms.get(rawCode);
        if (!room) {
          sendJson(ws, { type: 'room:error', message: `Room "${rawCode || '????'}" not found.` });
          return;
        }

        // Idempotent rejoin if already in this room
        if (room.players.has(meta.playerId)) {
          const existing = room.players.get(meta.playerId)!;
          existing.name = sanitizeName(msg.name);
          existing.skinId = sanitizeSkinId(msg.skinId);
          existing.socket = ws;
          meta.roomCode = room.code;
          broadcastRoomState(room);
          return;
        }

        if (room.players.size >= MAX_PLAYERS_PER_ROOM) {
          sendJson(ws, { type: 'room:error', message: `Room ${room.code} is full (${MAX_PLAYERS_PER_ROOM}/${MAX_PLAYERS_PER_ROOM}).` });
          return;
        }

        removePlayerFromRoom(ws);

        const player: ServerPlayer = {
          id: meta.playerId,
          name: sanitizeName(msg.name),
          skinId: sanitizeSkinId(msg.skinId),
          ready: false,
          isHost: false,
          alive: room.phase === 'WAITING' || room.phase === 'COUNTDOWN',
          score: 0,
          yRatio: 0.45,
          rotation: 0,
          flapFrame: 0,
          eliminatedAt: room.phase === 'PLAYING' ? Date.now() : null,
          socket: ws,
        };

        room.players.set(player.id, player);
        meta.roomCode = room.code;
        broadcastRoomState(room);
        return;
      }

      if (eventType === 'room:leave') {
        removePlayerFromRoom(ws);
        sendJson(ws, { type: 'room:left' });
        return;
      }

      if (!meta.roomCode) return;
      const room = rooms.get(meta.roomCode);
      if (!room) return;
      const player = room.players.get(meta.playerId);
      if (!player) return;

      if (eventType === 'room:update_player') {
        if (typeof msg.name === 'string') player.name = sanitizeName(msg.name);
        if (typeof msg.skinId === 'string') player.skinId = sanitizeSkinId(msg.skinId);
        broadcastRoomState(room);
        return;
      }

      if (eventType === 'room:toggle_ready') {
        if (room.phase !== 'WAITING') return;
        player.ready = !player.ready;
        broadcastRoomState(room);
        return;
      }

      if (eventType === 'room:update_config') {
        if (room.hostId !== player.id || room.phase !== 'WAITING') return;
        if (msg.difficulty !== undefined) {
          room.difficulty = sanitizeDifficulty(msg.difficulty);
        }
        if (msg.biome !== undefined) {
          room.biome = sanitizeBiome(msg.biome);
        }
        broadcastRoomState(room);
        return;
      }

      if (eventType === 'match:start') {
        if (room.hostId !== player.id) return;
        if (room.phase === 'COUNTDOWN' || room.phase === 'PLAYING') return;

        if (room.countdownTimer) {
          clearTimeout(room.countdownTimer);
          room.countdownTimer = null;
        }

        room.seed = Math.floor(1 + Math.random() * 2147483646);
        room.phase = 'COUNTDOWN';
        room.countdownEndsAt = Date.now() + COUNTDOWN_MS;
        room.startedAt = null;
        room.winnerId = null;

        for (const p of room.players.values()) {
          p.alive = true;
          p.score = 0;
          p.yRatio = 0.45;
          p.rotation = 0;
          p.flapFrame = 0;
          p.eliminatedAt = null;
        }

        broadcastRoom(room, {
          type: 'match:countdown',
          room: serializeRoom(room),
        });

        room.countdownTimer = setTimeout(() => {
          room.countdownTimer = null;
          if (!rooms.has(room.code) || room.players.size === 0) return;
          room.phase = 'PLAYING';
          room.startedAt = Date.now();
          room.countdownEndsAt = null;
          broadcastRoom(room, {
            type: 'match:go',
            room: serializeRoom(room),
          });
        }, COUNTDOWN_MS);
        return;
      }

      if (eventType === 'player:telemetry') {
        if (room.phase !== 'PLAYING' || !player.alive) return;
        player.yRatio = clampNumber(msg.yRatio, 0, 1, player.yRatio);
        player.rotation = clampNumber(msg.rotation, -1.6, 2.0, player.rotation);
        player.flapFrame = Math.floor(clampNumber(msg.flapFrame, 0, 2, 0));
        const nextScore = Math.floor(clampNumber(msg.score, 0, 99999, player.score));
        if (nextScore >= player.score) {
          player.score = nextScore;
        }

        broadcastRoom(
          room,
          {
            type: 'match:telemetry',
            playerId: player.id,
            yRatio: player.yRatio,
            rotation: player.rotation,
            flapFrame: player.flapFrame,
            score: player.score,
            alive: player.alive,
          },
          ws
        );
        return;
      }

      if (eventType === 'player:eliminated') {
        if (room.phase !== 'PLAYING' || !player.alive) return;
        player.alive = false;
        player.eliminatedAt = Date.now();
        const finalScore = Math.floor(clampNumber(msg.score, 0, 99999, player.score));
        if (finalScore > player.score) {
          player.score = finalScore;
        }

        broadcastRoom(room, {
          type: 'match:player_eliminated',
          playerId: player.id,
          score: player.score,
          room: serializeRoom(room),
        });

        checkMatchCompletion(room);
        return;
      }

      if (eventType === 'match:rematch') {
        if (room.hostId !== player.id) return;
        if (room.countdownTimer) {
          clearTimeout(room.countdownTimer);
          room.countdownTimer = null;
        }
        room.phase = 'WAITING';
        room.countdownEndsAt = null;
        room.startedAt = null;
        room.winnerId = null;
        for (const p of room.players.values()) {
          p.alive = true;
          p.score = 0;
          p.yRatio = 0.45;
          p.rotation = 0;
          p.flapFrame = 0;
          p.eliminatedAt = null;
          p.ready = p.id === room.hostId;
        }
        broadcastRoomState(room);
      }
    });

    ws.on('close', () => {
      removePlayerFromRoom(ws);
      socketMeta.delete(ws);
    });

    ws.on('error', () => {
      removePlayerFromRoom(ws);
      socketMeta.delete(ws);
    });
  });

  // Periodic WebSocket keepalive ping
  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.ping();
      }
    }
  }, 25000);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`FLAP_GEN.OS multiplayer server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
