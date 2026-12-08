import type { Vec2 } from '../types/game';

export class FogOfWar {
  public readonly worldWidth: number;
  public readonly worldHeight: number;
  public readonly cellSize = 40;
  public readonly cols: number;
  public readonly rows: number;
  private grid: Uint8Array;
  private revealedCount = 0;

  public readonly fogCanvas: HTMLCanvasElement;
  private fogCtx: CanvasRenderingContext2D;
  private readonly fogScale = 1 / 20; // 4800x3600 -> 240x180

  constructor(worldWidth: number, worldHeight: number) {
    this.worldWidth = worldWidth;
    this.worldHeight = worldHeight;
    this.cols = Math.ceil(worldWidth / this.cellSize);
    this.rows = Math.ceil(worldHeight / this.cellSize);
    this.grid = new Uint8Array(this.cols * this.rows);

    this.fogCanvas = document.createElement('canvas');
    this.fogCanvas.width = Math.ceil(worldWidth * this.fogScale);
    this.fogCanvas.height = Math.ceil(worldHeight * this.fogScale);
    const ctx = this.fogCanvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not create FogOfWar 2D context');
    }
    this.fogCtx = ctx;
    this.fillInitialFog();
  }

  private fillInitialFog(): void {
    const w = this.fogCanvas.width;
    const h = this.fogCanvas.height;
    const ctx = this.fogCtx;

    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(7, 11, 17, 0.96)';
    ctx.fillRect(0, 0, w, h);

    // Subtle dark tactical contour grid over unexplored regions
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 16) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = 0; y <= h; y += 16) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
  }

  public reset(homeCenter: Vec2): void {
    this.grid.fill(0);
    this.revealedCount = 0;
    this.fillInitialFog();
    this.revealCircle(homeCenter.x, homeCenter.y, 440);
  }

  public revealCircle(worldX: number, worldY: number, radius: number): void {
    const minC = Math.max(0, Math.floor((worldX - radius) / this.cellSize));
    const maxC = Math.min(this.cols - 1, Math.floor((worldX + radius) / this.cellSize));
    const minR = Math.max(0, Math.floor((worldY - radius) / this.cellSize));
    const maxR = Math.min(this.rows - 1, Math.floor((worldY + radius) / this.cellSize));
    const r2 = radius * radius;

    for (let r = minR; r <= maxR; r++) {
      const cy = (r + 0.5) * this.cellSize;
      const dy = cy - worldY;
      for (let c = minC; c <= maxC; c++) {
        const idx = r * this.cols + c;
        if (this.grid[idx] === 1) continue;
        const cx = (c + 0.5) * this.cellSize;
        const dx = cx - worldX;
        if (dx * dx + dy * dy <= r2) {
          this.grid[idx] = 1;
          this.revealedCount++;
        }
      }
    }

    // Punch feathered clearing on offscreen fogCanvas
    const fx = worldX * this.fogScale;
    const fy = worldY * this.fogScale;
    const fr = radius * this.fogScale;

    const ctx = this.fogCtx;
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    const grad = ctx.createRadialGradient(fx, fy, fr * 0.68, fx, fy, fr);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.84, 'rgba(255, 255, 255, 0.86)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(fx, fy, fr, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  public isRevealed(worldX: number, worldY: number): boolean {
    const c = Math.max(0, Math.min(this.cols - 1, Math.floor(worldX / this.cellSize)));
    const r = Math.max(0, Math.min(this.rows - 1, Math.floor(worldY / this.cellSize)));
    return this.grid[r * this.cols + c] === 1;
  }

  public getExploredPercent(): number {
    return Math.round((this.revealedCount / this.grid.length) * 100);
  }

  public serializeGrid(): string {
    const byteLen = Math.ceil(this.grid.length / 8);
    const bytes = new Uint8Array(byteLen);
    for (let i = 0; i < this.grid.length; i++) {
      if (this.grid[i] === 1) {
        bytes[i >> 3] |= 1 << (i & 7);
      }
    }
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
  }

  public deserializeGrid(encoded: string): boolean {
    try {
      const bin = atob(encoded);
      const expectedBytes = Math.ceil(this.grid.length / 8);
      if (bin.length < expectedBytes) return false;

      this.grid.fill(0);
      this.revealedCount = 0;
      for (let i = 0; i < this.grid.length; i++) {
        const byte = bin.charCodeAt(i >> 3);
        if ((byte & (1 << (i & 7))) !== 0) {
          this.grid[i] = 1;
          this.revealedCount++;
        }
      }

      this.fillInitialFog();
      const ctx = this.fogCtx;
      const cellW = this.cellSize * this.fogScale;
      const cellH = this.cellSize * this.fogScale;

      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.filter = 'blur(2px)';
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          if (this.grid[r * this.cols + c] === 1) {
            ctx.rect(c * cellW, r * cellH, cellW + 0.5, cellH + 0.5);
          }
        }
      }
      ctx.fill();
      ctx.filter = 'none';
      ctx.restore();
      return true;
    } catch {
      return false;
    }
  }
}
