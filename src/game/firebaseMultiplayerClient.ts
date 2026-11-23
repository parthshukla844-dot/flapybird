import { 
  ref, 
  set, 
  get, 
  update, 
  remove, 
  onValue, 
  off, 
  push, 
  serverTimestamp, 
  onDisconnect 
} from 'firebase/database';
import { rtdb, ensureAuth } from '../firebase';
import { 
  BiomeType, 
  Difficulty, 
  MultiplayerPublicRoom, 
  MultiplayerRoomState, 
  MultiplayerPlayer 
} from '../types';

export interface FirebaseClientCallbacks {
  onStatusChange?: (status: 'disconnected' | 'connecting' | 'connected') => void;
  onRoomState?: (room: MultiplayerRoomState | null) => void;
  onCountdown?: (room: MultiplayerRoomState) => void;
  onMatchGo?: (room: MultiplayerRoomState) => void;
  onTelemetry?: (packet: { playerId: string; yRatio: number; rotation: number; flapFrame: number; score: number; alive: boolean }) => void;
  onPlayerEliminated?: (playerId: string, score: number, room: MultiplayerRoomState) => void;
  onMatchFinished?: (room: MultiplayerRoomState) => void;
  onError?: (msg: string) => void;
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

class FirebaseMultiplayerClient {
  private callbacks: FirebaseClientCallbacks = {};
  private currentRoomCode: string | null = null;
  private currentUserId: string | null = null;
  private roomUnsubscribe: (() => void) | null = null;
  private telemetryUnsubscribeMap = new Map<string, () => void>();
  private status: 'disconnected' | 'connecting' | 'connected' = 'disconnected';
  private lastJoinInfo: { code: string; name: string; skinId: string } | null = null;

  public setCallbacks(cbs: FirebaseClientCallbacks) {
    this.callbacks = cbs;
  }

  public getStatus() {
    return this.status;
  }

  public getPlayerId() {
    return this.currentUserId;
  }

  private setStatus(status: 'disconnected' | 'connecting' | 'connected') {
    this.status = status;
    this.callbacks.onStatusChange?.(status);
  }

  public async connect() {
    if (this.status === 'connected') return;
    this.setStatus('connecting');
    try {
      const user = await ensureAuth();
      this.currentUserId = user.uid;
      this.setStatus('connected');

      // If we had a active room join before reconnecting, rejoin
      if (this.lastJoinInfo) {
        this.joinRoom(this.lastJoinInfo.code, this.lastJoinInfo.name, this.lastJoinInfo.skinId);
      }
    } catch (err) {
      this.setStatus('disconnected');
      this.callbacks.onError?.(err instanceof Error ? err.message : 'Failed to connect to Firebase');
    }
  }

  public disconnect() {
    this.leaveRoom();
    this.status = 'disconnected';
    this.callbacks.onStatusChange?.('disconnected');
  }

  public async fetchPublicRooms(): Promise<MultiplayerPublicRoom[]> {
    try {
      const roomsRef = ref(rtdb, 'rooms');
      const snap = await get(roomsRef);
      if (!snap.exists()) return [];

      const rawRooms = snap.val() as Record<string, any>;
      const publicRooms: MultiplayerPublicRoom[] = [];

      for (const [code, r] of Object.entries(rawRooms)) {
        if (!r || r.phase === 'FINISHED') continue;
        const playersObj = r.players || {};
        const playerCount = Object.keys(playersObj).length;
        if (playerCount >= 6 || playerCount === 0) continue;

        const hostId = r.hostId;
        const hostPlayer = playersObj[hostId];
        const hostName = hostPlayer ? hostPlayer.name : 'PILOT';

        publicRooms.push({
          code,
          hostName,
          playerCount,
          maxPlayers: 6,
          difficulty: r.difficulty || 'medium',
          biome: r.biome || 'day',
          phase: r.phase || 'WAITING',
        });
      }

      return publicRooms;
    } catch {
      return [];
    }
  }

  private generateRoomCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  }

  public async createRoom(name: string, skinId: string, difficulty: Difficulty, biome: BiomeType) {
    await this.connect();
    if (!this.currentUserId) return;

    const code = this.generateRoomCode();
    this.lastJoinInfo = { code, name, skinId };
    this.currentRoomCode = code;

    const roomRef = ref(rtdb, `rooms/${code}`);
    const initialRoomState = {
      code,
      hostId: this.currentUserId,
      difficulty,
      biome,
      phase: 'WAITING',
      seed: Math.floor(Math.random() * 1000000),
      countdownEndsAt: null,
      startedAt: null,
      winnerId: null,
      players: {
        [this.currentUserId]: {
          id: this.currentUserId,
          name,
          skinId,
          ready: true,
          isHost: true,
          alive: true,
          score: 0,
          yRatio: 0.5,
          rotation: 0,
          flapFrame: 1,
          eliminatedAt: null,
        }
      },
      standings: {}
    };

    try {
      await set(roomRef, initialRoomState);
      // Setup disconnect handler to remove player or cleanup room
      onDisconnect(ref(rtdb, `rooms/${code}/players/${this.currentUserId}`)).remove();
      this.listenToRoom(code);
    } catch (err) {
      this.callbacks.onError?.(err instanceof Error ? err.message : 'Failed to create room');
    }
  }

