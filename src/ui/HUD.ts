import {
  ARMOR_TYPES,
  CONSUMABLE_META,
  MELEE_WEAPONS,
  RANGED_WEAPONS,
  THROWABLE_META,
} from '../data/catalog';
import { CHARACTER_ROSTER, getCharacterById } from '../data/characters';
import { getCharacterSpriteKey, getSpriteUrl, getWeaponSpriteKey } from '../engine/AssetLoader';
import type { ActiveInputMode } from '../engine/Input';
import type { FogOfWar } from '../systems/FogOfWar';
import type { ControlMode, SaveSummary, UserSettings } from '../systems/SaveSystem';
import type {
  Building,
  CommunityState,
  FirearmSlot,
  NPCSurvivor,
  PlagueHeart,
  Survivor,
  Zombie,
} from '../types/game';
import type { WorldData } from '../world/TileMap';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface HUDActions {
  onNewGame: (characterId: string) => void;
  onLoadGame: () => void;
  onRestartGame: () => void;
  onContinueAfterVictory: () => void;
  onReturnToTitle: () => void;
  onToggleMute: () => void;
  onToggleMusicMute: () => void;
  onChangeControlMode: (mode: ControlMode) => void;
  onDeleteSave: () => void;
  onOpenMenu: () => void;
  onOpenMap: () => void;
  onUseHealSlot: () => void;
  onUseStaminaSlot: () => void;
  onSelectThrowableSlot: () => void;
  onSelectFirearmSlot: (slot: FirearmSlot) => void;
}

export class HUD {
  private root: HTMLElement;
  private actions: HUDActions;

  private titleOverlay!: HTMLElement;
  private gameOverOverlay!: HTMLElement;
  private victoryBanner!: HTMLElement;
  private hudLayer!: HTMLElement;
  private minimapCanvas!: HTMLCanvasElement;
  private minimapCtx!: CanvasRenderingContext2D;

  // Cached DOM refs for fast updates
  private survivorNameEl!: HTMLElement;
  private evacEl!: HTMLElement;
  private towersEl!: HTMLElement;
  private squadEl!: HTMLElement;
  private timeEl!: HTMLElement;
  private killsEl!: HTMLElement;
  private mobilePhaseEl!: HTMLElement;
  private sectorBanner!: HTMLElement;
  private sectorBannerTimer = 0;
  private autosavePill!: HTMLElement;
  private autosaveTimer = 0;
  private hpFill!: HTMLElement;
  private hpText!: HTMLElement;
  private armorWrap!: HTMLElement;
  private armorLabelEl!: HTMLElement;
  private armorFill!: HTMLElement;
  private armorText!: HTMLElement;
  private stamFill!: HTMLElement;
  private fatigueShade!: HTMLElement;
  private stamText!: HTMLElement;
  private plagueWrap!: HTMLElement;
  private plagueFill!: HTMLElement;
  private plagueText!: HTMLElement;
  private noiseFill!: HTMLElement;
  private stealthPill!: HTMLElement;
  private flashPill!: HTMLElement;
  private locationBadge!: HTMLElement;
  private eqPrimaryBtn!: HTMLButtonElement;
  private eqSidearmBtn!: HTMLButtonElement;
  private eqMeleeEl!: HTMLElement;
  private eqThrowBtn!: HTMLButtonElement;
  private eqHealBtn!: HTMLButtonElement;
  private eqStamBtn!: HTMLButtonElement;
  private reloadBanner!: HTMLElement;
  private comboMeter!: HTMLElement;
  private controlsMiniEl!: HTMLElement;
  private lastControlsMode: ActiveInputMode = 'desktop';
  private menuHomeView!: HTMLElement;
  private menuSettingsView!: HTMLElement;
  private menuCharSelectView!: HTMLElement;
  private titleCardEl!: HTMLElement;
  private charGridEl!: HTMLElement;
  private deployCharBtn!: HTMLButtonElement;
  private selectedCharId = CHARACTER_ROSTER[0].id;
  private loadGameBtn!: HTMLButtonElement;
  private newGameBtn!: HTMLButtonElement;
  private menuMuteBtn!: HTMLButtonElement;
  private menuMusicBtn!: HTMLButtonElement;
  private menuDelSaveBtn!: HTMLButtonElement;
  private menuSaveStatusEl!: HTMLElement;
  private menuInstallWrap!: HTMLElement;
  private menuInstallBtn!: HTMLButtonElement;
  private menuIosHint!: HTMLElement;
  private hasSavedRun = false;
  private newGameConfirmArmed = false;
  private newGameConfirmTimer: number | null = null;
  private delSaveConfirmArmed = false;
  private delSaveConfirmTimer: number | null = null;
  private deferredInstallPrompt: BeforeInstallPromptEvent | null = null;

  constructor(root: HTMLElement, actions: HUDActions) {
    this.root = root;
    this.actions = actions;
    this.buildDOM();
  }

