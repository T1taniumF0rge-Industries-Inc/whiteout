import type {
  CameraMode,
  ControlMode,
  Discipline,
  PisteDifficulty,
  ResortDef,
  RidingTelemetry,
  WeatherId,
} from '../core/types';
import { clamp } from '../core/noise';

const DIFF_COLORS: Record<PisteDifficulty, string> = {
  green: '#22c55e',
  blue: '#2563eb',
  red: '#dc2626',
  black: '#111827',
  park: '#f59e0b',
  freeride: '#06b6d4',
};

const WEATHER_LABELS: Record<WeatherId, string> = {
  bluebird: 'BLUEBIRD',
  golden: 'GOLDEN HR',
  snowfall: 'SNOWFALL',
  whiteout: 'WHITEOUT',
};

const CAM_LABELS: Record<CameraMode, string> = {
  chase: 'CHASE',
  gopro: 'GOPRO',
  drone: 'DRONE',
  nose: 'NOSE CAM',
};

export interface HudCallbacks {
  onToggleMap: () => void;
  onCycleWeather: () => void;
  onCycleCamera: () => void;
  onToggleControl: () => void;
  onOpenGear: () => void;
  onOpenOutfit: () => void;
  onToggleDiscipline: () => void;
  onToggleMute: () => void;
  onToggleLift: () => void;
  onOpenPause: () => void;
  onRespawn: () => void;
}

export class GameHud {
  public readonly el: HTMLDivElement;
  private readonly visorCanvas: HTMLCanvasElement;
  private readonly visorCtx: CanvasRenderingContext2D;
  private spraySpecks: { x: number; y: number; r: number; a: number; vx: number; vy: number }[] = [];

  private elPisteDot!: HTMLElement;
  private elPisteName!: HTMLElement;
  private elResortName!: HTMLElement;
  private elSurface!: HTMLElement;
  private elSpeed!: HTMLElement;
  private elElev!: HTMLElement;
  private elSlope!: HTMLElement;
  private elDrop!: HTMLElement;
  private elScore!: HTMLElement;
  private elCombo!: HTMLElement;
  private elAirMeter!: HTMLElement;
  private elAirTrick!: HTMLElement;
  private elAirSub!: HTMLElement;
  private elToastWrap!: HTMLElement;
  private elLiftPrompt!: HTMLElement;
  private elLiftText!: HTMLElement;
  private elLiftBtn!: HTMLButtonElement;
  private elWeatherBtn!: HTMLButtonElement;
  private elCamBtn!: HTMLButtonElement;
  private elCtrlBtn!: HTMLButtonElement;
  private elDiscBtn!: HTMLButtonElement;
  private elMuteBtn!: HTMLButtonElement;
  private lastToastKey = '';
  private lastRadarKey = '';

