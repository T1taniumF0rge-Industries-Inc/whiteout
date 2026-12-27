import * as THREE from 'three';
import type { WeatherId } from '../core/types';

export interface WeatherPreset {
  id: WeatherId;
  label: string;
  skyTop: string;
  skyHorizon: string;
  fogColor: string;
  fogDensity: number;
  sunColor: string;
  sunIntensity: number;
  sunElev: number; // radians
  sunAzim: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  snowRate: number; // 0..1 particles
  windFactor: number;
  powderAccumTarget: number;
  exposure: number;
}

export const WEATHER_PRESETS: Record<WeatherId, WeatherPreset> = {
  bluebird: {
    id: 'bluebird',
    label: 'Bluebird',
    skyTop: '#0b4a8f',
    skyHorizon: '#cfe6fb',
    fogColor: '#d2e4f5',
    fogDensity: 0.00042,
    sunColor: '#fff8ec',
    sunIntensity: 2.35,
    sunElev: 0.72,
    sunAzim: 0.85,
    hemiSky: '#a8d1f7',
    hemiGround: '#4a6078',
    hemiIntensity: 1.0,
    snowRate: 0.0,
    windFactor: 0.25,
    powderAccumTarget: 0.05,
    exposure: 1.06,
  },
  golden: {
    id: 'golden',
    label: 'Golden Hour',
    skyTop: '#1e3a5f',
    skyHorizon: '#fb923c',
    fogColor: '#f5c29b',
    fogDensity: 0.00062,
    sunColor: '#ffb76b',
    sunIntensity: 2.4,
    sunElev: 0.24,
    sunAzim: 1.48,
    hemiSky: '#ffd6a5',
    hemiGround: '#3d4c66',
    hemiIntensity: 0.85,
    snowRate: 0.12,
    windFactor: 0.35,
    powderAccumTarget: 0.18,
    exposure: 1.08,
  },
  snowfall: {
    id: 'snowfall',
    label: 'Heavy Snowfall',
    skyTop: '#334155',
    skyHorizon: '#94a3b8',
    fogColor: '#9fb0c4',
    fogDensity: 0.00145,
    sunColor: '#dce6f2',
    sunIntensity: 1.05,
    sunElev: 0.65,
    sunAzim: 0.6,
    hemiSky: '#cbd5e1',
    hemiGround: '#475569',
    hemiIntensity: 1.1,
    snowRate: 0.78,
    windFactor: 0.75,
    powderAccumTarget: 0.82,
    exposure: 0.98,
  },
  whiteout: {
    id: 'whiteout',
    label: 'Whiteout Fog',
    skyTop: '#94a3b8',
    skyHorizon: '#e2e8f0',
    fogColor: '#d9e3ec',
    fogDensity: 0.0034,
    sunColor: '#f1f5f9',
    sunIntensity: 0.72,
    sunElev: 0.55,
    sunAzim: 0.9,
    hemiSky: '#e2e8f0',
    hemiGround: '#94a3b8',
    hemiIntensity: 1.25,
    snowRate: 1.0,
    windFactor: 1.35,
    powderAccumTarget: 0.95,
    exposure: 1.02,
  },
};

const SNOW_COUNT = 2200;

