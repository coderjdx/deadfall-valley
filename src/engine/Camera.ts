import type { Vec2 } from '../types/game';

export class Camera {
  public pos: Vec2 = { x: 0, y: 0 };
  public width = 1280;
  public height = 720;
  private trauma = 0;
  private shakeOffset: Vec2 = { x: 0, y: 0 };

  public setViewport(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
  }

  public addShake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  public snapTo(target: Vec2, worldW: number, worldH: number): void {
    this.pos.x = target.x;
    this.pos.y = target.y;
    this.clamp(worldW, worldH);
  }

  public update(
    dt: number,
    target: Vec2,
    cursorWorld: Vec2,
    isAiming: boolean,
    worldW: number,
    worldH: number,
  ): void {
    const lookWeight = isAiming ? 0.24 : 0.1;
    const maxOffset = isAiming ? 160 : 75;
    let dx = (cursorWorld.x - target.x) * lookWeight;
    let dy = (cursorWorld.y - target.y) * lookWeight;
    const mag = Math.hypot(dx, dy);
    if (mag > maxOffset) {
      dx = (dx / mag) * maxOffset;
      dy = (dy / mag) * maxOffset;
    }

    const desiredX = target.x + dx;
    const desiredY = target.y + dy;
    const lerp = 1 - Math.exp(-8.5 * dt);
    this.pos.x += (desiredX - this.pos.x) * lerp;
    this.pos.y += (desiredY - this.pos.y) * lerp;
    this.clamp(worldW, worldH);

    if (this.trauma > 0) {
      const shake = this.trauma * this.trauma * 18;
      this.shakeOffset.x = (Math.random() * 2 - 1) * shake;
      this.shakeOffset.y = (Math.random() * 2 - 1) * shake;
      this.trauma = Math.max(0, this.trauma - dt * 2.4);
    } else {
      this.shakeOffset.x = 0;
      this.shakeOffset.y = 0;
    }
  }

  private clamp(worldW: number, worldH: number): void {
    const halfW = this.width * 0.5;
    const halfH = this.height * 0.5;
    if (worldW > this.width) {
      this.pos.x = Math.max(halfW, Math.min(worldW - halfW, this.pos.x));
    } else {
      this.pos.x = worldW * 0.5;
    }
    if (worldH > this.height) {
      this.pos.y = Math.max(halfH, Math.min(worldH - halfH, this.pos.y));
    } else {
      this.pos.y = worldH * 0.5;
    }
  }

  public get renderX(): number {
    return this.pos.x - this.width * 0.5 + this.shakeOffset.x;
  }

  public get renderY(): number {
    return this.pos.y - this.height * 0.5 + this.shakeOffset.y;
  }

  public screenToWorld(screen: Vec2): Vec2 {
    return {
      x: screen.x + this.pos.x - this.width * 0.5,
      y: screen.y + this.pos.y - this.height * 0.5,
    };
  }

  public worldToScreen(world: Vec2): Vec2 {
    return {
      x: world.x - this.renderX,
      y: world.y - this.renderY,
    };
  }
}