  constructor(visorCanvas: HTMLCanvasElement, callbacks: HudCallbacks) {
    this.visorCanvas = visorCanvas;
    this.visorCtx = visorCanvas.getContext('2d')!;
    this.el = document.createElement('div');
    this.el.className = 'hud-layer';
    this.el.hidden = true;

    this.el.innerHTML = `
      <div class="hud-top-left">
        <div class="hud-location alpine-panel">
          <i class="piste-dot" id="hud-piste-dot" style="background:#38bdf8"></i>
          <div>
            <div class="hud-piste-name" id="hud-piste-name">Open Mountain</div>
            <div class="hud-resort-name" id="hud-resort-name">Paradiski</div>
          </div>
        </div>
        <div class="hud-surface-pill" id="hud-surface">GROOMED CORDUROY</div>
      </div>

      <div class="hud-top-right">
        <button type="button" class="btn-icon btn-ghost" id="btn-hud-disc">SKI</button>
        <button type="button" class="btn-icon btn-ghost" id="btn-hud-ctrl">KEYS [V]</button>
        <button type="button" class="btn-icon btn-ghost" id="btn-hud-cam">CHASE [C]</button>
        <button type="button" class="btn-icon btn-ghost" id="btn-hud-weather">BLUEBIRD [T]</button>
        <button type="button" class="btn-icon btn-ghost" id="btn-hud-map">MAP [M]</button>
        <button type="button" class="btn-icon btn-ghost" id="btn-hud-gear">GEAR [G]</button>
        <button type="button" class="btn-icon btn-ghost" id="btn-hud-outfit">RIDER</button>
        <button type="button" class="btn-icon btn-ghost" id="btn-hud-reset">TOP [R]</button>
        <button type="button" class="btn-icon btn-ghost" id="btn-hud-mute">SFX</button>
        <button type="button" class="btn-icon btn-primary" id="btn-hud-pause">MENU</button>
      </div>

      <div class="hud-center-prompts" id="hud-toast-wrap" aria-live="polite"></div>

      <div class="air-meter" id="hud-air-meter" hidden>
        <div class="air-meter-trick" id="hud-air-trick">AIR</div>
        <div class="air-meter-sub" id="hud-air-sub">0m · 0°</div>
      </div>

      <div class="lift-prompt alpine-panel" id="hud-lift-prompt" hidden>
        <span id="hud-lift-text" style="font-family:var(--font-mono);font-size:0.78rem;"></span>
        <button type="button" class="btn-primary btn-icon" id="btn-hud-lift">BOARD [L]</button>
      </div>

      <div class="hud-bottom-left">
        <div class="speedo alpine-panel">
          <div class="speedo-num" id="hud-speed">0</div>
          <div class="speedo-unit">KM / H</div>
        </div>
        <div class="alt-stack alpine-panel">
          <div class="alt-row"><span>ELEV</span><strong id="hud-elev">3,226 m</strong></div>
          <div class="alt-row"><span>SLOPE</span><strong id="hud-slope">18°</strong></div>
          <div class="alt-row"><span>DROP</span><strong id="hud-drop">0 m</strong></div>
        </div>
      </div>

      <div class="hud-bottom-right">
        <div class="hud-score-box alpine-panel">
          <div class="hud-resort-name" id="hud-combo">SCORE</div>
          <div class="hud-score-val" id="hud-score">0</div>
        </div>
        <div class="hud-keystrip">
          <span><kbd>WASD</kbd> Carve/Brake</span>
          <span><kbd>SPACE</kbd> Jump</span>
          <span><kbd>SHIFT</kbd> Tuck/Grab</span>
          <span><kbd>Q/E</kbd> Spin</span>
          <span><kbd>F</kbd> Stance</span>
          <span><kbd>L</kbd> Lift</span>
        </div>
      </div>
    `;

    this.elPisteDot = this.el.querySelector('#hud-piste-dot')!;
    this.elPisteName = this.el.querySelector('#hud-piste-name')!;
    this.elResortName = this.el.querySelector('#hud-resort-name')!;
    this.elSurface = this.el.querySelector('#hud-surface')!;
    this.elSpeed = this.el.querySelector('#hud-speed')!;
    this.elElev = this.el.querySelector('#hud-elev')!;
    this.elSlope = this.el.querySelector('#hud-slope')!;
    this.elDrop = this.el.querySelector('#hud-drop')!;
    this.elScore = this.el.querySelector('#hud-score')!;
    this.elCombo = this.el.querySelector('#hud-combo')!;
    this.elAirMeter = this.el.querySelector('#hud-air-meter')!;
    this.elAirTrick = this.el.querySelector('#hud-air-trick')!;
    this.elAirSub = this.el.querySelector('#hud-air-sub')!;
    this.elToastWrap = this.el.querySelector('#hud-toast-wrap')!;
    this.elLiftPrompt = this.el.querySelector('#hud-lift-prompt')!;
    this.elLiftText = this.el.querySelector('#hud-lift-text')!;
    this.elLiftBtn = this.el.querySelector('#btn-hud-lift')!;
    this.elWeatherBtn = this.el.querySelector('#btn-hud-weather')!;
    this.elCamBtn = this.el.querySelector('#btn-hud-cam')!;
    this.elCtrlBtn = this.el.querySelector('#btn-hud-ctrl')!;
    this.elDiscBtn = this.el.querySelector('#btn-hud-disc')!;
    this.elMuteBtn = this.el.querySelector('#btn-hud-mute')!;

    this.el.querySelector('#btn-hud-map')!.addEventListener('click', callbacks.onToggleMap);
    this.el.querySelector('#btn-hud-weather')!.addEventListener('click', callbacks.onCycleWeather);
    this.el.querySelector('#btn-hud-cam')!.addEventListener('click', callbacks.onCycleCamera);
    this.el.querySelector('#btn-hud-ctrl')!.addEventListener('click', callbacks.onToggleControl);
    this.el.querySelector('#btn-hud-gear')!.addEventListener('click', callbacks.onOpenGear);
    this.el.querySelector('#btn-hud-outfit')!.addEventListener('click', callbacks.onOpenOutfit);
    this.el.querySelector('#btn-hud-disc')!.addEventListener('click', callbacks.onToggleDiscipline);
    this.el.querySelector('#btn-hud-mute')!.addEventListener('click', callbacks.onToggleMute);
    this.el.querySelector('#btn-hud-lift')!.addEventListener('click', callbacks.onToggleLift);
    this.el.querySelector('#btn-hud-pause')!.addEventListener('click', callbacks.onOpenPause);
    this.el.querySelector('#btn-hud-reset')!.addEventListener('click', callbacks.onRespawn);
  }

