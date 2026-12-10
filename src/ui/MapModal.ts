import type { FogOfWar } from '../systems/FogOfWar';
import type { CommunityState, NPCSurvivor, PlagueHeart, Survivor } from '../types/game';
import type { WorldData } from '../world/TileMap';

export class MapModal {
  private modal: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private statsEl: HTMLElement;
  private onClose: () => void;
  public isOpen = false;

  constructor(root: HTMLElement, onClose: () => void) {
    this.onClose = onClose;
    this.modal = document.createElement('div');
    this.modal.id = 'map-modal';
    this.modal.className = 'modal-backdrop hidden';
    this.modal.innerHTML = `
      <div class="map-card panel">
        <div class="map-header">
          <div>
            <div class="eyebrow">VALLEY RECONNAISSANCE & FOG OF WAR</div>
            <h2>DEADFALL VALLEY — TACTICAL MAP</h2>
          </div>
          <div class="map-stats" id="map-stats"></div>
          <button id="btn-map-close" class="hud-btn" type="button">Close<span class="key-hint"> [M]</span></button>
        </div>
        <div class="map-canvas-wrap">
          <canvas id="tactical-map-canvas" width="840" height="630"></canvas>
        </div>
        <div class="map-legend">
          <span><i style="background:#10b981"></i>Evac / Start</span>
          <span><i style="background:#38bdf8"></i>Military</span>
          <span><i style="background:#f59e0b"></i>Unsurveyed Tower</span>
          <span><i style="background:#2dd4bf"></i>Surveyed Tower</span>
          <span><i style="background:#facc15"></i>Loot</span>
          <span><i style="background:#e11d48"></i>Plague Heart</span>
          <span><i style="background:#ef4444"></i>Hostile</span>
          <span><i style="background:#e2e8f0"></i>You</span>
        </div>
      </div>
    `;
    root.appendChild(this.modal);

    this.canvas = this.modal.querySelector('#tactical-map-canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.statsEl = this.modal.querySelector('#map-stats')!;
    this.modal.querySelector('#btn-map-close')!.addEventListener('click', () => this.onClose());
  }

  public setOpen(
    open: boolean,
    world?: WorldData,
    player?: Survivor,
    community?: CommunityState,
    fog?: FogOfWar,
    plagueHearts?: PlagueHeart[],
    npcs: NPCSurvivor[] = [],
    timeSeconds = 0,
  ): void {
    this.isOpen = open;
    this.modal.classList.toggle('hidden', !open);
    if (open && world && player && community && fog && plagueHearts) {
      this.render(world, player, community, fog, plagueHearts, npcs, timeSeconds);
    }
  }

  public render(
    world: WorldData,
    player: Survivor,
    community: CommunityState,
    fog: FogOfWar,
    plagueHearts: PlagueHeart[],
    npcs: NPCSurvivor[] = [],
    timeSeconds = 0,
  ): void {
    const explored = fog.getExploredPercent();
    const ez = world.extractionZone;
    const evacDx = ez.pos.x - player.pos.x;
    const evacDy = ez.pos.y - player.pos.y;
    const evacM = Math.max(0, Math.round(Math.hypot(evacDx, evacDy) / 10));
    const ns = evacDy > 140 ? 'S' : evacDy < -140 ? 'N' : '';
    const ew = evacDx > 140 ? 'E' : evacDx < -140 ? 'W' : '';
    const evacLabel =
      ez.state === 'ready' || ez.state === 'extracted'
        ? 'EVAC READY!'
        : ez.state === 'holding'
          ? `HOLDING (${Math.ceil(ez.holdTimer)}s)`
          : `${evacM}m ${ns}${ew}`.trim();

    this.statsEl.innerHTML = `
      <span class="map-stat-pill">Explored: <strong>${explored}%</strong></span>
      <span class="map-stat-pill teal">Evac: <strong>${evacLabel}</strong></span>
      <span class="map-stat-pill">Towers: <strong>${community.vantagePointsSurveyed} / ${community.vantagePointsTotal}</strong></span>
    `;

    const ctx = this.ctx;
    const mw = this.canvas.width;
    const mh = this.canvas.height;
    const sx = mw / world.width;
    const sy = mh / world.height;

    // Base valley ground
    ctx.fillStyle = '#141e17';
    ctx.fillRect(0, 0, mw, mh);

    // Subtle sector grid (800px sectors for 9600x7200)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x < world.width; x += 800) {
      ctx.moveTo(x * sx, 0);
      ctx.lineTo(x * sx, mh);
    }
    for (let y = 0; y < world.height; y += 800) {
      ctx.moveTo(0, y * sy);
      ctx.lineTo(mw, y * sy);
    }
    ctx.stroke();

    // Biome regions
    for (const bp of world.biomePatches) {
      ctx.save();
      ctx.translate(bp.x * sx, bp.y * sy);
      ctx.rotate(bp.rot);
      ctx.fillStyle = bp.color;
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.ellipse(0, 0, bp.rx * sx, bp.ry * sy, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Water Bodies (River & Marsh Ponds)
    for (const wb of world.waterBodies) {
      if (wb.kind === 'pond' && wb.points.length >= 1) {
        const c = wb.points[0];
        const rx = (wb.width ?? 120) * sx;
        const ry = (wb.points[1] ? wb.points[1].y : (wb.width ?? 120) * 0.75) * sy;
        ctx.fillStyle = '#1b495c';
        ctx.beginPath();
        ctx.ellipse(c.x * sx, c.y * sy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (wb.points.length >= 2) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(wb.points[0].x * sx, wb.points[0].y * sy);
        for (let i = 1; i < wb.points.length; i++) {
          ctx.lineTo(wb.points[i].x * sx, wb.points[i].y * sy);
        }
        ctx.strokeStyle = '#1b495c';
        ctx.lineWidth = Math.max(4, (wb.width ?? 150) * sx);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Curved Road Paths, Trails, Rail & Boardwalks
    for (const rp of world.roadPaths) {
      if (rp.points.length < 2) continue;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(rp.points[0].x * sx, rp.points[0].y * sy);
      for (let i = 1; i < rp.points.length - 1; i++) {
        const mx = ((rp.points[i].x + rp.points[i + 1].x) * 0.5) * sx;
        const my = ((rp.points[i].y + rp.points[i + 1].y) * 0.5) * sy;
        ctx.quadraticCurveTo(rp.points[i].x * sx, rp.points[i].y * sy, mx, my);
      }
      const last = rp.points[rp.points.length - 1];
      ctx.lineTo(last.x * sx, last.y * sy);
      ctx.strokeStyle =
        rp.kind === 'rail'
          ? '#645448'
          : rp.kind === 'boardwalk'
            ? '#7c5f43'
            : rp.kind === 'dirt'
              ? '#6e5c45'
              : '#363d47';
      ctx.lineWidth = Math.max(2, rp.width * sx);
      ctx.stroke();
      ctx.restore();
    }

    // Bridges
    ctx.fillStyle = '#927352';
    for (const br of world.bridges) {
      ctx.fillRect(br.x * sx, br.y * sy, br.w * sx, br.h * sy);
    }

    // Rect Roads
    ctx.fillStyle = '#2b323b';
    for (const r of world.roads) {
      ctx.fillRect(r.x * sx, r.y * sy, r.w * sx, r.h * sy);
    }

    // Buildings (only revealed buildings appear clearly)
    for (const b of world.buildings) {
      const cx = b.bounds.x + b.bounds.w * 0.5;
      const cy = b.bounds.y + b.bounds.h * 0.5;
      const revealed = fog.isRevealed(cx, cy);
      if (!revealed) continue;

      ctx.fillStyle =
        b.kind === 'start'
          ? '#2c6b4d'
          : b.kind === 'warehouse'
            ? '#70242c'
            : b.cleared
              ? '#334155'
              : '#4b5563';
      ctx.fillRect(b.bounds.x * sx, b.bounds.y * sy, b.bounds.w * sx, b.bounds.h * sy);
      ctx.strokeStyle = b.kind === 'start' ? '#6ee7b7' : '#94a3b8';
      ctx.lineWidth = 1;
      ctx.strokeRect(b.bounds.x * sx, b.bounds.y * sy, b.bounds.w * sx, b.bounds.h * sy);

      // Building short label
      ctx.font = '700 9px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(241, 245, 249, 0.88)';
      ctx.fillText(b.roofLabel.split(' — ')[0], cx * sx, cy * sy - 6);
    }

    // Unsearched containers in revealed areas
    ctx.fillStyle = '#facc15';
    for (const c of world.containers) {
      if (c.searched) continue;
      if (!fog.isRevealed(c.pos.x, c.pos.y)) continue;
      ctx.beginPath();
      ctx.arc(c.pos.x * sx, c.pos.y * sy, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Revealed Plague Hearts
    for (const ph of plagueHearts) {
      if (ph.destroyed) continue;
      if (!fog.isRevealed(ph.pos.x, ph.pos.y)) continue;
      ctx.fillStyle = '#e11d48';
      ctx.beginPath();
      ctx.arc(ph.pos.x * sx, ph.pos.y * sy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fda4af';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Composite Fog of War mask over unexplored terrain
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(fog.fogCanvas, 0, 0, mw, mh);
    ctx.restore();

    // Draw Vantage Points ABOVE Fog of War so players can navigate to liberate them!
    const pulse = 0.5 + 0.5 * Math.sin(timeSeconds * 4.5);
    for (const vp of world.vantagePoints) {
      const vx = vp.pos.x * sx;
      const vy = vp.pos.y * sy;
      const rr = vp.revealRadius * sx;

      ctx.save();
      if (vp.surveyed) {
        ctx.strokeStyle = 'rgba(45, 212, 191, 0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(vx, vy, rr, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#14b8a6';
        ctx.beginPath();
        ctx.arc(vx, vy, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#99f6e4';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        // Dashed preview of sector radius to liberate
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.26)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(vx, vy, rr, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Pulsing beacon ring
        ctx.strokeStyle = `rgba(251, 191, 36, ${0.35 + pulse * 0.55})`;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(vx, vy, 7 + pulse * 5, 0, Math.PI * 2);
        ctx.stroke();

        // Tower diamond
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.moveTo(vx, vy - 6);
        ctx.lineTo(vx + 6, vy);
        ctx.lineTo(vx, vy + 6);
        ctx.lineTo(vx - 6, vy);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#fef3c7';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      ctx.font = '700 9px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = vp.surveyed ? '#99f6e4' : '#fde68a';
      ctx.fillText(vp.name, vx, vy + 15);
      ctx.restore();
    }

    // Revealed NPC Factions (Civilians, Military, Hostile Militia, Community)
    for (const n of npcs) {
      if (!n.alive) continue;
      if (!fog.isRevealed(n.pos.x, n.pos.y) && n.faction !== 'community') continue;
      const nx = n.pos.x * sx;
      const ny = n.pos.y * sy;
      ctx.fillStyle =
        n.faction === 'militia' || n.hostileToPlayer
          ? '#ef4444'
          : n.faction === 'military'
            ? '#38bdf8'
            : '#34d399';
      ctx.beginPath();
      ctx.arc(nx, ny, n.faction === 'militia' || n.hostileToPlayer ? 3.8 : 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // NW Start beacon
    const startX = world.startSpawn.x * sx;
    const startY = world.startSpawn.y * sy;
    ctx.save();
    ctx.fillStyle = '#34d399';
    ctx.beginPath();
    ctx.arc(startX, startY, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '700 8px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#a7f3d0';
    ctx.fillText('START', startX, startY - 8);

    // SE Extraction Helipad beacon ABOVE Fog of War
    const ex = ez.pos.x * sx;
    const ey = ez.pos.y * sy;
    ctx.strokeStyle = `rgba(16, 185, 129, ${(0.45 + pulse * 0.5).toFixed(2)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ex, ey, 8 + pulse * 6, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#10b981';
    ctx.fillRect(ex - 6, ey - 6, 12, 12);
    ctx.strokeStyle = '#ecfdf5';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(ex - 6, ey - 6, 12, 12);

    ctx.font = '800 9px Inter, sans-serif';
    ctx.fillStyle = '#6ee7b7';
    ctx.fillText('EVAC', ex, ey - 10);
    ctx.restore();

    // Player directional arrow
    ctx.save();
    ctx.translate(player.pos.x * sx, player.pos.y * sy);
    ctx.rotate(player.angle);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(-5, -4.5);
    ctx.lineTo(-5, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }
}
