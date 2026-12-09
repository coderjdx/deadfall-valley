import type {
  CommunityState,
  ConsumableType,
  ContainerLootItem,
  MeleeWeaponDef,
  RangedWeaponDef,
  Rucksack,
  Vec2,
} from '../types/game';
import type { SavedNPCState, SavedQuestState } from './SurvivorSystem';
import type { SavedZombie } from './ZombieAI';

const SAVE_KEY = 'deadfall_valley_save_v1';
const SAVE_VERSION = 1;

export interface SavedContainerState {
  searched: boolean;
  searchProgress: number;
  crashed: boolean;
  containsRucksack: Rucksack | null;
  items: ContainerLootItem[];
}

export interface SavedDoorState {
  isOpen: boolean;
  hp: number;
  broken: boolean;
}

export interface SavedVantageState {
  surveyed: boolean;
  surveyProgress: number;
}

export interface SavedPlagueHeartState {
  hp: number;
  nextWaveThreshold: number;
  destroyed: boolean;
}

export interface SaveData {
  version: number;
  savedAt: number;
  inGame: boolean;
  victoryDismissed: boolean;
  elapsedSeconds: number;
  muted: boolean;
  player: {
    pos: Vec2;
    angle: number;
    hp: number;
    maxHp: number;
    stamina: number;
    maxStamina: number;
    fatigueCap: number;
    plagueInfection: number;
    isCrouching: boolean;
    flashlightOn: boolean;
    ammoReserve: number;
    selectedQuickSlot: ConsumableType;
    alive: boolean;
    meleeWeapon: MeleeWeaponDef;
    rangedWeapon: RangedWeaponDef;
    stashedMelee: MeleeWeaponDef[];
    stashedRanged: RangedWeaponDef[];
    consumables: Record<ConsumableType, number>;
    rucksack: Rucksack | null;
  };
  community: CommunityState;
  world: {
    buildingsCleared: string[];
    containers: Record<string, SavedContainerState>;
    doors: Record<string, SavedDoorState>;
    vantagePoints: Record<string, SavedVantageState>;
    plagueHearts: Record<string, SavedPlagueHeartState>;
  };
  zombies: SavedZombie[];
  npcs?: SavedNPCState[];
  quests?: SavedQuestState[];
  fogGrid: string;
}

export const SaveSystem = {
  version: SAVE_VERSION,

  save(data: SaveData): boolean {
    try {
      const payload = JSON.stringify(data);
      window.localStorage.setItem(SAVE_KEY, payload);
      return true;
    } catch {
      return false;
    }
  },

  load(): SaveData | null {
    try {
      const raw = window.localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<SaveData> | null;
      if (
        !parsed ||
        parsed.version !== SAVE_VERSION ||
        !parsed.player ||
        typeof parsed.player !== 'object' ||
        !parsed.player.pos ||
        !parsed.community ||
        typeof parsed.community !== 'object' ||
        !parsed.world ||
        typeof parsed.world !== 'object' ||
        typeof parsed.fogGrid !== 'string'
      ) {
        return null;
      }
      return parsed as SaveData;
    } catch {
      return null;
    }
  },

  clear(): void {
    try {
      window.localStorage.removeItem(SAVE_KEY);
    } catch {
      // Ignore storage access restrictions
    }
  },
};
