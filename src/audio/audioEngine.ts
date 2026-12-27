import type { SurfaceType } from '../core/types';
import { clamp } from '../core/noise';

/**
 * Spatial reactive Web Audio API synthesizer — zero external audio files needed,
 * runs 100% offline in browser and Tauri/Electron desktop builds.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private carveGain: GainNode | null = null;
  private carveFilter: BiquadFilterNode | null = null;
  private iceGain: GainNode | null = null;
  private liftGain: GainNode | null = null;
  private liftOsc: OscillatorNode | null = null;
  private muted = false;
  private initialized = false;
  private musicBeatTimer = 0;
  private musicStep = 0;

  constructor(muted: boolean) {
    this.muted = muted;
  }

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.72;
      this.masterGain.connect(this.ctx.destination);

      // Shared white & pink noise buffers
      const len = this.ctx.sampleRate * 2;
      const noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = clamp((b0 + b1 + b2 + white * 0.14) * 1.4, -1, 1);
      }

      // Wind rush bed
      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = noiseBuf;
      windSrc.loop = true;
      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 320;
      this.windFilter.Q.value = 0.9;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.0;
      windSrc.connect(this.windFilter).connect(this.windGain).connect(this.masterGain);
      windSrc.start();

      // Carve snow swoosh / powder whoosh
      const carveSrc = this.ctx.createBufferSource();
      carveSrc.buffer = noiseBuf;
      carveSrc.loop = true;
      this.carveFilter = this.ctx.createBiquadFilter();
      this.carveFilter.type = 'bandpass';
      this.carveFilter.frequency.value = 950;
      this.carveFilter.Q.value = 1.6;
      this.carveGain = this.ctx.createGain();
      this.carveGain.gain.value = 0.0;
      carveSrc.connect(this.carveFilter).connect(this.carveGain).connect(this.masterGain);
      carveSrc.start();

      // High metallic ice scrape chatter
      const iceSrc = this.ctx.createBufferSource();
      iceSrc.buffer = noiseBuf;
      iceSrc.loop = true;
      const iceFilter = this.ctx.createBiquadFilter();
      iceFilter.type = 'highpass';
      iceFilter.frequency.value = 2600;
      this.iceGain = this.ctx.createGain();
      this.iceGain.gain.value = 0.0;
      iceSrc.connect(iceFilter).connect(this.iceGain).connect(this.masterGain);
      iceSrc.start();

      // Cable car / chairlift subtle mechanical hum
      this.liftOsc = this.ctx.createOscillator();
      this.liftOsc.type = 'sawtooth';
      this.liftOsc.frequency.value = 72;
      const liftFilter = this.ctx.createBiquadFilter();
      liftFilter.type = 'lowpass';
      liftFilter.frequency.value = 180;
      this.liftGain = this.ctx.createGain();
      this.liftGain.gain.value = 0.0;
      this.liftOsc.connect(liftFilter).connect(this.liftGain).connect(this.masterGain);
      this.liftOsc.start();

      this.initialized = true;
    } catch {
      // Ignore blocked audio contexts silently
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public update(
    dt: number,
    speedKmh: number,
    carveIntensity: number,
    surface: SurfaceType,
    airborne: boolean,
    onLift: boolean,
    weatherWindFactor: number,
    musicVolume: number,
  ): void {
    if (!this.ctx || !this.initialized || !this.windGain || !this.windFilter || !this.carveGain || !this.carveFilter || !this.iceGain || !this.liftGain) {
      return;
    }

    const now = this.ctx.currentTime;
    const speedNorm = clamp(speedKmh / 120, 0, 1.3);

    // Wind rush scales powerfully with velocity + storm weather
    const windTarget = clamp(0.06 * weatherWindFactor + speedNorm * 0.42 * (0.7 + weatherWindFactor * 0.45), 0, 0.65);
    this.windGain.gain.setTargetAtTime(windTarget, now, 0.08);
    this.windFilter.frequency.setTargetAtTime(220 + speedNorm * 1150 + weatherWindFactor * 160, now, 0.08);

    // Snow surface carve vs powder whoosh vs ice scrape
    if (airborne || onLift || speedKmh < 3) {
      this.carveGain.gain.setTargetAtTime(0, now, 0.06);
      this.iceGain.gain.setTargetAtTime(0, now, 0.05);
    } else {
      const baseCarve = clamp(speedNorm * 0.22 + carveIntensity * 0.42, 0, 0.58);
      if (surface === 'powder') {
        this.carveFilter.frequency.setTargetAtTime(480 + speedNorm * 340, now, 0.08);
        this.carveFilter.Q.setTargetAtTime(0.7, now, 0.1);
        this.carveGain.gain.setTargetAtTime(baseCarve * 0.85, now, 0.08);
        this.iceGain.gain.setTargetAtTime(0, now, 0.05);
      } else if (surface === 'ice' || surface === 'glacier') {
        this.carveFilter.frequency.setTargetAtTime(1400 + speedNorm * 700, now, 0.06);
        this.carveFilter.Q.setTargetAtTime(2.6, now, 0.08);
        this.carveGain.gain.setTargetAtTime(baseCarve * 0.6, now, 0.06);
        this.iceGain.gain.setTargetAtTime(clamp(carveIntensity * 0.36 + speedNorm * 0.12, 0, 0.45), now, 0.05);
      } else {
        this.carveFilter.frequency.setTargetAtTime(920 + speedNorm * 450, now, 0.07);
        this.carveFilter.Q.setTargetAtTime(1.5, now, 0.08);
        this.carveGain.gain.setTargetAtTime(baseCarve * 0.72, now, 0.07);
        this.iceGain.gain.setTargetAtTime(0.02 * carveIntensity, now, 0.06);
      }
    }

    // Lift hum
    this.liftGain.gain.setTargetAtTime(onLift ? 0.11 : 0, now, 0.18);

    // Subtle spatial alpine house-chord pulse near La Folie Douce / La Bergerie!
    if (musicVolume > 0.05 && !this.muted) {
      this.musicBeatTimer -= dt;
      if (this.musicBeatTimer <= 0) {
        this.musicBeatTimer = 0.46; // ~130 bpm crisp après-ski beat
        this.playApresBeat(musicVolume);
      }
    }
  }

  private playApresBeat(vol: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    // Soft muffled outdoor kick thump
    const kick = this.ctx.createOscillator();
    const kGain = this.ctx.createGain();
    kick.frequency.setValueAtTime(118, now);
    kick.frequency.exponentialRampToValueAtTime(42, now + 0.12);
    kGain.gain.setValueAtTime(0.18 * vol, now);
    kGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    kick.connect(kGain).connect(this.masterGain);
    kick.start(now);
    kick.stop(now + 0.17);

    // Warm filtered offbeat alpine sax/synth stab
    if (this.musicStep % 2 === 1) {
      const notes = [261.6, 329.6, 392.0, 440.0];
      const f = notes[Math.floor(this.musicStep / 2) % notes.length];
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = f;
      filter.type = 'lowpass';
      filter.frequency.value = 600 + vol * 900;
      g.gain.setValueAtTime(0.08 * vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(filter).connect(g).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.3);
    }
    this.musicStep++;
  }

  public playJump(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(290, now + 0.13);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public playLand(intensity: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(105, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.18);
    g.gain.setValueAtTime(0.28 * intensity, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  public playRadarChime(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    [880, 1320].forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.14, now + i * 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.22);
      osc.connect(g).connect(this.masterGain!);
      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + 0.24);
    });
  }

  public playDiscovery(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.1, now + i * 0.065);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.065 + 0.35);
      osc.connect(g).connect(this.masterGain!);
      osc.start(now + i * 0.065);
      osc.stop(now + i * 0.065 + 0.38);
    });
  }

  public playUiClick(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 620;
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }
}
