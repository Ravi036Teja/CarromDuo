import {
  FriendEntry,
  FriendRequest,
  GameMode,
  MatchInvite,
  OpponentInfo,
  Piece,
  PlayerId,
  PlayerProfile,
  RulesState,
} from './types';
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

export interface UserSearchResult {
  id: string;
  tag: string;
  name: string;
  avatar: string;
  level: number;
  trophies: number;
  status: 'online' | 'in-match' | 'offline';
  statusDetail?: string;
  alreadyFriend?: boolean;
  requestPending?: boolean;
}

export interface NetworkCallbacks {
  onStatus?: (msg: string) => void;
  onConnectionChange?: (mode: 'server' | 'connecting' | 'local-tab') => void;
  onRoomCreated?: (code: string) => void;
  onRoomJoined?: (code: string, localPlayer: PlayerId, opponent: OpponentInfo) => void;
  onRoomError?: (msg: string) => void;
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
  // Real-time social callbacks
  onSocialSync?: (friends: FriendEntry[], requests: FriendRequest[]) => void;
  onPresenceUpdate?: (friend: FriendEntry) => void;
  onSearchResults?: (query: string, users: UserSearchResult[]) => void;
  onFriendRequestReceived?: (req: FriendRequest) => void;
  onFriendRequestSent?: (targetName: string, autoAccepted?: boolean) => void;
  onFriendRequestAccepted?: (friend: FriendEntry) => void;
  onFriendError?: (msg: string) => void;
  onFriendInviteReceived?: (invite: MatchInvite) => void;
}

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
 * Production dual-transport real-time multiplayer & social client:
 * 1. Connects to a live WebSocket server (via window.CARROM_WS_URL, ?ws=..., or saved Settings URL)
 *    with automatic reconnect, heartbeat keepalive, and message queuing during handshake.
 * 2. Also relays over BroadcastChannel('carrom_duo_mp_v2') for same-browser multi-tab testing
 *    so two real tabs can search each other, send friend requests, invite, join rooms, and play live.
 * 3. NEVER fabricates fake friends or fake friend requests.
 */
export class CarromNetworkClient {
  private clientId = generateClientId();
  private ws: WebSocket | null = null;
  private wsReady = false;
  private wsUrl: string | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private pingInterval: number | null = null;
  private outgoingQueue: Record<string, unknown>[] = [];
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
  private joinTimeoutTimer: number | null = null;
  private activeMode: GameMode = 'classic';
  private localProfile: PlayerProfile | null = null;
  private localPresenceStatus: 'online' | 'in-match' = 'online';

  // Local-tab peer registry (real browser tabs only, never bots)
  private tabPeers = new Map<string, UserSearchResult>();

  constructor(callbacks: NetworkCallbacks) {
    this.callbacks = callbacks;
    this.initBroadcastChannel();
    const configured = this.getConfiguredWsUrl();
    if (configured) {
      this.connectWebSocket(configured);
    } else {
      this.callbacks.onConnectionChange?.('local-tab');
    }
  }

  public getConnectionMode(): 'server' | 'connecting' | 'local-tab' {
    if (this.wsReady && this.ws && this.ws.readyState === WebSocket.OPEN) return 'server';
    if (this.wsUrl && this.ws && this.ws.readyState === WebSocket.CONNECTING) return 'connecting';
    return 'local-tab';
  }

  public getActiveServerUrl(): string {
    return this.wsUrl || '';
  }

  public setCustomServerUrl(rawUrl: string): void {
    const clean = rawUrl.trim();
    if (!clean) {
      this.disconnectWebSocket();
      this.wsUrl = null;
      this.callbacks.onConnectionChange?.('local-tab');
      return;
    }
    this.connectWebSocket(clean);
  }

