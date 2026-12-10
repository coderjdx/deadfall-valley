import { SoundEngine, type MusicMood } from '../audio/SoundEngine';
import { cloneArmor, cloneMelee, cloneRanged, getActiveFirearm, THROWABLE_META } from '../data/catalog';
import { cloneStats, getCharacterById } from '../data/characters';
import { CombatSystem, interruptPlayerBandage, type CombatCallbacks } from '../systems/CombatSystem';
import { FogOfWar } from '../systems/FogOfWar';
import { NoiseSystem } from '../systems/NoiseSystem';
import { ParticleSystem } from '../systems/ParticleSystem';
import {
  SaveSystem,
  type ControlMode,
  type SaveData,
  type SavedContainerState,
  type SavedDoorState,
  type SavedPlagueHeartState,
  type SavedVantageState,
  type UserSettings,
} from '../systems/SaveSystem';
import { ScavengeSystem, type InteractionPrompt } from '../systems/ScavengeSystem';
import { isNpcHostile, SurvivorSystem } from '../systems/SurvivorSystem';
import { ZombieAI } from '../systems/ZombieAI';
import type {
  Building,
  CommunityState,
  Container,
  ContainerLootItem,
  FirearmSlot,
  NPCSurvivor,
  Rect,
  Segment,
  Survivor,
  VantagePoint,
  Vec2,
  Zombie,
} from '../types/game';
import { HUD } from '../ui/HUD';
import { MapModal } from '../ui/MapModal';
import { PauseMenuModal, type PauseMenuRenderState, type PauseTab } from '../ui/PauseMenuModal';
import { TouchControls } from '../ui/TouchControls';
import { Lighting } from '../world/Lighting';
import { generateNeighborhood } from '../world/NeighborhoodGenerator';
import { renderTerrainLayer, resolveWaterAndRockCollisions, type WorldData } from '../world/TileMap';
import { Camera } from './Camera';
import { AssetLoader, getCharacterSpriteKey, getWeaponSpriteKey, getZombieSpriteKey } from './AssetLoader';
import { GamepadManager, GP } from './GamepadManager';
import { Input } from './Input';
import {
  buildWallSegments,
  dist,
  hasLineOfSight,
  pointInRect,
  resolveCircleCircle,
  resolveCircleRect,
} from './Physics';

export class Game {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private input: Input;
  private camera: Camera;
  private sound: SoundEngine;
  private lighting: Lighting;
  private noise: NoiseSystem;
  private particles: ParticleSystem;
  private combat: CombatSystem;
  private scavenge: ScavengeSystem;
  private zombieAI: ZombieAI;
  private survivors: SurvivorSystem;
  private assets: AssetLoader;
  private fog!: FogOfWar;
  private hud: HUD;
  private pauseModal: PauseMenuModal;
  private mapModal: MapModal;
  private touchControls: TouchControls;
  private gamepad: GamepadManager;
  private unsubTouchMode: () => void;
  private gpFocusedEl: HTMLElement | null = null;
  private prevHurtFlash = 0;

  private world!: WorldData;
  private player!: Survivor;
  private community!: CommunityState;
  private wallSegments: Segment[] = [];
  private solidSegments: Segment[] = [];
  private wallFenceSegments: Segment[] = [];

  private started = false;
  private paused = false;
  private victoryDismissed = false;
  private elapsedSeconds = 0;
  private lastFrameMs = 0;
  private rafId = 0;
  private viewW = 1280;
  private viewH = 720;
  private dpr = 1;

  private currentPrompt: InteractionPrompt | null = null;
  private nearestNpcTarget: NPCSurvivor | null = null;
  private combatMusicTimer = 0;
  private stealthTarget: Zombie | null = null;
  private ghostSpawnTimer = 0;
  private extractionWaveIndex = 0;
  private extractionFlareTimer = 0;
  private autoSaveTimer = 0;
  private readonly autoSaveInterval = 4.0;
  private settings: UserSettings;
  private startingCharId = 'char_marcus';

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D Canvas context unavailable');
    this.ctx = ctx;

    this.settings = SaveSystem.loadSettings();
    this.input = new Input(canvas);
    this.input.setControlMode(this.settings.controlMode);
    this.camera = new Camera();
    this.sound = new SoundEngine();
    this.sound.setSfxMuted(this.settings.muted);
    this.sound.setMusicMuted(this.settings.musicMuted);
    this.lighting = new Lighting();
    this.noise = new NoiseSystem();
    this.particles = new ParticleSystem();
    this.combat = new CombatSystem();
    this.scavenge = new ScavengeSystem();
    this.zombieAI = new ZombieAI();
    this.survivors = new SurvivorSystem();
    this.assets = new AssetLoader();
    void this.assets.loadAll();

    this.hud = new HUD(hudRoot, {
      onNewGame: (characterId) => this.startNewGame(characterId),
      onLoadGame: () => this.loadSavedGame(),
      onRestartGame: () => this.openCharacterSelectForNewRun(),
      onContinueAfterVictory: () => {
        this.victoryDismissed = true;
        this.hud.showVictory(false);
        this.saveProgress(true);
      },
      onReturnToTitle: () => this.returnToMainMenu(),
      onToggleMute: () => this.toggleMuteSetting(),
      onToggleMusicMute: () => this.toggleMusicSetting(),
      onChangeControlMode: (mode) => this.setControlModeSetting(mode),
      onDeleteSave: () => {
        SaveSystem.clear();
        SaveSystem.setSessionActive(false);
        this.refreshMainMenu();
      },
      onOpenMenu: () => this.togglePauseMenu(),
      onOpenMap: () => this.toggleMap(),
      onUseHealSlot: () => this.handleUseHealSlot(),
      onSelectThrowableSlot: () => this.handleSelectThrowableSlot(),
      onSelectFirearmSlot: (slot) => this.toggleFirearmSlot(slot),
    });

    this.pauseModal = new PauseMenuModal(hudRoot, {
      onToggleFollower: (npcId) => {
        this.survivors.toggleFollower(npcId);
        this.saveProgress(true);
      },
      onToggleMute: () => this.toggleMuteSetting(),
      onToggleMusicMute: () => this.toggleMusicSetting(),
      onChangeControlMode: (mode) => this.setControlModeSetting(mode),
      onManualSave: () => this.saveProgress(false),
      onReturnToMainMenu: () => this.returnToMainMenu(),
      onNewRun: () => this.openCharacterSelectForNewRun(),
      onClose: () => this.togglePauseMenu(false),
    });

    this.mapModal = new MapModal(hudRoot, () => this.toggleMap(false));
    this.touchControls = new TouchControls(hudRoot);
    this.gamepad = new GamepadManager((connected) => {
      if (connected) {
        this.hud.showAutoSaveNotice('Controller connected');
      } else {
        this.input.setGamepadMode(false);
        this.clearGamepadFocus();
        this.hud.showAutoSaveNotice('Controller disconnected');
      }
      if (this.pauseModal.isOpen) {
        this.pauseModal.render(this.getPauseMenuState());
      }
    });
    this.unsubTouchMode = this.input.onTouchModeChange((active) => {
      if (!active) this.touchControls.reset();
    });

    const saved = SaveSystem.load();
    if (saved && saved.player?.alive && saved.inGame && SaveSystem.isSessionActive() && this.restoreFromSave(saved)) {
      this.started = true;
      this.paused = false;
      this.hud.showTitle(false);
      this.hud.showAutoSaveNotice('Progress restored');
    } else {
      this.initNewRun();
      this.started = false;
      this.hud.showTitle(true);
      this.refreshMainMenu();
    }

