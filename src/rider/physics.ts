import * as THREE from 'three';
import type {
  GearItem,
  InputSnapshot,
  PlayerStats,
  RidingTelemetry,
  RiderOutfit,
  SurfaceType,
} from '../core/types';
import { clamp, damp, wrapAngle } from '../core/noise';
import type { AlpineTerrain } from '../world/terrain';
import type { AlpineProps } from '../world/props';
import type { LiftSystem, WorkingLift } from '../world/lifts';
import { RiderModel } from './riderModel';

interface SprayParticle {
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
}

const MAX_SPRAY = 220;
const MAX_TRACKS = 320;

export class RiderPhysicsController {
  public readonly terrain: AlpineTerrain;
  public readonly props: AlpineProps;
  public readonly lifts: LiftSystem;
  public readonly model: RiderModel;
  public readonly effectsGroup = new THREE.Group();

  public pos = new THREE.Vector3();
  public vel = new THREE.Vector3();
  public heading = Math.PI;
  public edgeAngle = 0; // -1..1
  public airSpinDeg = 0;
  public airborne = false;
  public airTime = 0;
  public airStartPos = new THREE.Vector3();

  private gear: GearItem;
  private outfit: RiderOutfit;
  private stats: PlayerStats;
  private weatherPowderBoost = 0;
  private sessionStartY = 0;
  private sessionDropAccum = 0;
  private lastGroundY = 0;
  private runTimeSec = 0;
  private scoreTotal = 0;
  private comboCount = 0;
  private trickPoints = 0;
  private activeTrick: string | null = null;
  private trickHoldTime = 0;
  private comboTimer = 0;
  private crashTimer = 0;
  private crevasseRescueTimer = 0;
  private radarFlash: RidingTelemetry['radarFlash'] = null;
  private toast: RidingTelemetry['toast'] = null;
  private currentLift: WorkingLift | null = null;
  private liftT = 0;
  private liftCooldown = 0;
  private lastTrackPos = new THREE.Vector3();
  private trackWriteIdx = 0;
  private trackMesh: THREE.InstancedMesh;
  private sprayPoints: THREE.Points;
  private sprayPositions = new Float32Array(MAX_SPRAY * 3);
  private sprayPool: SprayParticle[] = [];
  private sprayCursor = 0;
  private dummy = new THREE.Object3D();
  private normalTmp = new THREE.Vector3();
  private lastSampleSurface: SurfaceType = 'groomed';

  // Callback hooks for sound + UI persistence
  public onJump?: () => void;
  public onLand?: (intensity: number, surface: SurfaceType) => void;
  public onRadar?: (speedKmh: number) => void;
  public onDiscovery?: (title: string, subtitle: string) => void;
  public onTrickLand?: (trick: string, pts: number) => void;
  public onStatsUpdated?: () => void;

  public telemetry: RidingTelemetry;

