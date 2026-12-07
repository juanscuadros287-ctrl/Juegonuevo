/**
 * Fase 4: contorno de color de los países con datos según la expansión (origen/presencia, en trámite, desbloqueado,
 * cerrado), un poco sobre la superficie y con colores vivos para que se distingan de las fronteras normales.
 */
import * as THREE from 'three';
import type { CountryShape } from '../world/loadWorld';
import type { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { countrySegments, disposeFatLines, fatLines } from './fatLines';

export type CountryMark = 'presencia' | 'tramite' | 'desbloqueado' | 'cerrado';

export const COUNTRY_MARK_COLORS: Record<CountryMark, string> = {
  presencia: '#4ade80', tramite: '#fbbf24', desbloqueado: '#7cc4ff', cerrado: '#94a3b8',
};
const OPACITY: Record<CountryMark, number> = { presencia: 0.95, tramite: 0.9, desbloqueado: 0.8, cerrado: 0.4 };

export class CountryHighlight {
  readonly group = new THREE.Group();
  private key = '';
  private lines: LineSegments2[] = [];

  constructor(scene: THREE.Scene, private shapes: CountryShape[]) { scene.add(this.group); }

  /** `marks`: código ISO3 → estado. Solo se reconstruye si cambia. Líneas de 2 px (antes 1 px). */
  set(marks: Record<string, CountryMark>) {
    const key = Object.entries(marks).sort().map(([k, v]) => `${k}:${v}`).join(',');
    if (key === this.key) return;
    this.key = key;
    this.clear();
    const byMark = new Map<CountryMark, number[]>();
    for (const s of this.shapes) {
      const m = marks[s.code];
      if (!m) continue;
      const pts = byMark.get(m) ?? [];
      byMark.set(m, pts);
      countrySegments(s, 1.0012, pts);
    }
    for (const [m, pts] of byMark) {
      const line = fatLines(pts, { color: COUNTRY_MARK_COLORS[m], width: m === 'presencia' ? 2.2 : 1.6, opacity: OPACITY[m] });
      line.renderOrder = 1;
      this.group.add(line);
      this.lines.push(line);
    }
  }

  private clear() {
    for (const l of this.lines) disposeFatLines(l);
    this.lines = [];
  }

  dispose() { this.clear(); this.group.removeFromParent(); }
}
