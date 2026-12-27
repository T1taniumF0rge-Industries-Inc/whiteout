import './styles/main.css';
import * as THREE from 'three';
import type {
  CameraMode,
  CountryNode,
  Discipline,
  GearItem,
  ResortId,
  RiderOutfit,
  ScreenMode,
  WeatherId,
} from './core/types';
import { loadSavedState, persistSavedState } from './core/storage';
import { InputManager } from './core/input';
import { AudioEngine } from './audio/audioEngine';
import { RESORTS } from './world/resorts';
import { AlpineTerrain } from './world/terrain';
import { AlpineProps } from './world/props';
import { LiftSystem } from './world/lifts';
import { WeatherSystem } from './world/weather';
import { GlobeScene } from './world/globe';
import { getGearById } from './gear/catalog';
import { RiderPhysicsController } from './rider/physics';
import { CameraRig } from './camera/cameraRig';
import { PisteMapOverlay } from './ui/pisteMap';
import { GameHud } from './ui/hud';
import { MenusUI } from './ui/menus';

class WhiteoutApp {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly visorCanvas: HTMLCanvasElement;
  private readonly uiRoot: HTMLElement;
  private readonly save = loadSavedState();
  private readonly audio: AudioEngine;
  private readonly input: InputManager;
  private readonly globeScene: GlobeScene;
  private readonly worldScene = new THREE.Scene();
  private readonly worldCamera: THREE.PerspectiveCamera;
  private readonly cameraRig: CameraRig;
  private readonly weatherSystem: WeatherSystem;
  private readonly hud: GameHud;
  private readonly menus: MenusUI;

  private terrain: AlpineTerrain | null = null;
  private props: AlpineProps | null = null;
  private lifts: LiftSystem | null = null;
  private physics: RiderPhysicsController | null = null;
  private pisteMap: PisteMapOverlay | null = null;
  private screen: ScreenMode = 'globe';
  private detachGlobePointer: (() => void) | null = null;
  private lastTime = performance.now();
  private statsSaveCooldown = 0;

  constructor() {
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.visorCanvas = document.getElementById('visor-canvas') as HTMLCanvasElement;
    this.uiRoot = document.getElementById('ui-root') as HTMLElement;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    this.audio = new AudioEngine(this.save.audioMuted);
    this.worldCamera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.25, 6000);
    this.cameraRig = new CameraRig(this.worldCamera, this.save.cameraMode);
    this.weatherSystem = new WeatherSystem(this.worldScene, this.renderer, this.save.weather);
    this.worldScene.add(this.weatherSystem.group);

    this.globeScene = new GlobeScene();
    this.globeScene.onHoverCountry = (c) => {
      if (c) this.globeScene.focusCountry(c.id);
    };
    this.globeScene.onSelectCountry = (c) => this.handleCountrySelect(c);
    this.detachGlobePointer = this.globeScene.attachPointer(canvas);

    this.input = new InputManager(
      this.save.controlMode,
      (action) => this.handleHotKey(action),
      (mode) => {
        this.save.controlMode = mode;
        persistSavedState(this.save);
        this.syncHudToggles();
        this.physics?.showToast(
          mode === 'mouse' ? 'Mouse Steering Active' : 'Keyboard Mode Active',
          mode === 'mouse' ? 'Lean cursor L/R to carve · Click/Top to tuck' : 'WASD / Arrow keys to carve & brake',
          '#38bdf8',
        );
      },
    );

    this.hud = new GameHud(this.visorCanvas, {
      onToggleMap: () => this.pisteMap?.toggle(),
      onCycleWeather: () => this.cycleWeather(),
      onCycleCamera: () => this.cycleCamera(),
      onToggleControl: () => this.input.toggleControlMode(),
      onOpenGear: () => this.menus.openGearLocker(),
      onOpenOutfit: () => this.menus.openOutfitStudio(),
      onToggleDiscipline: () => this.toggleDiscipline(),
      onToggleMute: () => this.toggleMute(),
      onToggleLift: () => this.physics?.tryToggleLift(),
      onOpenPause: () => this.openPause(),
      onRespawn: () => {
        this.physics?.respawnAtSummit();
        if (this.physics) this.cameraRig.reset(this.physics.pos, this.physics.heading);
      },
    });
    this.uiRoot.appendChild(this.hud.el);

