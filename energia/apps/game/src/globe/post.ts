/**
 * Post-proceso ligero del globo según la calidad: alta = MSAA + bloom sutil (solo lo que supera 1 en HDR: luces de
 * plantas y ciudades, reflejo del sol en el mar); media = FXAA; baja = render directo (sin coste extra).
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FXAAPass } from 'three/examples/jsm/postprocessing/FXAAPass.js';
import { theme } from '../theme/theme';
import type { GlobeQuality } from './quality';

export class GlobePost {
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.Camera, q: GlobeQuality) {
    if (!q.bloom && !q.fxaa) return;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), { type: THREE.HalfFloatType, samples: q.bloom && q.antialias ? 4 : 0 });
    const c = new EffectComposer(renderer, rt);
    c.addPass(new RenderPass(scene, camera));
    if (q.bloom) {
      const g = theme.globe;
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), g.bloomStrength, g.bloomRadius, g.bloomThreshold);
      c.addPass(this.bloom);
    }
    c.addPass(new OutputPass());
    if (q.fxaa) c.addPass(new FXAAPass());
    this.composer = c;
  }

  get active() { return !!this.composer; }

  setSize(w: number, h: number) {
    if (!this.composer) return;
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
  }

  render(dt: number) {
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.composer?.dispose();
    this.bloom?.dispose();
  }
}