  private buildDOM(): void {
    const container = document.createElement('div');
    container.className = 'hud-container';
    container.style.cssText = 'position: fixed; inset: 0; pointer-events: none;';
    container.innerHTML = `
      <div id="hud-layer" class="hud-layer hidden">
        <div class="hud-top-left panel">
          <div class="community-header">
            <span class="badge-title">ESCAPE ROUTE</span>
            <span id="hud-time" class="time-pill">DAY 1 • DAY</span>
          </div>
          <div class="sub-metrics compact-top">
            <span id="hud-evac" class="tower-pill">Evac: 519m SE</span>
            <span id="hud-towers" class="tower-pill">Towers: 0/6</span>
            <span id="hud-squad" class="kill-pill">Squad: 1</span>
            <span id="hud-kills" class="kill-pill">Zeds: 0</span>
          </div>
        </div>

        <div class="hud-top-center">
          <div id="hud-location" class="location-pill">Deadfall Valley</div>
          <div id="autosave-pill" class="autosave-pill hidden">Saved</div>
          <div id="sector-banner" class="sector-banner panel hidden"></div>
        </div>

        <div class="hud-top-right">
          <div class="minimap-frame panel">
            <canvas id="minimap-canvas" width="160" height="120"></canvas>
            <div class="minimap-legend">
              <span><i style="background:#10b981"></i>Evac</span>
              <span><i style="background:#34d399"></i>Ally</span>
              <span><i style="background:#f59e0b"></i>Tower</span>
              <span><i style="background:#ef4444"></i>Threat</span>
            </div>
          </div>
          <div class="top-right-btns">
            <button id="btn-map" class="hud-btn" type="button">Map<span class="key-hint"> [M]</span></button>
            <button id="btn-menu" class="hud-btn" type="button">Menu<span class="key-hint"> [Tab]</span></button>
          </div>
        </div>

        <div class="hud-bottom-left panel">
          <div class="mobile-phase-row">
            <span id="mobile-phase-pill" class="time-pill">D1 • DAY</span>
          </div>
          <div class="survivor-row">
            <strong id="survivor-name">Marcus Vance</strong>
            <div class="status-pills">
              <span id="pill-stealth" class="status-pill">STAND</span>
              <span id="pill-flash" class="status-pill active">LIGHT ON</span>
            </div>
          </div>
          <div class="bar-group">
            <div class="bar-label"><span>HEALTH</span><span id="hp-text">100 / 100</span></div>
            <div class="bar-track"><div id="hp-fill" class="bar-fill hp"></div></div>
          </div>
          <div id="armor-wrap" class="bar-group hidden">
            <div class="bar-label"><span id="armor-label" class="armor-lbl">ARMOR</span><span id="armor-text">0 / 0</span></div>
            <div class="bar-track"><div id="armor-fill" class="bar-fill armor"></div></div>
          </div>
          <div class="bar-group">
            <div class="bar-label"><span>STAMINA</span><span id="stam-text">100</span></div>
            <div class="bar-track">
              <div id="stam-fill" class="bar-fill stam"></div>
              <div id="fatigue-shade" class="fatigue-shade"></div>
            </div>
          </div>
          <div id="plague-wrap" class="bar-group hidden">
            <div class="bar-label"><span class="plague-lbl">BLOOD PLAGUE</span><span id="plague-text">0%</span></div>
            <div class="bar-track"><div id="plague-fill" class="bar-fill plague"></div></div>
          </div>
          <div class="bar-group noise-group">
            <div class="bar-label"><span>NOISE</span><span></span></div>
            <div class="bar-track thin"><div id="noise-fill" class="bar-fill noise"></div></div>
          </div>
        </div>

        <div class="hud-bottom-center">
          <div id="reload-banner" class="reload-banner hidden">RELOADING...</div>
          <div id="combo-meter" class="combo-meter panel hidden">
            <span class="cpip" data-step="1">1</span>
            <span class="cpip" data-step="2">2</span>
            <span class="cpip" data-step="3">3</span>
            <span class="cfin" data-step="4">FINISHER</span>
          </div>
          <div class="equip-bar panel" role="toolbar" aria-label="Equipment Bar">
            <button id="eq-primary" class="eq-slot eq-gun" type="button"></button>
            <button id="eq-sidearm" class="eq-slot eq-gun" type="button"></button>
            <div id="eq-melee" class="eq-slot eq-melee"></div>
            <button id="eq-throwable" class="eq-slot eq-item" type="button"></button>
            <button id="eq-heal" class="eq-slot eq-item eq-heal" type="button"></button>
            <button id="eq-stamina" class="eq-slot eq-item eq-stam" type="button"></button>
          </div>
        </div>

        <div class="hud-bottom-right">
          <div class="controls-mini panel">
            <span><b>WASD</b> Move</span>
            <span><b>Shift</b> Sprint / Fast Search</span>
            <span><b>Space</b> Dodge</span>
            <span><b>C</b> Crouch</span>
            <span><b>LMB</b> Combo/Finish</span>
            <span><b>V</b> Parry</span>
            <span><b>RMB+LMB</b> Aim/Shoot</span>
            <span><b>F</b> Finisher</span>
            <span><b>E</b> Loot/Tower</span>
            <span><b>Q</b> Throw</span>
            <span><b>T</b> Light</span>
            <span><b>M</b> Map</span>
          </div>
        </div>
      </div>

      <div id="victory-banner" class="victory-banner panel hidden">
        <div class="vic-title">ESCAPED DEADFALL VALLEY!</div>
        <p id="victory-stats">Your squad reached Southport Evac Helipad and escaped alive.</p>
        <div class="vic-actions">
          <button id="btn-vic-restart" class="btn-primary" type="button">Play Again</button>
          <button id="btn-vic-continue" class="btn-secondary" type="button">Keep Exploring</button>
        </div>
      </div>

      <div id="title-overlay" class="modal-backdrop">
        <div class="title-card panel">
          <div id="menu-home-view">
            <div class="eyebrow">TACTICAL ZOMBIE EXTRACTION • STEALTH & SURVIVAL</div>
            <h1>DEADFALL <span class="title-accent">VALLEY</span></h1>
            <div class="menu-pill-row">
              <span>NW → SE Escape</span>
              <span>Stealth & Parry</span>
              <span>Fog of War</span>
              <span>Squad Permadeath</span>
            </div>
            <p class="subtitle compact">
              Start at Northgate Safehouse in the NW, scavenge scarce gear stealthily, rally survivors, and reach the SE Southport Evac Helipad.
            </p>
            <div class="menu-btn-stack">
              <button id="btn-load-game" class="menu-btn secondary" type="button" disabled>
                <strong>LOAD GAME</strong>
                <small id="load-game-sub">No saved run available</small>
              </button>
              <button id="btn-new-game" class="menu-btn primary" type="button">
                <strong>NEW GAME</strong>
                <small id="new-game-sub">Start a fresh run in Deadfall Valley</small>
              </button>
              <button id="btn-menu-settings" class="menu-btn secondary" type="button">
                <strong>SETTINGS</strong>
                <small>Audio, Controls Mode & Save Data</small>
              </button>
            </div>
            <div id="menu-install-wrap" class="menu-install-wrap hidden">
              <button id="btn-install-app" class="hud-btn upgrade-ready hidden" type="button">Install App</button>
              <div id="ios-install-hint" class="ios-install-hint hidden">
                iOS: Tap <strong>Share</strong> → <strong>Add to Home Screen</strong> to install
              </div>
            </div>
          </div>

          <div id="menu-settings-view" class="hidden">
            <div class="menu-sub-header">
              <button id="btn-settings-back" class="hud-btn" type="button">← Back</button>
              <span class="eyebrow">SETTINGS & CONTROLS</span>
            </div>
            <div class="inv-section">
              <div class="inv-row">
                <div>
                  <strong>Sound Effects</strong>
                  <small>Web Audio gunfire, melee, search & alert cues</small>
                </div>
                <div style="display:flex;gap:6px;">
                  <button id="btn-menu-mute" class="hud-btn" type="button">SFX: ON</button>
                  <button id="btn-menu-music" class="hud-btn" type="button">Music: ON</button>
                </div>
              </div>
              <div class="inv-row">
                <div>
                  <strong>Controls Mode</strong>
                  <small>Auto-detect device or force touch/keyboard</small>
                </div>
                <div class="seg-group" id="menu-ctrl-seg">
                  <button class="seg-btn active" data-ctrl-mode="auto" type="button">Auto</button>
                  <button class="seg-btn" data-ctrl-mode="touch" type="button">Touch</button>
                  <button class="seg-btn" data-ctrl-mode="desktop" type="button">Keys</button>
                </div>
              </div>
              <div class="inv-row">
                <div>
                  <strong>Saved Run Data</strong>
                  <small id="menu-save-status">No active save found</small>
                </div>
                <button id="btn-menu-delsave" class="hud-btn danger" type="button" disabled>Delete Save</button>
              </div>
            </div>
            <div class="controls-grid desktop-only compact-grid">
              <div><strong>WASD / Shift</strong><span>Move & Sprint</span></div>
              <div><strong>LMB / V / F</strong><span>3-Hit Finisher / Parry / Exec</span></div>
              <div><strong>RMB + LMB / R</strong><span>Aim Firearm / Reload</span></div>
              <div><strong>Space / C / T</strong><span>Dodge / Crouch / Flashlight</span></div>
              <div><strong>E / Q / X</strong><span>Loot & Talk / Throw / Swap Gun</span></div>
              <div><strong>M / Tab / 1-2</strong><span>Map / Squad / Heal & Stamina</span></div>
            </div>
            <div class="controls-grid gamepad-only compact-grid">
              <div><strong>Left Stick / L3</strong><span>Move & Sprint Toggle</span></div>
              <div><strong>Right Stick / LT + RT</strong><span>Aim & Shoot Firearm</span></div>
              <div><strong>X / LB / B</strong><span>3-Hit Combo / Parry / Dodge Roll</span></div>
              <div><strong>Y / A / RB</strong><span>Finish & Reload / Loot & Talk / Throw</span></div>
              <div><strong>D-Pad</strong><span>Heal / Snacks / Switch Gun / Light</span></div>
              <div><strong>Start / View / R3</strong><span>Pause Menu / Map / Crouch</span></div>
            </div>
            <div class="controls-grid touch-only compact-grid">
              <div><strong>Left Stick + Outer Ring</strong><span>Move & Auto-Sprint</span></div>
              <div><strong>HIT / PARRY / DODGE</strong><span>3-Hit Finisher, Deflect & Roll</span></div>
              <div><strong>Right AIM Stick</strong><span>Drag to Aim • FIRE Above Move Stick</span></div>
              <div><strong>CROUCH / LIGHT / RLD / THROW</strong><span>Stealth, Vision, Reload & Throw</span></div>
              <div><strong>CLIMB / LOOT / TALK / EXEC</strong><span>Contextual Action Button</span></div>
              <div><strong>Equip Bar</strong><span>Tap Gun / Arm Throw / Tap Heal</span></div>
            </div>
          </div>

          <div id="menu-charselect-view" class="hidden">
            <div class="menu-sub-header">
              <button id="btn-charselect-back" class="hud-btn" type="button">← Back</button>
              <span class="eyebrow">SELECT STARTING SURVIVOR (1 OF 8)</span>
            </div>
            <p class="subtitle compact" style="margin-bottom:10px;">
              The other 7 survivors roam or hold out across Deadfall Valley—complete their errands to recruit them!
            </p>
            <div id="char-grid" class="char-grid"></div>
            <div class="char-deploy-bar">
              <button id="btn-deploy-char" class="menu-btn primary" type="button">
                <strong>DEPLOY AS MARCUS VANCE</strong>
                <small>Begin NW → SE Escape Run</small>
              </button>
            </div>
          </div>
        </div>
      </div>

      <div id="gameover-overlay" class="modal-backdrop hidden">
        <div class="title-card panel danger">
          <div class="eyebrow">SURVIVOR LOST</div>
          <h1>PERMADEATH</h1>
          <p id="gameover-stats" class="subtitle">Marcus Vance fell in Deadfall Valley.</p>
          <div class="gameover-actions">
            <button id="btn-restart" class="btn-primary large" type="button">NEW GAME</button>
            <button id="btn-gameover-menu" class="btn-secondary" type="button">MAIN MENU</button>
          </div>
        </div>
      </div>
    `;
    this.root.appendChild(container);

    this.hudLayer = container.querySelector('#hud-layer')!;
    this.titleOverlay = this.root.querySelector('#title-overlay')!;
    this.gameOverOverlay = this.root.querySelector('#gameover-overlay')!;
    this.victoryBanner = this.root.querySelector('#victory-banner')!;
    this.minimapCanvas = this.root.querySelector('#minimap-canvas')!;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;

    this.survivorNameEl = this.root.querySelector('#survivor-name')!;
    this.evacEl = this.root.querySelector('#hud-evac')!;
    this.towersEl = this.root.querySelector('#hud-towers')!;
    this.squadEl = this.root.querySelector('#hud-squad')!;
    this.timeEl = this.root.querySelector('#hud-time')!;
    this.killsEl = this.root.querySelector('#hud-kills')!;
    this.mobilePhaseEl = this.root.querySelector('#mobile-phase-pill')!;
    this.sectorBanner = this.root.querySelector('#sector-banner')!;
    this.autosavePill = this.root.querySelector('#autosave-pill')!;
    this.hpFill = this.root.querySelector('#hp-fill')!;
    this.hpText = this.root.querySelector('#hp-text')!;
    this.armorWrap = this.root.querySelector('#armor-wrap')!;
    this.armorLabelEl = this.root.querySelector('#armor-label')!;
    this.armorFill = this.root.querySelector('#armor-fill')!;
    this.armorText = this.root.querySelector('#armor-text')!;
    this.stamFill = this.root.querySelector('#stam-fill')!;
    this.fatigueShade = this.root.querySelector('#fatigue-shade')!;
    this.stamText = this.root.querySelector('#stam-text')!;
    this.plagueWrap = this.root.querySelector('#plague-wrap')!;
    this.plagueFill = this.root.querySelector('#plague-fill')!;
    this.plagueText = this.root.querySelector('#plague-text')!;
    this.noiseFill = this.root.querySelector('#noise-fill')!;
    this.stealthPill = this.root.querySelector('#pill-stealth')!;
    this.flashPill = this.root.querySelector('#pill-flash')!;
    this.locationBadge = this.root.querySelector('#hud-location')!;
    this.eqPrimaryBtn = this.root.querySelector('#eq-primary')!;
    this.eqSidearmBtn = this.root.querySelector('#eq-sidearm')!;
    this.eqMeleeEl = this.root.querySelector('#eq-melee')!;
    this.eqThrowBtn = this.root.querySelector('#eq-throwable')!;
    this.eqHealBtn = this.root.querySelector('#eq-heal')!;
    this.eqStamBtn = this.root.querySelector('#eq-stamina')!;
    this.reloadBanner = this.root.querySelector('#reload-banner')!;
    this.comboMeter = this.root.querySelector('#combo-meter')!;
    this.controlsMiniEl = this.root.querySelector('.controls-mini')!;
    this.menuHomeView = this.root.querySelector('#menu-home-view')!;
    this.menuSettingsView = this.root.querySelector('#menu-settings-view')!;
    this.menuCharSelectView = this.root.querySelector('#menu-charselect-view')!;
    this.titleCardEl = this.titleOverlay.querySelector('.title-card')!;
    this.charGridEl = this.root.querySelector('#char-grid')!;
    this.deployCharBtn = this.root.querySelector('#btn-deploy-char')!;
    this.loadGameBtn = this.root.querySelector('#btn-load-game')!;
    this.newGameBtn = this.root.querySelector('#btn-new-game')!;
    this.menuMuteBtn = this.root.querySelector('#btn-menu-mute')!;
    this.menuMusicBtn = this.root.querySelector('#btn-menu-music')!;
    this.menuDelSaveBtn = this.root.querySelector('#btn-menu-delsave')!;
    this.menuSaveStatusEl = this.root.querySelector('#menu-save-status')!;
    this.menuInstallWrap = this.root.querySelector('#menu-install-wrap')!;
    this.menuInstallBtn = this.root.querySelector('#btn-install-app')!;
    this.menuIosHint = this.root.querySelector('#ios-install-hint')!;

    this.bindFastTap(this.eqPrimaryBtn, () => this.actions.onSelectFirearmSlot('primary'));
    this.bindFastTap(this.eqSidearmBtn, () => this.actions.onSelectFirearmSlot('sidearm'));
    this.bindFastTap(this.eqThrowBtn, () => this.actions.onSelectThrowableSlot());
    this.bindFastTap(this.eqHealBtn, () => this.actions.onUseHealSlot());
    this.bindFastTap(this.eqStamBtn, () => this.actions.onUseStaminaSlot());

    this.loadGameBtn.addEventListener('click', () => {
      this.resetMenuConfirms();
      this.actions.onLoadGame();
    });

    this.newGameBtn.addEventListener('click', () => {
      if (this.hasSavedRun && !this.newGameConfirmArmed) {
        this.newGameConfirmArmed = true;
        this.newGameBtn.classList.add('danger-confirm');
        const sub = this.newGameBtn.querySelector('#new-game-sub');
        if (sub) sub.textContent = 'Overwrite existing save? Tap again to start fresh';
        if (this.newGameConfirmTimer !== null) window.clearTimeout(this.newGameConfirmTimer);
        this.newGameConfirmTimer = window.setTimeout(() => {
          this.resetMenuConfirms();
        }, 3000);
        return;
      }
      this.resetMenuConfirms();
      this.openCharacterSelect();
    });

    this.root.querySelector('#btn-charselect-back')!.addEventListener('click', () => {
      this.menuCharSelectView.classList.add('hidden');
      this.titleCardEl.classList.remove('wide-charselect');
      this.menuHomeView.classList.remove('hidden');
    });

    this.deployCharBtn.addEventListener('click', () => {
      this.resetMenuConfirms();
      this.actions.onNewGame(this.selectedCharId);
    });

    this.renderCharacterSelect();

    this.root.querySelector('#btn-menu-settings')!.addEventListener('click', () => {
      this.resetMenuConfirms();
      this.menuHomeView.classList.add('hidden');
      this.menuSettingsView.classList.remove('hidden');
    });

    this.root.querySelector('#btn-settings-back')!.addEventListener('click', () => {
      this.resetMenuConfirms();
      this.menuSettingsView.classList.add('hidden');
      this.menuHomeView.classList.remove('hidden');
    });

    this.menuMuteBtn.addEventListener('click', () => this.actions.onToggleMute());
    this.menuMusicBtn.addEventListener('click', () => this.actions.onToggleMusicMute());

    this.root.querySelectorAll('#menu-ctrl-seg [data-ctrl-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = (btn as HTMLElement).dataset.ctrlMode as ControlMode;
        if (mode) this.actions.onChangeControlMode(mode);
      });
    });

    this.menuDelSaveBtn.addEventListener('click', () => {
      if (!this.hasSavedRun) return;
      if (!this.delSaveConfirmArmed) {
        this.delSaveConfirmArmed = true;
        this.menuDelSaveBtn.textContent = 'Confirm?';
        if (this.delSaveConfirmTimer !== null) window.clearTimeout(this.delSaveConfirmTimer);
        this.delSaveConfirmTimer = window.setTimeout(() => {
          this.delSaveConfirmArmed = false;
          this.menuDelSaveBtn.textContent = 'Delete Save';
        }, 3000);
        return;
      }
      this.resetMenuConfirms();
      this.actions.onDeleteSave();
    });

    this.root.querySelector('#btn-restart')!.addEventListener('click', () => this.actions.onRestartGame());
    this.root
      .querySelector('#btn-gameover-menu')!
      .addEventListener('click', () => this.actions.onReturnToTitle());
    this.root
      .querySelector('#btn-vic-continue')!
      .addEventListener('click', () => this.actions.onContinueAfterVictory());
    this.root
      .querySelector('#btn-vic-restart')!
      .addEventListener('click', () => this.actions.onRestartGame());
    this.root
      .querySelector('#btn-menu')!
      .addEventListener('click', () => this.actions.onOpenMenu());
    this.root
      .querySelector('#btn-map')!
      .addEventListener('click', () => this.actions.onOpenMap());
    this.root
      .querySelector('.minimap-frame')!
      .addEventListener('click', () => this.actions.onOpenMap());

    this.setupInstallPrompt();
  }

  private bindFastTap(btn: HTMLElement, onTap: () => void): void {
    btn.addEventListener('pointerdown', (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onTap();
    });
  }

  private setupInstallPrompt(): void {
    const isIos =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true;

    if (isIos && !isStandalone) {
      this.menuInstallWrap.classList.remove('hidden');
      this.menuIosHint.classList.remove('hidden');
    }

    window.addEventListener('beforeinstallprompt', (e: Event) => {
      e.preventDefault();
      this.deferredInstallPrompt = e as BeforeInstallPromptEvent;
      this.menuInstallWrap.classList.remove('hidden');
      this.menuInstallBtn.classList.remove('hidden');
    });

    window.addEventListener('appinstalled', () => {
      this.deferredInstallPrompt = null;
      this.menuInstallBtn.classList.add('hidden');
      this.menuIosHint.classList.add('hidden');
      this.menuInstallWrap.classList.add('hidden');
    });

    this.menuInstallBtn.addEventListener('click', async () => {
      if (!this.deferredInstallPrompt) return;
      await this.deferredInstallPrompt.prompt();
      await this.deferredInstallPrompt.userChoice;
      this.deferredInstallPrompt = null;
      this.menuInstallBtn.classList.add('hidden');
    });
  }

  private resetMenuConfirms(): void {
    this.newGameConfirmArmed = false;
    if (this.newGameConfirmTimer !== null) {
      window.clearTimeout(this.newGameConfirmTimer);
      this.newGameConfirmTimer = null;
    }
    this.newGameBtn.classList.remove('danger-confirm');
    const sub = this.newGameBtn.querySelector('#new-game-sub');
    if (sub) sub.textContent = 'Start a fresh run in Deadfall Valley';

    this.delSaveConfirmArmed = false;
    if (this.delSaveConfirmTimer !== null) {
      window.clearTimeout(this.delSaveConfirmTimer);
      this.delSaveConfirmTimer = null;
    }
    this.menuDelSaveBtn.textContent = 'Delete Save';
  }

  private formatRelativeTime(ts: number): string {
    const sec = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (sec < 60) return 'just now';
    const min = Math.round(sec / 60);
    if (min < 60) return `${min}m ago`;
    const hr = Math.round(min / 60);
    if (hr < 24) return `${hr}h ago`;
    return `${Math.round(hr / 24)}d ago`;
  }

  public setInputMode(mode: ActiveInputMode): void {
    if (this.lastControlsMode === mode) return;
    this.lastControlsMode = mode;
    if (mode === 'gamepad') {
      this.controlsMiniEl.innerHTML = `
        <span><b>LS / L3</b> Move & Sprint</span>
        <span><b>RS / LT+RT</b> Aim & Shoot</span>
        <span><b>X / LB</b> Combo / Parry</span>
        <span><b>B / R3</b> Dodge / Crouch</span>
        <span><b>Y</b> Finish / Reload</span>
        <span><b>A</b> Loot / Climb / Talk</span>
        <span><b>RB / D-Pad</b> Throw / Gun & Items</span>
        <span><b>View / Start</b> Map / Menu</span>
      `;
    } else {
      this.controlsMiniEl.innerHTML = `
        <span><b>WASD</b> Move</span>
        <span><b>Shift</b> Sprint / Fast Search</span>
        <span><b>Space</b> Dodge</span>
        <span><b>C</b> Crouch</span>
        <span><b>LMB</b> Combo/Finish</span>
        <span><b>V</b> Parry</span>
        <span><b>RMB+LMB</b> Aim/Shoot</span>
        <span><b>F</b> Finisher</span>
        <span><b>E</b> Loot/Swap</span>
        <span><b>X</b> Swap Gun</span>
        <span><b>Q</b> Throw</span>
        <span><b>T / M</b> Light / Map</span>
      `;
    }
  }

  public updateMainMenu(summary: SaveSummary | null, settings: UserSettings): void {
    this.hasSavedRun = summary !== null;
    this.loadGameBtn.disabled = !summary;
    this.loadGameBtn.classList.toggle('primary', Boolean(summary));
    this.loadGameBtn.classList.toggle('secondary', !summary);
    this.newGameBtn.classList.toggle('primary', !summary);
    this.newGameBtn.classList.toggle('secondary', Boolean(summary));

    const loadSub = this.loadGameBtn.querySelector('#load-game-sub');
    if (summary) {
      const detail = `Day ${summary.dayNumber} • ${summary.evacDistanceM}m to Evac • ${summary.communityCount} Squad • ${summary.zombiesKilled} Zeds • ${this.formatRelativeTime(summary.savedAt)}`;
      if (loadSub) loadSub.textContent = detail;
      this.menuSaveStatusEl.textContent = detail;
      this.menuDelSaveBtn.disabled = false;
    } else {
      if (loadSub) loadSub.textContent = 'No saved run available';
      this.menuSaveStatusEl.textContent = 'No active save stored';
      this.menuDelSaveBtn.disabled = true;
    }

    this.menuMuteBtn.textContent = settings.muted ? 'SFX: OFF' : 'SFX: ON';
    this.menuMusicBtn.textContent = settings.musicMuted ? 'Music: OFF' : 'Music: ON';
    this.root.querySelectorAll('#menu-ctrl-seg [data-ctrl-mode]').forEach((btn) => {
      const el = btn as HTMLElement;
      el.classList.toggle('active', el.dataset.ctrlMode === settings.controlMode);
    });
  }

  public showTitle(show: boolean): void {
    this.titleOverlay.classList.toggle('hidden', !show);
    this.hudLayer.classList.toggle('hidden', show);
    if (show) {
      this.resetMenuConfirms();
      this.menuSettingsView.classList.add('hidden');
      this.menuCharSelectView.classList.add('hidden');
      this.titleCardEl.classList.remove('wide-charselect');
      this.menuHomeView.classList.remove('hidden');
    }
  }

  public openCharacterSelect(): void {
    this.titleOverlay.classList.remove('hidden');
    this.hudLayer.classList.add('hidden');
    this.gameOverOverlay.classList.add('hidden');
    this.victoryBanner.classList.add('hidden');
    this.menuHomeView.classList.add('hidden');
    this.menuSettingsView.classList.add('hidden');
    this.menuCharSelectView.classList.remove('hidden');
    this.titleCardEl.classList.add('wide-charselect');
    this.renderCharacterSelect();
  }

  private renderCharacterSelect(): void {
    const selected = getCharacterById(this.selectedCharId);
    this.charGridEl.innerHTML = CHARACTER_ROSTER.map((c) => {
      const isSelected = c.id === selected.id;
      const meleeName = MELEE_WEAPONS[c.meleeId]?.name ?? 'Lead Pipe';
      const primaryName = c.primaryId ? RANGED_WEAPONS[c.primaryId]?.name : null;
      const sidearmName = RANGED_WEAPONS[c.sidearmId]?.name ?? '9mm Sidearm';
      const armorName = c.armorId ? ARMOR_TYPES[c.armorId]?.name : null;
      const gearParts = [
        meleeName,
        primaryName ? `${primaryName} + ${sidearmName}` : sidearmName,
        armorName ? armorName : null,
      ].filter(Boolean);
      const chips = c.bonusSummary.map((b) => `<span class="char-chip">${b}</span>`).join('');
      const charImgUrl = getSpriteUrl(getCharacterSpriteKey(c.id));
      return `
        <button class="char-card ${isSelected ? 'selected' : ''}" data-char-id="${c.id}" type="button">
          <div class="char-card-top">
            <img class="char-sprite-thumb" src="${charImgUrl}" alt="${c.name}" />
            <div class="char-card-title">
              <strong>${c.name}</strong>
              <small>${c.role} • ${c.archetype}</small>
            </div>
            <span class="faction-badge ${c.originFaction}">${c.originFaction.toUpperCase()}</span>
          </div>
          <div class="char-metrics">HP ${c.maxHp} • STAM ${c.maxStamina} • AMMO ${c.ammoReserve}</div>
          <div class="char-bonuses">${chips}</div>
          <div class="char-gear">${gearParts.join(' • ')}</div>
        </button>
      `;
    }).join('');

    this.charGridEl.querySelectorAll('[data-char-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.charId;
        if (!id) return;
        this.selectedCharId = id;
        this.renderCharacterSelect();
      });
    });

    const strong = this.deployCharBtn.querySelector('strong');
    const small = this.deployCharBtn.querySelector('small');
    if (strong) strong.textContent = `DEPLOY AS ${selected.name.toUpperCase()}`;
    if (small) small.textContent = `${selected.archetype} • ${selected.bonusSummary.slice(0, 2).join(' • ')}`;
  }

  public showGameOver(show: boolean, summary = ''): void {
    this.gameOverOverlay.classList.toggle('hidden', !show);
    if (summary) {
      const p = this.root.querySelector('#gameover-stats');
      if (p) p.textContent = summary;
    }
  }

  public showVictory(show: boolean, summary?: string): void {
    this.victoryBanner.classList.toggle('hidden', !show);
    if (summary) {
      const p = this.root.querySelector('#victory-stats');
      if (p) p.textContent = summary;
    }
  }

  public showSectorBanner(title: string, subtitle: string): void {
    this.sectorBanner.innerHTML = `<strong>${title}</strong><span>${subtitle}</span>`;
    this.sectorBanner.classList.remove('hidden');
    this.sectorBannerTimer = 4.2;
  }

  public showAutoSaveNotice(text = 'Auto-saved'): void {
    this.autosavePill.textContent = text;
    this.autosavePill.classList.remove('hidden');
    this.autosaveTimer = 2.0;
  }

  public tickBanner(dt: number): void {
    if (this.sectorBannerTimer > 0) {
      this.sectorBannerTimer -= dt;
      if (this.sectorBannerTimer <= 0) {
        this.sectorBanner.classList.add('hidden');
      }
    }
    if (this.autosaveTimer > 0) {
      this.autosaveTimer -= dt;
      if (this.autosaveTimer <= 0) {
        this.autosavePill.classList.add('hidden');
      }
    }
  }

  public update(
    player: Survivor,
    community: CommunityState,
    noiseLevel: number,
    world: WorldData,
    fog: FogOfWar,
    zombies: Zombie[],
    npcs: NPCSurvivor[],
    plagueHearts: PlagueHeart[],
    currentBuilding: Building | null,
    timeSeconds = 0,
  ): void {
    const ez = world.extractionZone;
    const evacDx = ez.pos.x - player.pos.x;
    const evacDy = ez.pos.y - player.pos.y;
    const evacDistM = Math.max(0, Math.round(Math.hypot(evacDx, evacDy) / 10));
    const squadCount = npcs.filter((n) => n.alive && n.faction === 'community').length || 1;

    if (ez.state === 'ready' || ez.state === 'extracted') {
      this.evacEl.textContent = 'EVAC READY!';
      this.evacEl.classList.add('cleared');
    } else if (ez.state === 'holding') {
      this.evacEl.textContent = `HOLD: ${Math.ceil(ez.holdTimer)}s`;
      this.evacEl.classList.remove('cleared');
    } else {
      const ns = evacDy > 140 ? 'S' : evacDy < -140 ? 'N' : '';
      const ew = evacDx > 140 ? 'E' : evacDx < -140 ? 'W' : '';
      this.evacEl.textContent = `Evac: ${evacDistM}m ${ns}${ew}`.trim();
      this.evacEl.classList.remove('cleared');
    }

    this.towersEl.textContent = `Towers: ${community.vantagePointsSurveyed}/${community.vantagePointsTotal}`;
    this.towersEl.classList.toggle(
      'cleared',
      community.vantagePointsSurveyed >= community.vantagePointsTotal,
    );
    this.squadEl.textContent = `Squad: ${squadCount}`;
    this.killsEl.textContent = `Zeds: ${community.zombiesKilled}`;

    const phase =
      community.dayTime < 0.22
        ? 'NIGHT'
        : community.dayTime < 0.36
          ? 'DAWN'
          : community.dayTime < 0.68
            ? 'DAY'
            : community.dayTime < 0.84
              ? 'DUSK'
              : 'NIGHT';
    const phaseCls =
      phase === 'DAY'
        ? 'phase-day'
        : phase === 'DAWN'
          ? 'phase-dawn'
          : phase === 'DUSK'
            ? 'phase-dusk'
            : 'phase-night';
    this.timeEl.textContent = `DAY ${community.dayNumber} • ${phase}`;
    this.timeEl.classList.remove('phase-day', 'phase-dawn', 'phase-dusk', 'phase-night');
    this.timeEl.classList.add(phaseCls);

    this.mobilePhaseEl.textContent = `D${community.dayNumber} • ${phase}`;
    this.mobilePhaseEl.classList.remove('phase-day', 'phase-dawn', 'phase-dusk', 'phase-night');
    this.mobilePhaseEl.classList.add(phaseCls);

    this.locationBadge.textContent = currentBuilding
      ? currentBuilding.name
      : 'Deadfall Valley Streets';
    this.survivorNameEl.textContent = player.name;

    this.hpFill.style.width = `${Math.max(0, (player.hp / player.maxHp) * 100)}%`;
    this.hpText.textContent = `${Math.ceil(player.hp)} / ${player.maxHp}`;

    if (player.armor && player.armor.armor > 0) {
      this.armorWrap.classList.remove('hidden');
      this.armorLabelEl.textContent = player.armor.name.toUpperCase();
      this.armorFill.style.width = `${Math.max(0, (player.armor.armor / player.armor.maxArmor) * 100)}%`;
      this.armorText.textContent = `${Math.round(player.armor.armor)} / ${player.armor.maxArmor}`;
    } else {
      this.armorWrap.classList.add('hidden');
    }

    this.stamFill.style.width = `${Math.max(0, (player.stamina / player.maxStamina) * 100)}%`;
    this.fatigueShade.style.width = `${Math.max(0, 100 - player.fatigueCap)}%`;
    this.stamText.textContent = `${Math.round(player.stamina)} / ${Math.round(player.fatigueCap)}`;

    if (player.plagueInfection > 0.5) {
      this.plagueWrap.classList.remove('hidden');
      this.plagueFill.style.width = `${Math.min(100, player.plagueInfection)}%`;
      this.plagueText.textContent = `${Math.round(player.plagueInfection)}%`;
    } else {
      this.plagueWrap.classList.add('hidden');
    }

    this.noiseFill.style.width = `${Math.min(100, noiseLevel * 100)}%`;
    this.stealthPill.textContent = player.isCrouching ? 'CROUCH' : player.isSprinting ? 'SPRINT' : 'STAND';
    this.stealthPill.classList.toggle('stealth', player.isCrouching);
    this.flashPill.textContent = player.flashlightOn ? 'LIGHT ON' : 'LIGHT OFF';
    this.flashPill.classList.toggle('active', player.flashlightOn);

    if (player.bandageTimer > 0) {
      this.reloadBanner.textContent = `BANDAGING... (${player.bandageTimer.toFixed(1)}s)`;
      this.reloadBanner.classList.remove('hidden');
      this.reloadBanner.classList.add('bandaging');
    } else if (player.reloadTimer > 0) {
      this.reloadBanner.textContent = 'RELOADING...';
      this.reloadBanner.classList.remove('hidden', 'bandaging');
    } else {
      this.reloadBanner.classList.add('hidden');
      this.reloadBanner.classList.remove('bandaging');
    }

    const step = player.comboStep;
    this.comboMeter.classList.toggle('hidden', step === 0);
    this.comboMeter.classList.toggle('finisher-ready', step === 3);
    this.comboMeter.querySelectorAll('.cpip').forEach((el) => {
      const s = Number((el as HTMLElement).dataset.step);
      el.classList.toggle('lit', step >= s);
    });
    const finEl = this.comboMeter.querySelector('.cfin');
    if (finEl) {
      finEl.classList.toggle('lit', step === 3);
    }

    const primaryActive = player.activeFirearmSlot === 'primary' && player.primaryWeapon !== null;
    const hasThrow = Boolean(player.equippedThrowable && player.throwableCount > 0);
    const throwArmed = Boolean(player.throwableSelected && hasThrow);
    const primaryKey = player.primaryWeapon ? getWeaponSpriteKey(player.primaryWeapon.id) : null;
    const sidearmKey = getWeaponSpriteKey(player.sidearmWeapon.id);
    const meleeKey = getWeaponSpriteKey(player.meleeWeapon.id);

    this.eqPrimaryBtn.classList.toggle('active', !throwArmed && primaryActive);
    this.eqPrimaryBtn.classList.toggle('empty-slot', player.primaryWeapon === null);
    this.eqPrimaryBtn.innerHTML = player.primaryWeapon
      ? `
      <div class="eq-top">
        <span class="eq-badge">1 • MAIN</span>
        <span class="eq-count">${player.primaryWeapon.ammoInMag}/${player.primaryWeapon.magSize}</span>
      </div>
      <div class="eq-media">
        ${primaryKey ? `<img class="eq-thumb" src="${getSpriteUrl(primaryKey)}" alt="" />` : ''}
      </div>
      <strong class="eq-name">${player.primaryWeapon.name}</strong>
      <small class="eq-sub">+${player.ammoReserve}</small>
    `
      : `
      <div class="eq-top"><span class="eq-badge">1 • MAIN</span></div>
      <strong class="eq-name">Empty</strong>
      <small class="eq-sub">No rifle/SMG</small>
    `;

    this.eqSidearmBtn.classList.toggle('active', !throwArmed && !primaryActive);
    this.eqSidearmBtn.innerHTML = `
      <div class="eq-top">
        <span class="eq-badge">2 • SIDE</span>
        <span class="eq-count">${player.sidearmWeapon.ammoInMag}/${player.sidearmWeapon.magSize}</span>
      </div>
      <div class="eq-media">
        ${sidearmKey ? `<img class="eq-thumb" src="${getSpriteUrl(sidearmKey)}" alt="" />` : ''}
      </div>
      <strong class="eq-name">${player.sidearmWeapon.name}</strong>
      <small class="eq-sub">+${player.ammoReserve}</small>
    `;

    this.eqMeleeEl.innerHTML = `
      <div class="eq-top">
        <span class="eq-badge">3 • MELEE</span>
        <span class="eq-count">${player.meleeWeapon.durability}</span>
      </div>
      <div class="eq-media">
        ${meleeKey ? `<img class="eq-thumb" src="${getSpriteUrl(meleeKey)}" alt="" />` : ''}
      </div>
      <strong class="eq-name">${player.meleeWeapon.name}</strong>
      <small class="eq-sub">DMG ${player.meleeWeapon.damage}</small>
    `;

    const tMeta = player.equippedThrowable ? THROWABLE_META[player.equippedThrowable] : null;
    this.eqThrowBtn.classList.toggle('empty', !hasThrow);
    this.eqThrowBtn.classList.toggle('active', throwArmed);
    this.eqThrowBtn.innerHTML = `
      <div class="eq-top">
        <span class="eq-badge">4 • Q</span>
        <span class="eq-count">x${hasThrow ? player.throwableCount : 0}</span>
      </div>
      <strong class="eq-name">${tMeta && hasThrow ? tMeta.short : 'Empty'}</strong>
      <small class="eq-sub">${throwArmed ? 'AIM to Throw' : hasThrow ? 'Tap to Arm' : 'None'}</small>
    `;

    const activeHeal =
      player.equippedHeal && player.consumables[player.equippedHeal] > 0
        ? player.equippedHeal
        : player.consumables.medkit > 0
          ? 'medkit'
          : player.consumables.bandage > 0
            ? 'bandage'
            : null;
    const healCount = activeHeal ? player.consumables[activeHeal] : 0;
    const healName = activeHeal ? CONSUMABLE_META[activeHeal].short : 'No Heal';
    this.eqHealBtn.classList.toggle('empty', healCount <= 0);
    this.eqHealBtn.classList.toggle('channeling', player.bandageTimer > 0);
    this.eqHealBtn.innerHTML = `
      <div class="eq-top">
        <span class="eq-badge">5 • [1]</span>
        <span class="eq-count">x${healCount}</span>
      </div>
      <strong class="eq-name">${player.bandageTimer > 0 ? 'Using...' : healName}</strong>
      <small class="eq-sub">${healCount > 0 ? 'Tap to Heal' : 'Empty'}</small>
    `;

    const stamCount = player.consumables.snacks;
    this.eqStamBtn.classList.toggle('empty', stamCount <= 0);
    this.eqStamBtn.innerHTML = `
      <div class="eq-top">
        <span class="eq-badge">6 • [2]</span>
        <span class="eq-count">x${stamCount}</span>
      </div>
      <strong class="eq-name">Snacks</strong>
      <small class="eq-sub">${stamCount > 0 ? 'Tap Stamina' : 'Empty'}</small>
    `;

    this.renderMinimap(world, fog, player, zombies, npcs, plagueHearts, timeSeconds);
  }

  private renderMinimap(
    world: WorldData,
    fog: FogOfWar,
    player: Survivor,
    zombies: Zombie[],
    npcs: NPCSurvivor[],
    plagueHearts: PlagueHeart[],
    timeSeconds: number,
  ): void {
    const ctx = this.minimapCtx;
    const mw = this.minimapCanvas.width;
    const mh = this.minimapCanvas.height;

    // Player-centered zoomed radar (1920 x 1440 world window)
    const spanW = 1920;
    const spanH = 1440;
    const viewX = Math.max(0, Math.min(world.width - spanW, player.pos.x - spanW * 0.5));
    const viewY = Math.max(0, Math.min(world.height - spanH, player.pos.y - spanH * 0.5));
    const sx = mw / spanW;
    const sy = mh / spanH;

    ctx.fillStyle = '#0f161b';
    ctx.fillRect(0, 0, mw, mh);

    // Roads
    ctx.fillStyle = '#262d34';
    for (const r of world.roads) {
      ctx.fillRect((r.x - viewX) * sx, (r.y - viewY) * sy, r.w * sx, r.h * sy);
    }

    // Revealed Buildings
    for (const b of world.buildings) {
      const cx = b.bounds.x + b.bounds.w * 0.5;
      const cy = b.bounds.y + b.bounds.h * 0.5;
      if (!fog.isRevealed(cx, cy)) continue;
      ctx.fillStyle =
        b.kind === 'start'
          ? '#2f6f4e'
          : b.kind === 'warehouse'
            ? '#6c262d'
            : b.cleared
              ? '#334155'
              : '#4b5563';
      ctx.fillRect(
        (b.bounds.x - viewX) * sx,
        (b.bounds.y - viewY) * sy,
        b.bounds.w * sx,
        b.bounds.h * sy,
      );
    }

    // Revealed Unsearched Containers
    ctx.fillStyle = '#facc15';
    for (const c of world.containers) {
      if (c.searched) continue;
      if (!fog.isRevealed(c.pos.x, c.pos.y)) continue;
      ctx.fillRect((c.pos.x - viewX) * sx - 1.5, (c.pos.y - viewY) * sy - 1.5, 3, 3);
    }

    // Revealed Plague Hearts
    for (const ph of plagueHearts) {
      if (ph.destroyed) continue;
      if (!fog.isRevealed(ph.pos.x, ph.pos.y)) continue;
      ctx.fillStyle = '#e11d48';
      ctx.beginPath();
      ctx.arc((ph.pos.x - viewX) * sx, (ph.pos.y - viewY) * sy, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Nearby visible zombies
    ctx.fillStyle = '#f87171';
    for (const z of zombies) {
      const dx = z.pos.x - player.pos.x;
      const dy = z.pos.y - player.pos.y;
      if (dx * dx + dy * dy < 440 * 440 && z.visibleAlpha > 0.25) {
        ctx.fillRect((z.pos.x - viewX) * sx - 1.5, (z.pos.y - viewY) * sy - 1.5, 3, 3);
      }
    }

    // Revealed NPCs
    for (const n of npcs) {
      if (!n.alive) continue;
      if (!fog.isRevealed(n.pos.x, n.pos.y) && n.visibleAlpha < 0.25) continue;
      ctx.fillStyle =
        n.faction === 'militia' || n.hostileToPlayer
          ? '#ef4444'
          : n.faction === 'military'
            ? '#38bdf8'
            : '#34d399';
      ctx.beginPath();
      ctx.arc((n.pos.x - viewX) * sx, (n.pos.y - viewY) * sy, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Composite cropped Fog of War mask
    const fw = fog.fogCanvas.width;
    const fh = fog.fogCanvas.height;
    const srcX = (viewX / world.width) * fw;
    const srcY = (viewY / world.height) * fh;
    const srcW = (spanW / world.width) * fw;
    const srcH = (spanH / world.height) * fh;
    ctx.drawImage(fog.fogCanvas, srcX, srcY, srcW, srcH, 0, 0, mw, mh);

    // Vantage Points ABOVE fog (pulsing amber beacons if unsurveyed)
    const pulse = 0.5 + 0.5 * Math.sin(timeSeconds * 4.5);
    let nearestUnsurveyed: { x: number; y: number } | null = null;
    let bestVpD2 = Infinity;

    for (const vp of world.vantagePoints) {
      if (!vp.surveyed) {
        const d2 = (vp.pos.x - player.pos.x) ** 2 + (vp.pos.y - player.pos.y) ** 2;
        if (d2 < bestVpD2) {
          bestVpD2 = d2;
          nearestUnsurveyed = vp.pos;
        }
      }
      const vx = (vp.pos.x - viewX) * sx;
      const vy = (vp.pos.y - viewY) * sy;
      if (vx < -6 || vy < -6 || vx > mw + 6 || vy > mh + 6) continue;
      ctx.fillStyle = vp.surveyed ? '#14b8a6' : '#f59e0b';
      ctx.beginPath();
      ctx.arc(vx, vy, vp.surveyed ? 3 : 3.5 + pulse * 1.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Directional edge pointer to nearest unsurveyed Vantage Point when outside minimap view
    if (nearestUnsurveyed) {
      const vx = (nearestUnsurveyed.x - viewX) * sx;
      const vy = (nearestUnsurveyed.y - viewY) * sy;
      if (vx < 4 || vx > mw - 4 || vy < 4 || vy > mh - 4) {
        const ang = Math.atan2(nearestUnsurveyed.y - player.pos.y, nearestUnsurveyed.x - player.pos.x);
        const ex = mw * 0.5 + Math.cos(ang) * (mw * 0.44);
        const ey = mh * 0.5 + Math.sin(ang) * (mh * 0.44);
        ctx.save();
        ctx.translate(ex, ey);
        ctx.rotate(ang);
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.moveTo(5, 0);
        ctx.lineTo(-3, -3);
        ctx.lineTo(-3, 3);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // Extraction Helipad beacon ABOVE fog
    const ez = world.extractionZone;
    const exPad = (ez.pos.x - viewX) * sx;
    const eyPad = (ez.pos.y - viewY) * sy;
    if (exPad >= -10 && eyPad >= -10 && exPad <= mw + 10 && eyPad <= mh + 10) {
      ctx.fillStyle = ez.state === 'holding' ? '#38bdf8' : '#10b981';
      ctx.fillRect(exPad - 4, eyPad - 4, 8, 8);
      ctx.strokeStyle = '#a7f3d0';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(exPad, eyPad, 5.5 + pulse * 2.5, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const ang = Math.atan2(ez.pos.y - player.pos.y, ez.pos.x - player.pos.x);
      const ex = mw * 0.5 + Math.cos(ang) * (mw * 0.44);
      const ey = mh * 0.5 + Math.sin(ang) * (mh * 0.44);
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(ang);
      ctx.fillStyle = '#10b981';
      ctx.beginPath();
      ctx.moveTo(6, 0);
      ctx.lineTo(-4, -3.5);
      ctx.lineTo(-4, 3.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Player arrow
    ctx.save();
    ctx.translate((player.pos.x - viewX) * sx, (player.pos.y - viewY) * sy);
    ctx.rotate(player.angle);
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(5.5, 0);
    ctx.lineTo(-3.5, -3.5);
    ctx.lineTo(-3.5, 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
