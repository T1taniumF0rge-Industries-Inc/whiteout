import * as THREE from 'three';
import type { PisteDef, PisteDifficulty, ResortDef, SurfaceType, Vec2 } from '../core/types';
import { clamp, distToSegmentSq, lerp, SeededNoise2D, smoothstep } from '../core/noise';

export interface PisteSegment {
  piste: PisteDef;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  halfWidth: number;
}

export interface TerrainSample {
  height: number;
  normal: THREE.Vector3;
  surface: SurfaceType;
  piste: PisteDef | null;
  pisteBlend: number;
  elevationM: number;
  slopeDeg: number;
}

interface CrevasseSlot {
  x: number;
  z: number;
  angle: number;
  length: number;
  width: number;
}

function createSnowDetailTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e8eef5';
  ctx.fillRect(0, 0, size, size);

  // Subtle corduroy + micro crystal sparkle
  for (let y = 0; y < size; y++) {
    const groove = Math.sin((y / size) * Math.PI * 2 * 16) * 0.5 + 0.5;
    const alpha = 0.03 + groove * 0.04;
    ctx.fillStyle = `rgba(170, 195, 222, ${alpha})`;
    ctx.fillRect(0, y, size, 1);
  }
  const img = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 14;
    const sparkle = Math.random() > 0.992 ? 32 : 0;
    img.data[i] = clamp(img.data[i] + n + sparkle, 0, 255);
    img.data[i + 1] = clamp(img.data[i + 1] + n + sparkle, 0, 255);
    img.data[i + 2] = clamp(img.data[i + 2] + n + sparkle * 1.1, 0, 255);
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(60, 60);
  tex.needsUpdate = true;
  return tex;
}

export class AlpineTerrain {
  public readonly resort: ResortDef;
  public readonly halfSize: number;
  public readonly segments = 176;
  public readonly heights: Float32Array;
  public readonly mesh: THREE.Mesh;
  public readonly backdropGroup: THREE.Group;
  public readonly crevasses: CrevasseSlot[] = [];
  public readonly pisteSegments: PisteSegment[] = [];
  private readonly noise: SeededNoise2D;
  private readonly ridgeNoise: SeededNoise2D;
  private readonly pisteSamples: { piste: PisteDef; worldPts: Vec2[] }[] = [];
  private readonly snowAccumulation = { value: 0 }; // dynamic from snowfall weather
  private readonly maxTerrainY: number;

