import type { ThrowableType, Vec2 } from '../types/game';

export interface TouchStateUpdate {
  visible: boolean;
  comboStep: number;
  isCrouching: boolean;
  flashlightOn: boolean;
  ammoInMag: number;
  magSize: number;
  ammoReserve: number;
  isReloading: boolean;
  selectedThrowable: ThrowableType | null;
  throwableCount: number;
  throwableArmed: boolean;
  finisherKind: 'stealth' | 'ground' | 'stagger' | null;
  promptKind: 'door' | 'container' | 'vantage' | 'npc' | 'extract' | 'swap' | null;
  promptProgress: number;
  promptNpcAction?: 'talk' | 'recruit' | 'quest' | 'follow';
  enemyWindingUpNearby: boolean;
}

const MOVE_MAX_RADIUS = 44;
const MOVE_DEADZONE = 0.14;
const MOVE_SPRINT_THRESHOLD = 0.82;
const AIM_MAX_RADIUS = 28;
const AIM_DEADZONE = 0.18;
const AIM_RELEASE_FIRE_THRESHOLD = 0.3;

export class TouchControls {
  private root: HTMLElement;
  private container: HTMLElement;

  // Continuous inputs
  public moveVec: Vec2 = { x: 0, y: 0 };
  public isSprinting = false;
  public aimActive = false;
  public aimAngle: number | null = null;
  public releaseAimAngle: number | null = null;
  public aimMag = 0;
  public interactHeld = false;
  public fastInteractHeld = false;

  // One-shot triggers (cleared every frame via clearFrame)
  public meleePressed = false;
  public shootPressed = false;
  public hipfirePressed = false;
  public hipfireHeld = false;
  public cancelAimPressed = false;
  public leftFireHeld = false;
  public parryPressed = false;
  public dodgePressed = false;
  public finisherPressed = false;
  public interactPressed = false;
  public crouchPressed = false;
  public flashlightPressed = false;
  public reloadPressed = false;
  public throwPressed = false;

  // Pointer tracking
  private movePointerId: number | null = null;
  private aimPointerId: number | null = null;
  private usePointerId: number | null = null;
  private fastPointerId: number | null = null;
  private firedWhileAiming = false;

  // DOM refs
  private movePad!: HTMLElement;
  private moveKnob!: HTMLElement;
  private aimPad!: HTMLElement;
  private aimKnob!: HTMLElement;
  private aimTag!: HTMLElement;
  private atkBtn!: HTMLButtonElement;
  private parryBtn!: HTMLButtonElement;
  private dodgeBtn!: HTMLButtonElement;
  private execBtn!: HTMLButtonElement;
  private useBtn!: HTMLButtonElement;
  private fastBtn!: HTMLButtonElement;
  private crouchBtn!: HTMLButtonElement;
  private lightBtn!: HTMLButtonElement;
  private reloadBtn!: HTMLButtonElement;
  private hipfireBtn!: HTMLButtonElement;
  private aimTopRow!: HTMLElement;
  private aimActionRow!: HTMLElement;
  private leftFireBtn!: HTMLButtonElement;
  private cancelAimBtn!: HTMLButtonElement;

