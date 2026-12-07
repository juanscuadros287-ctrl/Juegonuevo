/**
 * Fase 6: oficinas de la empresa sobre el globo. Un ícono por país con presencia según el nivel
 * (◇ representante, ▣ oficina local, ★ sede regional), un poco al sur del centro del país para no tapar
 * los íconos de eventos. Clic → ventana Empresa, pestaña Oficinas.
 */
import * as THREE from 'three';
import type { OfficeLevelId } from '@voltaje/sim';
import type { World } from '../world/loadWorld';
import type { OfficeMark } from '../worker/protocol';
import type { Globe } from './Globe';
import { lonLatToVec3 } from './geo';
import { region } from './worldMarks';
import { OFFICE_COLOR, OFFICE_ICON } from '../ui/team/labels';

const cache = new Map<string, THREE.Texture>();
function officeTexture(level: OfficeLevelId, upgrading: boolean): THREE.Texture {
  const key = `${level}:${upgrading}`;
  let t = cache.get(key);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.scale(2, 2);
  g.shadowColor = 'rgba(0,0,0,.5)';
  g.shadowBlur = 5;
  const col = OFFICE_COLOR[level];
  const r = level === 'sede' ? 28 : level === 'oficina' ? 25 : 21;
  g.beginPath();
  g.roundRect(32 - r, 32 - r, 2 * r, 2 * r, 9);
  g.fillStyle = 'rgba(8,18,30,.9)';
  g.fill();
  g.shadowColor = 'transparent';
  g.lineWidth = 4;
  g.strokeStyle = col;
  if (upgrading) g.setLineDash([7, 5]);
  g.stroke();
  g.fillStyle = col;
  g.font = `bold ${level === 'representante' ? 26 : 32}px sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(OFFICE_ICON[level], 32, 34);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, t);
  return t;
}

export class OfficeMarks {
  private group = new THREE.Group();
  private items: { code: string; sprite: THREE.Sprite; pos: THREE.Vector3; level: OfficeLevelId }[] = [];
  private key = '';
  onPick: (code: string) => void = () => {};

  constructor(private globe: Globe, private world: World) {
    globe.scene.add(this.group);
    globe.frameHooks.add(this.frame);
  }

  private frame = (_dt: number, cam: THREE.PerspectiveCamera) => {
    // tamaño constante en pantalla (antes crecía hasta tapar el país al acercarse)
    for (const it of this.items) {
      const px = it.level === 'sede' ? 30 : it.level === 'oficina' ? 26 : 22;
      it.sprite.scale.setScalar(this.globe.pixelsToWorld(px, cam.position.distanceTo(it.pos)));
    }
  };

  set(marks: readonly OfficeMark[]) {
    const key = marks.map((m) => `${m.code}:${m.level}:${m.upgrading}`).sort().join(',');
    if (key === this.key) return;
    this.key = key;
    this.clear();
    for (const m of marks) {
      const shape = this.world.shapes.find((s) => s.code === m.code);
      const c = region(this.world, m.code, shape);
      if (!c) continue;
      // al oeste del centro (los íconos de eventos se ubican del centro hacia el este)
      const pos = lonLatToVec3(c.lon - Math.max(1.2, c.extentDeg * 0.18), c.lat, 1.012);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: officeTexture(m.level, m.upgrading), depthWrite: false }));
      sprite.position.copy(pos);
      sprite.renderOrder = 3;
      this.group.add(sprite);
      this.items.push({ code: m.code, sprite, pos, level: m.level });
    }
  }

  pickAt(x: number, y: number, radius = 10): boolean {
    let best: string | null = null, bestD = radius;
    for (const it of this.items) {
      const s = this.globe.toScreen(it.pos);
      if (!s) continue;
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < bestD) { bestD = d; best = it.code; }
    }
    if (!best) return false;
    this.onPick(best);
    return true;
  }

  /** Posiciones en pantalla (pruebas). */
  screenPos() { return this.items.map((it) => ({ code: it.code, level: it.level, screen: this.globe.toScreen(it.pos) })); }

  private clear() {
    for (const it of this.items) { it.sprite.material.dispose(); it.sprite.removeFromParent(); }
    this.items = [];
  }

  dispose() { this.clear(); this.globe.frameHooks.delete(this.frame); this.group.removeFromParent(); }
}
