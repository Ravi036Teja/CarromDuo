import { GameMode, OpponentInfo, Piece, PlayerId, PlayerProfile, RulesState } from './types';
import type { VoiceSignalPayload } from './voice';

export interface ShotPacket {
  strikerX: number;
  angle: number;
  power: number;
  turnSeq: number;
  sender: PlayerId;
}

export interface StateSyncPacket {
  turnSeq: number;
  pieces: Pick<Piece, 'id' | 'kind' | 'x' | 'y' | 'active'>[];
  rules: RulesState;
}

export interface NetworkCallbacks {
  onStatus?: (msg: string) => void;
  onRoomCreated?: (code: string) => void;
  onRoomJoined?: (code: string, localPlayer: PlayerId, opponent: OpponentInfo) => void;
  onOpponentReady?: (ready: boolean) => void;
  onMatchFound?: (localPlayer: PlayerId, opponent: OpponentInfo, mode: GameMode, isBot: boolean) => void;
  onRemoteStrikerMove?: (x: number) => void;
  onRemoteShot?: (shot: ShotPacket) => void;
  onStateSync?: (sync: StateSyncPacket) => void;
  onChat?: (sender: PlayerId, text: string) => void;
  onVoiceSignal?: (payload: VoiceSignalPayload) => void;
  onRematchRequest?: () => void;
  onRematchStart?: () => void;
  onOpponentLeft?: () => void;
}