  constructor(root: HTMLElement) {
    this.root = root;
    this.container = document.createElement('div');
    this.container.id = 'touch-controls';
    this.container.className = 'touch-controls hidden';
    this.container.innerHTML = `
      <div class="tc-left">
        <div class="tc-utility-row">
          <button id="tc-crouch" class="tc-pill-btn" type="button">CROUCH</button>
          <button id="tc-light" class="tc-pill-btn active" type="button">LIGHT</button>
        </div>
        <div id="tc-aim-action-row" class="tc-aim-action-row hidden">
          <button id="tc-left-fire" class="tc-left-fire hidden" type="button">FIRE</button>
          <button id="tc-cancel-aim" class="tc-cancel-aim" type="button">✕ CANCEL</button>
        </div>
        <div id="tc-move-pad" class="tc-stick-base tc-move-base">
          <div class="tc-sprint-ring"><span>SPRINT</span></div>
          <div id="tc-move-knob" class="tc-stick-knob"></div>
        </div>
      </div>

      <div class="tc-right">
        <div class="tc-context-row">
          <button id="tc-exec" class="tc-ctx-btn tc-exec hidden" type="button">EXEC</button>
          <button id="tc-use" class="tc-ctx-btn tc-use hidden" type="button">
            <span class="tc-use-lbl">USE</span>
            <span class="tc-use-prog"></span>
          </button>
          <button id="tc-fast" class="tc-ctx-btn tc-fast hidden" type="button">FAST</button>
        </div>

        <div class="tc-combat-cluster">
          <div class="tc-aim-col">
            <div class="tc-aim-top-row">
              <button id="tc-reload" class="tc-round-btn tc-sm" type="button">RLD</button>
              <button id="tc-hipfire" class="tc-round-btn tc-sm tc-hipfire" type="button">FIRE</button>
            </div>
            <div id="tc-aim-pad" class="tc-stick-base tc-aim-base">
              <span class="tc-aim-tag">AIM</span>
              <div id="tc-aim-knob" class="tc-stick-knob tc-aim-knob">+</div>
            </div>
          </div>

          <div class="tc-arc-col">
            <div class="tc-arc-top">
              <button id="tc-parry" class="tc-round-btn tc-md tc-parry" type="button">PARRY</button>
              <button id="tc-dodge" class="tc-round-btn tc-md tc-dodge" type="button">DODGE</button>
            </div>
            <button id="tc-atk" class="tc-round-btn tc-lg tc-atk" type="button">HIT</button>
          </div>
        </div>
      </div>
    `;
    this.root.appendChild(this.container);

    this.movePad = this.container.querySelector('#tc-move-pad')!;
    this.moveKnob = this.container.querySelector('#tc-move-knob')!;
    this.aimPad = this.container.querySelector('#tc-aim-pad')!;
    this.aimKnob = this.container.querySelector('#tc-aim-knob')!;
    this.aimTag = this.aimPad.querySelector('.tc-aim-tag')!;
    this.atkBtn = this.container.querySelector('#tc-atk')!;
    this.parryBtn = this.container.querySelector('#tc-parry')!;
    this.dodgeBtn = this.container.querySelector('#tc-dodge')!;
    this.execBtn = this.container.querySelector('#tc-exec')!;
    this.useBtn = this.container.querySelector('#tc-use')!;
    this.fastBtn = this.container.querySelector('#tc-fast')!;
    this.crouchBtn = this.container.querySelector('#tc-crouch')!;
    this.lightBtn = this.container.querySelector('#tc-light')!;
    this.reloadBtn = this.container.querySelector('#tc-reload')!;
    this.hipfireBtn = this.container.querySelector('#tc-hipfire')!;
    this.aimTopRow = this.container.querySelector('.tc-aim-top-row')!;
    this.aimActionRow = this.container.querySelector('#tc-aim-action-row')!;
    this.leftFireBtn = this.container.querySelector('#tc-left-fire')!;
    this.cancelAimBtn = this.container.querySelector('#tc-cancel-aim')!;

    this.bindEvents();
  }