  constructor(resort: ResortDef) {
    this.resort = resort;
    this.halfSize = resort.worldSizeM * 0.5;
    this.noise = new SeededNoise2D(resort.seed);
    this.ridgeNoise = new SeededNoise2D(resort.seed + 7919);
    this.maxTerrainY = resort.verticalScaleM;

    // Precompute smooth piste polylines in world meters
    for (const piste of resort.pistes) {
      const curvePts = piste.points.map(
        (p) => new THREE.Vector3(p.x * this.halfSize, 0, p.z * this.halfSize),
      );
      const curve = new THREE.CatmullRomCurve3(curvePts, false, 'catmullrom', 0.45);
      const sampled = curve.getPoints(Math.max(18, piste.points.length * 8));
      const worldPts = sampled.map((v) => ({ x: v.x, z: v.z }));
      this.pisteSamples.push({ piste, worldPts });

      for (let i = 0; i < worldPts.length - 1; i++) {
        this.pisteSegments.push({
          piste,
          ax: worldPts[i].x,
          az: worldPts[i].z,
          bx: worldPts[i + 1].x,
          bz: worldPts[i + 1].z,
          halfWidth: piste.width * 0.5,
        });
      }
    }

    // Generate Chamonix crevasse fissures before heightfield carving
    for (const feat of resort.features) {
      if (feat.kind === 'crevasse_zone') {
        const cx = feat.x * this.halfSize;
        const cz = feat.z * this.halfSize;
        const r = feat.radius * this.halfSize;
        const count = 4;
        for (let i = 0; i < count; i++) {
          const offsetZ = ((i - (count - 1) * 0.5) / count) * r * 1.4;
          const offsetX = Math.sin(i * 2.7 + resort.seed) * r * 0.42;
          this.crevasses.push({
            x: cx + offsetX,
            z: cz + offsetZ,
            angle: 0.25 + Math.cos(i * 1.9) * 0.45,
            length: 44 + (i % 2) * 28,
            width: 8.5 + (i % 3) * 2.2,
          });
        }
      }
    }

    const vertsPerSide = this.segments + 1;
    this.heights = new Float32Array(vertsPerSide * vertsPerSide);

    const geometry = new THREE.PlaneGeometry(
      resort.worldSizeM,
      resort.worldSizeM,
      this.segments,
      this.segments,
    );
    geometry.rotateX(-Math.PI / 2);

    const pos = geometry.attributes.position as THREE.BufferAttribute;
    for (let iz = 0; iz < vertsPerSide; iz++) {
      for (let ix = 0; ix < vertsPerSide; ix++) {
        const idx = iz * vertsPerSide + ix;
        const wx = pos.getX(idx);
        const wz = pos.getZ(idx);
        const h = this.computeRawHeight(wx, wz);
        this.heights[idx] = h;
        pos.setY(idx, h);
      }
    }

    // Smooth pistes mildly so runs feel groomed and skiable with natural banking
    this.smoothPisteCorridors(vertsPerSide);

    for (let i = 0; i < this.heights.length; i++) {
      pos.setY(i, this.heights[i]);
    }
    geometry.computeVertexNormals();

    // Bake realistic vertex colors (snow, corduroy hint, glacier blue, granite rock, forest floor, crevasse depth)
    const normals = geometry.attributes.normal as THREE.BufferAttribute;
    const colors = new Float32Array(vertsPerSide * vertsPerSide * 3);
    const c = new THREE.Color();

    for (let i = 0; i < vertsPerSide * vertsPerSide; i++) {
      const wx = pos.getX(i);
      const wy = pos.getY(i);
      const wz = pos.getZ(i);
      const ny = normals.getY(i);
      const hNorm = clamp(wy / this.maxTerrainY, 0, 1);

      const { piste, blend } = this.queryPisteAt(wx, wz);
      const crev = this.queryCrevasseDepth(wx, wz);
      const nFine = this.noise.fbm(wx * 0.012, wz * 0.012, 3);

      // Base pristine snow albedo with slight elevation blue-shift
      c.setRGB(
        0.92 + hNorm * 0.05 + nFine * 0.03,
        0.94 + hNorm * 0.04 + nFine * 0.025,
        0.98 + hNorm * 0.02,
      );

      // High-alpine glacial ice tint
      if (resort.glacierHeightNorm !== undefined && hNorm > resort.glacierHeightNorm - 0.14) {
        const gMask = smoothstep(resort.glacierHeightNorm - 0.12, resort.glacierHeightNorm + 0.12, hNorm);
        const gNoise = smoothstep(-0.2, 0.45, this.ridgeNoise.fbm(wx * 0.008, wz * 0.008, 3));
        c.lerp(new THREE.Color('#b6e0f5'), gMask * gNoise * 0.48);
      }

      // Forest/alpine moss hints near valley edges
      if (hNorm < resort.treeLineNorm - 0.04 && blend < 0.25 && ny > 0.78) {
        const forestShade = smoothstep(resort.treeLineNorm, 0.08, hNorm) * (1 - blend * 2.5);
        const patch = smoothstep(0.05, 0.42, nFine);
        c.lerp(new THREE.Color('#c8d5cc'), forestShade * patch * 0.28);
      }

      // Groomed piste corduroy tint (super clean crisp white with subtle blue sheen)
      if (piste && blend > 0.02) {
        if (piste.difficulty === 'park') {
          c.lerp(new THREE.Color('#e8f1ff'), blend * 0.65);
        } else if (piste.surfaceBias === 'glacier') {
          c.lerp(new THREE.Color('#cbe8f6'), blend * 0.62);
        } else if (piste.surfaceBias === 'ice') {
          c.lerp(new THREE.Color('#d4e8f7'), blend * 0.58);
        } else if (piste.difficulty !== 'freeride') {
          const corduroy = (Math.sin(wx * 0.9 + wz * 0.4) * 0.5 + 0.5) * 0.035;
          c.lerp(new THREE.Color(0.95 - corduroy, 0.97 - corduroy * 0.5, 1.0), blend * 0.75);
        }
      }

      // Exposed striated alpine granite cliff rock on steep faces
      const rockMask = smoothstep(resort.rockSlopeThreshold + 0.08, resort.rockSlopeThreshold - 0.14, ny);
      if (rockMask > 0.01 && blend < 0.65) {
        const rockTint = nFine > 0 ? new THREE.Color('#5a6470') : new THREE.Color('#3f4854');
        const strata = Math.sin(wy * 0.18 + nFine * 4.5) * 0.06;
        rockTint.offsetHSL(0, 0, strata);
        c.lerp(rockTint, rockMask * (1 - blend * 0.85));
      }

      // Dramatic glowing blue crevasse depths
      if (crev > 0.05) {
        const deepBlue = new THREE.Color('#0c4a6e');
        const cyanWall = new THREE.Color('#38bdf8');
        c.lerp(crev > 0.5 ? deepBlue : cyanWall, clamp(crev * 1.15, 0, 0.96));
      }

      // Gentle edge dark rock/snow fade to blend into backdrop ring
      const edgeDist = Math.max(Math.abs(wx), Math.abs(wz)) / this.halfSize;
      if (edgeDist > 0.88) {
        c.lerp(new THREE.Color('#b8cbe0'), smoothstep(0.88, 1.0, edgeDist) * 0.5);
      }

      colors[i * 3] = clamp(c.r, 0, 1);
      colors[i * 3 + 1] = clamp(c.g, 0, 1);
      colors[i * 3 + 2] = clamp(c.b, 0, 1);
    }

    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const snowTex = createSnowDetailTexture();
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: snowTex,
      roughness: 0.72,
      metalness: 0.04,
      flatShading: false,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.name = `terrain-${resort.id}`;

    this.backdropGroup = this.buildBackdropMountains();
  }

