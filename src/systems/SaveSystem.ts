import type {
  ArmorDef,
  CharacterStats,
  CommunityState,
  ConsumableType,
  Container,
  ContainerLootItem,
  ExtractionZone,
  FirearmSlot,
  HealItemType,
  MeleeWeaponDef,
  RangedWeaponDef,
  ThrowableType,
  Vec2,
} from '../types/game';
import type { SavedNPCState, SavedQuestState } from './SurvivorSystem';
import type { SavedZombie } from './ZombieAI';

const SAVE_KEY = 'deadfall_valley_save_v5';
const SETTINGS_KEY = 'deadfall_valley_settings_v1';
const SESSION_ACTIVE_KEY = 'deadfall_session_active';
const SAVE_VERSION = 5;

export type ControlMode = 'auto' | 'touch' | 'desktop';

export interface UserSettings {
  muted: boolean;
  musicMuted: boolean;
  controlMode: ControlMode;
}

export interface SaveSummary {
  dayNumber: number;
  zombiesKilled: number;
  vantageSurveyed: number;
  vantageTotal: number;
  evacDistanceM: number;
  communityCount: number;
  savedAt: number;
}

export interface SavedContainerState {
  searched: boolean;
  searchProgress: number;
  crashed: boolean;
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
  startingCharId?: string;
  player: {
    id?: string;
    name?: string;
    role?: string;
    traits?: string[];
    stats: CharacterStats;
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
    alive: boolean;
    armor: ArmorDef | null;
    meleeWeapon: MeleeWeaponDef;
    primaryWeapon: RangedWeaponDef | null;
    sidearmWeapon: RangedWeaponDef;
    activeFirearmSlot: FirearmSlot;
    equippedThrowable: ThrowableType | null;
    throwableCount?: number;
    equippedHeal?: HealItemType | null;
    consumables: Record<ConsumableType, number>;
  };
  community: CommunityState;
  world: {
    buildingsCleared: string[];
    containers: Record<string, SavedContainerState>;
    dynamicContainers?: Container[];
    doors: Record<string, SavedDoorState>;
    vantagePoints: Record<string, SavedVantageState>;
    plagueHearts: Record<string, SavedPlagueHeartState>;
    extraction?: {
      state: ExtractionZone['state'];
      signalProgress: number;
      holdTimer: number;
      nextWaveTimer: number;
    };
  };
  zombies: SavedZombie[];
  spawnedZones?: string[];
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

  getSummary(save: SaveData | null): SaveSummary | null {
    if (!save || !save.player?.alive) return null;
    const hasPlayerInNpcs = Boolean(
      save.npcs?.some((n) => n.controlledByPlayer || (save.player.id && n.id === save.player.id)),
    );
    const communityCount = hasPlayerInNpcs
      ? (save.npcs?.filter((n) => n.alive && n.faction === 'community').length ?? 1)
      : 1 + (save.npcs ? save.npcs.filter((n) => n.alive && n.faction === 'community').length : 0);
    const evacDistPx = Math.hypot(4480 - (save.player.pos.x ?? 295), 3320 - (save.player.pos.y ?? 245));
    return {
      dayNumber: save.community.dayNumber ?? 1,
      zombiesKilled: save.community.zombiesKilled ?? 0,
      vantageSurveyed: save.community.vantagePointsSurveyed ?? 0,
      vantageTotal: save.community.vantagePointsTotal ?? 6,
      evacDistanceM: Math.max(0, Math.round(evacDistPx / 10)),
      communityCount,
      savedAt: save.savedAt ?? Date.now(),
    };
  },

  loadSettings(): UserSettings {
    try {
      const raw = window.localStorage.getItem(SETTINGS_KEY);
      if (!raw) return { muted: false, musicMuted: false, controlMode: 'auto' };
      const parsed = JSON.parse(raw) as Partial<UserSettings> | null;
      const mode: ControlMode =
        parsed?.controlMode === 'touch' || parsed?.controlMode === 'desktop'
          ? parsed.controlMode
          : 'auto';
      return {
        muted: Boolean(parsed?.muted),
        musicMuted: Boolean(parsed?.musicMuted),
        controlMode: mode,
      };
    } catch {
      return { muted: false, musicMuted: false, controlMode: 'auto' };
    }
  },

  saveSettings(settings: UserSettings): void {
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage restrictions
    }
  },

  setSessionActive(active: boolean): void {
    try {
      if (active) window.sessionStorage.setItem(SESSION_ACTIVE_KEY, '1');
      else window.sessionStorage.removeItem(SESSION_ACTIVE_KEY);
    } catch {
      // Ignore sessionStorage restrictions
    }
  },

  isSessionActive(): boolean {
    try {
      return window.sessionStorage.getItem(SESSION_ACTIVE_KEY) === '1';
    } catch {
      return false;
    }
  },
};
