import { CoinSetId, StrikerSkin } from './types';

export type Rarity = 'Classic' | 'Rare' | 'Epic' | 'Legendary';

export interface StrikerDefinition {
  id: StrikerSkin;
  name: string;
  theme: string;
  rarity: Rarity;
  currency: 'coins' | 'gems';
  price: number;
  /** Gameplay flair stats (1..5) */
  stats: {
    power: number;
    aim: number;
    spin: number;
  };
  /** Subtle, fair gameplay multipliers */
  powerMult: number; // 1.00 .. 1.06
  aimMult: number; // 1.00 .. 1.12
  spinMult: number; // 1.00 .. 1.25
  perkLabel: string;
  motif: 'sakura' | 'crystal' | 'lotus' | 'crown' | 'cyber' | 'crescent' | 'phoenix';
  palette: {
    c0: string;
    c1: string;
    c2: string;
    rim: string;
    accent: string;
    dot: string;
    glow: string;
    trail: string[];
  };
}

export interface CoinSetDefinition {
  id: CoinSetId;
  name: string;
  theme: string;
  rarity: Rarity;
  currency: 'coins' | 'gems';
  price: number;
  motif: 'sakura' | 'royal' | 'jade' | 'neon' | 'quartz' | 'celestial';
  light: {
    c0: string;
    c1: string;
    c2: string;
    c3: string;
    rim: string;
    detail: string;
    accent: string;
    specular: string;
  };
  dark: {
    c0: string;
    c1: string;
    c2: string;
    c3: string;
    rim: string;
    ringDark: string;
    ringLight: string;
    specular: string;
  };
  queen: {
    c0: string;
    c1: string;
    c2: string;
    c3: string;
    rim: string;
    ring: string;
    emblemTop: string;
    emblemMid: string;
    emblemBot: string;
    emblemStroke: string;
  };
}