  public async joinRoom(code: string, name: string, skinId: string) {
    await this.connect();
    if (!this.currentUserId) return;

    const cleanCode = code.trim().toUpperCase();
    this.lastJoinInfo = { code: cleanCode, name, skinId };
    this.currentRoomCode = cleanCode;

    const roomRef = ref(rtdb, `rooms/${cleanCode}`);
    try {
      const snap = await get(roomRef);
      if (!snap.exists()) {
        this.callbacks.onError?.('Room not found! Check code.');
        return;
      }

      const roomData = snap.val();
      const players = roomData.players || {};
      const playerCount = Object.keys(players).length;

      if (roomData.phase !== 'WAITING') {
        this.callbacks.onError?.('Match already in progress!');
        return;
      }
      if (playerCount >= 6 && !players[this.currentUserId]) {
        this.callbacks.onError?.('Room is full (max 6 pilots)!');
        return;
      }

      const playerRef = ref(rtdb, `rooms/${cleanCode}/players/${this.currentUserId}`);
      const playerData = {
        id: this.currentUserId,
        name,
        skinId,
        ready: false,
        isHost: roomData.hostId === this.currentUserId,
        alive: true,
        score: 0,
        yRatio: 0.5,
        rotation: 0,
        flapFrame: 1,
        eliminatedAt: null,
      };

      await set(playerRef, playerData);
      onDisconnect(playerRef).remove();
      this.listenToRoom(cleanCode);
    } catch (err) {
      this.callbacks.onError?.(err instanceof Error ? err.message : 'Failed to join room');
    }
  }

  public async leaveRoom() {
    if (!this.currentRoomCode || !this.currentUserId) return;
    const code = this.currentRoomCode;
    const uid = this.currentUserId;

    this.stopListening();
    this.currentRoomCode = null;
    this.lastJoinInfo = null;

    try {
      const playerRef = ref(rtdb, `rooms/${code}/players/${uid}`);
      await remove(playerRef);

      // Check if room is empty
      const roomRef = ref(rtdb, `rooms/${code}`);
      const snap = await get(roomRef);
      if (snap.exists()) {
        const data = snap.val();
        const players = data.players || {};
        const remainingUids = Object.keys(players);
        if (remainingUids.length === 0) {
          await remove(roomRef);
        } else if (data.hostId === uid) {
          // Migrate host to first remaining player
          const newHostId = remainingUids[0];
          await update(roomRef, {
            hostId: newHostId,
          });
          await update(ref(rtdb, `rooms/${code}/players/${newHostId}`), {
            isHost: true,
            ready: true,
          });
        }
      }
    } catch {
      // ignore
    }
    this.callbacks.onRoomState?.(null);
  }

  public async toggleReady() {
    if (!this.currentRoomCode || !this.currentUserId) return;
    const code = this.currentRoomCode;
    const uid = this.currentUserId;
    try {
      const readyRef = ref(rtdb, `rooms/${code}/players/${uid}/ready`);
      const snap = await get(readyRef);
      const current = snap.exists() ? Boolean(snap.val()) : false;
      await set(readyRef, !current);
    } catch {
      // ignore
    }
  }

  public async updateConfig(difficulty: Difficulty, biome: BiomeType) {
    if (!this.currentRoomCode) return;
    try {
      await update(ref(rtdb, `rooms/${this.currentRoomCode}`), {
        difficulty,
        biome,
      });
    } catch {
      // ignore
    }
  }

  public async startMatch() {
    if (!this.currentRoomCode) return;
    try {
      const code = this.currentRoomCode;
      const roomRef = ref(rtdb, `rooms/${code}`);
      const snap = await get(roomRef);
      if (!snap.exists()) return;
      const data = snap.val();
      const playersObj = data.players || {};

      // Reset players status for match
      const updatedPlayers: Record<string, any> = {};
      for (const [id, p] of Object.entries(playersObj) as [string, any][]) {
        updatedPlayers[id] = {
          ...p,
          alive: true,
          score: 0,
          yRatio: 0.5,
          eliminatedAt: null,
        };
      }

      const seed = Math.floor(Math.random() * 1000000);
      const countdownEndsAt = Date.now() + 3200; // 3.2s countdown

      await update(roomRef, {
        phase: 'COUNTDOWN',
        seed,
        countdownEndsAt,
        startedAt: null,
        winnerId: null,
        players: updatedPlayers,
        standings: {},
      });

      // Schedule GO! after 3.2 seconds
      setTimeout(async () => {
        try {
          const currentSnap = await get(roomRef);
          if (currentSnap.exists() && currentSnap.val().phase === 'COUNTDOWN') {
            await update(roomRef, {
              phase: 'PLAYING',
              startedAt: Date.now(),
            });
          }
        } catch {
          // ignore
        }
      }, 3200);
    } catch {
      // ignore
    }
  }