    this.menus = new MenusUI(
      this.uiRoot,
      this.save.discipline,
      this.save.selectedResort,
      this.save.selectedSkiId,
      this.save.selectedBoardId,
      this.save.outfit,
      this.save.stats,
      {
        onSelectCountry: (c) => this.handleCountrySelect(c),
        onHoverCountry: (c) => this.globeScene.focusCountry(c.id),
        onBackToGlobe: () => this.setScreen('globe'),
        onSelectResort: (id) => this.loadResortAndPlay(id),
        onSelectDiscipline: (d) => this.setDiscipline(d),
        onSelectGear: (item) => this.applyGearSelection(item),
        onChangeOutfit: (outfit) => this.applyOutfit(outfit),
        onChangeWeather: (w) => this.setWeather(w),
        onChangeCamera: (c) => this.setCamera(c),
        onRespawn: () => {
          this.physics?.respawnAtSummit();
          if (this.physics) this.cameraRig.reset(this.physics.pos, this.physics.heading);
        },
        onOpenResorts: () => this.setScreen('resorts'),
        onClickSound: () => {
          this.audio.unlock();
          this.audio.playUiClick();
        },
      },
    );

    // Pause audio & input gracefully when dialogs open
    for (const dlg of [this.menus.gearDialog, this.menus.outfitDialog, this.menus.pauseDialog]) {
      dlg.addEventListener('close', () => {
        if (this.screen === 'playing' && !this.anyDialogOpen()) {
          this.input.setActive(true);
        }
      });
    }

    this.handleResize();
    window.addEventListener('resize', () => this.handleResize());
    window.addEventListener('pointerdown', () => this.audio.unlock(), { once: true });

    // Pre-expose lightweight debug hook for verification
    (window as unknown as Record<string, unknown>).__WHITEOUT__ = {
      loadResort: (id: ResortId) => this.loadResortAndPlay(id),
      setScreen: (s: ScreenMode) => this.setScreen(s),
      getTelemetry: () => this.physics?.telemetry ?? null,
    };