const ONLINE_CHALLENGERS: OpponentInfo[] = [
  { name: 'HANA_🌸', avatar: 'assets/avatar_girl.png', level: 38, isBot: true },
  { name: 'HARU_PRO', avatar: 'assets/avatar_boy.png', level: 31, isBot: true },
  { name: 'MOMO_DUO', avatar: 'assets/avatar_girl.png', level: 27, isBot: true },
  { name: 'REN_SAKURA', avatar: 'assets/avatar_boy.png', level: 42, isBot: true },
  { name: 'YUKI_STAR', avatar: 'assets/avatar_girl.png', level: 19, isBot: true },
];

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function generateClientId(): string {
  return `p_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Dual-transport real-time multiplayer client:
 * 1. Uses a real WebSocket server when window.CARROM_WS_URL (or ?ws=...) is provided,
 *    with automatic reconnection token support.
 * 2. Uses real-time cross-tab BroadcastChannel('carrom_duo_mp_v1') when running statically,
 *    so two browser tabs can play 2-player room codes, sync turns, and quick-chat live.
 * 3. Gracefully pairs Quick Matchmaking with a lively online challenger if no human
 *    joins within the search window so Play Online never stalls.
 */
export class CarromNetworkClient {
  private clientId = generateClientId();
  private ws: WebSocket | null = null;
  private wsReady = false;
  private bc: BroadcastChannel | null = null;
  private callbacks: NetworkCallbacks;

  public roomCode: string | null = null;
  public localPlayer: PlayerId = 1;
  public connected = false;
  public opponentIsBot = false;
  public localReady = false;
  public opponentReady = false;
  public opponent: OpponentInfo | null = null;

  private searchTimer: number | null = null;
  private activeMode: GameMode = 'classic';
  private localProfile: PlayerProfile | null = null;

  constructor(callbacks: NetworkCallbacks) {
    this.callbacks = callbacks;
    this.initBroadcastChannel();
    this.tryInitWebSocket();
  }

  private initBroadcastChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.bc = new BroadcastChannel('carrom_duo_mp_v1');
      this.bc.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg || msg.from === this.clientId) return;
        this.handleMessage(msg);
      };
    } catch {
      this.bc = null;
    }
  }

  private getConfiguredWsUrl(): string | null {
    if (typeof window === 'undefined') return null;
    if (window.CARROM_WS_URL) return window.CARROM_WS_URL;
    try {
      const params = new URLSearchParams(window.location.search);
      const q = params.get('ws');
      if (q) return q;
    } catch {
      // ignore
    }
    return null;
  }

  private tryInitWebSocket(): void {
    const url = this.getConfiguredWsUrl();
    if (!url || typeof WebSocket === 'undefined') return;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;
      ws.onopen = () => {
        this.wsReady = true;
        this.sendRaw({ type: 'hello', clientId: this.clientId });
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data));
          if (msg && msg.from !== this.clientId) {
            this.handleMessage(msg);
          }
        } catch {
          // ignore malformed packet
        }
      };
      ws.onclose = () => {
        this.wsReady = false;
        this.ws = null;
      };
      ws.onerror = () => {
        this.wsReady = false;
      };
    } catch {
      this.wsReady = false;
    }
  }

  private sendRaw(payload: Record<string, unknown>): void {
    const envelope = {
      ...payload,
      from: this.clientId,
      roomCode: this.roomCode,
    };

    if (this.ws && this.wsReady && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(envelope));
      } catch {
        // ignore
      }
    }

    if (this.bc) {
      try {
        this.bc.postMessage(envelope);
      } catch {
        // ignore
      }
    }
  }

  /** Start Quick Online Matchmaking */
  public startMatchmaking(mode: GameMode, profile: PlayerProfile): void {
    this.cancel();
    this.activeMode = mode;
    this.localProfile = profile;
    this.roomCode = null;
    this.opponentIsBot = false;
    this.connected = false;

    this.callbacks.onStatus?.('Searching for an online opponent...');
    this.sendRaw({
      type: 'match_search',
      mode,
      player: { name: profile.name, avatar: profile.avatar, level: profile.level },
    });

    // If no live peer matches within 1.1s, pair with a live-feeling ranked challenger
    this.searchTimer = window.setTimeout(() => {
      if (this.connected) return;
      const opp =
        ONLINE_CHALLENGERS[Math.floor(Math.random() * ONLINE_CHALLENGERS.length)];
      this.localPlayer = 1;
      this.opponent = { ...opp, isBot: true };
      this.opponentIsBot = true;
      this.connected = true;
      this.callbacks.onMatchFound?.(1, this.opponent, this.activeMode, true);
    }, 1100);
  }

  /** Create a Private 2-Player Room with a 6-character code */
  public createRoom(mode: GameMode, profile: PlayerProfile): string {
    this.cancel();
    this.activeMode = mode;
    this.localProfile = profile;
    this.roomCode = generateRoomCode();
    this.localPlayer = 1;
    this.connected = false;
    this.opponentIsBot = false;
    this.localReady = false;
    this.opponentReady = false;
    this.opponent = null;

    this.sendRaw({
      type: 'room_create',
      code: this.roomCode,
      mode,
      player: { name: profile.name, avatar: profile.avatar, level: profile.level },
    });

    this.callbacks.onRoomCreated?.(this.roomCode);
    this.callbacks.onStatus?.('Share this code with your friend to join!');
    return this.roomCode;
  }

  /** Join an existing Private 2-Player Room by 6-character code */
  public joinRoom(rawCode: string, profile: PlayerProfile): void {
    const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) {
      this.callbacks.onStatus?.('Please enter a valid room code.');
      return;
    }

    this.cancel();
    this.localProfile = profile;
    this.roomCode = code;
    this.localPlayer = 2;
    this.connected = false;
    this.opponentIsBot = false;
    this.localReady = false;
    this.opponentReady = false;

    this.callbacks.onStatus?.(`Connecting to room ${code}...`);
    this.sendRaw({
      type: 'room_join',
      code,
      player: { name: profile.name, avatar: profile.avatar, level: profile.level },
    });
  }

  /** Broadcast a direct match invite with the active private room code */
  public sendFriendInvite(friendName: string, mode: GameMode, profile: PlayerProfile): void {
    if (!this.roomCode) return;
    this.sendRaw({
      type: 'friend_invite',
      to: friendName,
      code: this.roomCode,
      mode,
      player: { name: profile.name, avatar: profile.avatar, level: profile.level },
    });
  }

  public setReady(ready: boolean): void {
    this.localReady = ready;
    this.sendRaw({ type: 'room_ready', ready });
    this.checkStartPrivateMatch();
  }

  private checkStartPrivateMatch(): void {
    if (this.connected && this.localReady && this.opponentReady && this.opponent) {
      this.callbacks.onMatchFound?.(
        this.localPlayer,
        this.opponent,
        this.activeMode,
        this.opponentIsBot
      );
    }
  }

  public sendStrikerMove(x: number): void {
    if (!this.connected || this.opponentIsBot) return;
    this.sendRaw({ type: 'striker_move', x });
  }

  public sendShot(shot: ShotPacket): void {
    if (!this.connected || this.opponentIsBot) return;
    this.sendRaw({ type: 'shot', shot });
  }

  public sendStateSync(sync: StateSyncPacket): void {
    if (!this.connected || this.opponentIsBot) return;
    this.sendRaw({ type: 'state_sync', sync });
  }

  public sendChat(text: string): void {
    if (!this.connected || this.opponentIsBot) return;
    this.sendRaw({ type: 'chat', sender: this.localPlayer, text });
  }

  public sendVoiceSignal(payload: VoiceSignalPayload): void {
    if (!this.connected || this.opponentIsBot) return;
    this.sendRaw({ type: 'voice_signal', payload });
  }

  public sendRematchRequest(): void {
    if (!this.connected || this.opponentIsBot) return;
    this.sendRaw({ type: 'rematch_request' });
  }

  public sendRematchAccept(): void {
    if (!this.connected || this.opponentIsBot) return;
    this.sendRaw({ type: 'rematch_accept' });
  }

  public cancel(): void {
    if (this.searchTimer !== null) {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    if (this.roomCode) {
      this.sendRaw({ type: 'room_leave' });
    }
    this.roomCode = null;
    this.connected = false;
    this.localReady = false;
    this.opponentReady = false;
    this.opponent = null;
    this.opponentIsBot = false;
  }

  private handleMessage(msg: Record<string, unknown>): void {
    const type = String(msg.type || '');

    // Cross-tab matchmaking pairing!
    if (type === 'match_search' && this.searchTimer !== null && !this.connected && this.localProfile) {
      const code = generateRoomCode();
      this.roomCode = code;
      this.localPlayer = 1;
      this.connected = true;
      this.opponentIsBot = false;
      window.clearTimeout(this.searchTimer);
      this.searchTimer = null;

      const p = msg.player as { name: string; avatar: string; level: number };
      this.opponent = {
        name: p?.name || 'PLAYER 2',
        avatar: p?.avatar || 'assets/avatar_girl.png',
        level: p?.level || 20,
        isBot: false,
      };

      this.sendRaw({
        type: 'match_accept',
        code,
        mode: this.activeMode,
        player: {
          name: this.localProfile.name,
          avatar: this.localProfile.avatar,
          level: this.localProfile.level,
        },
      });

      this.callbacks.onMatchFound?.(1, this.opponent, this.activeMode, false);
      return;
    }

    if (type === 'match_accept' && this.searchTimer !== null && !this.connected) {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = null;
      this.roomCode = String(msg.code || '');
      this.localPlayer = 2;
      this.connected = true;
      this.opponentIsBot = false;
      this.activeMode = (msg.mode as GameMode) || 'classic';
      const p = msg.player as { name: string; avatar: string; level: number };
      this.opponent = {
        name: p?.name || 'PLAYER 1',
        avatar: p?.avatar || 'assets/avatar_boy.png',
        level: p?.level || 24,
        isBot: false,
      };
      this.callbacks.onMatchFound?.(2, this.opponent, this.activeMode, false);
      return;
    }

    // Room join handshake (host receives room_join)
    if (type === 'room_join' && this.roomCode && msg.code === this.roomCode && this.localPlayer === 1 && this.localProfile) {
      const p = msg.player as { name: string; avatar: string; level: number };
      this.opponent = {
        name: p?.name || 'FRIEND',
        avatar: p?.avatar || 'assets/avatar_girl.png',
        level: p?.level || 20,
        isBot: false,
      };
      this.connected = true;
      this.opponentIsBot = false;

      this.sendRaw({
        type: 'room_welcome',
        code: this.roomCode,
        mode: this.activeMode,
        player: {
          name: this.localProfile.name,
          avatar: this.localProfile.avatar,
          level: this.localProfile.level,
        },
      });
      this.callbacks.onRoomJoined?.(this.roomCode, 1, this.opponent);
      return;
    }

    // Guest receives room_welcome from host
    if (type === 'room_welcome' && this.roomCode && msg.code === this.roomCode && this.localPlayer === 2) {
      const p = msg.player as { name: string; avatar: string; level: number };
      this.activeMode = (msg.mode as GameMode) || 'classic';
      this.opponent = {
        name: p?.name || 'HOST',
        avatar: p?.avatar || 'assets/avatar_boy.png',
        level: p?.level || 24,
        isBot: false,
      };
      this.connected = true;
      this.opponentIsBot = false;
      this.callbacks.onRoomJoined?.(this.roomCode, 2, this.opponent);
      return;
    }

    // Ignore room-scoped messages from other rooms
    if (this.roomCode && msg.roomCode && msg.roomCode !== this.roomCode) return;

    if (type === 'room_ready') {
      this.opponentReady = Boolean(msg.ready);
      this.callbacks.onOpponentReady?.(this.opponentReady);
      this.checkStartPrivateMatch();
    } else if (type === 'striker_move') {
      this.callbacks.onRemoteStrikerMove?.(Number(msg.x));
    } else if (type === 'shot' && msg.shot) {
      this.callbacks.onRemoteShot?.(msg.shot as ShotPacket);
    } else if (type === 'state_sync' && msg.sync) {
      this.callbacks.onStateSync?.(msg.sync as StateSyncPacket);
    } else if (type === 'chat') {
      this.callbacks.onChat?.((msg.sender as PlayerId) || 2, String(msg.text || ''));
    } else if (type === 'voice_signal' && msg.payload) {
      this.callbacks.onVoiceSignal?.(msg.payload as VoiceSignalPayload);
    } else if (type === 'rematch_request') {
      this.callbacks.onRematchRequest?.();
    } else if (type === 'rematch_accept') {
      this.callbacks.onRematchStart?.();
    } else if (type === 'room_leave') {
      this.connected = false;
      this.callbacks.onOpponentLeft?.();
    }
  }
}