    this.handleResize();
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('beforeunload', this.onPageHideSave);
    window.addEventListener('pagehide', this.onPageHideSave);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('touchstart', this.onUserGestureUnlockAudio, { passive: true });
    window.addEventListener('pointerdown', this.onUserGestureUnlockAudio, { passive: true });
    window.addEventListener('keydown', this.onUserGestureUnlockAudio, { passive: true });
  }

  private onPageHideSave = (): void => {
    this.saveProgress(true);
  };

  private onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') {
      this.saveProgress(true);
    }
  };

  private onUserGestureUnlockAudio = (): void => {
    this.sound.unlock();
  };

  private handleResize = (): void => {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.viewW = window.innerWidth;
    this.viewH = window.innerHeight;
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);
    this.camera.setViewport(this.viewW, this.viewH);
  };

  private getActiveCompanionCount(): number {
    return this.survivors.npcs.filter(
      (n) =>
        n.alive &&
        !n.controlledByPlayer &&
        n.faction === 'community' &&
        (n.followingPlayer || dist(n.pos, this.player.pos) <= 650),
    ).length;
  }

  private initNewRun(characterId?: string): void {
    const charDef = getCharacterById(characterId ?? this.startingCharId);
    this.startingCharId = charDef.id;
    this.world = generateNeighborhood();
    this.fog = new FogOfWar(this.world.width, this.world.height);
    this.fog.reset(this.world.startSpawn);
    this.noise = new NoiseSystem();
    this.particles = new ParticleSystem();
    this.combat = new CombatSystem();
    this.zombieAI = new ZombieAI();
    this.zombieAI.spawnInitialPopulation(this.world.startSpawn);
    this.survivors.spawnInitialPopulation(this.world.startSpawn, this.startingCharId);
    this.extractionWaveIndex = 0;
    this.extractionFlareTimer = 0;

    const primaryWeapon = charDef.primaryId ? cloneRanged(charDef.primaryId) : null;
    const sidearmWeapon = cloneRanged(charDef.sidearmId);

    this.player = {
      id: charDef.id,
      name: charDef.name,
      role: charDef.role,
      traits: [...charDef.traits],
      stats: cloneStats(charDef.stats),
      pos: { x: this.world.startSpawn.x, y: this.world.startSpawn.y },
      vel: { x: 0, y: 0 },
      angle: Math.PI * 0.25,
      radius: 13,
      hp: charDef.maxHp,
      maxHp: charDef.maxHp,
      stamina: charDef.maxStamina,
      maxStamina: charDef.maxStamina,
      fatigueCap: charDef.maxStamina,
      plagueInfection: 0,
      isCrouching: false,
      isSprinting: false,
      isAiming: false,
      aimSteadyTimer: 0,
      flashlightOn: true,
      dodgeTimer: 0,
      dodgeCooldown: 0,
      dodgeDir: { x: 0, y: 0 },
      meleeWeapon: cloneMelee(charDef.meleeId),
      primaryWeapon,
      sidearmWeapon,
      activeFirearmSlot: primaryWeapon ? 'primary' : 'sidearm',
      armor: charDef.armorId ? cloneArmor(charDef.armorId) : null,
      ammoReserve: charDef.ammoReserve,
      consumables: { ...charDef.consumables },
      equippedThrowable: charDef.throwable,
      throwableCount: charDef.throwable ? 2 : 0,
      throwableSelected: false,
      equippedHeal:
        charDef.consumables.medkit > 0
          ? 'medkit'
          : charDef.consumables.bandage > 0
            ? 'bandage'
            : null,
      bandageTimer: 0,
      bandageDuration: 2.4,
      pendingHealAmount: 38,
      pendingHealCuresPlague: 0,
      attackCooldown: 0,
      comboStep: 0,
      comboResetTimer: 0,
      swingAnimTimer: 0,
      swingAnimDuration: 0.25,
      reloadTimer: 0,
      reloadDuration: 1.35,
      actionLockTimer: 0,
      stunTimer: 0,
      hurtFlashTimer: 0,
      stepTimer: 0,
      walkCycle: 0,
      moveAngle: -Math.PI * 0.5,
      dodgeDuration: 0.26,
      lastSwingDir: 1,
      recoilTimer: 0,
      muzzleFlashTimer: 0,
      finisherTimer: 0,
      isSearching: false,
      isFastSearching: false,
      staminaRegenDelay: 0,
      exhaustedTimer: 0,
      pendingMelee: null,
      parryTimer: 0,
      parryDuration: 0.28,
      parryCooldown: 0,
      meleeBuffered: false,
      comboTargetId: null,
      alive: true,
    };

    this.community = {
      survivorsKilled: 0,
      zombiesKilled: 0,
      plagueHeartsRemaining: this.world.plagueHearts.length,
      vantagePointsSurveyed: 0,
      vantagePointsTotal: this.world.vantagePoints.length,
      dayTime: 0.42, // Start in clear morning/daylight
      dayNumber: 1,
    };

    this.survivors.syncPlayerToNpc(this.player);

    this.wallSegments = buildWallSegments(this.world.walls, this.world.doors);
    this.rebuildCollisionSegments();
    this.camera.snapTo(this.player.pos, this.world.width, this.world.height);
    this.victoryDismissed = false;
    this.hud.showGameOver(false);
    this.hud.showVictory(false);
    this.pauseModal.setOpen(false);
    this.mapModal.setOpen(false);
    this.touchControls.reset();
  }

  public isInGame(): boolean {
    return this.started && Boolean(this.player?.alive);
  }

  private refreshMainMenu(): void {
    const summary = SaveSystem.getSummary(SaveSystem.load());
    this.hud.updateMainMenu(summary, this.settings);
  }

  private toggleMuteSetting(): void {
    const muted = this.sound.toggleMute();
    this.settings.muted = muted;
    SaveSystem.saveSettings(this.settings);
    this.refreshMainMenu();
    if (this.pauseModal.isOpen) {
      this.pauseModal.render(this.getPauseMenuState());
    }
    if (this.started) this.saveProgress(true);
  }

  private toggleMusicSetting(): void {
    const musicMuted = this.sound.toggleMusicMute();
    this.settings.musicMuted = musicMuted;
    SaveSystem.saveSettings(this.settings);
    this.refreshMainMenu();
    if (this.pauseModal.isOpen) {
      this.pauseModal.render(this.getPauseMenuState());
    }
    if (this.started) this.saveProgress(true);
  }

  private setControlModeSetting(mode: ControlMode): void {
    this.settings.controlMode = mode;
    this.input.setControlMode(mode);
    SaveSystem.saveSettings(this.settings);
    this.refreshMainMenu();
    if (this.pauseModal.isOpen) {
      this.pauseModal.render(this.getPauseMenuState());
    }
  }

  public loadSavedGame(): void {
    const saved = SaveSystem.load();
    if (!saved || !saved.player?.alive || !this.restoreFromSave(saved)) {
      this.startNewGame();
      return;
    }
    this.sound.unlock();
    this.sound.setSfxMuted(this.settings.muted);
    this.sound.setMusicMuted(this.settings.musicMuted);
    this.started = true;
    this.paused = false;
    SaveSystem.setSessionActive(true);
    this.hud.showTitle(false);
    this.hud.showAutoSaveNotice('Saved run loaded');
    (document.activeElement as HTMLElement | null)?.blur();
    this.saveProgress(true, true);
  }

  public openCharacterSelectForNewRun(): void {
    this.started = false;
    this.paused = false;
    SaveSystem.setSessionActive(false);
    this.pauseModal.setOpen(false);
    this.mapModal.setOpen(false);
    this.touchControls.reset();
    this.refreshMainMenu();
    this.hud.openCharacterSelect();
  }

  public startNewGame(characterId?: string): void {
    this.sound.unlock();
    SaveSystem.clear();
    this.initNewRun(characterId);
    this.sound.setSfxMuted(this.settings.muted);
    this.sound.setMusicMuted(this.settings.musicMuted);
    this.started = true;
    this.paused = false;
    SaveSystem.setSessionActive(true);
    this.hud.showTitle(false);
    this.hud.showSectorBanner(
      'ESCAPE DEADFALL VALLEY',
      'Reach the Southport Evac Helipad in the SE corner — stay quiet & scavenge',
    );
    (document.activeElement as HTMLElement | null)?.blur();
    this.saveProgress(true, true);
  }

  public returnToMainMenu(): void {
    if (this.started && this.player?.alive) {
      this.saveProgress(true, false);
    }
    this.started = false;
    this.paused = false;
    SaveSystem.setSessionActive(false);
    this.pauseModal.setOpen(false);
    this.mapModal.setOpen(false);
    this.touchControls.reset();
    this.hud.showGameOver(false);
    this.hud.showVictory(false);
    this.hud.showTitle(true);
    this.refreshMainMenu();
  }

  public startGame(): void {
    this.startNewGame();
  }

  public restartGame(): void {
    this.startNewGame();
  }

  private getPauseMenuState(): PauseMenuRenderState {
    return {
      player: this.player,
      community: this.community,
      npcs: this.survivors.npcs,
      quests: this.survivors.quests,
      muted: this.sound.muted,
      musicMuted: this.sound.musicMuted,
      isTouchMode: this.input.isTouchMode,
      isGamepadMode: this.input.isGamepadMode,
      gamepadName: this.gamepad.padName,
      evacDistanceM: Math.max(0, Math.round(dist(this.player.pos, this.world.extractionZone.pos) / 10)),
      controlMode: this.settings.controlMode,
    };
  }

  private togglePauseMenu(force?: boolean, tab?: PauseTab): void {
    if (!this.started || !this.player.alive) return;
    const next = force !== undefined ? force : !this.pauseModal.isOpen;
    if (next && this.mapModal.isOpen) {
      this.mapModal.setOpen(false);
    }
    this.survivors.syncQuestProgress(this.player, this.world.vantagePoints, this.world.plagueHearts);
    this.pauseModal.setOpen(next, this.getPauseMenuState(), tab);
    this.paused = next || this.mapModal.isOpen;
    if (next) {
      this.touchControls.reset();
    } else {
      (document.activeElement as HTMLElement | null)?.blur();
    }
  }

  private toggleMap(force?: boolean): void {
    if (!this.started || !this.player.alive) return;
    const next = force !== undefined ? force : !this.mapModal.isOpen;
    if (next && this.pauseModal.isOpen) {
      this.pauseModal.setOpen(false);
    }
    this.mapModal.setOpen(
      next,
      this.world,
      this.player,
      this.community,
      this.fog,
      this.world.plagueHearts,
      this.survivors.npcs,
      this.elapsedSeconds,
    );
    this.paused = next || this.pauseModal.isOpen;
    if (next) {
      this.touchControls.reset();
    } else {
      (document.activeElement as HTMLElement | null)?.blur();
    }
  }

  private rebuildCollisionSegments(): void {
    this.wallSegments = buildWallSegments(this.world.walls, this.world.doors);
    this.solidSegments = buildWallSegments(this.world.walls, this.world.doors, this.world.fences);
    this.wallFenceSegments = buildWallSegments(this.world.walls, [], this.world.fences);
  }

  private toggleFirearmSlot(slot?: FirearmSlot): void {
    if (!this.started || !this.player?.alive) return;
    if (this.player.bandageTimer > 0) return;

    const targetSlot: FirearmSlot =
      slot ?? (this.player.activeFirearmSlot === 'primary' ? 'sidearm' : 'primary');

    if (targetSlot === 'primary' && !this.player.primaryWeapon) {
      this.particles.addFloatingText({ x: this.player.pos.x, y: this.player.pos.y - 22 }, 'NO MAIN WEAPON', '#94a3b8');
      this.sound.playEmptyClick();
      return;
    }
    if (targetSlot === 'sidearm' && !this.player.sidearmWeapon) {
      this.particles.addFloatingText({ x: this.player.pos.x, y: this.player.pos.y - 22 }, 'NO SIDEARM', '#94a3b8');
      this.sound.playEmptyClick();
      return;
    }

    if (this.player.throwableSelected && this.player.activeFirearmSlot === targetSlot) {
      this.player.throwableSelected = false;
      this.sound.playEmptyClick();
      return;
    }

    this.player.throwableSelected = false;
    if (this.player.activeFirearmSlot === targetSlot) return;

    this.player.activeFirearmSlot = targetSlot;
    this.player.reloadTimer = 0;
    this.sound.playEmptyClick();
    if (this.pauseModal.isOpen) {
      this.pauseModal.render(this.getPauseMenuState());
    }
    this.saveProgress(true);
  }

  private handleUseHealSlot(): void {
    if (!this.started || !this.player?.alive) return;
    const p = this.player;
    const slot =
      p.equippedHeal && p.consumables[p.equippedHeal] > 0
        ? p.equippedHeal
        : p.consumables.medkit > 0
          ? 'medkit'
          : p.consumables.bandage > 0
            ? 'bandage'
            : null;
    if (!slot) {
      this.particles.addFloatingText(p.pos, 'NO HEAL ITEM', '#94a3b8');
      return;
    }
    p.equippedHeal = slot;
    this.combat.useConsumable(p, slot, this.particles, this.sound);
    this.saveProgress(true);
  }

  private handleSelectThrowableSlot(): void {
    if (!this.started || !this.player?.alive) return;
    const p = this.player;
    if (!p.equippedThrowable || p.throwableCount <= 0) {
      p.throwableSelected = false;
      this.particles.addFloatingText(p.pos, 'NO THROWABLE', '#94a3b8');
      return;
    }
    p.throwableSelected = !p.throwableSelected;
    this.sound.playEmptyClick();
  }

  private fireOrThrow(
    targetWorld: Vec2,
    callbacks: CombatCallbacks,
    shootableNpcs: NPCSurvivor[],
    damageMult: number,
  ): void {
    const p = this.player;
    if (p.throwableSelected && p.equippedThrowable && p.throwableCount > 0) {
      this.combat.throwSelectedItem(p, targetWorld, this.particles, this.solidSegments);
      this.saveProgress(true);
      return;
    }
    p.throwableSelected = false;
    this.combat.performShoot(
      p,
      this.zombieAI.zombies,
      this.world.plagueHearts,
      this.solidSegments,
      this.noise,
      this.particles,
      this.sound,
      this.camera,
      callbacks,
      this.elapsedSeconds,
      shootableNpcs,
      damageMult,
    );
  }

  public startLoop(): void {
    this.lastFrameMs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameMs) / 1000));
      this.lastFrameMs = now;
      this.update(dt);
      this.render();
      this.input.clearFrame();
      this.touchControls.clearFrame();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public saveProgress(silent = false, inGameOverride?: boolean): void {
    if (!this.started || !this.player || !this.player.alive) return;

    const containers: Record<string, SavedContainerState> = {};
    const dynamicContainers: Container[] = [];
    for (const c of this.world.containers) {
      if (c.isBodyLoot) {
        if (!c.searched || c.items.length > 0) {
          dynamicContainers.push({
            ...c,
            pos: { ...c.pos },
            size: { ...c.size },
            items: c.items.map((item) => ({ ...item })),
          });
        }
        continue;
      }
      if (c.searched || c.searchProgress > 0 || c.crashed) {
        containers[c.id] = {
          searched: c.searched,
          searchProgress: c.searchProgress,
          crashed: c.crashed,
          items: c.items.map((item) => ({ ...item })),
        };
      }
    }

    const doors: Record<string, SavedDoorState> = {};
    for (const d of this.world.doors) {
      if (d.isOpen || d.broken || d.hp < d.maxHp) {
        doors[d.id] = {
          isOpen: d.isOpen,
          hp: d.hp,
          broken: d.broken,
        };
      }
    }

    const vantagePoints: Record<string, SavedVantageState> = {};
    for (const vp of this.world.vantagePoints) {
      if (vp.surveyed || vp.surveyProgress > 0) {
        vantagePoints[vp.id] = {
          surveyed: vp.surveyed,
          surveyProgress: vp.surveyProgress,
        };
      }
    }

    const plagueHearts: Record<string, SavedPlagueHeartState> = {};
    for (const ph of this.world.plagueHearts) {
      plagueHearts[ph.id] = {
        hp: ph.hp,
        nextWaveThreshold: ph.nextWaveThreshold,
        destroyed: ph.destroyed,
      };
    }

    this.survivors.syncPlayerToNpc(this.player);
    const exportedSurvivors = this.survivors.exportState();
    const p = this.player;
    const ez = this.world.extractionZone;
    const data: SaveData = {
      version: SaveSystem.version,
      savedAt: Date.now(),
      inGame: inGameOverride !== undefined ? inGameOverride : this.started,
      victoryDismissed: this.victoryDismissed,
      elapsedSeconds: this.elapsedSeconds,
      muted: this.sound.muted,
      startingCharId: this.startingCharId,
      player: {
        id: p.id,
        name: p.name,
        role: p.role,
        traits: [...p.traits],
        stats: cloneStats(p.stats),
        pos: { x: Math.round(p.pos.x * 10) / 10, y: Math.round(p.pos.y * 10) / 10 },
        angle: Math.round(p.angle * 1000) / 1000,
        hp: Math.round(p.hp * 10) / 10,
        maxHp: p.maxHp,
        stamina: Math.round(p.stamina * 10) / 10,
        maxStamina: p.maxStamina,
        fatigueCap: Math.round(p.fatigueCap * 10) / 10,
        plagueInfection: Math.round(p.plagueInfection * 10) / 10,
        isCrouching: p.isCrouching,
        flashlightOn: p.flashlightOn,
        ammoReserve: p.ammoReserve,
        equippedThrowable: p.equippedThrowable,
        throwableCount: p.throwableCount,
        equippedHeal: p.equippedHeal,
        alive: p.alive,
        armor: p.armor ? { ...p.armor } : null,
        meleeWeapon: { ...p.meleeWeapon },
        primaryWeapon: p.primaryWeapon ? { ...p.primaryWeapon } : null,
        sidearmWeapon: { ...p.sidearmWeapon },
        activeFirearmSlot: p.activeFirearmSlot,
        consumables: { ...p.consumables },
      },
      community: {
        ...this.community,
      },
      world: {
        buildingsCleared: this.world.buildings.filter((b) => b.cleared).map((b) => b.id),
        containers,
        dynamicContainers,
        doors,
        vantagePoints,
        plagueHearts,
        extraction: {
          state: ez.state,
          signalProgress: ez.signalProgress,
          holdTimer: ez.holdTimer,
          nextWaveTimer: ez.nextWaveTimer,
        },
      },
      zombies: this.zombieAI.exportZombies(),
      spawnedZones: this.zombieAI.exportSpawnedZones(),
      npcs: exportedSurvivors.npcs,
      quests: exportedSurvivors.quests,
      fogGrid: this.fog.serializeGrid(),
    };

    const ok = SaveSystem.save(data);
    if (ok && !silent) {
      this.hud.showAutoSaveNotice('Auto-saved');
    }
  }

  private restoreFromSave(save: SaveData): boolean {
    try {
      this.initNewRun(save.startingCharId);

      const sp = save.player;
      const p = this.player;
      if (sp.id) p.id = sp.id;
      if (sp.name) p.name = sp.name;
      if (sp.role) p.role = sp.role;
      if (Array.isArray(sp.traits)) p.traits = [...sp.traits];
      if (sp.stats) p.stats = cloneStats(sp.stats);
      p.armor = sp.armor ? { ...sp.armor } : null;
      p.pos.x = Math.max(p.radius, Math.min(this.world.width - p.radius, Number(sp.pos.x) || p.pos.x));
      p.pos.y = Math.max(p.radius, Math.min(this.world.height - p.radius, Number(sp.pos.y) || p.pos.y));
      p.angle = typeof sp.angle === 'number' ? sp.angle : p.angle;
      p.maxHp = Math.max(1, Number(sp.maxHp) || p.maxHp);
      p.hp = Math.max(1, Math.min(p.maxHp, Number(sp.hp) || p.maxHp));
      p.maxStamina = Math.max(1, Number(sp.maxStamina) || p.maxStamina);
      p.fatigueCap = Math.max(45, Math.min(p.maxStamina, Number(sp.fatigueCap) || p.maxStamina));
      p.stamina = Math.max(0, Math.min(p.fatigueCap, Number(sp.stamina) ?? p.fatigueCap));
      p.plagueInfection = Math.max(0, Math.min(99, Number(sp.plagueInfection) || 0));
      p.isCrouching = Boolean(sp.isCrouching);
      p.flashlightOn = sp.flashlightOn !== undefined ? Boolean(sp.flashlightOn) : true;
      p.ammoReserve = Math.max(0, Number(sp.ammoReserve) || 0);
      p.equippedThrowable = sp.equippedThrowable ?? null;
      p.throwableCount =
        typeof sp.throwableCount === 'number'
          ? Math.max(0, sp.throwableCount)
          : p.equippedThrowable
            ? 1
            : 0;
      p.throwableSelected = false;
      p.alive = Boolean(sp.alive);
      if (sp.meleeWeapon) p.meleeWeapon = { ...sp.meleeWeapon };
      p.primaryWeapon = sp.primaryWeapon ? { ...sp.primaryWeapon } : null;
      if (sp.sidearmWeapon) p.sidearmWeapon = { ...sp.sidearmWeapon };
      p.activeFirearmSlot = sp.activeFirearmSlot === 'primary' && p.primaryWeapon ? 'primary' : 'sidearm';
      p.bandageTimer = 0;
      p.pendingHealAmount = 38;
      p.pendingHealCuresPlague = 0;
      p.reloadDuration = 1.35;
      if (sp.consumables) p.consumables = { ...p.consumables, ...sp.consumables };
      p.equippedHeal =
        sp.equippedHeal !== undefined
          ? sp.equippedHeal
          : p.consumables.medkit > 0
            ? 'medkit'
            : p.consumables.bandage > 0
              ? 'bandage'
              : null;

      const sc = save.community;
      this.community = {
        ...this.community,
        ...sc,
      };

      this.elapsedSeconds = Math.max(0, Number(save.elapsedSeconds) || 0);
      this.victoryDismissed = Boolean(save.victoryDismissed);
      this.sound.setSfxMuted(this.settings.muted);
      this.sound.setMusicMuted(this.settings.musicMuted);

      const clearedSet = new Set(save.world.buildingsCleared || []);
      for (const b of this.world.buildings) {
        b.cleared = clearedSet.has(b.id);
      }

      const savedContainers = save.world.containers || {};
      for (const c of this.world.containers) {
        const scState = savedContainers[c.id];
        if (!scState) continue;
        c.searched = Boolean(scState.searched);
        c.searchProgress = Math.max(0, Math.min(1, Number(scState.searchProgress) || 0));
        c.crashed = Boolean(scState.crashed);
        if (Array.isArray(scState.items)) {
          c.items = scState.items.map((item) => ({ ...item }));
        }
      }

      if (Array.isArray(save.world.dynamicContainers)) {
        for (const dc of save.world.dynamicContainers) {
          if (!dc || !dc.id || this.world.containers.some((c) => c.id === dc.id)) continue;
          this.world.containers.push({
            ...dc,
            pos: { ...dc.pos },
            size: { ...dc.size },
            items: Array.isArray(dc.items) ? dc.items.map((item) => ({ ...item })) : [],
            isBodyLoot: true,
          });
        }
      }

      if (save.world.extraction) {
        const se = save.world.extraction;
        const ez = this.world.extractionZone;
        ez.state = se.state;
        ez.signalProgress = Math.max(0, Math.min(1, Number(se.signalProgress) || 0));
        ez.holdTimer = Math.max(0, Math.min(ez.holdDuration, Number(se.holdTimer) ?? ez.holdDuration));
        ez.nextWaveTimer = Math.max(0, Number(se.nextWaveTimer) || 0);
        this.extractionWaveIndex =
          ez.state === 'holding'
            ? Math.min(7, Math.floor((ez.holdDuration - ez.holdTimer) / 17.2) + 1)
            : 0;
      }

      const savedDoors = save.world.doors || {};
      for (const d of this.world.doors) {
        const sd = savedDoors[d.id];
        if (!sd) continue;
        d.isOpen = Boolean(sd.isOpen);
        d.openProgress = d.isOpen ? 1 : 0;
        d.hp = typeof sd.hp === 'number' ? sd.hp : d.hp;
        d.broken = Boolean(sd.broken);
      }

      const savedVantage = save.world.vantagePoints || {};
      for (const vp of this.world.vantagePoints) {
        const sv = savedVantage[vp.id];
        if (!sv) continue;
        vp.surveyed = Boolean(sv.surveyed);
        vp.surveyProgress = Math.max(0, Math.min(1, Number(sv.surveyProgress) || 0));
      }

      const savedHearts = save.world.plagueHearts || {};
      for (const ph of this.world.plagueHearts) {
        const sh = savedHearts[ph.id];
        if (!sh) continue;
        ph.hp = Math.max(0, Number(sh.hp) || 0);
        ph.nextWaveThreshold = typeof sh.nextWaveThreshold === 'number' ? sh.nextWaveThreshold : ph.nextWaveThreshold;
        ph.destroyed = Boolean(sh.destroyed) || ph.hp <= 0;
      }

      this.wallSegments = buildWallSegments(this.world.walls, this.world.doors);
    this.rebuildCollisionSegments();

      if (Array.isArray(save.zombies)) {
        this.zombieAI.restoreZombies(save.zombies);
      }
      this.zombieAI.restoreSpawnedZones(save.spawnedZones);

      this.survivors.restoreState(save.npcs, save.quests);
      this.survivors.syncPlayerToNpc(this.player);

      if (!this.fog.deserializeGrid(save.fogGrid)) {
        this.fog.revealCircle(p.pos.x, p.pos.y, 440);
      }

      this.camera.snapTo(this.player.pos, this.world.width, this.world.height);
      if (this.world.extractionZone.state === 'extracted' && !this.victoryDismissed) {
        this.hud.showVictory(true);
      }
      return true;
    } catch {
      return false;
    }
  }

  public destroy(): void {
    this.saveProgress(true);
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('beforeunload', this.onPageHideSave);
    window.removeEventListener('pagehide', this.onPageHideSave);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('touchstart', this.onUserGestureUnlockAudio);
    window.removeEventListener('pointerdown', this.onUserGestureUnlockAudio);
    window.removeEventListener('keydown', this.onUserGestureUnlockAudio);
    this.unsubTouchMode();
    this.touchControls.destroy();
    this.gamepad.destroy();
    this.input.destroy();
  }

  private getRecruitedCommunityAllies(): NPCSurvivor[] {
    return this.survivors.npcs.filter(
      (n) => n.alive && !n.controlledByPlayer && n.faction === 'community' && n.recruited,
    );
  }

  private handleCommunityAllyDied(npc: NPCSurvivor): void {
    this.survivors.handleNpcKilled(npc, this.player, this.particles, this.sound, {
      onZombieKilled: () => {},
      onMilitiaKilled: () => {},
      onPlayerDamaged: () => {},
      onCommunityAllyKilled: (deadNpc) => {
        this.community.survivorsKilled += 1;
        this.particles.addFloatingText(deadNpc.pos, `${deadNpc.name.toUpperCase()} KILLED!`, '#ef4444');
        this.hud.showSectorBanner(
          `SQUADMATE KILLED: ${deadNpc.name.toUpperCase()}`,
          'They fell in battle — check their body drop to recover supplies.',
        );
        this.saveProgress(false);
      },
      onSpawnNpcLoot: (deadNpc) => this.spawnNpcLootDrop(deadNpc),
    });
  }

  private getCombatCallbacks(): CombatCallbacks {
    return {
      onZombieKilled: (z, _stealth) => {
        this.community.zombiesKilled += 1;
        this.spawnZombieLootDrop(z);
        if (this.input.isGamepadMode) {
          this.gamepad.rumble(75, 0.35, 0.45);
        }
        this.saveProgress(true);
      },
      onHostileNpcKilled: (npc) => {
        this.survivors.handleNpcKilled(npc, this.player, this.particles, this.sound, {
          onZombieKilled: () => {},
          onMilitiaKilled: () => this.saveProgress(false),
          onPlayerDamaged: () => {},
          onCommunityAllyKilled: (deadNpc) => {
            this.community.survivorsKilled += 1;
            this.particles.addFloatingText(deadNpc.pos, `${deadNpc.name.toUpperCase()} KILLED`, '#ef4444');
            this.hud.showSectorBanner(
              `SQUADMATE KILLED: ${deadNpc.name.toUpperCase()}`,
              'They fell in battle — check their body drop to recover supplies.',
            );
            this.saveProgress(false);
          },
          onSpawnNpcLoot: (deadNpc) => this.spawnNpcLootDrop(deadNpc),
        });
      },
      onCommunityAllyKilled: (npc) => {
        this.handleCommunityAllyDied(npc);
      },
      onNpcShot: (npc, wasHostile) => {
        if (wasHostile) return;
        const turnedHostile = this.survivors.registerPlayerFirearmHit(npc, this.particles);
        if (turnedHostile) {
          this.hud.showSectorBanner(
            `${npc.name.toUpperCase()} TURNED HOSTILE`,
            'Friendly fire crossed the line — defend yourself!',
          );
          this.sound.playHurt();
        }
        this.saveProgress(false);
      },
      onPlayerShot: () => {
        this.survivors.notifyPlayerFiredGun(this.elapsedSeconds);
      },
      onPlagueHeartDamaged: (ph, damage) => {
        if (ph.destroyed) return;
        ph.hp = Math.max(0, ph.hp - damage);
        const ratio = ph.hp / ph.maxHp;
        if (ratio <= ph.nextWaveThreshold && ph.hp > 0) {
          ph.nextWaveThreshold -= 0.32;
          this.zombieAI.spawnPlagueWave(
            ph.pos,
            4 + Math.min(2, this.getActiveCompanionCount()),
            this.camera,
            this.world.width,
            this.world.height,
          );
          this.particles.addFloatingText(ph.pos, 'PLAGUE WAVE!', '#e11d48');
          this.sound.playScreamerShriek();
          this.noise.emit(ph.pos, 500, 'zombie', this.zombieAI.zombies, this.wallSegments, this.elapsedSeconds);
        }
        if (ph.hp <= 0) {
          ph.destroyed = true;
          this.community.plagueHeartsRemaining = Math.max(0, this.community.plagueHeartsRemaining - 1);
          this.sound.playMolotov();
          this.camera.addShake(0.6);
          this.particles.spawnBlood(ph.pos, 0, 26, true);
          this.particles.addDecal(ph.pos, 'plague', 54);
          this.particles.addFloatingText(ph.pos, 'PLAGUE HEART PURGED!', '#6ee7b7');
          this.player.plagueInfection = 0;
          const rewardHeal = this.player.equippedHeal ?? 'medkit';
          this.player.equippedHeal = rewardHeal;
          this.player.consumables[rewardHeal] = Math.min(5, (this.player.consumables[rewardHeal] ?? 0) + 1);
          if (!this.player.equippedThrowable || this.player.throwableCount <= 0) {
            this.player.equippedThrowable = 'molotov';
            this.player.throwableCount = 2;
          } else if (this.player.equippedThrowable === 'molotov') {
            this.player.throwableCount = Math.min(5, this.player.throwableCount + 2);
          }
          this.player.ammoReserve += 16;
          // Stun/kill nearby plague guards
          for (const z of this.zombieAI.zombies) {
            if (z.isPlagueGuard && dist(z.pos, ph.pos) < 340) {
              z.hp = 0;
              this.community.zombiesKilled += 1;
              this.particles.spawnBlood(z.pos, 0, 8, true);
            }
          }
          this.hud.showSectorBanner(
            'PLAGUE HEART PURGED',
            'High-value supplies recovered (+16 Ammo, Molotov, +1 Bandage, +1 Cure)!',
          );
          this.saveProgress(false);
        } else {
          this.saveProgress(true);
        }
      },
    };
  }

  private spawnNpcLootDrop(npc: NPCSurvivor): void {
    const id = `body_${npc.id}`;
    if (this.world.containers.some((c) => c.id === id)) return;

    const items: ContainerLootItem[] = [];
    const activeGun = getActiveFirearm(npc);
    if (npc.isRanged) {
      const rw = cloneRanged(activeGun.id);
      items.push({ kind: 'ranged', weaponId: rw.id, label: rw.name });

      let ammoCount = 8 + Math.floor(Math.random() * 7);
      if (rw.id === 'pump_shotgun') ammoCount = 5 + Math.floor(Math.random() * 5);
      else if (rw.id === 'revolver_357') ammoCount = 6 + Math.floor(Math.random() * 6);
      else if (rw.id === 'smg_9mm') ammoCount = 14 + Math.floor(Math.random() * 11);
      else if (rw.id === 'service_rifle') ammoCount = 10 + Math.floor(Math.random() * 9);
      else if (rw.id === 'carbine_22') ammoCount = 10 + Math.floor(Math.random() * 8);

      items.push({
        kind: 'ammo',
        count: ammoCount,
        label: `+${ammoCount}x ${rw.ammoType} Ammo`,
      });
    } else {
      const mw = cloneMelee(npc.meleeWeapon.id);
      items.push({ kind: 'melee', weaponId: mw.id, label: mw.name });
      items.push({ kind: 'consumable', consumable: 'snacks', count: 1, label: 'Stamina Snack' });
    }

    if (npc.armor && npc.armor.armor > 10) {
      items.push({ kind: 'armor', armorId: npc.armor.id, label: npc.armor.name });
    } else if (npc.originFaction === 'militia' && Math.random() < 0.22) {
      items.push({ kind: 'armor', armorId: 'leather_jacket', label: 'Padded Jacket' });
    }

    if (npc.role.includes('Nurse') || npc.role.includes('Medic')) {
      items.push({ kind: 'consumable', consumable: 'medkit', count: 1, label: 'Trauma Medkit x1' });
      items.push({ kind: 'consumable', consumable: 'plague_cure', count: 1, label: 'Plague Cure Vial' });
    } else if (Math.random() < 0.16) {
      items.push({ kind: 'consumable', consumable: 'medkit', count: 1, label: 'Trauma Medkit x1' });
    } else if (Math.random() < 0.45) {
      items.push({ kind: 'consumable', consumable: 'bandage', count: 1, label: 'Field Bandage' });
    }
    if (npc.isRanged && Math.random() < 0.35) {
      items.push({ kind: 'consumable', consumable: 'snacks', count: 1, label: 'Trail Snacks' });
    }
    if (!npc.role.includes('Nurse') && !npc.role.includes('Medic') && Math.random() < 0.25) {
      items.push({ kind: 'consumable', consumable: 'plague_cure', count: 1, label: 'Plague Cure Vial' });
    }
    if (npc.consumables) {
      if (npc.consumables.medkit > 0 && !items.some((i) => i.consumable === 'medkit')) {
        items.push({ kind: 'consumable', consumable: 'medkit', count: npc.consumables.medkit, label: `Trauma Medkit x${npc.consumables.medkit}` });
      }
      if (npc.consumables.bandage > 0 && !items.some((i) => i.consumable === 'bandage')) {
        items.push({ kind: 'consumable', consumable: 'bandage', count: npc.consumables.bandage, label: `Field Bandage x${npc.consumables.bandage}` });
      }
    }

    const drop: Container = {
      id,
      buildingId: '',
      label: `${npc.name}'s Gear`,
      pos: { x: npc.pos.x, y: npc.pos.y },
      size: { x: 24, y: 20 },
      lootKind: npc.isRanged ? 'weapons' : 'mixed',
      searched: false,
      searchProgress: 0,
      crashed: false,
      items,
      isBodyLoot: true,
    };

    this.world.containers.push(drop);
    const dropText = npc.isRanged
      ? `DROPPED ${activeGun.name.toUpperCase()}`
      : `DROPPED ${npc.meleeWeapon.name.toUpperCase()}`;
    this.particles.addFloatingText(npc.pos, dropText, '#fde047');
  }

  private spawnZombieLootDrop(z: Zombie): void {
    const id = `zdrop_${z.id}_${Math.round(this.elapsedSeconds * 10)}`;
    if (this.world.containers.some((c) => c.id === id)) return;

    const items: ContainerLootItem[] = [];
    if (z.type === 'juggernaut') {
      items.push({ kind: 'consumable', consumable: 'plague_cure', count: 1, label: 'Plague Cure Vial' });
      items.push({ kind: 'consumable', consumable: 'snacks', count: 1, label: 'Trail Snacks' });
      if (Math.random() < 0.5) {
        items.push({ kind: 'consumable', consumable: 'bandage', count: 1, label: 'Field Bandage' });
      }
    } else if (z.type === 'plague') {
      if (Math.random() < 0.14) {
        items.push({ kind: 'consumable', consumable: 'plague_cure', count: 1, label: 'Plague Cure Vial' });
      } else if (Math.random() < 0.12) {
        items.push({ kind: 'consumable', consumable: 'snacks', count: 1, label: 'Trail Snacks' });
      }
    } else if (z.type === 'feral' || z.type === 'bloater' || z.type === 'screamer' || z.type === 'cinder' || z.type === 'spitter' || z.type === 'stalker') {
      if (Math.random() < 0.14) {
        items.push({ kind: 'consumable', consumable: 'snacks', count: 1, label: 'Trail Snacks' });
      } else if (Math.random() < 0.09) {
        items.push({ kind: 'consumable', consumable: 'bandage', count: 1, label: 'Field Bandage' });
      }
    } else if (Math.random() < 0.045) {
      items.push({ kind: 'consumable', consumable: 'snacks', count: 1, label: 'Trail Snacks' });
    }

    if (items.length === 0) return;

    this.world.containers.push({
      id,
      buildingId: '',
      label: z.type === 'juggernaut' ? 'Juggernaut Supply Pouch' : 'Dropped Supplies',
      pos: { x: z.pos.x, y: z.pos.y },
      size: { x: 18, y: 16 },
      lootKind: 'meds',
      searched: false,
      searchProgress: 0,
      crashed: false,
      items,
      isBodyLoot: true,
    });
  }

  private updateDynamicMusic(dt: number): void {
    let mood: MusicMood = 'menu';

    if (this.started && this.player.alive) {
      const daylight = this.lighting.getDaylightFactor(this.community.dayTime);
      const ambientMood: MusicMood = daylight >= 0.45 ? 'day' : 'night';

      if (this.paused) {
        mood = ambientMood;
      } else {
        let inCombat =
          this.world.extractionZone.state === 'holding' ||
          this.combat.activeFinisher !== null ||
          this.player.hurtFlashTimer > 0 ||
          this.player.swingAnimTimer > 0;

        if (!inCombat) {
          for (const z of this.zombieAI.zombies) {
            if (z.hp <= 0 || z.state === 'executed') continue;
            if (
              (z.state === 'chase' || z.state === 'attack' || z.state === 'windup' || z.state === 'staggered') &&
              dist(this.player.pos, z.pos) <= 360
            ) {
              inCombat = true;
              break;
            }
          }
        }

        if (!inCombat) {
          for (const npc of this.survivors.getHostileNPCs()) {
            if (npc.alive && dist(this.player.pos, npc.pos) <= 380) {
              inCombat = true;
              break;
            }
          }
        }

        if (inCombat) {
          this.combatMusicTimer = 3.2;
        } else {
          this.combatMusicTimer = Math.max(0, this.combatMusicTimer - dt);
        }

        mood = this.combatMusicTimer > 0 ? 'combat' : ambientMood;
      }
    } else {
      this.combatMusicTimer = 0;
    }

    this.sound.updateMusic(dt, mood);
  }

  private clearGamepadFocus(): void {
    if (this.gpFocusedEl) {
      this.gpFocusedEl.classList.remove('gp-focus');
      this.gpFocusedEl = null;
    }
  }

  private getActiveMenuRoot(): HTMLElement | null {
    const title = document.getElementById('title-overlay');
    if (!this.started && title && !title.classList.contains('hidden')) {
      const settingsView = document.getElementById('menu-settings-view');
      if (settingsView && !settingsView.classList.contains('hidden')) {
        return settingsView;
      }
      return document.getElementById('menu-home-view');
    }
    const gameOver = document.getElementById('gameover-overlay');
    if (!this.player.alive && gameOver && !gameOver.classList.contains('hidden')) {
      return gameOver;
    }
    if (this.pauseModal.isOpen) {
      return document.getElementById('pause-modal');
    }
    const victory = document.getElementById('victory-banner');
    if (victory && !victory.classList.contains('hidden')) {
      return victory;
    }
    return null;
  }

  private updateGamepadMenuNav(): void {
    const gp = this.gamepad;
    if (!this.input.isGamepadMode || !gp.connected) {
      this.clearGamepadFocus();
      return;
    }

    if (this.pauseModal.isOpen) {
      if (gp.wasPressed(GP.LB)) {
        this.pauseModal.cycleTab(-1);
        this.clearGamepadFocus();
      } else if (gp.wasPressed(GP.RB)) {
        this.pauseModal.cycleTab(1);
        this.clearGamepadFocus();
      }
    }

    const root = this.getActiveMenuRoot();
    if (!root) {
      this.clearGamepadFocus();
      return;
    }

    const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).filter(
      (b) => !b.disabled && !b.classList.contains('hidden') && b.offsetParent !== null && !b.classList.contains('ptab'),
    );

    if (buttons.length === 0) {
      this.clearGamepadFocus();
      return;
    }

    let idx = this.gpFocusedEl ? buttons.indexOf(this.gpFocusedEl as HTMLButtonElement) : -1;
    if (idx === -1) {
      idx = 0;
    } else {
      const step = gp.navDirY !== 0 ? gp.navDirY : gp.navDirX;
      if (step !== 0) {
        idx = (idx + step + buttons.length) % buttons.length;
      }
    }

    const next = buttons[idx];
    if (this.gpFocusedEl !== next) {
      this.clearGamepadFocus();
      this.gpFocusedEl = next;
      next.classList.add('gp-focus');
      next.scrollIntoView({ block: 'nearest' });
    }

    if (gp.wasPressed(GP.A)) {
      next.click();
    }
  }

  private update(dt: number): void {
    this.gamepad.poll(dt);
    const gp = this.gamepad;
    if (gp.hasActivityThisFrame) {
      this.sound.unlock();
      if (this.settings.controlMode !== 'touch') {
        this.input.setGamepadMode(true);
      }
    }
    this.hud.setInputMode(this.input.activeMode);

    // Global hotkeys
    if (this.input.wasPressed('KeyU')) {
      this.toggleMuteSetting();
    }

    this.updateDynamicMusic(dt);

    if (this.input.wasPressed('KeyM') || (gp.wasPressed(GP.VIEW) && this.started && this.player.alive)) {
      this.toggleMap();
    }

    if (this.input.wasPressed('Tab') || this.input.wasPressed('KeyI')) {
      this.togglePauseMenu();
    } else if (gp.wasPressed(GP.MENU)) {
      if (!this.started) {
        const settingsView = document.getElementById('menu-settings-view');
        if (settingsView && !settingsView.classList.contains('hidden')) {
          (document.getElementById('btn-settings-back') as HTMLButtonElement | null)?.click();
        } else {
          const loadBtn = document.getElementById('btn-load-game') as HTMLButtonElement | null;
          if (loadBtn && !loadBtn.disabled) this.loadSavedGame();
          else this.startNewGame();
        }
      } else if (this.mapModal.isOpen) {
        this.toggleMap(false);
      } else if (this.player.alive) {
        this.togglePauseMenu();
      }
    } else if (this.input.wasPressed('Escape') || gp.wasPressed(GP.B)) {
      if (this.pauseModal.isOpen) this.togglePauseMenu(false);
      else if (this.mapModal.isOpen) this.toggleMap(false);
      else if (!this.started) {
        const charView = document.getElementById('menu-charselect-view');
        const settingsView = document.getElementById('menu-settings-view');
        if (charView && !charView.classList.contains('hidden')) {
          (document.getElementById('btn-charselect-back') as HTMLButtonElement | null)?.click();
        } else if (settingsView && !settingsView.classList.contains('hidden')) {
          (document.getElementById('btn-settings-back') as HTMLButtonElement | null)?.click();
        }
      } else if (this.input.wasPressed('Escape') && this.started && this.player.alive) {
        this.togglePauseMenu(true);
      }
    }

    this.updateGamepadMenuNav();

    if (!this.started) {
      // Gentle atmospheric camera sway on title screen
      this.elapsedSeconds += dt;
      this.camera.snapTo(this.player.pos, this.world.width, this.world.height);
      this.updateTouchControlsHUD(false);
      return;
    }

    if (this.paused) {
      this.updateTouchControlsHUD(false);
      if (this.mapModal.isOpen) {
        this.elapsedSeconds += dt;
        this.mapModal.render(
          this.world,
          this.player,
          this.community,
          this.fog,
          this.world.plagueHearts,
          this.survivors.npcs,
          this.elapsedSeconds,
        );
      }
      return;
    }

    if (!this.player.alive) {
      this.updateTouchControlsHUD(false);
      return;
    }

    this.elapsedSeconds += dt;

    // Dynamic day/night cycle progression (1 full day/night ~ 5 minutes)
    this.community.dayTime += dt / 300;
    if (this.community.dayTime >= 1) {
      this.community.dayTime -= 1;
      this.community.dayNumber += 1;
      this.saveProgress(true);
    }

    // Rebuild wall segments if doors opened/closed
    this.wallSegments = buildWallSegments(this.world.walls, this.world.doors);
    this.rebuildCollisionSegments();

    if (this.combat.hitStopTimer > 0) {
      this.combat.hitStopTimer -= dt;
      this.particles.update(dt * 0.25);
      return;
    }

    this.updatePlayer(dt);

    const callbacks = this.getCombatCallbacks();
    const hostileNpcs = this.survivors.getHostileNPCs();
    const communityAllies = this.getRecruitedCommunityAllies();
    const damageMult = this.player.stats.meleeDamageMult;

    const prevFinisherPos = { x: this.player.pos.x, y: this.player.pos.y };
    this.combat.update(
      dt,
      this.player,
      this.zombieAI.zombies,
      this.world.plagueHearts,
      this.solidSegments,
      this.noise,
      this.particles,
      this.sound,
      this.camera,
      callbacks,
      this.elapsedSeconds,
      hostileNpcs,
      damageMult,
      communityAllies,
    );

    if (this.combat.activeFinisher) {
      const targetPos = { x: this.player.pos.x, y: this.player.pos.y };
      const fdx = targetPos.x - prevFinisherPos.x;
      const fdy = targetPos.y - prevFinisherPos.y;
      const fDist = Math.hypot(fdx, fdy);
      const fSteps = Math.max(1, Math.ceil(fDist / 4));
      this.player.pos.x = prevFinisherPos.x;
      this.player.pos.y = prevFinisherPos.y;
      for (let fs = 0; fs < fSteps; fs++) {
        this.player.pos.x += fdx / fSteps;
        this.player.pos.y += fdy / fSteps;
        this.resolvePlayerCollisions(this.player.pos, this.player.radius);
      }
    }

    const playerInSmoke = this.combat.isPointInSmoke(this.player.pos);
    this.zombieAI.update(
      dt,
      this.player,
      this.world.walls,
      this.world.fences,
      this.world.doors,
      this.world.bushes,
      this.world.plagueHearts,
      this.wallSegments,
      this.noise,
      this.particles,
      this.sound,
      this.camera,
      this.combat,
      this.world.width,
      this.world.height,
      this.elapsedSeconds,
      this.solidSegments,
      this.world,
      playerInSmoke,
      (z) => {
        this.community.zombiesKilled += 1;
        this.spawnZombieLootDrop(z);
        if (z.type === 'cinder' && !z.cinderExploded) {
          this.combat.triggerCinderExplosion(
            z,
            this.player,
            this.zombieAI.zombies,
            this.solidSegments,
            this.noise,
            this.particles,
            this.sound,
            this.camera,
            this.elapsedSeconds,
            communityAllies,
            (deadNpc) => this.handleCommunityAllyDied(deadNpc),
          );
        }
      },
      this.survivors.npcs,
      (deadNpc) => this.handleCommunityAllyDied(deadNpc),
    );

    this.zombieAI.updateAreaPreSpawns(
      this.player,
      this.camera,
      this.getActiveCompanionCount(),
      this.world.buildings,
      this.world.walls,
      this.world.fences,
      this.world.startSpawn,
      this.world.width,
      this.world.height,
      this.world,
    );

    this.survivors.maintainRoamingHostiles(
      dt,
      this.player,
      this.world.buildings,
      this.world.walls,
      this.world.fences,
      this.world.startSpawn,
      this.world.width,
      this.world.height,
      this.camera,
      this.world,
    );

    this.survivors.update(
      dt,
      this.player,
      this.zombieAI.zombies,
      this.world.vantagePoints,
      this.world.plagueHearts,
      this.world.walls,
      this.world.fences,
      this.world.doors,
      this.solidSegments,
      this.noise,
      this.particles,
      this.sound,
      this.camera,
      this.world.width,
      this.world.height,
      this.elapsedSeconds,
      {
        onZombieKilled: (z) => {
          this.community.zombiesKilled += 1;
          this.spawnZombieLootDrop(z);
          if (z.type === 'cinder' && !z.cinderExploded) {
            this.combat.triggerCinderExplosion(
              z,
              this.player,
              this.zombieAI.zombies,
              this.solidSegments,
              this.noise,
              this.particles,
              this.sound,
              this.camera,
              this.elapsedSeconds,
              communityAllies,
              (deadNpc) => this.handleCommunityAllyDied(deadNpc),
            );
          }
          this.saveProgress(true);
        },
        onMilitiaKilled: () => {
          this.saveProgress(false);
        },
        onPlayerDamaged: () => {},
        onCommunityAllyKilled: (npc) => {
          this.community.survivorsKilled += 1;
          this.particles.addFloatingText(npc.pos, `${npc.name.toUpperCase()} KILLED`, '#ef4444');
          this.hud.showSectorBanner(
            `SQUADMATE KILLED: ${npc.name.toUpperCase()}`,
            'They fell in battle — check their body drop to recover supplies.',
          );
          this.saveProgress(false);
        },
        onSpawnNpcLoot: (npc) => this.spawnNpcLootDrop(npc),
      },
      this.world,
      playerInSmoke,
      this.world.containers,
      this.combat,
    );

    this.tickExtractionZone(dt);

    // Update Plague Heart pulse & zombie visibility fade behind walls
    for (const ph of this.world.plagueHearts) {
      ph.pulsePhase += dt * 3.8;
      if (ph.hurtFlashTimer > 0) ph.hurtFlashTimer = Math.max(0, ph.hurtFlashTimer - dt);
    }

    for (const z of this.zombieAI.zombies) {
      const visible = this.lighting.isPointVisibleWithLighting(
        this.player.pos,
        this.player.angle,
        this.player.flashlightOn,
        this.community.dayTime,
        z.pos,
        this.wallSegments,
        this.world.streetLamps,
        this.combat.hazards,
      );
      let targetA = visible ? 1 : 0;
      if (visible && z.type === 'stalker') {
        const dz = dist(this.player.pos, z.pos);
        const angToZ = Math.atan2(z.pos.y - this.player.pos.y, z.pos.x - this.player.pos.x);
        const angDiff = Math.abs(Math.atan2(Math.sin(angToZ - this.player.angle), Math.cos(angToZ - this.player.angle)));
        const inFlashlight = this.player.flashlightOn && dz < 320 && angDiff < 0.42;
        const exposed = z.state === 'windup' || z.state === 'attack' || z.state === 'staggered' || dz <= 120 || inFlashlight;
        if (!exposed) {
          targetA = 0.22;
        }
      }
      z.visibleAlpha += (targetA - z.visibleAlpha) * Math.min(1, dt * 14);
    }

    for (const npc of this.survivors.npcs) {
      if (!npc.alive) {
        npc.visibleAlpha = 0;
        continue;
      }
      const visible =
        npc.faction === 'community' && dist(this.player.pos, npc.pos) < 580
          ? true
          : this.lighting.isPointVisibleWithLighting(
              this.player.pos,
              this.player.angle,
              this.player.flashlightOn,
              this.community.dayTime,
              npc.pos,
              this.wallSegments,
              this.world.streetLamps,
              this.combat.hazards,
            );
      const targetA = visible ? 1 : 0;
      npc.visibleAlpha += (targetA - npc.visibleAlpha) * Math.min(1, dt * 14);
    }

    // Update building roof fade when player enters/exits & door swing animations
    let insideBuilding: Building | null = null;
    for (const b of this.world.buildings) {
      const inside = pointInRect(this.player.pos, b.bounds);
      if (inside) insideBuilding = b;
      const targetAlpha = inside ? 0.08 : 1;
      b.roofAlpha += (targetAlpha - b.roofAlpha) * Math.min(1, dt * 10);
    }

    for (const d of this.world.doors) {
      if (d.broken) continue;
      const targetOpen = d.isOpen ? 1 : 0;
      d.openProgress += (targetOpen - d.openProgress) * Math.min(1, dt * 9);
    }

    // Reveal local Fog of War around player (farther in daylight, shorter at night extended by flashlight)
    const daylight = this.lighting.getDaylightFactor(this.community.dayTime);
    const baseFogRadius = 155 + daylight * 325; // 480px in daylight, 155px at night
    this.fog.revealCircle(this.player.pos.x, this.player.pos.y, baseFogRadius);
    if (this.player.flashlightOn && daylight < 0.7) {
      const fx1 = this.player.pos.x + Math.cos(this.player.angle) * 180;
      const fy1 = this.player.pos.y + Math.sin(this.player.angle) * 180;
      const fx2 = this.player.pos.x + Math.cos(this.player.angle) * 320;
      const fy2 = this.player.pos.y + Math.sin(this.player.angle) * 320;
      this.fog.revealCircle(fx1, fy1, 145);
      this.fog.revealCircle(fx2, fy2, 115);
    }
    for (const vp of this.world.vantagePoints) {
      if (vp.sweepAnimTimer > 0) {
        vp.sweepAnimTimer = Math.max(0, vp.sweepAnimTimer - dt);
      }
    }

    this.hud.tickBanner(dt);
    this.noise.update(dt);
    this.particles.update(dt);

    // Check Blood Plague 100% or HP 0
    if (this.player.plagueInfection >= 100) {
      this.player.hp = 0;
    }
    if (this.player.hp <= 0 && this.player.alive) {
      const fallenName = this.player.name;
      this.player.alive = false;
      this.player.hp = 0;
      this.survivors.syncPlayerToNpc(this.player);
      this.community.survivorsKilled += 1;
      this.particles.spawnBlood(this.player.pos, this.player.angle + Math.PI, 18, false);
      this.sound.playHurt();

      SaveSystem.clear();
      SaveSystem.setSessionActive(false);
      this.hud.showGameOver(
        true,
        `${fallenName} fell on Day ${this.community.dayNumber}. No switching — run ended.`,
      );
    }

    this.autoSaveTimer += dt;
    if (this.autoSaveTimer >= this.autoSaveInterval) {
      this.autoSaveTimer = 0;
      this.saveProgress(true);
    }

    const cursorWorld =
      this.input.isTouchMode || this.input.isGamepadMode
        ? {
            x: this.player.pos.x + Math.cos(this.player.angle) * (this.player.isAiming ? 260 : 120),
            y: this.player.pos.y + Math.sin(this.player.angle) * (this.player.isAiming ? 260 : 120),
          }
        : this.camera.screenToWorld(this.input.mouseScreen);
    this.camera.update(
      dt,
      this.player.pos,
      cursorWorld,
      this.player.isAiming,
      this.world.width,
      this.world.height,
    );

    this.hud.update(
      this.player,
      this.community,
      this.noise.playerNoiseLevel,
      this.world,
      this.fog,
      this.zombieAI.zombies,
      this.survivors.npcs,
      this.world.plagueHearts,
      insideBuilding,
      this.elapsedSeconds,
    );

    this.updateTouchControlsHUD(true);
  }

  private updatePlayer(dt: number): void {
    const p = this.player;
    const callbacks = this.getCombatCallbacks();

    // Timers
    if (p.attackCooldown > 0) p.attackCooldown = Math.max(0, p.attackCooldown - dt);
    if (p.dodgeCooldown > 0) p.dodgeCooldown = Math.max(0, p.dodgeCooldown - dt);
    if (p.actionLockTimer > 0) p.actionLockTimer = Math.max(0, p.actionLockTimer - dt);
    if (p.stunTimer > 0) p.stunTimer = Math.max(0, p.stunTimer - dt);
    if (p.hurtFlashTimer > 0) p.hurtFlashTimer = Math.max(0, p.hurtFlashTimer - dt);
    if (p.swingAnimTimer > 0) p.swingAnimTimer = Math.max(0, p.swingAnimTimer - dt);
    if (p.recoilTimer > 0) p.recoilTimer = Math.max(0, p.recoilTimer - dt);
    if (p.muzzleFlashTimer > 0) p.muzzleFlashTimer = Math.max(0, p.muzzleFlashTimer - dt);
    if (p.finisherTimer > 0) p.finisherTimer = Math.max(0, p.finisherTimer - dt);
    if (p.staminaRegenDelay > 0) p.staminaRegenDelay = Math.max(0, p.staminaRegenDelay - dt);
    if (p.exhaustedTimer > 0) p.exhaustedTimer = Math.max(0, p.exhaustedTimer - dt);
    if (p.parryTimer > 0) p.parryTimer = Math.max(0, p.parryTimer - dt);
    if (p.parryCooldown > 0) p.parryCooldown = Math.max(0, p.parryCooldown - dt);
    if (p.comboResetTimer > 0) {
      p.comboResetTimer -= dt;
      if (p.comboResetTimer <= 0) {
        p.comboStep = 0;
        p.comboTargetId = null;
      }
    }

    if (this.combat.activeFinisher) {
      this.stealthTarget = null;
      this.currentPrompt = null;
      return;
    }

    // Bandaging / Medkit progress
    if (p.bandageTimer > 0) {
      p.bandageTimer -= dt;
      if (p.bandageTimer <= 0) {
        p.bandageTimer = 0;
        const healAmt = p.pendingHealAmount || 38;
        p.hp = Math.min(p.maxHp, p.hp + healAmt);
        this.particles.addFloatingText({ x: p.pos.x, y: p.pos.y - 24 }, `+${healAmt} HP`, '#4ade80');
        if (p.pendingHealCuresPlague > 0 && p.plagueInfection > 0) {
          p.plagueInfection = Math.max(0, p.plagueInfection - p.pendingHealCuresPlague);
          this.particles.addFloatingText(
            { x: p.pos.x, y: p.pos.y - 38 },
            `-${p.pendingHealCuresPlague}% PLAGUE`,
            '#6ee7b7',
          );
        }
        p.pendingHealAmount = 38;
        p.pendingHealCuresPlague = 0;
        this.particles.spawnImpactRing(p.pos, 18, '#4ade80', 1.6);
        this.sound.playDeposit();
        this.saveProgress(true);
      }
    }

    // Reload progress
    if (p.reloadTimer > 0) {
      p.reloadTimer -= dt;
      if (p.reloadTimer <= 0) {
        p.reloadTimer = 0;
        const gun = getActiveFirearm(p);
        const needed = gun.magSize - gun.ammoInMag;
        const take = Math.min(needed, p.ammoReserve);
        gun.ammoInMag += take;
        p.ammoReserve -= take;
      }
    }

    const tc = this.touchControls;
    const gp = this.gamepad;
    const touchActive = this.input.isTouchMode;
    const gpActive = this.input.isGamepadMode && gp.connected;

    if (gpActive && p.hurtFlashTimer > this.prevHurtFlash + 0.05) {
      gp.rumble(170, 0.5, 0.85);
    }
    this.prevHurtFlash = p.hurtFlashTimer;

    // Toggles
    if (
      this.input.wasPressed('KeyT') ||
      (touchActive && tc.flashlightPressed) ||
      (gpActive && gp.wasPressed(GP.DOWN))
    ) {
      p.flashlightOn = !p.flashlightOn;
      this.sound.playEmptyClick();
    }
    if (
      this.input.wasPressed('KeyC') ||
      (touchActive && tc.crouchPressed) ||
      (gpActive && gp.wasPressed(GP.R3))
    ) {
      p.isCrouching = !p.isCrouching;
    }
    const isBandaging = p.bandageTimer > 0;
    const gpReload =
      gpActive &&
      ((gp.isDown(GP.LT) && gp.wasPressed(GP.X)) ||
        (gp.wasPressed(GP.Y) && !this.stealthTarget));
    if (!isBandaging && (this.input.wasPressed('KeyR') || (touchActive && tc.reloadPressed) || gpReload)) {
      this.combat.startReload(p, this.sound);
    }

    // Quick item & firearm slot hotkeys
    if (this.input.wasPressed('Digit1') || (gpActive && gp.wasPressed(GP.UP))) this.handleUseHealSlot();
    if (!isBandaging && (this.input.wasPressed('KeyX') || (gpActive && gp.wasPressed(GP.LEFT)))) {
      this.toggleFirearmSlot();
    }

    // Movement input (analog touch stick, analog gamepad stick, or WASD/Arrows)
    let mx = 0;
    let my = 0;
    if (touchActive) {
      mx = tc.moveVec.x;
      my = tc.moveVec.y;
    } else if (gpActive) {
      mx = gp.moveVec.x;
      my = gp.moveVec.y;
    } else {
      if (this.input.isDown('KeyW') || this.input.isDown('ArrowUp')) my -= 1;
      if (this.input.isDown('KeyS') || this.input.isDown('ArrowDown')) my += 1;
      if (this.input.isDown('KeyA') || this.input.isDown('ArrowLeft')) mx -= 1;
      if (this.input.isDown('KeyD') || this.input.isDown('ArrowRight')) mx += 1;
    }

    const moveMag = Math.hypot(mx, my);
    const moving = moveMag > 0.001;
    if (moveMag > 1 || (!touchActive && !gpActive && moving)) {
      mx /= moveMag;
      my /= moveMag;
    }

    // Aiming & facing
    const cursorWorld =
      touchActive || gpActive
        ? {
            x: p.pos.x + Math.cos(p.angle) * 210,
            y: p.pos.y + Math.sin(p.angle) * 210,
          }
        : this.camera.screenToWorld(this.input.mouseScreen);

    if (touchActive) {
      if (tc.cancelAimPressed) {
        p.isAiming = false;
        p.throwableSelected = false;
        p.aimSteadyTimer = 0;
        this.sound.playEmptyClick();
      } else {
        if (tc.shootPressed && tc.releaseAimAngle !== null) {
          p.angle = tc.releaseAimAngle;
        } else if (tc.aimActive && tc.aimAngle !== null) {
          p.angle = tc.aimAngle;
        } else if (
          moving &&
          p.dodgeTimer <= 0 &&
          p.pendingMelee === null &&
          p.swingAnimTimer <= 0
        ) {
          p.angle = this.lerpAngle(p.angle, Math.atan2(my, mx), Math.min(1, dt * 16));
        }
        const aimHeld = tc.aimActive || (tc.shootPressed && tc.releaseAimAngle !== null);
        p.isAiming = aimHeld && p.dodgeTimer <= 0 && p.stunTimer <= 0 && p.bandageTimer <= 0;
      }
    } else if (gpActive) {
      if (gp.aimActive && gp.aimAngle !== null) {
        p.angle = gp.aimAngle;
      } else if (
        moving &&
        p.dodgeTimer <= 0 &&
        p.pendingMelee === null &&
        p.swingAnimTimer <= 0
      ) {
        p.angle = this.lerpAngle(p.angle, Math.atan2(my, mx), Math.min(1, dt * 16));
      }
      p.isAiming = gp.isDown(GP.LT) && p.dodgeTimer <= 0 && p.stunTimer <= 0 && p.bandageTimer <= 0;
    } else {
      if (this.input.hasMouseMoved) {
        p.angle = Math.atan2(cursorWorld.y - p.pos.y, cursorWorld.x - p.pos.x);
      }
      p.isAiming = this.input.isMouseDown(2) && p.dodgeTimer <= 0 && p.stunTimer <= 0 && p.bandageTimer <= 0;
    }

    if (p.isAiming) {
      p.aimSteadyTimer = Math.min(1, p.aimSteadyTimer + dt * 1.4);
      p.isCrouching = false;
    } else {
      p.aimSteadyTimer = 0;
    }

    // Dodge roll (Space / DODGE touch / B button) — can reactively cancel melee windup/recovery or bandaging
    const dodgeCost = Math.max(8, Math.round(16 * p.stats.staminaCostMult));
    if (
      (this.input.wasPressed('Space') || (touchActive && tc.dodgePressed) || (gpActive && gp.wasPressed(GP.B))) &&
      p.dodgeCooldown <= 0 &&
      p.dodgeTimer <= 0 &&
      p.stunTimer <= 0 &&
      p.stamina >= dodgeCost
    ) {
      if (p.bandageTimer > 0) {
        interruptPlayerBandage(p, this.particles);
      }
      p.stamina -= dodgeCost;
      p.staminaRegenDelay = 0.52;
      p.pendingMelee = null;
      p.meleeBuffered = false;
      p.parryTimer = 0;
      p.swingAnimTimer = 0;
      p.attackCooldown = 0;
      p.dodgeDuration = 0.26;
      p.dodgeTimer = 0.26;
      p.dodgeCooldown = 0.55;
      p.isCrouching = false;
      p.dodgeDir = moving
        ? { x: mx / Math.max(0.001, Math.hypot(mx, my)), y: my / Math.max(0.001, Math.hypot(mx, my)) }
        : { x: Math.cos(p.angle), y: Math.sin(p.angle) };
      this.ghostSpawnTimer = 0;
      this.particles.spawnDust(p.pos, Math.atan2(p.dodgeDir.y, p.dodgeDir.x), 5);
      this.sound.playDodgeRoll();
      if (gpActive) gp.rumble(45, 0.2, 0.12);
    }

    // Sprint
    const shiftHeld = this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight');
    const sprintWanted = touchActive ? tc.isSprinting : gpActive ? gp.sprintActive : shiftHeld;
    const eHeld = touchActive ? tc.interactHeld : gpActive ? gp.isDown(GP.A) : this.input.isDown('KeyE');
    const fastHeld = touchActive
      ? tc.fastInteractHeld
      : gpActive
        ? gp.isDown(GP.LB) || gp.isDown(GP.L3)
        : shiftHeld;
    p.isSprinting =
      sprintWanted &&
      moving &&
      !p.isAiming &&
      !p.isCrouching &&
      !eHeld &&
      p.bandageTimer <= 0 &&
      p.pendingMelee === null &&
      p.swingAnimTimer <= 0 &&
      p.stamina > 4 &&
      p.dodgeTimer <= 0;

    if (p.dodgeTimer > 0) {
      p.dodgeTimer = Math.max(0, p.dodgeTimer - dt);
      const rollPhase = 1 - p.dodgeTimer / Math.max(0.05, p.dodgeDuration);
      const speedMult = rollPhase < 0.7 ? 440 : 320;
      p.vel.x = p.dodgeDir.x * speedMult;
      p.vel.y = p.dodgeDir.y * speedMult;

      this.ghostSpawnTimer -= dt;
      if (this.ghostSpawnTimer <= 0) {
        this.ghostSpawnTimer = 0.045;
        this.particles.addGhost({
          pos: { x: p.pos.x, y: p.pos.y },
          angle: Math.atan2(p.dodgeDir.y, p.dodgeDir.x) + rollPhase * Math.PI * 2,
          spriteKey: getCharacterSpriteKey(p.id, false),
          scaleX: 0.88,
          scaleY: 0.84,
          life: 0.16,
          maxLife: 0.16,
        });
      }
    } else if (p.stunTimer > 0 || p.actionLockTimer > 0) {
      p.vel.x *= Math.exp(-10 * dt);
      p.vel.y *= Math.exp(-10 * dt);
    } else {
      let speed = 175 * p.stats.moveSpeedMult;
      if (p.bandageTimer > 0) speed = Math.round(65 * Math.min(1.1, p.stats.moveSpeedMult));
      else if (p.isCrouching) speed = 102 * p.stats.moveSpeedMult;
      else if (p.isAiming) speed = 112 * p.stats.moveSpeedMult;
      else if (p.isSprinting) speed = 262 * p.stats.moveSpeedMult;
      if (p.pendingMelee !== null || p.swingAnimTimer > 0) speed *= 0.38;

      if (p.isSprinting) {
        p.stamina = Math.max(0, p.stamina - 22 * p.stats.staminaCostMult * dt);
        p.staminaRegenDelay = Math.max(p.staminaRegenDelay, 0.35);
        p.fatigueCap = Math.max(45, p.fatigueCap - 0.85 * dt);
      } else if (p.staminaRegenDelay <= 0) {
        const regen = moving ? 14 : 24;
        p.stamina = Math.min(p.fatigueCap, p.stamina + regen * dt);
      }

      const targetVx = mx * speed;
      const targetVy = my * speed;
      const accel = 1 - Math.exp(-16 * dt);
      p.vel.x += (targetVx - p.vel.x) * accel;
      p.vel.y += (targetVy - p.vel.y) * accel;
    }

    // Sub-stepped movement prevents tunneling through 12px fences & 16px walls during dodge rolls
    const moveDx = p.vel.x * dt;
    const moveDy = p.vel.y * dt;
    const moveDist = Math.hypot(moveDx, moveDy);
    const steps = Math.max(1, Math.ceil(moveDist / 4));
    const stepX = moveDx / steps;
    const stepY = moveDy / steps;
    for (let s = 0; s < steps; s++) {
      p.pos.x += stepX;
      p.pos.y += stepY;
      this.resolvePlayerCollisions(p.pos, p.radius);
    }

    // Footstep noise, walk cycle & dust puffs
    const actualSpeed = Math.hypot(p.vel.x, p.vel.y);
    if (actualSpeed > 25 && p.dodgeTimer <= 0) {
      p.walkCycle += actualSpeed * dt * (p.isSprinting ? 0.088 : 0.072);
      p.moveAngle = Math.atan2(p.vel.y, p.vel.x);
    }
    if (actualSpeed > 35 && p.dodgeTimer <= 0) {
      p.stepTimer -= dt;
      if (p.stepTimer <= 0) {
        p.stepTimer = p.isSprinting ? 0.24 : p.isCrouching ? 0.48 : 0.34;
        this.sound.playFootstep(p.isCrouching);
        if (p.isSprinting) {
          this.particles.spawnDust(p.pos, p.moveAngle, 2);
          this.noise.emit(
            p.pos,
            Math.round(185 * p.stats.stealthNoiseMult),
            'player',
            this.zombieAI.zombies,
            this.wallSegments,
            this.elapsedSeconds,
          );
        } else if (!p.isCrouching) {
          this.noise.emit(
            p.pos,
            Math.round(72 * p.stats.stealthNoiseMult),
            'player',
            this.zombieAI.zombies,
            this.wallSegments,
            this.elapsedSeconds,
          );
        }
      }
    }

    // Parry (V / PARRY touch / LB controller button)
    if (
      p.bandageTimer <= 0 &&
      (this.input.wasPressed('KeyV') ||
        (touchActive && tc.parryPressed) ||
        (gpActive && gp.wasPressed(GP.LB) && !gp.isDown(GP.A)))
    ) {
      this.combat.performParry(
        p,
        this.zombieAI.zombies,
        this.solidSegments,
        this.particles,
        this.sound,
        this.camera,
      );
    }

    // Actions: Throwables (touch arms Aim-to-Throw; Q / RB throws immediately), Finisher (F / Y), Attack / Combo / Shoot
    if (touchActive && tc.throwPressed && p.bandageTimer <= 0 && p.stunTimer <= 0) {
      this.handleSelectThrowableSlot();
    } else if (
      p.bandageTimer <= 0 &&
      (this.input.wasPressed('KeyQ') || (gpActive && gp.wasPressed(GP.RB))) &&
      p.stunTimer <= 0
    ) {
      this.combat.throwSelectedItem(p, cursorWorld, this.particles, this.solidSegments);
      this.saveProgress(true);
    }

    this.stealthTarget =
      p.bandageTimer <= 0 ? this.combat.findStealthTarget(p, this.zombieAI.zombies, this.solidSegments) : null;
    if (
      p.bandageTimer <= 0 &&
      (this.input.wasPressed('KeyF') || (touchActive && tc.finisherPressed) || (gpActive && gp.wasPressed(GP.Y))) &&
      this.stealthTarget &&
      p.stunTimer <= 0
    ) {
      this.combat.performStealthOrFinisher(
        p,
        this.zombieAI.zombies,
        this.solidSegments,
      );
      if (gpActive) gp.rumble(150, 0.4, 0.75);
    }

    const shootableNpcs = this.survivors.getShootableNPCs();
    const damageMult = p.stats.firearmDamageMult;

    const activeFirearm = getActiveFirearm(p);
    const canAutoFire = Boolean(activeFirearm.autoFire) && !p.throwableSelected;

    if (p.bandageTimer > 0) {
      p.meleeBuffered = false;
    } else if (touchActive) {
      if ((tc.shootPressed || (canAutoFire && tc.leftFireHeld && p.isAiming)) && p.stunTimer <= 0) {
        const throwDist = Math.max(120, Math.min(280, (tc.aimMag || 0.78) * 290));
        const throwTarget = {
          x: p.pos.x + Math.cos(p.angle) * throwDist,
          y: p.pos.y + Math.sin(p.angle) * throwDist,
        };
        this.fireOrThrow(throwTarget, callbacks, shootableNpcs, damageMult);
      } else if (
        !p.isAiming &&
        (tc.hipfirePressed || (Boolean(activeFirearm.autoFire) && tc.hipfireHeld)) &&
        p.stunTimer <= 0
      ) {
        this.combat.performShoot(
          p,
          this.zombieAI.zombies,
          this.world.plagueHearts,
          this.solidSegments,
          this.noise,
          this.particles,
          this.sound,
          this.camera,
          callbacks,
          this.elapsedSeconds,
          shootableNpcs,
          damageMult,
        );
      } else if (tc.meleePressed && p.stunTimer <= 0) {
        this.applyTouchMeleeAutoAim();
        this.combat.performMelee(p, this.zombieAI.zombies, this.solidSegments, this.particles);
      } else if (
        p.meleeBuffered &&
        p.attackCooldown <= 0 &&
        p.pendingMelee === null &&
        p.stunTimer <= 0 &&
        !p.isAiming
      ) {
        this.applyTouchMeleeAutoAim();
        this.combat.performMelee(p, this.zombieAI.zombies, this.solidSegments, this.particles);
      }
    } else if (gpActive) {
      if ((gp.wasPressed(GP.RT) || (canAutoFire && gp.isDown(GP.RT))) && (p.isAiming || gp.aimActive) && p.stunTimer <= 0) {
        const wasThrow = Boolean(p.throwableSelected && p.equippedThrowable && p.throwableCount > 0);
        this.fireOrThrow(cursorWorld, callbacks, shootableNpcs, damageMult);
        const isShotgun = !wasThrow && getActiveFirearm(p).pellets > 1;
        gp.rumble(isShotgun ? 130 : 70, isShotgun ? 0.5 : 0.25, isShotgun ? 0.85 : 0.45);
      } else if (
        ((gp.wasPressed(GP.X) && !gp.isDown(GP.LT)) ||
          (gp.wasPressed(GP.RT) && !p.isAiming && !gp.aimActive)) &&
        p.stunTimer <= 0
      ) {
        if (!gp.aimActive) this.applyTouchMeleeAutoAim();
        this.combat.performMelee(p, this.zombieAI.zombies, this.solidSegments, this.particles);
        gp.rumble(45, 0.22, 0.18);
      } else if (
        p.meleeBuffered &&
        p.attackCooldown <= 0 &&
        p.pendingMelee === null &&
        p.stunTimer <= 0 &&
        !p.isAiming
      ) {
        if (!gp.aimActive) this.applyTouchMeleeAutoAim();
        this.combat.performMelee(p, this.zombieAI.zombies, this.solidSegments, this.particles);
      }
    } else if ((this.input.wasMousePressed(0) || (canAutoFire && p.isAiming && this.input.isMouseDown(0))) && p.stunTimer <= 0) {
      if (p.isAiming) {
        this.fireOrThrow(cursorWorld, callbacks, shootableNpcs, damageMult);
      } else {
        this.combat.performMelee(p, this.zombieAI.zombies, this.solidSegments, this.particles);
      }
    } else if (
      p.meleeBuffered &&
      p.attackCooldown <= 0 &&
      p.pendingMelee === null &&
      p.stunTimer <= 0 &&
      !p.isAiming
    ) {
      this.combat.performMelee(p, this.zombieAI.zombies, this.solidSegments, this.particles);
    }

    // Scavenging / Doors / Extraction / Vantage Points / Friendly NPCs
    if (p.bandageTimer > 0) {
      this.currentPrompt = null;
      this.nearestNpcTarget = null;
      return;
    }
    const ePressed = touchActive ? tc.interactPressed : gpActive ? gp.wasPressed(GP.A) : this.input.wasPressed('KeyE');
    const inputMode = this.input.activeMode;
    const scavengePrompt = this.scavenge.getPrompt(
      p,
      this.world.containers,
      this.world.doors,
      this.world.vantagePoints,
      this.world.extractionZone,
      fastHeld,
      inputMode,
      this.solidSegments,
      this.wallFenceSegments,
    );
    this.nearestNpcTarget = this.survivors.getNearestInteractable(p, this.solidSegments);

    if (!scavengePrompt && this.nearestNpcTarget) {
      const npcInfo = this.survivors.getInteractionLabel(this.nearestNpcTarget, inputMode);
      this.currentPrompt = {
        kind: 'npc',
        pos: { x: this.nearestNpcTarget.pos.x, y: this.nearestNpcTarget.pos.y - 30 },
        label: npcInfo.label,
        subLabel: npcInfo.subLabel,
      };
      if (ePressed) {
        const res = this.survivors.interactWithNPC(
          this.nearestNpcTarget,
          p,
          this.community,
          this.world.vantagePoints,
          this.world.plagueHearts,
          this.particles,
          this.sound,
        );
        if (res.bannerTitle && res.bannerSub) {
          this.hud.showSectorBanner(res.bannerTitle, res.bannerSub);
        }
        if (res.changed) {
          this.saveProgress(false);
        }
      }
    } else {
      this.currentPrompt = scavengePrompt;
      this.nearestNpcTarget = null;
      this.scavenge.update(
        dt,
        p,
        this.world.buildings,
        this.world.containers,
        this.world.doors,
        this.world.vantagePoints,
        this.world.extractionZone,
        this.world.plagueHearts,
        this.fog,
        this.zombieAI.zombies,
        this.solidSegments,
        this.noise,
        this.particles,
        this.sound,
        ePressed,
        eHeld,
        fastHeld,
        this.elapsedSeconds,
        (vp, stats) => {
          this.community.vantagePointsSurveyed += 1;
          this.camera.addShake(0.18);
          if (this.input.isGamepadMode) {
            this.gamepad.rumble(200, 0.45, 0.3);
          }
          const parts: string[] = [];
          if (stats.buildings > 0) parts.push(`${stats.buildings} buildings`);
          if (stats.containers > 0) parts.push(`${stats.containers} loot spots`);
          if (stats.hearts > 0) parts.push(`${stats.hearts} Plague Heart!`);
          const detail = parts.length > 0 ? `Revealed ${parts.join(', ')}` : 'Sector map updated';
          this.hud.showSectorBanner(`VANTAGE SURVEYED: ${vp.sectorName.toUpperCase()}`, detail);
          this.saveProgress(false);
        },
        () => this.handleExtractionSignaled(),
        () => this.saveProgress(false),
        this.wallFenceSegments,
      );
    }
  }

  private resolvePlayerCollisions(pos: { x: number; y: number }, radius: number): void {
    for (let pass = 0; pass < 2; pass++) {
      for (const w of this.world.walls) resolveCircleRect(pos, radius, w);
      for (const f of this.world.fences) resolveCircleRect(pos, radius, f);
      for (const d of this.world.doors) {
        if (!d.isOpen && !d.broken) resolveCircleRect(pos, radius, d.rect);
      }
      for (const v of this.world.vehicles) {
        const box = this.getVehicleAABB(v.pos, v.size, v.angle);
        resolveCircleRect(pos, radius, box);
      }
      for (const t of this.world.trees) {
        resolveCircleCircle(pos, radius, t.pos, t.trunkRadius, true);
      }
      for (const ph of this.world.plagueHearts) {
        if (!ph.destroyed) resolveCircleCircle(pos, radius, ph.pos, ph.radius, true);
      }
      for (const vp of this.world.vantagePoints) {
        resolveCircleCircle(pos, radius, vp.pos, vp.radius, true);
      }
      resolveWaterAndRockCollisions(this.world, pos, radius);
    }
    pos.x = Math.max(radius, Math.min(this.world.width - radius, pos.x));
    pos.y = Math.max(radius, Math.min(this.world.height - radius, pos.y));
  }

  private lerpAngle(from: number, to: number, t: number): number {
    let diff = to - from;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return from + diff * t;
  }

  private applyTouchMeleeAutoAim(): void {
    const p = this.player;
    let targetPos: { x: number; y: number } | null = null;
    let bestDist = 108;
    if (p.comboTargetId) {
      const comboZ = this.zombieAI.zombies.find((z) => z.id === p.comboTargetId && z.hp > 0);
      if (
        comboZ &&
        comboZ.state !== 'executed' &&
        dist(p.pos, comboZ.pos) <= 115 &&
        hasLineOfSight(p.pos, comboZ.pos, this.solidSegments)
      ) {
        targetPos = comboZ.pos;
      }
    }
    if (!targetPos) {
      for (const z of this.zombieAI.zombies) {
        if (z.hp <= 0 || z.state === 'executed' || z.visibleAlpha <= 0.2) continue;
        const d = dist(p.pos, z.pos);
        if (d < bestDist && hasLineOfSight(p.pos, z.pos, this.solidSegments)) {
          bestDist = d;
          targetPos = z.pos;
        }
      }
      for (const npc of this.survivors.getHostileNPCs()) {
        if (npc.visibleAlpha <= 0.2) continue;
        const d = dist(p.pos, npc.pos);
        if (d < bestDist && hasLineOfSight(p.pos, npc.pos, this.solidSegments)) {
          bestDist = d;
          targetPos = npc.pos;
        }
      }
    }
    if (targetPos) {
      p.angle = Math.atan2(targetPos.y - p.pos.y, targetPos.x - p.pos.x);
    }
  }

  private updateTouchControlsHUD(activeGameplay: boolean): void {
    const visible = activeGameplay && this.input.isTouchMode;
    if (!visible) {
      this.touchControls.updateState({
        visible: false,
        comboStep: 0,
        isCrouching: false,
        flashlightOn: true,
        ammoInMag: 0,
        magSize: 1,
        ammoReserve: 0,
        isReloading: false,
        selectedThrowable: null,
        throwableCount: 0,
        throwableArmed: false,
        finisherKind: null,
        promptKind: null,
        promptProgress: 0,
        enemyWindingUpNearby: false,
      });
      return;
    }

    const p = this.player;
    const finisherKind = this.stealthTarget
      ? this.combat.getFinisherKind(p, this.stealthTarget, this.solidSegments)
      : null;
    const selectedThrowable = p.equippedThrowable;
    const enemyWindingUpNearby = this.zombieAI.zombies.some(
      (z) =>
        z.hp > 0 &&
        z.visibleAlpha > 0.25 &&
        z.state === 'windup' &&
        z.type !== 'screamer' &&
        z.type !== 'bloater' &&
        dist(p.pos, z.pos) <= z.radius + p.radius + 54,
    );

    let promptNpcAction: 'talk' | 'recruit' | 'quest' | 'follow' | undefined;
    if (this.currentPrompt?.kind === 'npc' && this.nearestNpcTarget) {
      const q = this.survivors.getQuestForNpc(this.nearestNpcTarget);
      if (this.nearestNpcTarget.faction === 'community') promptNpcAction = 'follow';
      else if (q?.state === 'ready' || (q?.state === 'completed' && !this.nearestNpcTarget.recruited)) {
        promptNpcAction = 'recruit';
      } else if (q?.state === 'active') promptNpcAction = 'quest';
      else promptNpcAction = 'talk';
    }

    const activeGun = getActiveFirearm(p);
    this.touchControls.updateState({
      visible: true,
      comboStep: p.comboStep,
      isCrouching: p.isCrouching,
      flashlightOn: p.flashlightOn,
      ammoInMag: activeGun.ammoInMag,
      magSize: activeGun.magSize,
      ammoReserve: p.ammoReserve,
      isReloading: p.reloadTimer > 0,
      selectedThrowable,
      throwableCount: selectedThrowable ? p.throwableCount : 0,
      throwableArmed: Boolean(p.throwableSelected && selectedThrowable && p.throwableCount > 0),
      finisherKind,
      promptKind: this.currentPrompt ? this.currentPrompt.kind : null,
      promptProgress: this.currentPrompt?.progress ?? 0,
      promptNpcAction,
      enemyWindingUpNearby,
    });
  }

  private handleExtractionSignaled(): void {
    const ez = this.world.extractionZone;
    if (ez.state !== 'idle') return;
    ez.state = 'holding';
    ez.signalProgress = 1;
    ez.holdTimer = ez.holdDuration;
    ez.nextWaveTimer = 1.4;
    this.extractionWaveIndex = 0;
    this.extractionFlareTimer = 0;

    this.sound.playTowerSurvey();
    this.camera.addShake(0.32);
    this.particles.spawnImpactRing(ez.pos, 120, '#10b981', 3.5);
    this.particles.spawnSparks(ez.pos, -Math.PI * 0.5, 16, '#34d399');
    this.particles.addFloatingText(ez.pos, 'FLARE LAUNCHED!', '#6ee7b7');
    this.noise.emit(ez.pos, 760, 'player', this.zombieAI.zombies, this.solidSegments, this.elapsedSeconds);
    this.hud.showSectorBanner(
      'EVAC FLARE LAUNCHED — HOLD 2:00',
      'Infected converging on Southport Helipad! Hold out for extraction!',
    );
    this.saveProgress(false);
  }

  private tickExtractionZone(dt: number): void {
    const ez = this.world.extractionZone;
    if (ez.state === 'holding') {
      ez.holdTimer = Math.max(0, ez.holdTimer - dt);
      ez.nextWaveTimer -= dt;
      this.extractionFlareTimer -= dt;
      if (this.extractionFlareTimer <= 0) {
        this.extractionFlareTimer = 0.25;
        this.particles.spawnSparks(
          ez.pos,
          -Math.PI * 0.5 + (Math.random() - 0.5) * 0.65,
          3,
          '#34d399',
        );
      }
      if (ez.nextWaveTimer <= 0 && this.extractionWaveIndex < 7) {
        const waveIdx = this.extractionWaveIndex;
        this.zombieAI.spawnExtractionWave(
          ez.pos,
          this.world.width,
          this.world.height,
          waveIdx,
          this.getActiveCompanionCount(),
          this.camera,
          this.world,
        );
        if (waveIdx === 3) {
          this.hud.showSectorBanner(
            'JUGGERNAUT BREACHING PERIMETER!',
            'Heavy armored infected spotted approaching Southport Helipad!',
          );
        } else if (waveIdx === 6) {
          this.hud.showSectorBanner(
            'FINAL ASSAULT — JUGGERNAUTS INBOUND!',
            'Multiple Juggernauts and specials closing in — hold the zone!',
          );
        }
        this.extractionWaveIndex += 1;
        ez.nextWaveTimer = 17.2;
        this.noise.emit(ez.pos, 780, 'player', this.zombieAI.zombies, this.solidSegments, this.elapsedSeconds);
      }
      if (ez.holdTimer <= 0) {
        ez.holdTimer = 0;
        ez.state = 'ready';
        this.sound.playTowerSurvey();
        this.particles.spawnImpactRing(ez.pos, 130, '#10b981', 4);
        this.hud.showSectorBanner(
          'EVAC ARRIVED — BOARD HELIPAD!',
          'Step onto the Southport Helipad to escape Deadfall Valley!',
        );
        this.saveProgress(false);
      }
    } else if (ez.state === 'ready' && !this.victoryDismissed) {
      if (dist(this.player.pos, ez.pos) <= ez.radius) {
        ez.state = 'extracted';
        this.sound.playTowerSurvey();
        const totalSec = Math.max(0, Math.floor(this.elapsedSeconds));
        const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
        const ss = String(totalSec % 60).padStart(2, '0');
        const squadAlive = this.survivors.getCommunityCount();
        const exploredPct = this.fog.getExploredPercent();
        this.hud.showVictory(
          true,
          `Escaped in ${mm}:${ss} • ${squadAlive} Squad Alive • ${this.community.zombiesKilled} Zeds Killed • ${exploredPct}% Explored`,
        );
        this.saveProgress(true);
      }
    }
  }

  private getVehicleAABB(pos: { x: number; y: number }, size: { x: number; y: number }, angle: number): Rect {
    const c = Math.abs(Math.cos(angle));
    const s = Math.abs(Math.sin(angle));
    const bw = size.x * c + size.y * s;
    const bh = size.x * s + size.y * c;
    return { x: pos.x - bw * 0.5, y: pos.y - bh * 0.5, w: bw, h: bh };
  }

  private render(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const camX = this.camera.renderX;
    const camY = this.camera.renderY;

    ctx.save();
    ctx.translate(-camX, -camY);

    // 1. Terrain & building floors
    renderTerrainLayer(ctx, this.world, this.assets, camX, camY, this.viewW, this.viewH);
    this.renderExtractionZone(ctx);

    // 2. Decals (blood splatters, scorch marks)
    for (const d of this.particles.decals) {
      ctx.save();
      ctx.globalAlpha = d.alpha;
      ctx.fillStyle =
        d.kind === 'scorch' ? '#141110' : d.kind === 'plague' ? '#7a1222' : '#5e1118';
      ctx.beginPath();
      ctx.ellipse(d.pos.x, d.pos.y, d.radius, d.radius * 0.72, d.angle, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 3. Containers & Fallen Human Gear Drops
    for (const c of this.world.containers) {
      if (c.isBodyLoot && c.searched && c.items.length === 0) continue;
      if (c.isBodyLoot && !this.fog.isRevealed(c.pos.x, c.pos.y)) continue;

      const halfW = c.size.x * 0.5;
      const halfH = c.size.y * 0.5;

      if (c.isBodyLoot) {
        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
        ctx.beginPath();
        ctx.ellipse(c.pos.x + 2, c.pos.y + 3, halfW + 2, halfH + 1, 0, 0, Math.PI * 2);
        ctx.fill();

        // Tactical duffle / dropped weapon pack
        ctx.fillStyle = c.searched ? '#334155' : '#3f2e21';
        ctx.strokeStyle = !c.searched ? '#facc15' : '#64748b';
        ctx.lineWidth = 1.8;
        ctx.fillRect(c.pos.x - halfW, c.pos.y - halfH, c.size.x, c.size.y);
        ctx.strokeRect(c.pos.x - halfW, c.pos.y - halfH, c.size.x, c.size.y);

        // Weapon barrel / strap accent across pack
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(c.pos.x - halfW + 3, c.pos.y - 2, c.size.x - 6, 3);
        ctx.fillStyle = '#d97706';
        ctx.fillRect(c.pos.x - 3, c.pos.y - halfH + 3, 6, c.size.y - 6);
        ctx.restore();
        continue;
      }

      const spr = this.assets.getSprite('crate_loot');

      ctx.save();
      // Ground drop shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.fillRect(c.pos.x - halfW + 3, c.pos.y - halfH + 4, c.size.x, c.size.y);

      if (spr) {
        ctx.globalAlpha = c.searched ? 0.62 : 1;
        ctx.drawImage(spr, c.pos.x - halfW - 2, c.pos.y - halfH - 2, c.size.x + 4, c.size.y + 4);
      } else {
        ctx.fillStyle = c.searched ? '#2c3036' : '#5a4a35';
        ctx.fillRect(c.pos.x - halfW, c.pos.y - halfH, c.size.x, c.size.y);
      }

      if (!c.searched) {
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
        ctx.lineWidth = 1.8;
        ctx.strokeRect(c.pos.x - halfW - 2, c.pos.y - halfH - 2, c.size.x + 4, c.size.y + 4);
      }
      ctx.restore();
    }

    // 4. Hazard zones (fire, acid spit pools & toxic gas)
    for (const h of this.combat.hazards) {
      const fade = Math.min(1, h.timer / 1.2);
      ctx.save();
      ctx.globalAlpha = (h.kind === 'acid' ? 0.46 : 0.42) * fade;
      ctx.fillStyle = h.kind === 'fire' ? '#f97316' : h.kind === 'acid' ? '#a3e635' : '#84cc16';
      ctx.beginPath();
      ctx.arc(h.pos.x, h.pos.y, h.radius, 0, Math.PI * 2);
      ctx.fill();
      if (h.kind === 'acid') {
        ctx.strokeStyle = 'rgba(236, 252, 203, 0.72)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2.5 Dying zombie corpses (tumbling & fading onto ground)
    for (const c of this.particles.corpses) {
      const t = c.life / c.maxLife;
      const spr = this.assets.getSprite(getZombieSpriteKey(c.type, c.variant));
      if (!spr) continue;
      ctx.save();
      ctx.globalAlpha = Math.min(0.88, t * 1.2);
      ctx.translate(c.pos.x, c.pos.y);
      ctx.rotate(c.angle);
      const flat = 0.65 + t * 0.35;
      ctx.scale(1.12, flat);
      const targetH = c.type === 'juggernaut' ? 74 : c.type === 'bloater' ? 52 : c.type === 'cinder' ? 48 : 44;
      const drawW = targetH * (spr.width / Math.max(1, spr.height));
      ctx.drawImage(spr, -drawW * 0.5, -targetH * 0.5, drawW, targetH);
      ctx.restore();
    }

    // 5. Animated hinged Doors
    for (const d of this.world.doors) {
      if (d.broken) continue;
      const hingeX = d.closedRect.x;
      const hingeY = d.closedRect.y;
      const swing = d.openProgress * (Math.PI * 0.48);
      ctx.save();
      ctx.translate(hingeX, hingeY);
      ctx.rotate(swing);
      const len = d.vertical ? d.closedRect.h : d.closedRect.w;
      const thick = d.vertical ? d.closedRect.w : d.closedRect.h;
      ctx.fillStyle = '#8b5e34';
      if (d.vertical) {
        ctx.fillRect(0, 0, thick, len);
        ctx.strokeStyle = '#3e2712';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(0, 0, thick, len);
      } else {
        ctx.fillRect(0, 0, len, thick);
        ctx.strokeStyle = '#3e2712';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(0, 0, len, thick);
      }
      ctx.restore();
    }

    // 6. Plague Hearts
    for (const ph of this.world.plagueHearts) {
      if (ph.destroyed) continue;
      const pulse = 1 + Math.sin(ph.pulsePhase) * 0.08;
      ctx.save();
      ctx.translate(ph.pos.x, ph.pos.y);
      ctx.scale(pulse, pulse);
      const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, ph.radius * 1.65);
      grad.addColorStop(0, 'rgba(251, 113, 133, 0.72)');
      grad.addColorStop(0.55, 'rgba(159, 18, 57, 0.45)');
      grad.addColorStop(1, 'rgba(159, 18, 57, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, ph.radius * 1.65, 0, Math.PI * 2);
      ctx.fill();

      const heartSpr = this.assets.getSprite('plague_heart');
      if (heartSpr) {
        const size = ph.radius * 2.6;
        ctx.drawImage(heartSpr, -size * 0.5, -size * 0.5, size, size);
        if (ph.hurtFlashTimer > 0) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
          ctx.beginPath();
          ctx.arc(0, 0, ph.radius * 0.9, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.fillStyle = ph.hurtFlashTimer > 0 ? '#ffffff' : '#be123c';
        ctx.beginPath();
        ctx.arc(0, 0, ph.radius * 0.78, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 7. Parked Vehicles
    for (const v of this.world.vehicles) {
      ctx.save();
      ctx.translate(v.pos.x, v.pos.y);
      ctx.rotate(v.angle);
      // Soft ground shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.44)';
      ctx.fillRect(-v.size.x * 0.5 + 5, -v.size.y * 0.5 + 6, v.size.x, v.size.y);

      const vehKey = `vehicle_${v.kind}` as const;
      const vehSpr = this.assets.getSprite(vehKey);
      if (vehSpr) {
        ctx.drawImage(vehSpr, -v.size.x * 0.56, -v.size.y * 0.58, v.size.x * 1.12, v.size.y * 1.16);
      } else {
        ctx.fillStyle = v.color;
        ctx.fillRect(-v.size.x * 0.5, -v.size.y * 0.5, v.size.x, v.size.y);
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 2;
        ctx.strokeRect(-v.size.x * 0.5, -v.size.y * 0.5, v.size.x, v.size.y);
      }
      ctx.restore();
    }

    // 7.5 Vantage Points (Survey Towers)
    for (const vp of this.world.vantagePoints) {
      this.renderVantagePoint(ctx, vp);
    }

    // 8. Stealth Bushes (gentle wind sway)
    const bushSpr = this.assets.getSprite('bush');
    for (const b of this.world.bushes) {
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.beginPath();
      ctx.arc(b.pos.x + 3, b.pos.y + 4, b.radius * 0.92, 0, Math.PI * 2);
      ctx.fill();
      const sway = Math.sin(this.elapsedSeconds * 1.6 + b.pos.x * 0.02 + b.pos.y * 0.01) * 0.035;
      ctx.translate(b.pos.x, b.pos.y);
      ctx.rotate(sway);
      if (bushSpr) {
        const s = b.radius * 2.25;
        ctx.drawImage(bushSpr, -s * 0.5, -s * 0.5, s, s);
      } else {
        ctx.fillStyle = 'rgba(38, 79, 44, 0.85)';
        ctx.beginPath();
        ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 9. Zombies (alpha-faded when behind walls)
    for (const z of this.zombieAI.zombies) {
      if (z.visibleAlpha <= 0.03) continue;
      this.renderZombie(ctx, z);
    }

    // 9.2 Oakwood Base Upgrade Structures & Military FOB Sandbags
    this.renderBaseStructures(ctx);

    // 9.4 NPC Survivors (Civilians, Government Military, Hostile Ironjaw Militia, Community Allies)
    for (const npc of this.survivors.npcs) {
      if (!npc.alive || npc.controlledByPlayer || npc.visibleAlpha <= 0.03) continue;
      this.renderNPC(ctx, npc);
    }

    // 9.5 Dodge Roll Ghost Afterimages
    for (const g of this.particles.ghosts) {
      const spr = this.assets.getSprite(g.spriteKey);
      if (!spr) continue;
      const t = g.life / g.maxLife;
      ctx.save();
      ctx.globalAlpha = t * 0.34;
      ctx.translate(g.pos.x, g.pos.y);
      ctx.rotate(g.angle);
      ctx.scale(g.scaleX, g.scaleY);
      const targetH = g.spriteKey === 'zombie_juggernaut' ? 64 : 44;
      const drawW = targetH * (spr.width / Math.max(1, spr.height));
      ctx.drawImage(spr, -drawW * 0.42, -targetH * 0.5, drawW, targetH);
      ctx.restore();
    }

    // 10. Tapered Melee Slash Crescent & Aim Line
    for (const arc of this.particles.meleeArcs) {
      const p = 1 - arc.life / arc.maxLife; // 0..1
      const fade = 1 - p;
      const dir = arc.swingDir === 0 ? 1 : arc.swingDir;
      const sweepStart = arc.angle - (arc.arcRad * 0.55) * dir;
      const sweepEnd = arc.angle + (arc.arcRad * 0.55) * dir;
      const curTip = sweepStart + (sweepEnd - sweepStart) * Math.min(1, p * 1.45);
      const trailAngle = sweepStart + (curTip - sweepStart) * Math.max(0, (p - 0.18) * 1.15);

      const a0 = Math.min(trailAngle, curTip);
      const a1 = Math.max(trailAngle, curTip);
      if (a1 - a0 > 0.04) {
        ctx.save();
        ctx.globalAlpha = fade * (arc.isHeavy ? 0.78 : 0.62);
        const outerR = arc.range * (arc.isHeavy ? 0.98 : 0.9);
        const innerR = outerR * (arc.isHeavy ? 0.45 : 0.54);
        ctx.beginPath();
        ctx.arc(arc.pos.x, arc.pos.y, outerR, a0, a1, false);
        ctx.arc(arc.pos.x, arc.pos.y, innerR, a1, a0, true);
        ctx.closePath();
        ctx.fillStyle = arc.isHeavy ? 'rgba(250, 204, 21, 0.85)' : arc.color;
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = arc.isHeavy ? 2.2 : 1.4;
        ctx.stroke();
        ctx.restore();
      }
    }

    if (this.player.isAiming && this.player.alive) {
      ctx.save();
      if (this.player.throwableSelected && this.player.equippedThrowable && this.player.throwableCount > 0) {
        const previewDist = this.input.isTouchMode
          ? Math.max(120, Math.min(280, (this.touchControls.aimMag || 0.78) * 290))
          : 220;
        const tx = this.player.pos.x + Math.cos(this.player.angle) * previewDist;
        const ty = this.player.pos.y + Math.sin(this.player.angle) * previewDist;
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(this.player.pos.x, this.player.pos.y);
        ctx.lineTo(tx, ty);
        ctx.stroke();

        const meta = THROWABLE_META[this.player.equippedThrowable!];
        const blastRMap: Record<string, number> = {
          firecracker: 65,
          molotov: 92,
          frag_grenade: 165,
          pipe_bomb: 155,
          flashbang: 215,
          smoke_bomb: 175,
        };
        const blastR = blastRMap[this.player.equippedThrowable!] ?? 75;
        ctx.strokeStyle = meta.color;
        ctx.fillStyle = `${meta.color}24`;
        ctx.beginPath();
        ctx.arc(tx, ty, blastR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.strokeStyle = `rgba(250, 204, 21, ${0.28 + this.player.aimSteadyTimer * 0.35})`;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([7, 7]);
        ctx.beginPath();
        ctx.moveTo(this.player.pos.x, this.player.pos.y);
        ctx.lineTo(
          this.player.pos.x + Math.cos(this.player.angle) * 320,
          this.player.pos.y + Math.sin(this.player.angle) * 320,
        );
        ctx.stroke();
      }
      ctx.restore();
    }

    // 11. Survivor
    if (this.player.alive) {
      this.renderSurvivor(ctx, this.player);
    }

    // 12. Walls (beveled concrete/brick)
    for (const w of this.world.walls) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
      ctx.fillRect(w.x + 3, w.y + 3, w.w, w.h);
      ctx.fillStyle = '#252b33';
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeStyle = '#0c1015';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(w.x, w.y, w.w, w.h);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.fillRect(w.x + 2, w.y + 2, Math.max(0, w.w - 4), 3);
    }

    // 13. Roofs (textured shingle pattern + building tint, fade on entry)
    const roofPat = this.assets.getPattern(ctx, 'roof');
    for (const b of this.world.buildings) {
      if (b.roofAlpha <= 0.09) continue;
      ctx.save();
      ctx.globalAlpha = b.roofAlpha * 0.94;
      ctx.fillStyle = roofPat ?? b.roofColor;
      ctx.fillRect(b.bounds.x, b.bounds.y, b.bounds.w, b.bounds.h);

      if (roofPat) {
        ctx.globalAlpha = b.roofAlpha * 0.36;
        ctx.fillStyle = b.roofColor;
        ctx.fillRect(b.bounds.x, b.bounds.y, b.bounds.w, b.bounds.h);
      }

      ctx.globalAlpha = b.roofAlpha * 0.95;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 4;
      ctx.strokeRect(b.bounds.x, b.bounds.y, b.bounds.w, b.bounds.h);

      ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
      ctx.font = '700 13px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(b.roofLabel, b.bounds.x + b.bounds.w * 0.5, b.bounds.y + b.bounds.h * 0.5);
      ctx.restore();
    }

    // 13.5 Cylindrical Farm Grain Silos (AI-painted top-down sprite, viewport culled)
    const siloSpr = this.assets.getSprite('prop_silo');
    for (const rk of this.world.rocks) {
      if (
        rk.pos.x + rk.radius < camX - 40 ||
        rk.pos.x - rk.radius > camX + this.viewW + 40 ||
        rk.pos.y + rk.radius < camY - 40 ||
        rk.pos.y - rk.radius > camY + this.viewH + 40
      ) {
        continue;
      }
      ctx.save();
      ctx.translate(rk.pos.x, rk.pos.y);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
      ctx.beginPath();
      ctx.arc(5, 6, rk.radius * 0.96, 0, Math.PI * 2);
      ctx.fill();
      if (siloSpr) {
        ctx.rotate(rk.angle ?? 0);
        const s = rk.radius * 2.18;
        ctx.drawImage(siloSpr, -s * 0.5, -s * 0.5, s, s);
      } else {
        ctx.fillStyle = rk.color;
        ctx.strokeStyle = '#14171a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, rk.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // 14. Tree canopies (gentle breeze sway, viewport culled)
    const treeSpr = this.assets.getSprite('tree_canopy');
    for (const t of this.world.trees) {
      if (
        t.pos.x + t.canopyRadius * 1.3 < camX ||
        t.pos.x - t.canopyRadius * 1.3 > camX + this.viewW ||
        t.pos.y + t.canopyRadius * 1.3 < camY ||
        t.pos.y - t.canopyRadius * 1.3 > camY + this.viewH
      ) {
        continue;
      }
      // Soft canopy ground shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
      ctx.beginPath();
      ctx.arc(t.pos.x + 7, t.pos.y + 9, t.canopyRadius * 0.92, 0, Math.PI * 2);
      ctx.fill();

      const sway = Math.sin(this.elapsedSeconds * 1.15 + t.pos.x * 0.015) * 0.025;
      ctx.save();
      ctx.translate(t.pos.x, t.pos.y);
      ctx.rotate(sway);
      if (treeSpr) {
        const s = t.canopyRadius * 2.3;
        ctx.drawImage(treeSpr, -s * 0.5, -s * 0.5, s, s);
      } else {
        ctx.fillStyle = '#3b2c20';
        ctx.beginPath();
        ctx.arc(0, 0, t.trunkRadius, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(26, 56, 33, 0.88)';
        ctx.beginPath();
        ctx.arc(0, 0, t.canopyRadius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 15. Projectiles & Decoys
    for (const pr of this.combat.projectiles) {
      if (pr.isAcidSpit) {
        ctx.save();
        ctx.fillStyle = '#a3e635';
        ctx.beginPath();
        ctx.arc(pr.pos.x, pr.pos.y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ecfccb';
        ctx.beginPath();
        ctx.arc(pr.pos.x - 1, pr.pos.y - 1, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (pr.isThrowable) {
        ctx.fillStyle = pr.throwType ? THROWABLE_META[pr.throwType].color : '#facc15';
        ctx.strokeStyle = '#14171a';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(pr.pos.x, pr.pos.y, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pr.prevPos.x, pr.prevPos.y);
        ctx.lineTo(pr.pos.x, pr.pos.y);
        ctx.stroke();
      }
    }

    for (const dec of this.combat.decoys) {
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(dec.pos.x, dec.pos.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Active Armed Pipe Bombs (beeping lure beacon)
    for (const pb of this.combat.pipeBombs) {
      const blink = Math.sin(this.elapsedSeconds * 18) > 0;
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pb.pos.x, pb.pos.y, 12 + ((1 - (pb.beepTimer / 0.42)) * 22), 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#14171a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pb.pos.x, pb.pos.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = blink ? '#ef4444' : '#fbbf24';
      ctx.beginPath();
      ctx.arc(pb.pos.x, pb.pos.y, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Active Smoke Clouds
    for (const sc of this.combat.smokeClouds) {
      const fade = Math.min(1, sc.timer / 2.2);
      ctx.save();
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + this.elapsedSeconds * 0.25;
        const ox = Math.cos(a) * sc.radius * 0.35;
        const oy = Math.sin(a) * sc.radius * 0.35;
        ctx.fillStyle = `rgba(148, 163, 184, ${(0.34 * fade).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(sc.pos.x + ox, sc.pos.y + oy, sc.radius * 0.68, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = `rgba(203, 213, 225, ${(0.28 * fade).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sc.pos.x, sc.pos.y, sc.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const tr of this.survivors.tracers) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, tr.life / tr.maxLife);
      ctx.strokeStyle = tr.color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(tr.from.x, tr.from.y);
      ctx.lineTo(tr.to.x, tr.to.y);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore(); // end world transform for screen-space lighting composite

    // 16. Dynamic 2D Raycast Flashlight & Darkness Overlay
    this.lighting.render(
      ctx,
      camX,
      camY,
      this.viewW,
      this.viewH,
      this.player.pos,
      this.player.angle,
      this.player.flashlightOn,
      this.wallSegments,
      this.world.streetLamps,
      this.combat.hazards,
      this.world.plagueHearts,
      this.world.buildings,
      this.community.dayTime,
      this.elapsedSeconds,
    );

    // 17. World-space overlays ABOVE darkness (noise ripples, particles, prompts, floating text)
    ctx.save();
    ctx.translate(-camX, -camY);

    for (const r of this.noise.ripples) {
      ctx.save();
      ctx.globalAlpha = r.alpha;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(r.pos.x, r.pos.y, r.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (const pt of this.particles.particles) {
      ctx.save();
      ctx.globalAlpha = (pt.life / pt.maxLife) * pt.alpha;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.pos.x, pt.pos.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const ring of this.particles.impactRings) {
      const alpha = Math.max(0, ring.life / ring.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha * 0.88;
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = ring.lineWidth * alpha;
      ctx.beginPath();
      ctx.arc(ring.pos.x, ring.pos.y, ring.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Plague Heart HP bar when visible
    for (const ph of this.world.plagueHearts) {
      if (ph.destroyed) continue;
      if (dist(this.player.pos, ph.pos) < 340) {
        const bw = 64;
        ctx.fillStyle = 'rgba(0,0,0,0.72)';
        ctx.fillRect(ph.pos.x - bw * 0.5, ph.pos.y - ph.radius - 16, bw, 7);
        ctx.fillStyle = '#e11d48';
        ctx.fillRect(ph.pos.x - bw * 0.5 + 1, ph.pos.y - ph.radius - 15, (bw - 2) * (ph.hp / ph.maxHp), 5);
      }
    }

    // Hostile Militia Laser Sight Telegraphs & NPC Quest/Nameplate Overlays ABOVE darkness
    for (const npc of this.survivors.npcs) {
      if (!npc.alive || npc.controlledByPlayer || npc.visibleAlpha <= 0.2) continue;
      if (isNpcHostile(npc) && npc.telegraphTimer > 0 && npc.aimTargetPos) {
        const pulse = 0.45 + 0.55 * Math.abs(Math.sin(this.elapsedSeconds * 24));
        ctx.save();
        ctx.strokeStyle = `rgba(239, 68, 68, ${pulse.toFixed(2)})`;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(npc.pos.x, npc.pos.y);
        ctx.lineTo(npc.aimTargetPos.x, npc.aimTargetPos.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
      this.renderNPCOverlay(ctx, npc);
    }

    // Enemy attack telegraphs ABOVE darkness (readable charge lanes, spit cones, sonic rings & parry glint)
    for (const z of this.zombieAI.zombies) {
      if (z.visibleAlpha <= 0.25 || z.state !== 'windup') continue;
      const wt = Math.min(1, Math.max(0, 1 - z.stateTimer / Math.max(0.1, z.windupMaxTimer)));
      const isCharge = z.type === 'juggernaut' && Boolean(z.isChargingWindup);
      const isSpit = z.type === 'spitter';
      const isScream = z.type === 'screamer';
      const inParryWindow = wt >= 0.56 && !isScream && !isSpit && !isCharge;

      ctx.save();
      ctx.globalAlpha = z.visibleAlpha;

      if (isCharge) {
        // Juggernaut bull-charge corridor (dodge sideways!)
        ctx.save();
        ctx.translate(z.pos.x, z.pos.y);
        ctx.rotate(z.angle);
        const laneLen = 185 * (0.45 + 0.55 * wt);
        ctx.fillStyle = `rgba(239, 68, 68, ${(0.14 + wt * 0.16).toFixed(2)})`;
        ctx.fillRect(0, -z.radius, laneLen, z.radius * 2);
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.85)';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 6]);
        ctx.strokeRect(0, -z.radius, 185, z.radius * 2);
        ctx.setLineDash([]);
        ctx.restore();
      } else if (isSpit) {
        // Spitter acid spit trajectory cone & glowing mouth orb
        ctx.save();
        ctx.translate(z.pos.x, z.pos.y);
        ctx.rotate(z.angle);
        const reach = 140 * (0.4 + 0.6 * wt);
        ctx.fillStyle = `rgba(163, 230, 53, ${(0.14 + wt * 0.18).toFixed(2)})`;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, reach, -0.24, 0.24);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#a3e635';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, 140, -0.24, 0.24);
        ctx.stroke();
        ctx.fillStyle = '#bef264';
        ctx.beginPath();
        ctx.arc(z.radius + 3, 0, 3.5 + wt * 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (isScream) {
        // Screamer concentric sonic warning rings
        for (let r = 0; r < 2; r++) {
          const p = (wt + r * 0.5) % 1;
          ctx.strokeStyle = `rgba(250, 204, 21, ${(1 - p) * 0.72})`;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(z.pos.x, z.pos.y, 18 + p * 46, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        // Charging ground strike arc
        ctx.save();
        ctx.translate(z.pos.x, z.pos.y);
        ctx.rotate(z.angle);
        const reach = z.radius + 26;
        ctx.fillStyle = inParryWindow
          ? 'rgba(239, 68, 68, 0.28)'
          : 'rgba(249, 115, 22, 0.18)';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, reach * (0.45 + 0.55 * wt), -0.58, 0.58);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = inParryWindow ? '#facc15' : '#fb923c';
        ctx.lineWidth = inParryWindow ? 2.2 : 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, reach, -0.58, 0.58);
        ctx.stroke();

        // 4-point golden-white parry glint star during the active [V] parry window
        if (inParryWindow) {
          const gx = z.radius + 10;
          const glintSize = 7 + Math.sin(this.elapsedSeconds * 34) * 2.5;
          ctx.translate(gx, 0);
          ctx.fillStyle = '#fef08a';
          ctx.beginPath();
          ctx.moveTo(0, -glintSize);
          ctx.lineTo(2.4, -2.4);
          ctx.lineTo(glintSize, 0);
          ctx.lineTo(2.4, 2.4);
          ctx.lineTo(0, glintSize);
          ctx.lineTo(-2.4, 2.4);
          ctx.lineTo(-glintSize, 0);
          ctx.lineTo(-2.4, -2.4);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // Bold '!' telegraph alert above zombie head
      const bobY = z.pos.y - z.radius - 20;
      ctx.fillStyle = inParryWindow || isCharge ? '#ef4444' : isSpit ? '#84cc16' : '#f59e0b';
      ctx.beginPath();
      ctx.arc(z.pos.x, bobY, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.font = '900 12px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.fillText('!', z.pos.x, bobY + 4);
      ctx.restore();
    }

    this.renderExtractionOverlay(ctx);

    // Stealth/Finisher prompt
    if (this.stealthTarget && this.player.alive) {
      const fKind = this.combat.getFinisherKind(this.player, this.stealthTarget, this.solidSegments);
      const isTouch = this.input.isTouchMode;
      const keyTag = isTouch ? '' : this.input.isGamepadMode ? '[Y] ' : '[F] ';
      const label =
        fKind === 'ground'
          ? `${keyTag}EXECUTE`
          : fKind === 'stagger'
            ? `${keyTag}COUNTER FINISH`
            : `${keyTag}STEALTH KILL`;
      const borderCol =
        fKind === 'ground' ? '#ef4444' : fKind === 'stagger' ? '#facc15' : '#38bdf8';
      const textCol =
        fKind === 'ground' ? '#fca5a5' : fKind === 'stagger' ? '#fde047' : '#7dd3fc';
      ctx.save();
      ctx.font = '800 11px Inter, sans-serif';
      ctx.textAlign = 'center';
      const bw = Math.max(114, ctx.measureText(label).width + 18);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.fillRect(this.stealthTarget.pos.x - bw * 0.5, this.stealthTarget.pos.y - 38, bw, 20);
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = 1.3;
      ctx.strokeRect(this.stealthTarget.pos.x - bw * 0.5, this.stealthTarget.pos.y - 38, bw, 20);
      ctx.fillStyle = textCol;
      ctx.fillText(label, this.stealthTarget.pos.x, this.stealthTarget.pos.y - 24);
      ctx.restore();
    }

    // Contextual interaction prompt + search ring
    if (this.currentPrompt && this.player.alive && this.started) {
      this.renderPrompt(ctx, this.currentPrompt);
    }

    // Floating combat & loot texts
    for (const ft of this.particles.floatingTexts) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, ft.life / 0.4);
      ctx.font = '800 12px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#000';
      ctx.fillText(ft.text, ft.pos.x + 1, ft.pos.y + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.pos.x, ft.pos.y);
      ctx.restore();
    }

    ctx.restore();

    // Screen-space stagger / damage vignette pulse
    if (this.player.hurtFlashTimer > 0 && this.player.alive) {
      const vigAlpha = Math.min(0.42, (this.player.hurtFlashTimer / 0.28) * 0.42);
      const vg = ctx.createRadialGradient(
        this.viewW * 0.5,
        this.viewH * 0.5,
        Math.min(this.viewW, this.viewH) * 0.28,
        this.viewW * 0.5,
        this.viewH * 0.5,
        Math.max(this.viewW, this.viewH) * 0.72,
      );
      vg.addColorStop(0, 'rgba(185, 28, 28, 0)');
      vg.addColorStop(1, `rgba(185, 28, 28, ${vigAlpha.toFixed(3)})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    }

    ctx.restore();
  }

  private renderVantagePoint(ctx: CanvasRenderingContext2D, vp: VantagePoint): void {
    ctx.save();
    ctx.translate(vp.pos.x, vp.pos.y);

    // Concrete foundation pad & shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.44)';
    ctx.beginPath();
    ctx.arc(4, 6, vp.radius + 7, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#333b44';
    ctx.fillRect(-vp.radius - 4, -vp.radius - 4, (vp.radius + 4) * 2, (vp.radius + 4) * 2);
    ctx.strokeStyle = '#181e24';
    ctx.lineWidth = 2;
    ctx.strokeRect(-vp.radius - 4, -vp.radius - 4, (vp.radius + 4) * 2, (vp.radius + 4) * 2);

    // Ladder rungs on south/east side
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-6, vp.radius + 2);
    ctx.lineTo(6, vp.radius + 2);
    ctx.moveTo(-6, vp.radius - 4);
    ctx.lineTo(6, vp.radius - 4);
    ctx.stroke();

    if (vp.kind === 'water_tower') {
      // Steel legs & round weathered water tank
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-20, -20);
      ctx.lineTo(20, 20);
      ctx.moveTo(20, -20);
      ctx.lineTo(-20, 20);
      ctx.stroke();

      ctx.fillStyle = '#5b6c75';
      ctx.beginPath();
      ctx.arc(0, 0, vp.radius - 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    } else if (vp.kind === 'fire_lookout') {
      // Wooden observation cabin roof
      ctx.fillStyle = '#4f3b2b';
      ctx.fillRect(-vp.radius, -vp.radius, vp.radius * 2, vp.radius * 2);
      ctx.strokeStyle = '#241a12';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(-vp.radius, -vp.radius, vp.radius * 2, vp.radius * 2);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.moveTo(-vp.radius, -vp.radius);
      ctx.lineTo(vp.radius, vp.radius);
      ctx.moveTo(vp.radius, -vp.radius);
      ctx.lineTo(-vp.radius, vp.radius);
      ctx.stroke();
    } else if (vp.kind === 'billboard') {
      ctx.fillStyle = '#475569';
      ctx.fillRect(-vp.radius - 4, -10, (vp.radius + 4) * 2, 20);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.strokeRect(-vp.radius - 4, -10, (vp.radius + 4) * 2, 20);
    } else {
      // Steel lattice cell/radio tower
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(-18, -18, 36, 36);
      ctx.beginPath();
      ctx.moveTo(-18, -18);
      ctx.lineTo(18, 18);
      ctx.moveTo(18, -18);
      ctx.lineTo(-18, 18);
      ctx.stroke();
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fill();
    }

    // Beacon light (pulsing amber when unsurveyed, steady teal when surveyed)
    const pulse = 0.5 + 0.5 * Math.sin(this.elapsedSeconds * 5);
    ctx.fillStyle = vp.surveyed
      ? '#2dd4bf'
      : `rgba(251, 191, 36, ${(0.55 + pulse * 0.45).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(0, 0, vp.surveyed ? 5.5 : 5 + pulse * 2.5, 0, Math.PI * 2);
    ctx.fill();

    // Expanding radar sweep ring right after surveying
    if (vp.sweepAnimTimer > 0) {
      const p = 1 - vp.sweepAnimTimer / 1.65;
      ctx.strokeStyle = `rgba(45, 212, 191, ${(1 - p) * 0.8})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 20 + p * 260, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  private renderSteppingFeet(
    ctx: CanvasRenderingContext2D,
    cycle: number,
    strideLen: number,
    stanceW: number,
    color: string,
  ): void {
    const leftFwd = Math.sin(cycle) * strideLen;
    const rightFwd = -leftFwd;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(leftFwd, -stanceW, 5.2, 3.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(rightFwd, stanceW, 5.2, 3.1, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  private renderSurvivor(ctx: CanvasRenderingContext2D, p: Survivor): void {
    const speed = Math.hypot(p.vel.x, p.vel.y);
    const isMoving = speed > 25;
    const isDodging = p.dodgeTimer > 0;

    // 1. Animated boots layer beneath character when not mid-roll
    if (!isDodging) {
      ctx.save();
      ctx.translate(p.pos.x, p.pos.y);
      ctx.rotate(isMoving ? p.moveAngle : p.angle);
      const stride = isMoving ? (p.isSprinting ? 8.5 : p.isCrouching ? 4.5 : 6.5) : 0;
      const crouchScale = p.isCrouching ? 0.88 : 1;
      ctx.scale(crouchScale, crouchScale);
      this.renderSteppingFeet(ctx, p.walkCycle, stride, 6.2, '#1e242b');
      ctx.restore();
    }

    ctx.save();
    ctx.translate(p.pos.x, p.pos.y);

    // Shadow (lifts slightly during dodge roll)
    const dodgeT = isDodging ? 1 - p.dodgeTimer / Math.max(0.05, p.dodgeDuration) : 0;
    const rollArc = isDodging ? Math.sin(dodgeT * Math.PI) : 0;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.44)';
    ctx.beginPath();
    ctx.ellipse(-2, 4 + rollArc * 5, p.radius + 3 - rollArc * 2, p.radius - rollArc * 2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Compute facing rotation + squash/stretch + local offset
    let renderAngle = p.angle;
    let scaleX = p.isCrouching ? 0.88 : 1;
    let scaleY = p.isCrouching ? 0.88 : 1;
    let localOffsetX = 0;

    if (isDodging) {
      const dodgeAngle = Math.atan2(p.dodgeDir.y, p.dodgeDir.x);
      renderAngle = dodgeAngle + dodgeT * Math.PI * 2;
      const tuck = Math.sin(dodgeT * Math.PI);
      scaleX = 1.06 - tuck * 0.24;
      scaleY = 0.94 - tuck * 0.16;
    } else if (this.combat.activeFinisher) {
      const f = this.combat.activeFinisher;
      const fp = Math.min(1, Math.max(0, 1 - f.timer / Math.max(0.05, f.duration)));
      if (f.kind === 'stealth') {
        // Quick step-in -> sweeping lethal close-quarters throat/neck slash -> quiet settle
        if (fp < 0.34) {
          const k = fp / 0.34;
          renderAngle -= 0.55 * k;
          localOffsetX -= 3 * k;
        } else if (fp < 0.62) {
          const k = (fp - 0.34) / 0.28;
          renderAngle += -0.55 + k * 1.45;
          localOffsetX += 10 * Math.sin(k * Math.PI);
          scaleX *= 1.18;
          scaleY *= 0.88;
        } else {
          const k = (fp - 0.62) / 0.38;
          renderAngle += 0.9 * (1 - k);
        }
      } else if (f.kind === 'combo') {
        // 4th-hit Combo Finisher: twisting uppercut windup -> explosive overhead cleave -> recover
        if (fp < 0.34) {
          const k = fp / 0.34;
          renderAngle -= 0.95 * k;
          localOffsetX -= 6 * k;
          scaleX *= 0.9;
          scaleY *= 1.15;
        } else if (fp < 0.6) {
          const k = (fp - 0.34) / 0.26;
          renderAngle += -0.95 + k * 2.1;
          localOffsetX += 13 * Math.sin(k * Math.PI);
          scaleX *= 1.28;
          scaleY *= 0.82;
        } else {
          const k = (fp - 0.6) / 0.4;
          renderAngle += 1.15 * (1 - k);
        }
      } else {
        // Ground / Counter-Stagger Execution: heavy overhead windup -> explosive crush slam -> recover
        if (fp < 0.38) {
          const k = fp / 0.38;
          renderAngle -= 0.85 * k;
          localOffsetX -= 6 * k;
          scaleX *= 0.9 + k * 0.12;
          scaleY *= 1.12;
        } else if (fp < 0.62) {
          const k = (fp - 0.38) / 0.24;
          renderAngle += -0.85 + k * 1.65;
          localOffsetX += 12 * Math.sin(k * Math.PI);
          scaleX *= 1.24;
          scaleY *= 0.84;
        } else {
          const k = (fp - 0.62) / 0.38;
          renderAngle += 0.8 * (1 - k);
        }
      }
    } else {
      // Idle breathing & walk stride sway
      if (isMoving) {
        const swayAmp = p.isSprinting ? 0.11 : p.isCrouching ? 0.05 : 0.075;
        renderAngle += Math.sin(p.walkCycle) * swayAmp;
        const bob = Math.abs(Math.sin(p.walkCycle));
        scaleX *= 1 + bob * 0.05;
        scaleY *= 1 - bob * 0.03;
      } else {
        const breath = Math.sin(this.elapsedSeconds * 2.6) * 0.022;
        scaleX *= 1 + breath;
        scaleY *= 1 + breath * 0.7;
      }

      // Searching fidget animation
      if (p.isSearching) {
        const freq = p.isFastSearching ? 24 : 11;
        renderAngle += Math.sin(this.elapsedSeconds * freq) * 0.14;
        localOffsetX += Math.sin(this.elapsedSeconds * freq * 0.5) * 2;
      }

      // Deliberate melee windup coil -> explosive strike -> recovery
      if (p.pendingMelee) {
        const wt = 1 - p.pendingMelee.timer / Math.max(0.04, p.pendingMelee.maxTimer);
        const dir = p.lastSwingDir === 0 ? 1 : p.lastSwingDir;
        const coilAngle = p.pendingMelee.isHeavy ? -0.78 : -0.58 * dir;
        renderAngle += coilAngle * wt;
        localOffsetX -= (p.pendingMelee.isHeavy ? 6 : 4) * wt;
        scaleX *= 1 - 0.08 * wt;
        scaleY *= 1 + 0.08 * wt;
      } else if (!p.isAiming && p.swingAnimTimer > 0) {
        const st = 1 - p.swingAnimTimer / Math.max(0.05, p.swingAnimDuration);
        const dir = p.lastSwingDir === 0 ? 1 : p.lastSwingDir;
        if (p.lastSwingDir === 0) {
          // Heavy 3rd hit forward cleave + recovery
          if (st < 0.55) {
            const k = Math.min(1, st / 0.35);
            renderAngle += -0.78 + k * 1.68;
            localOffsetX += 9 * Math.sin(Math.min(1, st / 0.45) * Math.PI);
            scaleX *= 1.18;
            scaleY *= 0.88;
          } else {
            const k = (st - 0.55) / 0.45;
            renderAngle += 0.9 * (1 - k);
          }
        } else {
          if (st < 0.52) {
            const k = Math.min(1, st / 0.32);
            renderAngle += (-0.58 + k * 1.24) * dir;
            localOffsetX += 6 * Math.sin(Math.min(1, st / 0.42) * Math.PI);
            scaleX *= 1.12;
            scaleY *= 0.92;
          } else {
            const k = (st - 0.52) / 0.48;
            renderAngle += 0.66 * dir * (1 - k);
          }
        }
      }

      // Player hit-stagger flinch
      if (p.stunTimer > 0) {
        const st = Math.min(1, p.stunTimer / 0.28);
        localOffsetX -= st * 5.5;
        renderAngle += Math.sin(this.elapsedSeconds * 44) * 0.22 * st;
        scaleX *= 0.92;
        scaleY *= 1.08;
      }

      // Gunfire recoil kickback
      if (p.recoilTimer > 0) {
        const rt = p.recoilTimer / 0.14;
        localOffsetX -= rt * 5.5;
        renderAngle -= rt * 0.08;
      }

      // Reload tilt
      if (p.reloadTimer > 0) {
        renderAngle -= 0.22 * Math.sin(this.elapsedSeconds * 10);
      }

      // Defensive parry guard stance
      if (p.parryTimer > 0) {
        const pt = p.parryTimer / Math.max(0.05, p.parryDuration);
        renderAngle -= 0.35 * Math.sin(pt * Math.PI);
        localOffsetX += 3 * Math.sin(pt * Math.PI);
        scaleX *= 0.94;
        scaleY *= 1.08;
      }
    }

    ctx.rotate(renderAngle);
    ctx.translate(localOffsetX, 0);
    ctx.scale(scaleX, scaleY);

    const activeGun = getActiveFirearm(p);
    const charSprKey = getCharacterSpriteKey(p.id, false);
    const spr = this.assets.getSprite(charSprKey) ?? this.assets.getSprite('survivor_melee');
    if (spr) {
      const targetH = 44;
      const aspect = spr.width / Math.max(1, spr.height);
      const drawW = targetH * aspect;
      ctx.drawImage(spr, -drawW * 0.42, -targetH * 0.5, drawW, targetH);

      if (p.isCrouching && !isDodging) {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, p.radius + 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (p.hurtFlashTimer > 0) {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.45)';
        ctx.beginPath();
        ctx.arc(0, 0, p.radius + 2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = p.hurtFlashTimer > 0 ? '#ef4444' : '#334155';
      ctx.beginPath();
      ctx.ellipse(0, 0, p.radius * 0.85, p.radius * 1.15, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const showGun = p.isAiming || p.recoilTimer > 0;
    const barrelTip = this.renderHeldWeapon(ctx, {
      isRanged: showGun,
      gunId: activeGun.id,
      meleeId: p.meleeWeapon.id,
      recoilTimer: p.recoilTimer,
      parryTimer: p.parryTimer,
      parryDuration: p.parryDuration,
      pendingMelee: p.pendingMelee,
      swingAnimTimer: p.swingAnimTimer,
      swingAnimDuration: p.swingAnimDuration,
      lastSwingDir: p.lastSwingDir,
    });

    // Muzzle flash cone when firing
    if (p.muzzleFlashTimer > 0) {
      const mt = p.muzzleFlashTimer / 0.055;
      ctx.save();
      ctx.globalAlpha = mt;
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.moveTo(barrelTip.x, barrelTip.y);
      ctx.lineTo(barrelTip.x + 20, barrelTip.y - 8);
      ctx.lineTo(barrelTip.x + 12, barrelTip.y);
      ctx.lineTo(barrelTip.x + 20, barrelTip.y + 8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(barrelTip.x + 2, barrelTip.y, 4.5 * mt, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Active Parry guard arc
    if (p.parryTimer > 0) {
      const pt = p.parryTimer / Math.max(0.05, p.parryDuration);
      ctx.save();
      ctx.globalAlpha = 0.45 + 0.5 * pt;
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(4, 0, p.radius + 11, -0.85, 0.85);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(4, 0, p.radius + 12.5, -0.7, 0.7);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();

    // Reload progress ring around survivor
    const reloadDenom = Math.max(0.1, p.reloadDuration || activeGun.reloadTime);
    if (p.reloadTimer > 0 && reloadDenom > 0) {
      const prog = 1 - p.reloadTimer / reloadDenom;
      ctx.save();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(p.pos.x, p.pos.y, p.radius + 8, -Math.PI * 0.5, -Math.PI * 0.5 + prog * Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Bandaging progress ring around survivor
    if (p.bandageTimer > 0) {
      const prog = 1 - p.bandageTimer / Math.max(0.1, p.bandageDuration);
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.pos.x, p.pos.y, p.radius + 9, -Math.PI * 0.5, -Math.PI * 0.5 + prog * Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private renderZombie(ctx: CanvasRenderingContext2D, z: Zombie): void {
    ctx.save();
    ctx.globalAlpha = z.visibleAlpha;
    ctx.translate(z.pos.x, z.pos.y);

    const zKey = getZombieSpriteKey(z.type, z.variant);
    const spr = this.assets.getSprite(zKey);

    if (z.state === 'downed') {
      const writhe = Math.sin(this.elapsedSeconds * 6 + z.pos.x) * 0.07;
      ctx.rotate(z.angle + 0.55 + writhe);
      if (spr) {
        ctx.save();
        ctx.scale(1.08, 0.72);
        ctx.globalAlpha = z.visibleAlpha * 0.85;
        const targetH = z.type === 'juggernaut' ? 74 : z.type === 'bloater' ? 52 : z.type === 'cinder' ? 48 : 44;
        const drawW = targetH * (spr.width / Math.max(1, spr.height));
        ctx.drawImage(spr, -drawW * 0.5, -targetH * 0.5, drawW, targetH);
        ctx.restore();
      }
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, z.radius + 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const zSpeed = Math.hypot(z.vel.x, z.vel.y);
    const isMoving = zSpeed > 15;

    // Telegraph ring during Screamer windup or melee windup
    if (z.state === 'windup') {
      const wt = 1 - z.stateTimer / Math.max(0.1, z.windupMaxTimer);
      if (z.type === 'screamer') {
        ctx.save();
        ctx.strokeStyle = `rgba(239, 68, 68, ${0.35 + wt * 0.5})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 18 + wt * 36, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.save();
        ctx.rotate(z.angle);
        ctx.fillStyle =
          z.type === 'spitter'
            ? `rgba(163, 230, 53, ${0.2 + wt * 0.28})`
            : `rgba(239, 68, 68, ${0.15 + wt * 0.25})`;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, z.radius + (z.type === 'juggernaut' ? 26 : 20), -0.5, 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // Animated stepping feet beneath zombie
    if (isMoving) {
      ctx.save();
      ctx.rotate(z.angle);
      const stride =
        z.type === 'feral'
          ? (z.feralBurstTimer ?? 0) > 0
            ? 11
            : 8.5
          : z.type === 'stalker'
            ? 8
            : z.type === 'juggernaut'
              ? 7
              : z.type === 'spitter'
                ? 5.5
                : z.type === 'bloater'
                  ? 4
                  : 6;
      const stance =
        z.type === 'juggernaut'
          ? 10
          : z.type === 'bloater'
            ? 8.5
            : z.type === 'stalker'
              ? 4.5
              : 5.5;
      this.renderSteppingFeet(ctx, z.walkCycle, stride, stance, '#1b1f1c');
      ctx.restore();
    }

    // Archetype-specific procedural motion
    let angleOffset = 0;
    let localOffsetX = 0;
    let scaleX = 1;
    let scaleY = 1;
    const isFeralBurst = z.type === 'feral' && (z.feralBurstTimer ?? 0) > 0;
    const isJuggCharge = z.type === 'juggernaut' && (z.chargeTimer ?? 0) > 0;

    if (z.state === 'windup') {
      const wt = 1 - z.stateTimer / Math.max(0.1, z.windupMaxTimer);
      if (z.type === 'screamer') {
        angleOffset = Math.sin(this.elapsedSeconds * 62) * 0.18;
        scaleX = 0.94 + wt * 0.14;
        scaleY = 1.06 + wt * 0.16;
      } else if (z.type === 'spitter') {
        localOffsetX = -7 * wt;
        scaleX = 0.86;
        scaleY = 1.08 + wt * 0.22;
      } else if (z.type === 'juggernaut') {
        localOffsetX = z.isChargingWindup ? -10 * wt : -6 * wt;
        angleOffset = Math.sin(this.elapsedSeconds * 42) * (z.isChargingWindup ? 0.06 : 0.1);
        scaleX = 0.86;
        scaleY = 1.18;
      } else if (z.type === 'feral' || z.type === 'stalker') {
        localOffsetX = -8 * wt;
        angleOffset = Math.sin(this.elapsedSeconds * 54) * 0.1;
        scaleX = 0.82;
        scaleY = 1.2;
      } else if (z.type === 'cinder') {
        localOffsetX = -6 * wt;
        scaleX = 0.9;
        scaleY = 1.14;
      } else {
        localOffsetX = -5 * wt;
        angleOffset = Math.sin(this.elapsedSeconds * 48) * 0.08;
        scaleX = 0.92;
        scaleY = 1.08;
      }
    } else if (z.state === 'executed') {
      // Struggling / pinned violently during execution or stealth kill
      angleOffset = Math.sin(this.elapsedSeconds * 55) * 0.22;
      localOffsetX = Math.cos(this.elapsedSeconds * 45) * 2.5;
      scaleX = 0.9;
      scaleY = 1.1;
    } else if (z.attackAnimTimer > 0) {
      const at = z.attackAnimTimer / Math.max(0.1, z.attackAnimMaxTimer ?? 0.24);
      if (z.type === 'feral' || z.type === 'stalker') {
        localOffsetX = Math.sin(at * Math.PI) * 16;
        angleOffset = Math.sin(at * Math.PI * 2) * 0.28;
        scaleX = 1 + at * 0.24;
        scaleY = 1 - at * 0.12;
      } else if (z.type === 'spitter') {
        localOffsetX = Math.sin(at * Math.PI) * 11;
        scaleX = 1 + at * 0.26;
        scaleY = 1 - at * 0.18;
      } else if (z.type === 'screamer') {
        const roar = Math.sin(at * Math.PI);
        scaleX = 1 + roar * 0.22;
        scaleY = 1 + roar * 0.18;
        angleOffset = Math.sin(this.elapsedSeconds * 70) * 0.12;
      } else if (z.type === 'juggernaut') {
        localOffsetX = Math.sin(at * Math.PI) * 14;
        scaleX = 1 + at * 0.18;
        scaleY = 1 + Math.sin(at * Math.PI) * 0.12;
      } else if (z.type === 'cinder') {
        localOffsetX = Math.sin(at * Math.PI) * 12;
        angleOffset = Math.sin(at * Math.PI) * 0.26;
        scaleX = 1 + at * 0.18;
        scaleY = 1 - at * 0.08;
      } else {
        localOffsetX = Math.sin(at * Math.PI) * 11;
        scaleX = 1 + at * 0.16;
        scaleY = 1 - at * 0.08;
      }
    } else if (z.state === 'staggered') {
      // Dramatic hit-stagger recoil backward along staggerDir + off-balance twist
      const st = Math.min(1, z.stateTimer / Math.max(0.1, z.staggerMaxTimer));
      const relHit = z.staggerDir - z.angle;
      const pushBack = -8 * st;
      localOffsetX = Math.cos(relHit) * pushBack;
      angleOffset = Math.sin(this.elapsedSeconds * 34) * 0.26 * st + (z.isCounterStaggered ? 0.36 * st : 0.18 * st);
      scaleX = 0.88 + (1 - st) * 0.12;
      scaleY = 1.14 - (1 - st) * 0.14;
    } else if (isMoving) {
      if (isFeralBurst) {
        const bound = Math.sin(z.walkCycle);
        scaleX = 1.18 + bound * 0.14;
        scaleY = 0.84 - bound * 0.06;
        angleOffset = Math.cos(z.walkCycle) * 0.11;
      } else if (z.type === 'feral') {
        const bound = Math.sin(z.walkCycle);
        scaleX = 1 + bound * 0.1;
        scaleY = 1 - bound * 0.07;
        angleOffset = Math.cos(z.walkCycle) * 0.08;
      } else if (isJuggCharge) {
        localOffsetX = 6;
        scaleX = 1.14;
        scaleY = 0.92;
        angleOffset = Math.sin(this.elapsedSeconds * 44) * 0.05;
      } else if (z.type === 'juggernaut') {
        angleOffset = Math.sin(z.walkCycle) * 0.14;
        scaleY = 1 + Math.abs(Math.sin(z.walkCycle)) * 0.07;
      } else if (z.type === 'stalker') {
        angleOffset = Math.sin(z.walkCycle) * 0.11;
        scaleX = 1.08;
        scaleY = 0.92;
      } else if (z.type === 'spitter') {
        angleOffset = Math.sin(z.walkCycle * 1.35) * 0.16;
        scaleY = 1 + Math.sin(this.elapsedSeconds * 6.5 + z.pos.x) * 0.07;
      } else if (z.type === 'cinder') {
        angleOffset = Math.sin(z.walkCycle) * 0.1;
        scaleX = 1 + Math.abs(Math.sin(z.walkCycle)) * 0.05;
      } else if (z.type === 'bloater') {
        angleOffset = Math.sin(z.walkCycle) * 0.18;
        const closeSwell = dist(z.pos, this.player.pos) < 95 ? 0.07 : 0;
        const bloatPulse = Math.sin(this.elapsedSeconds * 4 + z.pos.x) * 0.05 + closeSwell;
        scaleX = 1 + bloatPulse;
        scaleY = 1 - bloatPulse * 0.7;
      } else {
        // Shambling asymmetric limp
        angleOffset = Math.sin(z.walkCycle) * 0.13 + Math.sin(z.walkCycle * 2) * 0.04;
        scaleX = 1 + Math.abs(Math.sin(z.walkCycle)) * 0.05;
      }
    } else {
      // Idle twitch / sway
      angleOffset =
        z.type === 'screamer'
          ? Math.sin(this.elapsedSeconds * 8 + z.pos.x) * 0.09
          : z.type === 'spitter'
            ? Math.sin(this.elapsedSeconds * 6 + z.pos.y) * 0.07
            : Math.sin(this.elapsedSeconds * 2 + z.pos.x * 0.1) * 0.04;
      const idleBreath = Math.sin(this.elapsedSeconds * 2.5 + z.pos.y) * 0.035;
      scaleX = 1 + idleBreath;
      scaleY = 1 - idleBreath * 0.5;
    }

    ctx.rotate(z.angle + angleOffset);
    ctx.translate(localOffsetX, 0);
    ctx.scale(scaleX, scaleY);

    // Speed streaks behind Feral burst & bow shockwave ahead of charging Juggernaut
    if (isFeralBurst) {
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.72)';
      ctx.lineWidth = 2;
      for (const sy of [-9, 0, 9]) {
        ctx.beginPath();
        ctx.moveTo(-z.radius - 2, sy);
        ctx.lineTo(-z.radius - 16 - (sy === 0 ? 6 : 0), sy);
        ctx.stroke();
      }
    } else if (isJuggCharge) {
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.78)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(4, 0, z.radius + 8, -0.85, 0.85);
      ctx.stroke();
    }

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.ellipse(-2, 4, z.radius + 3, z.radius, 0, 0, Math.PI * 2);
    ctx.fill();

    if (spr) {
      const targetH =
        z.type === 'juggernaut'
          ? 78
          : z.type === 'bloater'
            ? 54
            : z.type === 'cinder'
              ? 50
              : z.type === 'feral' || z.type === 'spitter'
                ? 46
                : 44;
      if (z.type === 'cinder') {
        const lowHpBonus = z.hp < z.maxHp * 0.5 ? 0.16 : 0;
        const pulse = 0.35 + lowHpBonus + 0.25 * Math.sin(this.elapsedSeconds * 7 + z.pos.x);
        ctx.fillStyle = `rgba(249, 115, 22, ${pulse.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(0, 0, z.radius + 7, 0, Math.PI * 2);
        ctx.fill();
      } else if (z.type === 'spitter') {
        const pulse = 0.18 + 0.14 * Math.sin(this.elapsedSeconds * 6 + z.pos.y);
        ctx.fillStyle = `rgba(163, 230, 53, ${pulse.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(2, 0, z.radius + 4, 0, Math.PI * 2);
        ctx.fill();
      } else if (isJuggCharge) {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.26)';
        ctx.beginPath();
        ctx.arc(0, 0, z.radius + 9, 0, Math.PI * 2);
        ctx.fill();
      }
      const drawW = targetH * (spr.width / Math.max(1, spr.height));
      ctx.drawImage(spr, -drawW * 0.44, -targetH * 0.5, drawW, targetH);
      if (z.type === 'stalker') {
        const eyePulse = 0.55 + 0.4 * Math.sin(this.elapsedSeconds * 8 + z.pos.x);
        ctx.fillStyle = `rgba(103, 232, 249, ${eyePulse.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(z.radius - 2, -2.5, 1.5, 0, Math.PI * 2);
        ctx.arc(z.radius - 2, 2.5, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      if (z.hurtFlashTimer > 0) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.beginPath();
        ctx.arc(0, 0, z.radius + 2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = z.hurtFlashTimer > 0 ? '#ffffff' : '#526052';
      ctx.beginPath();
      ctx.arc(0, 0, z.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // Reeling stagger indicator / Counter-Stagger & Parry-Stunned aura
    if (z.state === 'staggered') {
      const st = Math.min(1, z.stateTimer / Math.max(0.1, z.staggerMaxTimer));
      ctx.save();
      ctx.globalAlpha = z.visibleAlpha * (0.5 + 0.45 * st);
      if (z.parryStunned) {
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.4;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(z.pos.x, z.pos.y, z.radius + 8, this.elapsedSeconds * 6, this.elapsedSeconds * 6 + Math.PI * 1.7);
        ctx.stroke();
        ctx.setLineDash([]);
        for (let i = 0; i < 3; i++) {
          const a = this.elapsedSeconds * 7 + (i * Math.PI * 2) / 3;
          const sx = z.pos.x + Math.cos(a) * 10;
          const sy = z.pos.y - z.radius - 10 + Math.sin(a) * 3.5;
          ctx.fillStyle = i === 0 ? '#7dd3fc' : '#fde047';
          ctx.beginPath();
          ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (z.isCounterStaggered) {
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.arc(z.pos.x, z.pos.y, z.radius + 7, this.elapsedSeconds * 5, this.elapsedSeconds * 5 + Math.PI * 1.6);
        ctx.stroke();
      } else {
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(z.pos.x, z.pos.y - z.radius - 6, 7, 0.2, Math.PI - 0.2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Health bar above damaged zombie
    if (z.hp < z.maxHp) {
      const bw = z.type === 'juggernaut' ? 44 : 28;
      const bh = z.type === 'juggernaut' ? 5 : 4;
      ctx.save();
      ctx.globalAlpha = z.visibleAlpha;
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillRect(z.pos.x - bw * 0.5, z.pos.y - z.radius - 12, bw, bh);
      ctx.fillStyle = z.type === 'plague' ? '#fb7185' : z.type === 'juggernaut' ? '#dc2626' : '#ef4444';
      ctx.fillRect(z.pos.x - bw * 0.5, z.pos.y - z.radius - 12, bw * Math.max(0, z.hp / z.maxHp), bh);
      ctx.restore();
    }
  }

  private renderPrompt(ctx: CanvasRenderingContext2D, pr: InteractionPrompt): void {
    ctx.save();
    ctx.font = '700 11px Inter, sans-serif';
    ctx.textAlign = 'center';
    const w = Math.max(150, ctx.measureText(pr.label).width + 22);
    const h = pr.subLabel ? 34 : 22;
    const x = pr.pos.x - w * 0.5;
    const y = pr.pos.y - h;

    ctx.fillStyle = 'rgba(13, 19, 26, 0.9)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = pr.fastSearch ? '#f97316' : 'rgba(250, 204, 21, 0.65)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x, y, w, h);

    ctx.fillStyle = '#f8fafc';
    ctx.fillText(pr.label, pr.pos.x, y + 14);
    if (pr.subLabel) {
      ctx.font = '600 10px Inter, sans-serif';
      ctx.fillStyle = pr.fastSearch ? '#fb923c' : '#94a3b8';
      ctx.fillText(pr.subLabel, pr.pos.x, y + 27);
    }

    if (pr.progress !== undefined && pr.progress > 0) {
      ctx.strokeStyle = pr.fastSearch ? '#f97316' : '#facc15';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(
        pr.pos.x,
        pr.pos.y + 24,
        15,
        -Math.PI * 0.5,
        -Math.PI * 0.5 + pr.progress * Math.PI * 2,
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderExtractionZone(ctx: CanvasRenderingContext2D): void {
    const ez = this.world.extractionZone;
    const x = ez.pos.x;
    const y = ez.pos.y;
    const r = ez.radius;

    ctx.save();
    // Concrete helipad apron
    ctx.fillStyle = '#333942';
    ctx.fillRect(x - r - 18, y - r - 18, (r + 18) * 2, (r + 18) * 2);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 10]);
    ctx.strokeRect(x - r - 14, y - r - 14, (r + 14) * 2, (r + 14) * 2);
    ctx.setLineDash([]);

    // Inner landing circle & 'H' markings
    ctx.strokeStyle = ez.state === 'ready' || ez.state === 'extracted' ? '#34d399' : '#facc15';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.78, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(250, 204, 21, 0.78)';
    ctx.fillRect(x - 28, y - 34, 11, 68);
    ctx.fillRect(x + 17, y - 34, 11, 68);
    ctx.fillRect(x - 28, y - 6, 56, 12);

    // Center signal radio / flare crate
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 2;
    ctx.fillRect(x - 14, y - 14, 28, 28);
    ctx.strokeRect(x - 14, y - 14, 28, 28);
    ctx.fillStyle = ez.state === 'idle' ? '#10b981' : '#34d399';
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private renderExtractionOverlay(ctx: CanvasRenderingContext2D): void {
    const ez = this.world.extractionZone;
    const pulse = 0.5 + 0.5 * Math.sin(this.elapsedSeconds * 5);

    ctx.save();
    // Glowing perimeter ring visible in daylight & night
    ctx.strokeStyle =
      ez.state === 'holding'
        ? `rgba(56, 189, 248, ${(0.5 + pulse * 0.45).toFixed(2)})`
        : `rgba(16, 185, 129, ${(0.45 + pulse * 0.5).toFixed(2)})`;
    ctx.lineWidth = ez.state === 'ready' ? 3.5 : 2.2;
    ctx.beginPath();
    ctx.arc(ez.pos.x, ez.pos.y, ez.radius + (ez.state === 'ready' ? pulse * 8 : 0), 0, Math.PI * 2);
    ctx.stroke();

    // Above-darkness status pill above helipad
    const label =
      ez.state === 'holding'
        ? `EVAC INBOUND: ${Math.ceil(ez.holdTimer)}s`
        : ez.state === 'ready'
          ? 'EVAC READY — STEP ON PAD!'
          : ez.state === 'extracted'
            ? 'EXTRACTED'
            : 'SOUTHPORT EVAC HELIPAD';

    ctx.font = '800 11px Inter, sans-serif';
    ctx.textAlign = 'center';
    const bw = Math.max(150, ctx.measureText(label).width + 18);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.fillRect(ez.pos.x - bw * 0.5, ez.pos.y - ez.radius - 26, bw, 20);
    ctx.strokeStyle = ez.state === 'holding' ? '#38bdf8' : '#10b981';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(ez.pos.x - bw * 0.5, ez.pos.y - ez.radius - 26, bw, 20);
    ctx.fillStyle = ez.state === 'holding' ? '#7dd3fc' : '#6ee7b7';
    ctx.fillText(label, ez.pos.x, ez.pos.y - ez.radius - 12);
    ctx.restore();
  }

  private renderBaseStructures(ctx: CanvasRenderingContext2D): void {
    const fobs = [
      { x: 2535, y: 1200, w: 125 },
      { x: 1320, y: 2580, w: 85 },
    ];
    ctx.save();
    for (const fob of fobs) {
      ctx.fillStyle = '#78684e';
      ctx.fillRect(fob.x, fob.y, fob.w, 8);
      ctx.strokeStyle = '#292218';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(fob.x, fob.y, fob.w, 8);
    }
    ctx.restore();
  }

  private renderNPC(ctx: CanvasRenderingContext2D, npc: NPCSurvivor): void {
    ctx.save();
    ctx.globalAlpha = npc.visibleAlpha;
    ctx.translate(npc.pos.x, npc.pos.y);

    const speed = Math.hypot(npc.vel.x, npc.vel.y);
    if (speed > 14) {
      ctx.save();
      ctx.rotate(npc.angle);
      this.renderSteppingFeet(ctx, npc.walkCycle, 5.5, 5.8, '#1e242b');
      ctx.restore();
    }

    ctx.rotate(npc.angle);

    const ringCol =
      isNpcHostile(npc)
        ? '#ef4444'
        : npc.faction === 'military'
          ? '#38bdf8'
          : npc.faction === 'community'
            ? '#34d399'
            : '#facc15';
    ctx.strokeStyle = ringCol;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, npc.radius + 3, 0, Math.PI * 2);
    ctx.stroke();

    const npcSprKey = getCharacterSpriteKey(npc.id, isNpcHostile(npc));
    const spr = this.assets.getSprite(npcSprKey) ?? this.assets.getSprite('survivor_melee');
    if (spr) {
      const targetH = 42;
      const drawW = targetH * (spr.width / Math.max(1, spr.height));
      ctx.drawImage(spr, -drawW * 0.42, -targetH * 0.5, drawW, targetH);
    } else {
      ctx.fillStyle = ringCol;
      ctx.beginPath();
      ctx.arc(0, 0, npc.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    const npcBarrelTip = this.renderHeldWeapon(ctx, {
      isRanged: npc.usingFirearm ?? npc.isRanged,
      gunId: getActiveFirearm(npc).id,
      meleeId: npc.meleeWeapon.id,
    });

    if (npc.hurtFlashTimer > 0) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.5)';
      ctx.beginPath();
      ctx.arc(0, 0, npc.radius + 2, 0, Math.PI * 2);
      ctx.fill();
    }

    if (npc.muzzleFlashTimer > 0) {
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(npcBarrelTip.x + 1, npcBarrelTip.y, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private renderHeldWeapon(
    ctx: CanvasRenderingContext2D,
    opts: {
      isRanged: boolean;
      gunId?: string;
      meleeId?: string;
      recoilTimer?: number;
      parryTimer?: number;
      parryDuration?: number;
      pendingMelee?: Survivor['pendingMelee'];
      swingAnimTimer?: number;
      swingAnimDuration?: number;
      lastSwingDir?: number;
    },
  ): { x: number; y: number } {
    if (opts.isRanged && opts.gunId) {
      const wKey = getWeaponSpriteKey(opts.gunId);
      const wSpr = wKey ? this.assets.getSprite(wKey) : null;
      const isLongGun =
        opts.gunId === 'pump_shotgun' ||
        opts.gunId === 'carbine_22' ||
        opts.gunId === 'service_rifle' ||
        opts.gunId === 'hunting_rifle';
      const isSmg = opts.gunId === 'smg_9mm' || opts.gunId === 'suppressed_smg';
      const targetW =
        opts.gunId === 'hunting_rifle'
          ? 34
          : isLongGun
            ? 31
            : opts.gunId === 'suppressed_smg'
              ? 28
              : isSmg
                ? 25
                : opts.gunId === 'suppressed_22'
                  ? 22
                  : opts.gunId === 'revolver_357'
                    ? 20
                    : 17;
      const kick = opts.recoilTimer && opts.recoilTimer > 0 ? -(opts.recoilTimer / 0.14) * 3.5 : 0;
      const baseX = isLongGun ? 7 : isSmg ? 9 : 13;
      const anchorX = baseX + kick;
      const anchorY = 4;

      if (wSpr) {
        const aspect = wSpr.height / Math.max(1, wSpr.width);
        const drawH = Math.max(7, targetW * aspect);
        ctx.save();
        ctx.translate(anchorX, anchorY);
        ctx.drawImage(wSpr, -2, -drawH * 0.5, targetW, drawH);
        ctx.restore();
      } else {
        ctx.save();
        ctx.fillStyle = '#64748b';
        ctx.fillRect(anchorX, anchorY - 2, targetW * 0.8, 4);
        ctx.restore();
      }
      return { x: anchorX + targetW - 2, y: anchorY };
    }

    if (!opts.isRanged && opts.meleeId) {
      const wKey = getWeaponSpriteKey(opts.meleeId);
      const wSpr = wKey ? this.assets.getSprite(wKey) : null;
      const targetLen =
        opts.meleeId === 'tactical_knife'
          ? 18
          : opts.meleeId === 'katana'
            ? 34
            : opts.meleeId === 'fire_axe' || opts.meleeId === 'baseball_bat'
              ? 29
              : 26;

      let heldAngle = 0.58;
      let handX = 8;
      let handY = 10;

      if (opts.parryTimer && opts.parryTimer > 0) {
        heldAngle = -0.95;
        handX = 11;
        handY = 6;
      } else if (opts.pendingMelee) {
        const wt = 1 - opts.pendingMelee.timer / Math.max(0.04, opts.pendingMelee.maxTimer);
        heldAngle = 0.58 - 0.9 * wt;
      } else if (opts.swingAnimTimer && opts.swingAnimTimer > 0) {
        const st = 1 - opts.swingAnimTimer / Math.max(0.05, opts.swingAnimDuration ?? 0.25);
        const dir = (opts.lastSwingDir ?? 1) === 0 ? 1 : (opts.lastSwingDir ?? 1);
        heldAngle = st < 0.55 ? -0.35 + (st / 0.55) * 1.45 * dir : 0.58;
        handX = 10;
      }

      if (wSpr) {
        const aspect = wSpr.height / Math.max(1, wSpr.width);
        const drawH = Math.max(8, targetLen * aspect);
        ctx.save();
        ctx.translate(handX, handY);
        ctx.rotate(heldAngle);
        ctx.drawImage(wSpr, -targetLen * 0.14, -drawH * 0.5, targetLen, drawH);
        ctx.restore();
      }
    }
    return { x: 24, y: 1 };
  }

  private renderNPCOverlay(ctx: CanvasRenderingContext2D, npc: NPCSurvivor): void {
    ctx.save();
    ctx.globalAlpha = npc.visibleAlpha;

    if (npc.hp < npc.maxHp || isNpcHostile(npc)) {
      const bw = 30;
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillRect(npc.pos.x - bw * 0.5, npc.pos.y - npc.radius - 13, bw, 4);
      ctx.fillStyle = isNpcHostile(npc) ? '#ef4444' : '#34d399';
      ctx.fillRect(
        npc.pos.x - bw * 0.5,
        npc.pos.y - npc.radius - 13,
        bw * Math.max(0, npc.hp / npc.maxHp),
        4,
      );
    }

    if (npc.faction === 'community' && npc.plagueInfection > 0) {
      const bw = 30;
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillRect(npc.pos.x - bw * 0.5, npc.pos.y - npc.radius - 8, bw, 3);
      ctx.fillStyle = '#e11d48';
      ctx.fillRect(
        npc.pos.x - bw * 0.5,
        npc.pos.y - npc.radius - 8,
        bw * Math.min(1, Math.max(0, npc.plagueInfection / 100)),
        3,
      );
    }

    if ((npc.bandageTimer ?? 0) > 0 && (npc.bandageDuration ?? 0) > 0) {
      const bw = 32;
      const pct = Math.min(1, Math.max(0, 1 - (npc.bandageTimer ?? 0) / (npc.bandageDuration ?? 1)));
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillRect(npc.pos.x - bw * 0.5, npc.pos.y - npc.radius - 18, bw, 3);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(npc.pos.x - bw * 0.5, npc.pos.y - npc.radius - 18, bw * pct, 3);
    }

    const q = this.survivors.getQuestForNpc(npc);
    let badgeText = '';
    let badgeCol = '#e2e8f0';
    if (isNpcHostile(npc)) {
      badgeText = 'HOSTILE';
      badgeCol = '#fca5a5';
    } else if (npc.faction === 'community') {
      badgeText = npc.followingPlayer ? `${npc.name.split(' ')[0]} ★` : `${npc.name.split(' ')[0]}`;
      badgeCol = '#6ee7b7';
    } else if (q?.state === 'ready' || (q?.state === 'completed' && !npc.recruited)) {
      badgeText = '? RECRUIT';
      badgeCol = '#fde047';
    } else if (q?.state === 'available') {
      badgeText = '! QUEST';
      badgeCol = '#facc15';
    } else if (q?.state === 'active') {
      badgeText = `${q.progress}/${q.targetCount}`;
      badgeCol = '#7dd3fc';
    } else {
      badgeText = npc.faction === 'military' ? 'MILITARY' : 'SURVIVOR';
      badgeCol = npc.faction === 'military' ? '#7dd3fc' : '#cbd5e1';
    }

    ctx.font = '800 10px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(10, 15, 22, 0.8)';
    const tw = Math.max(46, ctx.measureText(badgeText).width + 10);
    ctx.fillRect(npc.pos.x - tw * 0.5, npc.pos.y - npc.radius - 30, tw, 14);
    ctx.fillStyle = badgeCol;
    ctx.fillText(badgeText, npc.pos.x, npc.pos.y - npc.radius - 20);

    if (npc.calloutText) {
      ctx.font = '700 10px Inter, sans-serif';
      ctx.fillStyle = '#fef08a';
      ctx.fillText(npc.calloutText, npc.pos.x, npc.pos.y - npc.radius - 36);
    }

    ctx.restore();
  }
}