export const STRIKER_CATALOG: StrikerDefinition[] = [
  {
    id: 'sakura-pearl',
    name: 'Sakura Pearl',
    theme: 'Blossom Ivory & Rose Gold',
    rarity: 'Classic',
    currency: 'coins',
    price: 0,
    stats: { power: 3, aim: 3, spin: 3 },
    powerMult: 1.0,
    aimMult: 1.0,
    spinMult: 1.0,
    perkLabel: 'Balanced Classic • Sakura Petal Trail',
    motif: 'sakura',
    palette: {
      c0: '#fff6f8',
      c1: '#ffd0dd',
      c2: '#e99eb4',
      rim: '#d99a6c',
      accent: '#f7d58b',
      dot: '#ffffff',
      glow: 'rgba(255, 196, 214, 0.58)',
      trail: ['#ffd1dc', '#fff6f8', '#f7d58b'],
    },
  },
  {
    id: 'rose-quartz',
    name: 'Rose Quartz',
    theme: 'Crystalline Blush & Copper',
    rarity: 'Rare',
    currency: 'coins',
    price: 2500,
    stats: { power: 3, aim: 4, spin: 3 },
    powerMult: 1.01,
    aimMult: 1.06,
    spinMult: 1.05,
    perkLabel: '+6% Aim Guide • Rose Crystal Shimmer',
    motif: 'crystal',
    palette: {
      c0: '#fff2f7',
      c1: '#f8b4cf',
      c2: '#d96c9a',
      rim: '#b65b7d',
      accent: '#ffe3ee',
      dot: '#fff7fa',
      glow: 'rgba(244, 134, 178, 0.6)',
      trail: ['#ffb6d5', '#ffe3ee', '#e87ca8'],
    },
  },
  {
    id: 'jade-dragon',
    name: 'Jade Lotus',
    theme: 'Imperial Emerald & Gold',
    rarity: 'Rare',
    currency: 'coins',
    price: 6000,
    stats: { power: 4, aim: 3, spin: 4 },
    powerMult: 1.03,
    aimMult: 1.03,
    spinMult: 1.12,
    perkLabel: '+3% Power • Emerald Mist Trail',
    motif: 'lotus',
    palette: {
      c0: '#e8fff5',
      c1: '#7dd8b2',
      c2: '#2d8b6a',
      rim: '#d4a84e',
      accent: '#f7df94',
      dot: '#e6fff4',
      glow: 'rgba(102, 216, 168, 0.58)',
      trail: ['#7ee8be', '#d8ffef', '#f5d47a'],
    },
  },
  {
    id: 'royal-gold',
    name: 'Royal Gold',
    theme: '24K Sovereign Medallion',
    rarity: 'Epic',
    currency: 'coins',
    price: 12000,
    stats: { power: 5, aim: 3, spin: 3 },
    powerMult: 1.05,
    aimMult: 1.04,
    spinMult: 1.08,
    perkLabel: '+5% Break Power • Golden Stardust',
    motif: 'crown',
    palette: {
      c0: '#fffbe6',
      c1: '#ffd978',
      c2: '#d89628',
      rim: '#9c6212',
      accent: '#fff2b2',
      dot: '#e63956',
      glow: 'rgba(255, 210, 96, 0.65)',
      trail: ['#ffe388', '#fff8d4', '#f2a93b'],
    },
  },
  {
    id: 'midnight-neon',
    name: 'Midnight Neon',
    theme: 'Cyber Obsidian & Cyan Pulse',
    rarity: 'Epic',
    currency: 'coins',
    price: 18000,
    stats: { power: 4, aim: 5, spin: 5 },
    powerMult: 1.04,
    aimMult: 1.1,
    spinMult: 1.2,
    perkLabel: '+10% Aim Guide • Neon Plasma Trail',
    motif: 'cyber',
    palette: {
      c0: '#35406b',
      c1: '#1d2240',
      c2: '#0f1224',
      rim: '#48f0ff',
      accent: '#ff52b8',
      dot: '#72f6ff',
      glow: 'rgba(72, 240, 255, 0.62)',
      trail: ['#48f0ff', '#ff52b8', '#b894ff'],
    },
  },
  {
    id: 'celestial-pearl',
    name: 'Celestial Pearl',
    theme: 'Twilight Moonstone & Stars',
    rarity: 'Legendary',
    currency: 'gems',
    price: 220,
    stats: { power: 4, aim: 5, spin: 4 },
    powerMult: 1.04,
    aimMult: 1.12,
    spinMult: 1.18,
    perkLabel: '+12% Aim Guide • Starlight Aura',
    motif: 'crescent',
    palette: {
      c0: '#f5f2ff',
      c1: '#b8a6f8',
      c2: '#634eb8',
      rim: '#f2cb72',
      accent: '#ffeaa8',
      dot: '#ffffff',
      glow: 'rgba(178, 152, 255, 0.65)',
      trail: ['#d6c6ff', '#ffeaa8', '#8ee6ff'],
    },
  },
  {
    id: 'phoenix-ember',
    name: 'Phoenix Ember',
    theme: 'Solar Crimson & Molten Gold',
    rarity: 'Legendary',
    currency: 'gems',
    price: 360,
    stats: { power: 5, aim: 4, spin: 5 },
    powerMult: 1.06,
    aimMult: 1.08,
    spinMult: 1.25,
    perkLabel: '+6% Power • Blazing Ember Trail',
    motif: 'phoenix',
    palette: {
      c0: '#fff0d6',
      c1: '#ff8a5c',
      c2: '#c8243b',
      rim: '#ffca57',
      accent: '#ffe894',
      dot: '#fff6d4',
      glow: 'rgba(255, 118, 72, 0.68)',
      trail: ['#ff6b4a', '#ffd262', '#ff3b5c'],
    },
  },
];

