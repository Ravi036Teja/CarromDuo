import { FriendEntry, FriendRequest, FriendStatus } from './types';

export const DEFAULT_FRIENDS: FriendEntry[] = [
  {
    id: 'fr_hana',
    name: 'HANA_SAKURA',
    avatar: 'assets/avatar_girl.png',
    level: 38,
    trophies: 1920,
    status: 'online',
    statusDetail: 'In Lobby',
  },
  {
    id: 'fr_haru',
    name: 'HARU_PRO',
    avatar: 'assets/avatar_boy.png',
    level: 31,
    trophies: 1540,
    status: 'online',
    statusDetail: 'Ready to Play',
  },
  {
    id: 'fr_momo',
    name: 'MOMO_DUO',
    avatar: 'assets/avatar_girl.png',
    level: 27,
    trophies: 1410,
    status: 'in-match',
    statusDetail: 'Classic 1v1',
  },
  {
    id: 'fr_ren',
    name: 'REN_BLOSSOM',
    avatar: 'assets/avatar_boy.png',
    level: 42,
    trophies: 2260,
    status: 'offline',
    statusDetail: 'Last seen 2h ago',
  },
  {
    id: 'fr_yuki',
    name: 'YUKI_STAR',
    avatar: 'assets/avatar_girl.png',
    level: 19,
    trophies: 1080,
    status: 'offline',
    statusDetail: 'Last seen yesterday',
  },
];

export const DEFAULT_FRIEND_REQUESTS: FriendRequest[] = [
  {
    id: 'req_kai',
    name: 'KAI_STRIKER',
    avatar: 'assets/avatar_boy.png',
    level: 29,
    trophies: 1490,
    note: 'Great match earlier!',
  },
  {
    id: 'req_sora',
    name: 'SORA_PEARL',
    avatar: 'assets/avatar_girl.png',
    level: 21,
    trophies: 1180,
    note: "Let's play Carrom Duo!",
  },
];

export const SUGGESTED_PLAYERS: FriendEntry[] = [
  {
    id: 'sug_aoi',
    name: 'AOI_ZEN',
    avatar: 'assets/avatar_girl.png',
    level: 26,
    trophies: 1380,
    status: 'online',
    statusDetail: 'In Lobby',
  },
  {
    id: 'sug_kenji',
    name: 'KENJI_GOLD',
    avatar: 'assets/avatar_boy.png',
    level: 34,
    trophies: 1760,
    status: 'online',
    statusDetail: 'Looking for 1v1',
  },
  {
    id: 'sug_mei',
    name: 'MEI_PETAL',
    avatar: 'assets/avatar_girl.png',
    level: 22,
    trophies: 1210,
    status: 'in-match',
    statusDetail: 'Freestyle 120',
  },
  {
    id: 'sug_taro',
    name: 'TARO_WOOD',
    avatar: 'assets/avatar_boy.png',
    level: 17,
    trophies: 960,
    status: 'offline',
    statusDetail: 'Last seen 4h ago',
  },
];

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

export function getFriendTag(name: string): string {
  const clean = (name || 'SAKURA_DUO').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 12) || 'PLAYER';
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