  private bindEvents(): void {
    // Move thumbstick
    this.movePad.addEventListener('pointerdown', this.onMoveDown);
    this.movePad.addEventListener('pointermove', this.onMoveMove);
    this.movePad.addEventListener('pointerup', this.onMoveUp);
    this.movePad.addEventListener('pointercancel', this.onMoveUp);
    this.movePad.addEventListener('lostpointercapture', this.onMoveUp);

    // Aim / Shoot stick
    this.aimPad.addEventListener('pointerdown', this.onAimDown);
    this.aimPad.addEventListener('pointermove', this.onAimMove);
    this.aimPad.addEventListener('pointerup', this.onAimUp);
    this.aimPad.addEventListener('pointercancel', this.onAimCancel);
    this.aimPad.addEventListener('lostpointercapture', this.onAimCancel);

    // Primary Attack / Shoot
    this.bindPressButton(this.atkBtn, () => {
      if (this.aimActive) {
        this.shootPressed = true;
        this.firedWhileAiming = true;
      } else {
        this.meleePressed = true;
      }
    });

    // Left-hand FIRE & CANCEL AIM buttons above movement joystick (visible while aiming)
    this.leftFireBtn.addEventListener('pointerdown', (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      this.leftFireBtn.classList.add('pressed');
      if (this.aimActive) {
        this.leftFireHeld = true;
        this.shootPressed = true;
        this.firedWhileAiming = true;
      }
    });
    const endLeftFire = (e: PointerEvent) => {
      e.preventDefault();
      this.leftFireHeld = false;
      this.leftFireBtn.classList.remove('pressed');
    };
    this.leftFireBtn.addEventListener('pointerup', endLeftFire);
    this.leftFireBtn.addEventListener('pointercancel', endLeftFire);

    this.bindPressButton(this.cancelAimBtn, () => {
      this.cancelAimPressed = true;
      this.resetAimStick();
    });

    this.bindPressButton(this.parryBtn, () => {
      this.parryPressed = true;
    });
    this.bindPressButton(this.dodgeBtn, () => {
      this.dodgePressed = true;
    });
    this.bindPressButton(this.execBtn, () => {
      this.finisherPressed = true;
    });
    this.bindPressButton(this.crouchBtn, () => {
      this.crouchPressed = true;
    });
    this.bindPressButton(this.lightBtn, () => {
      this.flashlightPressed = true;
    });
    this.bindPressButton(this.reloadBtn, () => {
      if (!this.aimActive) this.reloadPressed = true;
    });
    this.hipfireBtn.addEventListener('pointerdown', (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      this.hipfireBtn.classList.add('pressed');
      if (!this.aimActive) {
        this.hipfireHeld = true;
        this.hipfirePressed = true;
      }
    });
    const endHipfire = (e: PointerEvent) => {
      e.preventDefault();
      this.hipfireHeld = false;
      this.hipfireBtn.classList.remove('pressed');
    };
    this.hipfireBtn.addEventListener('pointerup', endHipfire);
    this.hipfireBtn.addEventListener('pointercancel', endHipfire);

    // Holdable USE & FAST buttons
    this.useBtn.addEventListener('pointerdown', this.onUseDown);
    this.useBtn.addEventListener('pointerup', this.onUseUp);
    this.useBtn.addEventListener('pointercancel', this.onUseUp);
    this.useBtn.addEventListener('lostpointercapture', this.onUseUp);

    this.fastBtn.addEventListener('pointerdown', this.onFastDown);
    this.fastBtn.addEventListener('pointerup', this.onFastUp);
    this.fastBtn.addEventListener('pointercancel', this.onFastUp);
    this.fastBtn.addEventListener('lostpointercapture', this.onFastUp);

    // Prevent context menu / scrolling / double-tap zoom on touch UI
    this.container.addEventListener('contextmenu', this.preventDefaultHandler);
    this.container.addEventListener('touchstart', this.preventDefaultHandler, { passive: false });
    window.addEventListener('blur', this.onWindowBlur);
  }

  private preventDefaultHandler = (e: Event): void => {
    e.preventDefault();
  };

  private onWindowBlur = (): void => {
    this.reset();
  };

  private safeCapture(el: HTMLElement, pointerId: number): void {
    try {
      el.setPointerCapture(pointerId);
    } catch {
      // Ignore synthetic pointer events that cannot be captured
    }
  }

  private bindPressButton(btn: HTMLElement, onPress: () => void): void {
    btn.addEventListener('pointerdown', (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      btn.classList.add('pressed');
      onPress();
    });
    const release = () => {
      btn.classList.remove('pressed');
    };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('pointerleave', release);
  }

