import React, { useState, useEffect } from 'react';
import { MultiplayerRoomState } from '../types';
import { Trophy, Users, Play, RotateCcw, LogOut, Award, Shield } from 'lucide-react';
import { retroAudio } from '../game/audio';

interface MultiplayerHUDProps {
  room: MultiplayerRoomState;
  playerId: string | null;
  onRequestRematch: () => void;
  onLeaveRoom: () => void;
  onOpenLobby: () => void;
}

export const MultiplayerHUD: React.FC<MultiplayerHUDProps> = ({
  room,
  playerId,
  onRequestRematch,
  onLeaveRoom,
  onOpenLobby,
}) => {
  const [countdownNum, setCountdownNum] = useState<number>(3);

  useEffect(() => {
    if (room.phase !== 'COUNTDOWN' || !room.countdownEndsAt) return;
    const interval = setInterval(() => {
      const remaining = room.countdownEndsAt! - Date.now();
      const sec = Math.ceil(remaining / 1000);
      if (sec <= 0) {
        setCountdownNum(0);
        clearInterval(interval);
      } else {
        setCountdownNum(sec);
      }
    }, 100);
    return () => clearInterval(interval);
  }, [room.phase, room.countdownEndsAt]);

  const me = room.players.find(p => p.id === playerId);
  const isHost = room.hostId === playerId;

  // 1. COUNTDOWN OVERLAY
  if (room.phase === 'COUNTDOWN') {
    return (
      <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/80 backdrop-blur-md font-mono text-white select-none animate-in fade-in">
        <div className="text-center space-y-4">
          <p className="text-xs sm:text-sm font-bold uppercase tracking-[0.4em] text-[#f7d302]">
            ROOM {room.code} • {room.difficulty.toUpperCase()} • {room.biome.toUpperCase()}
          </p>
          <div className="text-7xl sm:text-9xl font-black italic tracking-tighter text-[#73bf2e] drop-shadow-[0_0_30px_rgba(115,191,46,0.85)] animate-pulse">
            {countdownNum > 0 ? countdownNum : 'GO!'}
          </div>
          <p className="text-xs sm:text-sm uppercase tracking-widest text-white/60">
            Get Ready, {room.players.length} Pilots Flapping!
          </p>
        </div>
      </div>
    );
  }

  // 2. PLAYING LIVE STANDINGS HUD & SPECTATOR BANNER
  if (room.phase === 'PLAYING') {
    const sortedPlayers = [...room.players].sort((a, b) => b.score - a.score);

    return (
      <>
        {/* Top Right Live Standings Strip */}
        <div className="absolute top-3 right-3 z-20 pointer-events-none flex flex-col items-end gap-1.5 font-mono text-white">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-white/20 bg-black/85 backdrop-blur-sm shadow-lg">
            <Users className="size-3.5 text-[#4ec0ca]" />
            <span className="text-[10px] font-black uppercase tracking-wider text-[#4ec0ca]">
              ROOM {room.code}
            </span>
          </div>

          <div className="flex flex-col gap-1 w-44 rounded-xl border border-white/15 bg-black/85 p-2 backdrop-blur-sm shadow-lg pointer-events-auto">
            <span className="text-[9px] font-bold uppercase tracking-wider text-white/50 px-1 border-b border-white/10 pb-1">
              Live Standings
            </span>
            <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
              {sortedPlayers.map((p, idx) => {
                const isMe = p.id === playerId;
                return (
                  <div 
                    key={p.id}
                    className={`flex items-center justify-between px-2 py-1 rounded text-[10px] font-bold ${
                      isMe ? 'bg-[#4ec0ca]/20 border border-[#4ec0ca]/50 text-white' : 'bg-white/5 text-white/80'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="text-[#f7d302] font-black">#{idx + 1}</span>
                      <span className="truncate max-w-[70px]">{p.name}</span>
                      {!p.alive && <span className="text-[8px] text-[#f25022]">💥</span>}
                    </div>
                    <span className="font-black text-[#f7d302]">{p.score}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Eliminated Spectating Banner */}
        {me && !me.alive && (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-2 rounded-2xl border-2 border-[#f25022] bg-black/95 px-6 py-3.5 font-mono text-white shadow-[0_0_30px_rgba(242,80,34,0.65)] backdrop-blur-md animate-in slide-in-from-bottom-4">
            <div className="flex items-center gap-2 text-[#f25022] font-black text-sm uppercase tracking-wider">
              <span>💥 ELIMINATED — SPECTATING LIVE</span>
            </div>
            <p className="text-[10px] text-white/60">
              Watching remaining pilots finish the run...
            </p>
            <button
              onClick={() => {
                retroAudio.playSelect();
                onLeaveRoom();
              }}
              className="mt-1 flex items-center gap-1.5 rounded-lg bg-[#f25022] px-4 py-1.5 text-xs font-black text-white hover:bg-[#ff7a54] cursor-pointer shadow-sm active:scale-95"
            >
              <LogOut className="size-3.5" />
              <span>LEAVE ROOM</span>
            </button>
          </div>
        )}
      </>
    );
  }

  // 3. FINISHED MATCH PODIUM MODAL
  if (room.phase === 'FINISHED') {
    const winner = room.standings.find(s => s.rank === 1);
    const isWinner = winner?.playerId === playerId;

    return (
      <div className="absolute inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md font-mono text-white select-none animate-in fade-in">
        <div className="relative w-full max-w-lg rounded-3xl border-3 border-[#f7d302] bg-[#121212] p-6 sm:p-8 shadow-[0_0_60px_rgba(247,211,2,0.4)] flex flex-col items-center text-center">
          
          <div className="flex size-16 items-center justify-center rounded-2xl border-3 border-[#f7d302] bg-[#f7d302]/20 text-[#f7d302] mb-4 shadow-[0_0_20px_rgba(247,211,2,0.5)]">
            <Trophy className="size-8" />
          </div>

          <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-[#f7d302] mb-1">
            {isWinner ? '🏆 VICTORY! YOU WON!' : `${winner?.name || 'PILOT'} WINS THE MATCH!`}
          </h2>
          <p className="text-xs uppercase tracking-widest text-white/50 mb-6">
            Multiplayer Match Final Standings
          </p>

          {/* Standings Podium List */}
          <div className="w-full space-y-2 mb-6 max-h-56 overflow-y-auto pr-1">
            {room.standings.map((s) => {
              const isMe = s.playerId === playerId;
              const isFirst = s.rank === 1;
              return (
                <div 
                  key={s.playerId}
                  className={`flex items-center justify-between p-3.5 rounded-2xl border-2 ${
                    isFirst 
                      ? 'border-[#f7d302] bg-[#f7d302]/15 text-[#f7d302]' 
                      : isMe 
                      ? 'border-[#4ec0ca] bg-[#4ec0ca]/10 text-white' 
                      : 'border-white/15 bg-white/5 text-white/80'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="flex size-7 items-center justify-center rounded-xl bg-black/60 font-black text-xs">
                      #{s.rank}
                    </span>
                    <div className="text-left">
                      <p className="text-sm font-black text-white">
                        {s.name} {isMe && '(YOU)'}
                      </p>
                      <p className="text-[10px] text-white/50 uppercase">{s.skinId}</p>
                    </div>
                  </div>

                  <div className="text-right">
                    <span className="text-base font-black font-mono text-[#f7d302]">{s.score} PTS</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Footer Actions */}
          <div className="flex items-center gap-3 w-full">
            <button
              onClick={() => {
                retroAudio.playSelect();
                onLeaveRoom();
              }}
              className="flex items-center justify-center gap-2 rounded-xl border-2 border-white/20 bg-white/5 px-4 py-3 text-xs font-black text-white/80 hover:border-white hover:text-white transition-all cursor-pointer shadow-md"
            >
              <LogOut className="size-4" />
              <span>LEAVE ROOM</span>
            </button>

            {isHost ? (
              <button
                onClick={() => {
                  retroAudio.playSelect();
                  onRequestRematch();
                }}
                className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-[#73bf2e] py-3 text-sm font-black text-black shadow-[0_4px_0_#497c1d] hover:bg-[#86d136] active:scale-95 transition-all cursor-pointer"
              >
                <RotateCcw className="size-4" />
                <span>REMATCH (RETURN TO LOBBY)</span>
              </button>
            ) : (
              <div className="flex-1 flex items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 py-3 text-xs font-bold text-white/60">
                <span>Waiting for host to start rematch...</span>
              </div>
            )}
          </div>

        </div>
      </div>
    );
  }

  return null;
};
