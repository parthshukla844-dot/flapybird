import React, { useState, useEffect } from 'react';
import { 
  Difficulty, 
  BiomeType, 
  MultiplayerRoomState, 
  MultiplayerPublicRoom,
  BirdSkin 
} from '../types';
import { BIOME_ITEMS } from '../game/pixelArt';
import { Users, Copy, Check, Play, RefreshCw, LogOut, Shield, Award, Sparkles, X } from 'lucide-react';
import { retroAudio } from '../game/audio';

interface MultiplayerModalProps {
  isOpen: boolean;
  connectionStatus: 'disconnected' | 'connecting' | 'connected';
  playerId: string | null;
  room: MultiplayerRoomState | null;
  callsign: string;
  selectedSkin: BirdSkin;
  difficulty: Difficulty;
  selectedBiome: BiomeType;
  errorMessage: string | null;
  onClose: () => void;
  onCallsignChange: (newCallsign: string) => void;
  onCreateRoom: (difficulty: Difficulty, biome: BiomeType) => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onToggleReady: () => void;
  onUpdateConfig: (difficulty: Difficulty, biome: BiomeType) => void;
  onStartMatch: () => void;
}

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  isOpen,
  connectionStatus,
  playerId,
  room,
  callsign,
  selectedSkin,
  difficulty,
  selectedBiome,
  errorMessage,
  onClose,
  onCallsignChange,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onToggleReady,
  onUpdateConfig,
  onStartMatch,
}) => {
  const [inputCode, setInputCode] = useState('');
  const [publicRooms, setPublicRooms] = useState<MultiplayerPublicRoom[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [localCallsign, setLocalCallsign] = useState(callsign);

  useEffect(() => {
    setLocalCallsign(callsign);
  }, [callsign]);

  useEffect(() => {
    if (isOpen && !room) {
      loadPublicRooms();
    }
  }, [isOpen, room]);

  const loadPublicRooms = async () => {
    setIsRefreshing(true);
    try {
      const res = await import('../game/firebaseMultiplayerClient').then(m => m.firebaseMultiplayerClient.fetchPublicRooms());
      setPublicRooms(res);
    } catch {
      setPublicRooms([]);
    } finally {
      setIsRefreshing(false);
    }
  };

  if (!isOpen) return null;

  const isHost = room ? room.hostId === playerId : false;
  const me = room ? room.players.find(p => p.id === playerId) : null;
  const allReady = room ? room.players.length > 0 && room.players.every(p => p.ready) : false;

  const handleCopyCode = () => {
    if (!room) return;
    navigator.clipboard.writeText(room.code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleCopyInviteLink = () => {
    if (!room) return;
    const link = `${window.location.origin}${window.location.pathname}?room=${room.code}`;
    navigator.clipboard.writeText(link);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md font-mono text-white select-none animate-in fade-in">
      <div className="relative w-full max-w-xl rounded-2xl border-3 border-[#4ec0ca] bg-[#121212] p-5 sm:p-7 shadow-[0_0_50px_rgba(78,192,202,0.35)] flex flex-col max-h-[90vh] overflow-y-auto">
        
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-white/10 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="flex size-10 items-center justify-center rounded-xl border-2 border-[#4ec0ca] bg-[#4ec0ca]/20 text-[#4ec0ca]">
              <Users className="size-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-black tracking-wider text-[#4ec0ca]">
                MULTIPLAYER ARCADE LOBBY
              </h2>
              <p className="text-[10px] text-white/50 tracking-widest uppercase">
                Firebase Realtime • Ghost Rival Sync
              </p>
            </div>
          </div>

          <button
            onClick={() => {
              retroAudio.playSelect();
              if (room) onLeaveRoom();
              onClose();
            }}
            className="flex size-9 items-center justify-center rounded-xl border-2 border-white/20 bg-white/5 text-white/70 hover:border-white hover:text-white transition-all cursor-pointer"
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Error Banner */}
        {errorMessage && (
          <div className="mb-4 rounded-xl border-2 border-[#f25022] bg-[#f25022]/15 px-4 py-2.5 text-xs font-bold text-[#f25022] shadow-[0_0_15px_rgba(242,80,34,0.3)] animate-shake">
            ⚠️ {errorMessage}
          </div>
        )}

        {/* Callsign & Connection Status */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5 p-3.5 rounded-xl border border-white/15 bg-black/50">
          <div className="flex-1 min-w-[200px]">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-white/50 mb-1">
              Pilot Callsign (Max 14 Chars)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                maxLength={14}
                value={localCallsign}
                onChange={(e) => {
                  const val = e.target.value.toUpperCase();
                  setLocalCallsign(val);
                  onCallsignChange(val);
                }}
                className="w-full rounded-lg border-2 border-[#f7d302] bg-black px-3 py-1.5 text-sm font-black text-[#f7d302] tracking-wider focus:outline-none focus:ring-2 focus:ring-[#f7d302]"
                placeholder="ENTER NAME"
              />
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/20 bg-white/5 text-xs font-bold shrink-0">
                <span className="size-2 rounded-full bg-[#73bf2e] animate-pulse" />
                <span className="text-white/80">{selectedSkin.name}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-col items-end">
            <span className="text-[9px] uppercase tracking-widest text-white/40">Status</span>
            <span className={`text-xs font-black uppercase tracking-wider ${
              connectionStatus === 'connected' ? 'text-[#73bf2e]' : 'text-[#f7d302]'
            }`}>
              ● {connectionStatus.toUpperCase()}
            </span>
          </div>
        </div>

        {/* NO ROOM: Create or Join */}
        {!room && (
          <div className="space-y-5">
            {/* Create & Join Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Create Room Box */}
              <div className="rounded-xl border-2 border-[#73bf2e]/60 bg-[#73bf2e]/10 p-4 flex flex-col justify-between">
                <div>
                  <h3 className="text-sm font-black text-[#73bf2e] uppercase tracking-wider mb-1">
                    Host New Room
                  </h3>
                  <p className="text-[11px] text-white/70 mb-4">
                    Create a private or public waiting room with your chosen difficulty & weather realm.
                  </p>
                </div>
                <button
                  onClick={() => {
                    retroAudio.playSelect();
                    onCreateRoom(difficulty, selectedBiome);
                  }}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#73bf2e] py-3 text-sm font-black text-black shadow-[0_4px_0_#497c1d] hover:bg-[#86d136] transition-all cursor-pointer active:scale-95"
                >
                  <Play className="size-4 fill-current" />
                  <span>CREATE ROOM</span>
                </button>
              </div>

              {/* Join By Code Box */}
              <div className="rounded-xl border-2 border-[#4ec0ca]/60 bg-[#4ec0ca]/10 p-4 flex flex-col justify-between">
                <div>
                  <h3 className="text-sm font-black text-[#4ec0ca] uppercase tracking-wider mb-1">
                    Join By Code
                  </h3>
                  <p className="text-[11px] text-white/70 mb-3">
                    Have a 4-character invite code? Enter it below to join instantly.
                  </p>
                </div>
                <div className="space-y-2">
                  <input
                    type="text"
                    maxLength={4}
                    value={inputCode}
                    onChange={(e) => setInputCode(e.target.value.toUpperCase())}
                    placeholder="e.g. FLAP"
                    className="w-full rounded-xl border-2 border-[#4ec0ca] bg-black px-3 py-2 text-center text-lg font-black tracking-[0.3em] text-[#4ec0ca] uppercase focus:outline-none"
                  />
                  <button
                    onClick={() => {
                      if (inputCode.trim().length === 4) {
                        retroAudio.playSelect();
                        onJoinRoom(inputCode.trim());
                      }
                    }}
                    disabled={inputCode.trim().length !== 4}
                    className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#4ec0ca] py-2.5 text-sm font-black text-black disabled:opacity-40 cursor-pointer shadow-[0_4px_0_#287a82] active:scale-95 transition-all"
                  >
                    <span>JOIN ROOM</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Public Rooms Browser */}
            <div className="rounded-xl border border-white/15 bg-black/60 p-4">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Users className="size-4 text-[#f7d302]" />
                  <span className="text-xs font-black uppercase tracking-wider text-[#f7d302]">
                    Public Waiting Rooms ({publicRooms.length})
                  </span>
                </div>
                <button
                  onClick={loadPublicRooms}
                  disabled={isRefreshing}
                  className="flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/5 px-2.5 py-1 text-[10px] font-bold text-white/80 hover:bg-white/15 cursor-pointer transition-all"
                >
                  <RefreshCw className={`size-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                  <span>REFRESH</span>
                </button>
              </div>

              {publicRooms.length === 0 ? (
                <div className="text-center py-6 text-xs text-white/40">
                  No public rooms open right now. Create one above or join with an invite code!
                </div>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {publicRooms.map((r) => (
                    <div 
                      key={r.code}
                      className="flex items-center justify-between p-3 rounded-xl border border-white/10 bg-white/5 hover:border-[#4ec0ca]/60 transition-all"
                    >
                      <div className="flex items-center gap-3">
                        <span className="rounded-lg bg-[#4ec0ca]/20 border border-[#4ec0ca] px-2.5 py-1 text-sm font-black text-[#4ec0ca] tracking-widest">
                          {r.code}
                        </span>
                        <div>
                          <p className="text-xs font-bold text-white">Host: {r.hostName}</p>
                          <p className="text-[10px] text-white/50 uppercase">
                            {r.difficulty} • {r.biome} • {r.playerCount}/6 Pilots
                          </p>
                        </div>
                      </div>

                      <button
                        onClick={() => {
                          retroAudio.playSelect();
                          onJoinRoom(r.code);
                        }}
                        className="rounded-lg bg-[#73bf2e] px-3.5 py-1.5 text-xs font-black text-black hover:bg-[#86d136] cursor-pointer shadow-sm active:scale-95"
                      >
                        JOIN
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* IN ROOM: Staging Lobby */}
        {room && (
          <div className="space-y-5">
            {/* Room Code & Share Banner */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl border-2 border-[#f7d302]/70 bg-[#f7d302]/10">
              <div>
                <span className="text-[10px] uppercase tracking-widest text-[#f7d302]/80 font-bold block mb-0.5">
                  Room Invite Code
                </span>
                <span className="text-2xl sm:text-3xl font-black tracking-[0.3em] text-[#f7d302]">
                  {room.code}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopyCode}
                  className="flex items-center gap-1.5 rounded-xl border-2 border-[#f7d302] bg-black px-3.5 py-2 text-xs font-black text-[#f7d302] hover:bg-[#f7d302] hover:text-black transition-all cursor-pointer shadow-sm"
                >
                  {copiedCode ? <Check className="size-4" /> : <Copy className="size-4" />}
                  <span>{copiedCode ? 'COPIED!' : 'COPY CODE'}</span>
                </button>
                <button
                  onClick={handleCopyInviteLink}
                  className="flex items-center gap-1.5 rounded-xl border-2 border-[#4ec0ca] bg-black px-3.5 py-2 text-xs font-black text-[#4ec0ca] hover:bg-[#4ec0ca] hover:text-black transition-all cursor-pointer shadow-sm"
                >
                  {copiedLink ? <Check className="size-4" /> : <Sparkles className="size-4" />}
                  <span>{copiedLink ? 'LINK COPIED!' : 'COPY LINK'}</span>
                </button>
              </div>
            </div>

            {/* Room Config (Host can change difficulty & biome) */}
            <div className="p-4 rounded-xl border border-white/15 bg-black/60 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-white/60">
                  Match Settings {isHost ? '(You are Host)' : '(Controlled by Host)'}
                </span>
                <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] font-bold text-[#f7d302]">
                  {room.players.length}/6 PILOTS
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Difficulty Picker */}
                <div>
                  <label className="block text-[10px] text-white/50 uppercase mb-1">Difficulty</label>
                  {isHost ? (
                    <select
                      value={room.difficulty}
                      onChange={(e) => onUpdateConfig(e.target.value as Difficulty, room.biome)}
                      className="w-full rounded-lg border border-white/30 bg-black px-3 py-2 text-xs font-bold text-white focus:outline-none"
                    >
                      <option value="easy">Easy (Gentle Pace)</option>
                      <option value="medium">Medium (Classic Arcade)</option>
                      <option value="hard">Hard (Expert Hazard)</option>
                    </select>
                  ) : (
                    <div className="w-full rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-xs font-black text-[#f7d302] uppercase">
                      {room.difficulty}
                    </div>
                  )}
                </div>

                {/* Weather Biome Picker */}
                <div>
                  <label className="block text-[10px] text-white/50 uppercase mb-1">Weather Realm</label>
                  {isHost ? (
                    <select
                      value={room.biome}
                      onChange={(e) => onUpdateConfig(room.difficulty, e.target.value as BiomeType)}
                      className="w-full rounded-lg border border-white/30 bg-black px-3 py-2 text-xs font-bold text-white focus:outline-none"
                    >
                      {BIOME_ITEMS.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.icon} {b.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="w-full rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-xs font-black text-[#4ec0ca] uppercase">
                      {room.biome}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Players Roster */}
            <div className="space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-white/60">
                Lobby Pilots Roster
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {room.players.map((p) => {
                  const isMe = p.id === playerId;
                  const isPlayerHost = p.id === room.hostId;
                  return (
                    <div 
                      key={p.id}
                      className={`flex items-center justify-between p-3 rounded-xl border ${
                        isMe ? 'border-[#4ec0ca] bg-[#4ec0ca]/15' : 'border-white/10 bg-white/5'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="size-3 rounded-full bg-[#f7d302] shadow-[0_0_8px_#f7d302]" />
                        <div>
                          <p className="text-xs font-black text-white flex items-center gap-1.5">
                            {p.name} {isMe && '(YOU)'} {isPlayerHost && '👑'}
                          </p>
                          <p className="text-[10px] text-white/40">{p.skinId.toUpperCase()}</p>
                        </div>
                      </div>

                      <span className={`rounded-lg px-2.5 py-1 text-[10px] font-black uppercase ${
                        p.ready ? 'bg-[#73bf2e] text-black' : 'bg-white/10 text-white/50'
                      }`}>
                        {p.ready ? 'READY' : 'NOT READY'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-3 pt-2">
              <button
                onClick={() => {
                  retroAudio.playSelect();
                  onLeaveRoom();
                }}
                className="flex items-center justify-center gap-2 rounded-xl border-2 border-[#f25022] bg-[#f25022]/15 px-4 py-3 text-xs font-black text-[#f25022] hover:bg-[#f25022] hover:text-white transition-all cursor-pointer shadow-md"
              >
                <LogOut className="size-4" />
                <span>LEAVE ROOM</span>
              </button>

              {isHost ? (
                <button
                  onClick={() => {
                    retroAudio.playSelect();
                    onStartMatch();
                  }}
                  disabled={!allReady}
                  className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-[#73bf2e] py-3 text-sm font-black text-black disabled:opacity-40 cursor-pointer shadow-[0_4px_0_#497c1d] hover:bg-[#86d136] active:scale-95 transition-all"
                >
                  <Play className="size-4 fill-current" />
                  <span>START MATCH ({room.players.filter(p => p.ready).length}/{room.players.length} Ready)</span>
                </button>
              ) : (
                <button
                  onClick={() => {
                    retroAudio.playSelect();
                    onToggleReady();
                  }}
                  className={`flex-1 flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-black cursor-pointer shadow-md active:scale-95 transition-all ${
                    me?.ready
                      ? 'border-2 border-[#f25022] bg-[#f25022]/20 text-[#f25022] hover:bg-[#f25022] hover:text-white'
                      : 'bg-[#73bf2e] text-black shadow-[0_4px_0_#497c1d] hover:bg-[#86d136]'
                  }`}
                >
                  <Check className="size-4" />
                  <span>{me?.ready ? 'CANCEL READY' : 'READY UP!'}</span>
                </button>
              )}
            </div>
          </div>
        )}

      </div>
    </div>
  );
};