  // --- Move Stick Handlers ---
  private onMoveDown = (e: PointerEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    if (this.movePointerId !== null) return;
    this.movePointerId = e.pointerId;
    this.safeCapture(this.movePad, e.pointerId);
    this.updateMoveStick(e.clientX, e.clientY);
  };

  private onMoveMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.movePointerId) return;
    e.preventDefault();
    this.updateMoveStick(e.clientX, e.clientY);
  };

  private onMoveUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.movePointerId) return;
    this.resetMoveStick();
  };

  private updateMoveStick(clientX: number, clientY: number): void {
    const rect = this.movePad.getBoundingClientRect();
    const maxRadius = Math.max(24, rect.width * 0.34 || MOVE_MAX_RADIUS);
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const rawDist = Math.hypot(dx, dy);
    const clampedDist = Math.min(maxRadius, rawDist);
    const norm = clampedDist / maxRadius;
    const angle = Math.atan2(dy, dx);

    const kx = rawDist > 0 ? Math.cos(angle) * clampedDist : 0;
    const ky = rawDist > 0 ? Math.sin(angle) * clampedDist : 0;
    this.moveKnob.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0)`;

    if (norm < MOVE_DEADZONE) {
      this.moveVec.x = 0;
      this.moveVec.y = 0;
      this.isSprinting = false;
      this.movePad.classList.remove('sprinting');
    } else {
      const scaled = (norm - MOVE_DEADZONE) / (1 - MOVE_DEADZONE);
      this.moveVec.x = Math.cos(angle) * scaled;
      this.moveVec.y = Math.sin(angle) * scaled;
      this.isSprinting = norm >= MOVE_SPRINT_THRESHOLD;
      this.movePad.classList.toggle('sprinting', this.isSprinting);
    }
  }

  private resetMoveStick(): void {
    this.movePointerId = null;
    this.moveVec.x = 0;
    this.moveVec.y = 0;
    this.isSprinting = false;
    this.moveKnob.style.transform = 'translate3d(0px, 0px, 0)';
    this.movePad.classList.remove('sprinting');
  }

  // --- Aim / Shoot Stick Handlers ---
  private onAimDown = (e: PointerEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    if (this.aimPointerId !== null) return;
    this.aimPointerId = e.pointerId;
    this.aimActive = true;
    this.firedWhileAiming = false;
    this.aimPad.classList.add('active');
    this.aimActionRow.classList.remove('hidden');
    this.leftFireBtn.classList.remove('hidden');
    this.safeCapture(this.aimPad, e.pointerId);
    this.updateAimStick(e.clientX, e.clientY);
  };

  private onAimMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.aimPointerId) return;
    e.preventDefault();
    this.updateAimStick(e.clientX, e.clientY);
  };

  private onAimUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.aimPointerId) return;
    if (this.aimMag >= AIM_RELEASE_FIRE_THRESHOLD && !this.firedWhileAiming) {
      this.releaseAimAngle = this.aimAngle;
      this.shootPressed = true;
    }
    this.resetAimStick();
  };

  private onAimCancel = (e: PointerEvent): void => {
    if (e.pointerId !== this.aimPointerId) return;
    this.resetAimStick();
  };

  private updateAimStick(clientX: number, clientY: number): void {
    const rect = this.aimPad.getBoundingClientRect();
    const maxRadius = Math.max(18, rect.width * 0.33 || AIM_MAX_RADIUS);
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const rawDist = Math.hypot(dx, dy);
    const clampedDist = Math.min(maxRadius, rawDist);
    const norm = clampedDist / maxRadius;
    const angle = Math.atan2(dy, dx);

    const kx = rawDist > 0 ? Math.cos(angle) * clampedDist : 0;
    const ky = rawDist > 0 ? Math.sin(angle) * clampedDist : 0;
    this.aimKnob.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0)`;

    this.aimMag = norm;
    if (norm >= AIM_DEADZONE) {
      this.aimAngle = angle;
      this.aimPad.classList.toggle('ready-fire', norm >= AIM_RELEASE_FIRE_THRESHOLD);
    } else {
      this.aimPad.classList.remove('ready-fire');
    }
  }

  private resetAimStick(): void {
    this.aimPointerId = null;
    this.aimActive = false;
    this.aimAngle = null;
    this.releaseAimAngle = null;
    this.aimMag = 0;
    this.leftFireHeld = false;
    this.firedWhileAiming = false;
    this.aimKnob.style.transform = 'translate3d(0px, 0px, 0)';
    this.aimPad.classList.remove('active', 'ready-fire');
    this.leftFireBtn.classList.add('hidden');
    this.aimActionRow.classList.add('hidden');
  }

  // --- Contextual Hold Handlers ---
  private onUseDown = (e: PointerEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    this.usePointerId = e.pointerId;
    this.safeCapture(this.useBtn, e.pointerId);
    this.useBtn.classList.add('pressed');
    this.interactPressed = true;
    this.interactHeld = true;
  };

  private onUseUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.usePointerId) return;
    this.usePointerId = null;
    this.useBtn.classList.remove('pressed');
    this.interactHeld = this.fastPointerId !== null;
  };

  private onFastDown = (e: PointerEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    this.fastPointerId = e.pointerId;
    this.safeCapture(this.fastBtn, e.pointerId);
    this.fastBtn.classList.add('pressed');
    this.interactPressed = true;
    this.interactHeld = true;
    this.fastInteractHeld = true;
  };

  private onFastUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.fastPointerId) return;
    this.fastPointerId = null;
    this.fastBtn.classList.remove('pressed');
    this.fastInteractHeld = false;
    this.interactHeld = this.usePointerId !== null;
  };

  public updateState(state: TouchStateUpdate): void {
    this.container.classList.toggle('hidden', !state.visible);
    if (!state.visible) {
      this.reset();
      return;
    }

    // Crouch / Flashlight toggles
    this.crouchBtn.classList.toggle('active', state.isCrouching);
    this.lightBtn.classList.toggle('active', state.flashlightOn);

    // Primary button mode (Fire / Throw / Combo Finisher / Melee Hit) & Left FIRE + CANCEL AIM above move stick
    this.aimTag.textContent = state.throwableArmed ? 'THROW' : 'AIM';
    this.aimPad.classList.toggle('throw-mode', state.throwableArmed);
    this.aimActionRow.classList.toggle('hidden', !this.aimActive && !state.throwableArmed);
    this.leftFireBtn.classList.toggle('hidden', !this.aimActive);
    this.leftFireBtn.classList.toggle('throw-mode', state.throwableArmed);
    this.leftFireBtn.textContent = state.throwableArmed ? 'THROW' : 'FIRE';
    this.cancelAimBtn.textContent = !this.aimActive && state.throwableArmed ? '✕ DISARM' : '✕ CANCEL';
    this.atkBtn.classList.toggle('aiming', this.aimActive);
    this.atkBtn.classList.toggle('throw-mode', this.aimActive && state.throwableArmed);
    this.atkBtn.classList.toggle('finisher-ready', !this.aimActive && state.comboStep === 3);
    if (this.aimActive) {
      this.atkBtn.textContent = state.throwableArmed ? 'THROW' : 'FIRE';
    } else if (state.comboStep === 3) {
      this.atkBtn.textContent = 'FINISH';
    } else {
      this.atkBtn.textContent = 'HIT';
    }

    // Parry alert glow when a zombie is winding up nearby
    this.parryBtn.classList.toggle('parry-alert', state.enemyWindingUpNearby);

    // Reload & Hipfire buttons above Aim pad (both hidden while aiming)
    const lowAmmo = state.ammoInMag <= Math.ceil(state.magSize * 0.25) && state.ammoReserve > 0;
    const canReload = !state.isReloading && state.ammoInMag < state.magSize && state.ammoReserve > 0;
    this.aimTopRow.classList.toggle('aim-hidden', this.aimActive);
    this.reloadBtn.classList.toggle('low-ammo', lowAmmo && !state.isReloading);
    this.reloadBtn.classList.toggle('dim', !canReload);
    this.reloadBtn.textContent = state.isReloading ? '...' : 'RLD';

    this.hipfireBtn.classList.toggle('dim', state.isReloading || (state.ammoInMag <= 0 && state.ammoReserve <= 0));
    if (this.aimActive) {
      this.hipfireHeld = false;
      this.hipfireBtn.classList.remove('pressed');
      this.reloadBtn.classList.remove('pressed');
    }

    // Contextual Exec / Stealth / Counter Finisher
    if (state.finisherKind) {
      this.execBtn.classList.remove('hidden', 'kind-ground', 'kind-stagger', 'kind-stealth');
      this.execBtn.classList.add(`kind-${state.finisherKind}`);
      this.execBtn.textContent =
        state.finisherKind === 'ground'
          ? 'EXECUTE'
          : state.finisherKind === 'stagger'
            ? 'COUNTER'
            : 'STEALTH';
    } else {
      this.execBtn.classList.add('hidden');
    }

    // Contextual Interact / Fast Search / Evac Signal
    const showUse = state.promptKind !== null;
    this.useBtn.classList.toggle('hidden', !showUse);
    if (showUse) {
      const lbl = this.useBtn.querySelector('.tc-use-lbl');
      const prog = this.useBtn.querySelector('.tc-use-prog') as HTMLElement | null;
      if (lbl) {
        lbl.textContent =
          state.promptKind === 'npc'
            ? state.promptNpcAction === 'recruit'
              ? 'RECRUIT'
              : state.promptNpcAction === 'follow'
                ? 'ALLY'
                : 'TALK'
            : state.promptKind === 'vantage'
              ? 'HOLD CLIMB'
              : state.promptKind === 'container'
                ? 'HOLD LOOT'
                : state.promptKind === 'extract'
                  ? 'HOLD EVAC'
                  : state.promptKind === 'swap'
                    ? 'SWAP'
                    : 'DOOR';
      }
      if (prog) {
        const pct = Math.max(0, Math.min(100, state.promptProgress * 100));
        prog.style.width = `${pct}%`;
      }
    }

    const showFast = state.promptKind === 'container';
    this.fastBtn.classList.toggle('hidden', !showFast);
    if (!showFast && this.fastPointerId !== null) {
      this.fastPointerId = null;
      this.fastInteractHeld = false;
      this.fastBtn.classList.remove('pressed');
      this.interactHeld = this.usePointerId !== null;
    }
  }

  public clearFrame(): void {
    this.meleePressed = false;
    this.shootPressed = false;
    this.hipfirePressed = false;
    this.cancelAimPressed = false;
    this.releaseAimAngle = null;
    this.parryPressed = false;
    this.dodgePressed = false;
    this.finisherPressed = false;
    this.interactPressed = false;
    this.crouchPressed = false;
    this.flashlightPressed = false;
    this.reloadPressed = false;
    this.throwPressed = false;
  }

  public reset(): void {
    this.resetMoveStick();
    this.resetAimStick();
    this.usePointerId = null;
    this.fastPointerId = null;
    this.interactHeld = false;
    this.fastInteractHeld = false;
    this.hipfireHeld = false;
    this.container.querySelectorAll('.pressed').forEach((el) => el.classList.remove('pressed'));
    this.clearFrame();
  }

  public destroy(): void {
    this.reset();
    this.container.removeEventListener('contextmenu', this.preventDefaultHandler);
    this.container.removeEventListener('touchstart', this.preventDefaultHandler);
    window.removeEventListener('blur', this.onWindowBlur);
    this.container.remove();
  }
}
