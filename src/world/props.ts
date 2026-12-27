import * as THREE from 'three';
import type { FeatureDef, RadarDef, TownDef } from '../core/types';
import { mulberry32 } from '../core/noise';
import type { AlpineTerrain } from './terrain';

export interface SnowparkRamp {
  x: number;
  z: number;
  radius: number;
  boostY: number;
  dirX: number;
  dirZ: number;
}

export interface RadarTrigger {
  def: RadarDef;
  x: number;
  y: number;
  z: number;
  lastTriggered: number;
  ledCanvas: HTMLCanvasElement;
  ledCtx: CanvasRenderingContext2D;
  ledTex: THREE.CanvasTexture;
}

export interface EasterEggTrigger {
  def: FeatureDef;
  x: number;
  y: number;
  z: number;
}

export interface MusicVenue {
  town: TownDef;
  x: number;
  y: number;
  z: number;
}

export class AlpineProps {
  public readonly group = new THREE.Group();
  public readonly ramps: SnowparkRamp[] = [];
  public readonly radars: RadarTrigger[] = [];
  public readonly easterEggs: EasterEggTrigger[] = [];
  public readonly musicVenues: MusicVenue[] = [];
  private readonly smokePuffs: { mesh: THREE.Mesh; base: THREE.Vector3; phase: number; speed: number }[] = [];
  private readonly yetiMeshes: THREE.Object3D[] = [];
  private readonly terrain: AlpineTerrain;
  private elapsed = 0;

  constructor(terrain: AlpineTerrain) {
    this.terrain = terrain;
    this.group.name = 'alpine-props';
    const rand = mulberry32(terrain.resort.seed + 1337);

    this.buildForest(rand);
    this.buildTownsAndRestaurants(rand);
    this.buildPisteMarkers();
    this.buildRadars();
    this.buildFeaturesAndEasterEggs(rand);
  }

  private buildForest(rand: () => number): void {
    const resort = this.terrain.resort;
    const maxTrees = 950;
    const positions: { x: number; y: number; z: number; s: number; rot: number }[] = [];
    const nVec = new THREE.Vector3();

    let attempts = 0;
    while (positions.length < maxTrees && attempts < 8500) {
      attempts++;
      const wx = (rand() * 2 - 1) * this.terrain.halfSize * 0.92;
      const wz = (rand() * 2 - 1) * this.terrain.halfSize * 0.92;
      const sample = this.terrain.sampleAt(wx, wz, nVec);
      const hNorm = sample.height / resort.verticalScaleM;

      // Trees only below treeline, off pistes, off steep cliffs, outside towns
      if (hNorm > resort.treeLineNorm || hNorm < 0.02) continue;
      if (sample.pisteBlend > 0.08) continue;
      if (sample.normal.y < 0.78) continue;
      if (sample.surface === 'crevasse') continue;

      let nearTown = false;
      for (const t of resort.towns) {
        const dx = wx - t.x * this.terrain.halfSize;
        const dz = wz - t.z * this.terrain.halfSize;
        if (dx * dx + dz * dz < (t.radius * this.terrain.halfSize * 0.9) ** 2) {
          nearTown = true;
          break;
        }
      }
      if (nearTown) continue;

      const s = 0.75 + rand() * 0.85;
      positions.push({ x: wx, y: sample.height, z: wz, s, rot: rand() * Math.PI * 2 });
    }

    if (positions.length === 0) return;

    const trunkGeo = new THREE.CylinderGeometry(0.42, 0.72, 4.5, 5);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#473021', roughness: 0.95 });
    const leafGeo1 = new THREE.ConeGeometry(4.2, 10.5, 6);
    const leafGeo2 = new THREE.ConeGeometry(3.2, 8.8, 6);
    const snowCapGeo = new THREE.ConeGeometry(2.4, 5.2, 6);

    const spruceMat = new THREE.MeshStandardMaterial({ color: '#1b4332', roughness: 0.88, flatShading: true });
    const snowMat = new THREE.MeshStandardMaterial({ color: '#e8f1f8', roughness: 0.75, flatShading: true });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, positions.length);
    const tier1 = new THREE.InstancedMesh(leafGeo1, spruceMat, positions.length);
    const tier2 = new THREE.InstancedMesh(leafGeo2, spruceMat, positions.length);
    const caps = new THREE.InstancedMesh(snowCapGeo, snowMat, positions.length);

