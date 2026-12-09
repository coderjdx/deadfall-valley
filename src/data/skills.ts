import type { SkillId, SkillProgress, SurvivorSkills } from '../types/game';

export const SKILL_IDS: SkillId[] = ['cardio', 'wits', 'fighting', 'shooting'];
export const SKILL_MAX_LEVEL = 7;

// XP needed to advance FROM level (index 1..6 -> index 7 is max)
const XP_THRESHOLDS = [0, 50, 90, 140, 200, 275, 360];

export interface SkillMeta {
  name: string;
  short: string;
  color: string;
  xpSource: string;
  bonusLabel: (level: number) => string;
}

export const SKILL_META: Record<SkillId, SkillMeta> = {
  cardio: {
    name: 'Cardio',
    short: 'CAR',
    color: '#34d399',
    xpSource: 'Sprint, Dodge Roll & Climb Towers',
    bonusLabel: (lvl) => {
      const k = Math.max(0, lvl - 1);
      return `+${k * 8} Max Stam • -${k * 6}% Cost`;
    },
  },
  wits: {
    name: 'Wits',
    short: 'WIT',
    color: '#38bdf8',
    xpSource: 'Search Containers, Stealth Kills & Towers',
    bonusLabel: (lvl) => {
      const k = Math.max(0, lvl - 1);
      return `+${k * 12}% Search Spd • -${k * 7}% Noise`;
    },
  },
  fighting: {
    name: 'Fighting',
    short: 'FIG',
    color: '#f59e0b',
    xpSource: 'Melee Hits, Parries & Finishers',
    bonusLabel: (lvl) => {
      const k = Math.max(0, lvl - 1);
      return `+${k * 10} Max HP • +${k * 8}% Melee DMG`;
    },
  },
  shooting: {
    name: 'Shooting',
    short: 'SHT',
    color: '#f87171',
    xpSource: 'Firearm Hits, Kills & Headshots',
    bonusLabel: (lvl) => {
      const k = Math.max(0, lvl - 1);
      return `+${k * 8}% Gun DMG • +${k * 8}% Reload`;
    },
  },
};

export function getSkillXpRequired(level: number): number {
  if (level >= SKILL_MAX_LEVEL) return 0;
  return XP_THRESHOLDS[Math.max(1, level)] ?? 360;
}

export function createSkills(levels: Partial<Record<SkillId, number>> = {}): SurvivorSkills {
  const mk = (id: SkillId): SkillProgress => ({
    level: Math.max(1, Math.min(SKILL_MAX_LEVEL, Math.round(levels[id] ?? 1))),
    xp: 0,
  });
  return {
    cardio: mk('cardio'),
    wits: mk('wits'),
    fighting: mk('fighting'),
    shooting: mk('shooting'),
  };
}

export function cloneSkills(skills?: Partial<SurvivorSkills>): SurvivorSkills {
  const mk = (id: SkillId): SkillProgress => {
    const s = skills?.[id];
    const level = Math.max(1, Math.min(SKILL_MAX_LEVEL, Math.round(Number(s?.level) || 1)));
    const xp = level >= SKILL_MAX_LEVEL ? 0 : Math.max(0, Number(s?.xp) || 0);
    return { level, xp };
  };
  return {
    cardio: mk('cardio'),
    wits: mk('wits'),
    fighting: mk('fighting'),
    shooting: mk('shooting'),
  };
}

export function grantSkillXp(
  skills: SurvivorSkills,
  id: SkillId,
  amount: number,
): { leveledUp: boolean; newLevel: number } {
  const prog = skills[id];
  if (!prog || prog.level >= SKILL_MAX_LEVEL || amount <= 0) {
    return { leveledUp: false, newLevel: prog?.level ?? 1 };
  }
  prog.xp += amount;
  let leveledUp = false;
  while (prog.level < SKILL_MAX_LEVEL) {
    const req = getSkillXpRequired(prog.level);
    if (prog.xp < req) break;
    prog.xp -= req;
    prog.level += 1;
    leveledUp = true;
  }
  if (prog.level >= SKILL_MAX_LEVEL) {
    prog.level = SKILL_MAX_LEVEL;
    prog.xp = 0;
  }
  return { leveledUp, newLevel: prog.level };
}

export function formatSkillStars(level: number): string {
  const clamped = Math.max(1, Math.min(SKILL_MAX_LEVEL, level));
  return `${'★'.repeat(clamped)}${'☆'.repeat(SKILL_MAX_LEVEL - clamped)}`;
}

// --- Stat Scaling Helpers ---

export function getCardioBonusMaxStamina(skills: SurvivorSkills): number {
  return Math.max(0, skills.cardio.level - 1) * 8;
}

export function getCardioStaminaCostMult(skills: SurvivorSkills): number {
  return Math.max(0.6, 1 - Math.max(0, skills.cardio.level - 1) * 0.06);
}

export function getCardioFatigueMult(skills: SurvivorSkills): number {
  return Math.max(0.55, 1 - Math.max(0, skills.cardio.level - 1) * 0.07);
}

export function getWitsSearchSpeedMult(skills: SurvivorSkills): number {
  return 1 + Math.max(0, skills.wits.level - 1) * 0.12;
}

export function getWitsCrashChance(skills: SurvivorSkills): number {
  return Math.max(0.04, 0.28 * (1 - Math.max(0, skills.wits.level - 1) * 0.14));
}

export function getWitsNoiseMult(skills: SurvivorSkills): number {
  return Math.max(0.58, 1 - Math.max(0, skills.wits.level - 1) * 0.07);
}

export function getFightingBonusMaxHp(skills: SurvivorSkills): number {
  return Math.max(0, skills.fighting.level - 1) * 10;
}

export function getFightingMeleeDamageMult(skills: SurvivorSkills): number {
  return 1 + Math.max(0, skills.fighting.level - 1) * 0.08;
}

export function getShootingDamageMult(skills: SurvivorSkills): number {
  return 1 + Math.max(0, skills.shooting.level - 1) * 0.08;
}

export function getShootingSpreadMult(skills: SurvivorSkills): number {
  return Math.max(0.4, 1 - Math.max(0, skills.shooting.level - 1) * 0.1);
}

export function getShootingReloadMult(skills: SurvivorSkills): number {
  return Math.max(0.52, 1 - Math.max(0, skills.shooting.level - 1) * 0.08);
}

export function getShootingHeadshotBonus(skills: SurvivorSkills): number {
  return Math.max(0, skills.shooting.level - 1) * 0.04;
}
