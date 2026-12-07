/**
 * Adaptador único entre los proyectos del motor y los modelos 3D (src/models).
 * Si cambia la API de los modelos, solo se toca este archivo.
 */
import * as THREE from 'three';
import type { ProjectStage } from '@voltaje/sim';
import { createPlant, placeOnGlobe, PLANT_KINDS, type PlantKind, type PlantObject, type PlantStage } from '../models';
import { theme } from '../theme/theme';

/** Sombra de contacto: disco con degradado radial (textura compartida). */
let shadowTex: THREE.Texture | null = null;
function contactShadowTexture(): THREE.Texture {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.75)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  shadowTex = new THREE.CanvasTexture(c);
  return shadowTex;
}
const shadowGeo = new THREE.CircleGeometry(1, 32);
const flashGeo = new THREE.RingGeometry(0.7, 0.78, 48);

export interface SiteView {
  /** techId del motor (solar_fv, eolica_tierra…). */
  kind: string;
  capacityMw: number;
  stage: ProjectStage;
  /** Avance de obra 0–1 (ProjectSummary.buildProgress). */
  progress: number;
  seed: number;
  /** Planta con una falla en curso (salida forzada). */
  failing?: boolean;
  /** Avance dentro de la etapa (ProjectSummary.stageProgress): llena el anillo durante el desarrollo. */
  stageProgress?: number;
  /** Planta de un competidor: anillo de este color (en lugar del color de etapa) y doble. */
  rivalColor?: string;
}

export interface SiteVisual {
  object: THREE.Object3D;
  update(view: SiteView): void;
  animate(dt: number): void;
  /** Ajusta el nivel de detalle según la distancia cámara→sitio. */
  setCameraDistance(d: number): void;
  place(lat: number, lon: number): void;
  dispose(): void;
}

/** Etapa del motor → etapa visual del modelo. */
export function visualStage(stage: ProjectStage, failing = false): PlantStage {
  switch (stage) {
    case 'identificado': return 'prospeccion';
    case 'estudios': case 'permisos': case 'cierre_financiero': return 'estudios';
    case 'construccion': case 'puesta_en_marcha': return 'construccion';
    case 'operacion': return failing ? 'falla' : 'operacion';
    default: return 'abandonado';
  }
}

/** Color por etapa (el mismo que usa la UI en ui/stages.ts). */
export const STAGE_COLORS: Record<ProjectStage, string> = {
  identificado: '#94a3b8', estudios: '#60a5fa', permisos: '#a78bfa', cierre_financiero: '#f472b6',
  construccion: '#fbbf24', puesta_en_marcha: '#fb923c', operacion: '#4ade80',
  vendido: '#64748b', abandonado: '#64748b', desmantelado: '#64748b',
};

const SCALE = 0.008;
const RING_IN = 0.66, RING_OUT = 0.76;

function toPlantState(v: SiteView) {
  const kind = ((PLANT_KINDS as string[]).includes(v.kind) ? v.kind : 'solar_fv') as PlantKind;
  const progress = v.stage === 'puesta_en_marcha' ? 1 : Math.max(0, Math.min(1, v.progress));
  return { kind, capacityMw: v.capacityMw, stage: visualStage(v.stage, v.failing), progress, seed: v.seed };
}

/** Fracción del anillo: avance de obra; completo en operación; madurez del desarrollo (o un cuarto si no se conoce). */
function ringFraction(v: SiteView): number {
  if (v.stage === 'operacion') return 1;
  if (v.stage === 'construccion' || v.stage === 'puesta_en_marcha') return Math.max(0.03, v.progress);
  return v.stageProgress !== undefined ? Math.max(0.06, Math.min(1, v.stageProgress)) : 0.25;
}

