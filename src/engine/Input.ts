import type { Vec2 } from '../types/game';
import type { ControlMode } from '../systems/SaveSystem';

export type ActiveInputMode = 'desktop' | 'touch' | 'gamepad';

export class Input {
  private downKeys = new Set<string>();
  private justPressedKeys = new Set<string>();
  private mouseButtonsDown = new Set<number>();
  private mouseButtonsJustPressed = new Set<number>();
  public mouseScreen: Vec2 = { x: 0, y: 0 };
  public hasMouseMoved = false;
  public isTouchMode = false;
  public isGamepadMode = false;

  private canvas: HTMLCanvasElement;
  private isCoarsePrimary = false;
  private controlMode: ControlMode = 'auto';
  private lastTouchTimestamp = 0;
  private touchModeListeners = new Set<(active: boolean) => void>();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;

    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const noHover = window.matchMedia?.('(hover: none)').matches ?? false;
    this.isCoarsePrimary = coarse && noHover;
    const initialTouch = coarse || (noHover && navigator.maxTouchPoints > 0);
    this.setTouchMode(initialTouch);

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('touchstart', this.onTouchStart, { passive: true });
    window.addEventListener('pointerdown', this.onPointerEvent, { passive: true });
    window.addEventListener('pointermove', this.onPointerEvent, { passive: true });
    canvas.addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  public get activeMode(): ActiveInputMode {
    if (this.isGamepadMode) return 'gamepad';
    return this.isTouchMode ? 'touch' : 'desktop';
  }

  public setControlMode(mode: ControlMode): void {
    this.controlMode = mode;
    if (mode === 'touch') {
      this.setGamepadMode(false);
      this.setTouchMode(true);
    } else if (mode === 'desktop') {
      this.setGamepadMode(false);
      this.setTouchMode(false);
    } else {
      const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
      const noHover = window.matchMedia?.('(hover: none)').matches ?? false;
      this.isCoarsePrimary = coarse && noHover;
      const initialTouch = coarse || (noHover && navigator.maxTouchPoints > 0);
      this.setTouchMode(initialTouch);
    }
  }

  public setGamepadMode(active: boolean): void {
    if (this.controlMode === 'touch' && active) return;
    if (this.isGamepadMode === active) return;
    this.isGamepadMode = active;
    document.body.classList.toggle('gamepad-mode', active);
    if (active && this.controlMode === 'auto') {
      this.setTouchMode(false);
    }
  }

  public onTouchModeChange(cb: (active: boolean) => void): () => void {
    this.touchModeListeners.add(cb);
    return () => {
      this.touchModeListeners.delete(cb);
    };
  }

  private setTouchMode(active: boolean): void {
    const changed = this.isTouchMode !== active;
    this.isTouchMode = active;
    document.body.classList.toggle('touch-mode', active);
    if (active) {
      this.downKeys.clear();
      this.justPressedKeys.clear();
      this.mouseButtonsDown.clear();
      this.mouseButtonsJustPressed.clear();
    }
    if (changed) {
      for (const cb of this.touchModeListeners) {
        cb(active);
      }
    }
  }

  private onTouchStart = (): void => {
    this.lastTouchTimestamp = performance.now();
    this.setGamepadMode(false);
    if (this.controlMode === 'auto') {
      this.setTouchMode(true);
    }
  };

  private onPointerEvent = (e: PointerEvent): void => {
    const now = performance.now();
    if (e.pointerType === 'touch') {
      this.lastTouchTimestamp = now;
      this.setGamepadMode(false);
      if (this.controlMode === 'auto') {
        this.setTouchMode(true);
      }
    } else if (
      this.controlMode === 'auto' &&
      e.pointerType === 'mouse' &&
      !this.isCoarsePrimary &&
      now - this.lastTouchTimestamp > 700
    ) {
      this.setTouchMode(false);
    }
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const now = performance.now();
    this.setGamepadMode(false);
    if (this.controlMode === 'auto' && !this.isCoarsePrimary && now - this.lastTouchTimestamp > 700) {
      this.setTouchMode(false);
    }
    if (this.isTouchMode) return;
    const code = e.code;
    if (code === 'Tab' || code === 'Space') {
      e.preventDefault();
    }
    if (!this.downKeys.has(code)) {
      this.justPressedKeys.add(code);
    }
    this.downKeys.add(code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.downKeys.delete(e.code);
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (this.isTouchMode || performance.now() - this.lastTouchTimestamp < 700) return;
    this.setGamepadMode(false);
    const rect = this.canvas.getBoundingClientRect();
    this.mouseScreen.x = e.clientX - rect.left;
    this.mouseScreen.y = e.clientY - rect.top;
    this.hasMouseMoved = true;
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (this.isTouchMode || performance.now() - this.lastTouchTimestamp < 700) return;
    this.setGamepadMode(false);
    const rect = this.canvas.getBoundingClientRect();
    this.mouseScreen.x = e.clientX - rect.left;
    this.mouseScreen.y = e.clientY - rect.top;
    this.hasMouseMoved = true;
    if (!this.mouseButtonsDown.has(e.button)) {
      this.mouseButtonsJustPressed.add(e.button);
    }
    this.mouseButtonsDown.add(e.button);
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (this.isTouchMode || performance.now() - this.lastTouchTimestamp < 700) {
      this.mouseButtonsDown.clear();
      return;
    }
    this.mouseButtonsDown.delete(e.button);
  };

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private onBlur = (): void => {
    this.downKeys.clear();
    this.justPressedKeys.clear();
    this.mouseButtonsDown.clear();
    this.mouseButtonsJustPressed.clear();
  };

  public isDown(code: string): boolean {
    return !this.isTouchMode && this.downKeys.has(code);
  }

  public wasPressed(code: string): boolean {
    return !this.isTouchMode && this.justPressedKeys.has(code);
  }

  public isMouseDown(button: number): boolean {
    return !this.isTouchMode && this.mouseButtonsDown.has(button);
  }

  public wasMousePressed(button: number): boolean {
    return !this.isTouchMode && this.mouseButtonsJustPressed.has(button);
  }

  public clearFrame(): void {
    this.justPressedKeys.clear();
    this.mouseButtonsJustPressed.clear();
  }

  public destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('touchstart', this.onTouchStart);
    window.removeEventListener('pointerdown', this.onPointerEvent);
    window.removeEventListener('pointermove', this.onPointerEvent);
    this.canvas.removeEventListener('mousemove', this.onMouseMove);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.touchModeListeners.clear();
  }
}
