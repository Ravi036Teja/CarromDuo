import { loadState, registerAutoSave, saveState } from '@pillowfort/web-kit/platform';
import { computeAiShot, AiShotPlan } from './ai';
import { CarromAudio } from './audio';
import {
  COIN_SET_CATALOG,
  STRIKER_CATALOG,
  getCoinSetDef,
  getStrikerDef,
} from './cosmetics';
import {
  createFreshProfile,
  escapeHtml,
  generateUniqueAccountId,
  generateUniqueTag,
  getFriendTag,
  sortFriendsByStatus,
} from './friends';
import { CarromNetworkClient, ConnectionMode, ShotPacket, StateSyncPacket, UserSearchResult } from './network';
import {
  CarromPhysicsWorld,
  DEFAULT_PHYSICS_CONFIG,
  arePiecesMoving,
  findLegalStrikerX,
  isStrikerPlacementValid,
} from './physics';
import { CarromRenderer } from './renderer';
import { createInitialRulesState, evaluateShot } from './rules';
import {
  AimState,
  CoinSetId,
  FriendEntry,
  FriendRequest,
  GameMode,
  GameScreen,
  MatchInvite,
  MatchType,
  OpponentInfo,
  PieceKind,
  PlayerId,
  PlayerProfile,
  RulesState,
  SavedSettings,
  StrikerSkin,
  UiScreen,
} from './types';
import { CarromVoiceChat, VoiceStateSnapshot } from './voice';

const STORAGE_KEY = 'carrom_duo_v3';

function createDefaultSettings(): SavedSettings {
  return {
    aimGuide: true,
    sfxMuted: false,
    musicEnabled: true,
    musicVolume: 0.65,
    lastMode: 'classic',
    p1Wins: 0,
    p2Wins: 0,
    bestFreestyle: 0,
    wsServerUrl: '',
    profile: createFreshProfile(),
    friends: [],
    friendRequests: [],
  };
}

function getLeagueName(trophies: number): string {
  if (trophies >= 2200) return 'SAKURA MASTER';
  if (trophies >= 1700) return 'GRAND LEAGUE I';
  if (trophies >= 1200) return 'PRO LEAGUE III';
  if (trophies >= 600) return 'SILVER LEAGUE II';
  if (trophies >= 200) return 'BRONZE LEAGUE I';
  return 'ROOKIE LEAGUE';
}

function getMatchStake(matchType: MatchType): number {
  if (matchType === 'online') return 500;
  if (matchType === 'friends') return 500;
  if (matchType === 'ai') return 250;
  return 0;
}

function formatNum(n: number): string {
  return n.toLocaleString('en-US');
}

class CarromDuoGame {
  private world: CarromPhysicsWorld;
  private previewWorld: CarromPhysicsWorld;
  private renderer: CarromRenderer;
  private previewRenderer: CarromRenderer;
  private audio: CarromAudio;
  private net: CarromNetworkClient;
  private voice: CarromVoiceChat;
  private rules: RulesState;
  private settings: SavedSettings = createDefaultSettings();

  private uiScreen: UiScreen = 'title';
  private selectedMode: GameMode = 'classic';
  private matchType: MatchType = 'local';
  private phase: 'aiming' | 'moving' | 'settling' = 'aiming';
  private paused = false;

  // Shop UI state
  private shopTab: 'strikers' | 'coins' = 'strikers';
  private shopPreviewStriker: StrikerSkin = 'sakura-pearl';
  private shopPreviewCoinSet: CoinSetId = 'sakura-blossom';
  private shopFeedback: { text: string; tone: '' | 'ok' | 'err' } = { text: '', tone: '' };

  // Friends List UI state (real users only)
  private friendsTab: 'friends' | 'requests' | 'add' = 'friends';
  private friendsSearchQuery = '';
  private userSearchQuery = '';
  private userSearchResults: UserSearchResult[] = [];
  private friendsFeedback: { text: string; tone: '' | 'ok' | 'err' } = { text: '', tone: '' };

  private accumulator = 0;
  private settleTimer = 0;
  private lastRafTime = 0;
  private pocketedThisShot: PieceKind[] = [];
  private turnSeq = 0;

  // Online / AI turn timer & AI state
  private turnTimer = 15;
  private readonly turnDuration = 15;
  private aiPendingPlan: AiShotPlan | null = null;
  private aiThinkTimer = 0;
  private aiSlideStartX = 0.5;
  private aiSlideProgress = 0;
  private mmCountdown = 0;
  private mmFoundPending = false;
  private opponentInfo: OpponentInfo = {
    name: 'PLAYER 2',
    avatar: 'assets/avatar_girl.png',
    level: 22,
    isBot: false,
  };

  // Direct striker touch-and-drag state (no bottom slider!)
  private aim: AimState = {
    dragging: false,
    pullX: 0.5,
    pullY: 0.828,
    angle: -Math.PI / 2,
    power: 0,
    valid: false,
  };
  private dragMode: 'none' | 'pending' | 'aim' | 'slide' = 'none';
  private dragStartBoard = { x: 0, y: 0 };
  private activePointerId: number | null = null;
  private lastStrikerSendMs = 0;

  private bannerTimeout: number | null = null;
  private chatTimeouts: Record<PlayerId, number | null> = { 1: null, 2: null };

  // DOM Elements
  private canvas: HTMLCanvasElement;
  private previewCanvas: HTMLCanvasElement;
  private stage: HTMLElement;
  private homeScreen: HTMLElement;
  private mmScreen: HTMLElement;
  private friendsScreen: HTMLElement;
  private friendsListScreen: HTMLElement;
  private gameoverScreen: HTMLElement;
  private eventBanner: HTMLElement;
  private practiceBar: HTMLElement;
  private chatDrawer: HTMLElement;
  private infoModal: HTMLElement;
  private modalCard: HTMLElement;
  private leaveModal: HTMLElement;
  private powerFill: HTMLElement;

  constructor() {
    this.canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.previewCanvas = document.getElementById('preview-canvas') as HTMLCanvasElement;
    this.stage = document.getElementById('board-stage') as HTMLElement;
    this.homeScreen = document.getElementById('home-screen') as HTMLElement;
    this.mmScreen = document.getElementById('matchmaking-screen') as HTMLElement;
    this.friendsScreen = document.getElementById('friends-screen') as HTMLElement;
    this.friendsListScreen = document.getElementById('friends-list-screen') as HTMLElement;
    this.gameoverScreen = document.getElementById('gameover-screen') as HTMLElement;
    this.eventBanner = document.getElementById('event-banner') as HTMLElement;
    this.practiceBar = document.getElementById('practice-bar') as HTMLElement;
    this.chatDrawer = document.getElementById('chat-drawer') as HTMLElement;
    this.infoModal = document.getElementById('info-modal') as HTMLElement;
    this.modalCard = document.getElementById('modal-card') as HTMLElement;
    this.leaveModal = document.getElementById('leave-match-modal') as HTMLElement;
    this.powerFill = document.getElementById('power-fill') as HTMLElement;

    this.world = new CarromPhysicsWorld(DEFAULT_PHYSICS_CONFIG);
    this.previewWorld = new CarromPhysicsWorld(DEFAULT_PHYSICS_CONFIG);
    this.renderer = new CarromRenderer(this.canvas);
    this.previewRenderer = new CarromRenderer(this.previewCanvas);
    this.audio = new CarromAudio({
      sfxMuted: this.settings.sfxMuted,
      musicEnabled: this.settings.musicEnabled,
      musicVolume: this.settings.musicVolume,
    });
    this.rules = createInitialRulesState('classic');

    this.world.resetRack();
    this.previewWorld.resetRack();

    this.voice = new CarromVoiceChat({
      sendSignal: (payload) => {
        this.net.sendVoiceSignal(payload);
      },
      onStateChange: (snap) => {
        this.updateVoiceUI(snap);
      },
      onToast: (msg, isErr) => {
        if (this.uiScreen === 'playing') {
          this.showBanner(msg, isErr ? 'foul' : 'info');
        } else if (this.uiScreen === 'friends') {
          this.setText('fr-status', msg);
        } else {
          this.showSocialToast(isErr ? 'Voice Notice' : 'Voice Chat', msg);
        }
      },
    });

    this.net = new CarromNetworkClient({
      onStatus: (msg) => {
        this.setText('mm-status', msg);
        this.setText('fr-status', msg);
      },
      onConnectionChange: (mode) => {
        this.updateConnectionPills(mode);
      },
      onRoomCreated: (code) => {
        this.setText('fr-room-code', code);
        this.updateFriendsLobbyUI();
      },
      onRoomJoined: (code, localPlayer, opp) => {
        this.opponentInfo = opp;
        this.setText('fr-room-code', code);
        this.setText(
          'fr-status',
          localPlayer === 1
            ? `${opp.name} joined! Tap START GAME or both tap READY!`
            : `Joined ${opp.name}'s room! Tap READY or wait for host to start.`
        );
        this.audio.playChatPop();
        this.voice.setSessionActive(true, localPlayer === 1);
        this.updateFriendsLobbyUI();
      },
      onRoomError: (msg) => {
        this.setText('fr-status', msg);
        this.updateFriendsLobbyUI();
      },
      onOpponentReady: (ready) => {
        this.updateFriendsLobbyUI();
        if (this.uiScreen === 'friends' && this.net.opponent) {
          if (ready && !this.net.localReady) {
            this.setText(
              'fr-status',
              this.net.localPlayer === 1
                ? `${this.net.opponent.name} is READY! Tap START GAME or READY!`
                : `${this.net.opponent.name} is READY! Tap READY to start!`
            );
          } else if (!ready) {
            this.setText('fr-status', `${this.net.opponent.name} is not ready yet.`);
          }
        }
      },
      onPrivateMatchStart: (localPlayer, opp, mode) => {
        this.opponentInfo = opp;
        this.selectedMode = mode;
        this.matchType = 'friends';
        this.audio.playChatPop();
        this.voice.setSessionActive(true, localPlayer === 1);
        this.startMatch(mode, 'friends');
      },
      onMatchFound: (localPlayer, opp, mode, isBot) => {
        this.opponentInfo = opp;
        this.selectedMode = mode;
        this.mmFoundPending = true;
        this.mmCountdown = 0.2;
        this.audio.playChatPop();
        if (!isBot) {
          this.voice.setSessionActive(true, localPlayer === 1);
        } else {
          this.voice.stop();
        }
        this.renderMatchmakingFound(opp, isBot);
      },
      onRemoteStrikerMove: (x) => {
        if (this.uiScreen === 'playing' && this.phase === 'aiming' && !this.canLocalPlayerAct()) {
          this.setStrikerPosition(x, false);
        }
      },
      onRemoteShot: (shot) => {
        this.applyRemoteShot(shot);
      },
      onStateSync: (sync) => {
        this.applyStateSync(sync);
      },
      onChat: (sender, text) => {
        if (this.net.opponentIsBot) return;
        this.showChatBubble(sender, text);
      },
      onVoiceSignal: (payload) => {
        this.voice.handleSignal(payload);
      },
      onRematchRequest: () => {
        this.showBanner(`${this.opponentInfo.name} wants a Rematch!`, 'gold');
        const btn = document.getElementById('btn-rematch');
        if (btn) btn.textContent = '✓ ACCEPT REMATCH';
      },
      onRematchStart: () => {
        this.startMatch(this.selectedMode, this.matchType);
      },
      onOpponentLeft: () => {
        this.voice.stop();
        if (this.uiScreen === 'playing') {
          this.showBanner('Opponent disconnected — continuing vs AI!', 'foul');
          this.net.opponentIsBot = true;
          this.opponentInfo.isBot = true;
          this.updateVoiceUI(this.voice.getSnapshot());
          this.scheduleAiIfNeeded();
        } else if (this.uiScreen === 'friends') {
          this.setText('fr-status', 'Friend left the room.');
          this.updateFriendsLobbyUI();
        }
      },
      // Real-time social sync & notifications
      onSocialSync: (friends, requests) => {
        this.settings.friends = friends;
        this.settings.friendRequests = requests;
        this.persistSettings();
        this.updateFriendsBadge();
        if (this.uiScreen === 'friends-list') {
          this.renderFriendsListScreen();
        }
      },
      onPresenceUpdate: (friend) => {
        const idx = this.settings.friends.findIndex((f) => f.id === friend.id);
        if (idx >= 0) {
          this.settings.friends[idx] = { ...this.settings.friends[idx], ...friend };
          if (this.uiScreen === 'friends-list' && this.friendsTab === 'friends') {
            this.renderFriendsListScreen();
          }
        }
      },
      onSearchResults: (query, users) => {
        this.userSearchQuery = query;
        this.userSearchResults = users;
        if (users.length === 0 && query.length >= 2) {
          this.friendsFeedback = {
            text: `No real players found for "${query}". Ask your friend for their exact Name#Tag!`,
            tone: '',
          };
        } else {
          this.friendsFeedback = { text: '', tone: '' };
        }
        if (this.uiScreen === 'friends-list' && this.friendsTab === 'add') {
          this.renderFriendsListScreen();
        }
      },
      onFriendRequestReceived: (req) => {
        const exists = this.settings.friendRequests.some(
          (r) => r.fromId === req.fromId || r.id === req.id
        );
        if (!exists) {
          this.settings.friendRequests.unshift(req);
          this.persistSettings();
        }
        this.audio.playChatPop();
        this.updateFriendsBadge();
        if (this.uiScreen === 'friends-list') {
          this.renderFriendsListScreen();
        }
        this.showSocialToast(
          'New Friend Request!',
          `${req.name} wants to be friends.`,
          [
            {
              label: 'VIEW',
              primary: true,
              onClick: () => {
                this.friendsTab = 'requests';
                this.showScreen('friends-list');
                this.renderFriendsListScreen();
              },
            },
          ]
        );
      },
      onFriendRequestSent: (targetName, autoAccepted) => {
        this.audio.playVictory();
        this.friendsFeedback = {
          text: autoAccepted
            ? `${targetName} is now your friend!`
            : `Friend request sent to ${targetName}!`,
          tone: 'ok',
        };
        if (this.uiScreen === 'friends-list') {
          this.renderFriendsListScreen();
        }
      },
      onFriendRequestAccepted: (friend) => {
        if (!this.settings.friends.some((f) => f.id === friend.id)) {
          this.settings.friends.push(friend);
          this.persistSettings();
        }
        this.audio.playVictory();
        this.updateFriendsBadge();
        if (this.uiScreen === 'friends-list') {
          this.renderFriendsListScreen();
        }
        this.showSocialToast('Friend Request Accepted!', `${friend.name} is now in your Friends list.`);
      },
      onFriendError: (msg) => {
        this.friendsFeedback = { text: msg, tone: 'err' };
        if (this.uiScreen === 'friends-list') {
          this.renderFriendsListScreen();
        }
      },
      onFriendInviteReceived: (invite) => {
        this.handleIncomingMatchInvite(invite);
      },
    });

    this.bindUI();
    this.bindCanvasInput();
    this.handleResize();
    window.addEventListener('resize', () => this.handleResize());
    window.addEventListener('beforeunload', () => this.voice.stop());

    this.updateProfileUI();
    this.updateFriendsBadge();
    this.updateConnectionPills(this.net.getConnectionMode());
    this.updateVoiceUI(this.voice.getSnapshot());
    this.registerWindowHandle();
    this.initAsync();

    this.lastRafTime = performance.now();
    requestAnimationFrame((t) => this.loop(t));
  }

