import * as THREE from 'three';
import type { CountryNode } from '../core/types';
import { WORLD_COUNTRIES } from './resorts';

function latLonToVec3(latDeg: number, lonDeg: number, radius: number): THREE.Vector3 {
  const phi = ((90 - latDeg) * Math.PI) / 180;
  const theta = ((lonDeg + 180) * Math.PI) / 180;
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
}

/**
 * Generates a crisp procedural Earth texture with continents, snow belts,
 * ocean depth gradients, and fine lat/lon graticule — 100% offline!
 */
function createEarthTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const toX = (lon: number) => ((lon + 180) / 360) * w;
  const toY = (lat: number) => ((90 - lat) / 180) * h;

  // Deep alpine sapphire ocean
  const oceanGrad = ctx.createLinearGradient(0, 0, 0, h);
  oceanGrad.addColorStop(0, '#0f172a');
  oceanGrad.addColorStop(0.25, '#0b2545');
  oceanGrad.addColorStop(0.5, '#0e335c');
  oceanGrad.addColorStop(0.75, '#0b2545');
  oceanGrad.addColorStop(1, '#1e293b');
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle graticule lines
  ctx.strokeStyle = 'rgba(148, 197, 255, 0.12)';
  ctx.lineWidth = 1;
  for (let lon = -180; lon <= 180; lon += 20) {
    ctx.beginPath();
    ctx.moveTo(toX(lon), 0);
    ctx.lineTo(toX(lon), h);
    ctx.stroke();
  }
  for (let lat = -80; lat <= 80; lat += 20) {
    ctx.beginPath();
    ctx.moveTo(0, toY(lat));
    ctx.lineTo(w, toY(lat));
    ctx.stroke();
  }

  const drawPoly = (pts: [number, number][], fill: string, stroke?: string) => {
    ctx.beginPath();
    pts.forEach(([lon, lat], i) => {
      if (i === 0) ctx.moveTo(toX(lon), toY(lat));
      else ctx.lineTo(toX(lon), toY(lat));
    });
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  };

  const land = '#334e68';
  const landHi = '#486581';

  // North America
  drawPoly([[-168, 65], [-140, 70], [-100, 72], [-75, 62], [-56, 52], [-66, 44], [-80, 26], [-97, 22], [-104, 18], [-112, 26], [-125, 42], [-138, 58], [-164, 56]], land, '#627d98');
  // Greenland
  drawPoly([[-54, 62], [-44, 80], [-20, 82], [-22, 68], [-42, 60]], '#dbeafe', '#93c5fd');
  // South America
  drawPoly([[-82, 10], [-60, 10], [-36, -6], [-42, -26], [-66, -54], [-76, -42], [-81, -6]], land, '#627d98');
  // Europe
  drawPoly([[-10, 36], [-9, 44], [-4, 48], [2, 52], [8, 58], [14, 68], [28, 70], [40, 66], [38, 46], [28, 40], [16, 40], [8, 44], [0, 38]], landHi, '#829ab1');
  // Highlight France Alps gently!
  drawPoly([[-2, 43], [-2, 49], [7, 49], [8, 44], [4, 42]], '#f97316', '#ffffff');
  // Africa
  drawPoly([[-17, 15], [-6, 35], [10, 37], [32, 31], [44, 12], [40, -14], [28, -33], [16, -33], [12, -4], [-4, 5]], land, '#627d98');
  // Asia
  drawPoly([[32, 44], [42, 68], [90, 74], [145, 70], [170, 64], [150, 48], [140, 36], [124, 24], [105, 10], [92, 22], [76, 8], [60, 26], [42, 28]], landHi, '#829ab1');
  // Japan
  drawPoly([[130, 32], [136, 36], [142, 42], [145, 45], [141, 37], [132, 31]], '#64748b', '#94a3b8');
  // Australia
  drawPoly([[114, -22], [136, -12], [154, -24], [148, -38], [128, -34], [114, -30]], land, '#627d98');
  // Antarctica snow belt
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, toY(-68), w, h - toY(-68));
  ctx.fillStyle = 'rgba(226,232,240,0.45)';
  ctx.fillRect(0, 0, w, toY(76));

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class GlobeScene {
  public readonly scene = new THREE.Scene();
  public readonly camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 100);
  public readonly globeGroup = new THREE.Group();
  private readonly markerMeshes: { mesh: THREE.Mesh; ring: THREE.Mesh; country: CountryNode }[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly radius = 2.4;
  private rotY = -1.68; // initially facing Europe & the French Alps!
  private rotX = 0.72;
  private targetRotY = -1.68;
  private targetRotX = 0.72;
  private targetDist = 6.2;
  private isDragging = false;
  private lastX = 0;
  private lastY = 0;
  private elapsed = 0;

  public onSelectCountry?: (country: CountryNode) => void;
  public onHoverCountry?: (country: CountryNode | null) => void;

  constructor() {
    this.scene.background = new THREE.Color('#040914');

    // Ambient starfield
    const starCount = 900;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 18 + Math.random() * 25;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      starPos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      starPos[i * 3 + 1] = r * Math.cos(ph);
      starPos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({ color: '#e2e8f0', size: 0.08, transparent: true, opacity: 0.75 });
    this.scene.add(new THREE.Points(starGeo, starMat));

    // Lighting
    const sun = new THREE.DirectionalLight('#ffffff', 2.2);
    sun.position.set(8, 6, 9);
    const rim = new THREE.DirectionalLight('#38bdf8', 0.9);
    rim.position.set(-7, 2, -6);
    const amb = new THREE.AmbientLight('#94a3b8', 0.55);
    this.scene.add(sun, rim, amb);

    // Earth Sphere
    const earthTex = createEarthTexture();
    const earthMat = new THREE.MeshStandardMaterial({
      map: earthTex,
      roughness: 0.62,
      metalness: 0.12,
    });
    const earth = new THREE.Mesh(new THREE.SphereGeometry(this.radius, 64, 48), earthMat);
    this.globeGroup.add(earth);

    // Atmospheric Fresnel glow shell
    const glowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      vertexShader: `
        varying vec3 vNorm;
        varying vec3 vView;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNorm = normalize(normalMatrix * normal);
          vView = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying vec3 vNorm;
        varying vec3 vView;
        void main() {
          float rim = pow(1.0 - abs(dot(vNorm, vView)), 3.2);
          gl_FragColor = vec4(0.22, 0.74, 0.98, rim * 0.75);
        }
      `,
    });
    const glow = new THREE.Mesh(new THREE.SphereGeometry(this.radius * 1.12, 48, 36), glowMat);
    this.globeGroup.add(glow);

    // Country markers
    for (const country of WORLD_COUNTRIES) {
      const pos = latLonToVec3(country.lat, country.lon, this.radius + 0.05);
      const color = country.unlocked ? '#ff5e1a' : '#64748b';
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(country.unlocked ? 0.085 : 0.055, 16, 16),
        new THREE.MeshStandardMaterial({
          color,
          emissive: country.unlocked ? '#ff5e1a' : '#334155',
          emissiveIntensity: country.unlocked ? 1.4 : 0.4,
        }),
      );
      dot.position.copy(pos);
      dot.userData.country = country;

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.11, 0.155, 24),
        new THREE.MeshBasicMaterial({
          color: country.unlocked ? '#38bdf8' : '#94a3b8',
          side: THREE.DoubleSide,
          transparent: true,
          opacity: country.unlocked ? 0.95 : 0.4,
        }),
      );
      ring.position.copy(pos.clone().multiplyScalar(1.008));
      ring.lookAt(pos.clone().multiplyScalar(2));

      this.globeGroup.add(dot, ring);
      this.markerMeshes.push({ mesh: dot, ring, country });
    }

    this.scene.add(this.globeGroup);
    this.camera.position.set(0, 0.2, 6.2);
    this.camera.lookAt(0, 0, 0);
  }

  public focusCountry(countryId: string): void {
    const c = WORLD_COUNTRIES.find((x) => x.id === countryId);
    if (!c) return;
    // Rotate globe so lat/lon faces +Z camera
    this.targetRotY = -((c.lon + 90) * Math.PI) / 180;
    this.targetRotX = (c.lat * Math.PI) / 180;
    this.targetDist = c.unlocked ? 5.15 : 5.85;
  }

  public attachPointer(canvas: HTMLCanvasElement): () => void {
    let downX = 0;
    let downY = 0;
    const onDown = (e: PointerEvent) => {
      this.isDragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      downX = e.clientX;
      downY = e.clientY;
    };
    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (this.isDragging) {
        const dx = e.clientX - this.lastX;
        const dy = e.clientY - this.lastY;
        this.targetRotY += dx * 0.006;
        this.targetRotX = Math.max(-1.2, Math.min(1.2, this.targetRotX + dy * 0.006));
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      } else {
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const hits = this.raycaster.intersectObjects(this.markerMeshes.map((m) => m.mesh));
        if (hits.length > 0) {
          canvas.style.cursor = 'pointer';
          this.onHoverCountry?.(hits[0].object.userData.country as CountryNode);
        } else {
          canvas.style.cursor = 'grab';
          this.onHoverCountry?.(null);
        }
      }
    };
    const onUp = (e: PointerEvent) => {
      if (this.isDragging && Math.hypot(e.clientX - downX, e.clientY - downY) < 8) {
        const rect = canvas.getBoundingClientRect();
        this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const hits = this.raycaster.intersectObjects(this.markerMeshes.map((m) => m.mesh));
        if (hits.length > 0) {
          this.onSelectCountry?.(hits[0].object.userData.country as CountryNode);
        }
      }
      this.isDragging = false;
    };

    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);

    return () => {
      canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      canvas.style.cursor = 'default';
    };
  }

  public update(dt: number, aspect: number): void {
    this.elapsed += dt;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    if (!this.isDragging) {
      this.targetRotY += dt * 0.03; // gentle living globe drift
    }
    this.rotY += (this.targetRotY - this.rotY) * (1 - Math.exp(-5.0 * dt));
    this.rotX += (this.targetRotX - this.rotX) * (1 - Math.exp(-5.0 * dt));

    this.globeGroup.rotation.y = this.rotY;
    this.globeGroup.rotation.x = this.rotX;

    this.camera.position.z += (this.targetDist - this.camera.position.z) * (1 - Math.exp(-4.0 * dt));

    for (const m of this.markerMeshes) {
      const s = m.country.unlocked ? 1.0 + Math.sin(this.elapsed * 4.2) * 0.28 : 1.0;
      m.ring.scale.set(s, s, 1);
    }
  }
}