  public async requestRematch() {
    if (!this.currentRoomCode) return;
    try {
      await update(ref(rtdb, `rooms/${this.currentRoomCode}`), {
        phase: 'WAITING',
        winnerId: null,
        standings: {},
      });
    } catch {
      // ignore
    }
  }

  public sendTelemetry(yRatio: number, rotation: number, flapFrame: number, score: number) {
    if (!this.currentRoomCode || !this.currentUserId) return;
    const code = this.currentRoomCode;
    const uid = this.currentUserId;
    try {
      // Write to ephemeral telemetry node or directly to player node
      update(ref(rtdb, `rooms/${code}/players/${uid}`), {
        yRatio,
        rotation,
        flapFrame,
        score,
        lastUpdated: serverTimestamp(),
      });
    } catch {
      // ignore
    }
  }

  public async reportEliminated(score: number) {
    if (!this.currentRoomCode || !this.currentUserId) return;
    const code = this.currentRoomCode;
    const uid = this.currentUserId;
    try {
      const playerRef = ref(rtdb, `rooms/${code}/players/${uid}`);
      await update(playerRef, {
        alive: false,
        score,
        eliminatedAt: Date.now(),
      });

      // Check if all players are eliminated
      const roomRef = ref(rtdb, `rooms/${code}`);
      const snap = await get(roomRef);
      if (!snap.exists()) return;
      const data = snap.val();
      const players = data.players || {};

      let allDead = true;
      const activeStandings: { playerId: string; name: string; skinId: string; score: number; alive: boolean; eliminatedAt: number }[] = [];

      for (const [pid, p] of Object.entries(players) as [string, any][]) {
        if (p.alive) {
          allDead = false;
        }
        activeStandings.push({
          playerId: pid,
          name: p.name || 'PILOT',
          skinId: p.skinId || 'pip',
          score: p.score || 0,
          alive: Boolean(p.alive),
          eliminatedAt: p.eliminatedAt || (p.alive ? 0 : Date.now()),
        });
      }

      if (allDead) {
        // Sort standings by score descending, then eliminatedAt descending (latest survivor gets higher rank)
        activeStandings.sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          return b.eliminatedAt - a.eliminatedAt;
        });

        const rankedStandings = activeStandings.map((s, idx) => ({
          ...s,
          rank: idx + 1,
        }));

        const winnerId = rankedStandings.length > 0 ? rankedStandings[0].playerId : null;

        await update(roomRef, {
          phase: 'FINISHED',
          winnerId,
          standings: rankedStandings,
        });
      }
    } catch {
      // ignore
    }
  }

  private listenToRoom(code: string) {
    this.stopListening();
    const roomRef = ref(rtdb, `rooms/${code}`);

    const unsubscribe = onValue(roomRef, (snapshot) => {
      if (!snapshot.exists()) {
        this.callbacks.onRoomState?.(null);
        return;
      }
      const val = snapshot.val();
      const playersObj = val.players || {};
      const playersArray: MultiplayerPlayer[] = Object.values(playersObj);

      const roomState: MultiplayerRoomState = {
        code: val.code || code,
        hostId: val.hostId || '',
        difficulty: val.difficulty || 'medium',
        biome: val.biome || 'day',
        phase: val.phase || 'WAITING',
        seed: val.seed || 12345,
        countdownEndsAt: val.countdownEndsAt || null,
        startedAt: val.startedAt || null,
        winnerId: val.winnerId || null,
        players: playersArray,
        standings: Array.isArray(val.standings) ? val.standings : Object.values(val.standings || {}),
      };

      if (roomState.phase === 'COUNTDOWN') {
        this.callbacks.onCountdown?.(roomState);
      } else if (roomState.phase === 'PLAYING') {
        this.callbacks.onMatchGo?.(roomState);
      } else if (roomState.phase === 'FINISHED') {
        this.callbacks.onMatchFinished?.(roomState);
      }

      this.callbacks.onRoomState?.(roomState);
    }, (error) => {
      this.callbacks.onError?.(error.message);
    });

    this.roomUnsubscribe = () => off(roomRef);
  }

  private stopListening() {
    if (this.roomUnsubscribe) {
      this.roomUnsubscribe();
      this.roomUnsubscribe = null;
    }
    for (const unsub of this.telemetryUnsubscribeMap.values()) {
      unsub();
    }
    this.telemetryUnsubscribeMap.clear();
  }
}

export const firebaseMultiplayerClient = new FirebaseMultiplayerClient();