export const COIN_SET_CATALOG: CoinSetDefinition[] = [
  {
    id: 'sakura-blossom',
    name: 'Sakura Blossom',
    theme: 'Cream Ivory & Warm Cocoa',
    rarity: 'Classic',
    currency: 'coins',
    price: 0,
    motif: 'sakura',
    light: {
      c0: '#fffef9',
      c1: '#faf0dc',
      c2: '#e6d0ac',
      c3: '#c9ab7e',
      rim: '#ba986c',
      detail: 'rgba(180, 144, 98, 0.5)',
      accent: 'rgba(244, 224, 192, 0.72)',
      specular: 'rgba(255, 255, 255, 0.55)',
    },
    dark: {
      c0: '#7d5648',
      c1: '#523429',
      c2: '#351f17',
      c3: '#20110c',
      rim: '#8b6354',
      ringDark: 'rgba(24, 10, 6, 0.75)',
      ringLight: 'rgba(235, 198, 178, 0.26)',
      specular: 'rgba(255, 236, 224, 0.25)',
    },
    queen: {
      c0: '#ff738e',
      c1: '#e23055',
      c2: '#a61636',
      c3: '#6e0b22',
      rim: '#f5d284',
      ring: 'rgba(255, 232, 172, 0.72)',
      emblemTop: '#fff7cf',
      emblemMid: '#ffd76b',
      emblemBot: '#d89a2c',
      emblemStroke: '#995f10',
    },
  },
  {
    id: 'royal-gold',
    name: 'Royal Gold',
    theme: 'Champagne Gold & Imperial Onyx',
    rarity: 'Rare',
    currency: 'coins',
    price: 4000,
    motif: 'royal',
    light: {
      c0: '#fffdf0',
      c1: '#ffe69e',
      c2: '#e2b14a',
      c3: '#b57e1e',
      rim: '#9c6814',
      detail: 'rgba(156, 104, 20, 0.55)',
      accent: '#fff5cc',
      specular: 'rgba(255, 255, 240, 0.65)',
    },
    dark: {
      c0: '#494552',
      c1: '#282530',
      c2: '#15131b',
      c3: '#09080c',
      rim: '#e5bc64',
      ringDark: 'rgba(8, 6, 12, 0.85)',
      ringLight: 'rgba(245, 208, 122, 0.45)',
      specular: 'rgba(255, 242, 204, 0.3)',
    },
    queen: {
      c0: '#ff5e6e',
      c1: '#c91834',
      c2: '#85091d',
      c3: '#4f0410',
      rim: '#ffe28a',
      ring: 'rgba(255, 226, 138, 0.85)',
      emblemTop: '#ffffff',
      emblemMid: '#ffe078',
      emblemBot: '#d18e1f',
      emblemStroke: '#784608',
    },
  },
  {
    id: 'jade-ivory',
    name: 'Jade & Ivory',
    theme: 'Porcelain White & Imperial Jade',
    rarity: 'Rare',
    currency: 'coins',
    price: 8500,
    motif: 'jade',
    light: {
      c0: '#ffffff',
      c1: '#f0f7f2',
      c2: '#cfe3d5',
      c3: '#9abca6',
      rim: '#6e9a80',
      detail: 'rgba(72, 136, 102, 0.5)',
      accent: 'rgba(182, 234, 204, 0.72)',
      specular: 'rgba(255, 255, 255, 0.65)',
    },
    dark: {
      c0: '#3c9674',
      c1: '#1f6a50',
      c2: '#124635',
      c3: '#09291e',
      rim: '#d9b568',
      ringDark: 'rgba(6, 32, 22, 0.8)',
      ringLight: 'rgba(176, 242, 212, 0.42)',
      specular: 'rgba(218, 255, 238, 0.34)',
    },
    queen: {
      c0: '#ff7b5c',
      c1: '#df3c28',
      c2: '#a01e12',
      c3: '#630e08',
      rim: '#f5d47a',
      ring: 'rgba(255, 228, 152, 0.8)',
      emblemTop: '#fff8d4',
      emblemMid: '#ffd872',
      emblemBot: '#cc8a24',
      emblemStroke: '#804c0c',
    },
  },
  {
    id: 'midnight-neon',
    name: 'Midnight Neon',
    theme: 'Electric Cyan & Synth Magenta',
    rarity: 'Epic',
    currency: 'coins',
    price: 15000,
    motif: 'neon',
    light: {
      c0: '#e8ffff',
      c1: '#8af6ff',
      c2: '#2ac4e8',
      c3: '#147ba3',
      rim: '#aefbff',
      detail: 'rgba(16, 98, 134, 0.55)',
      accent: '#ffffff',
      specular: 'rgba(255, 255, 255, 0.72)',
    },
    dark: {
      c0: '#49307a',
      c1: '#26174a',
      c2: '#140b2b',
      c3: '#090517',
      rim: '#ff52b8',
      ringDark: 'rgba(10, 4, 24, 0.85)',
      ringLight: 'rgba(255, 96, 196, 0.58)',
      specular: 'rgba(255, 194, 235, 0.36)',
    },
    queen: {
      c0: '#ff90f0',
      c1: '#d928c2',
      c2: '#8a0f88',
      c3: '#4a0652',
      rim: '#5cf5ff',
      ring: 'rgba(92, 245, 255, 0.85)',
      emblemTop: '#ffffff',
      emblemMid: '#fff082',
      emblemBot: '#ff9f40',
      emblemStroke: '#732678',
    },
  },
  {
    id: 'rose-quartz',
    name: 'Rose Quartz',
    theme: 'Blush Crystal & Deep Amethyst',
    rarity: 'Epic',
    currency: 'gems',
    price: 180,
    motif: 'quartz',
    light: {
      c0: '#fff7fa',
      c1: '#ffd4e6',
      c2: '#f09ec0',
      c3: '#c96f95',
      rim: '#e5a47e',
      detail: 'rgba(186, 92, 132, 0.5)',
      accent: 'rgba(255, 238, 246, 0.85)',
      specular: 'rgba(255, 255, 255, 0.68)',
    },
    dark: {
      c0: '#7f4d8c',
      c1: '#532b63',
      c2: '#341842',
      c3: '#1e0b29',
      rim: '#e5b0d8',
      ringDark: 'rgba(22, 8, 32, 0.82)',
      ringLight: 'rgba(240, 186, 232, 0.4)',
      specular: 'rgba(255, 224, 250, 0.3)',
    },
    queen: {
      c0: '#ff96c2',
      c1: '#eb3682',
      c2: '#ad1456',
      c3: '#6e0834',
      rim: '#ffe4a8',
      ring: 'rgba(255, 236, 186, 0.85)',
      emblemTop: '#ffffff',
      emblemMid: '#ffe294',
      emblemBot: '#e09e42',
      emblemStroke: '#8f4662',
    },
  },
  {
    id: 'celestial-pearl',
    name: 'Celestial Pearl',
    theme: 'Moonstone Silver & Starry Navy',
    rarity: 'Legendary',
    currency: 'gems',
    price: 280,
    motif: 'celestial',
    light: {
      c0: '#ffffff',
      c1: '#e6ecff',
      c2: '#b6c6f0',
      c3: '#8094cc',
      rim: '#edd082',
      detail: 'rgba(104, 120, 178, 0.52)',
      accent: '#fff5cf',
      specular: 'rgba(255, 255, 255, 0.72)',
    },
    dark: {
      c0: '#35487d',
      c1: '#1d2952',
      c2: '#101736',
      c3: '#070a1c',
      rim: '#f0cc75',
      ringDark: 'rgba(6, 10, 28, 0.85)',
      ringLight: 'rgba(242, 210, 128, 0.5)',
      specular: 'rgba(218, 232, 255, 0.34)',
    },
    queen: {
      c0: '#ffb26b',
      c1: '#e65032',
      c2: '#9e1c24',
      c3: '#5e0b16',
      rim: '#fff0a6',
      ring: 'rgba(255, 240, 166, 0.88)',
      emblemTop: '#ffffff',
      emblemMid: '#ffe88a',
      emblemBot: '#f09c32',
      emblemStroke: '#8c3b10',
    },
  },
];

export function getStrikerDef(id: StrikerSkin | string): StrikerDefinition {
  return STRIKER_CATALOG.find((s) => s.id === id) || STRIKER_CATALOG[0];
}

export function getCoinSetDef(id: CoinSetId | string): CoinSetDefinition {
  return COIN_SET_CATALOG.find((c) => c.id === id) || COIN_SET_CATALOG[0];
}
