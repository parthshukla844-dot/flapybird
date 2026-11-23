import {
  BiomeType,
  Difficulty,
  MultiplayerPublicRoom,
  MultiplayerRoomState,
} from '../types';

export interface TelemetryPacket {
  playerId: string;
  yRatio: number;
  rotation: number;
  flapFrame: number;
  score: number;
  alive: boolean;
}

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected';

export interface MultiplayerClientCallbacks {
  onStatusChange?: (status: ConnectionStatus) => void;
  onSessionInit?: (playerId: string) => void;
  onRoomState?: (room: MultiplayerRoomState | null) => void;
  onCountdown?: (room: MultiplayerRoomState) => void;
  onMatchGo?: (room: MultiplayerRoomState) => void;
  onTelemetry?: (packet: TelemetryPacket) => void;
  onPlayerEliminated?: (playerId: string, score: number, room: MultiplayerRoomState) => void;
  onMatchFinished?: (room: MultiplayerRoomState) => void;
  onError?: (message: string) => void;
}

const CALLSIGN_STORAGE_KEY = 'FLAPPY_PIXEL_CALLSIGN_V1';

export function loadSavedCallsign(): string {
  try {
    const raw = localStorage.getItem(CALLSIGN_STORAGE_KEY);
    if (raw && raw.trim().length > 0) return raw.trim().slice(0, 14).toUpperCase();
  } catch {
    // ignore
  }
  const suffix = Math.floor(100 + Math.random() * 899);
  return `PILOT_${suffix}`;
}

export function saveCallsign(name: string) {
  try {
    localStorage.setItem(CALLSIGN_STORAGE_KEY, name.trim().slice(0, 14).toUpperCase());
  } catch {
    // ignore
  }
}

export async function fetchPublicRooms(): Promise<MultiplayerPublicRoom[]> {
  try {
    const res = await fetch('/api/multiplayer/rooms', { cache: 'no-store' });
    if (!res.ok) return [];
    const data = (await res.json()) as { rooms?: MultiplayerPublicRoom[] };
    return Array.isArray(data.rooms) ? data.rooms : [];
  } catch {
    return [];
  }
}

class MultiplayerClient {
  private ws: WebSocket | null = null;
  private status: ConnectionStatus = 'disconnected';
  private playerId: string | null = null;
  private callbacks: MultiplayerClientCallbacks = {};
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private shouldReconnect = false;
  private pendingQueue: Record<string, unknown>[] = [];
  private lastJoinInfo: { code: string; name: string; skinId: string } | null = null;

  public setCallbacks(callbacks: MultiplayerClientCallbacks) {
    this.callbacks = callbacks;
  }

  public getStatus(): ConnectionStatus {
    return this.status;
  }

  public getPlayerId(): string | null {
    return this.playerId;
  }

  private setStatus(next: ConnectionStatus) {
    this.status = next;
    this.callbacks.onStatusChange?.(next);
  }