export function createSiteVisual(view: SiteView): SiteVisual {
  const root = new THREE.Group();
  const plant: PlantObject = createPlant(toPlantState(view));
  const bgMat = new THREE.MeshBasicMaterial({ color: 0x0b1b2b, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
  const ringMat = new THREE.MeshBasicMaterial({ color: view.rivalColor ?? STAGE_COLORS[view.stage], side: THREE.DoubleSide, depthWrite: false });
  const ringBg = new THREE.Mesh(new THREE.RingGeometry(RING_IN, RING_OUT, 48), bgMat);
  const ring = new THREE.Mesh(new THREE.RingGeometry(RING_IN, RING_OUT, 48), ringMat);
  for (const m of [ringBg, ring]) { m.rotation.x = -Math.PI / 2; m.position.y = 0.03; m.renderOrder = 2; }
  ring.position.y = 0.032;
  // sombra de contacto (asienta la maqueta sobre el mapa) y destello al cambiar de etapa
  const shadowMat = new THREE.MeshBasicMaterial({ map: contactShadowTexture(), color: 0x02060c, transparent: true, opacity: theme.models.contactShadow, depthWrite: false });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.004; shadow.renderOrder = 1; shadow.scale.setScalar(0.95);
  const flashMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
  const flash = new THREE.Mesh(flashGeo, flashMat);
  flash.rotation.x = -Math.PI / 2; flash.position.y = 0.034; flash.renderOrder = 3; flash.visible = false;
  root.add(shadow, plant, ringBg, ring, flash);
  // competidores: un segundo anillo exterior completo con su color, para distinguirlos de las plantas propias
  let outer: THREE.Mesh | null = null;
  if (view.rivalColor) {
    outer = new THREE.Mesh(new THREE.RingGeometry(RING_OUT + 0.04, RING_OUT + 0.1, 48), new THREE.MeshBasicMaterial({ color: view.rivalColor, side: THREE.DoubleSide, depthWrite: false, transparent: true, opacity: 0.85 }));
    outer.rotation.x = -Math.PI / 2; outer.position.y = 0.031; outer.renderOrder = 2;
    root.add(outer);
  }
  let ringKey = '';
  let detail = -1;
  let stageKey = visualStage(view.stage, view.failing);
  // transición al cambiar de etapa: la maqueta «crece» con un leve rebote y un anillo blanco se expande
  let popT = 10;

  const visual: SiteVisual = {
    object: root,
    update(v) {
      const st = visualStage(v.stage, v.failing);
      if (st !== stageKey) { stageKey = st; popT = 0; flashMat.color.set(v.rivalColor ?? STAGE_COLORS[v.stage]); }
      plant.update(toPlantState(v));
      const frac = ringFraction(v);
      const key = `${v.stage}|${Math.round(frac * 100)}`;
      if (key === ringKey) return;
      ringKey = key;
      ringMat.color.set(v.rivalColor ?? STAGE_COLORS[v.stage]);
      ring.geometry.dispose();
      // el anillo empieza al norte (−Z) y avanza en sentido horario visto desde arriba
      ring.geometry = new THREE.RingGeometry(RING_IN, RING_OUT, 48, 1, Math.PI / 2, -Math.PI * 2 * frac);
    },
    animate(dt) {
      plant.animate(dt);
      if (popT < 1.2) {
        popT += dt;
        const t = Math.min(1, popT / 0.7);
        // easeOutBack
        const k = 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);
        plant.scale.setScalar(0.55 + 0.45 * k);
        const f = Math.min(1, popT / 1.2);
        flash.visible = f < 1;
        flash.scale.setScalar(1 + f * 0.9);
        flashMat.opacity = 0.9 * (1 - f);
      }
    },
    setCameraDistance(d) {
      const lvl = d > 0.35 ? 0 : d > 0.16 ? 1 : 2;
      if (lvl !== detail) { detail = lvl; plant.setDetail(lvl); shadow.scale.setScalar(lvl === 0 ? 0.42 : 0.95); shadowMat.opacity = theme.models.contactShadow * (lvl === 0 ? 0.6 : 1); }
      // de lejos el pin crece un poco para seguir siendo visible
      const k = lvl === 0 ? Math.min(2.4, Math.max(1, d / 0.35)) : 1;
      root.scale.setScalar(SCALE * k);
    },
    place(lat, lon) { placeOnGlobe(root, lat, lon, SCALE); },
    dispose() {
      plant.dispose();
      shadowMat.dispose(); flashMat.dispose();
      ring.geometry.dispose(); ringMat.dispose();
      ringBg.geometry.dispose(); bgMat.dispose();
      if (outer) { outer.geometry.dispose(); (outer.material as THREE.Material).dispose(); }
      root.removeFromParent();
    },
  };
  visual.update(view);
  return visual;
}