  private computeRawHeight(wx: number, wz: number): number {
    const nx = wx / this.halfSize; // [-1..1]
    const nz = wz / this.halfSize; // [-1..1]

    // Broad north-to-south alpine slope backbone so every domain flows downhill cleanly
    let h = smoothstep(0.88, -0.88, nz) * 0.44 + 0.04;

    // Layer authentic peaks
    for (const peak of this.resort.peaks) {
      if (peak.isBackdrop) continue;
      const dx = nx - peak.x;
      const dz = nz - peak.z;
      const d = Math.sqrt(dx * dx + dz * dz) / peak.radius;
      if (d < 1.35) {
        const falloff = Math.pow(clamp(1 - d / 1.35, 0, 1), peak.sharpness);
        const ridgeMod = 0.86 + this.ridgeNoise.ridged(nx * 3.1 + 1.2, nz * 3.1 - 0.7, 3) * 0.24;
        h = Math.max(h, peak.heightNorm * falloff * ridgeMod);
      }
    }

    // Add natural DEM fBM + alpine ridges
    const broad = this.noise.fbm(nx * 2.2, nz * 2.2, 4) * 0.14;
    const ridged = (this.ridgeNoise.ridged(nx * 4.4, nz * 4.4, 3) - 0.35) * 0.095;
    h += broad + ridged;

    // Carve Ponthurin gorge canyon in Paradiski
    for (const feat of this.resort.features) {
      if (feat.kind === 'gorge') {
        const dx = nx - feat.x;
        const distLine = Math.abs(dx - Math.sin(nz * 2.6) * 0.05);
        if (nz > -0.45 && nz < 0.85) {
          const zFade = smoothstep(-0.45, -0.05, nz) * smoothstep(0.85, 0.55, nz);
          const gorgeMask = smoothstep(feat.radius, 0.0, distLine) * zFade;
          h -= gorgeMask * 0.30;
        }
      }
    }

    // Flatten village basins gently so chalets sit naturally
    for (const town of this.resort.towns) {
      if (town.isRestaurant) continue;
      const dx = nx - town.x;
      const dz = nz - town.z;
      const dist = Math.sqrt(dx * dx + dz * dz);
      if (dist < town.radius * 1.4) {
        const blend = smoothstep(town.radius * 1.4, town.radius * 0.35, dist);
        const target = Math.max(0.05, (town.elevationM - this.resort.baseElevationM) / (this.resort.peakElevationM - this.resort.baseElevationM));
        h = lerp(h, Math.min(h, target + 0.04), blend * 0.55);
      }
    }

    // Smooth Courchevel altiport sloped runway strip
    for (const feat of this.resort.features) {
      if (feat.kind === 'altiport') {
        const dx = nx - feat.x;
        const dz = nz - feat.z;
        if (Math.abs(dx) < 0.09 && Math.abs(dz) < 0.14) {
          const mask = smoothstep(0.09, 0.03, Math.abs(dx)) * smoothstep(0.14, 0.07, Math.abs(dz));
          const runwayH = 0.24 + (-dz) * 0.34;
          h = lerp(h, runwayH, mask * 0.82);
        }
      }
    }

    // Carve Chamonix glacial crevasse trenches
    const crevDepth = this.queryCrevasseDepth(wx, wz);
    if (crevDepth > 0) {
      h -= crevDepth * 0.032; // ~24 m deep icy slot!
    }

    // Raise outer boundary gently into natural alpine bowl walls except valley bottom
    const edge = Math.max(Math.abs(nx), Math.abs(nz));
    if (edge > 0.90 && nz < 0.5) {
      h += smoothstep(0.90, 1.0, edge) * 0.08;
    }

    return clamp(h, 0.015, 1.08) * this.maxTerrainY;
  }

