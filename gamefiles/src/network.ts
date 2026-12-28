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
import { MqttRelayClient } from './mqtt';
import type { VoiceSignalPayload } from './voice';

export type ConnectionMode = 'server' | 'cloud' | 'connecting' | 'local-tab';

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
  onConnectionChange?: (mode: ConnectionMode) => void;
  onRoomCreated?: (code: string) => void;
  onRoomJoined?: (code: string, localPlayer: PlayerId, opponent: OpponentInfo) => void;
  onRoomError?: (msg: string) => void;
  onOpponentReady?: (ready: boolean) => void;
  onPrivateMatchStart?: (localPlayer: PlayerId, opponent: OpponentInfo, mode: GameMode) => void;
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

interface CloudPeerRecord extends UserSearchResult {
  lastSeen: number;
}

const MQTT_PREFIX = 'carromduo/v1';
const PRESENCE_STALE_MS = 90_000;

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
 * Production multi-transport real-time multiplayer & social client:
 * 1. Custom WebSocket Server (via window.CARROM_WS_URL, ?ws=..., or saved Settings URL)
 *    for self-hosted Node.js servers (`server/ws-server.mjs`).
 * 2. Automatic Zero-Config Cloud Relay (MQTT 3.1.1 over WSS with public broker failover)
 *    so static deployments like Vercel work cross-device out of the box for private rooms,
 *    user discovery, friend requests, live presence, matchmaking, and WebRTC voice signaling.
 * 3. BroadcastChannel('carrom_duo_mp_v2') fallback for instant same-browser multi-tab play.
 * 4. NEVER fabricates fake friends or fake friend requests.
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

  // Automatic zero-config Cloud Relay (MQTT over WSS)
  private mqtt: MqttRelayClient;
  private cloudReady = false;
  private presenceHeartbeat: number | null = null;
  private presenceSweep: number | null = null;
  private subscribedAccountId: string | null = null;
  private subscribedRoomCode: string | null = null;
  private subscribedMatchMode: GameMode | null = null;
  private cloudPeers = new Map<string, CloudPeerRecord>();

  public roomCode: string | null = null;
  public localPlayer: PlayerId = 1;
  public connected = false;
  public opponentIsBot = false;
  public localReady = false;
  public opponentReady = false;
  public opponent: OpponentInfo | null = null;
  private privateMatchStarted = false;

  private searchTimer: number | null = null;
  private joinTimeoutTimer: number | null = null;
  private joinRetryTimers: number[] = [];
  private activeMode: GameMode = 'classic';
  private localProfile: PlayerProfile | null = null;
  private localPresenceStatus: 'online' | 'in-match' = 'online';

  // Local-tab peer registry (real browser tabs only, never bots)
  private tabPeers = new Map<string, UserSearchResult>();

  constructor(callbacks: NetworkCallbacks) {
    this.callbacks = callbacks;
    this.initBroadcastChannel();

    this.mqtt = new MqttRelayClient({
      onConnect: () => this.onCloudOpen(),
      onDisconnect: () => this.onCloudDisconnect(),
      onMessage: (topic, payload) => this.handleMqttMessage(topic, payload),
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => this.publishOfflinePresence());
      window.addEventListener('beforeunload', () => this.publishOfflinePresence());
      window.addEventListener('online', () => {
        if (!this.wsUrl && !this.cloudReady) {
          this.startCloudRelay();
        }
      });
    }

    const configured = this.getConfiguredWsUrl();
    if (configured) {
      this.connectWebSocket(configured);
    } else {
      this.startCloudRelay();
    }
  }

  public getConnectionMode(): ConnectionMode {
    if (this.wsReady && this.ws && this.ws.readyState === WebSocket.OPEN) return 'server';
    if (this.wsUrl && this.ws && this.ws.readyState === WebSocket.CONNECTING) return 'connecting';
    if (!this.wsUrl && this.cloudReady && this.mqtt.isConnected()) return 'cloud';
    if (!this.wsUrl && this.mqtt.isConnecting()) return 'connecting';
    return 'local-tab';
  }

  public isOnlineCrossDevice(): boolean {
    return this.wsReady || this.cloudReady;
  }

  public getActiveServerUrl(): string {
    return this.wsUrl || '';
  }

  public setCustomServerUrl(rawUrl: string): void {
    const clean = rawUrl.trim();
    if (!clean) {
      this.disconnectWebSocket();
      this.wsUrl = null;
      this.startCloudRelay();
      return;
    }
    this.stopCloudRelay();
    this.connectWebSocket(clean);
  }

  private canUseAutoCloudRelay(): boolean {
    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return false;
    if (typeof navigator !== 'undefined') {
      if (navigator.webdriver) return false;
      if (navigator.onLine === false) return false;
    }
    return true;
  }

  private startCloudRelay(): void {
    if (this.wsUrl) return;
    if (!this.canUseAutoCloudRelay()) {
      this.callbacks.onConnectionChange?.('local-tab');
      return;
    }
    this.callbacks.onConnectionChange?.('connecting');
    this.mqtt.connect();
  }

  private stopCloudRelay(): void {
    this.cloudReady = false;
    this.clearCloudTimers();
    this.subscribedAccountId = null;
    this.subscribedRoomCode = null;
    this.subscribedMatchMode = null;
    this.mqtt.disconnect();
  }

  private clearCloudTimers(): void {
    if (this.presenceHeartbeat !== null) {
      window.clearInterval(this.presenceHeartbeat);
      this.presenceHeartbeat = null;
    }
    if (this.presenceSweep !== null) {
      window.clearInterval(this.presenceSweep);
      this.presenceSweep = null;
    }
  }

  private onCloudOpen(): void {
    if (this.wsUrl) {
      this.mqtt.disconnect();
      return;
    }
    this.cloudReady = true;
    this.callbacks.onConnectionChange?.('cloud');

    // Subscribe to global real-player presence directory
    this.mqtt.subscribe(`${MQTT_PREFIX}/presence/+`);

    // Subscribe to personal inbox, friend requests, and friend accepts
    if (this.localProfile) {
      this.ensureAccountSubscriptions(this.localProfile.id);
      this.publishCloudPresence(this.localPresenceStatus);
    }

    // Re-attach active room if user created/joined while connecting
    if (this.roomCode) {
      this.attachCloudRoom(this.roomCode, this.localPlayer === 1);
      if (this.localPlayer === 1 && this.localProfile) {
        this.publishRoomHostInfo(this.roomCode);
      } else if (this.localPlayer === 2 && !this.connected && this.localProfile) {
        this.sendCloudRoomMessage(this.roomCode, {
          type: 'room_join',
          code: this.roomCode,
          player: {
            id: this.localProfile.id,
            name: this.localProfile.name,
            avatar: this.localProfile.avatar,
            level: this.localProfile.level,
          },
        });
      }
    }

    // Re-attach matchmaking if currently searching
    if (this.searchTimer !== null && !this.connected && this.localProfile) {
      const mmTopic = `${MQTT_PREFIX}/matchmaking/${this.activeMode}`;
      this.subscribedMatchMode = this.activeMode;
      this.mqtt.subscribe(mmTopic);
      this.mqtt.publish(
        mmTopic,
        JSON.stringify({
          type: 'match_search',
          from: this.clientId,
          mode: this.activeMode,
          player: {
            id: this.localProfile.id,
            name: this.localProfile.name,
            avatar: this.localProfile.avatar,
            level: this.localProfile.level,
          },
        }),
        false
      );
    }

    // Keep presence fresh & detect stale/offline friends
    this.clearCloudTimers();
    this.presenceHeartbeat = window.setInterval(() => {
      if (this.cloudReady && this.localProfile) {
        this.publishCloudPresence(this.localPresenceStatus);
      }
    }, 25000);

    this.presenceSweep = window.setInterval(() => {
      const now = Date.now();
      for (const peer of this.cloudPeers.values()) {
        if (peer.status !== 'offline' && now - peer.lastSeen > PRESENCE_STALE_MS) {
          peer.status = 'offline';
          peer.statusDetail = 'Offline';
          this.callbacks.onPresenceUpdate?.({
            id: peer.id,
            tag: peer.tag,
            name: peer.name,
            avatar: peer.avatar,
            level: peer.level,
            trophies: peer.trophies,
            status: 'offline',
            statusDetail: 'Offline',
          });
        }
      }
    }, 20000);
  }

  private onCloudDisconnect(): void {
    this.cloudReady = false;
    this.clearCloudTimers();
    if (!this.wsUrl) {
      this.callbacks.onConnectionChange?.('local-tab');
    }
  }

  private ensureAccountSubscriptions(accountId: string): void {
    if (!accountId) return;
    if (this.subscribedAccountId && this.subscribedAccountId !== accountId) {
      this.mqtt.unsubscribe(`${MQTT_PREFIX}/inbox/${this.subscribedAccountId}`);
      this.mqtt.unsubscribe(`${MQTT_PREFIX}/req/${this.subscribedAccountId}/+`);
      this.mqtt.unsubscribe(`${MQTT_PREFIX}/acc/${this.subscribedAccountId}/+`);
    }
    this.subscribedAccountId = accountId;
    this.mqtt.subscribe(`${MQTT_PREFIX}/inbox/${accountId}`);
    this.mqtt.subscribe(`${MQTT_PREFIX}/req/${accountId}/+`);
    this.mqtt.subscribe(`${MQTT_PREFIX}/acc/${accountId}/+`);
  }

  private publishCloudPresence(status: 'online' | 'in-match' | 'offline'): void {
    if (!this.cloudReady || !this.localProfile) return;
    const p = this.localProfile;
    this.mqtt.publish(
      `${MQTT_PREFIX}/presence/${p.id}`,
      JSON.stringify({
        id: p.id,
        tag: p.tag,
        name: p.name,
        avatar: p.avatar,
        level: p.level,
        trophies: p.trophies,
        status,
        clientId: this.clientId,
        ts: Date.now(),
      }),
      true
    );
  }

  private publishOfflinePresence(): void {
    if (this.cloudReady && this.localProfile) {
      this.publishCloudPresence('offline');
    }
    if (this.cloudReady && this.roomCode && this.localPlayer === 1) {
      this.mqtt.publish(`${MQTT_PREFIX}/room/${this.roomCode}/host`, '', true);
    }
  }

  private attachCloudRoom(code: string, isHost: boolean): void {
    if (this.subscribedRoomCode && this.subscribedRoomCode !== code) {
      this.detachCloudRoom();
    }
    this.subscribedRoomCode = code;
    this.mqtt.subscribe(`${MQTT_PREFIX}/room/${code}/msg`);
    if (!isHost) {
      this.mqtt.subscribe(`${MQTT_PREFIX}/room/${code}/host`);
    }
  }

  private detachCloudRoom(): void {
    if (!this.subscribedRoomCode) return;
    const code = this.subscribedRoomCode;
    this.subscribedRoomCode = null;
    this.mqtt.unsubscribe(`${MQTT_PREFIX}/room/${code}/msg`);
    this.mqtt.unsubscribe(`${MQTT_PREFIX}/room/${code}/host`);
  }

  private publishRoomHostInfo(code: string): void {
    if (!this.cloudReady || !this.localProfile) return;
    this.mqtt.publish(
      `${MQTT_PREFIX}/room/${code}/host`,
      JSON.stringify({
        type: 'room_host_info',
        code,
        mode: this.activeMode,
        from: this.clientId,
        player: {
          id: this.localProfile.id,
          name: this.localProfile.name,
          avatar: this.localProfile.avatar,
          level: this.localProfile.level,
        },
        ts: Date.now(),
      }),
      true
    );
  }

  private sendCloudRoomMessage(code: string, payload: Record<string, unknown>): void {
    if (!this.cloudReady) return;
    const envelope = {
      ...payload,
      from: this.clientId,
      roomCode: code,
    };
    this.mqtt.publish(`${MQTT_PREFIX}/room/${code}/msg`, JSON.stringify(envelope), false);
  }

  private handleMqttMessage(topic: string, payload: string): void {
    if (this.wsUrl) return; // Custom server takes precedence
    if (!payload) return; // Retained topic cleared

    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(payload);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    // 1. Presence directory update: carromduo/v1/presence/<accountId>
    if (topic.startsWith(`${MQTT_PREFIX}/presence/`)) {
      const id = String(msg.id || '');
      if (!id || (this.localProfile && id === this.localProfile.id)) return;
      const ts = Number(msg.ts) || 0;
      const rawStatus = String(msg.status || 'offline');
      const isFresh = Date.now() - ts < PRESENCE_STALE_MS;
      const status: 'online' | 'in-match' | 'offline' =
        rawStatus === 'offline' || !isFresh
          ? 'offline'
          : rawStatus === 'in-match'
            ? 'in-match'
            : 'online';
      const statusDetail =
        status === 'online' ? 'Online Now' : status === 'in-match' ? 'In a Match' : 'Offline';

      const record: CloudPeerRecord = {
        id,
        tag: String(msg.tag || '1000'),
        name: String(msg.name || 'PLAYER'),
        avatar: String(msg.avatar || 'assets/avatar_boy.png'),
        level: Math.max(1, Number(msg.level) || 1),
        trophies: Math.max(0, Number(msg.trophies) || 0),
        status,
        statusDetail,
        lastSeen: ts || Date.now(),
      };
      this.cloudPeers.set(id, record);
      this.callbacks.onPresenceUpdate?.({
        id: record.id,
        tag: record.tag,
        name: record.name,
        avatar: record.avatar,
        level: record.level,
        trophies: record.trophies,
        status: record.status,
        statusDetail: record.statusDetail,
      });
      return;
    }

    // 2. Incoming retained friend request: carromduo/v1/req/<myId>/<senderId>
    if (this.localProfile && topic.startsWith(`${MQTT_PREFIX}/req/${this.localProfile.id}/`)) {
      if (msg.fromId && msg.fromId !== this.localProfile.id) {
        const req: FriendRequest = {
          id: String(msg.id || `req_${msg.fromId}`),
          fromId: String(msg.fromId),
          tag: msg.tag ? String(msg.tag) : undefined,
          name: String(msg.name || 'PLAYER'),
          avatar: String(msg.avatar || 'assets/avatar_boy.png'),
          level: Math.max(1, Number(msg.level) || 1),
          trophies: Math.max(0, Number(msg.trophies) || 0),
          note: msg.note ? String(msg.note) : undefined,
          createdAt: Number(msg.createdAt) || Date.now(),
        };
        this.callbacks.onFriendRequestReceived?.(req);
      }
      return;
    }

    // 3. Incoming retained friend acceptance: carromduo/v1/acc/<myId>/<friendId>
    if (this.localProfile && topic.startsWith(`${MQTT_PREFIX}/acc/${this.localProfile.id}/`)) {
      if (msg.id && msg.id !== this.localProfile.id) {
        const friend: FriendEntry = {
          id: String(msg.id),
          tag: msg.tag ? String(msg.tag) : undefined,
          name: String(msg.name || 'FRIEND'),
          avatar: String(msg.avatar || 'assets/avatar_boy.png'),
          level: Math.max(1, Number(msg.level) || 1),
          trophies: Math.max(0, Number(msg.trophies) || 0),
          status: msg.status === 'in-match' ? 'in-match' : 'online',
          statusDetail: msg.status === 'in-match' ? 'In a Match' : 'Online Now',
        };
        // Clear retained accept notification so it is not re-processed on reload
        this.mqtt.publish(topic, '', true);
        this.callbacks.onFriendRequestAccepted?.(friend);
      }
      return;
    }

    // 4. Personal ephemeral inbox (match invites): carromduo/v1/inbox/<myId>
    if (this.localProfile && topic === `${MQTT_PREFIX}/inbox/${this.localProfile.id}`) {
      if (msg.type === 'friend_invite' && msg.player && msg.code) {
        const p = msg.player as { id: string; name: string; avatar: string; level: number };
        if (p.id !== this.localProfile.id) {
          this.callbacks.onFriendInviteReceived?.({
            id: `inv_${Date.now()}`,
            fromId: p.id,
            fromName: p.name,
            fromAvatar: p.avatar,
            fromLevel: p.level,
            roomCode: String(msg.code),
            mode: (msg.mode as GameMode) || 'classic',
            ts: Date.now(),
          });
        }
      }
      return;
    }

    // 5. Room host metadata discovery: carromduo/v1/room/<code>/host
    if (topic.endsWith('/host') && msg.type === 'room_host_info') {
      if (
        this.roomCode &&
        msg.code === this.roomCode &&
        this.localPlayer === 2 &&
        !this.connected &&
        msg.from !== this.clientId &&
        this.localProfile
      ) {
        // Host room exists on cloud! Send join immediately
        this.sendCloudRoomMessage(this.roomCode, {
          type: 'room_join',
          code: this.roomCode,
          player: {
            id: this.localProfile.id,
            name: this.localProfile.name,
            avatar: this.localProfile.avatar,
            level: this.localProfile.level,
          },
        });
      }
      return;
    }

    // 6. Room & Matchmaking messages
    if (msg.from === this.clientId) return;
    if (msg.targetClientId && msg.targetClientId !== this.clientId) return;
    this.handleMessage(msg, 'cloud');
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
    } else if (!this.wsUrl && this.cloudReady && this.roomCode) {
      // Relay room-scoped packets over Cloud Relay
      const t = String(payload.type || '');
      if (
        t === 'room_join' ||
        t === 'room_welcome' ||
        t === 'room_ready' ||
        t === 'room_start' ||
        t === 'striker_move' ||
        t === 'shot' ||
        t === 'state_sync' ||
        t === 'chat' ||
        t === 'voice_signal' ||
        t === 'rematch_request' ||
        t === 'rematch_accept' ||
        t === 'room_leave'
      ) {
        this.sendCloudRoomMessage(this.roomCode, payload);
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

  /** Register this device's unique real account with the server, cloud relay & local tabs */
  public registerProfile(profile: PlayerProfile, status: 'online' | 'in-match' = 'online'): void {
    this.localProfile = profile;
    this.localPresenceStatus = status;

    if (!this.wsUrl) {
      this.ensureAccountSubscriptions(profile.id);
      if (this.cloudReady) {
        this.publishCloudPresence(status);
      }
    }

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

    if (!this.wsUrl && this.cloudReady && p) {
      this.publishCloudPresence(status);
    }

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

  /** Search real registered users on custom server, cloud relay, or active tabs */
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

    // Merge real players from Cloud Relay presence directory + local browser tabs
    const merged = new Map<string, UserSearchResult>();
    for (const peer of this.tabPeers.values()) {
      merged.set(peer.id, peer);
    }
    for (const peer of this.cloudPeers.values()) {
      merged.set(peer.id, {
        id: peer.id,
        tag: peer.tag,
        name: peer.name,
        avatar: peer.avatar,
        level: peer.level,
        trophies: peer.trophies,
        status: peer.status,
        statusDetail: peer.statusDetail,
      });
    }

    const matches: UserSearchResult[] = [];
    const strippedHash = clean.replace(/^#/, '');
    for (const peer of merged.values()) {
      if (this.localProfile && peer.id === this.localProfile.id) continue;
      const fullTag = `${peer.name}#${peer.tag}`.toUpperCase();
      if (
        peer.name.toUpperCase().includes(clean) ||
        fullTag.includes(clean) ||
        peer.tag === strippedHash
      ) {
        matches.push(peer);
      }
      if (matches.length >= 25) break;
    }

    matches.sort((a, b) => {
      const rank = (s: UserSearchResult['status']) => (s === 'online' ? 0 : s === 'in-match' ? 1 : 2);
      return rank(a.status) - rank(b.status);
    });
    this.callbacks.onSearchResults?.(clean, matches);
  }

  private findKnownPeer(target: { targetId?: string; targetQuery?: string }): UserSearchResult | undefined {
    const q = (target.targetQuery || '').trim().toUpperCase();
    const strippedHash = q.replace(/^#/, '');
    const matchFn = (u: UserSearchResult) =>
      `${u.name}#${u.tag}`.toUpperCase() === q ||
      u.name.toUpperCase() === q ||
      (strippedHash.length === 4 && u.tag === strippedHash);

    if (target.targetId) {
      return this.cloudPeers.get(target.targetId) || this.tabPeers.get(target.targetId);
    }
    for (const u of this.cloudPeers.values()) {
      if (this.localProfile && u.id === this.localProfile.id) continue;
      if (matchFn(u)) return u;
    }
    for (const u of this.tabPeers.values()) {
      if (this.localProfile && u.id === this.localProfile.id) continue;
      if (matchFn(u)) return u;
    }
    return undefined;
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

    const peer = this.findKnownPeer(target);
    if (!peer) {
      const msg = this.cloudReady
        ? 'Player not found yet. Ask your friend to open Carrom Duo first and share their exact Name#Tag.'
        : 'Player not found online. Make sure both devices are online and open in Carrom Duo.';
      this.callbacks.onFriendError?.(msg);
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

    if (this.cloudReady) {
      // Retained per-sender topic so friend receives it immediately OR next time they open the app
      this.mqtt.publish(
        `${MQTT_PREFIX}/req/${peer.id}/${this.localProfile.id}`,
        JSON.stringify(req),
        true
      );
    } else {
      this.sendRaw({ type: 'bc_friend_request', targetId: peer.id, request: req });
    }
    this.callbacks.onFriendRequestSent?.(peer.name, false);
  }

  public acceptFriendRequest(req: FriendRequest): void {
    if (!this.localProfile) return;
    if (this.wsReady) {
      this.sendRaw({ type: 'friend_accept', requestId: req.id, fromId: req.fromId });
      return;
    }

    const myFriendCard: FriendEntry = {
      id: this.localProfile.id,
      tag: this.localProfile.tag,
      name: this.localProfile.name,
      avatar: this.localProfile.avatar,
      level: this.localProfile.level,
      trophies: this.localProfile.trophies,
      status: this.localPresenceStatus,
      statusDetail: this.localPresenceStatus === 'in-match' ? 'In a Match' : 'Online Now',
    };

    if (this.cloudReady) {
      // Clear incoming retained request & notify sender via retained accept topic
      this.mqtt.publish(`${MQTT_PREFIX}/req/${this.localProfile.id}/${req.fromId}`, '', true);
      this.mqtt.publish(
        `${MQTT_PREFIX}/acc/${req.fromId}/${this.localProfile.id}`,
        JSON.stringify(myFriendCard),
        true
      );
      return;
    }

    this.sendRaw({
      type: 'bc_friend_accept',
      targetId: req.fromId,
      friend: myFriendCard,
    });
  }

  public declineFriendRequest(req: FriendRequest): void {
    if (this.wsReady) {
      this.sendRaw({ type: 'friend_decline', requestId: req.id, fromId: req.fromId });
      return;
    }
    if (this.cloudReady && this.localProfile) {
      this.mqtt.publish(`${MQTT_PREFIX}/req/${this.localProfile.id}/${req.fromId}`, '', true);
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

    const isCrossDevice = this.wsReady || this.cloudReady;
    this.callbacks.onStatus?.(
      isCrossDevice
        ? 'Searching online for a real opponent...'
        : 'Searching for an online opponent...'
    );

    if (this.wsReady) {
      this.sendRaw({
        type: 'match_search',
        mode,
        player: { id: profile.id, name: profile.name, avatar: profile.avatar, level: profile.level },
      });
    } else if (this.cloudReady) {
      const mmTopic = `${MQTT_PREFIX}/matchmaking/${mode}`;
      this.subscribedMatchMode = mode;
      this.mqtt.subscribe(mmTopic);
      this.mqtt.publish(
        mmTopic,
        JSON.stringify({
          type: 'match_search',
          from: this.clientId,
          mode,
          player: { id: profile.id, name: profile.name, avatar: profile.avatar, level: profile.level },
        }),
        false
      );
    } else {
      this.sendRaw({
        type: 'match_search',
        mode,
        player: { id: profile.id, name: profile.name, avatar: profile.avatar, level: profile.level },
      });
    }

    // If no real human joins within the wait window, offer an AI opponent clearly labeled as a Bot
    const waitMs = isCrossDevice ? 4500 : 650;
    this.searchTimer = window.setTimeout(() => {
      if (this.connected) return;
      if (this.subscribedMatchMode) {
        this.mqtt.unsubscribe(`${MQTT_PREFIX}/matchmaking/${this.subscribedMatchMode}`);
        this.subscribedMatchMode = null;
      }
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

    if (this.wsReady || this.wsUrl) {
      this.sendRaw({
        type: 'room_create',
        code: this.roomCode,
        mode,
        player: { id: profile.id, name: profile.name, avatar: profile.avatar, level: profile.level },
      });
    } else {
      this.attachCloudRoom(this.roomCode, true);
      if (this.cloudReady) {
        this.publishRoomHostInfo(this.roomCode);
      }
      // Also announce over BroadcastChannel for same-browser tab play
      this.sendRaw({
        type: 'room_create',
        code: this.roomCode,
        mode,
        player: { id: profile.id, name: profile.name, avatar: profile.avatar, level: profile.level },
      });
    }

    this.callbacks.onRoomCreated?.(this.roomCode);
    const connMode = this.getConnectionMode();
    this.callbacks.onStatus?.(
      connMode === 'server' || connMode === 'cloud'
        ? `Room ${this.roomCode} is live! Share this code with your friend.`
        : connMode === 'connecting'
          ? `Room ${this.roomCode} created — connecting online relay...`
          : `Room ${this.roomCode} ready! Share with your friend once online (or open another tab).`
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

    const joinPayload = {
      type: 'room_join',
      code,
      player: { id: profile.id, name: profile.name, avatar: profile.avatar, level: profile.level },
    };

    if (this.wsReady || this.wsUrl) {
      this.sendRaw(joinPayload);
    } else {
      this.attachCloudRoom(code, false);
      if (this.cloudReady) {
        this.sendCloudRoomMessage(code, joinPayload);
      } else if (this.canUseAutoCloudRelay()) {
        // Trigger reconnect if cloud was offline
        this.mqtt.connect();
      }
      // Also try BroadcastChannel for same-browser tabs
      if (this.bc) {
        try {
          this.bc.postMessage({ ...joinPayload, from: this.clientId, roomCode: code });
        } catch {
          // ignore
        }
      }
      // Retry join packet twice to absorb subscription/network latency
      for (const delayMs of [1400, 3200]) {
        const tid = window.setTimeout(() => {
          if (!this.connected && this.roomCode === code && this.cloudReady) {
            this.sendCloudRoomMessage(code, joinPayload);
          }
        }, delayMs);
        this.joinRetryTimers.push(tid);
      }
    }

    // Timeout if host/server does not respond
    const timeoutMs = this.wsReady ? 6000 : 9000;
    this.joinTimeoutTimer = window.setTimeout(() => {
      if (!this.connected && this.roomCode === code) {
        this.clearJoinRetryTimers();
        const isOnline = this.wsReady || this.cloudReady;
        const msg = isOnline
          ? `Room ${code} not found. Make sure your friend has the room open and check the code.`
          : `Could not reach online relay for room ${code}. Check your internet connection or set a custom server in Settings.`;
        this.detachCloudRoom();
        this.roomCode = null;
        this.callbacks.onStatus?.(msg);
        this.callbacks.onRoomError?.(msg);
      }
    }, timeoutMs);
  }

  /** Send a real-time match invite with the active private room code to a real friend */
  public sendFriendInvite(friendId: string, mode: GameMode, profile: PlayerProfile): void {
    if (!this.roomCode) return;
    const payload = {
      type: 'friend_invite',
      targetId: friendId,
      code: this.roomCode,
      mode,
      player: { id: profile.id, name: profile.name, avatar: profile.avatar, level: profile.level },
    };
    if (!this.wsUrl && this.cloudReady) {
      this.mqtt.publish(`${MQTT_PREFIX}/inbox/${friendId}`, JSON.stringify(payload), false);
    }
    this.sendRaw(payload);
  }

  public setReady(ready: boolean): void {
    this.localReady = ready;
    this.sendRaw({ type: 'room_ready', ready });
    this.checkStartPrivateMatch();
  }

  public startPrivateMatch(mode?: GameMode): boolean {
    if (!this.connected || !this.opponent || this.privateMatchStarted) return false;
    if (mode && mode !== 'practice') {
      this.activeMode = mode;
    }
    this.privateMatchStarted = true;
    this.sendRaw({ type: 'room_start', mode: this.activeMode });
    this.callbacks.onPrivateMatchStart?.(
      this.localPlayer,
      this.opponent,
      this.activeMode
    );
    return true;
  }

  private checkStartPrivateMatch(): void {
    if (
      this.connected &&
      this.localReady &&
      this.opponentReady &&
      this.opponent &&
      !this.privateMatchStarted
    ) {
      this.privateMatchStarted = true;
      // Broadcast room_start as well so both devices transition reliably even if a ready packet raced
      this.sendRaw({ type: 'room_start', mode: this.activeMode });
      this.callbacks.onPrivateMatchStart?.(
        this.localPlayer,
        this.opponent,
        this.activeMode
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

  private clearJoinRetryTimers(): void {
    for (const tid of this.joinRetryTimers) {
      window.clearTimeout(tid);
    }
    this.joinRetryTimers = [];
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
    this.clearJoinRetryTimers();

    if (this.subscribedMatchMode) {
      this.mqtt.unsubscribe(`${MQTT_PREFIX}/matchmaking/${this.subscribedMatchMode}`);
      this.subscribedMatchMode = null;
    }

    if (this.roomCode) {
      const oldCode = this.roomCode;
      this.sendRaw({ type: 'room_leave' });
      if (!this.wsUrl && this.cloudReady && this.localPlayer === 1) {
        this.mqtt.publish(`${MQTT_PREFIX}/room/${oldCode}/host`, '', true);
      }
      this.detachCloudRoom();
    }

    this.roomCode = null;
    this.connected = false;
    this.localReady = false;
    this.opponentReady = false;
    this.privateMatchStarted = false;
    this.opponent = null;
    this.opponentIsBot = false;
  }

  private handleMessage(msg: Record<string, unknown>, transport: 'ws' | 'cloud' | 'bc'): void {
    const type = String(msg.type || '');

    // Ignore duplicate BroadcastChannel messages if already connected via server or cloud relay
    if (transport === 'bc' && (this.wsReady || this.cloudReady)) return;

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
      this.clearJoinRetryTimers();
      this.detachCloudRoom();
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

    // Cloud / cross-tab matchmaking pairing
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

      const acceptPayload = {
        type: 'match_accept',
        targetClientId: String(msg.from || ''),
        code,
        mode: this.activeMode,
        from: this.clientId,
        player: {
          id: this.localProfile.id,
          name: this.localProfile.name,
          avatar: this.localProfile.avatar,
          level: this.localProfile.level,
        },
      };

      if (transport === 'cloud') {
        this.attachCloudRoom(code, true);
        if (this.subscribedMatchMode) {
          this.mqtt.publish(
            `${MQTT_PREFIX}/matchmaking/${this.subscribedMatchMode}`,
            JSON.stringify(acceptPayload),
            false
          );
          this.mqtt.unsubscribe(`${MQTT_PREFIX}/matchmaking/${this.subscribedMatchMode}`);
          this.subscribedMatchMode = null;
        }
      } else {
        this.sendRaw(acceptPayload);
      }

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
      if (transport === 'cloud') {
        if (this.subscribedMatchMode) {
          this.mqtt.unsubscribe(`${MQTT_PREFIX}/matchmaking/${this.subscribedMatchMode}`);
          this.subscribedMatchMode = null;
        }
        this.attachCloudRoom(this.roomCode, false);
      }
      this.callbacks.onMatchFound?.(2, this.opponent, this.activeMode, false);
      return;
    }

    // Room join handshake (host receives room_join)
    if (type === 'room_join' && this.roomCode && msg.code === this.roomCode && this.localPlayer === 1 && this.localProfile) {
      const p = msg.player as { id?: string; name: string; avatar: string; level: number };
      const alreadyConnectedSameGuest =
        this.connected && this.opponent && (!p?.id || this.opponent.id === p.id);

      // Ignore a 3rd player if a different guest is already connected
      if (this.connected && !alreadyConnectedSameGuest) return;

      this.opponent = {
        id: p?.id,
        name: p?.name || 'FRIEND',
        avatar: p?.avatar || 'assets/avatar_girl.png',
        level: p?.level || 1,
        isBot: false,
      };
      this.connected = true;
      this.opponentIsBot = false;

      if (transport === 'bc' || transport === 'cloud') {
        const welcomePayload = {
          type: 'room_welcome',
          code: this.roomCode,
          mode: this.activeMode,
          player: {
            id: this.localProfile.id,
            name: this.localProfile.name,
            avatar: this.localProfile.avatar,
            level: this.localProfile.level,
          },
        };
        if (transport === 'cloud') {
          this.sendCloudRoomMessage(this.roomCode, welcomePayload);
        } else {
          this.sendRaw(welcomePayload);
        }
      }
      if (!alreadyConnectedSameGuest) {
        this.callbacks.onRoomJoined?.(this.roomCode, 1, this.opponent);
      }
      return;
    }

    // Guest receives room_welcome from host/server
    if (type === 'room_welcome' && this.roomCode && msg.code === this.roomCode && this.localPlayer === 2) {
      if (this.connected) return;
      if (this.joinTimeoutTimer !== null) {
        window.clearTimeout(this.joinTimeoutTimer);
        this.joinTimeoutTimer = null;
      }
      this.clearJoinRetryTimers();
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
    } else if (type === 'room_start') {
      if (this.connected && this.opponent && !this.privateMatchStarted) {
        if (msg.mode === 'classic' || msg.mode === 'freestyle') {
          this.activeMode = msg.mode;
        }
        this.privateMatchStarted = true;
        this.callbacks.onPrivateMatchStart?.(
          this.localPlayer,
          this.opponent,
          this.activeMode
        );
      }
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
      this.localReady = false;
      this.opponentReady = false;
      this.privateMatchStarted = false;
      this.opponent = null;
      this.callbacks.onOpponentLeft?.();
    }
  }
}