  private setText(id: string, val: string): void {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  }

  private updateConnectionPills(mode: ConnectionMode): void {
    const label =
      mode === 'server'
        ? '🟢 Live Server Connected'
        : mode === 'cloud'
          ? '🟢 Online Cloud Connected'
          : mode === 'connecting'
            ? '🟡 Connecting Online...'
            : '🟣 Local Tab Relay • Tap for Server';
    const cssClass =
      mode === 'server' || mode === 'cloud'
        ? 'server'
        : mode === 'connecting'
          ? 'connecting'
          : '';
    for (const id of ['fr-conn-pill', 'fl-conn-pill']) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.textContent = label;
      el.className = `conn-pill ${cssClass}`.trim();
    }
    const wsStatusEl = document.getElementById('m-ws-status');
    if (wsStatusEl) {
      wsStatusEl.textContent =
        mode === 'server'
          ? 'Connected to Custom Server'
          : mode === 'cloud'
            ? 'Auto Cloud Relay Active'
            : mode === 'connecting'
              ? 'Connecting...'
              : 'Offline / Local Tab Relay';
    }
  }

  private showSocialToast(
    title: string,
    message: string,
    actions: Array<{ label: string; primary?: boolean; onClick: () => void }> = []
  ): void {
    const container = document.getElementById('social-toast-layer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = 'social-toast';
    toast.innerHTML = `
      <div class="social-toast-copy">
        <strong>${escapeHtml(title)}</strong>
        <span>${escapeHtml(message)}</span>
      </div>
      <div class="social-toast-actions"></div>
    `;
    const actionsEl = toast.querySelector('.social-toast-actions')!;
    const dismiss = () => {
      toast.remove();
    };

    for (const act of actions) {
      const btn = document.createElement('button');
      btn.className = act.primary ? 'accept-req-btn' : 'ghost-icon-btn';
      btn.textContent = act.label;
      btn.addEventListener('click', () => {
        dismiss();
        act.onClick();
      });
      actionsEl.appendChild(btn);
    }

    const closeBtn = document.createElement('button');
    closeBtn.className = 'ghost-icon-btn';
    closeBtn.textContent = '✕';
    closeBtn.setAttribute('aria-label', 'Dismiss');
    closeBtn.addEventListener('click', dismiss);
    actionsEl.appendChild(closeBtn);

    container.appendChild(toast);
    window.setTimeout(() => {
      if (toast.isConnected) toast.remove();
    }, 8500);
  }

  private handleIncomingMatchInvite(invite: MatchInvite): void {
    this.audio.playChatPop();
    this.showSocialToast(
      `Match Invite from ${invite.fromName}`,
      `${invite.mode.toUpperCase()} • Room ${invite.roomCode}`,
      [
        {
          label: 'JOIN',
          primary: true,
          onClick: () => {
            this.audio.unlockAndStartBgm();
            this.matchType = 'friends';
            this.selectedMode = invite.mode;
            this.showScreen('friends');
            const inp = document.getElementById('fr-join-input') as HTMLInputElement | null;
            if (inp) inp.value = invite.roomCode;
            this.net.joinRoom(invite.roomCode, this.settings.profile);
          },
        },
      ]
    );
  }

  private migrateStrikerId(raw: unknown): StrikerSkin {
    if (raw === 'rose-gold') return 'rose-quartz';
    if (raw === 'lavender-star') return 'celestial-pearl';
    const valid = STRIKER_CATALOG.find((s) => s.id === raw);
    return valid ? valid.id : 'sakura-pearl';
  }

  private migrateCoinSetId(raw: unknown): CoinSetId {
    const valid = COIN_SET_CATALOG.find((c) => c.id === raw);
    return valid ? valid.id : 'sakura-blossom';
  }

  private async initAsync(): Promise<void> {
    await this.audio.preload();
    try {
      const loaded = await loadState<Partial<SavedSettings> | null>(STORAGE_KEY, null);
      const defaults = createDefaultSettings();

      if (!loaded || typeof loaded !== 'object' || !loaded.profile || !loaded.profile.id) {
        // Brand-new player/device: start fresh at Level 1 with unique ID & tag!
        this.settings = defaults;
        this.persistSettings();
      } else {
        const rawProf: Partial<PlayerProfile> = loaded.profile;
        const freshFallback = createFreshProfile();
        const strikerSkin = this.migrateStrikerId(rawProf.strikerSkin);
        const coinSet = this.migrateCoinSetId(rawProf.coinSet);

        const rawStrikers = Array.isArray(rawProf.unlockedStrikers)
          ? rawProf.unlockedStrikers.map((id) => this.migrateStrikerId(id))
          : [];
        const unlockedStrikers = Array.from(
          new Set<StrikerSkin>(['sakura-pearl', strikerSkin, ...rawStrikers])
        );

        const rawCoinSets = Array.isArray(rawProf.unlockedCoinSets)
          ? rawProf.unlockedCoinSets.map((id) => this.migrateCoinSetId(id))
          : [];
        const unlockedCoinSets = Array.from(
          new Set<CoinSetId>(['sakura-blossom', coinSet, ...rawCoinSets])
        );

        const legacyMuted = typeof loaded.muted === 'boolean' ? loaded.muted : false;
        const sfxMuted = typeof loaded.sfxMuted === 'boolean' ? loaded.sfxMuted : legacyMuted;
        const musicEnabled =
          typeof loaded.musicEnabled === 'boolean' ? loaded.musicEnabled : !legacyMuted;
        const musicVolume =
          typeof loaded.musicVolume === 'number' && Number.isFinite(loaded.musicVolume)
            ? Math.min(1, Math.max(0, loaded.musicVolume))
            : defaults.musicVolume;

        const loadedFriends = Array.isArray(loaded.friends)
          ? loaded.friends.filter((f): f is FriendEntry => Boolean(f && typeof f.id === 'string' && typeof f.name === 'string'))
          : [];
        const loadedRequests = Array.isArray(loaded.friendRequests)
          ? loaded.friendRequests.filter((r): r is FriendRequest => Boolean(r && typeof r.id === 'string' && typeof r.name === 'string'))
          : [];

        const tag =
          typeof rawProf.tag === 'string' && /^[0-9]{4}$/.test(rawProf.tag)
            ? rawProf.tag
            : generateUniqueTag();
        const id =
          typeof rawProf.id === 'string' && rawProf.id.length >= 6
            ? rawProf.id
            : generateUniqueAccountId();

        this.settings = {
          ...defaults,
          ...loaded,
          sfxMuted,
          musicEnabled,
          musicVolume,
          wsServerUrl: typeof loaded.wsServerUrl === 'string' ? loaded.wsServerUrl : '',
          friends: loadedFriends,
          friendRequests: loadedRequests,
          profile: {
            ...freshFallback,
            ...rawProf,
            id,
            tag,
            name:
              typeof rawProf.name === 'string' && rawProf.name.trim().length > 0
                ? rawProf.name.trim().toUpperCase().slice(0, 12)
                : `PLAYER_${tag}`,
            level: Number.isFinite(rawProf.level) ? Math.max(1, Math.floor(Number(rawProf.level))) : 1,
            xp: Number.isFinite(rawProf.xp) ? Math.max(0, Math.floor(Number(rawProf.xp))) : 0,
            xpToNext: Number.isFinite(rawProf.xpToNext) && Number(rawProf.xpToNext) > 0 ? Math.floor(Number(rawProf.xpToNext)) : 500,
            coins: Number.isFinite(rawProf.coins) ? Math.max(0, Math.floor(Number(rawProf.coins))) : freshFallback.coins,
            gems: Number.isFinite(rawProf.gems) ? Math.max(0, Math.floor(Number(rawProf.gems))) : freshFallback.gems,
            trophies: Number.isFinite(rawProf.trophies) ? Math.max(0, Math.floor(Number(rawProf.trophies))) : 0,
            strikerSkin,
            coinSet,
            unlockedStrikers,
            unlockedCoinSets,
          },
        };
      }

      this.shopPreviewStriker = this.settings.profile.strikerSkin;
      this.shopPreviewCoinSet = this.settings.profile.coinSet;
      this.selectedMode = this.settings.lastMode || 'classic';
      this.audio.applySettings({
        sfxMuted: this.settings.sfxMuted,
        musicEnabled: this.settings.musicEnabled,
        musicVolume: this.settings.musicVolume,
      });

      if (this.settings.wsServerUrl && !this.net.getActiveServerUrl()) {
        this.net.setCustomServerUrl(this.settings.wsServerUrl);
      }
      this.net.registerProfile(this.settings.profile, 'online');

      registerAutoSave(() => this.settings, { key: STORAGE_KEY, intervalMs: 15000 });

      this.updateProfileUI();
      this.updateToggleLabels();
      this.updateFriendsBadge();
    } catch {
      this.net.registerProfile(this.settings.profile, 'online');
    }
  }

  private persistSettings(): void {
    saveState(STORAGE_KEY, this.settings).catch(() => {});
  }

  private handleResize(): void {
    const rect = this.stage.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      this.renderer.resize(rect.width, rect.height);
    }
    const preRect = this.previewCanvas.parentElement?.getBoundingClientRect();
    if (preRect && preRect.width > 0 && preRect.height > 0) {
      this.previewRenderer.resize(preRect.width, preRect.height);
    }
  }

  private clearChatBubbles(): void {
    for (const pid of [1, 2] as PlayerId[]) {
      const el = document.getElementById(pid === 1 ? 'chat-bubble-p1' : 'chat-bubble-p2');
      el?.classList.remove('show');
      if (this.chatTimeouts[pid] !== null) {
        window.clearTimeout(this.chatTimeouts[pid]!);
        this.chatTimeouts[pid] = null;
      }
    }
  }

  private showScreen(next: UiScreen): void {
    this.uiScreen = next;
    const isPlaying = next === 'playing';
    document.body.classList.toggle('on-menu', !isPlaying);
    this.homeScreen.classList.toggle('hidden', next !== 'title');
    this.mmScreen.classList.toggle('hidden', next !== 'matchmaking');
    this.friendsScreen.classList.toggle('hidden', next !== 'friends');
    this.friendsListScreen.classList.toggle('hidden', next !== 'friends-list');
    this.gameoverScreen.classList.toggle('hidden', next !== 'gameover');
    this.chatDrawer.classList.add('hidden');
    this.leaveModal.classList.add('hidden');
    if (!isPlaying) {
      this.clearChatBubbles();
    }
    this.updateVoiceUI(this.voice.getSnapshot());
    this.handleResize();
  }

  private isLeaveModalOpen(): boolean {
    return !this.leaveModal.classList.contains('hidden');
  }

  private openLeaveMatchModal(): void {
    this.chatDrawer.classList.add('hidden');
    // Cancel any active aim/slide drag cleanly so the striker doesn't stick
    this.aim.dragging = false;
    this.aim.valid = false;
    this.aim.power = 0;
    this.dragMode = 'none';
    this.activePointerId = null;
    this.powerFill.style.height = '0%';

    let msg = 'Leaving now will end your current match and lose your progress.';
    if (this.matchType === 'online' || this.matchType === 'friends') {
      if (this.net.connected && !this.net.opponentIsBot) {
        msg = 'Leaving an active online match will disconnect you from your opponent and forfeit the match.';
      } else {
        msg = 'Leaving now will forfeit your current match and lose your progress.';
      }
    } else if (this.matchType === 'ai') {
      msg = 'Leaving now will forfeit your match against Sakura Bot and lose your progress.';
    } else if (this.matchType === 'local') {
      msg = 'Leaving now will end this Pass & Play match and lose your current board progress.';
    }

    this.setText('leave-modal-msg', msg);
    this.leaveModal.classList.remove('hidden');
  }

  private closeLeaveMatchModal(): void {
    this.leaveModal.classList.add('hidden');
  }

  private exitMatchToHome(): void {
    this.closeLeaveMatchModal();
    this.aim.dragging = false;
    this.aim.valid = false;
    this.aim.power = 0;
    this.dragMode = 'none';
    this.activePointerId = null;
    this.powerFill.style.height = '0%';
    this.voice.stop();
    this.net.cancel();
    this.net.updatePresence('online', this.settings.profile);
    this.showScreen('title');
  }

  private bindUI(): void {
    // 1. HOME SCREEN MODE BUTTONS
    document.getElementById('btn-play-online')?.addEventListener('click', () => {
      this.audio.unlockAndStartBgm();
      this.audio.playClick();
      this.openMatchmaking();
    });

    document.getElementById('btn-play-friends')?.addEventListener('click', () => {
      this.audio.unlockAndStartBgm();
      this.audio.playClick();
      this.openFriendsRoom();
    });

    document.getElementById('btn-play-ai')?.addEventListener('click', () => {
      this.audio.unlockAndStartBgm();
      this.audio.playClick();
      this.voice.stop();
      this.net.cancel();
      this.opponentInfo = {
        name: 'SAKURA BOT',
        avatar: 'assets/avatar_bot.png',
        level: Math.max(10, this.settings.profile.level + 2),
        isBot: true,
      };
      this.startMatch(this.selectedMode === 'practice' ? 'classic' : this.selectedMode, 'ai');
    });

    document.getElementById('btn-pass-play')?.addEventListener('click', () => {
      this.audio.unlockAndStartBgm();
      this.audio.playClick();
      this.voice.stop();
      this.net.cancel();
      this.opponentInfo = {
        name: 'PLAYER 2',
        avatar: 'assets/avatar_girl.png',
        level: this.settings.profile.level,
        isBot: false,
      };
      this.startMatch(this.selectedMode === 'practice' ? 'classic' : this.selectedMode, 'local');
    });

    // Daily Rewards Claim
    document.getElementById('btn-claim-daily')?.addEventListener('click', () => {
      this.audio.unlockAndStartBgm();
      this.audio.playVictory();
      const today = new Date().toISOString().slice(0, 10);
      if (this.settings.profile.dailyClaimedDate === today) return;
      this.settings.profile.dailyClaimedDate = today;
      this.settings.profile.coins += 2500;
      this.settings.profile.gems += 25;
      this.persistSettings();
      this.updateProfileUI();
    });

    // Top Settings, Wallet -> Shop, & Profile
    document.getElementById('btn-settings')?.addEventListener('click', () => {
      this.audio.unlockAndStartBgm();
      this.audio.playClick();
      this.openModal('settings');
    });
    document.getElementById('btn-home-coins')?.addEventListener('click', () => {
      this.audio.unlockAndStartBgm();
      this.audio.playClick();
      this.openModal('shop');
    });
    document.getElementById('btn-home-gems')?.addEventListener('click', () => {
      this.audio.unlockAndStartBgm();
      this.audio.playClick();
      this.openModal('shop');
    });
    document.getElementById('btn-open-profile')?.addEventListener('click', () => {
      this.audio.unlockAndStartBgm();
      this.audio.playClick();
      this.openModal('profile');
    });
    document.getElementById('btn-close-modal')?.addEventListener('click', () => {
      this.audio.playClick();
      this.infoModal.classList.add('hidden');
    });
    this.infoModal.addEventListener('click', (e) => {
      if (e.target === this.infoModal) this.infoModal.classList.add('hidden');
    });

    // Bottom Home Navigation Tabs
    document.querySelectorAll<HTMLButtonElement>('.nav-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        const name = tab.dataset.tab;
        if (!name || name === 'home') {
          this.infoModal.classList.add('hidden');
          return;
        }
        if (name === 'friends') {
          this.infoModal.classList.add('hidden');
          this.openFriendsListScreen();
          return;
        }
        if (name === 'modes' || name === 'shop' || name === 'ranking' || name === 'profile') {
          this.openModal(name);
        }
      });
    });

    // 2C. FRIENDS LIST SCREEN CONTROLS
    document.getElementById('btn-fl-back')?.addEventListener('click', () => {
      this.audio.playClick();
      this.showScreen('title');
    });
    document.getElementById('btn-fl-room')?.addEventListener('click', () => {
      this.audio.unlockAndStartBgm();
      this.audio.playClick();
      this.openFriendsRoom();
    });
    document.querySelectorAll<HTMLButtonElement>('.friends-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playClick();
        const tab = btn.dataset.ftab as 'friends' | 'requests' | 'add' | undefined;
        if (!tab) return;
        this.friendsTab = tab;
        this.friendsFeedback = { text: '', tone: '' };
        this.renderFriendsListScreen();
      });
    });
    const flSearch = document.getElementById('fl-search-input') as HTMLInputElement | null;
    flSearch?.addEventListener('input', () => {
      this.friendsSearchQuery = flSearch.value;
      this.renderFriendsListScreen();
    });

    // 2A. MATCHMAKING SCREEN CONTROLS
    const cancelMm = () => {
      this.audio.playClick();
      this.mmFoundPending = false;
      this.voice.stop();
      this.net.cancel();
      this.showScreen('title');
    };
    document.getElementById('btn-mm-back')?.addEventListener('click', cancelMm);
    document.getElementById('btn-mm-cancel')?.addEventListener('click', cancelMm);
    document.getElementById('btn-mm-toggle-mode')?.addEventListener('click', () => {
      this.audio.playClick();
      this.selectedMode = this.selectedMode === 'classic' ? 'freestyle' : 'classic';
      this.settings.lastMode = this.selectedMode;
      this.persistSettings();
      this.openMatchmaking();
    });

    // 2B. FRIENDS ROOM CODES CONTROLS
    const closeFriends = () => {
      this.audio.playClick();
      this.voice.stop();
      this.net.cancel();
      this.showScreen('title');
    };
    document.getElementById('btn-fr-back')?.addEventListener('click', closeFriends);
    document.getElementById('btn-fr-cancel')?.addEventListener('click', closeFriends);
    document.getElementById('btn-fr-voice')?.addEventListener('click', () => {
      this.audio.unlockAndStartBgm();
      this.audio.playClick();
      if (!this.net.connected || this.net.opponentIsBot) {
        this.setText('fr-status', 'Connect with a friend in the room first to start voice chat!');
        return;
      }
      this.voice.toggleMic();
    });
    document.getElementById('btn-create-room')?.addEventListener('click', () => {
      this.audio.unlockAndStartBgm();
      this.audio.playClick();
      this.voice.stop();
      this.net.createRoom(this.selectedMode === 'practice' ? 'classic' : this.selectedMode, this.settings.profile);
    });
    document.getElementById('btn-copy-code')?.addEventListener('click', () => {
      this.audio.playClick();
      if (this.net.roomCode && navigator.clipboard) {
        navigator.clipboard.writeText(this.net.roomCode).catch(() => {});
        this.setText('fr-status', `Copied code ${this.net.roomCode}! Share it with your friend.`);
      }
    });
    document.getElementById('btn-join-room')?.addEventListener('click', () => {
      this.audio.unlockAndStartBgm();
      this.audio.playClick();
      this.voice.stop();
      const input = document.getElementById('fr-join-input') as HTMLInputElement;
      if (input) {
        this.net.joinRoom(input.value, this.settings.profile);
      }
    });
    document.getElementById('btn-fr-ready')?.addEventListener('click', () => {
      if (!this.net.connected || !this.net.opponent) return;
      this.audio.unlockAndStartBgm();
      this.audio.playClick();
      const next = !this.net.localReady;
      this.net.setReady(next);
      this.updateFriendsLobbyUI();
      if (this.uiScreen === 'friends' && next && !this.net.opponentReady && this.net.opponent) {
        this.setText(
          'fr-status',
          this.net.localPlayer === 1
            ? `You are READY! Waiting for ${this.net.opponent.name} — or tap START GAME now.`
            : `You are READY! Waiting for ${this.net.opponent.name} to ready up or start.`
        );
      }
    });
    document.getElementById('btn-fr-start')?.addEventListener('click', () => {
      if (!this.net.connected || !this.net.opponent || this.net.localPlayer !== 1) return;
      this.audio.unlockAndStartBgm();
      this.audio.playClick();
      const mode = this.selectedMode === 'practice' ? 'classic' : this.selectedMode;
      this.net.startPrivateMatch(mode);
    });

    // 3. GAMEPLAY CONTROLS
    document.getElementById('btn-game-menu')?.addEventListener('click', () => {
      this.audio.playClick();
      const isMatchInProgress =
        this.uiScreen === 'playing' &&
        !this.rules.winner &&
        this.rules.mode !== 'practice' &&
        this.matchType !== 'practice';
      if (isMatchInProgress) {
        this.openLeaveMatchModal();
      } else {
        this.exitMatchToHome();
      }
    });
    const stayInMatch = () => {
      this.audio.playClick();
      this.closeLeaveMatchModal();
    };
    document.getElementById('btn-leave-stay')?.addEventListener('click', stayInMatch);
    document.getElementById('btn-leave-close')?.addEventListener('click', stayInMatch);
    this.leaveModal.addEventListener('click', (e) => {
      if (e.target === this.leaveModal) stayInMatch();
    });
    document.getElementById('btn-leave-confirm')?.addEventListener('click', () => {
      this.audio.playClick();
      this.exitMatchToHome();
    });
    document.getElementById('btn-game-guide')?.addEventListener('click', () => {
      this.audio.unlockAndStartBgm();
      this.audio.playClick();
      this.settings.aimGuide = !this.settings.aimGuide;
      this.updateToggleLabels();
      this.persistSettings();
    });
    document.getElementById('btn-game-mute')?.addEventListener('click', () => {
      this.audio.unlockAndStartBgm();
      this.settings.sfxMuted = this.audio.toggleSfxMute();
      this.audio.playClick();
      this.updateToggleLabels();
      this.persistSettings();
    });
    document.getElementById('btn-game-music')?.addEventListener('click', () => {
      this.audio.unlockAndStartBgm();
      this.audio.playClick();
      this.settings.musicEnabled = this.audio.toggleMusic();
      if (this.settings.musicEnabled && this.settings.musicVolume <= 0) {
        this.settings.musicVolume = 0.65;
        this.audio.setMusicVolume(this.settings.musicVolume);
      }
      this.updateToggleLabels();
      this.persistSettings();
    });

    // Connection status pills open Settings so players can connect to a live server
    document.getElementById('fr-conn-pill')?.addEventListener('click', () => {
      this.audio.playClick();
      this.openModal('settings');
    });
    document.getElementById('fl-conn-pill')?.addEventListener('click', () => {
      this.audio.playClick();
      this.openModal('settings');
    });

    // Gameplay Voice Chat Mic Toggle
    document.getElementById('btn-voice-mic')?.addEventListener('click', () => {
      this.audio.unlockAndStartBgm();
      this.audio.playClick();
      this.voice.toggleMic();
    });

    // Quick Chat Drawer & Buttons (strictly human-triggered)
    document.getElementById('btn-quick-chat')?.addEventListener('click', () => {
      this.audio.unlockAndStartBgm();
      this.audio.playClick();
      this.chatDrawer.classList.toggle('hidden');
    });
    this.chatDrawer.querySelectorAll<HTMLButtonElement>('[data-chat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const text = btn.dataset.chat;
        if (!text) return;
        this.chatDrawer.classList.add('hidden');
        const sender =
          this.matchType === 'friends' || this.matchType === 'online'
            ? this.net.localPlayer
            : this.matchType === 'ai'
              ? 1
              : this.rules.activePlayer;
        this.showChatBubble(sender, text);
        this.net.sendChat(text);
      });
    });

    // Practice Scenarios
    document.querySelectorAll<HTMLButtonElement>('#practice-bar .chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        const sc = btn.dataset.scenario as 'direct' | 'glancing' | 'break' | 'bank' | 'graze';
        if (sc) this.loadTestScenario(sc);
      });
    });

    // 4. VICTORY / GAME OVER CONTROLS
    document.getElementById('btn-go-home')?.addEventListener('click', () => {
      this.audio.playClick();
      this.voice.stop();
      this.net.cancel();
      this.net.updatePresence('online', this.settings.profile);
      this.showScreen('title');
    });
    document.getElementById('btn-rematch')?.addEventListener('click', () => {
      this.audio.unlockAndStartBgm();
      this.audio.playClick();
      if ((this.matchType === 'friends' || this.matchType === 'online') && this.net.connected && !this.net.opponentIsBot) {
        const btn = document.getElementById('btn-rematch');
        if (btn && btn.textContent?.includes('ACCEPT')) {
          this.net.sendRematchAccept();
          this.startMatch(this.selectedMode, this.matchType);
        } else {
          this.net.sendRematchRequest();
          if (btn) btn.textContent = 'INVITE SENT...';
        }
      } else {
        this.startMatch(this.rules.mode, this.matchType);
      }
    });
  }

  private openModal(kind: 'settings' | 'modes' | 'shop' | 'ranking' | 'profile'): void {
    const title = document.getElementById('modal-title')!;
    const body = document.getElementById('modal-body')!;
    body.innerHTML = '';
    this.modalCard.classList.toggle('shop-modal', kind === 'shop');

    if (kind === 'settings') {
      title.textContent = 'SETTINGS';
      const musicOn = this.audio.isMusicEnabled();
      const musicPct = Math.round(this.audio.getMusicVolume() * 100);
      const sfxMuted = this.audio.isSfxMuted();
      const currentWs = this.settings.wsServerUrl || this.net.getActiveServerUrl();
      const connMode = this.net.getConnectionMode();
      const connText =
        connMode === 'server'
          ? 'Connected to Custom Server'
          : connMode === 'cloud'
            ? 'Auto Cloud Relay Active'
            : connMode === 'connecting'
              ? 'Connecting...'
              : 'Offline / Local Tab Relay';

      body.innerHTML = `
        <div class="setting-row-stack">
          <div class="setting-row-top">
            <span>Lounge Music</span>
            <button class="small-pill-btn ${musicOn ? '' : 'off'}" id="m-toggle-music">${musicOn ? 'ON' : 'OFF'}</button>
          </div>
          <div class="setting-slider-row">
            <span class="setting-slider-label">Volume</span>
            <input
              type="range"
              class="sakura-range"
              id="m-music-vol"
              min="0"
              max="100"
              step="5"
              value="${musicPct}"
              ${musicOn ? '' : 'disabled'}
              aria-label="Lounge Music Volume"
            >
            <span class="setting-slider-val" id="m-music-vol-val">${musicPct}%</span>
          </div>
        </div>
        <div class="setting-row">
          <span>Sound Effects (SFX)</span>
          <button class="small-pill-btn ${sfxMuted ? 'off' : ''}" id="m-toggle-sfx">${sfxMuted ? 'MUTED' : 'ON'}</button>
        </div>
        <div class="setting-row">
          <span>Aim Guide Trajectory</span>
          <button class="small-pill-btn ${this.settings.aimGuide ? '' : 'off'}" id="m-toggle-guide">${this.settings.aimGuide ? 'ON' : 'OFF'}</button>
        </div>
        <div class="setting-row">
          <span>Rule Set</span>
          <button class="small-pill-btn" id="m-toggle-mode">${this.selectedMode.toUpperCase()}</button>
        </div>
        <div class="setting-row-stack">
          <div class="setting-row-top">
            <span>Multiplayer Server (Optional)</span>
            <span style="font-size:11px; color:var(--ink-muted);" id="m-ws-status">${connText}</span>
          </div>
          <div style="display:flex; gap:6px;">
            <input id="m-ws-url" class="friends-search-input" style="min-height:36px; font-size:12px; padding:6px 10px;" placeholder="Blank = Auto Cloud (or wss://...)" value="${escapeHtml(currentWs)}" aria-label="Multiplayer WebSocket Server URL">
            <button class="small-pill-btn" id="m-ws-save">CONNECT</button>
          </div>
        </div>
      `;

      const musicToggleBtn = body.querySelector('#m-toggle-music') as HTMLButtonElement | null;
      const musicSlider = body.querySelector('#m-music-vol') as HTMLInputElement | null;
      const musicVolVal = body.querySelector('#m-music-vol-val') as HTMLElement | null;

      musicToggleBtn?.addEventListener('click', () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        const enabled = this.audio.toggleMusic();
        if (enabled && this.audio.getMusicVolume() <= 0) {
          this.audio.setMusicVolume(0.65);
        }
        this.settings.musicEnabled = enabled;
        this.settings.musicVolume = this.audio.getMusicVolume();
        const pct = Math.round(this.settings.musicVolume * 100);
        musicToggleBtn.textContent = enabled ? 'ON' : 'OFF';
        musicToggleBtn.classList.toggle('off', !enabled);
        if (musicSlider) {
          musicSlider.disabled = !enabled;
          musicSlider.value = String(pct);
        }
        if (musicVolVal) musicVolVal.textContent = `${pct}%`;
        this.updateToggleLabels();
        this.persistSettings();
      });

      musicSlider?.addEventListener('input', () => {
        this.audio.unlockAndStartBgm();
        const pct = Math.max(0, Math.min(100, Number(musicSlider.value) || 0));
        const vol = pct / 100;
        this.audio.setMusicVolume(vol);
        this.settings.musicVolume = vol;
        this.settings.musicEnabled = this.audio.isMusicEnabled();
        if (musicVolVal) musicVolVal.textContent = `${pct}%`;
        if (musicToggleBtn) {
          const on = this.settings.musicEnabled && pct > 0;
          musicToggleBtn.textContent = on ? 'ON' : 'OFF';
          musicToggleBtn.classList.toggle('off', !on);
        }
        this.updateToggleLabels();
      });

      musicSlider?.addEventListener('change', () => {
        this.persistSettings();
      });

      body.querySelector('#m-toggle-sfx')?.addEventListener('click', (e) => {
        const btn = e.currentTarget as HTMLElement;
        const muted = this.audio.toggleSfxMute();
        this.settings.sfxMuted = muted;
        btn.textContent = muted ? 'MUTED' : 'ON';
        btn.classList.toggle('off', muted);
        if (!muted) this.audio.playClick();
        this.updateToggleLabels();
        this.persistSettings();
      });

      body.querySelector('#m-toggle-guide')?.addEventListener('click', (e) => {
        const btn = e.currentTarget as HTMLElement;
        this.audio.playClick();
        this.settings.aimGuide = !this.settings.aimGuide;
        btn.textContent = this.settings.aimGuide ? 'ON' : 'OFF';
        btn.classList.toggle('off', !this.settings.aimGuide);
        this.updateToggleLabels();
        this.persistSettings();
      });

      body.querySelector('#m-toggle-mode')?.addEventListener('click', (e) => {
        this.audio.playClick();
        this.selectedMode = this.selectedMode === 'classic' ? 'freestyle' : 'classic';
        this.settings.lastMode = this.selectedMode;
        (e.currentTarget as HTMLElement).textContent = this.selectedMode.toUpperCase();
        this.persistSettings();
      });

      body.querySelector('#m-ws-save')?.addEventListener('click', () => {
        this.audio.playClick();
        const inp = body.querySelector('#m-ws-url') as HTMLInputElement | null;
        const url = (inp?.value || '').trim();
        this.settings.wsServerUrl = url;
        this.persistSettings();
        this.net.setCustomServerUrl(url);
        const stEl = body.querySelector('#m-ws-status');
        if (stEl) {
          stEl.textContent = url ? 'Connecting...' : 'Switching to Auto Cloud Relay...';
        }
      });
    } else if (kind === 'modes') {
      title.textContent = 'GAME MODES';
      body.innerHTML = `
        <button class="menu-pill-btn tone-gold" id="m-mode-classic">
          <div class="pill-icon-box">⚪</div>
          <div class="pill-copy"><strong>CLASSIC RULES</strong><span>White vs Cocoa + Cover Queen</span></div>
        </button>
        <button class="menu-pill-btn tone-pink" id="m-mode-free">
          <div class="pill-icon-box">⭐</div>
          <div class="pill-copy"><strong>FREESTYLE 120</strong><span>Any coin for points, first to 120!</span></div>
        </button>
        <button class="menu-pill-btn tone-lavender" id="m-mode-prac">
          <div class="pill-icon-box">🧪</div>
          <div class="pill-copy"><strong>SOLO PRACTICE</strong><span>Free board + Physics test shots</span></div>
        </button>
      `;
      body.querySelector('#m-mode-classic')?.addEventListener('click', () => {
        this.audio.playClick();
        this.selectedMode = 'classic';
        this.settings.lastMode = 'classic';
        this.persistSettings();
        this.infoModal.classList.add('hidden');
      });
      body.querySelector('#m-mode-free')?.addEventListener('click', () => {
        this.audio.playClick();
        this.selectedMode = 'freestyle';
        this.settings.lastMode = 'freestyle';
        this.persistSettings();
        this.infoModal.classList.add('hidden');
      });
      body.querySelector('#m-mode-prac')?.addEventListener('click', () => {
        this.audio.playClick();
        this.infoModal.classList.add('hidden');
        this.startMatch('practice', 'practice');
      });
    } else if (kind === 'shop') {
      title.textContent = 'SHOP & INVENTORY';
      this.shopPreviewStriker = this.settings.profile.strikerSkin;
      this.shopPreviewCoinSet = this.settings.profile.coinSet;
      this.shopFeedback = { text: '', tone: '' };
      this.renderShopModalBody(body);
    } else if (kind === 'ranking') {
      title.textContent = 'RANKING';
      const p = this.settings.profile;
      body.innerHTML = `
        <div class="setting-row"><span>Current League</span><strong>${getLeagueName(p.trophies)}</strong></div>
        <div class="setting-row"><span>Rank Trophies</span><strong>🏆 ${formatNum(p.trophies)}</strong></div>
        <div class="setting-row"><span>Matches Won</span><strong>${this.settings.p1Wins}</strong></div>
        <div class="setting-row"><span>Best Freestyle</span><strong>${this.settings.bestFreestyle} pts</strong></div>
      `;
    } else if (kind === 'profile') {
      title.textContent = 'PLAYER PROFILE';
      const p = this.settings.profile;
      const myTag = getFriendTag(p.name, p.tag);
      body.innerHTML = `
        <div class="setting-row">
          <span>Friend Tag</span>
          <div style="display:flex; align-items:center; gap:6px;">
            <strong style="font-family:'CarromDisplay'; color:var(--ink-plum);">${escapeHtml(myTag)}</strong>
            <button class="small-pill-btn" id="m-copy-tag">COPY</button>
          </div>
        </div>
        <div class="setting-row">
          <span>Account ID</span>
          <span style="font-size:11px; color:var(--ink-muted); font-family:monospace;">${escapeHtml(p.id)}</span>
        </div>
        <div class="setting-row">
          <span>Display Name</span>
          <input id="m-name-input" class="room-input" style="max-width:170px; font-size:14px; letter-spacing:0.5px;" maxlength="12" value="${escapeHtml(p.name)}">
        </div>
        <div class="setting-row">
          <span>Avatar</span>
          <div style="display:flex; gap:8px;">
            <button class="small-pill-btn" id="m-av-boy">Boy</button>
            <button class="small-pill-btn" id="m-av-girl">Girl</button>
          </div>
        </div>
        <button class="coral-cta-btn" id="m-save-profile" style="width:100%;">SAVE PROFILE</button>
      `;
      body.querySelector('#m-copy-tag')?.addEventListener('click', () => {
        this.audio.playClick();
        if (navigator.clipboard) {
          navigator.clipboard.writeText(myTag).catch(() => {});
        }
        const btn = body.querySelector('#m-copy-tag');
        if (btn) btn.textContent = 'COPIED!';
      });
      body.querySelector('#m-av-boy')?.addEventListener('click', () => {
        this.audio.playClick();
        this.settings.profile.avatar = 'assets/avatar_boy.png';
        this.updateProfileUI();
      });
      body.querySelector('#m-av-girl')?.addEventListener('click', () => {
        this.audio.playClick();
        this.settings.profile.avatar = 'assets/avatar_girl.png';
        this.updateProfileUI();
      });
      body.querySelector('#m-save-profile')?.addEventListener('click', () => {
        this.audio.playClick();
        const inp = body.querySelector('#m-name-input') as HTMLInputElement;
        if (inp && inp.value.trim()) {
          const cleanName = inp.value
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9_ -]/g, '')
            .replace(/\s+/g, '_')
            .slice(0, 12);
          if (cleanName.length >= 2) {
            this.settings.profile.name = cleanName;
          }
        }
        this.settings.profile.initialized = true;
        this.persistSettings();
        this.updateProfileUI();
        this.net.registerProfile(this.settings.profile, 'online');
        this.infoModal.classList.add('hidden');
      });
    }

    this.infoModal.classList.remove('hidden');
  }

  private renderShopModalBody(body: HTMLElement): void {
    const p = this.settings.profile;
    const isStrikers = this.shopTab === 'strikers';
    const strikerDef = getStrikerDef(this.shopPreviewStriker);
    const coinDef = getCoinSetDef(this.shopPreviewCoinSet);

    const owned = isStrikers
      ? p.unlockedStrikers.includes(strikerDef.id)
      : p.unlockedCoinSets.includes(coinDef.id);
    const equipped = isStrikers
      ? p.strikerSkin === strikerDef.id
      : p.coinSet === coinDef.id;
    const activeItem = isStrikers ? strikerDef : coinDef;

    const renderPips = (val: number) =>
      Array.from({ length: 5 }, (_, i) => `<span class="stat-pip ${i < val ? 'filled' : ''}"></span>`).join('');

    const actionLabel = equipped
      ? '✓ EQUIPPED'
      : owned
        ? 'EQUIP'
        : `BUY ${activeItem.currency === 'gems' ? '♦' : '★'} ${formatNum(activeItem.price)}`;

    body.innerHTML = `
      <div class="shop-header-wallet">
        <span class="currency-pill"><span class="coin-icon">★</span><span>${formatNum(p.coins)}</span></span>
        <span class="currency-pill"><span class="gem-icon">♦</span><span>${formatNum(p.gems)}</span></span>
      </div>

      <div class="shop-tabs">
        <button class="shop-tab-btn ${isStrikers ? 'active' : ''}" id="shop-tab-strikers">⚡ STRIKERS (${STRIKER_CATALOG.length})</button>
        <button class="shop-tab-btn ${!isStrikers ? 'active' : ''}" id="shop-tab-coins">🪙 COIN SETS (${COIN_SET_CATALOG.length})</button>
      </div>

      <div class="shop-preview-card">
        <div class="shop-preview-top">
          <canvas id="shop-preview-canvas"></canvas>
          <div class="shop-preview-info">
            <div class="shop-preview-title-row">
              <span class="shop-preview-name">${activeItem.name}</span>
              <span class="rarity-pill rarity-${activeItem.rarity}">${activeItem.rarity}</span>
            </div>
            <span class="shop-preview-theme">${activeItem.theme}</span>
            ${
              isStrikers
                ? `<span class="shop-perk-badge">✨ ${strikerDef.perkLabel}</span>`
                : `<span class="shop-perk-badge">🎨 Full Board Set: Light • Dark • Queen</span>`
            }
          </div>
        </div>

        ${
          isStrikers
            ? `<div class="shop-stats-row">
                <div class="shop-stat-item"><span>POWER</span><div class="stat-pips">${renderPips(strikerDef.stats.power)}</div></div>
                <div class="shop-stat-item"><span>AIM</span><div class="stat-pips">${renderPips(strikerDef.stats.aim)}</div></div>
                <div class="shop-stat-item"><span>SPIN</span><div class="stat-pips">${renderPips(strikerDef.stats.spin)}</div></div>
              </div>`
            : ''
        }

        <div class="shop-preview-actions">
          <span class="shop-status-msg ${this.shopFeedback.tone}">${
            this.shopFeedback.text ||
            (equipped
              ? 'Active on your carrom board!'
              : owned
                ? 'Unlocked in your collection.'
                : 'Earn Coins & Gems by playing matches!')
          }</span>
          <button class="small-pill-btn" id="shop-primary-action" ${equipped ? 'disabled style="opacity:0.75; cursor:default;"' : ''}>${actionLabel}</button>
        </div>
      </div>

      <div class="shop-items-grid" id="shop-items-grid"></div>
    `;

    // Draw live high-DPI preview canvas
    const prevCanvas = body.querySelector('#shop-preview-canvas') as HTMLCanvasElement | null;
    if (prevCanvas) {
      requestAnimationFrame(() => {
        this.previewRenderer.renderCosmeticPreview(
          prevCanvas,
          this.shopPreviewStriker,
          this.shopPreviewCoinSet,
          isStrikers ? 'striker' : 'coins'
        );
      });
    }

    // Tabs
    body.querySelector('#shop-tab-strikers')?.addEventListener('click', () => {
      this.audio.playClick();
      this.shopTab = 'strikers';
      this.shopFeedback = { text: '', tone: '' };
      this.renderShopModalBody(body);
    });
    body.querySelector('#shop-tab-coins')?.addEventListener('click', () => {
      this.audio.playClick();
      this.shopTab = 'coins';
      this.shopFeedback = { text: '', tone: '' };
      this.renderShopModalBody(body);
    });

    // Primary Buy / Equip button
    body.querySelector('#shop-primary-action')?.addEventListener('click', () => {
      if (isStrikers) {
        this.handleStrikerAction(strikerDef.id, body);
      } else {
        this.handleCoinSetAction(coinDef.id, body);
      }
    });

    // Populate item grid
    const grid = body.querySelector('#shop-items-grid')!;
    if (isStrikers) {
      for (const s of STRIKER_CATALOG) {
        const isOwned = p.unlockedStrikers.includes(s.id);
        const isEq = p.strikerSkin === s.id;
        const isPrev = this.shopPreviewStriker === s.id;
        const card = document.createElement('button');
        card.className = `shop-card ${isPrev ? 'previewing' : ''} ${isEq ? 'equipped' : ''}`;
        const tagClass = isEq ? 'equipped' : isOwned ? 'owned' : s.currency === 'gems' ? 'gems' : '';
        const tagText = isEq
          ? 'EQUIPPED'
          : isOwned
            ? 'OWNED'
            : `${s.currency === 'gems' ? '♦' : '★'} ${formatNum(s.price)}`;
        card.innerHTML = `
          <div class="shop-swatch-row">
            <span class="shop-mini-circle lg" style="background:radial-gradient(circle at 35% 35%, ${s.palette.c0}, ${s.palette.c1} 62%, ${s.palette.c2}); border-color:${s.palette.rim};"></span>
          </div>
          <span class="shop-card-name">${s.name}</span>
          <span class="shop-price-tag ${tagClass}">${tagText}</span>
        `;
        card.addEventListener('click', () => {
          this.audio.playClick();
          this.shopPreviewStriker = s.id;
          this.shopFeedback = { text: '', tone: '' };
          this.renderShopModalBody(body);
        });
        grid.appendChild(card);
      }
    } else {
      for (const c of COIN_SET_CATALOG) {
        const isOwned = p.unlockedCoinSets.includes(c.id);
        const isEq = p.coinSet === c.id;
        const isPrev = this.shopPreviewCoinSet === c.id;
        const card = document.createElement('button');
        card.className = `shop-card ${isPrev ? 'previewing' : ''} ${isEq ? 'equipped' : ''}`;
        const tagClass = isEq ? 'equipped' : isOwned ? 'owned' : c.currency === 'gems' ? 'gems' : '';
        const tagText = isEq
          ? 'EQUIPPED'
          : isOwned
            ? 'OWNED'
            : `${c.currency === 'gems' ? '♦' : '★'} ${formatNum(c.price)}`;
        card.innerHTML = `
          <div class="shop-swatch-row">
            <span class="shop-mini-circle" style="background:radial-gradient(circle at 35% 35%, ${c.light.c0}, ${c.light.c1} 68%, ${c.light.c2}); border-color:${c.light.rim};"></span>
            <span class="shop-mini-circle" style="background:radial-gradient(circle at 35% 35%, ${c.queen.c0}, ${c.queen.c1} 68%, ${c.queen.c2}); border-color:${c.queen.rim};"></span>
            <span class="shop-mini-circle" style="background:radial-gradient(circle at 35% 35%, ${c.dark.c0}, ${c.dark.c1} 68%, ${c.dark.c2}); border-color:${c.dark.rim};"></span>
          </div>
          <span class="shop-card-name">${c.name}</span>
          <span class="shop-price-tag ${tagClass}">${tagText}</span>
        `;
        card.addEventListener('click', () => {
          this.audio.playClick();
          this.shopPreviewCoinSet = c.id;
          this.shopFeedback = { text: '', tone: '' };
          this.renderShopModalBody(body);
        });
        grid.appendChild(card);
      }
    }
  }

  private handleStrikerAction(id: StrikerSkin, body: HTMLElement): void {
    const p = this.settings.profile;
    const def = getStrikerDef(id);
    if (p.unlockedStrikers.includes(id)) {
      this.audio.playClick();
      p.strikerSkin = id;
      this.shopFeedback = { text: `${def.name} equipped!`, tone: 'ok' };
      this.persistSettings();
      this.updateProfileUI();
      this.renderShopModalBody(body);
      return;
    }

    if (def.currency === 'gems') {
      if (p.gems < def.price) {
        this.shopFeedback = { text: `Need ${formatNum(def.price - p.gems)} more ♦ Gems!`, tone: 'err' };
        this.renderShopModalBody(body);
        return;
      }
      p.gems -= def.price;
    } else {
      if (p.coins < def.price) {
        this.shopFeedback = { text: `Need ${formatNum(def.price - p.coins)} more ★ Coins!`, tone: 'err' };
        this.renderShopModalBody(body);
        return;
      }
      p.coins -= def.price;
    }

    p.unlockedStrikers.push(id);
    p.strikerSkin = id;
    this.audio.playVictory();
    this.shopFeedback = { text: `Unlocked & equipped ${def.name}!`, tone: 'ok' };
    this.persistSettings();
    this.updateProfileUI();
    this.renderShopModalBody(body);
  }

  private handleCoinSetAction(id: CoinSetId, body: HTMLElement): void {
    const p = this.settings.profile;
    const def = getCoinSetDef(id);
    if (p.unlockedCoinSets.includes(id)) {
      this.audio.playClick();
      p.coinSet = id;
      this.shopFeedback = { text: `${def.name} coin set equipped!`, tone: 'ok' };
      this.persistSettings();
      this.updateProfileUI();
      this.renderShopModalBody(body);
      return;
    }

    if (def.currency === 'gems') {
      if (p.gems < def.price) {
        this.shopFeedback = { text: `Need ${formatNum(def.price - p.gems)} more ♦ Gems!`, tone: 'err' };
        this.renderShopModalBody(body);
        return;
      }
      p.gems -= def.price;
    } else {
      if (p.coins < def.price) {
        this.shopFeedback = { text: `Need ${formatNum(def.price - p.coins)} more ★ Coins!`, tone: 'err' };
        this.renderShopModalBody(body);
        return;
      }
      p.coins -= def.price;
    }

    p.unlockedCoinSets.push(id);
    p.coinSet = id;
    this.audio.playVictory();
    this.shopFeedback = { text: `Unlocked & equipped ${def.name}!`, tone: 'ok' };
    this.persistSettings();
    this.updateProfileUI();
    this.renderShopModalBody(body);
  }

  private updateVoiceUI(snap: VoiceStateSnapshot): void {
    const isHumanMp =
      (this.matchType === 'online' || this.matchType === 'friends') &&
      this.net.connected &&
      !this.net.opponentIsBot;

    // Gameplay HUD Mic button
    const hudMic = document.getElementById('btn-voice-mic');
    if (hudMic) {
      const showHudMic = this.uiScreen === 'playing' && isHumanMp;
      hudMic.classList.toggle('hidden', !showHudMic);
      hudMic.classList.toggle('mic-live', snap.micOn);
      hudMic.classList.toggle('speaking', snap.localSpeaking);
      hudMic.textContent = snap.micOn ? '🎙️' : '🔇';
      hudMic.title = `Voice Chat: ${snap.statusText}`;
    }

    // Friends Lobby Mic button
    const frMic = document.getElementById('btn-fr-voice');
    const frLabel = document.getElementById('fr-voice-label');
    if (frMic) {
      frMic.classList.toggle('mic-live', snap.micOn);
      frMic.classList.toggle('speaking', snap.localSpeaking);
    }
    if (frLabel) {
      frLabel.textContent = snap.micOn ? (snap.connected ? 'Voice Live' : 'Mic On') : 'Mic Off';
    }

    // Player Avatar Voice / Speaking Indicators
    const v1 = document.getElementById('voice-p1');
    const v2 = document.getElementById('voice-p2');
    const isP1Local = this.net.localPlayer === 1;
    const localBadge = isP1Local ? v1 : v2;
    const remoteBadge = isP1Local ? v2 : v1;

    if (localBadge) {
      const showLocal = this.uiScreen === 'playing' && isHumanMp && snap.micOn;
      localBadge.classList.toggle('visible', showLocal);
      localBadge.classList.toggle('speaking', showLocal && snap.localSpeaking);
      localBadge.textContent = '🎙';
    }
    if (remoteBadge) {
      const showRemote = this.uiScreen === 'playing' && isHumanMp && (snap.remoteMicOn || snap.remoteSpeaking);
      remoteBadge.classList.toggle('visible', showRemote);
      remoteBadge.classList.toggle('speaking', showRemote && snap.remoteSpeaking);
      remoteBadge.textContent = '🔊';
    }

    // Gently duck lounge music whenever WebRTC voice chat is live or speaking
    const voiceActive =
      isHumanMp && (snap.micOn || snap.connected || snap.localSpeaking || snap.remoteSpeaking);
    this.audio.setVoiceDucking(voiceActive);
  }

  private openMatchmaking(): void {
    const mode = this.selectedMode === 'practice' ? 'classic' : this.selectedMode;
    this.selectedMode = mode;
    this.matchType = 'online';
    this.mmFoundPending = false;
    this.mmCountdown = 0;

    this.setText('mm-mode-title', mode === 'classic' ? 'CLASSIC MATCH' : 'FREESTYLE MATCH');
    this.setText('mm-rules-pill', mode === 'classic' ? '🎯 CLASSIC RULES' : '⭐ FREESTYLE 120');
    this.setText('mm-p1-name', this.settings.profile.name);
    this.setText('mm-p1-lvl', String(this.settings.profile.level));
    const p1Img = document.getElementById('mm-p1-avatar') as HTMLImageElement;
    if (p1Img) p1Img.src = this.settings.profile.avatar;

    const p2Box = document.getElementById('mm-p2-box')!;
    p2Box.className = 'vs-avatar-box mystery';
    p2Box.innerHTML = '?';
    this.setText('mm-p2-name', 'FINDING...');
    this.setText('mm-p2-tag', 'ONLINE');
    this.setText('mm-ring-label', 'SEARCHING...');
    this.setText('mm-status', 'Connecting to the best match for your rank...');

    this.showScreen('matchmaking');
    this.net.startMatchmaking(mode, this.settings.profile);
  }

  private renderMatchmakingFound(opp: OpponentInfo, _isBot: boolean): void {
    const p2Box = document.getElementById('mm-p2-box')!;
    p2Box.className = 'vs-avatar-box';
    p2Box.innerHTML = `<img src="${opp.avatar}" alt="${opp.name}"><span class="lvl-star">${opp.level}</span>`;
    this.setText('mm-p2-name', opp.name);
    this.setText('mm-p2-tag', 'MATCHED!');
    this.setText('mm-ring-label', 'FOUND!');
    this.setText('mm-status', `Matched with ${opp.name}! Starting game...`);
  }

  private openFriendsRoom(): void {
    this.matchType = 'friends';
    const mode = this.selectedMode === 'practice' ? 'classic' : this.selectedMode;
    this.showScreen('friends');
    this.net.createRoom(mode, this.settings.profile);
    this.updateFriendsLobbyUI();
  }

  private openFriendsListScreen(): void {
    this.friendsTab = 'friends';
    this.friendsSearchQuery = '';
    this.friendsFeedback = { text: '', tone: '' };
    const searchEl = document.getElementById('fl-search-input') as HTMLInputElement | null;
    if (searchEl) searchEl.value = '';
    this.showScreen('friends-list');
    this.renderFriendsListScreen();
  }

  private updateFriendsBadge(): void {
    const reqCount = this.settings.friendRequests.length;
    const homeBadge = document.getElementById('home-friends-badge');
    if (homeBadge) {
      homeBadge.textContent = String(reqCount);
      homeBadge.classList.toggle('hidden', reqCount === 0);
    }
    const tabReq = document.getElementById('fl-count-requests');
    if (tabReq) {
      tabReq.textContent = String(reqCount);
      tabReq.classList.toggle('alert', reqCount > 0);
    }
    const tabFriends = document.getElementById('fl-count-friends');
    if (tabFriends) {
      tabFriends.textContent = String(this.settings.friends.length);
    }
  }

  private inviteFriendToPlay(friend: FriendEntry): void {
    this.audio.unlockAndStartBgm();
    this.audio.playChatPop();
    this.matchType = 'friends';
    const mode = this.selectedMode === 'practice' ? 'classic' : this.selectedMode;
    this.showScreen('friends');
    const code = this.net.createRoom(mode, this.settings.profile);
    this.net.sendFriendInvite(friend.id, mode, this.settings.profile);
    if (navigator.clipboard) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    this.setText(
      'fr-status',
      `Live invite sent to ${friend.name}! Room code ${code} copied — waiting for them to join.`
    );
    this.updateFriendsLobbyUI();
  }

  private searchRealPlayers(rawQuery: string): void {
    const q = rawQuery.trim().toUpperCase();
    this.userSearchQuery = q;
    if (q.length < 2) {
      this.userSearchResults = [];
      this.friendsFeedback = { text: 'Enter at least 2 characters (name or Name#Tag).', tone: 'err' };
      this.renderFriendsListScreen();
      return;
    }
    this.friendsFeedback = { text: `Searching real players for "${q}"...`, tone: '' };
    this.renderFriendsListScreen();
    this.net.searchUsers(q);
  }

  private sendRealFriendRequestByQuery(rawQuery: string): void {
    const q = rawQuery.trim().toUpperCase();
    if (q.length < 2) {
      this.friendsFeedback = { text: 'Enter a real player Name or Name#Tag.', tone: 'err' };
      this.renderFriendsListScreen();
      return;
    }
    const myTag = getFriendTag(this.settings.profile.name, this.settings.profile.tag).toUpperCase();
    if (q === myTag || q === this.settings.profile.name.toUpperCase()) {
      this.friendsFeedback = { text: "That's your own Friend Tag!", tone: 'err' };
      this.renderFriendsListScreen();
      return;
    }
    this.net.sendFriendRequest({ targetQuery: q });
  }

  private acceptFriendRequest(reqId: string): void {
    const idx = this.settings.friendRequests.findIndex((r) => r.id === reqId);
    if (idx === -1) return;
    const req = this.settings.friendRequests[idx];
    this.settings.friendRequests.splice(idx, 1);

    if (!this.settings.friends.some((f) => f.id === req.fromId)) {
      this.settings.friends.push({
        id: req.fromId || req.id,
        tag: req.tag,
        name: req.name,
        avatar: req.avatar,
        level: req.level,
        trophies: req.trophies,
        status: 'online',
        statusDetail: 'Online Now',
      });
    }

    this.net.acceptFriendRequest(req);
    this.audio.playVictory();
    this.friendsFeedback = { text: `Accepted ${req.name}! You can now invite them to play.`, tone: 'ok' };
    this.persistSettings();
    this.updateFriendsBadge();
    this.renderFriendsListScreen();
  }

  private declineFriendRequest(reqId: string): void {
    const idx = this.settings.friendRequests.findIndex((r) => r.id === reqId);
    if (idx === -1) return;
    const req = this.settings.friendRequests[idx];
    this.settings.friendRequests.splice(idx, 1);
    this.net.declineFriendRequest(req);
    this.audio.playClick();
    this.friendsFeedback = { text: `Declined friend request from ${req.name}.`, tone: '' };
    this.persistSettings();
    this.updateFriendsBadge();
    this.renderFriendsListScreen();
  }

  private removeFriend(friendId: string): void {
    const idx = this.settings.friends.findIndex((f) => f.id === friendId);
    if (idx === -1) return;
    const removed = this.settings.friends[idx];
    this.settings.friends.splice(idx, 1);
    this.net.removeFriend(friendId);
    this.audio.playClick();
    this.friendsFeedback = { text: `Removed ${removed.name} from Friends.`, tone: '' };
    this.persistSettings();
    this.updateFriendsBadge();
    this.renderFriendsListScreen();
  }

  private renderFriendsListScreen(): void {
    this.updateFriendsBadge();
    this.updateConnectionPills(this.net.getConnectionMode());

    document.querySelectorAll<HTMLButtonElement>('.friends-tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.ftab === this.friendsTab);
    });

    const toolbar = document.getElementById('fl-toolbar');
    if (toolbar) {
      toolbar.style.display = this.friendsTab === 'friends' ? 'flex' : 'none';
    }

    const fb = document.getElementById('fl-feedback');
    if (fb) {
      fb.textContent = this.friendsFeedback.text;
      fb.className = `friends-feedback ${this.friendsFeedback.tone}`;
    }

    const listEl = document.getElementById('fl-list-container');
    if (!listEl) return;
    listEl.innerHTML = '';

    if (this.friendsTab === 'friends') {
      const sorted = sortFriendsByStatus(this.settings.friends);
      const onlineCount = sorted.filter((f) => f.status === 'online').length;
      const inMatchCount = sorted.filter((f) => f.status === 'in-match').length;
      const offlineCount = sorted.filter((f) => f.status === 'offline').length;

      const summary = document.getElementById('fl-status-summary');
      if (summary) {
        summary.innerHTML = `
          <span class="status-summary-item"><span class="status-dot online"></span>${onlineCount} Online</span>
          <span class="status-summary-item"><span class="status-dot in-match"></span>${inMatchCount} In-Match</span>
          <span class="status-summary-item"><span class="status-dot offline"></span>${offlineCount} Offline</span>
        `;
      }

      const q = this.friendsSearchQuery.trim().toLowerCase();
      const filtered = q
        ? sorted.filter((f) => f.name.toLowerCase().includes(q))
        : sorted;

      if (filtered.length === 0) {
        listEl.innerHTML = `
          <div class="friends-empty-state">
            ${q ? `No friends match "${escapeHtml(this.friendsSearchQuery.trim())}".` : 'No friends added yet. Open "+ Add" to search real players by Name#Tag!'}
          </div>
        `;
        return;
      }

      for (const friend of filtered) {
        const card = document.createElement('div');
        card.className = `friend-card status-${friend.status}`;
        const statusLabel =
          friend.status === 'online'
            ? 'Online'
            : friend.status === 'in-match'
              ? 'In-Match'
              : 'Offline';
        const detail = friend.statusDetail ? ` • ${escapeHtml(friend.statusDetail)}` : '';
        const tagSuffix = friend.tag ? `#${escapeHtml(friend.tag)}` : '';

        card.innerHTML = `
          <div class="friend-avatar-wrap">
            <img src="${friend.avatar}" alt="${escapeHtml(friend.name)}">
            <span class="friend-status-ring ${friend.status}" title="${statusLabel}"></span>
            <span class="lvl-star">${friend.level}</span>
          </div>
          <div class="friend-meta">
            <div class="friend-name-row">
              <span class="friend-name">${escapeHtml(friend.name)}${tagSuffix}</span>
              <span class="friend-status-pill ${friend.status}">
                <span class="status-dot ${friend.status}"></span>${statusLabel}
              </span>
            </div>
            <div class="friend-sub">🏆 ${formatNum(friend.trophies)}${detail}</div>
          </div>
          <div class="friend-actions">
            ${
              friend.status === 'online'
                ? `<button class="invite-play-btn" data-invite="${friend.id}">Invite</button>`
                : ''
            }
            <button class="ghost-icon-btn" data-remove="${friend.id}" title="Remove Friend" aria-label="Remove ${escapeHtml(friend.name)}">✕</button>
          </div>
        `;

        card.querySelector('[data-invite]')?.addEventListener('click', () => {
          this.inviteFriendToPlay(friend);
        });
        card.querySelector('[data-remove]')?.addEventListener('click', () => {
          this.removeFriend(friend.id);
        });

        listEl.appendChild(card);
      }
      return;
    }

    if (this.friendsTab === 'requests') {
      if (this.settings.friendRequests.length === 0) {
        listEl.innerHTML = `
          <div class="friends-empty-state">
            No incoming friend requests right now. Share your Friend Tag from "+ Add" so real friends can add you!
          </div>
        `;
        return;
      }

      for (const req of this.settings.friendRequests) {
        const card = document.createElement('div');
        card.className = 'friend-card';
        const tagSuffix = req.tag ? `#${escapeHtml(req.tag)}` : '';
        card.innerHTML = `
          <div class="friend-avatar-wrap">
            <img src="${req.avatar}" alt="${escapeHtml(req.name)}">
            <span class="lvl-star">${req.level}</span>
          </div>
          <div class="friend-meta">
            <div class="friend-name-row">
              <span class="friend-name">${escapeHtml(req.name)}${tagSuffix}</span>
              <span class="friend-status-pill online">Request</span>
            </div>
            <div class="friend-sub">🏆 ${formatNum(req.trophies)}${req.note ? ` • "${escapeHtml(req.note)}"` : ''}</div>
          </div>
          <div class="friend-actions">
            <button class="accept-req-btn" data-accept="${req.id}">Accept</button>
            <button class="ghost-icon-btn" data-decline="${req.id}" title="Decline Request" aria-label="Decline ${escapeHtml(req.name)}">✕</button>
          </div>
        `;
        card.querySelector('[data-accept]')?.addEventListener('click', () => {
          this.acceptFriendRequest(req.id);
        });
        card.querySelector('[data-decline]')?.addEventListener('click', () => {
          this.declineFriendRequest(req.id);
        });
        listEl.appendChild(card);
      }
      return;
    }

    // "+ Add" Tab: Own Unique Friend Tag + Real Player Search & Friend Request
    const myTag = getFriendTag(this.settings.profile.name, this.settings.profile.tag);
    const tagCard = document.createElement('div');
    tagCard.className = 'friend-tag-card';
    tagCard.innerHTML = `
      <div>
        <div style="font-size:11px; font-weight:700; color:var(--ink-muted);">YOUR UNIQUE FRIEND TAG</div>
        <div style="font-family:'CarromDisplay'; font-size:18px; color:var(--ink-plum); letter-spacing:0.6px;">${escapeHtml(myTag)}</div>
      </div>
      <button class="small-pill-btn" id="btn-copy-my-tag">COPY TAG</button>
    `;
    tagCard.querySelector('#btn-copy-my-tag')?.addEventListener('click', () => {
      this.audio.playClick();
      if (navigator.clipboard) {
        navigator.clipboard.writeText(myTag).catch(() => {});
      }
      this.friendsFeedback = { text: `Copied your Friend Tag: ${myTag}`, tone: 'ok' };
      this.renderFriendsListScreen();
    });
    listEl.appendChild(tagCard);

    const addBox = document.createElement('div');
    addBox.className = 'room-panel';
    addBox.innerHTML = `
      <strong style="font-family:'CarromDisplay'; font-size:15px; color:var(--ink-plum);">FIND REAL PLAYERS</strong>
      <div class="friends-search-row">
        <input
          class="friends-search-input"
          id="fl-add-input"
          type="text"
          maxlength="24"
          value="${escapeHtml(this.userSearchQuery)}"
          placeholder="Enter Name or Name#Tag..."
          aria-label="Search real players"
        >
        <button class="small-pill-btn" id="btn-fl-search-real">SEARCH</button>
        <button class="small-pill-btn" id="btn-fl-add-submit">REQUEST</button>
      </div>
    `;
    const addInput = addBox.querySelector('#fl-add-input') as HTMLInputElement | null;
    addBox.querySelector('#btn-fl-search-real')?.addEventListener('click', () => {
      this.audio.playClick();
      this.searchRealPlayers(addInput?.value || '');
    });
    addBox.querySelector('#btn-fl-add-submit')?.addEventListener('click', () => {
      this.audio.playClick();
      this.sendRealFriendRequestByQuery(addInput?.value || '');
    });
    addInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        this.searchRealPlayers(addInput.value);
      }
    });
    listEl.appendChild(addBox);

    if (this.userSearchResults.length > 0) {
      const heading = document.createElement('div');
      heading.style.cssText =
        "font-family:'CarromDisplay'; font-size:13px; color:var(--ink-muted); letter-spacing:0.6px; padding:4px 4px 0;";
      heading.textContent = 'REAL PLAYERS FOUND';
      listEl.appendChild(heading);

      for (const player of this.userSearchResults) {
        const card = document.createElement('div');
        card.className = `friend-card status-${player.status}`;
        const statusLabel =
          player.status === 'online'
            ? 'Online'
            : player.status === 'in-match'
              ? 'In-Match'
              : 'Offline';
        const isAlreadyFriend =
          player.alreadyFriend || this.settings.friends.some((f) => f.id === player.id);

        card.innerHTML = `
          <div class="friend-avatar-wrap">
            <img src="${player.avatar}" alt="${escapeHtml(player.name)}">
            <span class="friend-status-ring ${player.status}"></span>
            <span class="lvl-star">${player.level}</span>
          </div>
          <div class="friend-meta">
            <div class="friend-name-row">
              <span class="friend-name">${escapeHtml(player.name)}#${escapeHtml(player.tag)}</span>
              <span class="friend-status-pill ${player.status}">
                <span class="status-dot ${player.status}"></span>${statusLabel}
              </span>
            </div>
            <div class="friend-sub">🏆 ${formatNum(player.trophies)}</div>
          </div>
          <div class="friend-actions">
            ${
              isAlreadyFriend
                ? `<span class="friend-status-pill online">Friends</span>`
                : player.requestPending
                  ? `<span class="friend-status-pill in-match">Sent</span>`
                  : `<button class="small-pill-btn" data-req-id="${escapeHtml(player.id)}">Send Request</button>`
            }
          </div>
        `;
        card.querySelector('[data-req-id]')?.addEventListener('click', () => {
          this.audio.playClick();
          this.net.sendFriendRequest({ targetId: player.id });
        });
        listEl.appendChild(card);
      }
    } else {
      const tip = document.createElement('div');
      tip.className = 'friends-empty-state';
      tip.textContent =
        this.net.isOnlineCrossDevice()
          ? 'Only real online players appear here. Ask your friend to open Carrom Duo and search by their Name or Name#Tag to send a live friend request.'
          : 'Connecting to the online relay... Once connected, search by your friend’s Name or Name#Tag to add them across devices.';
      listEl.appendChild(tip);
    }
  }

  private updateFriendsLobbyUI(): void {
    this.setText('fr-p1-name', this.settings.profile.name);
    this.setText('fr-p1-lvl', String(this.settings.profile.level));
    const p1Img = document.getElementById('fr-p1-avatar') as HTMLImageElement;
    if (p1Img) p1Img.src = this.settings.profile.avatar;

    const p1ReadyEl = document.getElementById('fr-p1-ready');
    const p2ReadyEl = document.getElementById('fr-p2-ready');
    const readyBtn = document.getElementById('btn-fr-ready') as HTMLButtonElement | null;
    const startBtn = document.getElementById('btn-fr-start') as HTMLButtonElement | null;
    const p2Box = document.getElementById('fr-p2-box')!;

    if (this.net.connected && this.net.opponent) {
      p2Box.className = 'vs-avatar-box';
      p2Box.innerHTML = `<img src="${this.net.opponent.avatar}" alt="${this.net.opponent.name}"><span class="lvl-star">${this.net.opponent.level}</span>`;
      this.setText('fr-p2-name', this.net.opponent.name);

      if (p1ReadyEl) {
        p1ReadyEl.textContent = this.net.localReady ? 'READY!' : 'NOT READY';
        p1ReadyEl.classList.toggle('ready', this.net.localReady);
      }
      if (p2ReadyEl) {
        p2ReadyEl.textContent = this.net.opponentReady ? 'READY!' : 'JOINED';
        p2ReadyEl.classList.toggle('ready', this.net.opponentReady);
      }
      if (readyBtn) {
        readyBtn.disabled = false;
        readyBtn.classList.toggle('is-ready', this.net.localReady);
        readyBtn.textContent = this.net.localReady ? '✓ READY' : 'READY!';
      }
      if (startBtn) {
        startBtn.classList.remove('hidden');
        const isHost = this.net.localPlayer === 1;
        startBtn.disabled = !isHost;
        startBtn.textContent = isHost ? '▶ START GAME' : 'WAITING HOST...';
      }
    } else {
      p2Box.className = 'vs-avatar-box mystery';
      p2Box.innerHTML = '?';
      this.setText('fr-p2-name', 'WAITING...');
      if (p1ReadyEl) {
        p1ReadyEl.textContent = 'HOSTING';
        p1ReadyEl.classList.remove('ready');
      }
      if (p2ReadyEl) {
        p2ReadyEl.textContent = 'INVITE FRIEND';
        p2ReadyEl.classList.remove('ready');
      }
      if (readyBtn) {
        readyBtn.disabled = true;
        readyBtn.classList.remove('is-ready');
        readyBtn.textContent = 'READY!';
      }
      if (startBtn) {
        startBtn.classList.add('hidden');
        startBtn.disabled = true;
        startBtn.textContent = '▶ START GAME';
      }
    }
  }

  private canLocalPlayerAct(): boolean {
    if (this.uiScreen !== 'playing' || this.phase !== 'aiming') return false;
    if (this.isLeaveModalOpen()) return false;
    if (this.matchType === 'local' || this.matchType === 'practice') return true;
    if (this.matchType === 'ai') return this.rules.activePlayer === 1;
    // Online / Friends: only act when activePlayer matches localPlayer
    return this.rules.activePlayer === this.net.localPlayer;
  }

  /**
   * Direct Touch-and-Drag Striker Positioning & Pull-Back Aiming (NO bottom slider!).
   * - Touch/drag striker horizontally along baseline -> smoothly slides striker.
   * - Pull away from striker -> seamlessly aims & flicks on release.
   * - Tap/drag anywhere else on active baseline -> jumps/slides striker there.
   */
  private bindCanvasInput(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.canLocalPlayerAct()) return;
      if (this.activePointerId !== null) return;
      this.audio.unlockAndStartBgm();
      this.chatDrawer.classList.add('hidden');

      const pt = this.renderer.clientToBoard(e.clientX, e.clientY);
      const striker = this.world.getStriker();
      if (!striker || !striker.active) return;

      const distToStriker = Math.hypot(pt.x - striker.x, pt.y - striker.y);
      const baseY = this.getActiveBaselineY();

      if (distToStriker <= striker.radius * 2.6) {
        // Touching the striker itself: decide slide vs aim dynamically on movement!
        this.activePointerId = e.pointerId;
        this.dragStartBoard = { x: pt.x, y: pt.y };
        this.dragMode = 'pending';
        this.canvas.setPointerCapture(e.pointerId);
      } else if (
        Math.abs(pt.y - baseY) <= 0.085 &&
        pt.x >= this.world.cfg.baselineMinX - 0.07 &&
        pt.x <= this.world.cfg.baselineMaxX + 0.07
      ) {
        // Direct touch/drag anywhere along the active baseline to position striker
        this.activePointerId = e.pointerId;
        this.dragMode = 'slide';
        this.canvas.setPointerCapture(e.pointerId);
        this.setStrikerPosition(pt.x, true);
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.activePointerId) return;
      const pt = this.renderer.clientToBoard(e.clientX, e.clientY);
      const striker = this.world.getStriker();
      if (!striker) return;

      if (this.dragMode === 'pending') {
        const dx = pt.x - this.dragStartBoard.x;
        const dy = pt.y - this.dragStartBoard.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 0.011) return;

        const placementOk = isStrikerPlacementValid(
          this.world.pieces,
          striker.x,
          striker.y,
          this.world.cfg
        );

        // If moving predominantly horizontally along the baseline (or striker is blocked), enter SLIDE mode!
        if (!placementOk || (Math.abs(dy) < 0.032 && Math.abs(dx) > Math.abs(dy) * 1.18)) {
          this.dragMode = 'slide';
          this.setStrikerPosition(pt.x, true);
        } else {
          this.dragMode = 'aim';
          this.updateAimFromPoint(pt.x, pt.y);
        }
        return;
      }

      if (this.dragMode === 'slide') {
        this.setStrikerPosition(pt.x, true);
      } else if (this.dragMode === 'aim') {
        this.updateAimFromPoint(pt.x, pt.y);
      }
    });

    const endDrag = (e: PointerEvent) => {
      if (e.pointerId !== this.activePointerId) return;
      if (this.dragMode === 'aim') {
        if (this.aim.valid) {
          this.fireStriker(this.aim.angle, this.aim.power, true);
        }
        this.aim.dragging = false;
        this.aim.valid = false;
        this.aim.power = 0;
        this.powerFill.style.height = '0%';
      }
      this.dragMode = 'none';
      this.activePointerId = null;
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };

    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);

    // Optional desktop keyboard accessibility (Left/Right/A/D to position striker, Space to flick)
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isLeaveModalOpen()) {
        this.audio.playClick();
        this.closeLeaveMatchModal();
        return;
      }
      if (!this.canLocalPlayerAct()) return;
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const striker = this.world.getStriker();
      if (!striker || !striker.active) return;

      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        this.audio.unlockAndStartBgm();
        this.setStrikerPosition(striker.x - 0.035, true);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        this.audio.unlockAndStartBgm();
        this.setStrikerPosition(striker.x + 0.035, true);
      } else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        this.audio.unlockAndStartBgm();
        const dir = this.rules.activePlayer === 1 ? -Math.PI / 2 : Math.PI / 2;
        this.fireStriker(dir, 0.78, true);
      }
    });
  }

  private getActiveBaselineY(): number {
    return this.rules.activePlayer === 1
      ? this.world.cfg.baselineY1
      : this.world.cfg.baselineY2;
  }

  private setStrikerPosition(rawX: number, broadcast = false): void {
    const striker = this.world.getStriker();
    if (!striker) return;
    const cfg = this.world.cfg;
    const x = Math.max(cfg.baselineMinX, Math.min(cfg.baselineMaxX, rawX));
    striker.x = x;
    striker.y = this.getActiveBaselineY();
    striker.vx = 0;
    striker.vy = 0;
    striker.active = true;
    striker.pocketing = null;

    if (broadcast) {
      const now = performance.now();
      if (now - this.lastStrikerSendMs > 45) {
        this.lastStrikerSendMs = now;
        this.net.sendStrikerMove(x);
      }
    }
  }

  private updateAimFromPoint(px: number, py: number): void {
    const striker = this.world.getStriker();
    if (!striker) return;
    const dx = striker.x - px;
    const dy = striker.y - py;
    const dist = Math.hypot(dx, dy);
    const maxPull = this.world.cfg.maxPullDist;
    const clampedDist = Math.min(dist, maxPull);

    const angle = dist > 1e-5 ? Math.atan2(dy, dx) : -Math.PI / 2;
    const power = Math.min(1, clampedDist / maxPull);
    const valid = dist >= this.world.cfg.minPullDist;

    this.aim = {
      dragging: true,
      pullX: striker.x - Math.cos(angle) * clampedDist,
      pullY: striker.y - Math.sin(angle) * clampedDist,
      angle,
      power,
      valid,
    };
    this.powerFill.style.height = `${Math.round((valid ? power : 0) * 100)}%`;
  }

  public fireStriker(angleRad: number, power01: number, broadcast = false): boolean {
    if (this.uiScreen !== 'playing' || this.phase !== 'aiming') return false;
    const striker = this.world.getStriker();
    if (!striker || !striker.active) return false;
    if (!isStrikerPlacementValid(this.world.pieces, striker.x, striker.y, this.world.cfg)) {
      return false;
    }

    const strikerDef = getStrikerDef(this.settings.profile.strikerSkin);
    const p = Math.max(0.08, Math.min(1, power01));
    const speed =
      this.world.cfg.maxStrikerSpeed *
      strikerDef.powerMult *
      (0.14 + 0.86 * Math.pow(p, 1.18));
    striker.vx = Math.cos(angleRad) * speed;
    striker.vy = Math.sin(angleRad) * speed;
    striker.angVel = (Math.random() - 0.5) * 4 * p * strikerDef.spinMult;

    this.pocketedThisShot = [];
    this.phase = 'moving';
    this.settleTimer = 0;
    this.powerFill.style.height = '0%';
    this.turnSeq++;

    if (broadcast && (this.matchType === 'online' || this.matchType === 'friends')) {
      this.net.sendShot({
        strikerX: striker.x,
        angle: angleRad,
        power: p,
        turnSeq: this.turnSeq,
        sender: this.rules.activePlayer,
      });
    }

    this.audio.playFlick(p);
    this.renderer.spawnCollisionParticles(striker.x, striker.y, speed * 0.45, 'cushion');
    this.updateHUD();
    return true;
  }

  private applyRemoteShot(shot: ShotPacket): void {
    if (this.uiScreen !== 'playing' || this.phase !== 'aiming') return;
    this.setStrikerPosition(shot.strikerX, false);
    this.fireStriker(shot.angle, shot.power, false);
  }

  private applyStateSync(sync: StateSyncPacket): void {
    if (this.uiScreen !== 'playing') return;
    // Reconcile piece positions & rules after remote turn settles
    for (const sp of sync.pieces) {
      const local = this.world.pieces.find((p) => p.id === sp.id);
      if (local) {
        local.x = sp.x;
        local.y = sp.y;
        local.vx = 0;
        local.vy = 0;
        local.active = sp.active;
        local.pocketing = null;
      }
    }
    this.rules = { ...sync.rules };
    this.updateHUD();
  }

  public startMatch(mode: GameMode, matchType: MatchType = this.matchType): void {
    this.selectedMode = mode;
    this.matchType = matchType;
    this.rules = createInitialRulesState(mode);
    this.world.resetRack();
    this.phase = 'aiming';
    this.pocketedThisShot = [];
    this.accumulator = 0;
    this.settleTimer = 0;
    this.turnSeq = 0;
    this.turnTimer = this.turnDuration;
    this.aiPendingPlan = null;
    this.powerFill.style.height = '0%';
    this.clearChatBubbles();

    // Activate WebRTC voice session only for live human multiplayer
    const isHumanMp =
      (matchType === 'online' || matchType === 'friends') &&
      this.net.connected &&
      !this.net.opponentIsBot;
    if (isHumanMp) {
      this.voice.setSessionActive(true, this.net.localPlayer === 1);
    } else {
      this.voice.stop();
    }

    const rematchBtn = document.getElementById('btn-rematch');
    if (rematchBtn) rematchBtn.textContent = '↻ REMATCH!';

    this.practiceBar.classList.toggle('visible', mode === 'practice');
    this.net.updatePresence('in-match', this.settings.profile);
    this.showScreen('playing');
    this.resetStrikerForActivePlayer();
    this.updateHUD();
    this.showBanner(this.rules.lastBanner, this.rules.lastBannerTone);
    this.scheduleAiIfNeeded();
  }

  public loadTestScenario(name: 'direct' | 'glancing' | 'break' | 'bank' | 'graze'): void {
    if (this.uiScreen !== 'playing') {
      this.startMatch('practice', 'practice');
    }
    this.world.loadTestScenario(name);
    this.phase = 'aiming';
    this.pocketedThisShot = [];
    this.resetStrikerForActivePlayer();
    this.updateHUD();
    const labels: Record<typeof name, string> = {
      break: 'Loaded: Traditional 19-Coin Rack',
      direct: 'Test: Direct Head-On Momentum Transfer',
      glancing: 'Test: 35° Glancing Cut Shot',
      bank: 'Test: Cushion Rebound Bank Shot',
      graze: 'Test: Pocket Edge vs Clean Capture',
    };
    this.showBanner(labels[name], 'info');
  }

  private resetStrikerForActivePlayer(): void {
    const baseY = this.getActiveBaselineY();
    const legalX = findLegalStrikerX(this.world.pieces, baseY, 0.5, this.world.cfg);
    this.setStrikerPosition(legalX, false);
    this.turnTimer = this.turnDuration;
  }

  private isAiTurn(): boolean {
    if (this.uiScreen !== 'playing' || this.phase !== 'aiming') return false;
    if (this.matchType === 'ai' && this.rules.activePlayer === 2) return true;
    if (this.matchType === 'online' && this.net.opponentIsBot && this.rules.activePlayer === 2) {
      return true;
    }
    return false;
  }

  private scheduleAiIfNeeded(): void {
    if (!this.isAiTurn()) {
      this.aiPendingPlan = null;
      return;
    }
    const striker = this.world.getStriker();
    this.aiSlideStartX = striker?.x ?? 0.5;
    this.aiSlideProgress = 0;
    this.aiThinkTimer = 0.75 + Math.random() * 0.55;
    this.aiPendingPlan = computeAiShot(
      this.world,
      this.rules,
      this.rules.activePlayer,
      this.matchType === 'online' ? 0.8 : 0.74
    );
  }

  private stepSimulation(dt: number): void {
    // Drive matchmaking found countdown deterministically
    if (this.uiScreen === 'matchmaking' && this.mmFoundPending) {
      this.mmCountdown -= dt;
      if (this.mmCountdown <= 0) {
        this.mmFoundPending = false;
        this.startMatch(this.selectedMode, 'online');
      }
      return;
    }

    const pauseOfflineTimers =
      this.isLeaveModalOpen() &&
      (this.matchType === 'ai' || this.matchType === 'local' || this.net.opponentIsBot);

    // Turn timer in Online / Friends / AI modes
    if (
      !pauseOfflineTimers &&
      this.uiScreen === 'playing' &&
      this.phase === 'aiming' &&
      (this.matchType === 'online' || this.matchType === 'friends' || this.matchType === 'ai')
    ) {
      this.turnTimer = Math.max(0, this.turnTimer - dt);
      this.updateTimerUI();
      if (this.turnTimer <= 0 && this.canLocalPlayerAct()) {
        // Auto-switch turn on timeout
        this.rules.activePlayer = this.rules.activePlayer === 1 ? 2 : 1;
        this.resetStrikerForActivePlayer();
        this.showBanner('Time up! Turn switched.', 'foul');
        this.updateHUD();
        this.scheduleAiIfNeeded();
      }
    }

    // AI smooth striker slide & shot execution
    if (!pauseOfflineTimers && this.isAiTurn() && this.aiPendingPlan) {
      this.aiSlideProgress = Math.min(1, this.aiSlideProgress + dt * 1.9);
      const ease = 1 - Math.pow(1 - this.aiSlideProgress, 3);
      const curX = this.aiSlideStartX + (this.aiPendingPlan.strikerX - this.aiSlideStartX) * ease;
      this.setStrikerPosition(curX, false);

      this.aiThinkTimer -= dt;
      if (this.aiThinkTimer <= 0 && this.aiSlideProgress >= 1) {
        const plan = this.aiPendingPlan;
        this.aiPendingPlan = null;
        this.fireStriker(plan.angle, plan.power, false);
      }
    }

    const fixedDt = this.world.cfg.fixedDt;
    this.accumulator = Math.min(this.accumulator + dt, 0.1);

    while (this.accumulator >= fixedDt) {
      this.accumulator -= fixedDt;

      if (this.uiScreen === 'playing' && (this.phase === 'moving' || this.phase === 'settling')) {
        const events = this.world.stepFixed();
        for (const ev of events) {
          if (ev.type === 'pocket') {
            this.pocketedThisShot.push(ev.kindA);
            this.audio.playPocket(ev.kindA);
            this.renderer.spawnPocketCelebration(
              ev.x,
              ev.y,
              ev.kindA === 'queen',
              ev.kindA === 'striker'
            );
          } else if (ev.type === 'coin-coin' || ev.type === 'striker-coin') {
            this.audio.playCoinHit(ev.speed, ev.type === 'striker-coin');
            this.renderer.spawnCollisionParticles(ev.x, ev.y, ev.speed, ev.type);
          } else if (ev.type === 'cushion') {
            this.audio.playCushionHit(ev.speed);
            if (ev.speed > 0.25) {
              this.renderer.spawnCollisionParticles(ev.x, ev.y, ev.speed, 'cushion');
            }
          }
        }

        const striker = this.world.getStriker();
        if (striker && striker.active) {
          const spd = Math.hypot(striker.vx, striker.vy);
          this.renderer.emitStrikerTrail(
            striker.x,
            striker.y,
            spd,
            this.settings.profile.strikerSkin,
            fixedDt
          );
        }

        const moving = arePiecesMoving(this.world.pieces, this.world.cfg);
        if (!moving) {
          this.phase = 'settling';
          this.settleTimer += fixedDt;
          if (this.settleTimer >= 0.28) {
            this.finishTurn();
          }
        } else {
          this.phase = 'moving';
          this.settleTimer = 0;
        }
      }
    }

    this.renderer.updateParticles(dt);
  }

  private finishTurn(): void {
    const prevPlayer = this.rules.activePlayer;
    const res = evaluateShot(
      this.rules,
      this.world.pieces,
      this.pocketedThisShot,
      this.world.cfg
    );
    this.pocketedThisShot = [];

    // Broadcast authoritative settled board snapshot if we took the shot in online/friends mode
    if (
      (this.matchType === 'online' || this.matchType === 'friends') &&
      !this.net.opponentIsBot &&
      prevPlayer === this.net.localPlayer
    ) {
      this.net.sendStateSync({
        turnSeq: this.turnSeq,
        pieces: this.world.pieces.map((p) => ({
          id: p.id,
          kind: p.kind,
          x: p.x,
          y: p.y,
          active: p.active,
        })),
        rules: { ...this.rules },
      });
    }

    if (this.rules.winner) {
      this.phase = 'aiming';
      const localPlayerId: PlayerId =
        this.matchType === 'online' || this.matchType === 'friends' ? this.net.localPlayer : 1;
      const localWon =
        this.matchType === 'local'
          ? this.rules.winner === 1
          : this.rules.winner === localPlayerId;

      if (localWon) {
        this.audio.playVictory();
      } else {
        this.audio.playDefeat();
      }

      const queenCoveredByLocal =
        (localPlayerId === 1 && this.rules.queenState === 'covered-p1') ||
        (localPlayerId === 2 && this.rules.queenState === 'covered-p2');

      const stake = getMatchStake(this.matchType);
      let coinsDelta = 0;
      let gemsEarned = 0;
      let trophiesDelta = 0;
      let xpGain = 0;

      if (localWon) {
        this.settings.p1Wins++;
        coinsDelta = stake > 0 ? stake * 2 : 200;
        gemsEarned = queenCoveredByLocal ? 40 : 25;
        trophiesDelta = this.matchType === 'online' ? 35 : this.matchType === 'friends' ? 20 : 10;
        xpGain = 300;
        this.settings.profile.coins += coinsDelta;
        this.settings.profile.gems += gemsEarned;
        this.settings.profile.trophies += trophiesDelta;
        this.settings.profile.xp += xpGain;
      } else {
        this.settings.p2Wins++;
        const coinsDeducted = Math.min(this.settings.profile.coins, stake);
        coinsDelta = -coinsDeducted;
        this.settings.profile.coins = Math.max(0, this.settings.profile.coins - coinsDeducted);
        trophiesDelta =
          this.matchType === 'online' ? -Math.min(this.settings.profile.trophies, 15) : 0;
        this.settings.profile.trophies = Math.max(0, this.settings.profile.trophies + trophiesDelta);
        xpGain = 80;
        this.settings.profile.xp += xpGain;
      }

      while (this.settings.profile.xp >= this.settings.profile.xpToNext) {
        this.settings.profile.xp -= this.settings.profile.xpToNext;
        this.settings.profile.level++;
        this.settings.profile.xpToNext = Math.round(this.settings.profile.xpToNext * 1.18);
      }

      if (this.rules.mode === 'freestyle') {
        this.settings.bestFreestyle = Math.max(
          this.settings.bestFreestyle,
          this.rules.p1Score,
          this.rules.p2Score
        );
      }

      this.persistSettings();
      this.net.updatePresence('online', this.settings.profile);
      this.updateProfileUI();
      this.showGameOver(localWon, coinsDelta, gemsEarned, trophiesDelta, xpGain);
    } else {
      this.phase = 'aiming';
      this.resetStrikerForActivePlayer();
      if (this.rules.activePlayer !== prevPlayer) {
        this.audio.playTurnSwitch();
      }
      this.showBanner(res.banner, res.bannerTone);
      this.scheduleAiIfNeeded();
    }

    this.updateHUD();
  }

  private showGameOver(
    localWon: boolean,
    coinsDelta = 1000,
    gemsEarned = 25,
    trophiesDelta = 35,
    xpGain = 300
  ): void {
    // Cleanly tear down voice chat & release microphone when match finishes
    this.voice.stop();

    const p = this.settings.profile;
    this.gameoverScreen.classList.toggle('defeat', !localWon);
    this.setText('go-result-icon', localWon ? '👑' : '💔');
    this.setText('winner-title', localWon ? 'YOU WON!' : 'YOU LOST!');
    this.setText(
      'winner-reason',
      localWon ? `MATCH WON • ${this.rules.winReason}` : `DEFEAT • ${this.rules.winReason}`
    );
    this.setText('go-mvp-tag', localWon ? 'MVP!' : 'BETTER LUCK NEXT TIME');

    const isP1Local =
      this.matchType !== 'friends' && this.matchType !== 'online' ? true : this.net.localPlayer === 1;
    const p1Profile = isP1Local ? p : this.opponentInfo;
    const p2Profile = isP1Local ? this.opponentInfo : p;

    const p1Img = document.getElementById('go-p1-avatar') as HTMLImageElement;
    const p2Img = document.getElementById('go-p2-avatar') as HTMLImageElement;
    if (p1Img) p1Img.src = p1Profile.avatar;
    if (p2Img) p2Img.src = p2Profile.avatar;

    this.setText('go-p1-name', p1Profile.name);
    this.setText('go-p2-name', p2Profile.name);
    this.setText('go-p1-lvl', String(p1Profile.level));
    this.setText('go-p2-lvl', String(p2Profile.level));
    this.setText('final-p1', String(this.rules.p1Score));
    this.setText('final-p2', String(this.rules.p2Score));

    this.setText('reward-coins-label', localWon ? 'COINS & GEMS' : 'MATCH STAKE LOST');
    const coinsEl = document.getElementById('reward-coins');
    if (coinsEl) {
      coinsEl.textContent =
        coinsDelta > 0
          ? `+${formatNum(coinsDelta)} ★`
          : coinsDelta < 0
            ? `-${formatNum(Math.abs(coinsDelta))} ★`
            : '0 ★';
      coinsEl.classList.toggle('loss', coinsDelta < 0);
    }
    this.setText(
      'reward-gems',
      localWon ? `+${gemsEarned} ♦ Gems Earned` : `Balance: ${formatNum(p.coins)} ★`
    );

    const trophiesEl = document.getElementById('reward-trophies');
    if (trophiesEl) {
      trophiesEl.textContent =
        trophiesDelta > 0 ? `+${trophiesDelta}` : trophiesDelta < 0 ? `${trophiesDelta}` : '0';
      trophiesEl.classList.toggle('loss', trophiesDelta < 0);
    }
    this.setText('reward-rank-sub', getLeagueName(p.trophies));

    const pct = Math.min(100, Math.round((p.xp / p.xpToNext) * 100));
    this.setText('go-xp-lvl', String(p.level));
    this.setText('go-xp-pct', `${pct}%`);
    this.setText('go-xp-text', `${formatNum(p.xp)} / ${formatNum(p.xpToNext)} XP (+${xpGain} XP)`);
    const xpFill = document.getElementById('go-xp-fill');
    if (xpFill) xpFill.style.width = `${pct}%`;

    this.showScreen('gameover');
  }

  private showChatBubble(sender: PlayerId, text: string): void {
    const el = document.getElementById(sender === 1 ? 'chat-bubble-p1' : 'chat-bubble-p2');
    if (!el) return;
    el.textContent = text;
    el.classList.add('show');
    this.audio.playChatPop();

    if (this.chatTimeouts[sender] !== null) {
      window.clearTimeout(this.chatTimeouts[sender]!);
    }
    this.chatTimeouts[sender] = window.setTimeout(() => {
      el.classList.remove('show');
    }, 2600);
  }

  private showBanner(msg: string, tone: 'info' | 'gold' | 'foul' | 'queen'): void {
    this.eventBanner.textContent = msg;
    this.eventBanner.className = `show tone-${tone}`;
    if (this.bannerTimeout !== null) {
      window.clearTimeout(this.bannerTimeout);
    }
    this.bannerTimeout = window.setTimeout(() => {
      this.eventBanner.classList.remove('show');
    }, 2400);
  }

  private updateProfileUI(): void {
    const p = this.settings.profile;
    this.setText('home-name', p.name);
    this.setText('home-lvl', String(p.level));
    this.setText('home-league', `👑 ${getLeagueName(p.trophies)}`);
    this.setText('home-coins', formatNum(p.coins));
    this.setText('home-gems', formatNum(p.gems));
    this.setText('mm-coins', formatNum(p.coins));
    this.setText('mm-gems', formatNum(p.gems));
    this.setText('game-coins', formatNum(p.coins));

    const homeAv = document.getElementById('home-avatar') as HTMLImageElement;
    if (homeAv) homeAv.src = p.avatar;

    // Sync bottom HUD mini-discs to equipped Coin Set palette
    const cDef = getCoinSetDef(p.coinSet);
    const mw = document.getElementById('mini-disc-white');
    const mb = document.getElementById('mini-disc-black');
    const mq = document.getElementById('mini-disc-queen');
    if (mw) {
      mw.style.background = `radial-gradient(circle at 35% 30%, ${cDef.light.c0}, ${cDef.light.c1} 70%, ${cDef.light.c2})`;
      mw.style.borderColor = cDef.light.rim;
    }
    if (mb) {
      mb.style.background = `radial-gradient(circle at 35% 30%, ${cDef.dark.c0}, ${cDef.dark.c1} 70%, ${cDef.dark.c2})`;
      mb.style.borderColor = cDef.dark.rim;
    }
    if (mq) {
      mq.style.background = `radial-gradient(circle at 35% 30%, ${cDef.queen.c0}, ${cDef.queen.c1} 70%, ${cDef.queen.c2})`;
      mq.style.borderColor = cDef.queen.rim;
    }

    const today = new Date().toISOString().slice(0, 10);
    const claimed = p.dailyClaimedDate === today;
    const claimBtn = document.getElementById('btn-claim-daily') as HTMLButtonElement;
    if (claimBtn) {
      claimBtn.disabled = claimed;
      claimBtn.textContent = claimed ? 'CLAIMED' : 'CLAIM';
    }
    this.setText('daily-sub', claimed ? 'Come back tomorrow!' : 'Lucky Bonus Available!');
  }

  private updateToggleLabels(): void {
    const g = document.getElementById('btn-game-guide');
    const m = document.getElementById('btn-game-mute');
    const bgm = document.getElementById('btn-game-music');
    if (g) {
      g.classList.toggle('on', this.settings.aimGuide);
      g.textContent = this.settings.aimGuide ? 'Aim: ON' : 'Aim: OFF';
    }
    const sfxMuted = this.audio.isSfxMuted();
    if (m) {
      m.classList.toggle('on', !sfxMuted);
      m.textContent = sfxMuted ? 'SFX: OFF' : 'SFX: ON';
    }
    const musicOn = this.audio.isMusicEnabled() && this.audio.getMusicVolume() > 0;
    if (bgm) {
      bgm.classList.toggle('on', musicOn);
      bgm.textContent = musicOn ? '♪ ON' : '♪ OFF';
    }
  }

  private updateTimerUI(): void {
    const ring = document.getElementById('timer-ring');
    const text = document.getElementById('timer-text');
    if (!ring || !text) return;
    const isTimed = this.matchType === 'online' || this.matchType === 'friends' || this.matchType === 'ai';
    if (!isTimed) {
      ring.style.setProperty('--timer-deg', '360deg');
      text.textContent = 'VS';
      return;
    }
    const secs = Math.ceil(this.turnTimer);
    const deg = Math.round((this.turnTimer / this.turnDuration) * 360);
    ring.style.setProperty('--timer-deg', `${deg}deg`);
    text.textContent = `${String(secs).padStart(2, '0')}s`;
  }

  private updateHUD(): void {
    const card1 = document.getElementById('card-p1')!;
    const card2 = document.getElementById('card-p2')!;
    const p1Av = document.getElementById('hud-p1-avatar') as HTMLImageElement;
    const p2Av = document.getElementById('hud-p2-avatar') as HTMLImageElement;
    const q1 = document.getElementById('queen-p1')!;
    const q2 = document.getElementById('queen-p2')!;
    const roomPill = document.getElementById('game-room-pill')!;

    const isPractice = this.rules.mode === 'practice';
    const isP1Local = this.matchType !== 'friends' && this.matchType !== 'online' ? true : this.net.localPlayer === 1;

    card1.classList.toggle('active', this.rules.activePlayer === 1);
    card1.classList.toggle('dimmed', this.rules.activePlayer !== 1);
    card2.classList.toggle('active', !isPractice && this.rules.activePlayer === 2);
    card2.classList.toggle('dimmed', isPractice || this.rules.activePlayer !== 2);

    const p1Profile = isP1Local ? this.settings.profile : this.opponentInfo;
    const p2Profile = isP1Local ? this.opponentInfo : this.settings.profile;

    if (p1Av) p1Av.src = p1Profile.avatar;
    if (p2Av) p2Av.src = p2Profile.avatar;
    this.setText('name-p1', isPractice ? 'PRACTICE' : p1Profile.name);
    this.setText('name-p2', isPractice ? 'BOARD' : p2Profile.name);
    this.setText('hud-p1-lvl', String(p1Profile.level));
    this.setText('hud-p2-lvl', String(p2Profile.level));

    this.setText('score-p1', String(this.rules.p1Score));
    this.setText('score-p2', String(this.rules.p2Score));

    q1.classList.toggle(
      'visible',
      this.rules.queenState === 'covered-p1' || this.rules.queenState === 'pending-p1'
    );
    q1.textContent = this.rules.queenState === 'pending-p1' ? 'COVER!' : 'QUEEN';

    q2.classList.toggle(
      'visible',
      this.rules.queenState === 'covered-p2' || this.rules.queenState === 'pending-p2'
    );
    q2.textContent = this.rules.queenState === 'pending-p2' ? 'COVER!' : 'QUEEN';

    // Mode ribbon & room badge
    const modeLabel =
      this.rules.mode === 'practice'
        ? 'SOLO PRACTICE'
        : this.matchType === 'online'
          ? 'ONLINE 1v1'
          : this.matchType === 'friends'
            ? 'PRIVATE ROOM'
            : this.matchType === 'ai'
              ? 'VS COMPUTER'
              : `${this.rules.mode.toUpperCase()} 2P`;
    this.setText('mode-ribbon', modeLabel);

    if (this.matchType === 'friends' && this.net.roomCode) {
      roomPill.style.display = 'inline-flex';
      roomPill.textContent = `ROOM: ${this.net.roomCode}`;
    } else {
      roomPill.style.display = 'none';
    }

    // Bottom pocketed coin counters
    const whitePocketed = 9 - this.rules.p1CoinsLeft;
    const blackPocketed = 9 - this.rules.p2CoinsLeft;
    const queenPocketed = this.rules.queenState === 'on-board' ? 0 : 1;
    this.setText('count-white', `${whitePocketed}/9`);
    this.setText('count-black', `${blackPocketed}/9`);
    this.setText('count-queen', `${queenPocketed}/1`);

    if (this.phase !== 'aiming') {
      this.setText('turn-prompt', 'Pieces in motion…');
    } else if (!this.canLocalPlayerAct()) {
      const oppName = this.rules.activePlayer === 1 ? p1Profile.name : p2Profile.name;
      this.setText('turn-prompt', `${oppName} is aiming…`);
    } else {
      this.setText('turn-prompt', 'Drag striker to position • Pull back to flick');
    }

    this.updateTimerUI();
  }

  private loop(now: number): void {
    const dt = Math.min(0.05, Math.max(0, (now - this.lastRafTime) / 1000));
    this.lastRafTime = now;

    if (!this.paused) {
      this.stepSimulation(dt);
    }

    if (this.uiScreen === 'title') {
      // Keep the home screen mini carrom board preview crisp & alive with equipped skins
      this.previewRenderer.updateParticles(dt);
      this.previewRenderer.render(
        this.previewWorld,
        1,
        'aiming',
        true,
        { dragging: false, pullX: 0.5, pullY: 0.828, angle: -Math.PI / 2, power: 0, valid: false },
        false,
        this.settings.profile.strikerSkin,
        false,
        this.settings.profile.coinSet
      );
    } else if (this.uiScreen === 'playing') {
      const striker = this.world.getStriker();
      const valid =
        striker && striker.active
          ? isStrikerPlacementValid(this.world.pieces, striker.x, striker.y, this.world.cfg)
          : true;

      this.renderer.render(
        this.world,
        this.rules.activePlayer,
        this.phase,
        valid,
        this.aim,
        this.settings.aimGuide,
        this.settings.profile.strikerSkin,
        this.canLocalPlayerAct(),
        this.settings.profile.coinSet
      );
    }

    requestAnimationFrame((t) => this.loop(t));
  }

  private registerWindowHandle(): void {
    const self = this;
    window.game = {
      get state() {
        const s = self.world.getStriker();
        const canonicalScreen: GameScreen =
          self.uiScreen === 'playing'
            ? 'playing'
            : self.uiScreen === 'gameover'
              ? 'gameover'
              : 'title';
        return {
          screen: canonicalScreen,
          uiScreen: self.uiScreen,
          mode: self.rules.mode,
          matchType: self.matchType,
          score: self.rules.p1Score + self.rules.p2Score,
          p1Score: self.rules.p1Score,
          p2Score: self.rules.p2Score,
          activePlayer: self.rules.activePlayer,
          phase: self.phase,
          queenState: self.rules.queenState,
          winner: self.rules.winner,
          activePieceCount: self.world.pieces.filter((p) => p.active).length,
          player: { x: s?.x ?? 0.5, y: s?.y ?? 0.828 },
          lives: 1,
          roomCode: self.net.roomCode,
        };
      },
      sim(seconds: number) {
        const steps = Math.max(1, Math.round(seconds * 60));
        const dt = seconds / steps;
        for (let i = 0; i < steps; i++) {
          self.stepSimulation(dt);
        }
        const striker = self.world.getStriker();
        const valid =
          striker && striker.active
            ? isStrikerPlacementValid(self.world.pieces, striker.x, striker.y, self.world.cfg)
            : true;
        self.renderer.render(
          self.world,
          self.rules.activePlayer,
          self.phase,
          valid,
          self.aim,
          self.settings.aimGuide,
          self.settings.profile.strikerSkin,
          self.canLocalPlayerAct(),
          self.settings.profile.coinSet
        );
      },
      pause() {
        self.paused = true;
      },
      resume() {
        self.paused = false;
      },
      startMode(mode: GameMode) {
        self.startMatch(mode, mode === 'practice' ? 'practice' : 'local');
      },
      shoot(angleRad: number, power01: number) {
        return self.fireStriker(angleRad, power01, false);
      },
      setStrikerX(x: number) {
        self.setStrikerPosition(x, false);
      },
      loadTestScenario(name) {
        self.loadTestScenario(name);
      },
      physicsConfig: self.world.cfg,
    };
  }
}

async function boot(): Promise<void> {
  if (document.fonts && document.fonts.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // continue
    }
  }
  new CarromDuoGame();
}

boot();