  private smoothPisteCorridors(vertsPerSide: number): void {
    const step = this.resort.worldSizeM / this.segments;
    for (let iz = 1; iz < vertsPerSide - 1; iz++) {
      for (let ix = 1; ix < vertsPerSide - 1; ix++) {
        const idx = iz * vertsPerSide + ix;
        const wx = -this.halfSize + ix * step;
        const wz = -this.halfSize + iz * step;
        const { blend, piste } = this.queryPisteAt(wx, wz);
        if (blend > 0.08 && piste && piste.difficulty !== 'freeride') {
          const avg =
            (this.heights[idx - 1] +
              this.heights[idx + 1] +
              this.heights[idx - vertsPerSide] +
              this.heights[idx + vertsPerSide]) *
            0.25;
          const factor = piste.difficulty === 'black' ? 0.36 : 0.62;
          this.heights[idx] = lerp(this.heights[idx], avg, blend * factor);
        }
      }
    }
  }

  private buildBackdropMountains(): THREE.Group {
    const group = new THREE.Group();
    group.name = 'backdrop-alps';

    // Distant panoramic ring around the basin
    const ringCount = 34;
    const baseDist = this.halfSize * 1.48;
    const rockMat = new THREE.MeshStandardMaterial({
      color: '#5a6b80',
      roughness: 0.9,
      metalness: 0.05,
      flatShading: true,
    });
    const snowMat = new THREE.MeshStandardMaterial({
      color: '#dde9f5',
      roughness: 0.78,
      metalness: 0.02,
      flatShading: true,
    });

    for (let i = 0; i < ringCount; i++) {
      const a = (i / ringCount) * Math.PI * 2;
      const r = baseDist + Math.sin(i * 3.7 + this.resort.seed) * 260;
      const peakH = 520 + (this.ridgeNoise.ridged(Math.cos(a) * 2, Math.sin(a) * 2, 2) * 580);
      const peakR = 460 + (i % 4) * 110;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(peakR, peakH, 6), i % 2 === 0 ? snowMat : rockMat);
      cone.position.set(Math.cos(a) * r, peakH * 0.42 - 90, Math.sin(a) * r);
      cone.rotation.y = i * 1.1;
      group.add(cone);

      // Snow cap crown
      const cap = new THREE.Mesh(new THREE.ConeGeometry(peakR * 0.56, peakH * 0.58, 6), snowMat);
      cap.position.set(cone.position.x, cone.position.y + peakH * 0.22, cone.position.z);
      cap.rotation.y = cone.rotation.y;
      group.add(cap);
    }