  public setVisible(visible: boolean): void {
    this.el.hidden = !visible;
    if (!visible) {
      this.visorCtx.clearRect(0, 0, this.visorCanvas.width, this.visorCanvas.height);
    }
  }

  public syncToggles(
    resort: ResortDef,
    weather: WeatherId,
    cam: CameraMode,
    ctrl: ControlMode,
    disc: Discipline,
    muted: boolean,
  ): void {
    this.elResortName.textContent = resort.name;
    this.elWeatherBtn.textContent = `${WEATHER_LABELS[weather]} [T]`;
    this.elCamBtn.textContent = `${CAM_LABELS[cam]} [C]`;
    this.elCtrlBtn.textContent = `${ctrl === 'mouse' ? 'MOUSE' : 'KEYS'} [V]`;
    this.elDiscBtn.textContent = disc === 'ski' ? 'SKI [B]' : 'BOARD [B]';
    this.elMuteBtn.textContent = muted ? 'MUTED' : 'SFX ON';
  }

  public update(dt: number, t: RidingTelemetry, camMode: CameraMode, weather: WeatherId): void {
    this.elSpeed.textContent = String(t.speedKmh);
    this.elElev.textContent = `${t.elevationM.toLocaleString()} m`;
    this.elSlope.textContent = `${t.slopeDeg}°`;
    this.elDrop.textContent = `${t.verticalDropSessionM.toLocaleString()} m`;
    this.elScore.textContent = t.scoreTotal.toLocaleString();
    this.elCombo.textContent = t.comboCount > 1 ? `${t.comboCount}× COMBO` : 'SCORE';

    if (t.pisteName && t.pisteDifficulty) {
      this.elPisteName.textContent = t.pisteName;
      this.elPisteDot.style.background = DIFF_COLORS[t.pisteDifficulty];
    } else {
      this.elPisteName.textContent = t.onLift ? t.onLift : 'Off-Piste Alpine';
      this.elPisteDot.style.background = t.onLift ? '#ff5e1a' : '#38bdf8';
    }

    const surfLabel =
      t.onLift
        ? `LIFT · ${Math.round(t.liftProgress * 100)}%`
        : t.tucking
          ? 'AERO TUCK'
          : t.buttering
            ? 'BUTTER PRESS'
            : t.braking
              ? 'EDGE BRAKE'
              : t.surface === 'powder'
                ? 'DEEP POWDER'
                : t.surface === 'groomed'
                  ? 'GROOMED CORDUROY'
                  : t.surface === 'ice'
                    ? 'HARDPACK / ICE'
                    : t.surface === 'glacier'
                      ? 'GLACIER FIRN'
                      : t.surface === 'park'
                        ? 'SNOWPARK PACKED'
                        : t.surface.toUpperCase();
    this.elSurface.textContent = surfLabel;

    // Airborne indicator
    if (t.airborne && t.airTime > 0.14) {
      this.elAirMeter.hidden = false;
      this.elAirTrick.textContent = t.activeTrick ?? (Math.abs(t.currentSpinDeg) > 120 ? `${Math.round(Math.abs(t.currentSpinDeg))}° SPIN` : 'BIG AIR');
      this.elAirSub.textContent = `${t.airDistanceM} m · ${Math.round(Math.abs(t.currentSpinDeg))}°`;
    } else {
      this.elAirMeter.hidden = true;
    }

    // Lift prompt
    if (t.onLift) {
      this.elLiftPrompt.hidden = false;
      this.elLiftText.textContent = `Riding ${t.onLift} (${Math.round(t.liftProgress * 100)}%)`;
      this.elLiftBtn.textContent = 'HOP OFF [L]';
    } else if (t.nearbyLiftName) {
      this.elLiftPrompt.hidden = false;
      this.elLiftText.textContent = `${t.nearbyLiftName} Boarding Gate`;
      this.elLiftBtn.textContent = 'BOARD [L]';
    } else {
      this.elLiftPrompt.hidden = true;
    }

    // Toast + Radar Flash DOM updates only on state change
    const toastKey = t.toast ? `${t.toast.timestamp}` : '';
    const radarKey = t.radarFlash ? `${t.radarFlash.timestamp}` : '';
    if (toastKey !== this.lastToastKey || radarKey !== this.lastRadarKey) {
      this.lastToastKey = toastKey;
      this.lastRadarKey = radarKey;
      let html = '';
      if (t.radarFlash) {
        html += `<div class="radar-flash"><span>${t.radarFlash.name.toUpperCase()}</span><strong>${t.radarFlash.speedKmh} KM/H</strong><span>${t.radarFlash.isRecord ? 'NEW PERSONAL RECORD!' : 'SPEED LOGGED'}</span></div>`;
      }
      if (t.toast) {
        html += `<div class="toast-card" style="border-color:${t.toast.accent}"><div class="toast-title" style="color:${t.toast.accent}">${t.toast.title}</div><div class="toast-sub">${t.toast.subtitle}</div></div>`;
      }
      this.elToastWrap.innerHTML = html;
    }

    // Render Visor Frost + Snow Spray + Speed Vignette on overlay canvas
    this.renderVisorOverlay(dt, t, camMode, weather);
  }