    trunks.castShadow = false;
    tier1.castShadow = true;
    tier2.castShadow = false;
    caps.receiveShadow = true;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < positions.length; i++) {
      const p = positions[i];
      dummy.position.set(p.x, p.y + 2.0 * p.s, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 7.2 * p.s, p.z);
      dummy.updateMatrix();
      tier1.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 12.2 * p.s, p.z);
      dummy.rotation.y = p.rot + 0.5;
      dummy.updateMatrix();
      tier2.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 15.2 * p.s, p.z);
      dummy.updateMatrix();
      caps.setMatrixAt(i, dummy.matrix);
    }

    this.group.add(trunks, tier1, tier2, caps);
  }

  private buildChalet(isRestaurant: boolean, hasMusic: boolean, rand: () => number): THREE.Group {
    const g = new THREE.Group();
    const w = isRestaurant ? 20 : 10 + rand() * 5;
    const d = isRestaurant ? 14 : 8 + rand() * 4;
    const h = isRestaurant ? 7.2 : 5.2 + rand() * 2.5;

    const stoneMat = new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.92 });
    const woodMat = new THREE.MeshStandardMaterial({ color: isRestaurant ? '#7c4a21' : '#5e3a1e', roughness: 0.85 });
    const roofSnowMat = new THREE.MeshStandardMaterial({ color: '#edf4fb', roughness: 0.72 });
    const windowMat = new THREE.MeshStandardMaterial({
      color: '#fde68a',
      emissive: '#f59e0b',
      emissiveIntensity: isRestaurant ? 1.15 : 0.75,
      roughness: 0.2,
    });

    // Stone basement plinth to sit cleanly on sloped snow
    const base = new THREE.Mesh(new THREE.BoxGeometry(w * 1.05, 6, d * 1.05), stoneMat);
    base.position.y = -2.2;
    base.receiveShadow = true;
    g.add(base);

    // Timber walls
    const walls = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), woodMat);
    walls.position.y = h * 0.5;
    walls.castShadow = true;
    walls.receiveShadow = true;
    g.add(walls);

    // Glowing Savoyard windows
    const winGeo = new THREE.BoxGeometry(w * 0.18, 1.5, 0.2);
    for (let side of [-1, 1]) {
      for (let i = -1; i <= 1; i++) {
        if (!isRestaurant && i === 0 && rand() > 0.5) continue;
        const win = new THREE.Mesh(winGeo, windowMat);
        win.position.set(i * w * 0.28, h * 0.52, side * (d * 0.5 + 0.05));
        g.add(win);
      }
    }

    // Steep gabled roof with thick snow cap
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(Math.max(w, d) * 0.82, isRestaurant ? 5.8 : 4.5, 4),
      roofSnowMat,
    );
    roof.position.y = h + (isRestaurant ? 2.6 : 2.0);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.05, 1, d / w);
    roof.castShadow = true;
    g.add(roof);

    // Chimney
    const chim = new THREE.Mesh(new THREE.BoxGeometry(1.5, 4.2, 1.5), stoneMat);
    chim.position.set(w * 0.28, h + 3.2, d * 0.18);
    g.add(chim);

    if (isRestaurant) {
      // Wide wooden sun-deck terrace + alpine umbrellas
      const deck = new THREE.Mesh(new THREE.BoxGeometry(w * 1.45, 0.9, d * 0.9), woodMat);
      deck.position.set(0, 0.6, d * 0.88);
      deck.receiveShadow = true;
      g.add(deck);

      const umbrellaMat = new THREE.MeshStandardMaterial({
        color: hasMusic ? '#ff5e1a' : '#dc2626',
        roughness: 0.7,
      });
      for (let i = -2; i <= 2; i++) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 3.6, 5), stoneMat);
        pole.position.set(i * 5.2, 2.5, d * 0.9);
        const top = new THREE.Mesh(new THREE.ConeGeometry(2.4, 1.2, 6), umbrellaMat);
        top.position.set(i * 5.2, 4.4, d * 0.9);
        g.add(pole, top);
      }

      if (hasMusic) {
        // Warm glow stage lights for La Folie Douce / La Bergerie
        const stageLight = new THREE.PointLight('#ff8a3d', 80, 65);
        stageLight.position.set(0, 5.5, d * 0.9);
        g.add(stageLight);
      }
    }

    return g;
  }

  private buildTownsAndRestaurants(rand: () => number): void {
    const smokeGeo = new THREE.SphereGeometry(1.3, 6, 6);
    const smokeMat = new THREE.MeshBasicMaterial({
      color: '#cbd5e1',
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });

    for (const town of this.terrain.resort.towns) {
      const cx = town.x * this.terrain.halfSize;
      const cz = town.z * this.terrain.halfSize;
      const townR = town.radius * this.terrain.halfSize * 0.72;

      if (town.isRestaurant) {
        const h = this.terrain.getHeightAt(cx, cz);
        const chalet = this.buildChalet(true, Boolean(town.hasMusic), rand);
        chalet.position.set(cx, h, cz);
        chalet.rotation.y = rand() * Math.PI * 0.4 - 0.2;
        this.group.add(chalet);

        // Chimney smoke plume
        for (let s = 0; s < 5; s++) {
          const puff = new THREE.Mesh(smokeGeo, smokeMat);
          this.group.add(puff);
          this.smokePuffs.push({
            mesh: puff,
            base: new THREE.Vector3(cx + 5.5, h + 11, cz + 2.5),
            phase: s * 1.4,
            speed: 0.55 + rand() * 0.2,
          });
        }

        if (town.hasMusic) {
          this.musicVenues.push({ town, x: cx, y: h, z: cz });
        }
        continue;
      }

      for (let i = 0; i < town.chaletCount; i++) {
        const a = (i / town.chaletCount) * Math.PI * 2 + rand() * 0.4;
        const r = 18 + rand() * townR;
        const wx = cx + Math.cos(a) * r;
        const wz = cz + Math.sin(a) * r;
        const wy = this.terrain.getHeightAt(wx, wz);

        const chalet = this.buildChalet(false, false, rand);
        chalet.position.set(wx, wy, wz);
        chalet.rotation.y = rand() * Math.PI * 2;
        this.group.add(chalet);

        if (i % 3 === 0) {
          const puff = new THREE.Mesh(smokeGeo, smokeMat);
          this.group.add(puff);
          this.smokePuffs.push({
            mesh: puff,
            base: new THREE.Vector3(wx + 2.5, wy + 8.5, wz + 1.5),
            phase: rand() * Math.PI * 2,
            speed: 0.42 + rand() * 0.2,
          });
        }
      }
    }
  }

  private buildPisteMarkers(): void {
    const polylines = this.terrain.getPisteWorldPolylines();
    const poleGeo = new THREE.CylinderGeometry(0.14, 0.14, 4.0, 5);
    const discGeo = new THREE.SphereGeometry(0.45, 7, 6);

    const poleTransforms: THREE.Matrix4[] = [];
    const discTransforms: { mat: THREE.Matrix4; color: string }[] = [];
    const dummy = new THREE.Object3D();

    for (const { piste, worldPts } of polylines) {
      if (piste.difficulty === 'freeride') continue;
      const colorHex = this.terrain.getDifficultyColor(piste.difficulty);
      const halfW = piste.width * 0.52;

      for (let i = 0; i < worldPts.length - 1; i += 2) {
        const p0 = worldPts[i];
        const p1 = worldPts[Math.min(worldPts.length - 1, i + 1)];
        const dx = p1.x - p0.x;
        const dz = p1.z - p0.z;
        const len = Math.hypot(dx, dz) || 1;
        const nx = -dz / len;
        const nz = dx / len;

        for (const side of [-1, 1]) {
          const px = p0.x + nx * halfW * side;
          const pz = p0.z + nz * halfW * side;
          const py = this.terrain.getHeightAt(px, pz);

          dummy.position.set(px, py + 1.8, pz);
          dummy.rotation.set(0, 0, side * 0.06);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          poleTransforms.push(dummy.matrix.clone());

          dummy.position.set(px, py + 3.9, pz);
          dummy.updateMatrix();
          discTransforms.push({ mat: dummy.matrix.clone(), color: colorHex });
        }
      }
    }

    if (poleTransforms.length === 0) return;

    const poleMat = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.45 });
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, poleTransforms.length);
    for (let i = 0; i < poleTransforms.length; i++) {
      poles.setMatrixAt(i, poleTransforms[i]);
    }
    this.group.add(poles);

    // Group discs by color cleanly
    const discMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 });
    const discs = new THREE.InstancedMesh(discGeo, discMat, discTransforms.length);
    const tmpColor = new THREE.Color();
    for (let i = 0; i < discTransforms.length; i++) {
      discs.setMatrixAt(i, discTransforms[i].mat);
      tmpColor.set(discTransforms[i].color);
      if (discTransforms[i].color === '#111827') tmpColor.set('#1e293b');
      discs.setColorAt(i, tmpColor);
    }
    if (discs.instanceColor) discs.instanceColor.needsUpdate = true;
    this.group.add(discs);
  }

  private buildRadars(): void {
    const steelMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.7, roughness: 0.3 });
    const amberMat = new THREE.MeshStandardMaterial({
      color: '#ff9d00',
      emissive: '#ff5e1a',
      emissiveIntensity: 0.85,
    });

    for (const def of this.terrain.resort.radars) {
      const wx = def.x * this.terrain.halfSize;
      const wz = def.z * this.terrain.halfSize;
      const wy = this.terrain.getHeightAt(wx, wz);

      const arch = new THREE.Group();
      arch.position.set(wx, wy, wz);

      const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 9, 6), steelMat);
      postL.position.set(-10, 4.5, 0);
      const postR = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 9, 6), steelMat);
      postR.position.set(10, 4.5, 0);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(22, 1.4, 1.0), steelMat);
      beam.position.set(0, 8.8, 0);

      // LED digital speed sign
      const ledCanvas = document.createElement('canvas');
      ledCanvas.width = 256;
      ledCanvas.height = 96;
      const ledCtx = ledCanvas.getContext('2d')!;
      ledCtx.fillStyle = '#090d16';
      ledCtx.fillRect(0, 0, 256, 96);
      ledCtx.fillStyle = '#ff9d00';
      ledCtx.font = 'bold 34px monospace';
      ledCtx.textAlign = 'center';
      ledCtx.fillText('SPEED CHECK', 128, 42);
      ledCtx.font = 'bold 28px monospace';
      ledCtx.fillStyle = '#38bdf8';
      ledCtx.fillText('--- KM/H', 128, 78);

      const ledTex = new THREE.CanvasTexture(ledCanvas);
      const signMat = new THREE.MeshBasicMaterial({ map: ledTex });
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 3.2), signMat);
      sign.position.set(0, 8.8, 0.6);
      const signBack = sign.clone();
      signBack.rotation.y = Math.PI;
      signBack.position.z = -0.6;

      const beaconL = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), amberMat);
      beaconL.position.set(-10, 9.2, 0);
      const beaconR = beaconL.clone();
      beaconR.position.x = 10;

      arch.add(postL, postR, beam, sign, signBack, beaconL, beaconR);
      this.group.add(arch);

      this.radars.push({
        def,
        x: wx,
        y: wy,
        z: wz,
        lastTriggered: -10,
        ledCanvas,
        ledCtx,
        ledTex,
      });
    }
  }

  public flashRadar(radar: RadarTrigger, speedKmh: number): void {
    const ctx = radar.ledCtx;
    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, 256, 96);
    ctx.fillStyle = speedKmh >= 100 ? '#ff5e1a' : '#22c55e';
    ctx.font = 'bold 54px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.round(speedKmh)} KM/H`, 128, 56);
    ctx.font = 'bold 20px monospace';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(speedKmh >= 110 ? 'PRO RECORD!' : 'RADAR TRAP', 128, 84);
    radar.ledTex.needsUpdate = true;
  }

  private buildFeaturesAndEasterEggs(rand: () => number): void {
    const snowMat = new THREE.MeshStandardMaterial({ color: '#eef5fb', roughness: 0.72 });
    const iceMat = new THREE.MeshStandardMaterial({
      color: '#7dd3fc',
      emissive: '#0c4a6e',
      emissiveIntensity: 0.25,
      roughness: 0.16,
      metalness: 0.2,
      transparent: true,
      opacity: 0.9,
      flatShading: true,
    });
    const orangeMat = new THREE.MeshStandardMaterial({ color: '#ff5e1a', roughness: 0.45 });
    const railMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.85, roughness: 0.2 });

    for (const feat of this.terrain.resort.features) {
      const fx = feat.x * this.terrain.halfSize;
      const fz = feat.z * this.terrain.halfSize;
      const fy = this.terrain.getHeightAt(fx, fz);

      if (feat.kind === 'snowpark') {
        // 3 big-air kickers + 2 rainbow/flat rails descending down the park line
        for (let i = 0; i < 3; i++) {
          const rx = fx + (i - 1) * 14;
          const rz = fz - 42 + i * 44;
          const ry = this.terrain.getHeightAt(rx, rz);

          const kicker = new THREE.Mesh(new THREE.BoxGeometry(10, 4.2, 16), snowMat);
          kicker.position.set(rx, ry + 0.8, rz);
          kicker.rotation.x = -0.32;
          kicker.castShadow = true;
          kicker.receiveShadow = true;
          this.group.add(kicker);

          // Orange lip marker poles
          for (const side of [-5.2, 5.2]) {
            const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 3.2, 5), orangeMat);
            lip.position.set(rx + side, ry + 3.4, rz + 6.5);
            this.group.add(lip);
          }

          this.ramps.push({ x: rx, z: rz, radius: 9.5, boostY: 16.5 + i * 2.5, dirX: 0, dirZ: 1 });
        }

        // Jib rails
        for (let i = 0; i < 2; i++) {
          const rx = fx + 18 - i * 36;
          const rz = fz - 12 + i * 32;
          const ry = this.terrain.getHeightAt(rx, rz);
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.35, 18), railMat);
          rail.position.set(rx, ry + 1.5, rz);
          rail.rotation.x = 0.14;
          this.group.add(rail);
        }
      } else if (feat.kind === 'serac_field') {
        const seracR = feat.radius * this.terrain.halfSize;
        for (let i = 0; i < 18; i++) {
          const a = rand() * Math.PI * 2;
          const r = rand() * seracR;
          const sx = fx + Math.cos(a) * r;
          const sz = fz + Math.sin(a) * r;
          const sy = this.terrain.getHeightAt(sx, sz);
          const sh = 10 + rand() * 24;
          const sw = 6 + rand() * 11;
          const tower = new THREE.Mesh(new THREE.ConeGeometry(sw, sh, 5), iceMat);
          tower.position.set(sx, sy + sh * 0.38, sz);
          tower.rotation.set((rand() - 0.5) * 0.35, rand() * Math.PI, (rand() - 0.5) * 0.3);
          this.group.add(tower);
        }
      } else if (feat.kind === 'igloo') {
        // Secret glowing powder igloo!
        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(5.5, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
          snowMat,
        );
        dome.position.set(fx, fy - 0.2, fz);
        const tunnel = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 2.0, 4.0, 8), snowMat);
        tunnel.rotation.x = Math.PI / 2;
        tunnel.position.set(fx, fy + 1.2, fz + 5.2);
        const glow = new THREE.PointLight('#fbbf24', 50, 28);
        glow.position.set(fx, fy + 2.2, fz + 1.5);
        this.group.add(dome, tunnel, glow);
        this.easterEggs.push({ def: feat, x: fx, y: fy, z: fz });
      } else if (feat.kind === 'yeti') {
        // Friendly shy alpine Yeti silhouette!
        const yeti = new THREE.Group();
        const furMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.92 });
        const body = new THREE.Mesh(new THREE.CapsuleGeometry(1.25, 2.0, 6, 8), furMat);
        body.position.y = 2.4;
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.95, 8, 8), furMat);
        head.position.y = 4.2;
        const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 1.8, 4, 6), furMat);
        armL.position.set(-1.6, 2.9, 0);
        armL.rotation.z = 0.4;
        const armR = armL.clone();
        armR.position.x = 1.6;
        armR.rotation.z = -0.4;
        const eyeMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });
        const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 6), eyeMat);
        eyeL.position.set(-0.32, 4.35, 0.85);
        const eyeR = eyeL.clone();
        eyeR.position.x = 0.32;
        yeti.add(body, head, armL, armR, eyeL, eyeR);
        yeti.position.set(fx, fy, fz);
        this.group.add(yeti);
        this.yetiMeshes.push(yeti);
        this.easterEggs.push({ def: feat, x: fx, y: fy, z: fz });
      } else if (feat.kind === 'altiport') {
        // Courchevel sloped runway markings + parked red bush plane!
        const runwayMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.85 });
        const strip = new THREE.Mesh(new THREE.PlaneGeometry(24, 150), runwayMat);
        strip.rotation.x = -Math.PI / 2 + 0.16;
        strip.position.set(fx, fy + 0.4, fz);
        this.group.add(strip);

        const plane = new THREE.Group();
        const redMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.4, metalness: 0.3 });
        const whiteMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.5 });
        const fuse = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.0, 9.5), whiteMat);
        const wings = new THREE.Mesh(new THREE.BoxGeometry(15.0, 0.35, 2.6), redMat);
        wings.position.set(0, 1.1, 0.8);
        const tail = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2.8, 2.2), redMat);
        tail.position.set(0, 1.4, -4.1);
        plane.add(fuse, wings, tail);
        plane.position.set(fx + 18, this.terrain.getHeightAt(fx + 18, fz) + 1.5, fz - 12);
        plane.rotation.y = 0.6;
        this.group.add(plane);
        this.easterEggs.push({ def: feat, x: fx, y: fy, z: fz });
      } else if (feat.kind === 'skybox') {
        // Aiguille du Midi "Step Into the Void" glass balcony!
        const glassMat = new THREE.MeshStandardMaterial({
          color: '#bae6fd',
          transparent: true,
          opacity: 0.38,
          roughness: 0.08,
          metalness: 0.5,
        });
        const frameMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.8, roughness: 0.3 });
        const box = new THREE.Mesh(new THREE.BoxGeometry(8.5, 5.2, 8.5), glassMat);
        box.position.set(fx, fy + 2.8, fz);
        const floor = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.4, 8.8), frameMat);
        floor.position.set(fx, fy + 0.2, fz);
        const glow = new THREE.PointLight('#38bdf8', 50, 32);
        glow.position.set(fx, fy + 4, fz);
        this.group.add(box, floor, glow);
        this.easterEggs.push({ def: feat, x: fx, y: fy, z: fz });
      }
    }

    // Add warning flags along Chamonix crevasses so players can spot hazards!
    const warnMat = new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.5 });
    for (const c of this.terrain.crevasses) {
      for (const side of [-1, 1]) {
        const px = c.x + Math.cos(c.angle + Math.PI / 2) * (c.width * 0.65) * side;
        const pz = c.z + Math.sin(c.angle + Math.PI / 2) * (c.width * 0.65) * side;
        const py = this.terrain.getHeightAt(px, pz);
        const flagPole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 3.6, 5), warnMat);
        flagPole.position.set(px, py + 1.8, pz);
        this.group.add(flagPole);
      }
    }
  }

  public update(dt: number): void {
    this.elapsed += dt;
    for (const p of this.smokePuffs) {
      const t = (this.elapsed * p.speed + p.phase) % 5.0;
      const frac = t / 5.0;
      p.mesh.position.set(
        p.base.x + Math.sin(this.elapsed * 0.6 + p.phase) * (2.5 + frac * 5.0) + frac * 6.0,
        p.base.y + frac * 16.0,
        p.base.z + Math.cos(this.elapsed * 0.4 + p.phase) * 2.0,
      );
      p.mesh.scale.setScalar(0.8 + frac * 2.4);
    }

    // Yeti waves gently!
    for (const y of this.yetiMeshes) {
      y.rotation.y = Math.sin(this.elapsed * 0.9) * 0.55;
      y.position.y += Math.sin(this.elapsed * 2.6) * 0.008;
    }
  }
}