    // Named signature backdrop peaks (Mont Blanc 4,808m, Les Drus, Grande Casse, Mont Pourri...)
    for (const pk of this.resort.peaks) {
      if (!pk.isBackdrop) continue;
      const h = pk.heightNorm * this.maxTerrainY;
      const rad = pk.radius * this.halfSize * 0.92;
      const px = pk.x * this.halfSize;
      const pz = pk.z * this.halfSize;

      const base = new THREE.Mesh(new THREE.ConeGeometry(rad, h, 8), rockMat);
      base.position.set(px, h * 0.45 - 30, pz);
      group.add(base);

      const cap = new THREE.Mesh(new THREE.ConeGeometry(rad * 0.68, h * 0.72, 8), snowMat);
      cap.position.set(px, h * 0.62 - 20, pz);
      cap.rotation.y = 0.2;
      group.add(cap);
    }

    return group;
  }

  public setSnowAccumulation(level: number): void {
    this.snowAccumulation.value = clamp(level, 0, 1);
  }

  public getSnowAccumulation(): number {
    return this.snowAccumulation.value;
  }

  public queryCrevasseDepth(wx: number, wz: number): number {
    let maxD = 0;
    for (const c of this.crevasses) {
      const dx = wx - c.x;
      const dz = wz - c.z;
      const cosA = Math.cos(-c.angle);
      const sinA = Math.sin(-c.angle);
      const lx = dx * cosA - dz * sinA;
      const lz = dx * sinA + dz * cosA;
      if (Math.abs(lx) < c.length * 0.5 && Math.abs(lz) < c.width * 0.5) {
        const edgeX = smoothstep(c.length * 0.5, c.length * 0.3, Math.abs(lx));
        const edgeZ = smoothstep(c.width * 0.5, c.width * 0.1, Math.abs(lz));
        maxD = Math.max(maxD, edgeX * edgeZ);
      }
    }
    return maxD;
  }

  public queryPisteAt(wx: number, wz: number): { piste: PisteDef | null; blend: number } {
    let bestPiste: PisteDef | null = null;
    let bestBlend = 0;
    for (let i = 0; i < this.pisteSegments.length; i++) {
      const seg = this.pisteSegments[i];
      const pad = seg.halfWidth * 1.45;
      const minX = Math.min(seg.ax, seg.bx) - pad;
      const maxX = Math.max(seg.ax, seg.bx) + pad;
      if (wx < minX || wx > maxX) continue;
      const minZ = Math.min(seg.az, seg.bz) - pad;
      const maxZ = Math.max(seg.az, seg.bz) + pad;
      if (wz < minZ || wz > maxZ) continue;

      const { distSq } = distToSegmentSq(wx, wz, seg.ax, seg.az, seg.bx, seg.bz);
      if (distSq < pad * pad) {
        const d = Math.sqrt(distSq);
        const blend = smoothstep(pad, seg.halfWidth * 0.6, d);
        if (blend > bestBlend) {
          bestBlend = blend;
          bestPiste = seg.piste;
        }
      }
    }
    return { piste: bestPiste, blend: bestBlend };
  }

  public getHeightAt(wx: number, wz: number): number {
    const step = this.resort.worldSizeM / this.segments;
    const fx = clamp((wx + this.halfSize) / step, 0, this.segments - 0.001);
    const fz = clamp((wz + this.halfSize) / step, 0, this.segments - 0.001);
    const x0 = Math.floor(fx);
    const z0 = Math.floor(fz);
    const tx = fx - x0;
    const tz = fz - z0;
    const row = this.segments + 1;

    const h00 = this.heights[z0 * row + x0];
    const h10 = this.heights[z0 * row + x0 + 1];
    const h01 = this.heights[(z0 + 1) * row + x0];
    const h11 = this.heights[(z0 + 1) * row + x0 + 1];

    const hx0 = lerp(h00, h10, tx);
    const hx1 = lerp(h01, h11, tx);
    return lerp(hx0, hx1, tz);
  }

  public getNormalAt(wx: number, wz: number, out = new THREE.Vector3()): THREE.Vector3 {
    const eps = 3.0;
    const hL = this.getHeightAt(wx - eps, wz);
    const hR = this.getHeightAt(wx + eps, wz);
    const hD = this.getHeightAt(wx, wz - eps);
    const hU = this.getHeightAt(wx, wz + eps);
    out.set(hL - hR, 2 * eps, hD - hU).normalize();
    return out;
  }

  public getElevationMeters(worldY: number): number {
    const norm = clamp(worldY / this.maxTerrainY, 0, 1.1);
    return Math.round(
      this.resort.baseElevationM + norm * (this.resort.peakElevationM - this.resort.baseElevationM),
    );
  }

  public sampleAt(wx: number, wz: number, normalOut = new THREE.Vector3()): TerrainSample {
    const height = this.getHeightAt(wx, wz);
    const normal = this.getNormalAt(wx, wz, normalOut);
    const { piste, blend } = this.queryPisteAt(wx, wz);
    const crev = this.queryCrevasseDepth(wx, wz);
    const hNorm = clamp(height / this.maxTerrainY, 0, 1);

    let surface: SurfaceType = 'powder';
    if (crev > 0.35) {
      surface = 'crevasse';
    } else if (normal.y < this.resort.rockSlopeThreshold - 0.08 && blend < 0.45) {
      surface = 'rock';
    } else if (piste && blend > 0.25) {
      if (piste.surfaceBias) {
        surface = piste.surfaceBias;
      } else if (piste.difficulty === 'park') {
        surface = 'park';
      } else if (piste.difficulty === 'freeride') {
        surface = 'powder';
      } else {
        surface = this.snowAccumulation.value > 0.65 ? 'powder' : 'groomed';
      }
      // Steep black patches turn slightly icy in golden hour/afternoon
      if (piste.difficulty === 'black' && normal.y < 0.84 && this.snowAccumulation.value < 0.45) {
        surface = 'ice';
      }
    } else if (this.resort.glacierHeightNorm !== undefined && hNorm > this.resort.glacierHeightNorm) {
      surface = this.snowAccumulation.value > 0.5 ? 'powder' : 'glacier';
    }

    const slopeDeg = Math.round((Math.acos(clamp(normal.y, 0, 1)) * 180) / Math.PI);
    return {
      height,
      normal,
      surface,
      piste,
      pisteBlend: blend,
      elevationM: this.getElevationMeters(height),
      slopeDeg,
    };
  }

  public getDifficultyColor(diff: PisteDifficulty): string {
    switch (diff) {
      case 'green':
        return '#22c55e';
      case 'blue':
        return '#2563eb';
      case 'red':
        return '#dc2626';
      case 'black':
        return '#111827';
      case 'park':
        return '#f59e0b';
      case 'freeride':
        return '#06b6d4';
    }
  }

  public getPisteWorldPolylines(): { piste: PisteDef; worldPts: Vec2[] }[] {
    return this.pisteSamples;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    const mat = this.mesh.material as THREE.MeshStandardMaterial;
    mat.map?.dispose();
    mat.dispose();
  }
}
