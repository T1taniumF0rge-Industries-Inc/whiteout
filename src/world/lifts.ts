import * as THREE from 'three';
import type { LiftDef } from '../core/types';
import type { AlpineTerrain } from './terrain';

interface LiftCarrier {
  mesh: THREE.Group;
  t: number; // [0..1] along loop or [0..1] ping-pong for cablecar
  dir: 1 | -1;
  lane: 1 | -1; // offset left/right cable
}

export interface WorkingLift {
  def: LiftDef;
  bottomPos: THREE.Vector3;
  topPos: THREE.Vector3;
  cableHeightOffset: number;
  lengthM: number;
  dirVec: THREE.Vector3;
  rightVec: THREE.Vector3;
  carriers: LiftCarrier[];
  boardingGatePos: THREE.Vector3;
  gateRing: THREE.Mesh;
}

export class LiftSystem {
  public readonly group = new THREE.Group();
  public readonly lifts: WorkingLift[] = [];
  private readonly terrain: AlpineTerrain;
  private elapsed = 0;

  constructor(terrain: AlpineTerrain) {
    this.terrain = terrain;
    this.group.name = 'lift-system';
    for (const def of terrain.resort.lifts) {
      this.lifts.push(this.buildLift(def));
    }
  }

  private sampleCablePoint(lift: WorkingLift, t: number, lane: 1 | -1, out = new THREE.Vector3()): THREE.Vector3 {
    const bx = lift.bottomPos.x;
    const bz = lift.bottomPos.z;
    const tx = lift.topPos.x;
    const tz = lift.topPos.z;
    const wx = bx + (tx - bx) * t;
    const wz = bz + (tz - bz) * t;

    const lateral =
      lift.def.type === 'doubledecker'
        ? lane * 5.2
        : lift.def.type === 'cablecar'
          ? lane * 4.2
          : lane * 2.8;
    const cx = wx + lift.rightVec.x * lateral;
    const cz = wz + lift.rightVec.z * lateral;

    const terrainY = this.terrain.getHeightAt(cx, cz);
    const linearY = lift.bottomPos.y + (lift.topPos.y - lift.bottomPos.y) * t;

    // Catenary sagging over gorges vs terrain clearance
    let y: number;
    if (lift.def.type === 'teleski') {
      // Surface drag lift stays smoothly above snow line
      y = terrainY + 5.8;
    } else if (lift.def.type === 'doubledecker' || lift.def.type === 'cablecar') {
      // Aerial span clears valley/Ponthurin gorge dramatically!
      const sag = Math.sin(t * Math.PI) * 18;
      const baseClear = lift.def.spanHeightOffset ?? 28;
      y = Math.max(terrainY + 14, linearY + baseClear - sag);
    } else {
      const sag = Math.sin(t * Math.PI * 3) * 2.2;
      y = Math.max(terrainY + 11, linearY + 13 - sag);
    }

    return out.set(cx, y, cz);
  }