  public connect() {
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.shouldReconnect = true;
    this.setStatus('connecting');

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/multiplayer`;

    try {
      const socket = new WebSocket(wsUrl);
      this.ws = socket;

      socket.onopen = () => {
        this.reconnectAttempts = 0;
        this.setStatus('connected');

        // Rejoin room automatically if we disconnected mid-session
        if (this.lastJoinInfo) {
          this.sendRaw({
            type: 'room:join',
            code: this.lastJoinInfo.code,
            name: this.lastJoinInfo.name,
            skinId: this.lastJoinInfo.skinId,
          });
        }

        while (this.pendingQueue.length > 0) {
          const payload = this.pendingQueue.shift();
          if (payload) this.sendRaw(payload);
        }
      };

      socket.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = typeof msg.type === 'string' ? msg.type : '';
        if (type === 'session:init' && typeof msg.playerId === 'string') {
          this.playerId = msg.playerId;
          this.callbacks.onSessionInit?.(msg.playerId);
        } else if (type === 'room:state' && msg.room) {
          const room = msg.room as MultiplayerRoomState;
          if (this.lastJoinInfo) {
            this.lastJoinInfo.code = room.code;
          }
          this.callbacks.onRoomState?.(room);
        } else if (type === 'room:left') {
          this.lastJoinInfo = null;
          this.callbacks.onRoomState?.(null);
        } else if (type === 'room:error' && typeof msg.message === 'string') {
          this.callbacks.onError?.(msg.message);
        } else if (type === 'match:countdown' && msg.room) {
          this.callbacks.onCountdown?.(msg.room as MultiplayerRoomState);
        } else if (type === 'match:go' && msg.room) {
          this.callbacks.onMatchGo?.(msg.room as MultiplayerRoomState);
        } else if (type === 'match:telemetry' && typeof msg.playerId === 'string') {
          this.callbacks.onTelemetry?.({
            playerId: msg.playerId,
            yRatio: Number(msg.yRatio ?? 0.5),
            rotation: Number(msg.rotation ?? 0),
            flapFrame: Number(msg.flapFrame ?? 0),
            score: Number(msg.score ?? 0),
            alive: Boolean(msg.alive ?? true),
          });
        } else if (type === 'match:player_eliminated' && msg.room) {
          this.callbacks.onPlayerEliminated?.(
            String(msg.playerId ?? ''),
            Number(msg.score ?? 0),
            msg.room as MultiplayerRoomState
          );
        } else if (type === 'match:finished' && msg.room) {
          this.callbacks.onMatchFinished?.(msg.room as MultiplayerRoomState);
        }
      };

      socket.onclose = () => {
        this.ws = null;
        this.setStatus('disconnected');
        if (this.shouldReconnect) {
          this.scheduleReconnect();
        }
      };

      socket.onerror = () => {
        // onclose handles reconnection cleanly
      };
    } catch {
      this.setStatus('disconnected');
      if (this.shouldReconnect) {
        this.scheduleReconnect();
      }
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer !== null) return;
    const delay = Math.min(5000, 600 * Math.pow(1.6, this.reconnectAttempts));
    this.reconnectAttempts++;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.shouldReconnect) {
        this.connect();
      }
    }, delay);
  }

  public disconnect() {
    this.shouldReconnect = false;
    this.lastJoinInfo = null;
    this.pendingQueue = [];
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.setStatus('disconnected');
  }

  private sendRaw(payload: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    } else {
      // Never queue stale high-frequency telemetry packets while offline
      if (payload.type !== 'player:telemetry') {
        this.pendingQueue.push(payload);
        this.connect();
      }
    }
  }

  public createRoom(name: string, skinId: string, difficulty: Difficulty, biome: BiomeType) {
    this.lastJoinInfo = { code: '', name, skinId };
    this.sendRaw({ type: 'room:create', name, skinId, difficulty, biome });
  }

  public joinRoom(code: string, name: string, skinId: string) {
    const cleanCode = code.trim().toUpperCase();
    this.lastJoinInfo = { code: cleanCode, name, skinId };
    this.sendRaw({ type: 'room:join', code: cleanCode, name, skinId });
  }

  public leaveRoom() {
    this.lastJoinInfo = null;
    this.sendRaw({ type: 'room:leave' });
  }

  public updatePlayer(name: string, skinId: string) {
    if (this.lastJoinInfo) {
      this.lastJoinInfo.name = name;
      this.lastJoinInfo.skinId = skinId;
    }
    this.sendRaw({ type: 'room:update_player', name, skinId });
  }

  public toggleReady() {
    this.sendRaw({ type: 'room:toggle_ready' });
  }

  public updateConfig(difficulty: Difficulty, biome: BiomeType) {
    this.sendRaw({ type: 'room:update_config', difficulty, biome });
  }

  public startMatch() {
    this.sendRaw({ type: 'match:start' });
  }

  public sendTelemetry(yRatio: number, rotation: number, flapFrame: number, score: number) {
    this.sendRaw({
      type: 'player:telemetry',
      yRatio,
      rotation,
      flapFrame,
      score,
    });
  }

  public reportEliminated(score: number) {
    this.sendRaw({
      type: 'player:eliminated',
      score,
    });
  }

  public requestRematch() {
    this.sendRaw({ type: 'match:rematch' });
  }
}

export const multiplayerClient = new MultiplayerClient();
