import {
  BASE_CRAFT_RECIPES,
  BASE_FACILITIES,
  canAfford,
  getBaseDamageMult,
  getBaseSafeRadius,
  getBaseSurvivorCap,
  type ResourceCost,
} from '../data/baseUpgrades';
import { CONSUMABLE_META, RESOURCE_META } from '../data/catalog';
import {
  formatSkillStars,
  getSkillXpRequired,
  SKILL_IDS,
  SKILL_MAX_LEVEL,
  SKILL_META,
} from '../data/skills';
import type { ControlMode } from '../systems/SaveSystem';
import type {
  BaseFacilityId,
  CommunityState,
  ConsumableType,
  NPCSurvivor,
  ResourceType,
  Survivor,
  SurvivorQuest,
  SurvivorSkills,
} from '../types/game';

export type PauseTab = 'bag' | 'base' | 'survivors' | 'settings';

export interface PauseMenuActions {
  onEquipMelee: (index: number) => void;
  onEquipRanged: (index: number) => void;
  onUseItem: (type: ConsumableType) => void;
  onDropRucksack: () => void;
  onUpgradeFacility: (facilityId: BaseFacilityId) => void;
  onCraftRecipe: (recipeId: 'plague_cure' | 'ammo_pack' | 'molotov_pack' | 'bandages') => void;
  onToggleFollower: (npcId: string) => void;
  onSwitchSurvivor: (npcId: string) => void;
  onToggleMute: () => void;
  onToggleMusicMute: () => void;
  onChangeControlMode: (mode: ControlMode) => void;
  onManualSave: () => void;
  onReturnToMainMenu: () => void;
  onNewRun: () => void;
  onClose: () => void;
}

export interface PauseMenuRenderState {
  player: Survivor;
  community: CommunityState;
  npcs: NPCSurvivor[];
  quests: SurvivorQuest[];
  muted: boolean;
  musicMuted: boolean;
  isTouchMode: boolean;
  isGamepadMode: boolean;
  gamepadName: string;
  atHomeBase: boolean;
  controlMode: ControlMode;
}

export class PauseMenuModal {
  private modal: HTMLElement;
  private body: HTMLElement;
  private tabBtns: NodeListOf<HTMLButtonElement>;
  private actions: PauseMenuActions;

  public isOpen = false;
  public activeTab: PauseTab = 'bag';
  private lastState: PauseMenuRenderState | null = null;
  private newRunConfirmArmed = false;
  private newRunConfirmTimer: number | null = null;