  constructor(
    terrain: AlpineTerrain,
    props: AlpineProps,
    lifts: LiftSystem,
    gear: GearItem,
    outfit: RiderOutfit,
    stats: PlayerStats,
  ) {
    this.terrain = terrain;
    this.props = props;
    this.lifts = lifts;
    this.gear = gear;
    this.outfit = outfit;
    this.stats = stats;
    this.model = new RiderModel(outfit, gear);

    // Snow spray particle system
    const sprayGeo = new THREE.BufferGeometry();
    sprayGeo.setAttribute('position', new THREE.BufferAttribute(this.sprayPositions, 3));
    const sprayMat = new THREE.PointsMaterial({
      color: '#ffffff',
      size: 1.4,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.sprayPoints = new THREE.Points(sprayGeo, sprayMat);
    for (let i = 0; i < MAX_SPRAY; i++) {
      this.sprayPool.push({ life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0 });
      this.sprayPositions[i * 3 + 1] = -9999;
    }

    // Persistent carve tracks decal pool
    const trackGeo = new THREE.PlaneGeometry(0.95, 2.2);
    trackGeo.rotateX(-Math.PI / 2);
    const trackMat = new THREE.MeshBasicMaterial({
      color: '#94a3b8',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.trackMesh = new THREE.InstancedMesh(trackGeo, trackMat, MAX_TRACKS);
    this.trackMesh.frustumCulled = false;
    this.dummy.position.set(0, -9999, 0);
    this.dummy.updateMatrix();
    for (let i = 0; i < MAX_TRACKS; i++) {
      this.trackMesh.setMatrixAt(i, this.dummy.matrix);
    }

    this.effectsGroup.add(this.sprayPoints, this.trackMesh);

    this.telemetry = this.createEmptyTelemetry();
    this.respawnAtSummit();
  }

  private createEmptyTelemetry(): RidingTelemetry {
    return {
      speedKmh: 0,
      elevationM: this.terrain.resort.peakElevationM,
      slopeDeg: 0,
      surface: 'groomed',
      pisteName: null,
      pisteDifficulty: null,
      airborne: false,
      airTime: 0,
      airDistanceM: 0,
      currentSpinDeg: 0,
      activeTrick: null,
      trickPoints: 0,
      comboCount: 0,
      scoreTotal: 0,
      tucking: false,
      braking: false,
      buttering: false,
      carvingIntensity: 0,
      edgeAngleDeg: 0,
      onLift: null,
      liftProgress: 0,
      nearbyLiftName: null,
      nearbyLiftId: null,
      worldX: 0,
      worldY: 0,
      worldZ: 0,
      headingRad: this.heading,
      crashed: false,
      nearMusicVenue: false,
      musicVolume: 0,
      radarFlash: null,
      toast: null,
      verticalDropSessionM: 0,
      runTimeSec: 0,
      stamina: 100,
    };
  }

  public setGear(gear: GearItem): void {
    this.gear = gear;
    this.model.applyGear(gear);
  }

  public setOutfit(outfit: RiderOutfit): void {
    this.outfit = outfit;
    this.model.applyOutfit(outfit);
  }

  public setWeatherPowderBoost(v: number): void {
    this.weatherPowderBoost = v;
  }

  public respawnAtSummit(): void {
    const sp = this.terrain.resort.spawn;
    this.teleportToNormalized(sp.x, sp.z, sp.yaw);
    this.showToast(this.terrain.resort.name, sp.label, this.terrain.resort.accentColor);
  }

  public teleportToNormalized(nx: number, nz: number, yaw?: number): void {
    const wx = clamp(nx, -0.88, 0.88) * this.terrain.halfSize;
    const wz = clamp(nz, -0.88, 0.88) * this.terrain.halfSize;
    this.teleportToWorld(wx, wz, yaw);
  }

  public teleportToWorld(wx: number, wz: number, yaw?: number): void {
    this.currentLift = null;
    this.airborne = false;
    this.airTime = 0;
    this.airSpinDeg = 0;
    this.crashTimer = 0;
    this.crevasseRescueTimer = 0;
    const h = this.terrain.getHeightAt(wx, wz);
    this.pos.set(wx, h, wz);
    this.lastGroundY = h;
    this.sessionStartY = h;
    this.lastTrackPos.copy(this.pos);

    if (yaw !== undefined) {
      this.heading = yaw;
    } else {
      const n = this.terrain.getNormalAt(wx, wz, this.normalTmp);
      if (Math.hypot(n.x, n.z) > 0.03) {
        this.heading = Math.atan2(n.x, n.z);
      }
    }
    this.vel.set(Math.sin(this.heading) * 4, 0, Math.cos(this.heading) * 4);
    this.model.root.position.copy(this.pos);
    this.model.root.rotation.set(0, this.heading, 0);
  }

  public tryToggleLift(): boolean {
    if (this.currentLift) {
      // Hop off lift smoothly onto snow beneath
      const dropX = this.pos.x;
      const dropZ = this.pos.z;
      const groundY = this.terrain.getHeightAt(dropX, dropZ);
      this.pos.y = groundY + 0.5;
      this.vel.set(Math.sin(this.heading) * 5, 0, Math.cos(this.heading) * 5);
      this.showToast('Disembarked', this.currentLift.def.name, '#38bdf8');
      this.currentLift = null;
      this.liftCooldown = 2.0;
      return true;
    }

    if (this.liftCooldown > 0) return false;
    const lift = this.lifts.findNearestBoardingLift(this.pos.x, this.pos.z, 34);
    if (!lift) return false;
    this.boardLift(lift);
    return true;
  }

  public boardLift(lift: WorkingLift): void {
    this.currentLift = lift;
    this.liftT = 0.02;
    this.airborne = false;
    this.vel.set(0, 0, 0);
    this.showToast(`Riding ${lift.def.name}`, `${lift.def.type === 'doubledecker' ? 'Double-Decker Cable Car' : lift.def.type.toUpperCase()} · Press L to hop off`, '#ff5e1a');
  }

  public showToast(title: string, subtitle: string, accent = '#ff5e1a'): void {
    this.toast = { title, subtitle, accent, timestamp: performance.now() };
  }

  private emitSpray(count: number, speed: number, sideDir: number, surface: SurfaceType): void {
    const color = surface === 'glacier' ? 0.9 : 1.0;
    const mat = this.sprayPoints.material as THREE.PointsMaterial;
    mat.size = surface === 'powder' ? 2.1 : surface === 'ice' ? 0.95 : 1.35;
    mat.color.setRGB(color, 0.97, 1.0);

    for (let i = 0; i < count; i++) {
      const idx = this.sprayCursor;
      this.sprayCursor = (this.sprayCursor + 1) % MAX_SPRAY;
      const p = this.sprayPool[idx];
      p.life = 0.5 + Math.random() * 0.55;
      p.maxLife = p.life;

      const spread = (Math.random() - 0.5) * 4.5;
      const backX = -Math.sin(this.heading);
      const backZ = -Math.cos(this.heading);
      const rightX = Math.cos(this.heading);
      const rightZ = -Math.sin(this.heading);

      this.sprayPositions[idx * 3] = this.pos.x + rightX * sideDir * 0.65 + (Math.random() - 0.5) * 0.8;
      this.sprayPositions[idx * 3 + 1] = this.pos.y + 0.35 + Math.random() * 0.4;
      this.sprayPositions[idx * 3 + 2] = this.pos.z + rightZ * sideDir * 0.65 + (Math.random() - 0.5) * 0.8;

      const burst = 2.0 + speed * (surface === 'powder' ? 0.34 : 0.22);
      p.vx = backX * burst * 0.45 + rightX * sideDir * burst * (0.6 + Math.random() * 0.6) + spread;
      p.vy = 2.0 + Math.random() * (surface === 'powder' ? 6.5 : 3.2);
      p.vz = backZ * burst * 0.45 + rightZ * sideDir * burst * (0.6 + Math.random() * 0.6) + spread;
    }
  }

  private placeCarveTrack(normal: THREE.Vector3): void {
    const isSki = this.gear.discipline === 'ski';
    const offsets = isSki ? [-0.22, 0.22] : [0];
    const rightX = Math.cos(this.heading);
    const rightZ = -Math.sin(this.heading);

    for (const off of offsets) {
      const idx = this.trackWriteIdx;
      this.trackWriteIdx = (this.trackWriteIdx + 1) % MAX_TRACKS;
      this.dummy.position.set(
        this.pos.x + rightX * off,
        this.pos.y + 0.08,
        this.pos.z + rightZ * off,
      );
      this.dummy.lookAt(
        this.dummy.position.x + Math.sin(this.heading),
        this.dummy.position.y,
        this.dummy.position.z + Math.cos(this.heading),
      );
      // Slight ground slope alignment
      this.dummy.rotation.x += Math.asin(clamp(-normal.z * Math.cos(this.heading) - normal.x * Math.sin(this.heading), -0.6, 0.6)) * 0.5;
      this.dummy.scale.set(isSki ? 0.35 : 0.68, 1, 1.35);
      this.dummy.updateMatrix();
      this.trackMesh.setMatrixAt(idx, this.dummy.matrix);
    }
    this.trackMesh.instanceMatrix.needsUpdate = true;
  }

  public update(dt: number, input: InputSnapshot): void {
    const clampedDt = Math.min(dt, 0.05);
    this.runTimeSec += clampedDt;
    if (this.liftCooldown > 0) this.liftCooldown -= clampedDt;
    if (this.comboTimer > 0) {
      this.comboTimer -= clampedDt;
      if (this.comboTimer <= 0) {
        this.comboCount = 0;
      }
    }

    // Update spray particles even when paused/on lift
    for (let i = 0; i < MAX_SPRAY; i++) {
      const p = this.sprayPool[i];
      if (p.life > 0) {
        p.life -= clampedDt;
        if (p.life <= 0) {
          this.sprayPositions[i * 3 + 1] = -9999;
        } else {
          p.vy -= 9.5 * clampedDt;
          this.sprayPositions[i * 3] += p.vx * clampedDt;
          this.sprayPositions[i * 3 + 1] += p.vy * clampedDt;
          this.sprayPositions[i * 3 + 2] += p.vz * clampedDt;
        }
      }
    }
    (this.sprayPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    // Riding a working lift!
    if (this.currentLift) {
      const lift = this.currentLift;
      const speed = Math.max(lift.def.speedMs * 2.2, 18); // pleasant brisk uphill ride
      this.liftT += (speed / Math.max(80, lift.lengthM)) * clampedDt;
      if (this.liftT >= 0.985) {
        // Auto-disembark at top summit station!
        const endPos = this.lifts.getRiderPositionOnLift(lift, 0.985);
        this.currentLift = null;
        this.liftCooldown = 2.0;
        const groundY = this.terrain.getHeightAt(endPos.x, endPos.z);
        this.pos.set(endPos.x, groundY + 0.2, endPos.z);
        // Point slightly downhill away from summit station
        const n = this.terrain.getNormalAt(endPos.x, endPos.z, this.normalTmp);
        this.heading = Math.hypot(n.x, n.z) > 0.04 ? Math.atan2(n.x, n.z) : Math.PI;
        this.vel.set(Math.sin(this.heading) * 6, 0, Math.cos(this.heading) * 6);
        this.showToast(`Summit Reached`, `${lift.def.name} · ${this.terrain.getElevationMeters(groundY)} m`, '#22c55e');
        return;
      }

      this.lifts.getRiderPositionOnLift(lift, this.liftT, this.pos);
      this.heading = Math.atan2(lift.dirVec.x, lift.dirVec.z);
      this.model.root.position.copy(this.pos);
      this.model.root.rotation.set(0, this.heading, 0);
      this.model.updatePose({
        lean: 0,
        tuck: 0,
        brake: 0,
        butter: 0,
        grab: false,
        airborne: false,
        onLift: lift.def.type !== 'teleski',
        speedNorm: 0,
        stance: this.outfit.stance,
      });

      this.telemetry = {
        ...this.telemetry,
        speedKmh: Math.round(lift.def.speedMs * 3.6),
        elevationM: this.terrain.getElevationMeters(this.pos.y),
        onLift: lift.def.name,
        liftProgress: this.liftT,
        nearbyLiftId: null,
        nearbyLiftName: null,
        airborne: false,
        worldX: this.pos.x,
        worldY: this.pos.y,
        worldZ: this.pos.z,
        headingRad: this.heading,
        radarFlash: this.radarFlash && performance.now() - this.radarFlash.timestamp < 2800 ? this.radarFlash : null,
        toast: this.toast && performance.now() - this.toast.timestamp < 3600 ? this.toast : null,
      };
      return;
    }

    // Crevasse auto-rescue
    if (this.crevasseRescueTimer > 0) {
      this.crevasseRescueTimer -= clampedDt;
      if (this.crevasseRescueTimer <= 0) {
        this.pos.x += 18;
        this.pos.z += 12;
        this.pos.y = this.terrain.getHeightAt(this.pos.x, this.pos.z) + 1.0;
        this.vel.set(0, 0, 0);
        this.showToast('Crevasse Rescue', 'Mountain patrol hoisted you clear!', '#38bdf8');
      }
      return;
    }

    // Sub-stepped physics integration for stable high-speed carving
    const subSteps = 2;
    const hDt = clampedDt / subSteps;

    let steerInput = 0;
    let tuckInput = input.tuckOrGrab;
    let brakeInput = input.down;
    let pumpInput = input.up;

    if (input.controlMode === 'mouse') {
      steerInput = clamp(-input.mouseSteerX * 1.45, -1, 1);
      if (input.mousePitchY < -0.35 || input.mouseDown) tuckInput = true;
      if (input.mousePitchY > 0.45) brakeInput = true;
      if (input.left) steerInput += 1;
      if (input.right) steerInput -= 1;
      steerInput = clamp(steerInput, -1, 1);
    } else {
      if (input.left) steerInput += 1;
      if (input.right) steerInput -= 1;
    }

    const isSki = this.gear.discipline === 'ski';
    const gripStat = this.gear.edgeGrip / 100; // 0.25..0.99
    const floatStat = this.gear.floatRating / 100;
    const stabStat = this.gear.stability / 100;
    const popStat = this.gear.pop / 100;

    let butterState = 0;
    let surfaceSample = this.terrain.sampleAt(this.pos.x, this.pos.z, this.normalTmp);

    for (let s = 0; s < subSteps; s++) {
      surfaceSample = this.terrain.sampleAt(this.pos.x, this.pos.z, this.normalTmp);
      const normal = surfaceSample.normal;
      const surface = surfaceSample.surface;
      this.lastSampleSurface = surface;

      // Dynamic surface grip/drag multipliers
      let surfGrip = 1.0;
      let surfDrag = 0.015;
      if (surface === 'groomed') {
        surfGrip = 1.06;
        surfDrag = 0.010;
      } else if (surface === 'powder') {
        surfGrip = 0.86 + floatStat * 0.22;
        surfDrag = 0.032 - floatStat * 0.014;
      } else if (surface === 'ice') {
        surfGrip = 0.48 + gripStat * 0.36;
        surfDrag = 0.005;
      } else if (surface === 'glacier') {
        surfGrip = 0.72 + gripStat * 0.20;
        surfDrag = 0.009;
      } else if (surface === 'park') {
        surfGrip = 0.96;
        surfDrag = 0.012;
      } else if (surface === 'rock') {
        surfGrip = 0.42;
        surfDrag = 0.09;
      }

      if (!this.airborne) {
        // Carving & steering feel tuned separately for Skis vs Snowboard
        const turnRate = isSki
          ? 2.15 + (1 - (this.gear.turnRadiusM - 11) / 20) * 0.65
          : 2.35 + (this.gear.flex < 5 ? 0.5 : 0.0);
        this.edgeAngle = damp(this.edgeAngle, steerInput, isSki ? 8.5 : 7.5, hDt);

        const speed = Math.hypot(this.vel.x, this.vel.z);
        const speedTurnScale = clamp(speed / 10, 0.35, 1.0);
        // Snowboard heel/toe asymmetry subtle feel
        let heelBonus = 1.0;
        if (!isSki) {
          const isHeelSide =
            (this.outfit.stance === 'regular' && this.edgeAngle < 0) ||
            (this.outfit.stance === 'goofy' && this.edgeAngle > 0);
          if (isHeelSide) heelBonus = 1.12;
        }
        this.heading = wrapAngle(this.heading + this.edgeAngle * turnRate * speedTurnScale * heelBonus * hDt);

        // Gravity projected onto terrain tangent plane
        const gravity = 28.0 * this.gear.speedBonus;
        const slopeX = -normal.x * gravity; // wait: normal points out of slope, downhill is +normal.x!
        const downX = normal.x * gravity * 0.96;
        const downZ = normal.z * gravity * 0.96;
        // Correct sign check: height decreases in +x if normal.x > 0 -> downhill IS (+normal.x, +normal.z)!
        this.vel.x += (downX + slopeX * 0) * hDt;
        this.vel.z += downZ * hDt;

        // Forward pumping / pushing (skating with poles or pumping board rollers!)
        const fwdX = Math.sin(this.heading);
        const fwdZ = Math.cos(this.heading);
        const rightX = Math.cos(this.heading);
        const rightZ = -Math.sin(this.heading);

        if (pumpInput) {
          if (speed < 18) {
            this.vel.x += fwdX * 14.0 * hDt;
            this.vel.z += fwdZ * 14.0 * hDt;
          } else {
            this.vel.x += fwdX * 4.5 * hDt;
            this.vel.z += fwdZ * 4.5 * hDt;
          }
          if (!isSki && speed < 15) {
            butterState = -1; // nose press butter!
          }
        }

        // Decompose velocity into forward & lateral along gear axis
        const vFwd = this.vel.x * fwdX + this.vel.z * fwdZ;
        const vLat = this.vel.x * rightX + this.vel.z * rightZ;

        // Carving converts lateral skid back into crisp forward momentum!
        const carveGrip = (2.8 + gripStat * 4.2 + stabStat * 1.4) * surfGrip;
        const dampedLat = damp(vLat, 0, carveGrip, hDt);
        const latLoss = Math.abs(vLat - dampedLat);
        const carveBoost = Math.abs(this.edgeAngle) > 0.25 ? latLoss * 0.28 : 0;

        // Braking (Ski snowplough wedge / Snowboard heel-edge hockey stop)
        let brakeFactor = 0;
        if (brakeInput) {
          brakeFactor = isSki ? 3.2 : 4.1;
          if (!isSki && speed < 18) butterState = 1; // tail press butter!
        }

        // Aerodynamic drag (huge difference when tucking!)
        const aeroDrag = tuckInput ? surfDrag * 0.38 : surfDrag * 0.92;
        const weatherDrag = this.weatherPowderBoost * (1 - floatStat * 0.55) * 0.012;
        const totalLinearDrag = aeroDrag + weatherDrag + brakeFactor * 0.38;

        let newFwd = vFwd + carveBoost;
        newFwd *= Math.max(0, 1 - totalLinearDrag * hDt);
        // High-speed terminal cap (~158 km/h on Racing tuck!)
        const maxSpeedMs = (tuckInput ? 44.0 : 34.5) * this.gear.speedBonus;
        newFwd = clamp(newFwd, -10, maxSpeedMs);

        // Quadratic air drag slightly tempers top speed
        const quad = (tuckInput ? 0.0022 : 0.0052) * newFwd * Math.abs(newFwd);
        newFwd -= quad * hDt;

        this.vel.x = fwdX * newFwd + rightX * dampedLat;
        this.vel.z = fwdZ * newFwd + rightZ * dampedLat;

        // Snowpark kickers launch the rider high!
        for (const ramp of this.props.ramps) {
          const dx = this.pos.x - ramp.x;
          const dz = this.pos.z - ramp.z;
          if (dx * dx + dz * dz < ramp.radius * ramp.radius && newFwd > 8) {
            this.airborne = true;
            this.airTime = 0;
            this.airSpinDeg = 0;
            this.airStartPos.copy(this.pos);
            this.vel.y = ramp.boostY * (0.85 + popStat * 0.3);
            this.onJump?.();
            this.showToast('Big Air!', 'Hold Shift to Grab · Q/E to Spin!', '#f59e0b');
            break;
          }
        }

        // Manual Jump / Ollie
        if (input.jumpJustPressed && !this.airborne) {
          this.airborne = true;
          this.airTime = 0;
          this.airSpinDeg = 0;
          this.airStartPos.copy(this.pos);
          this.vel.y = 9.5 + popStat * 4.5 + clamp(newFwd * 0.08, 0, 3.0);
          this.onJump?.();
        }
      } else {
        // Airborne physics & spins / shifties / grabs!
        this.airTime += hDt;
        this.vel.y -= 21.0 * hDt;

        const spinRate = isSki ? 300 : 360;
        if (input.spinLeft) {
          this.airSpinDeg += spinRate * hDt;
          this.heading = wrapAngle(this.heading + (spinRate * Math.PI * hDt) / 180);
        } else if (input.spinRight) {
          this.airSpinDeg -= spinRate * hDt;
          this.heading = wrapAngle(this.heading - (spinRate * Math.PI * hDt) / 180);
        } else if (Math.abs(steerInput) > 0.35) {
          this.airSpinDeg += steerInput * 190 * hDt;
          this.heading = wrapAngle(this.heading + (steerInput * 190 * Math.PI * hDt) / 180);
        }

        if (input.tuckOrGrab) {
          this.trickHoldTime += hDt;
          this.activeTrick = isSki
            ? this.airSpinDeg > 120
              ? 'Shifty Grab'
              : 'Japan Air'
            : steerInput > 0.2
              ? 'Method Grab'
              : steerInput < -0.2
                ? 'Tail Grab'
                : 'Indy Grab';
        }
      }

      // Integrate position
      this.pos.x += this.vel.x * hDt;
      this.pos.z += this.vel.z * hDt;
      this.pos.y += this.vel.y * hDt;

      // Keep inside playable alpine domain with soft banking bounce
      const bound = this.terrain.halfSize * 0.90;
      if (this.pos.x > bound) {
        this.pos.x = bound;
        this.vel.x = -Math.abs(this.vel.x) * 0.45;
      } else if (this.pos.x < -bound) {
        this.pos.x = -bound;
        this.vel.x = Math.abs(this.vel.x) * 0.45;
      }
      if (this.pos.z > bound) {
        this.pos.z = bound;
        this.vel.z = -Math.abs(this.vel.z) * 0.45;
      } else if (this.pos.z < -bound) {
        this.pos.z = -bound;
        this.vel.z = Math.abs(this.vel.z) * 0.45;
      }

      // Ground contact & landing resolution
      const groundY = this.terrain.getHeightAt(this.pos.x, this.pos.z);
      if (this.pos.y <= groundY) {
        if (this.airborne) {
          const distM = Math.hypot(this.pos.x - this.airStartPos.x, this.pos.z - this.airStartPos.z);
          this.airborne = false;
          this.onLand?.(clamp(Math.abs(this.vel.y) / 18, 0.2, 1), surface);

          if (this.airTime > 0.35) {
            const absSpin = Math.abs(this.airSpinDeg);
            const snappedSpin = Math.round(absSpin / 180) * 180;
            let pts = Math.round(distM * 8 + this.airTime * 120);
            const parts: string[] = [];
            if (snappedSpin >= 180) {
              pts += snappedSpin * 2;
              parts.push(`${snappedSpin}`);
            }
            if (this.activeTrick) {
              pts += Math.round(220 + this.trickHoldTime * 260);
              parts.push(this.activeTrick);
            }
            if (parts.length === 0) parts.push('Big Air');
            const label = parts.join(' ');
            this.comboCount = Math.min(8, this.comboCount + 1);
            const finalPts = pts * this.comboCount;
            this.trickPoints = finalPts;
            this.scoreTotal += finalPts;
            this.comboTimer = 4.2;

            if (distM > this.stats.longestAirM) this.stats.longestAirM = Math.round(distM);
            if (finalPts > this.stats.bestTrickPts) this.stats.bestTrickPts = finalPts;
            this.onTrickLand?.(label, finalPts);
            this.showToast(`${label}! +${finalPts}`, this.comboCount > 1 ? `${this.comboCount}× COMBO · ${Math.round(distM)} m` : `${Math.round(distM)} m jump`, '#f59e0b');
            this.onStatsUpdated?.();
          }

          this.airTime = 0;
          this.airSpinDeg = 0;
          this.trickHoldTime = 0;
          this.activeTrick = null;
        }
        this.pos.y = groundY;
        this.vel.y = 0;
      }

      // Crevasse hazard check (Chamonix!)
      if (surface === 'crevasse' && !this.airborne) {
        this.crevasseRescueTimer = 1.1;
        this.showToast('CREVASSE!', 'Hold tight — Patrol rescue inbound!', '#38bdf8');
      }
    }

    // Session stats accumulation
    const speedMs = Math.hypot(this.vel.x, this.vel.z);
    const speedKmh = speedMs * 3.6;
    if (speedKmh > this.stats.maxSpeedKmh) {
      this.stats.maxSpeedKmh = Math.round(speedKmh);
    }
    this.stats.totalDistanceM += speedMs * clampedDt;

    if (this.pos.y < this.lastGroundY && !this.airborne) {
      const dropM = (this.lastGroundY - this.pos.y) * ((this.terrain.resort.peakElevationM - this.terrain.resort.baseElevationM) / this.terrain.resort.verticalScaleM);
      this.sessionDropAccum += dropM;
      this.stats.totalVerticalM += dropM;
    }
    this.lastGroundY = this.pos.y;

    // Piste discovery check
    if (surfaceSample.piste && !this.stats.pistesVisited.includes(surfaceSample.piste.id)) {
      this.stats.pistesVisited.push(surfaceSample.piste.id);
      this.onDiscovery?.(surfaceSample.piste.name, `${surfaceSample.piste.difficulty.toUpperCase()} RUN DISCOVERED`);
      this.onStatsUpdated?.();
    }

    // Emit snow spray & carve tracks when carving / braking / powder riding
    if (!this.airborne && speedMs > 3.5) {
      const carveAmt = Math.abs(this.edgeAngle) + (brakeInput ? 0.9 : 0);
      if (carveAmt > 0.25 || surfaceSample.surface === 'powder') {
        const count = surfaceSample.surface === 'powder' ? 4 : Math.min(4, Math.ceil(carveAmt * 2));
        this.emitSpray(count, speedMs, this.edgeAngle >= 0 ? -1 : 1, surfaceSample.surface);
      }

      if (this.lastTrackPos.distanceToSquared(this.pos) > 3.2) {
        this.placeCarveTrack(surfaceSample.normal);
        this.lastTrackPos.copy(this.pos);
      }
    }

    // Speed-trap radars
    for (const radar of this.props.radars) {
      const dx = this.pos.x - radar.x;
      const dz = this.pos.z - radar.z;
      if (dx * dx + dz * dz < 16 * 16 && this.runTimeSec - radar.lastTriggered > 4.0) {
        radar.lastTriggered = this.runTimeSec;
        const prev = this.stats.radarRecords[radar.def.id] ?? 0;
        const isRecord = speedKmh > prev;
        if (isRecord) {
          this.stats.radarRecords[radar.def.id] = Math.round(speedKmh);
          this.onStatsUpdated?.();
        }
        this.props.flashRadar(radar, speedKmh);
        this.radarFlash = {
          name: radar.def.name,
          speedKmh: Math.round(speedKmh),
          isRecord,
          timestamp: performance.now(),
        };
        this.onRadar?.(speedKmh);
      }
    }

    // Hidden Easter Eggs discovery
    for (const egg of this.props.easterEggs) {
      if (this.stats.easterEggsFound.includes(egg.def.id)) continue;
      const dx = this.pos.x - egg.x;
      const dz = this.pos.z - egg.z;
      if (dx * dx + dz * dz < 34 * 34) {
        this.stats.easterEggsFound.push(egg.def.id);
        this.showToast(`SECRET FOUND: ${egg.def.name}`, egg.def.hint ?? 'Hidden alpine landmark!', '#22c55e');
        this.onDiscovery?.(egg.def.name, egg.def.hint ?? 'Hidden alpine landmark!');
        this.onStatsUpdated?.();
      }
    }

    // Music venue proximity (La Folie Douce / La Bergerie!)
    let musicVolume = 0;
    for (const v of this.props.musicVenues) {
      const d = Math.hypot(this.pos.x - v.x, this.pos.z - v.z);
      if (d < 190) {
        musicVolume = Math.max(musicVolume, clamp(1 - d / 190, 0, 1));
      }
    }

    // Update 3D rider mesh orientation & animated pose
    this.model.root.position.copy(this.pos);
    const pitch = this.airborne
      ? 0.08
      : clamp(
          Math.asin(clamp(
            surfaceSample.normal.x * Math.sin(this.heading) + surfaceSample.normal.z * Math.cos(this.heading),
            -0.65,
            0.65,
          )),
          -0.6,
          0.6,
        );
    this.model.root.rotation.order = 'YXZ';
    this.model.root.rotation.set(pitch, this.heading, 0);

    this.model.updatePose({
      lean: this.edgeAngle,
      tuck: tuckInput && !this.airborne ? 1 : 0,
      brake: brakeInput && !this.airborne ? 1 : 0,
      butter: butterState,
      grab: this.airborne && input.tuckOrGrab,
      airborne: this.airborne,
      onLift: false,
      speedNorm: clamp(speedKmh / 120, 0, 1),
      stance: this.outfit.stance,
    });

    const nearLift = this.lifts.findNearestBoardingLift(this.pos.x, this.pos.z, 34);

    this.telemetry = {
      speedKmh: Math.round(speedKmh),
      elevationM: surfaceSample.elevationM,
      slopeDeg: surfaceSample.slopeDeg,
      surface: this.lastSampleSurface,
      pisteName: surfaceSample.piste?.name ?? null,
      pisteDifficulty: surfaceSample.piste?.difficulty ?? null,
      airborne: this.airborne,
      airTime: Number(this.airTime.toFixed(1)),
      airDistanceM: this.airborne
        ? Math.round(Math.hypot(this.pos.x - this.airStartPos.x, this.pos.z - this.airStartPos.z))
        : 0,
      currentSpinDeg: Math.round(this.airSpinDeg),
      activeTrick: this.activeTrick,
      trickPoints: this.trickPoints,
      comboCount: this.comboCount,
      scoreTotal: this.scoreTotal,
      tucking: tuckInput && !this.airborne,
      braking: brakeInput && !this.airborne,
      buttering: butterState !== 0,
      carvingIntensity: clamp(Math.abs(this.edgeAngle) * (speedKmh / 45), 0, 1),
      edgeAngleDeg: Math.round(this.edgeAngle * 52),
      onLift: null,
      liftProgress: 0,
      nearbyLiftName: nearLift?.def.name ?? null,
      nearbyLiftId: nearLift?.def.id ?? null,
      worldX: this.pos.x,
      worldY: this.pos.y,
      worldZ: this.pos.z,
      headingRad: this.heading,
      crashed: this.crashTimer > 0,
      nearMusicVenue: musicVolume > 0.08,
      musicVolume,
      radarFlash: this.radarFlash && performance.now() - this.radarFlash.timestamp < 2800 ? this.radarFlash : null,
      toast: this.toast && performance.now() - this.toast.timestamp < 3600 ? this.toast : null,
      verticalDropSessionM: Math.round(this.sessionDropAccum),
      runTimeSec: this.runTimeSec,
      stamina: 100,
    };
  }
}
