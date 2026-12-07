/**
 * Fase 5: marcadores sobre el globo
 * - oportunidades del mercado (`OpportunityView.location`, aproximada): rombo celeste (ámbar si ya ofertaste); clic → Mercado;
 * - eventos del mundo activos: zona afectada como casquete sobre la esfera (región del motor `WorldEventView.region`
 *   con su radio, o la región del país), con borde nítido y una onda que se expande si es grave; contorno grueso del
 *   país con el color del tipo de evento e ícono en el centro de la zona (los globales no se marcan en el mapa: van
 *   en la barra y en la ventana Mundo). Clic en el ícono → Mundo.
 * Los íconos tienen tamaño constante en pantalla (legibles a cualquier zoom).
 */
import * as THREE from 'three';
import type { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import type { WorldEventView } from '@voltaje/sim';
import type { CountryShape, World } from '../world/loadWorld';
import type { OpportunityMark } from '../worker/protocol';
import type { Globe } from './Globe';
import { lonLatToVec3 } from './geo';
import { gameData } from '@voltaje/data';
import { glyphOf, isGrave, kindOf } from '../ui/power/worldLabels';
import { countrySegments, disposeFatLines, fatLines } from './fatLines';

const texCache = new Map<string, THREE.Texture>();
/** Íconos a 128 px (nítidos en pantallas Retina), con sombra suave. */
function iconTexture(key: string, draw: (g: CanvasRenderingContext2D) => void): THREE.Texture {
  let t = texCache.get(key);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.scale(2, 2);
  g.shadowColor = 'rgba(0,0,0,.55)';
  g.shadowBlur = 5;
  g.shadowOffsetY = 1.5;
  draw(g);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  texCache.set(key, t);
  return t;
}

const oppTexture = (mine: boolean) => iconTexture(`opp:${mine}`, (g) => {
  g.translate(32, 32);
  g.rotate(Math.PI / 4);
  g.fillStyle = 'rgba(8,18,30,.92)';
  g.beginPath(); g.roundRect(-18, -18, 36, 36, 5); g.fill();
  g.shadowColor = 'transparent';
  g.fillStyle = mine ? '#ffcb3d' : '#60a5fa';
  g.beginPath(); g.roundRect(-14, -14, 28, 28, 3); g.fill();
  g.rotate(-Math.PI / 4);
  g.fillStyle = '#08121e';
  g.font = 'bold 22px sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(mine ? '✓' : '$', 0, 1);
});

const eventTexture = (e: Pick<WorldEventView, 'id' | 'kind'>, grave: boolean) => iconTexture(`ev:${e.id}:${e.kind}:${grave}`, (g) => {
  const col = kindOf(e.kind).color;
  g.beginPath(); g.arc(32, 32, 27, 0, Math.PI * 2); g.fillStyle = '#08121e'; g.fill();
  g.shadowColor = 'transparent';
  g.beginPath(); g.arc(32, 32, 23, 0, Math.PI * 2); g.fillStyle = col; g.fill();
  if (grave) { g.lineWidth = 2.5; g.strokeStyle = '#ffffff'; g.beginPath(); g.arc(32, 32, 27.5, 0, Math.PI * 2); g.stroke(); }
  g.fillStyle = '#08121e'; g.font = 'bold 28px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(glyphOf(e), 32, 34);
});

/** Casquete esférico de radio angular `ang` (rad) alrededor de `center` (unitario), a radio `r`. Atributo aR = 0 centro … 1 borde. */
function capGeometry(center: THREE.Vector3, ang: number, r: number, segs = 64, rings = 8): THREE.BufferGeometry {
  const up = Math.abs(center.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const e1 = new THREE.Vector3().crossVectors(up, center).normalize();
  const e2 = new THREE.Vector3().crossVectors(center, e1).normalize();
  const pos: number[] = [], rr: number[] = [], idx: number[] = [];
  pos.push(center.x * r, center.y * r, center.z * r); rr.push(0);
  for (let i = 1; i <= rings; i++) {
    const a = (ang * i) / rings;
    for (let j = 0; j < segs; j++) {
      const t = (j / segs) * Math.PI * 2;
      const d = e1.clone().multiplyScalar(Math.cos(t)).addScaledVector(e2, Math.sin(t));
      const p = center.clone().multiplyScalar(Math.cos(a)).addScaledVector(d, Math.sin(a)).multiplyScalar(r);
      pos.push(p.x, p.y, p.z); rr.push(i / rings);
    }
  }
  for (let j = 0; j < segs; j++) idx.push(0, 1 + j, 1 + ((j + 1) % segs));
  for (let i = 1; i < rings; i++) {
    const a0 = 1 + (i - 1) * segs, a1 = 1 + i * segs;
    for (let j = 0; j < segs; j++) {
      const j1 = (j + 1) % segs;
      idx.push(a0 + j, a1 + j, a1 + j1, a0 + j, a1 + j1, a0 + j1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aR', new THREE.Float32BufferAttribute(rr, 1));
  g.setIndex(idx);
  return g;
}

/** `soft`: brillo difuso sin borde (eventos de todo un país, cuyo límite ya marca el contorno). */
function zoneMaterial(color: string, grave: boolean, soft = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uGrave: { value: grave ? 1 : 0 }, uSoft: { value: soft ? 1 : 0 } },
    vertexShader: /* glsl */ `attribute float aR; varying float vR; void main(){ vR = aR; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `uniform vec3 uColor; uniform float uTime; uniform float uGrave; uniform float uSoft; varying float vR;
      void main(){
        float fw = fwidth(vR) * 1.5;
        float fill = mix(0.1, 0.26, smoothstep(0.2, 1.0, vR));
        float edge = smoothstep(1.0 - fw * 2.5, 1.0 - fw, vR) * (1.0 - smoothstep(1.0 - fw * 0.5, 1.0, vR));
        // onda que se expande desde el centro (más marcada si es grave)
        float w = fract(uTime * (0.35 + 0.25 * uGrave));
        float wave = (1.0 - smoothstep(0.0, fw * 3.0 + 0.04, abs(vR - w))) * (1.0 - w) * (0.35 + 0.4 * uGrave);
        float a = mix(max(fill, edge * 0.95) + wave, 0.32 * (1.0 - smoothstep(0.0, 1.0, vR)), uSoft);
        gl_FragColor = vec4(mix(uColor, vec3(1.0), edge * 0.25), clamp(a, 0.0, 1.0));
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
}

interface Pickable { kind: 'opp' | 'event'; id: string; pos: THREE.Vector3 }

export class WorldMarks {
  private group = new THREE.Group();
  private outlines: { line: LineSegments2; grave: boolean }[] = [];
  private zones: { mesh: THREE.Mesh; grave: boolean }[] = [];
  private sprites: { sprite: THREE.Sprite; grave: boolean }[] = [];
  private pickables: Pickable[] = [];
  private eventKey = '';
  private oppKey = '';
  private t = 0;
  onPickOpportunity: (id: string) => void = () => {};
  onPickEvent: (uid: string) => void = () => {};

  constructor(private globe: Globe, private world: World) {
    globe.scene.add(this.group);
    globe.frameHooks.add(this.frame);
  }

  private frame = (dt: number, cam: THREE.PerspectiveCamera) => {
    this.t += dt;
    // pulso de los contornos y tamaño constante en pantalla de los íconos
    const pulse = 0.55 + 0.45 * Math.sin(this.t * 3);
    for (const o of this.outlines) o.line.material.opacity = o.grave ? 0.55 + 0.45 * pulse : 0.45 + 0.3 * pulse;
    for (const z of this.zones) (z.mesh.material as THREE.ShaderMaterial).uniforms.uTime.value = this.t;
    for (const x of this.sprites) x.sprite.scale.setScalar(this.globe.pixelsToWorld(x.grave ? 34 : 28, cam.position.distanceTo(x.sprite.position)));
    for (const c of this.group.children) if (c.userData.opp) c.scale.setScalar(this.globe.pixelsToWorld(26, cam.position.distanceTo(c.position)));
  };

  /** Oportunidades abiertas con ubicación. */
  setOpportunities(marks: readonly OpportunityMark[]) {
    const key = marks.map((m) => `${m.id}${m.myBid ? '*' : ''}`).join(',');
    if (key === this.oppKey) return;
    this.oppKey = key;
    for (const c of [...this.group.children]) if (c.userData.opp) { (c as THREE.Sprite).material.dispose(); c.removeFromParent(); }
    this.pickables = this.pickables.filter((p) => p.kind !== 'opp');
    for (const m of marks) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: oppTexture(m.myBid), depthWrite: false, sizeAttenuation: true }));
      const pos = lonLatToVec3(m.lon, m.lat, 1.006);
      sp.position.copy(pos);
      sp.userData.opp = m.id;
      sp.renderOrder = 5;
      this.group.add(sp);
      this.pickables.push({ kind: 'opp', id: m.id, pos });
    }
  }

  private clearEvents() {
    for (const o of this.outlines) disposeFatLines(o.line);
    for (const z of this.zones) { z.mesh.geometry.dispose(); (z.mesh.material as THREE.Material).dispose(); z.mesh.removeFromParent(); }
    for (const x of this.sprites) { x.sprite.material.dispose(); x.sprite.removeFromParent(); }
    this.outlines = []; this.zones = []; this.sprites = [];
    this.pickables = this.pickables.filter((p) => p.kind !== 'event');
  }

  /** Eventos activos con países (zona + contorno + ícono). */
  setEvents(events: readonly WorldEventView[]) {
    const local = events.filter((e) => e.countries && e.countries.length);
    const key = local.map((e) => `${e.uid}:${e.countries!.join('/')}:${e.region ? `${e.region.lat},${e.region.lon},${e.region.radiusKm}` : ''}`).join(',');
    if (key === this.eventKey) return;
    this.eventKey = key;
    this.clearEvents();
    const perCountry = new Map<string, number>();
    for (const e of local) {
      const grave = isGrave(e);
      const color = kindOf(e.kind).color;
      for (const code of e.countries!) {
        const shape = this.world.shapes.find((s) => s.code === code);
        const n = perCountry.get(code) ?? 0;
        perCountry.set(code, n + 1);
        if (shape) {
          const line = fatLines(countrySegments(shape, 1.0018 + 0.0006 * n), { color, width: grave ? 2.6 : 1.8, opacity: 0.8 });
          this.group.add(line);
          this.outlines.push({ line, grave });
        }
        // zona afectada del motor (huracán, terremoto, inundación, sequía) en su país; si no, la región del país
        const z = e.region && e.region.countryCode === code ? e.region : null;
        const c = z ? { lat: z.lat, lon: z.lon, extentDeg: (2 * z.radiusKm) / 111.2 } : region(this.world, code, shape);
        if (!c) continue;
        if (n === 0 || z) {
          // zona del motor: casquete con su radio real; evento de país: brillo difuso más chico (el país lo marca el contorno)
          const ang = THREE.MathUtils.clamp(((c.extentDeg / 2) * Math.PI) / 180 * (z ? 1 : 0.45), 0.002, 0.35);
          const mesh = new THREE.Mesh(capGeometry(lonLatToVec3(c.lon, c.lat, 1).normalize(), ang, 1.0016), zoneMaterial(color, grave, !z));
          mesh.renderOrder = 2;
          this.group.add(mesh);
          this.zones.push({ mesh, grave });
        }
        // varios eventos en el mismo país: íconos uno al lado del otro
        const pos = lonLatToVec3(c.lon + n * 2.2, c.lat, 1.014);
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: eventTexture(e, grave), depthWrite: false }));
        sp.position.copy(pos);
        sp.renderOrder = 6;
        this.group.add(sp);
        this.sprites.push({ sprite: sp, grave });
        this.pickables.push({ kind: 'event', id: String(e.uid), pos });
      }
    }
  }

  /** Clic: marcador bajo el punto de pantalla (16 px). */
  pickAt(x: number, y: number, radius = 16): boolean {
    let best: Pickable | null = null, bestD = radius;
    for (const p of this.pickables) {
      const s = this.globe.toScreen(p.pos);
      if (!s) continue;
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < bestD) { bestD = d; best = p; }
    }
    if (!best) return false;
    if (best.kind === 'opp') this.onPickOpportunity(best.id); else this.onPickEvent(best.id);
    return true;
  }

  /** Íconos de eventos en pantalla (pruebas). */
  eventScreenPos() {
    return this.pickables.filter((x) => x.kind === 'event').map((p) => ({ uid: p.id, pos: [p.pos.x, p.pos.y, p.pos.z], screen: this.globe.toScreen(p.pos), scale: this.sprites[0]?.sprite.scale.x, visible: this.sprites[0]?.sprite.visible, parent: !!this.sprites[0]?.sprite.parent?.parent }));
  }

  /** Posición en pantalla de un marcador de oportunidad (pruebas). */
  oppScreenPos(id: string) {
    const p = this.pickables.find((x) => x.kind === 'opp' && x.id === id);
    return p ? this.globe.toScreen(p.pos) : null;
  }

  dispose() {
    this.globe.frameHooks.delete(this.frame);
    this.clearEvents();
    this.setOpportunities([]);
    this.group.removeFromParent();
  }
}