  constructor(root: HTMLElement, actions: PauseMenuActions) {
    this.actions = actions;
    this.modal = document.createElement('div');
    this.modal.id = 'pause-modal';
    this.modal.className = 'modal-backdrop hidden';
    this.modal.innerHTML = `
      <div class="inv-card pause-card panel">
        <div class="inv-header">
          <div>
            <div class="eyebrow">OAKWOOD COMMUNITY • PAUSE MENU</div>
            <h2 id="pause-title">Marcus Vance</h2>
          </div>
          <button id="btn-pause-close" class="hud-btn" type="button">Resume<span class="key-hint"> [Tab]</span></button>
        </div>
        <div class="pause-tabs" role="tablist">
          <button class="ptab active" data-tab="bag" type="button">Bag</button>
          <button class="ptab" data-tab="base" type="button">Base & Stock</button>
          <button class="ptab" data-tab="survivors" type="button">Survivors</button>
          <button class="ptab" data-tab="settings" type="button">Settings</button>
        </div>
        <div id="pause-body" class="inv-body"></div>
      </div>
    `;
    root.appendChild(this.modal);

    this.body = this.modal.querySelector('#pause-body')!;
    this.tabBtns = this.modal.querySelectorAll('.ptab');

    this.modal.querySelector('#btn-pause-close')!.addEventListener('click', () => this.actions.onClose());
    this.tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab as PauseTab;
        if (!tab) return;
        this.activeTab = tab;
        this.resetNewRunConfirm();
        this.updateTabButtons();
        if (this.lastState) this.render(this.lastState);
      });
    });
  }

  private updateTabButtons(): void {
    this.tabBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === this.activeTab);
    });
  }

  public cycleTab(delta: -1 | 1): void {
    const order: PauseTab[] = ['bag', 'base', 'survivors', 'settings'];
    const idx = order.indexOf(this.activeTab);
    const nextIdx = (idx + delta + order.length) % order.length;
    this.activeTab = order[nextIdx];
    this.resetNewRunConfirm();
    this.updateTabButtons();
    if (this.lastState) this.render(this.lastState);
  }

  private resetNewRunConfirm(): void {
    this.newRunConfirmArmed = false;
    if (this.newRunConfirmTimer !== null) {
      window.clearTimeout(this.newRunConfirmTimer);
      this.newRunConfirmTimer = null;
    }
  }

  public setOpen(open: boolean, state?: PauseMenuRenderState, tab?: PauseTab): void {
    this.isOpen = open;
    if (tab) {
      this.activeTab = tab;
      this.updateTabButtons();
    }
    this.modal.classList.toggle('hidden', !open);
    if (!open) {
      this.resetNewRunConfirm();
      return;
    }
    if (state) {
      this.render(state);
    }
  }

  public render(state: PauseMenuRenderState): void {
    this.lastState = state;
    const { player, community } = state;

    const title = this.modal.querySelector('#pause-title');
    if (title) {
      const dmgPct = Math.round((getBaseDamageMult(community.baseUpgrades) - 1) * 100);
      title.textContent = `${player.name} • Day ${community.dayNumber}${dmgPct > 0 ? ` (+${dmgPct}% DMG)` : ''}`;
    }

    if (this.activeTab === 'bag') {
      this.renderBagTab(state);
    } else if (this.activeTab === 'base') {
      this.renderBaseTab(state);
    } else if (this.activeTab === 'survivors') {
      this.renderSurvivorsTab(state);
    } else {
      this.renderSettingsTab(state);
    }
  }

  private formatCostHtml(cost: ResourceCost, resources: Record<ResourceType, number>): string {
    const entries = Object.entries(cost) as Array<[ResourceType, number]>;
    if (entries.length === 0) return '<span class="cost-chip ok">Built</span>';
    return entries
      .map(([k, amt]) => {
        const have = resources[k] ?? 0;
        const ok = have >= amt;
        return `<span class="cost-chip ${ok ? 'ok' : 'bad'}">${amt} ${RESOURCE_META[k].short} (${have})</span>`;
      })
      .join('');
  }

  private renderBagTab(state: PauseMenuRenderState): void {
    const { player, community } = state;
    const dmgPct = Math.round((getBaseDamageMult(community.baseUpgrades) - 1) * 100);

    const consumablesHtml = (['bandage', 'snacks', 'plague_cure', 'firecracker', 'molotov'] as ConsumableType[])
      .map((k) => {
        const meta = CONSUMABLE_META[k];
        const count = player.consumables[k];
        const canUse = k === 'bandage' || k === 'snacks' || k === 'plague_cure';
        return `
          <div class="inv-row">
            <div>
              <strong>${meta.name} <span class="qty">x${count}</span></strong>
              <small>${meta.description}</small>
            </div>
            ${
              canUse
                ? `<button class="hud-btn" data-use="${k}" ${count <= 0 ? 'disabled' : ''}>Use</button>`
                : `<span class="tag">Throw<span class="key-hint"> [Q]</span></span>`
            }
          </div>
        `;
      })
      .join('');

    const meleeHtml = player.stashedMelee.length
      ? player.stashedMelee
          .map(
            (w, i) => `
          <div class="inv-row">
            <div>
              <strong>${w.name}</strong>
              <small>DMG ${w.damage} • Reach ${w.range} • ${w.style.toUpperCase()}</small>
            </div>
            <button class="hud-btn" data-melee="${i}">Equip</button>
          </div>
        `,
          )
          .join('')
      : '<div class="empty-note">No extra melee weapons in backpack.</div>';

    const rangedHtml = player.stashedRanged.length
      ? player.stashedRanged
          .map(
            (w, i) => `
          <div class="inv-row">
            <div>
              <strong>${w.name}</strong>
              <small>DMG ${w.damage}x${w.pellets} • Mag ${w.ammoInMag}/${w.magSize}</small>
            </div>
            <button class="hud-btn" data-ranged="${i}">Equip</button>
          </div>
        `,
          )
          .join('')
      : '<div class="empty-note">No extra firearms in backpack.</div>';

    this.body.innerHTML = `
      <div class="pause-stat-strip">
        <div class="pstat"><span>HP</span><strong>${Math.ceil(player.hp)}/${player.maxHp}</strong></div>
        <div class="pstat"><span>STAMINA</span><strong>${Math.round(player.stamina)}/${Math.round(player.fatigueCap)}</strong></div>
        <div class="pstat"><span>PLAGUE</span><strong class="${player.plagueInfection > 0 ? 'danger-txt' : ''}">${Math.round(player.plagueInfection)}%</strong></div>
        <div class="pstat"><span>WORKSHOP</span><strong>+${dmgPct}% DMG</strong></div>
      </div>

      <div class="inv-section">
        <h3>Survivor Skills (${player.role})</h3>
        <div class="skills-grid">
          ${SKILL_IDS.map((id) => {
            const meta = SKILL_META[id];
            const prog = player.skills[id];
            const req = getSkillXpRequired(prog.level);
            const pct = prog.level >= SKILL_MAX_LEVEL ? 100 : Math.min(100, Math.round((prog.xp / Math.max(1, req)) * 100));
            return `
              <div class="skill-card">
                <div class="skill-top">
                  <strong>${meta.name}</strong>
                  <span class="skill-lvl" style="color:${meta.color}">${prog.level >= SKILL_MAX_LEVEL ? 'MAX Lv 7' : `Lv ${prog.level}/${SKILL_MAX_LEVEL}`}</span>
                </div>
                <div class="skill-stars" style="color:${meta.color}">${formatSkillStars(prog.level)}</div>
                <div class="skill-bar"><div class="skill-bar-fill" style="width:${pct}%;background:${meta.color}"></div></div>
                <small>${meta.bonusLabel(prog.level)}</small>
                <small class="skill-src">${prog.level >= SKILL_MAX_LEVEL ? 'Mastered' : `${Math.floor(prog.xp)}/${req} XP • ${meta.xpSource}`}</small>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="inv-section">
        <h3>Equipped Loadout</h3>
        <div class="inv-row">
          <div>
            <strong>Melee: ${player.meleeWeapon.name}</strong>
            <small>DMG ${player.meleeWeapon.damage} • Durability ${player.meleeWeapon.durability}/${player.meleeWeapon.maxDurability}</small>
          </div>
          <span class="tag active">EQUIPPED</span>
        </div>
        <div class="inv-row">
          <div>
            <strong>Sidearm: ${player.rangedWeapon.name}</strong>
            <small>Loaded ${player.rangedWeapon.ammoInMag}/${player.rangedWeapon.magSize} • Reserve ${player.ammoReserve}</small>
          </div>
          <span class="tag active">EQUIPPED</span>
        </div>
        <div class="inv-row">
          <div>
            <strong>Carried Rucksack: ${player.rucksack ? player.rucksack.label : 'None'}</strong>
            <small>${player.rucksack ? 'Deposit at Oakwood Supply Locker (or deliver to a quest survivor).' : 'Loot buildings for bulk resource rucksacks.'}</small>
          </div>
          ${
            player.rucksack
              ? '<button id="btn-drop-ruck" class="hud-btn danger">Drop</button>'
              : '<span class="tag">EMPTY</span>'
          }
        </div>
      </div>

      <div class="inv-section">
        <h3>Supplies & Medicine</h3>
        ${consumablesHtml}
      </div>

      <div class="inv-section">
        <h3>Stashed Melee</h3>
        ${meleeHtml}
      </div>

      <div class="inv-section">
        <h3>Stashed Firearms</h3>
        ${rangedHtml}
      </div>
    `;

    this.body.querySelectorAll('[data-use]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const type = (btn as HTMLElement).dataset.use as ConsumableType;
        this.actions.onUseItem(type);
        if (this.lastState) this.render(this.lastState);
      });
    });

    this.body.querySelectorAll('[data-melee]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number((btn as HTMLElement).dataset.melee);
        this.actions.onEquipMelee(idx);
        if (this.lastState) this.render(this.lastState);
      });
    });

    this.body.querySelectorAll('[data-ranged]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number((btn as HTMLElement).dataset.ranged);
        this.actions.onEquipRanged(idx);
        if (this.lastState) this.render(this.lastState);
      });
    });

    const dropBtn = this.body.querySelector('#btn-drop-ruck');
    if (dropBtn) {
      dropBtn.addEventListener('click', () => {
        this.actions.onDropRucksack();
        if (this.lastState) this.render(this.lastState);
      });
    }
  }

  private renderBaseTab(state: PauseMenuRenderState): void {
    const { community, npcs } = state;
    const res = community.resources;
    const upgrades = community.baseUpgrades;
    const commCount = 1 + npcs.filter((n) => n.alive && n.faction === 'community').length;
    const commCap = getBaseSurvivorCap(upgrades);
    const safeR = getBaseSafeRadius(upgrades);

    const stockpileHtml = (['food', 'meds', 'ammo', 'materials', 'fuel'] as ResourceType[])
      .map((r) => {
        const meta = RESOURCE_META[r];
        return `
          <div class="stock-card">
            <span class="res-dot" style="background:${meta.color}"></span>
            <span class="stock-name">${meta.short}</span>
            <strong>${res[r]}</strong>
          </div>
        `;
      })
      .join('');

    const facilitiesHtml = BASE_FACILITIES.map((fac) => {
      const curLvl = upgrades[fac.id] ?? 0;
      const curDef = fac.levels.find((l) => l.level === curLvl);
      const nextDef = fac.levels.find((l) => l.level === curLvl + 1);
      const affordable = nextDef ? canAfford(res, nextDef.cost) : false;

      return `
        <div class="facility-card">
          <div class="facility-top">
            <div>
              <strong style="color:${fac.accent}">${fac.name}</strong>
              <small>${fac.description}</small>
            </div>
            <span class="tag ${curLvl > 0 ? 'active' : ''}">LV ${curLvl}/3</span>
          </div>
          ${curDef ? `<div class="fac-effect cur">Active: ${curDef.effect}</div>` : '<div class="fac-effect none">Not built yet</div>'}
          ${
            nextDef
              ? `
            <div class="fac-upgrade-row">
              <div class="fac-next">
                <span>Lv ${nextDef.level}: ${nextDef.effect}</span>
                <div class="cost-row">${this.formatCostHtml(nextDef.cost, res)}</div>
              </div>
              <button class="hud-btn ${affordable ? 'upgrade-ready' : ''}" data-upgrade="${fac.id}" ${!affordable ? 'disabled' : ''}>Upgrade</button>
            </div>
          `
              : '<div class="fac-maxed">MAX LEVEL REACHED</div>'
          }
        </div>
      `;
    }).join('');

    const craftHtml = BASE_CRAFT_RECIPES.map((rec) => {
      const facLvl = upgrades[rec.requiresFacility] ?? 0;
      const unlocked = facLvl >= rec.requiresLevel;
      const affordable = unlocked && canAfford(res, rec.cost);
      const reqFac = BASE_FACILITIES.find((f) => f.id === rec.requiresFacility);
      return `
        <div class="inv-row craft-row">
          <div>
            <strong>${rec.name} <span class="qty">(${rec.grantText})</span></strong>
            <div class="cost-row">
              ${
                unlocked
                  ? this.formatCostHtml(rec.cost, res)
                  : `<span class="cost-chip bad">Requires ${reqFac?.name ?? rec.requiresFacility} Lv ${rec.requiresLevel}</span>`
              }
            </div>
          </div>
          <button class="hud-btn" data-craft="${rec.id}" ${!affordable ? 'disabled' : ''}>Craft</button>
        </div>
      `;
    }).join('');

    this.body.innerHTML = `
      <div class="inv-section">
        <h3>Community Rucksack Stockpile</h3>
        <div class="stock-grid">${stockpileHtml}</div>
        <div class="pause-stat-strip compact">
          <div class="pstat"><span>HEARTS LEFT</span><strong>${community.plagueHeartsRemaining}</strong></div>
          <div class="pstat"><span>TOWERS</span><strong>${community.vantagePointsSurveyed}/${community.vantagePointsTotal}</strong></div>
          <div class="pstat"><span>SAFE ZONE</span><strong>${safeR}px</strong></div>
          <div class="pstat"><span>SURVIVORS</span><strong>${commCount}/${commCap}</strong></div>
          <div class="pstat"><span>ZEDS KILLED</span><strong>${community.zombiesKilled}</strong></div>
        </div>
      </div>

      <div class="inv-section">
        <h3>Oakwood Base Facilities</h3>
        ${facilitiesHtml}
      </div>

      <div class="inv-section">
        <h3>Field Workshop & Infirmary Crafting</h3>
        ${craftHtml}
      </div>
    `;

    this.body.querySelectorAll('[data-upgrade]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const facId = (btn as HTMLElement).dataset.upgrade as BaseFacilityId;
        this.actions.onUpgradeFacility(facId);
        if (this.lastState) this.render(this.lastState);
      });
    });

    this.body.querySelectorAll('[data-craft]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const recipeId = (btn as HTMLElement).dataset.craft as
          | 'plague_cure'
          | 'ammo_pack'
          | 'molotov_pack'
          | 'bandages';
        this.actions.onCraftRecipe(recipeId);
        if (this.lastState) this.render(this.lastState);
      });
    });
  }

  private formatSkillChips(skills: SurvivorSkills): string {
    return `<div class="skill-chips">${SKILL_IDS.map((id) => {
      const m = SKILL_META[id];
      const lvl = skills[id]?.level ?? 1;
      return `<span class="skill-chip" style="border-color:${m.color}44;color:${m.color}">${m.short} ${lvl}</span>`;
    }).join('')}</div>`;
  }

  private renderSurvivorsTab(state: PauseMenuRenderState): void {
    const { player, community, npcs, quests } = state;
    const allies = npcs.filter((n) => n.alive && n.faction === 'community' && !n.controlledByPlayer && n.id !== player.id);
    const fallenCount = npcs.filter((n) => !n.alive && n.faction === 'community').length;
    const cap = getBaseSurvivorCap(community.baseUpgrades);

    const alliesHtml = allies.length
      ? allies
          .map(
            (n) => `
          <div class="inv-row roster-row">
            <div>
              <strong>${n.name} <span class="faction-badge ${n.originFaction}">${n.originFaction.toUpperCase()}</span></strong>
              <small>${n.role} • ${n.rangedWeapon.name} • HP ${Math.ceil(n.hp)}/${n.maxHp} • ${n.followingPlayer ? 'Following' : 'Resting at Base'}</small>
              ${this.formatSkillChips(n.skills)}
            </div>
            <div class="roster-actions">
              <button class="hud-btn ${state.atHomeBase ? 'upgrade-ready' : ''}" data-switch="${n.id}" ${state.atHomeBase ? '' : 'disabled title="Return to Oakwood Base to switch"'}>
                ${state.atHomeBase ? 'Switch' : 'At Base'}
              </button>
              <button class="hud-btn ${n.followingPlayer ? 'upgrade-ready' : ''}" data-follow="${n.id}">
                ${n.followingPlayer ? 'Following' : 'Follow'}
              </button>
            </div>
          </div>
        `,
          )
          .join('')
      : '<div class="empty-note">No other living community survivors yet. Complete Civilian or Military errands to recruit allies!</div>';

    const questOrder: Record<SurvivorQuest['state'], number> = {
      ready: 0,
      active: 1,
      available: 2,
      completed: 3,
    };
    const sortedQuests = [...quests].sort((a, b) => questOrder[a.state] - questOrder[b.state]);

    const questsHtml = sortedQuests
      .map((q) => {
        const giverNpc = npcs.find((n) => n.id === q.giverId);
        const stateLabel =
          q.state === 'ready'
            ? 'TURN IN READY'
            : q.state === 'active'
              ? `IN PROGRESS (${q.progress}/${q.targetCount})`
              : q.state === 'completed'
                ? 'COMPLETED'
                : 'UNACCEPTED';
        const stateCls =
          q.state === 'ready'
            ? 'ready'
            : q.state === 'active'
              ? 'active'
              : q.state === 'completed'
                ? 'done'
                : '';

        return `
          <div class="quest-card ${stateCls}">
            <div class="quest-top">
              <strong>${q.title} <span class="faction-badge ${q.giverFaction}">${q.giverFaction.toUpperCase()}</span></strong>
              <span class="tag ${q.state === 'ready' || q.state === 'completed' ? 'active' : ''}">${stateLabel}</span>
            </div>
            <small>${q.description}</small>
            <div class="quest-foot">
              <span>Giver: ${q.giverName}${giverNpc && !giverNpc.alive ? ' (Lost)' : ''}</span>
              <span>Reward: ${q.rewardText}</span>
            </div>
          </div>
        `;
      })
      .join('');

    const militiaAlive = npcs.filter((n) => n.alive && n.faction === 'militia').length;
    const militiaTotal = npcs.filter((n) => n.originFaction === 'militia').length;

    this.body.innerHTML = `
      <div class="inv-section">
        <h3>Oakwood Community Roster (${1 + allies.length}/${cap} Beds${fallenCount > 0 ? ` • ${fallenCount} Fallen` : ''})</h3>
        <div class="inv-row roster-row">
          <div>
            <strong>${player.name} <span class="faction-badge community">ACTIVE</span></strong>
            <small>${player.role} • ${player.traits.join(' • ')}</small>
            ${this.formatSkillChips(player.skills)}
          </div>
          <span class="tag active">PLAYER</span>
        </div>
        ${alliesHtml}
      </div>

      <div class="inv-section">
        <h3>Valley Quests & Errands</h3>
        ${questsHtml}
      </div>

      <div class="inv-section">
        <h3>Valley Factions (3 Groups)</h3>
        <div class="faction-grid">
          <div class="faction-card civilian">
            <strong>Civilian Survivors</strong>
            <small>Regular survivors holding homes & diners. Complete their errands to recruit them.</small>
          </div>
          <div class="faction-card military">
            <strong>Government Military</strong>
            <small>National Guard checkpoints fighting zeds & protecting civilians. Complete missions to recruit.</small>
          </div>
          <div class="faction-card militia">
            <strong>Ironjaw Militia (${militiaAlive}/${militiaTotal} Active)</strong>
            <small>Always hostile opportunistic raiders guarding fuel, hardware & gun shops. Watch for red laser sights!</small>
          </div>
        </div>
      </div>
    `;

    this.body.querySelectorAll('[data-follow]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.follow;
        if (id) {
          this.actions.onToggleFollower(id);
          if (this.lastState) this.render(this.lastState);
        }
      });
    });

    this.body.querySelectorAll('[data-switch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.switch;
        if (id) {
          this.actions.onSwitchSurvivor(id);
        }
      });
    });
  }

  private renderSettingsTab(state: PauseMenuRenderState): void {
    const controlsHtml = state.isGamepadMode
      ? `
        <div class="controls-grid compact-grid">
          <div><strong>Left Stick / L3</strong><span>Move & Sprint Toggle</span></div>
          <div><strong>Right Stick / LT + RT</strong><span>Aim & Shoot Firearm</span></div>
          <div><strong>X / LB / B</strong><span>3-Hit Combo / Parry / Dodge Roll</span></div>
          <div><strong>Y / A / RB</strong><span>Finish & Reload / Loot & Talk / Throw</span></div>
          <div><strong>D-Pad (U / R / L / D)</strong><span>Bandage / Snacks / Throw Slot / Light</span></div>
          <div><strong>Start / View / R3</strong><span>Pause Menu / Map / Crouch</span></div>
        </div>
      `
      : state.isTouchMode
        ? `
        <div class="controls-grid compact-grid">
          <div><strong>Left Stick + Outer Ring</strong><span>Move & Auto-Sprint</span></div>
          <div><strong>Right AIM Stick</strong><span>Drag to Aim • Release or Tap FIRE</span></div>
          <div><strong>HIT / PARRY / DODGE</strong><span>3-Hit Finisher, Deflect & Roll</span></div>
          <div><strong>TALK / LOOT / CLIMB</strong><span>Contextual Action Above Combat Cluster</span></div>
        </div>
      `
        : `
        <div class="controls-grid compact-grid">
          <div><strong>WASD / Shift</strong><span>Move & Sprint / Fast Search</span></div>
          <div><strong>LMB / V / F</strong><span>3-Hit Finisher / Parry / Execution</span></div>
          <div><strong>RMB + LMB / R</strong><span>Aim Firearm / Reload</span></div>
          <div><strong>E / Q / C / T / M</strong><span>Talk & Loot / Throw / Crouch / Light / Map</span></div>
        </div>
      `;

    const controlsTitle = state.isGamepadMode
      ? `Controller${state.gamepadName ? ` • ${state.gamepadName.slice(0, 26)}` : ''}`
      : state.isTouchMode
        ? 'Touchscreen'
        : 'Keyboard & Mouse';

    this.body.innerHTML = `
      <div class="inv-section">
        <h3>Game Settings & Persistence</h3>
        <div class="inv-row">
          <div>
            <strong>Sound Effects</strong>
            <small>Web Audio gunfire, melee, search, and alert cues</small>
          </div>
          <button id="btn-set-mute" class="hud-btn">${state.muted ? 'SFX: OFF' : 'SFX: ON'}</button>
          <button id="btn-set-music" class="hud-btn">${state.musicMuted ? 'Music: OFF' : 'Music: ON'}</button>
        </div>
        <div class="inv-row">
          <div>
            <strong>Controls Mode</strong>
            <small>Auto-detect device or force touch/keyboard</small>
          </div>
          <div class="seg-group" id="pause-ctrl-seg">
            <button class="seg-btn ${state.controlMode === 'auto' ? 'active' : ''}" data-ctrl-mode="auto" type="button">Auto</button>
            <button class="seg-btn ${state.controlMode === 'touch' ? 'active' : ''}" data-ctrl-mode="touch" type="button">Touch</button>
            <button class="seg-btn ${state.controlMode === 'desktop' ? 'active' : ''}" data-ctrl-mode="desktop" type="button">Keys</button>
          </div>
        </div>
        <div class="inv-row">
          <div>
            <strong>Manual Save Checkpoint</strong>
            <small>Auto-saves every 4s and on milestones; click to save immediately</small>
          </div>
          <button id="btn-set-save" class="hud-btn upgrade-ready">Save Now</button>
        </div>
        <div class="inv-row">
          <div>
            <strong>Main Menu</strong>
            <small>Save current run and return to the title screen</small>
          </div>
          <button id="btn-set-mainmenu" class="hud-btn">Save & Menu</button>
        </div>
        <div class="inv-row">
          <div>
            <strong>Restart Valley Run</strong>
            <small>Clears current progress and starts a fresh run at Day 1</small>
          </div>
          <button id="btn-set-newrun" class="hud-btn ${this.newRunConfirmArmed ? 'danger' : ''}">
            ${this.newRunConfirmArmed ? 'Confirm Reset?' : 'New Run'}
          </button>
        </div>
      </div>

      <div class="inv-section">
        <h3>Controls (${controlsTitle})</h3>
        ${controlsHtml}
      </div>
    `;

    this.body.querySelector('#btn-set-mute')?.addEventListener('click', () => {
      this.actions.onToggleMute();
      if (this.lastState) {
        this.lastState.muted = !this.lastState.muted;
        this.render(this.lastState);
      }
    });
    this.body.querySelector('#btn-set-music')?.addEventListener('click', () => {
      this.actions.onToggleMusicMute();
      if (this.lastState) {
        this.lastState.musicMuted = !this.lastState.musicMuted;
        this.render(this.lastState);
      }
    });

    this.body.querySelectorAll('#pause-ctrl-seg [data-ctrl-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = (btn as HTMLElement).dataset.ctrlMode as ControlMode;
        if (!mode) return;
        this.actions.onChangeControlMode(mode);
        if (this.lastState) {
          this.lastState.controlMode = mode;
          this.lastState.isTouchMode = mode === 'touch' ? true : mode === 'desktop' ? false : this.lastState.isTouchMode;
          this.render(this.lastState);
        }
      });
    });

    this.body.querySelector('#btn-set-save')?.addEventListener('click', () => {
      this.actions.onManualSave();
      const saveBtn = this.body.querySelector('#btn-set-save');
      if (saveBtn) saveBtn.textContent = 'Saved!';
    });

    this.body.querySelector('#btn-set-mainmenu')?.addEventListener('click', () => {
      this.actions.onReturnToMainMenu();
    });

    this.body.querySelector('#btn-set-newrun')?.addEventListener('click', () => {
      if (!this.newRunConfirmArmed) {
        this.newRunConfirmArmed = true;
        if (this.newRunConfirmTimer !== null) window.clearTimeout(this.newRunConfirmTimer);
        this.newRunConfirmTimer = window.setTimeout(() => {
          this.newRunConfirmArmed = false;
          if (this.isOpen && this.activeTab === 'settings' && this.lastState) {
            this.render(this.lastState);
          }
        }, 3000);
        if (this.lastState) this.render(this.lastState);
        return;
      }
      this.resetNewRunConfirm();
      this.actions.onNewRun();
    });
  }
}
