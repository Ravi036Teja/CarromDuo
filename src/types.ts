export type GameMode = 'classic' | 'freestyle' | 'practice';

export type MatchType = 'online' | 'friends' | 'ai' | 'local' | 'practice';

export type PieceKind = 'white' | 'black' | 'queen' | 'striker';

export type PlayerId = 1 | 2;

export type StrikerSkin =
  | 'sakura-pearl'
  | 'rose-quartz'
  | 'jade-dragon'
  | 'royal-gold'
  | 'midnight-neon'
  | 'celestial-pearl'
  | 'phoenix-ember';

export type CoinSetId =
  | 'sakura-blossom'
  | 'royal-gold'
  | 'jade-ivory'
  | 'midnight-neon'
  | 'rose-quartz'
  | 'celestial-pearl';

export type QueenState =
  | 'on-board'
  | 'pending-p1'
  | 'pending-p2'
  | 'covered-p1'
  | 'covered-p2';

export type GameScreen = 'title' | 'playing' | 'gameover';
export type UiScreen = 'title' | 'matchmaking' | 'friends' | 'friends-list' | 'playing' | 'gameover';

export interface PocketAnim {
  pocketX: number;
  pocketY: number;
  startX: number;
  startY: number;
  progress: number; // 0 -> 1
}

export interface Piece {
  id: string;
  kind: PieceKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  mass: number;
  angle: number;
  angVel: number;
  active: boolean;
  pocketing: PocketAnim | null;
}

export interface PhysicsConfig {
  fixedDt: number;
  substeps: number;
  coinRadius: number;
  strikerRadius: number;
  coinMass: number;
  strikerMass: number;
  restitutionCoin: number;
  restitutionStriker: number;
  restitutionCushion: number;
  kineticFriction: number;
  linearDamping: number;
  stopSpeed: number;
  maxStrikerSpeed: number;
  maxPullDist: number;
  minPullDist: number;
  pocketOffset: number;
  pocketVisualRadius: number;
  pocketCaptureCoin: number;
  pocketCaptureStriker: number;
  jawOffset: number;
  jawRadius: number;
  baselineY1: number;
  baselineY2: number;
  baselineMinX: number;
  baselineMaxX: number;
}

export interface PhysicsEvent {
  type: 'coin-coin' | 'striker-coin' | 'cushion' | 'pocket';
  x: number;
  y: number;
  speed: number;
  kindA: PieceKind;
  kindB?: PieceKind;
}

export interface RulesState {
  mode: GameMode;
  activePlayer: PlayerId;
  p1Score: number;
  p2Score: number;
  p1CoinsLeft: number;
  p2CoinsLeft: number;
  queenState: QueenState;
  targetScore: number;
  winner: PlayerId | null;
  winReason: string;
  shotCount: number;
  foulCount: Record<PlayerId, number>;
  lastBanner: string;
  lastBannerTone: 'info' | 'gold' | 'foul' | 'queen';
}

export interface PlayerProfile {
  id: string;
  tag: string;
  name: string;
  avatar: string;
  level: number;
  xp: number;
  xpToNext: number;
  coins: number;
  gems: number;
  trophies: number;
  strikerSkin: StrikerSkin;
  coinSet: CoinSetId;
  unlockedStrikers: StrikerSkin[];
  unlockedCoinSets: CoinSetId[];
  dailyClaimedDate: string;
  initialized?: boolean;
}

export interface OpponentInfo {
  id?: string;
  name: string;
  avatar: string;
  level: number;
  isBot: boolean;
}

export type FriendStatus = 'online' | 'in-match' | 'offline';

export interface FriendEntry {
  id: string;
  tag?: string;
  name: string;
  avatar: string;
  level: number;
  trophies: number;
  status: FriendStatus;
  statusDetail?: string;
}

export interface FriendRequest {
  id: string;
  fromId: string;
  tag?: string;
  name: string;
  avatar: string;
  level: number;
  trophies: number;
  note?: string;
  createdAt?: number;
}

export interface MatchInvite {
  id: string;
  fromId: string;
  fromName: string;
  fromAvatar: string;
  fromLevel: number;
  roomCode: string;
  mode: GameMode;
  ts: number;
}

export interface SavedSettings {
  aimGuide: boolean;
  muted?: boolean;
  sfxMuted: boolean;
  musicEnabled: boolean;
  musicVolume: number; // 0..1
  lastMode: GameMode;
  p1Wins: number;
  p2Wins: number;
  bestFreestyle: number;
  wsServerUrl?: string;
  profile: PlayerProfile;
  friends: FriendEntry[];
  friendRequests: FriendRequest[];
}

export interface AimState {
  dragging: boolean;
  pullX: number;
  pullY: number;
  angle: number; // direction of shot (radians)
  power: number; // 0..1
  valid: boolean; // power >= threshold
}

export interface ChatBubble {
  sender: PlayerId;
  text: string;
  ts: number;
}

export interface GameHandle {
  state: {
    screen: GameScreen;
    uiScreen: UiScreen;
    mode: GameMode;
    matchType: MatchType;
    score: number;
    p1Score: number;
    p2Score: number;
    activePlayer: PlayerId;
    phase: 'aiming' | 'moving' | 'settling';
    queenState: QueenState;
    winner: PlayerId | null;
    activePieceCount: number;
    player: { x: number; y: number };
    lives: number;
    roomCode: string | null;
  };
  sim(seconds: number): void;
  pause(): void;
  resume(): void;
  startMode(mode: GameMode): void;
  shoot(angleRad: number, power01: number): boolean;
  setStrikerX(x: number): void;
  loadTestScenario(name: 'direct' | 'glancing' | 'break' | 'bank' | 'graze'): void;
  physicsConfig: PhysicsConfig;
}

declare global {
  interface Window {
    game?: GameHandle;
    CARROM_WS_URL?: string;
    CARROM_ICE_SERVERS?: RTCIceServer[];
  }
}
