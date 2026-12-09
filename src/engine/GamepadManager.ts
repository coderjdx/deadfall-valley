import type { Vec2 } from '../types/game';

/** Standard W3C Gamepad button indices (Xbox / PlayStation / Switch Pro / MFi). */
export const GP = {
  A: 0, // Cross / Bottom face
  B: 1, // Circle / Right face
  X: 2, // Square / Left face
  Y: 3, // Triangle / Top face
  LB: 4, // L1
  RB: 5, // R1
  LT: 6, // L2
  RT: 7, // R2
  VIEW: 8, // Back / Select / Share
  MENU: 9, // Start / Options
  L3: 10, // Left Stick click
  R3: 11, // Right Stick click
  UP: 12,
  DOWN: 13,
  LEFT: 14,
  RIGHT: 15,
} as const;

const BUTTON_COUNT = 16;
const MOVE_DEADZONE = 0.18;
const AIM_DEADZONE = 0.22;
const NAV_STICK_THRESHOLD = 0.55;
const NAV_INITIAL_DELAY = 0.28;
const NAV_REPEAT_INTERVAL = 0.13;

function applyRadialDeadzone(x: number, y: number, deadzone: number): Vec2 {
  const mag = Math.hypot(x, y);
  if (mag <= deadzone) return { x: 0, y: 0 };
  const scale = Math.min(1, (mag - deadzone) / (1 - deadzone)) / mag;
  return { x: x * scale, y: y * scale };
}

/**
 * Polls standard W3C Gamepads for twin-stick movement/aiming, button edges,
 * menu navigation repeat pulses, and dual-rumble haptic feedback.
 */
export class GamepadManager {
  public connected = false;
  public padName = '';
  public hasActivityThisFrame = false;

  public moveVec: Vec2 = { x: 0, y: 0 };
  public aimVec: Vec2 = { x: 0, y: 0 };
  public aimActive = false;
  public aimAngle: number | null = null;
  public sprintActive = false;

  public navDirX: -1 | 0 | 1 = 0;
  public navDirY: -1 | 0 | 1 = 0;

  private currButtons = new Array<boolean>(BUTTON_COUNT).fill(false);
  private prevButtons = new Array<boolean>(BUTTON_COUNT).fill(false);
  private activePadIndex: number | null = null;

  private heldNavX: -1 | 0 | 1 = 0;
  private heldNavY: -1 | 0 | 1 = 0;
  private navTimerX = 0;
  private navTimerY = 0;

  private onConnectionChange?: (connected: boolean, name: string) => void;

  constructor(onConnectionChange?: (connected: boolean, name: string) => void) {
    this.onConnectionChange = onConnectionChange;
    if (typeof window !== 'undefined') {
      window.addEventListener('gamepadconnected', this.onGamepadConnected);
      window.addEventListener('gamepaddisconnected', this.onGamepadDisconnected);
      this.pollConnectionSnapshot();
    }
  }

