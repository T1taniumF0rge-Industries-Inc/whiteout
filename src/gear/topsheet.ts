import * as THREE from 'three';
import type { GearItem } from '../core/types';

const textureCache = new Map<string, THREE.CanvasTexture>();
const dataUrlCache = new Map<string, string>();

function renderTopsheetToCanvas(item: GearItem, w = 160, h = 512): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Base fill
  ctx.fillStyle = item.primaryColor;
  ctx.fillRect(0, 0, w, h);

  switch (item.style) {
    case 'topo': {
      ctx.strokeStyle = item.secondaryColor;
      ctx.lineWidth = 2.2;
      ctx.globalAlpha = 0.72;
      for (let i = 0; i < 16; i++) {
        ctx.beginPath();
        const cy = (i / 16) * h;
        for (let x = 0; x <= w; x += 8) {
          const y = cy + Math.sin(x * 0.055 + i * 0.7) * 26 + Math.cos(i * 1.1) * 14;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'geometric': {
      ctx.fillStyle = item.secondaryColor;
      ctx.beginPath();
      ctx.moveTo(0, h * 0.12);
      ctx.lineTo(w, h * 0.34);
      ctx.lineTo(w, h * 0.62);
      ctx.lineTo(0, h * 0.44);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = item.accentColor;
      ctx.beginPath();
      ctx.moveTo(0, h * 0.68);
      ctx.lineTo(w, h * 0.56);
      ctx.lineTo(w, h * 0.78);
      ctx.lineTo(0, h * 0.88);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'racing': {
      ctx.fillStyle = item.secondaryColor;
      ctx.fillRect(w * 0.12, 0, w * 0.18, h);
      ctx.fillRect(w * 0.70, 0, w * 0.18, h);
      ctx.fillStyle = item.accentColor;
      ctx.fillRect(w * 0.44, 0, w * 0.12, h);
      // Chequer tip
      for (let r = 0; r < 6; r++) {
        for (let c = 0; c < 6; c++) {
          if ((r + c) % 2 === 0) {
            ctx.fillStyle = item.accentColor;
            ctx.fillRect(c * (w / 6), r * 14, w / 6, 14);
          }
        }
      }
      break;
    }
    case 'carbon': {
      ctx.fillStyle = '#111827';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 10) {
        for (let x = 0; x < w; x += 10) {
          ctx.fillStyle = (x + y) % 20 === 0 ? '#1f2937' : '#0f172a';
          ctx.fillRect(x, y, 10, 10);
        }
      }
      ctx.fillStyle = item.secondaryColor;
      ctx.fillRect(w * 0.08, h * 0.15, w * 0.84, 16);
      ctx.fillRect(w * 0.08, h * 0.82, w * 0.84, 16);
      break;
    }
    case 'synthwave': {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, item.primaryColor);
      grad.addColorStop(0.45, item.secondaryColor);
      grad.addColorStop(1, item.primaryColor);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = item.accentColor;
      ctx.lineWidth = 2;
      for (let y = h * 0.1; y < h * 0.9; y += 22) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      break;
    }
    case 'woodgrain': {
      ctx.fillStyle = '#6b4226';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#3e2311';
      ctx.lineWidth = 2.5;
      for (let x = 8; x < w; x += 12) {
        ctx.beginPath();
        for (let y = 0; y <= h; y += 16) {
          const ox = x + Math.sin(y * 0.03 + x) * 5;
          if (y === 0) ctx.moveTo(ox, y);
          else ctx.lineTo(ox, y);
        }
        ctx.stroke();
      }
      ctx.fillStyle = item.secondaryColor;
      ctx.fillRect(0, h * 0.42, w, h * 0.16);
      break;
    }
    case 'glacial': {
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#0c4a6e');
      grad.addColorStop(0.5, item.secondaryColor);
      grad.addColorStop(1, '#e0f2fe');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      for (let i = 0; i < 8; i++) {
        ctx.beginPath();
        ctx.moveTo((i % 2) * w, i * 65);
        ctx.lineTo(w * 0.5 + ((i * 37) % 40) - 20, i * 65 + 48);
        ctx.lineTo(((i + 1) % 2) * w, i * 65 + 90);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'summit': {
      ctx.fillStyle = item.secondaryColor;
      ctx.fillRect(0, 0, w, h * 0.48);
      ctx.fillStyle = item.primaryColor;
      ctx.beginPath();
      ctx.moveTo(0, h * 0.48);
      ctx.lineTo(w * 0.28, h * 0.25);
      ctx.lineTo(w * 0.52, h * 0.38);
      ctx.lineTo(w * 0.78, h * 0.18);
      ctx.lineTo(w, h * 0.48);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = item.accentColor;
      ctx.beginPath();
      ctx.arc(w * 0.5, h * 0.16, 20, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'splatter': {
      for (let i = 0; i < 42; i++) {
        ctx.fillStyle = i % 2 === 0 ? item.secondaryColor : item.accentColor;
        const px = ((i * 53 + item.lengthCm * 7) % w);
        const py = ((i * 97 + item.waistMm * 13) % h);
        const r = 4 + (i % 7) * 2.5;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'tricolor': {
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(0, 0, w / 3, h);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(w / 3, 0, w / 3, h);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect((w * 2) / 3, 0, w / 3, h);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, h * 0.46, w, h * 0.08);
      break;
    }
    case 'chevron': {
      for (let y = 0; y < h; y += 36) {
        ctx.fillStyle = (y / 36) % 2 === 0 ? item.secondaryColor : item.accentColor;
        ctx.beginPath();
        ctx.moveTo(0, y + 18);
        ctx.lineTo(w * 0.5, y);
        ctx.lineTo(w, y + 18);
        ctx.lineTo(w, y + 32);
        ctx.lineTo(w * 0.5, y + 14);
        ctx.lineTo(0, y + 32);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'aurora': {
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, item.primaryColor);
      grad.addColorStop(0.35, '#0ea5e9');
      grad.addColorStop(0.68, '#10b981');
      grad.addColorStop(1, item.secondaryColor);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      break;
    }
  }

  // Crisp subtle edge pinstripe + brand stamp
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fillRect(-105, -18, 210, 36);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(item.brand, 0, 1);
  ctx.restore();

  return canvas;
}

export function getTopsheetTexture(item: GearItem): THREE.CanvasTexture {
  const existing = textureCache.get(item.id);
  if (existing) return existing;
  const canvas = renderTopsheetToCanvas(item, 160, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(item.id, tex);
  return tex;
}

export function getTopsheetPreviewUrl(item: GearItem): string {
  const existing = dataUrlCache.get(item.id);
  if (existing) return existing;
  const canvas = renderTopsheetToCanvas(item, 96, 300);
  const url = canvas.toDataURL('image/png');
  dataUrlCache.set(item.id, url);
  return url;
}