  private renderVisorOverlay(dt: number, t: RidingTelemetry, camMode: CameraMode, weather: WeatherId): void {
    const w = this.visorCanvas.width;
    const h = this.visorCanvas.height;
    const ctx = this.visorCtx;
    ctx.clearRect(0, 0, w, h);

    const speedNorm = clamp((t.speedKmh - 45) / 85, 0, 1);
    const isFirstPerson = camMode === 'gopro' || camMode === 'nose';
    const isStorm = weather === 'snowfall' || weather === 'whiteout';

    // Crisp goggle frame vignette in GoPro POV + high-speed tunnel vision
    if (isFirstPerson || speedNorm > 0.05) {
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.28, w * 0.5, h * 0.5, Math.max(w, h) * 0.65);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      const frostAlpha = isFirstPerson ? (weather === 'whiteout' ? 0.36 : isStorm ? 0.24 : 0.14) : speedNorm * 0.14;
      grad.addColorStop(0.75, isStorm || isFirstPerson ? `rgba(218, 236, 252, ${frostAlpha * 0.55})` : `rgba(8, 13, 22, ${frostAlpha * 0.3})`);
      grad.addColorStop(1, isFirstPerson ? `rgba(180, 218, 248, ${frostAlpha})` : `rgba(8, 13, 22, ${speedNorm * 0.32})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // Dynamic snow spray droplets across GoPro lens when carving hard or storming
    if (isFirstPerson && (t.carvingIntensity > 0.3 || isStorm) && this.spraySpecks.length < 40) {
      if (Math.random() < (isStorm ? 0.5 : t.carvingIntensity * 0.65)) {
        this.spraySpecks.push({
          x: Math.random() * w,
          y: Math.random() * h * 0.85,
          r: 2 + Math.random() * 6,
          a: 0.45 + Math.random() * 0.35,
          vx: (Math.random() - 0.5) * 35,
          vy: 25 + Math.random() * 45,
        });
      }
    }

    for (let i = this.spraySpecks.length - 1; i >= 0; i--) {
      const s = this.spraySpecks[i];
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.a -= dt * 0.52;
      if (s.a <= 0) {
        this.spraySpecks.splice(i, 1);
      } else {
        ctx.fillStyle = `rgba(244, 249, 255, ${s.a})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Subtle speed streaks at extreme speeds (>85 km/h)
    if (t.speedKmh > 85) {
      const streakAlpha = clamp((t.speedKmh - 85) / 60, 0, 0.32);
      ctx.strokeStyle = `rgba(255,255,255,${streakAlpha})`;
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 12; i++) {
        const angle = (i / 12) * Math.PI * 2 + (performance.now() * 0.002);
        const r0 = Math.min(w, h) * 0.34;
        const r1 = Math.max(w, h) * 0.6;
        ctx.beginPath();
        ctx.moveTo(w * 0.5 + Math.cos(angle) * r0, h * 0.5 + Math.sin(angle) * r0);
        ctx.lineTo(w * 0.5 + Math.cos(angle) * r1, h * 0.5 + Math.sin(angle) * r1);
        ctx.stroke();
      }
    }
  }
}
