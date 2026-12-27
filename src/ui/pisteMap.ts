import type { AlpineTerrain } from '../world/terrain';
import type { LiftSystem } from '../world/lifts';
import type { RidingTelemetry } from '../core/types';
import { clamp } from '../core/noise';

export class PisteMapOverlay {
  public readonly el: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private terrainCanvas: HTMLCanvasElement;
  private terrain: AlpineTerrain;
  private lifts: LiftSystem;
  private open = false;
  private onTeleport: (wx: number, wz: number) => void;
  private foundEggs: string[] = [];

  constructor(
    terrain: AlpineTerrain,
    lifts: LiftSystem,
    onTeleport: (wx: number, wz: number) => void,
    foundEggs: string[],
  ) {
    this.terrain = terrain;
    this.lifts = lifts;
    this.onTeleport = onTeleport;
    this.foundEggs = foundEggs;

    this.el = document.createElement('div');
    this.el.className = 'piste-map-panel alpine-panel';
    this.el.hidden = true;
    this.el.innerHTML = `
      <div class="piste-map-header">
        <div>
          <h2 id="piste-map-title">${terrain.resort.name} — Live Piste Map</h2>
          <div class="hud-resort-name">Click anywhere on the map to drop in</div>
        </div>
        <button type="button" id="close-piste-map" class="btn-icon">CLOSE [M]</button>
      </div>
      <canvas class="piste-map-canvas" width="720" height="520" aria-label="Interactive ski piste map"></canvas>
      <div class="piste-legend">
        <span class="legend-item"><i class="piste-dot" style="background:#22c55e"></i>Green</span>
        <span class="legend-item"><i class="piste-dot" style="background:#2563eb"></i>Blue</span>
        <span class="legend-item"><i class="piste-dot" style="background:#dc2626"></i>Red</span>
        <span class="legend-item"><i class="piste-dot" style="background:#111827"></i>Black</span>
        <span class="legend-item"><i class="piste-dot" style="background:#f59e0b"></i>Snowpark</span>
        <span class="legend-item"><i class="piste-dot" style="background:#06b6d4"></i>Freeride / Glacier</span>
        <span class="legend-item"><strong style="color:#ff5e1a">━</strong> Lifts (live)</span>
      </div>
    `;

    this.canvas = this.el.querySelector('canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.terrainCanvas = this.bakeContourBackground(terrain);

    this.el.querySelector('#close-piste-map')!.addEventListener('click', () => this.setOpen(false));
    this.canvas.addEventListener('click', (e) => this.handleClick(e));
  }

  public setResort(terrain: AlpineTerrain, lifts: LiftSystem, foundEggs: string[]): void {
    this.terrain = terrain;
    this.lifts = lifts;
    this.foundEggs = foundEggs;
    this.terrainCanvas = this.bakeContourBackground(terrain);
    const title = this.el.querySelector('#piste-map-title');
    if (title) title.textContent = `${terrain.resort.name} — Live Piste Map`;
  }

  public updateFoundEggs(eggs: string[]): void {
    this.foundEggs = eggs;
  }

  public isOpen(): boolean {
    return this.open;
  }

  public setOpen(open: boolean): void {
    this.open = open;
    this.el.hidden = !open;
  }

  public toggle(): boolean {
    this.setOpen(!this.open);
    return this.open;
  }

  private bakeContourBackground(terrain: AlpineTerrain): HTMLCanvasElement {
    const w = 720;
    const h = 520;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    const maxY = terrain.resort.verticalScaleM;

    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        const wx = ((px / w) * 2 - 1) * terrain.halfSize;
        const wz = ((py / h) * 2 - 1) * terrain.halfSize;
        const elev = terrain.getHeightAt(wx, wz);
        const norm = clamp(elev / maxY, 0, 1);
        const eRight = terrain.getHeightAt(wx + 10, wz);
        const slopeShade = clamp((elev - eRight) * 0.08, -0.22, 0.22);

        // Crisp alpine topographic blue-white shading
        let r = 24 + norm * 165 + slopeShade * 90;
        let g = 42 + norm * 168 + slopeShade * 95;
        let b = 68 + norm * 168 + slopeShade * 80;

        // Crisp contour rings every 200 m feel
        const contour = Math.abs(((norm * 14) % 1) - 0.5);
        if (contour < 0.035) {
          r -= 24;
          g -= 20;
          b -= 14;
        }

        const idx = (py * w + px) * 4;
        img.data[idx] = clamp(r, 0, 255);
        img.data[idx + 1] = clamp(g, 0, 255);
        img.data[idx + 2] = clamp(b, 0, 255);
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  private worldToMap(wx: number, wz: number): [number, number] {
    const x = ((wx / this.terrain.halfSize) * 0.5 + 0.5) * this.canvas.width;
    const y = ((wz / this.terrain.halfSize) * 0.5 + 0.5) * this.canvas.height;
    return [x, y];
  }

  private handleClick(e: MouseEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    const u = (e.clientX - rect.left) / rect.width;
    const v = (e.clientY - rect.top) / rect.height;
    const wx = clamp((u * 2 - 1) * this.terrain.halfSize, -this.terrain.halfSize * 0.88, this.terrain.halfSize * 0.88);
    const wz = clamp((v * 2 - 1) * this.terrain.halfSize, -this.terrain.halfSize * 0.88, this.terrain.halfSize * 0.88);
    this.onTeleport(wx, wz);
    this.setOpen(false);
  }

  public render(telemetry: RidingTelemetry): void {
    if (!this.open) return;
    const ctx = this.ctx;
    ctx.drawImage(this.terrainCanvas, 0, 0);

    // Pistes
    const polylines = this.terrain.getPisteWorldPolylines();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const { piste, worldPts } of polylines) {
      ctx.beginPath();
      worldPts.forEach((p, i) => {
        const [x, y] = this.worldToMap(p.x, p.z);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });

      const color = this.terrain.getDifficultyColor(piste.difficulty);
      ctx.setLineDash(piste.difficulty === 'freeride' || piste.difficulty === 'park' ? [6, 5] : []);
      ctx.strokeStyle = piste.difficulty === 'black' ? '#e2e8f0' : 'rgba(10,16,28,0.65)';
      ctx.lineWidth = piste.difficulty === 'black' ? 6 : 5;
      ctx.stroke();

      ctx.strokeStyle = color;
      ctx.lineWidth = 3.2;
      ctx.stroke();
      ctx.setLineDash([]);

      // Label midway
      const mid = worldPts[Math.floor(worldPts.length * 0.45)];
      const [lx, ly] = this.worldToMap(mid.x, mid.z);
      ctx.font = '600 10px "Space Grotesk", sans-serif';
      ctx.fillStyle = '#090f1a';
      ctx.fillText(piste.name, lx + 5, ly + 4);
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(piste.name, lx + 4, ly + 3);
    }

    // Lifts + live carrier dots
    for (const lift of this.lifts.lifts) {
      const [bx, by] = this.worldToMap(lift.bottomPos.x, lift.bottomPos.z);
      const [tx, ty] = this.worldToMap(lift.topPos.x, lift.topPos.z);
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(tx, ty);
      ctx.strokeStyle = lift.def.isIconic ? '#ff5e1a' : '#f8fafc';
      ctx.lineWidth = lift.def.isIconic ? 2.6 : 1.7;
      ctx.stroke();

      // Stations
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(bx - 4, by - 4, 8, 8);
      ctx.fillRect(tx - 4, ty - 4, 8, 8);
      ctx.strokeStyle = '#ff5e1a';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(bx - 4, by - 4, 8, 8);
      ctx.strokeRect(tx - 4, ty - 4, 8, 8);

      // Moving carriers
      for (const c of lift.carriers) {
        const [cx, cy] = this.worldToMap(c.mesh.position.x, c.mesh.position.z);
        ctx.beginPath();
        ctx.arc(cx, cy, lift.def.isIconic ? 3.5 : 2.1, 0, Math.PI * 2);
        ctx.fillStyle = lift.def.color;
        ctx.fill();
      }
    }

    // Peaks
    ctx.textAlign = 'center';
    for (const pk of this.terrain.resort.peaks) {
      if (pk.isBackdrop) continue;
      const [px, py] = this.worldToMap(pk.x * this.terrain.halfSize, pk.z * this.terrain.halfSize);
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.fillText(`▲ ${pk.name}`, px, py - 5);
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillStyle = '#38bdf8';
      ctx.fillText(`${pk.elevationM}m`, px, py + 7);
    }

    // Valley towns & restaurants
    for (const town of this.terrain.resort.towns) {
      const [tx, ty] = this.worldToMap(town.x * this.terrain.halfSize, town.z * this.terrain.halfSize);
      ctx.fillStyle = town.isRestaurant ? '#f59e0b' : '#cbd5e1';
      ctx.beginPath();
      ctx.arc(tx, ty, town.isRestaurant ? 4 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '600 9.5px "Space Grotesk", sans-serif';
      ctx.fillStyle = town.isRestaurant ? '#fde68a' : '#e2e8f0';
      ctx.fillText(town.isRestaurant ? (town.hasMusic ? `♫ ${town.name}` : `☕ ${town.name}`) : town.name, tx, ty + 13);
    }

    // Speed-trap radars
    for (const r of this.terrain.resort.radars) {
      const [rx, ry] = this.worldToMap(r.x * this.terrain.halfSize, r.z * this.terrain.halfSize);
      ctx.fillStyle = '#ff5e1a';
      ctx.font = 'bold 10px monospace';
      ctx.fillText('⚡', rx, ry + 3);
    }

    // Discovered easter eggs
    for (const feat of this.terrain.resort.features) {
      if (feat.kind === 'igloo' || feat.kind === 'yeti' || feat.kind === 'altiport' || feat.kind === 'skybox') {
        const [ex, ey] = this.worldToMap(feat.x * this.terrain.halfSize, feat.z * this.terrain.halfSize);
        const found = this.foundEggs.includes(feat.id);
        ctx.fillStyle = found ? '#22c55e' : 'rgba(255,255,255,0.45)';
        ctx.font = 'bold 10px monospace';
        ctx.fillText(found ? `★ ${feat.name}` : '?', ex, ey + 3);
      }
    }

    // Rider live beacon arrow
    const [px, py] = this.worldToMap(telemetry.worldX, telemetry.worldZ);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-telemetry.headingRad);
    ctx.fillStyle = '#ff5e1a';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 9);
    ctx.lineTo(-6, -6);
    ctx.lineTo(0, -3);
    ctx.lineTo(6, -6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.textAlign = 'left';
  }
}
