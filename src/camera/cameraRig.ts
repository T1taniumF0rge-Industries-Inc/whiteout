import * as THREE from 'three';
import type { CameraMode } from '../core/types';
import { clamp, damp } from '../core/noise';
import type { AlpineTerrain } from '../world/terrain';

export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  private mode: CameraMode = 'chase';
  private curPos = new THREE.Vector3();
  private curLook = new THREE.Vector3();
  private smoothYaw = Math.PI;
  private droneAngle = 0.55;
  private initialized = false;
  private headBob = 0;

  constructor(camera: THREE.PerspectiveCamera, initialMode: CameraMode) {
    this.camera = camera;
    this.mode = initialMode;
  }

  public getMode(): CameraMode {
    return this.mode;
  }

  public setMode(mode: CameraMode): void {
    this.mode = mode;
  }

  public cycleMode(): CameraMode {
    const order: CameraMode[] = ['chase', 'gopro', 'drone', 'nose'];
    const idx = (order.indexOf(this.mode) + 1) % order.length;
    this.mode = order[idx];
    return this.mode;
  }

  public reset(riderPos: THREE.Vector3, heading: number): void {
    this.smoothYaw = heading;
    const backX = -Math.sin(heading) * 12;
    const backZ = -Math.cos(heading) * 12;
    this.curPos.set(riderPos.x + backX, riderPos.y + 6.5, riderPos.z + backZ);
    this.curLook.set(riderPos.x + Math.sin(heading) * 8, riderPos.y + 1.5, riderPos.z + Math.cos(heading) * 8);
    this.initialized = true;
    this.camera.position.copy(this.curPos);
    this.camera.lookAt(this.curLook);
  }

  public update(
    dt: number,
    riderPos: THREE.Vector3,
    heading: number,
    speedKmh: number,
    edgeAngle: number,
    onLift: boolean,
    terrain: AlpineTerrain,
  ): void {
    if (!this.initialized) this.reset(riderPos, heading);

    // Smooth angle wrap lerp
    let diff = heading - this.smoothYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.smoothYaw += diff * (1 - Math.exp(-6.2 * dt));

    const fwdX = Math.sin(this.smoothYaw);
    const fwdZ = Math.cos(this.smoothYaw);
    const rightX = Math.cos(this.smoothYaw);
    const rightZ = -Math.sin(this.smoothYaw);
    const speedNorm = clamp(speedKmh / 120, 0, 1.2);

    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();
    let targetFov = 62;

    if (this.mode === 'chase') {
      const dist = onLift ? 18 : 9.8 + speedNorm * 3.8;
      const height = onLift ? 8.5 : 4.2 + speedNorm * 1.4;
      desiredPos.set(
        riderPos.x - fwdX * dist + rightX * edgeAngle * 1.8,
        riderPos.y + height,
        riderPos.z - fwdZ * dist + rightZ * edgeAngle * 1.8,
      );
      desiredLook.set(
        riderPos.x + fwdX * 14,
        riderPos.y + (onLift ? 1.2 : 1.0),
        riderPos.z + fwdZ * 14,
      );
      targetFov = 62 + speedNorm * 14;
    } else if (this.mode === 'gopro') {
      this.headBob += dt * (4 + speedNorm * 10);
      const bobY = Math.sin(this.headBob) * (0.04 + speedNorm * 0.05);
      desiredPos.set(
        riderPos.x + fwdX * 0.25,
        riderPos.y + 1.72 + bobY,
        riderPos.z + fwdZ * 0.25,
      );
      desiredLook.set(
        riderPos.x + Math.sin(heading) * 24,
        riderPos.y + 0.55 - speedNorm * 1.2,
        riderPos.z + Math.cos(heading) * 24,
      );
      targetFov = 86 + speedNorm * 22; // iconic ultra-wide dynamic GoPro action cam FOV!
    } else if (this.mode === 'drone') {
      this.droneAngle += dt * 0.24;
      const r = 24 + speedNorm * 10;
      const sideBias = Math.sin(this.droneAngle) * 0.85;
      desiredPos.set(
        riderPos.x - fwdX * r * 0.65 + rightX * r * sideBias,
        riderPos.y + 14.5 + Math.sin(this.droneAngle * 1.3) * 3.5,
        riderPos.z - fwdZ * r * 0.65 + rightZ * r * sideBias,
      );
      desiredLook.set(riderPos.x + fwdX * 6, riderPos.y + 1.2, riderPos.z + fwdZ * 6);
      targetFov = 58 + speedNorm * 8;
    } else {
      // Nose / Ski-Tip Cam!
      desiredPos.set(
        riderPos.x + Math.sin(heading) * 1.15,
        riderPos.y + 0.42,
        riderPos.z + Math.cos(heading) * 1.15,
      );
      desiredLook.set(
        riderPos.x + Math.sin(heading) * 32,
        riderPos.y - 1.2,
        riderPos.z + Math.cos(heading) * 32,
      );
      targetFov = 92 + speedNorm * 18;
    }

    // Prevent camera from clipping under terrain
    if (!onLift && this.mode !== 'gopro' && this.mode !== 'nose') {
      const groundAtCam = terrain.getHeightAt(desiredPos.x, desiredPos.z);
      if (desiredPos.y < groundAtCam + 1.6) {
        desiredPos.y = groundAtCam + 1.6;
      }
    }

    const posLambda = this.mode === 'gopro' || this.mode === 'nose' ? 28 : 8.5;
    const lookLambda = this.mode === 'gopro' || this.mode === 'nose' ? 30 : 12.0;

    this.curPos.x = damp(this.curPos.x, desiredPos.x, posLambda, dt);
    this.curPos.y = damp(this.curPos.y, desiredPos.y, posLambda, dt);
    this.curPos.z = damp(this.curPos.z, desiredPos.z, posLambda, dt);

    this.curLook.x = damp(this.curLook.x, desiredLook.x, lookLambda, dt);
    this.curLook.y = damp(this.curLook.y, desiredLook.y, lookLambda, dt);
    this.curLook.z = damp(this.curLook.z, desiredLook.z, lookLambda, dt);

    this.camera.position.copy(this.curPos);
    this.camera.lookAt(this.curLook);

    if (this.mode === 'gopro' || this.mode === 'nose') {
      this.camera.rotation.z += -edgeAngle * (this.mode === 'gopro' ? 0.14 : 0.22);
    }

    this.camera.fov = damp(this.camera.fov, targetFov, 5.5, dt);
    this.camera.updateProjectionMatrix();
  }
}