export class WeatherSystem {
  public readonly group = new THREE.Group();
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  private readonly skyMesh: THREE.Mesh;
  private readonly skyUniforms: {
    topColor: { value: THREE.Color };
    bottomColor: { value: THREE.Color };
    sunDir: { value: THREE.Vector3 };
    sunColor: { value: THREE.Color };
  };
  private readonly snowPoints: THREE.Points;
  private readonly snowPositions = new Float32Array(SNOW_COUNT * 3);
  private readonly snowSeeds = new Float32Array(SNOW_COUNT);
  private readonly scene: THREE.Scene;
  private readonly renderer: THREE.WebGLRenderer;
  private currentId: WeatherId = 'bluebird';
  private fog = new THREE.FogExp2('#d2e4f5', 0.00042);
  private elapsed = 0;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, initial: WeatherId) {
    this.scene = scene;
    this.renderer = renderer;
    this.scene.fog = this.fog;

    // Gradient sky dome shader with crisp solar disc glow
    this.skyUniforms = {
      topColor: { value: new THREE.Color('#0b4a8f') },
      bottomColor: { value: new THREE.Color('#cfe6fb') },
      sunDir: { value: new THREE.Vector3(0.4, 0.7, 0.3).normalize() },
      sunColor: { value: new THREE.Color('#fff8ec') },
    };

    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 bottomColor;
        uniform vec3 sunDir;
        uniform vec3 sunColor;
        varying vec3 vWorldDir;
        void main() {
          float h = clamp(vWorldDir.y, 0.0, 1.0);
          vec3 col = mix(bottomColor, topColor, pow(h, 0.58));
          float sunAmt = max(dot(normalize(vWorldDir), normalize(sunDir)), 0.0);
          col += sunColor * pow(sunAmt, 36.0) * 0.45;
          col += sunColor * pow(sunAmt, 420.0) * 1.1;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(3800, 28, 18), skyMat);
    this.group.add(this.skyMesh);

    // Directional Sun with mobile shadow frustum centered near rider
    this.sunLight = new THREE.DirectionalLight('#fff8ec', 2.35);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 420;
    const d = 140;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.group.add(this.sunLight);
    this.group.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight('#a8d1f7', '#4a6078', 1.0);
    this.group.add(this.hemiLight);

    // Local snow particle volume following rider
    const snowGeo = new THREE.BufferGeometry();
    for (let i = 0; i < SNOW_COUNT; i++) {
      this.snowPositions[i * 3] = (Math.random() - 0.5) * 120;
      this.snowPositions[i * 3 + 1] = Math.random() * 65 - 10;
      this.snowPositions[i * 3 + 2] = (Math.random() - 0.5) * 120;
      this.snowSeeds[i] = Math.random() * Math.PI * 2;
    }
    snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3));
    const snowMat = new THREE.PointsMaterial({
      color: '#ffffff',
      size: 0.72,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(snowGeo, snowMat);
    this.snowPoints.frustumCulled = false;
    this.group.add(this.snowPoints);

    this.setWeather(initial);
  }

  public getWeather(): WeatherId {
    return this.currentId;
  }

  public getPreset(): WeatherPreset {
    return WEATHER_PRESETS[this.currentId];
  }

  public setWeather(id: WeatherId): void {
    this.currentId = id;
    const p = WEATHER_PRESETS[id];

    this.skyUniforms.topColor.value.set(p.skyTop);
    this.skyUniforms.bottomColor.value.set(p.skyHorizon);
    this.skyUniforms.sunColor.value.set(p.sunColor);

    const sx = Math.cos(p.sunElev) * Math.cos(p.sunAzim);
    const sy = Math.sin(p.sunElev);
    const sz = Math.cos(p.sunElev) * Math.sin(p.sunAzim);
    this.skyUniforms.sunDir.value.set(sx, sy, sz).normalize();

    this.fog.color.set(p.fogColor);
    this.fog.density = p.fogDensity;
    this.scene.background = new THREE.Color(p.fogColor);

    this.sunLight.color.set(p.sunColor);
    this.sunLight.intensity = p.sunIntensity;
    this.hemiLight.color.set(p.hemiSky);
    this.hemiLight.groundColor.set(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;

    const snowMat = this.snowPoints.material as THREE.PointsMaterial;
    snowMat.opacity = p.snowRate > 0 ? Math.min(0.88, 0.35 + p.snowRate * 0.55) : 0;
    snowMat.size = id === 'whiteout' ? 0.95 : 0.72;
    this.snowPoints.visible = p.snowRate > 0;

    this.renderer.toneMappingExposure = p.exposure;
  }

  public update(dt: number, anchorPos: THREE.Vector3): void {
    this.elapsed += dt;
    const p = WEATHER_PRESETS[this.currentId];

    // Keep sky dome & shadow box anchored cleanly around the rider
    this.skyMesh.position.copy(anchorPos);
    const sunDir = this.skyUniforms.sunDir.value;
    this.sunLight.position.copy(anchorPos).addScaledVector(sunDir, 220);
    this.sunLight.target.position.copy(anchorPos);

    if (this.snowPoints.visible) {
      this.snowPoints.position.set(anchorPos.x, anchorPos.y, anchorPos.z);
      const fallSpeed = 7.5 + p.snowRate * 11;
      const windX = 6 + p.windFactor * 22;
      const windZ = Math.sin(this.elapsed * 0.45) * 6 * p.windFactor;

      for (let i = 0; i < SNOW_COUNT; i++) {
        const s = this.snowSeeds[i];
        let x = this.snowPositions[i * 3] + (windX + Math.sin(this.elapsed * 1.8 + s) * 3.5) * dt;
        let y = this.snowPositions[i * 3 + 1] - fallSpeed * dt;
        let z = this.snowPositions[i * 3 + 2] + (windZ + Math.cos(this.elapsed * 1.5 + s) * 2.5) * dt;

        if (x > 60) x -= 120;
        if (x < -60) x += 120;
        if (z > 60) z -= 120;
        if (z < -60) z += 120;
        if (y < -18) y += 72;

        this.snowPositions[i * 3] = x;
        this.snowPositions[i * 3 + 1] = y;
        this.snowPositions[i * 3 + 2] = z;
      }
      (this.snowPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }
}