    requestAnimationFrame((t) => this.loop(t));
  }

  private anyDialogOpen(): boolean {
    return this.menus.gearDialog.open || this.menus.outfitDialog.open || this.menus.pauseDialog.open;
  }

  private handleResize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.visorCanvas.width = w;
    this.visorCanvas.height = h;
    this.worldCamera.aspect = w / h;
    this.worldCamera.updateProjectionMatrix();
  }

  private setScreen(screen: ScreenMode): void {
    this.screen = screen;
    this.menus.showScreen(screen === 'playing' || screen === 'paused' ? 'playing' : screen);
    this.hud.setVisible(screen === 'playing');
    this.input.setActive(screen === 'playing' && !this.anyDialogOpen());

    if (screen === 'globe') {
      this.pisteMap?.setOpen(false);
      if (!this.detachGlobePointer) {
        this.detachGlobePointer = this.globeScene.attachPointer(this.renderer.domElement);
      }
    } else if (screen === 'playing') {
      if (this.detachGlobePointer) {
        this.detachGlobePointer();
        this.detachGlobePointer = null;
      }
    }
  }

  private handleCountrySelect(country: CountryNode): void {
    this.audio.unlock();
    if (!country.unlocked) {
      this.globeScene.focusCountry(country.id);
      return;
    }
    this.globeScene.focusCountry('france');
    this.setScreen('resorts');
  }

  private clearResortWorld(): void {
    if (this.terrain) {
      this.worldScene.remove(this.terrain.mesh, this.terrain.backdropGroup);
      this.terrain.dispose();
    }
    if (this.props) this.worldScene.remove(this.props.group);
    if (this.lifts) this.worldScene.remove(this.lifts.group);
    if (this.physics) {
      this.worldScene.remove(this.physics.model.root, this.physics.effectsGroup);
    }
  }

  public loadResortAndPlay(id: ResortId): void {
    this.audio.unlock();
    this.save.selectedResort = id;
    persistSavedState(this.save);
    const resort = RESORTS[id];

    this.clearResortWorld();

    this.terrain = new AlpineTerrain(resort);
    this.props = new AlpineProps(this.terrain);
    this.lifts = new LiftSystem(this.terrain);
    const gear = this.getActiveGear();
    this.physics = new RiderPhysicsController(
      this.terrain,
      this.props,
      this.lifts,
      gear,
      this.save.outfit,
      this.save.stats,
    );

    this.physics.onJump = () => this.audio.playJump();
    this.physics.onLand = (i) => this.audio.playLand(i);
    this.physics.onRadar = () => this.audio.playRadarChime();
    this.physics.onDiscovery = () => {
      this.audio.playDiscovery();
      this.pisteMap?.updateFoundEggs(this.save.stats.easterEggsFound);
    };
    this.physics.onStatsUpdated = () => {
      this.menus.syncState(
        this.save.discipline,
        this.save.selectedSkiId,
        this.save.selectedBoardId,
        this.save.selectedResort,
        this.save.stats,
      );
      persistSavedState(this.save);
    };

    this.worldScene.add(
      this.terrain.mesh,
      this.terrain.backdropGroup,
      this.props.group,
      this.lifts.group,
      this.physics.model.root,
      this.physics.effectsGroup,
    );

    this.terrain.setSnowAccumulation(this.weatherSystem.getPreset().powderAccumTarget);
    this.physics.setWeatherPowderBoost(this.weatherSystem.getPreset().snowRate);

    if (!this.pisteMap) {
      this.pisteMap = new PisteMapOverlay(
        this.terrain,
        this.lifts,
        (wx, wz) => {
          this.physics?.teleportToWorld(wx, wz);
          if (this.physics) this.cameraRig.reset(this.physics.pos, this.physics.heading);
          this.physics?.showToast('Dropped In', `${this.terrain?.getElevationMeters(this.physics.pos.y)} m`, '#38bdf8');
        },
        this.save.stats.easterEggsFound,
      );
      this.uiRoot.appendChild(this.pisteMap.el);
    } else {
      this.pisteMap.setResort(this.terrain, this.lifts, this.save.stats.easterEggsFound);
    }

    this.cameraRig.reset(this.physics.pos, this.physics.heading);
    this.setScreen('playing');
    this.syncHudToggles();
  }

  private getActiveGear(): GearItem {
    return getGearById(this.save.discipline === 'ski' ? this.save.selectedSkiId : this.save.selectedBoardId);
  }

  private setDiscipline(d: Discipline): void {
    this.save.discipline = d;
    persistSavedState(this.save);
    this.physics?.setGear(this.getActiveGear());
    this.syncHudToggles();
  }

  private toggleDiscipline(): void {
    this.setDiscipline(this.save.discipline === 'ski' ? 'snowboard' : 'ski');
    this.physics?.showToast(
      this.save.discipline === 'ski' ? 'Switched to Skis' : 'Switched to Snowboard',
      this.getActiveGear().model,
      '#ff5e1a',
    );
  }

  private applyGearSelection(item: GearItem): void {
    if (item.discipline === 'ski') this.save.selectedSkiId = item.id;
    else this.save.selectedBoardId = item.id;
    this.save.discipline = item.discipline;
    persistSavedState(this.save);
    this.physics?.setGear(item);
    this.syncHudToggles();
    this.physics?.showToast(`Equipped ${item.brand} ${item.model}`, `${item.category} · ${item.lengthCm}cm`, '#38bdf8');
  }

  private applyOutfit(outfit: RiderOutfit): void {
    this.save.outfit = outfit;
    persistSavedState(this.save);
    this.physics?.setOutfit(outfit);
  }

  private setWeather(w: WeatherId): void {
    this.save.weather = w;
    persistSavedState(this.save);
    this.weatherSystem.setWeather(w);
    const p = this.weatherSystem.getPreset();
    this.terrain?.setSnowAccumulation(p.powderAccumTarget);
    this.physics?.setWeatherPowderBoost(p.snowRate);
    this.syncHudToggles();
    this.physics?.showToast(p.label, w === 'whiteout' ? 'Low visibility storm conditions!' : 'Dynamic snow updated', '#38bdf8');
  }

  private cycleWeather(): void {
    const order: WeatherId[] = ['bluebird', 'golden', 'snowfall', 'whiteout'];
    this.setWeather(order[(order.indexOf(this.save.weather) + 1) % order.length]);
  }

  private setCamera(c: CameraMode): void {
    this.save.cameraMode = c;
    persistSavedState(this.save);
    this.cameraRig.setMode(c);
    this.syncHudToggles();
  }

  private cycleCamera(): void {
    const next = this.cameraRig.cycleMode();
    this.setCamera(next);
  }

  private toggleMute(): void {
    this.save.audioMuted = !this.save.audioMuted;
    this.audio.setMuted(this.save.audioMuted);
    persistSavedState(this.save);
    this.syncHudToggles();
  }

  private openPause(): void {
    if (!this.terrain) return;
    this.input.setActive(false);
    this.menus.openPauseMenu(this.terrain.resort, this.save.weather, this.cameraRig.getMode());
  }

  private syncHudToggles(): void {
    const resort = this.terrain?.resort ?? RESORTS[this.save.selectedResort];
    this.hud.syncToggles(
      resort,
      this.save.weather,
      this.cameraRig.getMode(),
      this.input.getControlMode(),
      this.save.discipline,
      this.save.audioMuted,
    );
  }

  private handleHotKey(action: string): void {
    if (this.screen !== 'playing') return;
    this.audio.unlock();
    if (action === 'map') this.pisteMap?.toggle();
    else if (action === 'camera') this.cycleCamera();
    else if (action === 'control') this.input.toggleControlMode();
    else if (action === 'weather') this.cycleWeather();
    else if (action === 'lift') this.physics?.tryToggleLift();
    else if (action === 'gear') {
      this.input.setActive(false);
      this.menus.openGearLocker();
    } else if (action === 'discipline') this.toggleDiscipline();
    else if (action === 'stance') {
      this.save.outfit.stance = this.save.outfit.stance === 'regular' ? 'goofy' : 'regular';
      persistSavedState(this.save);
      this.physics?.setOutfit(this.save.outfit);
      this.physics?.showToast(`Stance: ${this.save.outfit.stance.toUpperCase()}`, 'Snowboard stance flipped', '#38bdf8');
    } else if (action === 'reset') {
      this.physics?.respawnAtSummit();
      if (this.physics) this.cameraRig.reset(this.physics.pos, this.physics.heading);
    } else if (action === 'pause') {
      if (this.pisteMap?.isOpen()) {
        this.pisteMap.setOpen(false);
      } else if (!this.anyDialogOpen()) {
        this.openPause();
      }
    }
  }

  private loop(now: number): void {
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;

    if (this.screen === 'globe' || this.screen === 'resorts') {
      this.globeScene.update(dt, window.innerWidth / Math.max(1, window.innerHeight));
      this.renderer.render(this.globeScene.scene, this.globeScene.camera);
    } else if (this.terrain && this.props && this.lifts && this.physics) {
      const paused = this.anyDialogOpen();
      const inputSnap = this.input.sample();

      if (!paused) {
        this.physics.update(dt, inputSnap);
      }
      this.props.update(dt);
      this.lifts.update(dt);
      this.weatherSystem.update(dt, this.physics.pos);
      this.cameraRig.update(
        dt,
        this.physics.pos,
        this.physics.heading,
        this.physics.telemetry.speedKmh,
        this.physics.edgeAngle,
        Boolean(this.physics.telemetry.onLift),
        this.terrain,
      );

      this.hud.update(dt, this.physics.telemetry, this.cameraRig.getMode(), this.save.weather);
      this.pisteMap?.render(this.physics.telemetry);

      this.audio.update(
        dt,
        paused ? 0 : this.physics.telemetry.speedKmh,
        this.physics.telemetry.carvingIntensity,
        this.physics.telemetry.surface,
        this.physics.telemetry.airborne,
        Boolean(this.physics.telemetry.onLift),
        this.weatherSystem.getPreset().windFactor,
        paused ? 0 : this.physics.telemetry.musicVolume,
      );

      this.statsSaveCooldown -= dt;
      if (this.statsSaveCooldown <= 0) {
        this.statsSaveCooldown = 5.0;
        persistSavedState(this.save);
      }

      this.renderer.render(this.worldScene, this.worldCamera);
    }

    requestAnimationFrame((t) => this.loop(t));
  }
}

new WhiteoutApp();
