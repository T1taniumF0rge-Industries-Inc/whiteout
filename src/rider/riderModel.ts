import * as THREE from 'three';
import type { Discipline, GearItem, GoggleLens, RiderOutfit } from '../core/types';
import { getTopsheetTexture } from '../gear/topsheet';

function getGoggleLensMaterialProps(lens: GoggleLens): { color: string; emissive: string; roughness: number; metalness: number } {
  switch (lens) {
    case 'photochromic':
      return { color: '#38bdf8', emissive: '#0c4a6e', roughness: 0.08, metalness: 0.85 };
    case 'mirror-blue':
      return { color: '#0284c7', emissive: '#0369a1', roughness: 0.05, metalness: 0.92 };
    case 'fire-orange':
      return { color: '#f97316', emissive: '#9a3412', roughness: 0.06, metalness: 0.88 };
    case 'emerald':
      return { color: '#10b981', emissive: '#065f46', roughness: 0.06, metalness: 0.88 };
    case 'blackout':
      return { color: '#0f172a', emissive: '#000000', roughness: 0.06, metalness: 0.95 };
    case 'clear-yellow':
      return { color: '#fde047', emissive: '#713f12', roughness: 0.14, metalness: 0.45 };
  }
}

function createJacketTexture(outfit: RiderOutfit): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = outfit.jacketColor;
  ctx.fillRect(0, 0, 256, 256);

  if (outfit.jacketPattern === 'colorblock') {
    ctx.fillStyle = outfit.jacketAccent;
    ctx.fillRect(0, 0, 256, 86);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 86, 256, 10);
  } else if (outfit.jacketPattern === 'stripe') {
    ctx.fillStyle = outfit.jacketAccent;
    for (let i = 0; i < 6; i++) {
      ctx.fillRect(0, 32 + i * 38, 256, 14);
    }
  } else if (outfit.jacketPattern === 'chevron') {
    ctx.fillStyle = outfit.jacketAccent;
    for (let y = 0; y < 256; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y + 36);
      ctx.lineTo(128, y);
      ctx.lineTo(256, y + 36);
      ctx.lineTo(256, y + 60);
      ctx.lineTo(128, y + 24);
      ctx.lineTo(0, y + 60);
      ctx.closePath();
      ctx.fill();
    }
  } else if (outfit.jacketPattern === 'camo') {
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = i % 2 === 0 ? outfit.jacketAccent : 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.ellipse((i * 59) % 256, (i * 83) % 256, 26 + (i % 14), 16 + (i % 9), i * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (outfit.jacketPattern === 'topo') {
    ctx.strokeStyle = outfit.jacketAccent;
    ctx.lineWidth = 3;
    for (let i = 0; i < 12; i++) {
      ctx.beginPath();
      for (let x = 0; x <= 256; x += 8) {
        const y = i * 22 + Math.sin(x * 0.04 + i) * 14;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface RiderPoseInput {
  lean: number; // -1..1 carve lean
  tuck: number; // 0..1 aero tuck
  brake: number; // 0..1 snowplough/hockey stop
  butter: number; // -1 nose, +1 tail
  grab: boolean;
  airborne: boolean;
  onLift: boolean;
  speedNorm: number; // 0..1
  stance: 'regular' | 'goofy';
}

export class RiderModel {
  public readonly root = new THREE.Group();
  private readonly bodyPivot = new THREE.Group();
  private readonly torso = new THREE.Group();
  private readonly headGroup = new THREE.Group();
  private readonly armL = new THREE.Group();
  private readonly armR = new THREE.Group();
  private readonly legL = new THREE.Group();
  private readonly legR = new THREE.Group();
  private readonly skiLGroup = new THREE.Group();
  private readonly skiRGroup = new THREE.Group();
  private readonly boardGroup = new THREE.Group();
  private readonly polesGroup = new THREE.Group();
  private readonly backpackGroup = new THREE.Group();

  private jacketMat = new THREE.MeshStandardMaterial({ roughness: 0.62 });
  private pantsMat = new THREE.MeshStandardMaterial({ roughness: 0.68 });
  private helmetMat = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.15 });
  private beanieMat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  private goggleFrameMat = new THREE.MeshStandardMaterial({ roughness: 0.4 });
  private goggleLensMat = new THREE.MeshStandardMaterial({ roughness: 0.08, metalness: 0.85 });
  private glovesMat = new THREE.MeshStandardMaterial({ roughness: 0.78 });
  private bootMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.55 });
  private skinMat = new THREE.MeshStandardMaterial({ color: '#e6b89c', roughness: 0.8 });
  private gearMat = new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.15 });

  private helmetMesh: THREE.Mesh;
  private beanieMesh: THREE.Mesh;
  private goggleGroup = new THREE.Group();
  private discipline: Discipline = 'ski';

  constructor(outfit: RiderOutfit, gear: GearItem) {
    this.root.name = 'rider-root';
    this.root.add(this.bodyPivot);

    // Legs (with boots)
    const thighGeo = new THREE.CapsuleGeometry(0.12, 0.32, 4, 8);
    const legLMesh = new THREE.Mesh(thighGeo, this.pantsMat);
    legLMesh.position.y = 0.45;
    legLMesh.castShadow = true;
    const bootL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.32), this.bootMat);
    bootL.position.set(0, 0.1, 0.06);
    this.legL.position.set(-0.16, 0.08, 0);
    this.legL.add(legLMesh, bootL);

    const legRMesh = legLMesh.clone();
    const bootR = bootL.clone();
    this.legR.position.set(0.16, 0.08, 0);
    this.legR.add(legRMesh, bootR);

    this.bodyPivot.add(this.legL, this.legR);

    // Torso
    const torsoMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.36, 5, 10), this.jacketMat);
    torsoMesh.position.y = 0.36;
    torsoMesh.scale.set(1.08, 1.0, 0.78);
    torsoMesh.castShadow = true;
    this.torso.position.set(0, 0.72, 0);
    this.torso.add(torsoMesh);

    // Backpack container (attached to torso back)
    this.backpackGroup.position.set(0, 0.34, -0.22);
    this.torso.add(this.backpackGroup);

    // Arms
    const armGeo = new THREE.CapsuleGeometry(0.085, 0.34, 4, 8);
    const armLMesh = new THREE.Mesh(armGeo, this.jacketMat);
    armLMesh.position.y = -0.22;
    const gloveL = new THREE.Mesh(new THREE.SphereGeometry(0.075, 6, 6), this.glovesMat);
    gloveL.position.y = -0.46;
    this.armL.position.set(-0.32, 0.56, 0);
    this.armL.add(armLMesh, gloveL);

    const armRMesh = armLMesh.clone();
    const gloveR = gloveL.clone();
    this.armR.position.set(0.32, 0.56, 0);
    this.armR.add(armRMesh, gloveR);

    // Ski poles attached to hands
    const poleMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.7, roughness: 0.3 });
    const poleGeo = new THREE.CylinderGeometry(0.014, 0.012, 1.15, 5);
    const poleL = new THREE.Mesh(poleGeo, poleMat);
    poleL.position.set(0, -0.58, -0.35);
    poleL.rotation.x = 1.12;
    const poleR = poleL.clone();
    this.armL.add(poleL);
    this.armR.add(poleR);
    // Keep poles as named refs on armL/R via userData
    this.armL.userData.pole = poleL;
    this.armR.userData.pole = poleR;

    // Head + headwear + goggles
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), this.skinMat);
    headMesh.position.y = 0.14;
    this.helmetMesh = new THREE.Mesh(new THREE.SphereGeometry(0.215, 14, 10), this.helmetMat);
    this.helmetMesh.position.y = 0.18;
    this.helmetMesh.scale.set(1.0, 0.96, 1.08);
    this.helmetMesh.castShadow = true;

    this.beanieMesh = new THREE.Mesh(new THREE.SphereGeometry(0.205, 12, 10), this.beanieMat);
    this.beanieMesh.position.y = 0.21;
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), this.beanieMat);
    pom.position.y = 0.42;
    this.beanieMesh.add(pom);

    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.11, 0.08), this.goggleFrameMat);
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.085, 0.04), this.goggleLensMat);
    lens.position.z = 0.032;
    this.goggleGroup.add(frame, lens);
    this.goggleGroup.position.set(0, 0.16, 0.175);

    this.headGroup.position.set(0, 0.72, 0.02);
    this.headGroup.add(headMesh, this.helmetMesh, this.beanieMesh, this.goggleGroup);

    this.torso.add(this.armL, this.armR, this.headGroup);
    this.bodyPivot.add(this.torso);

    // Skis (twin curved planks with live topsheet texture)
    const skiGeo = new THREE.BoxGeometry(0.14, 0.03, 1.95);
    const skiLMesh = new THREE.Mesh(skiGeo, this.gearMat);
    skiLMesh.position.y = 0.025;
    skiLMesh.castShadow = true;
    const tipL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.26), this.gearMat);
    tipL.position.set(0, 0.065, 1.05);
    tipL.rotation.x = -0.35;
    this.skiLGroup.position.set(-0.18, 0.01, 0);
    this.skiLGroup.add(skiLMesh, tipL);

    const skiRMesh = skiLMesh.clone();
    const tipR = tipL.clone();
    this.skiRGroup.position.set(0.18, 0.01, 0);
    this.skiRGroup.add(skiRMesh, tipR);

    // Snowboard
    const boardGeo = new THREE.BoxGeometry(0.32, 0.032, 1.72);
    const boardMesh = new THREE.Mesh(boardGeo, this.gearMat);
    boardMesh.position.y = 0.025;
    boardMesh.castShadow = true;
    const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.032, 12, 1, false, 0, Math.PI), this.gearMat);
    nose.position.set(0, 0.06, 0.88);
    nose.rotation.z = Math.PI / 2;
    nose.rotation.x = -0.25;
    const tail = nose.clone();
    tail.position.set(0, 0.06, -0.88);
    tail.rotation.z = -Math.PI / 2;
    tail.rotation.x = 0.25;
    this.boardGroup.add(boardMesh, nose, tail);

    this.bodyPivot.add(this.skiLGroup, this.skiRGroup, this.boardGroup);

    this.applyOutfit(outfit);
    this.applyGear(gear);
  }

  public applyOutfit(outfit: RiderOutfit): void {
    this.jacketMat.map?.dispose();
    this.jacketMat.map = createJacketTexture(outfit);
    this.jacketMat.color.set('#ffffff');
    this.jacketMat.needsUpdate = true;

    this.pantsMat.color.set(outfit.pantsColor);
    this.helmetMat.color.set(outfit.headwearColor);
    this.beanieMat.color.set(outfit.headwearColor);
    this.glovesMat.color.set(outfit.glovesColor);
    this.goggleFrameMat.color.set(outfit.goggleFrameColor);

    const lensProps = getGoggleLensMaterialProps(outfit.goggleLens);
    this.goggleLensMat.color.set(lensProps.color);
    this.goggleLensMat.emissive.set(lensProps.emissive);
    this.goggleLensMat.roughness = lensProps.roughness;
    this.goggleLensMat.metalness = lensProps.metalness;

    this.helmetMesh.visible = outfit.headwear !== 'beanie';
    this.beanieMesh.visible = outfit.headwear === 'beanie';
    this.goggleGroup.position.set(0, outfit.headwear === 'helmet_goggles_up' ? 0.28 : 0.16, outfit.headwear === 'helmet_goggles_up' ? 0.18 : 0.175);
    this.goggleGroup.rotation.x = outfit.headwear === 'helmet_goggles_up' ? -0.35 : 0;

    // Rebuild backpack geometry
    while (this.backpackGroup.children.length > 0) {
      this.backpackGroup.remove(this.backpackGroup.children[0]);
    }
    if (outfit.backpack !== 'none') {
      const packMat = new THREE.MeshStandardMaterial({ color: outfit.backpackColor, roughness: 0.72 });
      const size =
        outfit.backpack === 'minimal'
          ? [0.28, 0.36, 0.11]
          : outfit.backpack === 'avalanche'
            ? [0.34, 0.46, 0.18]
            : [0.36, 0.50, 0.20];
      const pack = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), packMat);
      pack.castShadow = true;
      this.backpackGroup.add(pack);

      if (outfit.backpack === 'avalanche') {
        const handleMat = new THREE.MeshStandardMaterial({ color: '#ff5e1a', roughness: 0.4 });
        const canister = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.24, 8), handleMat);
        canister.position.set(0.11, 0.18, -0.06);
        this.backpackGroup.add(canister);
      }
    }
  }

  public applyGear(gear: GearItem): void {
    this.discipline = gear.discipline;
    const tex = getTopsheetTexture(gear);
    this.gearMat.map = tex;
    this.gearMat.color.set('#ffffff');
    this.gearMat.needsUpdate = true;

    const isSki = gear.discipline === 'ski';
    this.skiLGroup.visible = isSki;
    this.skiRGroup.visible = isSki;
    this.boardGroup.visible = !isSki;

    const poleL = this.armL.userData.pole as THREE.Object3D | undefined;
    const poleR = this.armR.userData.pole as THREE.Object3D | undefined;
    if (poleL) poleL.visible = isSki;
    if (poleR) poleR.visible = isSki;

    const lenScale = isSki ? gear.lengthCm / 180 : gear.lengthCm / 158;
    const widthScale = isSki ? gear.waistMm / 92 : gear.waistMm / 254;
    this.skiLGroup.scale.set(widthScale, 1, lenScale);
    this.skiRGroup.scale.set(widthScale, 1, lenScale);
    this.boardGroup.scale.set(widthScale, 1, lenScale);
  }

  public updatePose(p: RiderPoseInput): void {
    if (this.discipline === 'ski') {
      // Forward ski stance
      this.bodyPivot.rotation.y = 0;
      this.bodyPivot.rotation.z = -p.lean * 0.42;
      const crouch = p.tuck * 0.22 + (p.brake * 0.10) + (Math.abs(p.lean) * 0.08);
      this.torso.position.y = p.onLift ? 0.56 : 0.72 - crouch;
      this.torso.rotation.x = p.onLift ? -0.08 : 0.22 + p.tuck * 0.65 - p.brake * 0.18;
      this.torso.rotation.y = 0;

      // Snowplough wedge vs parallel carving skis
      const wedge = p.brake * 0.34;
      this.skiLGroup.rotation.set(0, -wedge, p.lean * 0.36);
      this.skiRGroup.rotation.set(0, wedge, p.lean * 0.36);
      this.legL.position.x = -0.16 - p.brake * 0.09;
      this.legR.position.x = 0.16 + p.brake * 0.09;

      // Arms & pole posture
      this.armL.rotation.set(p.tuck ? -0.9 : -0.35, 0, -0.32 - (p.grab ? 0.3 : 0));
      this.armR.rotation.set(p.tuck ? -0.9 : -0.35, 0, 0.32 + (p.grab ? 0.3 : 0));
      if (p.airborne && p.grab) {
        this.torso.rotation.x = 0.75;
        this.armL.rotation.x = -1.25;
        this.armR.rotation.x = -1.25;
      }
      this.headGroup.rotation.x = p.tuck ? -0.58 : -0.16;
    } else {
      // Sideways snowboard stance (regular vs goofy!)
      const stanceSign = p.stance === 'regular' ? 1 : -1;
      this.bodyPivot.rotation.y = p.onLift ? 0 : stanceSign * (Math.PI * 0.36);
      this.bodyPivot.rotation.z = -p.lean * 0.48 * stanceSign;

      // Buttering / nose-tail press tilt
      this.boardGroup.rotation.x = p.butter * 0.28;
      this.boardGroup.rotation.z = p.lean * 0.32;
      this.legL.position.set(0, 0.08, -0.34);
      this.legR.position.set(0, 0.08, 0.34);

      const crouch = p.tuck * 0.16 + Math.abs(p.lean) * 0.12 + (p.grab ? 0.24 : 0);
      this.torso.position.y = p.onLift ? 0.56 : 0.72 - crouch;
      this.torso.rotation.x = p.grab ? 0.55 : p.butter * 0.25;
      this.torso.rotation.y = -stanceSign * 0.22 + p.lean * 0.15;

      // Arms wide for balance, tucking in for grabs!
      this.armL.rotation.set(p.grab ? -1.1 : -0.15, 0, p.grab ? -0.5 : -0.82);
      this.armR.rotation.set(p.grab ? -0.95 : -0.15, 0, p.grab ? 0.35 : 0.82);
      this.headGroup.rotation.y = -stanceSign * 0.9;
      this.headGroup.rotation.x = -0.08;
    }

    if (p.onLift) {
      this.legL.rotation.x = -0.95;
      this.legR.rotation.x = -0.95;
    } else {
      this.legL.rotation.x = 0;
      this.legR.rotation.x = 0;
    }
  }

  public getHeadWorldPosition(out = new THREE.Vector3()): THREE.Vector3 {
    this.headGroup.getWorldPosition(out);
    return out;
  }
}