  private pickGamepad(): Gamepad | null {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return null;
    }
    const pads = navigator.getGamepads();
    let fallback: Gamepad | null = null;
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (!gp || !gp.connected) continue;
      if (gp.mapping === 'standard') return gp;
      if (!fallback) fallback = gp;
    }
    return fallback;
  }

  private pollConnectionSnapshot(): void {
    const gp = this.pickGamepad();
    this.connected = Boolean(gp);
    this.padName = gp?.id ?? '';
    this.activePadIndex = gp?.index ?? null;
  }

  private onGamepadConnected = (e: GamepadEvent): void => {
    const gp = e.gamepad;
    this.connected = true;
    this.padName = gp.id;
    this.activePadIndex = gp.index;
    this.onConnectionChange?.(true, gp.id);
  };

  private onGamepadDisconnected = (): void => {
    const next = this.pickGamepad();
    if (next) {
      this.connected = true;
      this.padName = next.id;
      this.activePadIndex = next.index;
      return;
    }
    this.reset();
    this.connected = false;
    this.padName = '';
    this.activePadIndex = null;
    this.onConnectionChange?.(false, '');
  };

  public poll(dt: number): void {
    this.hasActivityThisFrame = false;
    this.navDirX = 0;
    this.navDirY = 0;

    for (let i = 0; i < BUTTON_COUNT; i++) {
      this.prevButtons[i] = this.currButtons[i];
    }

    const gp = this.pickGamepad();
    if (!gp) {
      if (this.connected) {
        this.reset();
        this.connected = false;
        this.padName = '';
        this.activePadIndex = null;
      }
      return;
    }

    this.connected = true;
    this.padName = gp.id;
    this.activePadIndex = gp.index;

    for (let i = 0; i < BUTTON_COUNT; i++) {
      const btn = gp.buttons[i];
      let down = false;
      if (btn) {
        if (i === GP.LT) down = btn.value > 0.35 || btn.pressed;
        else if (i === GP.RT) down = btn.value > 0.42 || btn.pressed;
        else down = btn.pressed || btn.value > 0.5;
      }
      this.currButtons[i] = down;
      if (down || down !== this.prevButtons[i]) {
        this.hasActivityThisFrame = true;
      }
    }

    const rawLx = gp.axes[0] ?? 0;
    const rawLy = gp.axes[1] ?? 0;
    const rawRx = gp.axes[2] ?? 0;
    const rawRy = gp.axes[3] ?? 0;

    this.moveVec = applyRadialDeadzone(rawLx, rawLy, MOVE_DEADZONE);
    this.aimVec = applyRadialDeadzone(rawRx, rawRy, AIM_DEADZONE);

    const moveMag = Math.hypot(this.moveVec.x, this.moveVec.y);
    const aimMag = Math.hypot(this.aimVec.x, this.aimVec.y);

    if (moveMag > 0 || aimMag > 0) {
      this.hasActivityThisFrame = true;
    }

    this.aimActive = aimMag > 0;
    this.aimAngle = this.aimActive ? Math.atan2(this.aimVec.y, this.aimVec.x) : null;

    if (moveMag < 0.15) {
      this.sprintActive = false;
    } else if (this.wasPressed(GP.L3)) {
      this.sprintActive = !this.sprintActive;
    } else if (this.isDown(GP.L3)) {
      this.sprintActive = true;
    }

    // Menu D-pad + Left Stick directional pulse with repeat
    const dirX: -1 | 0 | 1 =
      this.currButtons[GP.LEFT] || rawLx < -NAV_STICK_THRESHOLD
        ? -1
        : this.currButtons[GP.RIGHT] || rawLx > NAV_STICK_THRESHOLD
          ? 1
          : 0;
    const dirY: -1 | 0 | 1 =
      this.currButtons[GP.UP] || rawLy < -NAV_STICK_THRESHOLD
        ? -1
        : this.currButtons[GP.DOWN] || rawLy > NAV_STICK_THRESHOLD
          ? 1
          : 0;

    if (dirX !== this.heldNavX) {
      this.heldNavX = dirX;
      this.navDirX = dirX;
      this.navTimerX = NAV_INITIAL_DELAY;
    } else if (dirX !== 0) {
      this.navTimerX -= dt;
      if (this.navTimerX <= 0) {
        this.navDirX = dirX;
        this.navTimerX = NAV_REPEAT_INTERVAL;
      }
    }

    if (dirY !== this.heldNavY) {
      this.heldNavY = dirY;
      this.navDirY = dirY;
      this.navTimerY = NAV_INITIAL_DELAY;
    } else if (dirY !== 0) {
      this.navTimerY -= dt;
      if (this.navTimerY <= 0) {
        this.navDirY = dirY;
        this.navTimerY = NAV_REPEAT_INTERVAL;
      }
    }
  }

  public isDown(button: number): boolean {
    return Boolean(this.currButtons[button]);
  }

  public wasPressed(button: number): boolean {
    return Boolean(this.currButtons[button] && !this.prevButtons[button]);
  }

  public rumble(durationMs: number, weakMagnitude: number, strongMagnitude: number): void {
    if (!this.connected || this.activePadIndex === null) return;
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return;
    try {
      const gp = navigator.getGamepads()[this.activePadIndex] as
        | (Gamepad & {
            vibrationActuator?: {
              playEffect?: (
                type: string,
                params: {
                  startDelay: number;
                  duration: number;
                  weakMagnitude: number;
                  strongMagnitude: number;
                },
              ) => Promise<void>;
            };
          })
        | null;
      void gp?.vibrationActuator?.playEffect?.('dual-rumble', {
        startDelay: 0,
        duration: durationMs,
        weakMagnitude: Math.max(0, Math.min(1, weakMagnitude)),
        strongMagnitude: Math.max(0, Math.min(1, strongMagnitude)),
      });
    } catch {
      // Ignore unsupported actuator errors
    }
  }

  public reset(): void {
    this.currButtons.fill(false);
    this.prevButtons.fill(false);
    this.moveVec = { x: 0, y: 0 };
    this.aimVec = { x: 0, y: 0 };
    this.aimActive = false;
    this.aimAngle = null;
    this.sprintActive = false;
    this.navDirX = 0;
    this.navDirY = 0;
    this.heldNavX = 0;
    this.heldNavY = 0;
    this.hasActivityThisFrame = false;
  }

  public destroy(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('gamepadconnected', this.onGamepadConnected);
      window.removeEventListener('gamepaddisconnected', this.onGamepadDisconnected);
    }
    this.reset();
  }
}
