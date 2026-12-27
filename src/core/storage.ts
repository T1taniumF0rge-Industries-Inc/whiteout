import type { RiderOutfit, SavedState } from './types';

const STORAGE_KEY = 'whiteout_save_v1';

export const DEFAULT_OUTFIT: RiderOutfit = {
  jacketColor: '#ff5e1a',
  jacketAccent: '#0f172a',
  jacketPattern: 'colorblock',
  pantsColor: '#1e293b',
  pantsPattern: 'stripe',
  headwear: 'helmet',
  headwearColor: '#f1f5f9',
  goggleFrameColor: '#0f172a',
  goggleLens: 'photochromic',
  glovesColor: '#111827',
  backpack: 'freeride-pack',
  backpackColor: '#334155',
  stance: 'regular',
};

export function createDefaultState(): SavedState {
  return {
    discipline: 'ski',
    selectedResort: 'paradiski',
    selectedSkiId: 'ski-001',
    selectedBoardId: 'brd-001',
    weather: 'bluebird',
    cameraMode: 'chase',
    controlMode: 'keyboard',
    outfit: { ...DEFAULT_OUTFIT },
    audioMuted: false,
    stats: {
      maxSpeedKmh: 0,
      totalVerticalM: 0,
      totalDistanceM: 0,
      longestAirM: 0,
      bestTrickPts: 0,
      radarRecords: {},
      easterEggsFound: [],
      pistesVisited: [],
    },
  };
}

export function loadSavedState(): SavedState {
  const def = createDefaultState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<SavedState>;
    return {
      ...def,
      ...parsed,
      outfit: {
        ...def.outfit,
        ...(parsed.outfit ?? {}),
      },
      stats: {
        ...def.stats,
        ...(parsed.stats ?? {}),
        radarRecords: { ...(parsed.stats?.radarRecords ?? {}) },
        easterEggsFound: Array.isArray(parsed.stats?.easterEggsFound)
          ? parsed.stats!.easterEggsFound
          : [],
        pistesVisited: Array.isArray(parsed.stats?.pistesVisited)
          ? parsed.stats!.pistesVisited
          : [],
      },
    };
  } catch {
    return def;
  }
}

export function persistSavedState(state: SavedState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or sandbox restrictions
  }
}
