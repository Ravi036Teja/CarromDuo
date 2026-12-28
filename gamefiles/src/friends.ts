import { FriendEntry, FriendStatus, PlayerProfile } from './types';

const STATUS_ORDER: Record<FriendStatus, number> = {
  online: 0,
  'in-match': 1,
  offline: 2,
};

export function sortFriendsByStatus(friends: FriendEntry[]): FriendEntry[] {
  return [...friends].sort((a, b) => {
    const diff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name);
  });
}

export function generateUniqueAccountId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `acc_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  const rand = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
  return `acc_${Date.now().toString(36)}_${rand.slice(0, 10)}`;
}

export function generateUniqueTag(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return String(1000 + (buf[0] % 9000));
  }
  return String(1000 + Math.floor(Math.random() * 9000));
}

export function createFreshProfile(): PlayerProfile {
  const tag = generateUniqueTag();
  return {
    id: generateUniqueAccountId(),
    tag,
    name: `PLAYER_${tag}`,
    avatar: 'assets/avatar_boy.png',
    level: 1,
    xp: 0,
    xpToNext: 500,
    coins: 1000,
    gems: 20,
    trophies: 0,
    strikerSkin: 'sakura-pearl',
    coinSet: 'sakura-blossom',
    unlockedStrikers: ['sakura-pearl'],
    unlockedCoinSets: ['sakura-blossom'],
    dailyClaimedDate: '',
    initialized: false,
  };
}

export function getFriendTag(name: string, tag?: string): string {
  const clean = (name || 'PLAYER').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 12) || 'PLAYER';
  const cleanTag = (tag || '').replace(/[^0-9]/g, '').slice(0, 4);
  if (cleanTag.length === 4) {
    return `${clean}#${cleanTag}`;
  }
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) % 9000;
  }
  return `${clean}#${1000 + hash}`;
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function normalizeFriendName(raw: string): string {
  const beforeHash = raw.split('#')[0] || '';
  return beforeHash
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_ -]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 14);
}