  private initBroadcastChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.bc = new BroadcastChannel('carrom_duo_mp_v2');
      this.bc.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg || msg.from === this.clientId) return;
        this.handleMessage(msg, 'bc');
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

  private disconnectWebSocket(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingInterval !== null) {
      window.clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.wsReady = false;
  }

  private connectWebSocket(url: string): void {
    if (typeof WebSocket === 'undefined') return;
    this.disconnectWebSocket();
    this.wsUrl = url;
    this.callbacks.onConnectionChange?.('connecting');

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.wsReady = true;
        this.reconnectAttempts = 0;
        this.callbacks.onConnectionChange?.('server');
        this.sendRaw({ type: 'hello', clientId: this.clientId });
        if (this.localProfile) {
          this.registerProfile(this.localProfile, this.localPresenceStatus);
        }
        // Flush any queued messages sent while connecting
        const queued = this.outgoingQueue.splice(0);
        for (const msg of queued) {
          this.sendRaw(msg);
        }
        if (this.pingInterval !== null) window.clearInterval(this.pingInterval);
        this.pingInterval = window.setInterval(() => {
          if (this.ws && this.wsReady && this.ws.readyState === WebSocket.OPEN) {
            this.sendRaw({ type: 'ping' });
          }
        }, 25000);
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data));
          if (msg && msg.from !== this.clientId) {
            this.handleMessage(msg, 'ws');
          }
        } catch {
          // ignore malformed packet
        }
      };

      ws.onclose = () => {
        this.wsReady = false;
        this.ws = null;
        if (this.pingInterval !== null) {
          window.clearInterval(this.pingInterval);
          this.pingInterval = null;
        }
        this.callbacks.onConnectionChange?.('local-tab');
        if (this.wsUrl) {
          const delay = Math.min(12000, 1500 * Math.pow(1.6, this.reconnectAttempts));
          this.reconnectAttempts++;
          this.reconnectTimer = window.setTimeout(() => {
            if (this.wsUrl) this.connectWebSocket(this.wsUrl);
          }, delay);
        }
      };

      ws.onerror = () => {
        this.wsReady = false;
      };
    } catch {
      this.wsReady = false;
      this.callbacks.onConnectionChange?.('local-tab');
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
    } else if (this.wsUrl && this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      if (this.outgoingQueue.length < 32 && payload.type !== 'ping') {
        this.outgoingQueue.push(payload);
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

  /** Register this device's unique real account with the server & local tabs */
  public registerProfile(profile: PlayerProfile, status: 'online' | 'in-match' = 'online'): void {
    this.localProfile = profile;
    this.localPresenceStatus = status;
    this.sendRaw({
      type: 'register',
      status,
      profile: {
        id: profile.id,
        tag: profile.tag,
        name: profile.name,
        avatar: profile.avatar,
        level: profile.level,
        trophies: profile.trophies,
      },
    });
  }

  /** Update real-time presence status ('online' | 'in-match') */
  public updatePresence(status: 'online' | 'in-match', profile?: PlayerProfile): void {
    this.localPresenceStatus = status;
    if (profile) this.localProfile = profile;
    const p = this.localProfile;
    this.sendRaw({
      type: 'presence_update',
      status,
      profile: p
        ? {
            id: p.id,
            tag: p.tag,
            name: p.name,
            avatar: p.avatar,
            level: p.level,
            trophies: p.trophies,
          }
        : undefined,
    });
  }

  /** Search real registered users on server / active tabs */
  public searchUsers(query: string): void {
    const clean = query.trim().toUpperCase();
    if (clean.length < 2) {
      this.callbacks.onSearchResults?.(clean, []);
      return;
    }

    if (this.wsReady) {
      this.sendRaw({ type: 'search_users', query: clean });
      return;
    }

    // BroadcastChannel discovery fallback for real open tabs
    const matches: UserSearchResult[] = [];
    for (const peer of this.tabPeers.values()) {
      if (this.localProfile && peer.id === this.localProfile.id) continue;
      const fullTag = `${peer.name}#${peer.tag}`.toUpperCase();
      if (
        peer.name.toUpperCase().includes(clean) ||
        fullTag.includes(clean) ||
        peer.tag === clean.replace(/^#/, '')
      ) {
        matches.push(peer);
      }
    }
    this.callbacks.onSearchResults?.(clean, matches);
  }

  /** Send a real friend request to another real user */
  public sendFriendRequest(target: { targetId?: string; targetQuery?: string; note?: string }): void {
    if (!this.localProfile) return;
    if (this.wsReady) {
      this.sendRaw({
        type: 'friend_request',
        targetId: target.targetId,
        targetQuery: target.targetQuery,
        note: target.note || "Let's play Carrom Duo!",
      });
      return;
    }

    // Same-browser real tab delivery via BroadcastChannel
    const q = (target.targetQuery || '').trim().toUpperCase();
    const peer = target.targetId
      ? this.tabPeers.get(target.targetId)
      : Array.from(this.tabPeers.values()).find(
          (u) => `${u.name}#${u.tag}`.toUpperCase() === q || u.name.toUpperCase() === q
        );

    if (!peer) {
      this.callbacks.onFriendError?.(
        'Player not found online. Connect both devices to the live Multiplayer Server (Settings) or open another tab.'
      );
      return;
    }

    const req: FriendRequest = {
      id: `req_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      fromId: this.localProfile.id,
      tag: this.localProfile.tag,
      name: this.localProfile.name,
      avatar: this.localProfile.avatar,
      level: this.localProfile.level,
      trophies: this.localProfile.trophies,
      note: target.note || "Let's play Carrom Duo!",
      createdAt: Date.now(),
    };
    this.sendRaw({ type: 'bc_friend_request', targetId: peer.id, request: req });
    this.callbacks.onFriendRequestSent?.(peer.name, false);
  }

  public acceptFriendRequest(req: FriendRequest): void {
    if (!this.localProfile) return;
    if (this.wsReady) {
      this.sendRaw({ type: 'friend_accept', requestId: req.id, fromId: req.fromId });
      return;
    }
    this.sendRaw({
      type: 'bc_friend_accept',
      targetId: req.fromId,
      friend: {
        id: this.localProfile.id,
        tag: this.localProfile.tag,
        name: this.localProfile.name,
        avatar: this.localProfile.avatar,
        level: this.localProfile.level,
        trophies: this.localProfile.trophies,
        status: 'online',
        statusDetail: 'Online Now',
      },
    });
  }

  public declineFriendRequest(req: FriendRequest): void {
    if (this.wsReady) {
      this.sendRaw({ type: 'friend_decline', requestId: req.id, fromId: req.fromId });
    }
  }

  public removeFriend(friendId: string): void {
    if (this.wsReady) {
      this.sendRaw({ type: 'friend_remove', friendId });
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

    this.callbacks.onStatus?.(
      this.wsReady
        ? 'Searching live server for an online opponent...'
        : 'Searching for an online opponent...'
    );
    this.sendRaw({
      type: 'match_search',
      mode,
      player: { id: profile.id, name: profile.name, avatar: profile.avatar, level: profile.level },
    });

    // If no real human joins within the wait window, offer an AI opponent clearly labeled as a Bot
    const waitMs = this.wsReady ? 4500 : 650;
    this.searchTimer = window.setTimeout(() => {
      if (this.connected) return;
      this.localPlayer = 1;
      this.opponent = {
        name: 'SAKURA BOT',
        avatar: 'assets/avatar_bot.png',
        level: Math.max(1, profile.level),
        isBot: true,
      };
      this.opponentIsBot = true;
      this.connected = true;
      this.callbacks.onMatchFound?.(1, this.opponent, this.activeMode, true);
    }, waitMs);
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
      player: { id: profile.id, name: profile.name, avatar: profile.avatar, level: profile.level },
    });

    this.callbacks.onRoomCreated?.(this.roomCode);
    this.callbacks.onStatus?.(
      this.wsReady
        ? `Room ${this.roomCode} live on server! Share this code with your friend.`
        : `Room ${this.roomCode} ready! Connect both devices to the same server (or open another tab) to join.`
    );
    return this.roomCode;
  }

  /** Join an existing Private 2-Player Room by 6-character code */
  public joinRoom(rawCode: string, profile: PlayerProfile): void {
    const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) {
      const msg = 'Please enter a valid 6-character room code.';
      this.callbacks.onStatus?.(msg);
      this.callbacks.onRoomError?.(msg);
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
      player: { id: profile.id, name: profile.name, avatar: profile.avatar, level: profile.level },
    });

    // Timeout if host/server does not respond
    this.joinTimeoutTimer = window.setTimeout(() => {
      if (!this.connected && this.roomCode === code) {
        const msg = this.wsReady
          ? `Could not join room ${code}. Make sure the room is still open.`
          : `Room ${code} not found. For cross-device play, connect both devices to the Multiplayer Server in Settings.`;
        this.roomCode = null;
        this.callbacks.onStatus?.(msg);
        this.callbacks.onRoomError?.(msg);
      }
    }, 6000);
  }

  /** Send a real-time match invite with the active private room code to a real friend */
  public sendFriendInvite(friendId: string, mode: GameMode, profile: PlayerProfile): void {
    if (!this.roomCode) return;
    this.sendRaw({
      type: 'friend_invite',
      targetId: friendId,
      code: this.roomCode,
      mode,
      player: { id: profile.id, name: profile.name, avatar: profile.avatar, level: profile.level },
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
    if (this.joinTimeoutTimer !== null) {
      window.clearTimeout(this.joinTimeoutTimer);
      this.joinTimeoutTimer = null;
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

  private handleMessage(msg: Record<string, unknown>, transport: 'ws' | 'bc'): void {
    const type = String(msg.type || '');

    // Ignore duplicate BroadcastChannel messages if already connected to live server
    if (transport === 'bc' && this.wsReady) return;

    // ===== SOCIAL & PRESENCE MESSAGES =====
    if (type === 'social_sync') {
      const friends = Array.isArray(msg.friends) ? (msg.friends as FriendEntry[]) : [];
      const requests = Array.isArray(msg.friendRequests) ? (msg.friendRequests as FriendRequest[]) : [];
      this.callbacks.onSocialSync?.(friends, requests);
      return;
    }

    if (type === 'presence_update' && msg.friend) {
      this.callbacks.onPresenceUpdate?.(msg.friend as FriendEntry);
      return;
    }

    if (type === 'search_results') {
      this.callbacks.onSearchResults?.(
        String(msg.query || ''),
        Array.isArray(msg.users) ? (msg.users as UserSearchResult[]) : []
      );
      return;
    }

    if (type === 'friend_request_received' && msg.request) {
      this.callbacks.onFriendRequestReceived?.(msg.request as FriendRequest);
      return;
    }

    if (type === 'friend_request_sent') {
      this.callbacks.onFriendRequestSent?.(String(msg.targetName || 'Player'), Boolean(msg.autoAccepted));
      return;
    }

    if (type === 'friend_request_accepted' && msg.friend) {
      this.callbacks.onFriendRequestAccepted?.(msg.friend as FriendEntry);
      return;
    }

    if (type === 'friend_error') {
      this.callbacks.onFriendError?.(String(msg.message || 'Unable to complete friend action.'));
      return;
    }

    if (type === 'friend_invite_received' && msg.invite) {
      this.callbacks.onFriendInviteReceived?.(msg.invite as MatchInvite);
      return;
    }

    // Same-browser BroadcastChannel real-tab social discovery & notifications
    if (transport === 'bc') {
      if (type === 'register' && msg.profile) {
        const p = msg.profile as { id: string; tag: string; name: string; avatar: string; level: number; trophies: number };
        if (p.id && (!this.localProfile || p.id !== this.localProfile.id)) {
          this.tabPeers.set(p.id, {
            id: p.id,
            tag: p.tag,
            name: p.name,
            avatar: p.avatar,
            level: p.level,
            trophies: p.trophies,
            status: msg.status === 'in-match' ? 'in-match' : 'online',
            statusDetail: msg.status === 'in-match' ? 'In a Match' : 'Online Now',
          });
          // Reply with our presence so the other tab knows about us too
          if (this.localProfile) {
            this.bc?.postMessage({
              type: 'bc_peer_ack',
              from: this.clientId,
              status: this.localPresenceStatus,
              profile: {
                id: this.localProfile.id,
                tag: this.localProfile.tag,
                name: this.localProfile.name,
                avatar: this.localProfile.avatar,
                level: this.localProfile.level,
                trophies: this.localProfile.trophies,
              },
            });
          }
          this.callbacks.onPresenceUpdate?.(this.tabPeers.get(p.id)!);
        }
        return;
      }

      if (type === 'bc_peer_ack' && msg.profile) {
        const p = msg.profile as { id: string; tag: string; name: string; avatar: string; level: number; trophies: number };
        if (p.id && (!this.localProfile || p.id !== this.localProfile.id)) {
          const entry: UserSearchResult = {
            id: p.id,
            tag: p.tag,
            name: p.name,
            avatar: p.avatar,
            level: p.level,
            trophies: p.trophies,
            status: msg.status === 'in-match' ? 'in-match' : 'online',
            statusDetail: msg.status === 'in-match' ? 'In a Match' : 'Online Now',
          };
          this.tabPeers.set(p.id, entry);
          this.callbacks.onPresenceUpdate?.(entry);
        }
        return;
      }

      if (type === 'bc_friend_request' && this.localProfile && msg.targetId === this.localProfile.id && msg.request) {
        this.callbacks.onFriendRequestReceived?.(msg.request as FriendRequest);
        return;
      }

      if (type === 'bc_friend_accept' && this.localProfile && msg.targetId === this.localProfile.id && msg.friend) {
        this.callbacks.onFriendRequestAccepted?.(msg.friend as FriendEntry);
        return;
      }

      if (type === 'friend_invite' && this.localProfile && msg.targetId === this.localProfile.id && msg.player) {
        const p = msg.player as { id: string; name: string; avatar: string; level: number };
        this.callbacks.onFriendInviteReceived?.({
          id: `inv_${Date.now()}`,
          fromId: p.id,
          fromName: p.name,
          fromAvatar: p.avatar,
          fromLevel: p.level,
          roomCode: String(msg.code || ''),
          mode: (msg.mode as GameMode) || 'classic',
          ts: Date.now(),
        });
        return;
      }
    }

    // ===== ROOM & MATCHMAKING MESSAGES =====
    if (type === 'room_created' && msg.code) {
      this.roomCode = String(msg.code);
      this.callbacks.onRoomCreated?.(this.roomCode);
      return;
    }

    if (type === 'room_error') {
      if (this.joinTimeoutTimer !== null) {
        window.clearTimeout(this.joinTimeoutTimer);
        this.joinTimeoutTimer = null;
      }
      this.roomCode = null;
      this.connected = false;
      const errMsg = String(msg.message || 'Could not join room.');
      this.callbacks.onStatus?.(errMsg);
      this.callbacks.onRoomError?.(errMsg);
      return;
    }

    // Server-matched 1v1
    if (type === 'match_found' && this.searchTimer !== null && !this.connected) {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = null;
      this.roomCode = String(msg.code || '');
      this.localPlayer = msg.localPlayer === 2 ? 2 : 1;
      this.connected = true;
      this.opponentIsBot = false;
      this.activeMode = (msg.mode as GameMode) || 'classic';
      const p = msg.player as { id?: string; name: string; avatar: string; level: number };
      this.opponent = {
        id: p?.id,
        name: p?.name || 'PLAYER',
        avatar: p?.avatar || 'assets/avatar_girl.png',
        level: p?.level || 1,
        isBot: false,
      };
      this.callbacks.onMatchFound?.(this.localPlayer, this.opponent, this.activeMode, false);
      return;
    }

    // Cross-tab matchmaking pairing
    if (type === 'match_search' && this.searchTimer !== null && !this.connected && this.localProfile) {
      const code = generateRoomCode();
      this.roomCode = code;
      this.localPlayer = 1;
      this.connected = true;
      this.opponentIsBot = false;
      window.clearTimeout(this.searchTimer);
      this.searchTimer = null;

      const p = msg.player as { id?: string; name: string; avatar: string; level: number };
      this.opponent = {
        id: p?.id,
        name: p?.name || 'PLAYER 2',
        avatar: p?.avatar || 'assets/avatar_girl.png',
        level: p?.level || 1,
        isBot: false,
      };

      this.sendRaw({
        type: 'match_accept',
        code,
        mode: this.activeMode,
        player: {
          id: this.localProfile.id,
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
      const p = msg.player as { id?: string; name: string; avatar: string; level: number };
      this.opponent = {
        id: p?.id,
        name: p?.name || 'PLAYER 1',
        avatar: p?.avatar || 'assets/avatar_boy.png',
        level: p?.level || 1,
        isBot: false,
      };
      this.callbacks.onMatchFound?.(2, this.opponent, this.activeMode, false);
      return;
    }

    // Room join handshake (host receives room_join)
    if (type === 'room_join' && this.roomCode && msg.code === this.roomCode && this.localPlayer === 1 && this.localProfile) {
      const p = msg.player as { id?: string; name: string; avatar: string; level: number };
      this.opponent = {
        id: p?.id,
        name: p?.name || 'FRIEND',
        avatar: p?.avatar || 'assets/avatar_girl.png',
        level: p?.level || 1,
        isBot: false,
      };
      this.connected = true;
      this.opponentIsBot = false;

      if (transport === 'bc') {
        this.sendRaw({
          type: 'room_welcome',
          code: this.roomCode,
          mode: this.activeMode,
          player: {
            id: this.localProfile.id,
            name: this.localProfile.name,
            avatar: this.localProfile.avatar,
            level: this.localProfile.level,
          },
        });
      }
      this.callbacks.onRoomJoined?.(this.roomCode, 1, this.opponent);
      return;
    }

    // Guest receives room_welcome from host/server
    if (type === 'room_welcome' && this.roomCode && msg.code === this.roomCode && this.localPlayer === 2) {
      if (this.joinTimeoutTimer !== null) {
        window.clearTimeout(this.joinTimeoutTimer);
        this.joinTimeoutTimer = null;
      }
      const p = msg.player as { id?: string; name: string; avatar: string; level: number };
      this.activeMode = (msg.mode as GameMode) || 'classic';
      this.opponent = {
        id: p?.id,
        name: p?.name || 'HOST',
        avatar: p?.avatar || 'assets/avatar_boy.png',
        level: p?.level || 1,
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