/** Centro y tamaño de la región afectada: la zona del país si tiene (Texas en EE. UU.) o el polígono más grande. */
export function region(world: World, code: string, shape?: CountryShape): { lat: number; lon: number; extentDeg: number } | null {
  const z = gameData.simData.countries[code]?.zona;
  if (z) return { lat: (z.lat_min + z.lat_max) / 2, lon: (z.lon_min + z.lon_max) / 2, extentDeg: Math.max(z.lat_max - z.lat_min, z.lon_max - z.lon_min) };
  let best: number[] | null = null;
  for (const poly of shape?.polys ?? []) if (poly[0] && (!best || poly[0].length > best.length)) best = poly[0];
  if (best) {
    let a = 90, b = -90, c = 180, d = -180;
    for (let i = 0; i < best.length; i += 2) { c = Math.min(c, best[i]); d = Math.max(d, best[i]); a = Math.min(a, best[i + 1]); b = Math.max(b, best[i + 1]); }
    return { lat: (a + b) / 2, lon: (c + d) / 2, extentDeg: Math.min(b - a, (d - c) * Math.cos(((a + b) / 2) * Math.PI / 180)) * 1.6 };
  }
  const g = world.grid.countriesByCode.get(code);
  return g ? { lat: g.lat, lon: g.lon, extentDeg: 6 } : null;
}