  private buildCarrierMesh(def: LiftDef): THREE.Group {
    const g = new THREE.Group();
    const steelMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.78, roughness: 0.28 });
    const bodyMat = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.35, metalness: 0.25 });
    const secMat = new THREE.MeshStandardMaterial({
      color: def.secondaryColor ?? '#f1f5f9',
      roughness: 0.35,
      metalness: 0.2,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#bae6fd',
      roughness: 0.08,
      metalness: 0.65,
      transparent: true,
      opacity: 0.72,
    });

    if (def.type === 'doubledecker') {
      // Iconic Vanoise Express huge double-decker cable car!
      const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.6, 5.5, 0.8), steelMat);
      hanger.position.y = -2.6;
      const lowerDeck = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.8, 10.6), bodyMat);
      lowerDeck.position.y = -8.6;
      const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.6, 10.6), secMat);
      upperDeck.position.y = -5.8;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(4.75, 0.45, 10.7), bodyMat);
      stripe.position.y = -6.0;
      const glassL = new THREE.Mesh(new THREE.BoxGeometry(4.72, 1.5, 8.8), glassMat);
      glassL.position.y = -5.6;
      const glassU = glassL.clone();
      glassU.position.y = -8.4;
      g.add(hanger, lowerDeck, upperDeck, stripe, glassL, glassU);
    } else if (def.type === 'cablecar') {
      const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.45, 4.4, 0.6), steelMat);
      hanger.position.y = -2.2;
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.8, 3.2, 6.8), bodyMat);
      cabin.position.y = -5.8;
      const roof = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.5, 7.0), secMat);
      roof.position.y = -4.1;
      const glass = new THREE.Mesh(new THREE.BoxGeometry(3.95, 1.5, 5.8), glassMat);
      glass.position.y = -5.5;
      g.add(hanger, cabin, roof, glass);
    } else if (def.type === 'funitel') {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.45, 0.45), steelMat);
      const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.35, 3.2, 0.35), steelMat);
      hanger.position.y = -1.6;
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.8, 4.8), bodyMat);
      cabin.position.y = -4.2;
      const band = new THREE.Mesh(new THREE.BoxGeometry(3.52, 0.65, 4.92), secMat);
      band.position.y = -4.9;
      const glass = new THREE.Mesh(new THREE.BoxGeometry(3.52, 1.2, 4.0), glassMat);
      glass.position.y = -3.7;
      g.add(arm, hanger, cabin, band, glass);
    } else if (def.type === 'gondola') {
      const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.6, 0.24), steelMat);
      hanger.position.y = -1.3;
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.3, 2.4, 2.7), bodyMat);
      cabin.position.y = -3.4;
      const glass = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.0, 2.1), glassMat);
      glass.position.y = -3.1;
      g.add(hanger, cabin, glass);
    } else if (def.type === 'chairlift') {
      const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.8, 0.22), steelMat);
      hanger.position.y = -1.4;
      const bench = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.38, 0.9), bodyMat);
      bench.position.y = -2.8;
      const back = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.9, 0.25), bodyMat);
      back.position.set(0, -2.35, -0.36);
      g.add(hanger, bench, back);
    } else {
      // Téléski surface T-bar drag lift
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 4.5, 4), steelMat);
      cable.position.y = -2.2;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.16, 0.16), bodyMat);
      bar.position.y = -4.4;
      g.add(cable, bar);
    }

    return g;
  }

  private buildStation(pos: THREE.Vector3, dirVec: THREE.Vector3, def: LiftDef, isTop: boolean): void {
    const g = new THREE.Group();
    g.position.copy(pos);
    g.rotation.y = Math.atan2(dirVec.x, dirVec.z);

    const concreteMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.88 });
    const accentMat = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.45 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      metalness: 0.6,
      roughness: 0.2,
      transparent: true,
      opacity: 0.65,
    });

    const isHuge = def.type === 'doubledecker' || def.type === 'cablecar' || def.type === 'funitel';
    const w = isHuge ? 18 : 11;
    const h = isHuge ? 14 : 9.5;
    const d = isHuge ? 22 : 14;

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(w, 9, d), concreteMat);
    plinth.position.y = -2.0;
    plinth.receiveShadow = true;

    const hall = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, h * 0.58, d * 0.88), glassMat);
    hall.position.y = h * 0.45 + 1.8;

    const roof = new THREE.Mesh(new THREE.BoxGeometry(w * 1.08, 1.8, d * 1.08), accentMat);
    roof.position.y = h * 0.78 + 2.5;
    roof.castShadow = true;

    g.add(plinth, hall, roof);

    if (!isTop && def.type !== 'teleski') {
      // Glowing warm terminal entry light
      const light = new THREE.PointLight('#fbbf24', 55, 40);
      light.position.set(0, 6, 8);
      g.add(light);
    }
    this.group.add(g);
  }

  private buildLift(def: LiftDef): WorkingLift {
    const bx = def.bottom.x * this.terrain.halfSize;
    const bz = def.bottom.z * this.terrain.halfSize;
    const tx = def.top.x * this.terrain.halfSize;
    const tz = def.top.z * this.terrain.halfSize;

    const bottomPos = new THREE.Vector3(bx, this.terrain.getHeightAt(bx, bz), bz);
    const topPos = new THREE.Vector3(tx, this.terrain.getHeightAt(tx, tz), tz);

    const flatDir = new THREE.Vector3(tx - bx, 0, tz - bz);
    const lengthM = flatDir.length();
    const dirVec = flatDir.clone().normalize();
    const rightVec = new THREE.Vector3(-dirVec.z, 0, dirVec.x);

    const lift: WorkingLift = {
      def,
      bottomPos,
      topPos,
      cableHeightOffset: def.spanHeightOffset ?? 14,
      lengthM,
      dirVec,
      rightVec,
      carriers: [],
      boardingGatePos: bottomPos.clone().addScaledVector(dirVec, -14),
      gateRing: new THREE.Mesh(),
    };
    lift.boardingGatePos.y = this.terrain.getHeightAt(lift.boardingGatePos.x, lift.boardingGatePos.z);

    // Stations
    this.buildStation(bottomPos, dirVec, def, false);
    this.buildStation(topPos, dirVec, def, true);

    // Boarding gate ring
    const ringGeo = new THREE.TorusGeometry(6.8, 0.36, 8, 28);
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: def.isIconic ? '#ff5e1a' : '#38bdf8',
      transparent: true,
      opacity: 0.78,
    });
    const gateRing = new THREE.Mesh(ringGeo, ringMat);
    gateRing.position.set(lift.boardingGatePos.x, lift.boardingGatePos.y + 0.55, lift.boardingGatePos.z);
    this.group.add(gateRing);
    lift.gateRing = gateRing;

    // Pylons & cables
    const cableMat = new THREE.LineBasicMaterial({ color: '#0f172a', linewidth: 1 });
    const pylonMat = new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.7, roughness: 0.35 });

    const sampleCount = 24;
    for (const lane of [-1, 1] as (1 | -1)[]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= sampleCount; i++) {
        pts.push(this.sampleCablePoint(lift, i / sampleCount, lane));
      }
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      this.group.add(new THREE.Line(lineGeo, cableMat));
    }

    const pylonCount =
      def.type === 'doubledecker'
        ? 0 // Single dramatic clear span across Ponthurin gorge!
        : def.type === 'cablecar'
          ? 2
          : Math.max(3, Math.floor(lengthM / 155));

    for (let i = 1; i <= pylonCount; i++) {
      const t = i / (pylonCount + 1);
      const midPt = this.sampleCablePoint(lift, t, 1).add(this.sampleCablePoint(lift, t, -1)).multiplyScalar(0.5);
      const groundY = this.terrain.getHeightAt(midPt.x, midPt.z);
      const pylonH = Math.max(10, midPt.y - groundY);

      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 1.35, pylonH, 6), pylonMat);
      tower.position.set(midPt.x, groundY + pylonH * 0.5, midPt.z);
      tower.castShadow = true;

      const crossArm = new THREE.Mesh(new THREE.BoxGeometry(def.type === 'cablecar' ? 11 : 7.5, 0.9, 1.1), pylonMat);
      crossArm.position.set(midPt.x, midPt.y + 0.3, midPt.z);
      crossArm.rotation.y = Math.atan2(dirVec.x, dirVec.z);
      this.group.add(tower, crossArm);
    }

    // Carriers
    const isShuttle = def.type === 'doubledecker' || def.type === 'cablecar';
    for (let i = 0; i < def.carrierCount; i++) {
      const mesh = this.buildCarrierMesh(def);
      this.group.add(mesh);
      const lane: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const t = isShuttle ? (i === 0 ? 0.15 : 0.85) : (i / def.carrierCount);
      const dir: 1 | -1 = isShuttle ? (i === 0 ? 1 : -1) : lane === 1 ? 1 : -1;
      lift.carriers.push({ mesh, t, dir, lane });
    }

    return lift;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const tmp = new THREE.Vector3();

    for (const lift of this.lifts) {
      // Gentle beacon pulse on boarding gates
      const pulse = 1.0 + Math.sin(this.elapsed * 3.5) * 0.08;
      lift.gateRing.scale.set(pulse, 1, pulse);

      const dtT = (lift.def.speedMs / Math.max(80, lift.lengthM)) * dt;
      const isShuttle = lift.def.type === 'doubledecker' || lift.def.type === 'cablecar';

      for (const c of lift.carriers) {
        if (isShuttle) {
          c.t += c.dir * dtT;
          if (c.t >= 0.97) {
            c.t = 0.97;
            c.dir = -1;
          } else if (c.t <= 0.03) {
            c.t = 0.03;
            c.dir = 1;
          }
        } else {
          c.t += c.dir * dtT;
          if (c.t > 1) {
            c.t = 1;
            c.dir = -1;
            c.lane = -1;
          } else if (c.t < 0) {
            c.t = 0;
            c.dir = 1;
            c.lane = 1;
          }
        }
        this.sampleCablePoint(lift, c.t, c.lane, tmp);
        c.mesh.position.copy(tmp);
        c.mesh.rotation.y = Math.atan2(lift.dirVec.x, lift.dirVec.z);
        // Subtle wind sway
        c.mesh.rotation.z = Math.sin(this.elapsed * 1.4 + c.t * 9) * 0.035;
      }
    }
  }

  public getRiderPositionOnLift(lift: WorkingLift, t: number, out = new THREE.Vector3()): THREE.Vector3 {
    this.sampleCablePoint(lift, t, 1, out);
    if (lift.def.type === 'teleski') {
      out.y = this.terrain.getHeightAt(out.x, out.z);
    } else if (lift.def.type === 'chairlift') {
      out.y -= 2.4;
    } else if (lift.def.type === 'doubledecker') {
      out.y -= 6.5;
    } else {
      out.y -= 4.2;
    }
    return out;
  }

  public findNearestBoardingLift(x: number, z: number, maxDist = 28): WorkingLift | null {
    let best: WorkingLift | null = null;
    let bestD2 = maxDist * maxDist;
    for (const lift of this.lifts) {
      const dx = x - lift.boardingGatePos.x;
      const dz = z - lift.boardingGatePos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = lift;
      }
    }
    return best;
  }
}
