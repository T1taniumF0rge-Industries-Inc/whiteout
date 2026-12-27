import type { ControlMode, InputSnapshot } from './types';
import { clamp } from './noise';

export class InputManager {
  private keys = new Set<string>();
  private jumpQueued = false;
  private mouseSteerX = 0;
  private mousePitchY = 0;
  private mouseDown = false;
  private controlMode: ControlMode = 'keyboard';
  private active = false;
  private onHotKey?: (action: string) => void;
  private onControlModeChange?: (mode: ControlMode) => void;

  constructor(
    initialMode: ControlMode,
    onHotKey?: (action: string) => void,
    onControlModeChange?: (mode: ControlMode) => void,
  ) {
    this.controlMode = initialMode;
    this.onHotKey = onHotKey;
    this.onControlModeChange = onControlModeChange;
    this.bind();
  }

  setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.keys.clear();
      this.mouseDown = false;
      this.jumpQueued = false;
    }
  }

  getControlMode(): ControlMode {
    return this.controlMode;
  }

  setControlMode(mode: ControlMode): void {
    if (this.controlMode !== mode) {
      this.controlMode = mode;
      this.onControlModeChange?.(mode);
    }
  }

  toggleControlMode(): ControlMode {
    this.setControlMode(this.controlMode === 'keyboard' ? 'mouse' : 'keyboard');
    return this.controlMode;
  }

  private bind(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('blur', this.handleBlur);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('blur', this.handleBlur);
  }

  private handleBlur = (): void => {
    this.keys.clear();
    this.mouseDown = false;
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const code = e.code;
    if (
      this.active &&
      (code === 'Space' || code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight')
    ) {
      e.preventDefault();
    }

    if (!e.repeat) {
      if (code === 'Space' && this.active) {
        this.jumpQueued = true;
      }
      if (code === 'KeyM') this.onHotKey?.('map');
      if (code === 'KeyC') this.onHotKey?.('camera');
      if (code === 'KeyV') this.onHotKey?.('control');
      if (code === 'KeyL') this.onHotKey?.('lift');
      if (code === 'KeyR') this.onHotKey?.('reset');
      if (code === 'KeyT') this.onHotKey?.('weather');
      if (code === 'KeyF') this.onHotKey?.('stance');
      if (code === 'KeyG') this.onHotKey?.('gear');
      if (code === 'KeyB') this.onHotKey?.('discipline');
      if (code === 'Escape') this.onHotKey?.('pause');
      if (code === 'KeyP') this.onHotKey?.('pause');
    }

    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleMouseMove = (e: MouseEvent): void => {
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    this.mouseSteerX = clamp((e.clientX / w) * 2 - 1, -1, 1);
    this.mousePitchY = clamp((e.clientY / h) * 2 - 1, -1, 1);
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (!this.active) return;
    if ((e.target as HTMLElement | null)?.closest('button, dialog, .hud-interactive, .piste-map-panel')) {
      return;
    }
    if (e.button === 0) {
      this.mouseDown = true;
    }
  };

  private handleMouseUp = (): void => {
    this.mouseDown = false;
  };

  sample(): InputSnapshot {
    const jumpJustPressed = this.jumpQueued;
    this.jumpQueued = false;

    return {
      left: this.keys.has('KeyA') || this.keys.has('ArrowLeft'),
      right: this.keys.has('KeyD') || this.keys.has('ArrowRight'),
      up: this.keys.has('KeyW') || this.keys.has('ArrowUp'),
      down: this.keys.has('KeyS') || this.keys.has('ArrowDown'),
      jump: this.keys.has('Space'),
      jumpJustPressed,
      tuckOrGrab: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      spinLeft: this.keys.has('KeyQ'),
      spinRight: this.keys.has('KeyE'),
      mouseSteerX: this.mouseSteerX,
      mousePitchY: this.mousePitchY,
      mouseDown: this.mouseDown,
      controlMode: this.controlMode,
    };
  }
}
