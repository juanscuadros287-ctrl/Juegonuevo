/**
 * Líneas gruesas (ancho en píxeles) sobre el globo: contornos de países resaltados, de eventos y del país bajo el mouse.
 * Usa LineSegments2 de Three (una llamada de dibujo por conjunto). La resolución se actualiza desde Globe.resize.
 */
import * as THREE from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import type { CountryShape } from '../world/loadWorld';
import { lonLatToVec3 } from './geo';

const materials = new Set<LineMaterial>();
const resolution = new THREE.Vector2(1024, 768);

/** La llama Globe al cambiar el tamaño del lienzo (píxeles reales del búfer). */
export function setFatLineResolution(w: number, h: number) {
  resolution.set(w, h);
  for (const m of materials) m.resolution.copy(resolution);
}

/** Segmentos [x0,y0,z0,x1,y1,z1,…] del contorno de un país a radio `r`. */
export function countrySegments(s: CountryShape, r: number, out: number[] = []): number[] {
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (const poly of s.polys) for (const ring of poly) {
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      if (Math.abs(ring[i] - ring[j]) > 180) continue;
      lonLatToVec3(ring[i], ring[i + 1], r, a);
      lonLatToVec3(ring[j], ring[j + 1], r, b);
      out.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
  }
  return out;
}

export interface FatLineOptions { color: THREE.ColorRepresentation; width: number; opacity?: number; dashed?: boolean; depthTest?: boolean }

export function fatLines(segments: number[], o: FatLineOptions): LineSegments2 {
  const geo = new LineSegmentsGeometry();
  geo.setPositions(segments);
  const mat = new LineMaterial({
    color: new THREE.Color(o.color).getHex(), linewidth: o.width, transparent: true, opacity: o.opacity ?? 1,
    depthWrite: false, depthTest: o.depthTest ?? true, dashed: !!o.dashed, dashSize: 0.004, gapSize: 0.003,
  });
  mat.resolution.copy(resolution);
  materials.add(mat);
  const l = new LineSegments2(geo, mat);
  if (o.dashed) l.computeLineDistances();
  l.renderOrder = 2;
  return l;
}

export function disposeFatLines(l: LineSegments2) {
  l.geometry.dispose();
  materials.delete(l.material);
  l.material.dispose();
  l.removeFromParent();
}
