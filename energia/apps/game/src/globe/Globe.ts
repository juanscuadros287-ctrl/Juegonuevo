import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import type { LayerDef } from '@voltaje/data';
import type { World } from '../world/loadWorld';
import { theme } from '../theme/theme';
import { setGlowBoost } from '../models';
import { buildCoastSdf, buildCountryTexture, buildLandColorTexture, buildLayerTexture, buildTerrainDataTexture } from './textures';
import { lonLatToVec3, vec3ToLonLat } from './geo';
import { globeQuality, type GlobeQuality } from './quality';
import { NOISE_GLSL, buildAtmosphere, buildBackground, buildClouds, buildStars } from './sky';
import { GlobePost } from './post';
import { countrySegments, disposeFatLines, fatLines, setFatLineResolution } from './fatLines';

const vertex = /* glsl */ `
  #define PI 3.141592653589793
  uniform sampler2D uData;
  uniform float uRelief;
  varying vec3 vPos;
  varying vec3 vWorld;
  varying vec3 vBump;
  void main() {
    vec3 n = normalize(position);
    float lat = asin(clamp(n.y, -1.0, 1.0));
    float lon = atan(-n.z, n.x);
    float rel = textureLod(uData, vec2((lon + PI) / (2.0 * PI), (lat + PI * 0.5) / PI), 0.0).r;
    vPos = position;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    // relieve «falso»: solo inclina las facetas (sombreado plano); la geometría sigue en la esfera (sitios y marcas no se hunden)
    vBump = (modelMatrix * vec4(position * (1.0 + rel * uRelief * 0.02), 1.0)).xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const fragment = /* glsl */ `
  #define PI 3.141592653589793
  ${NOISE_GLSL}
  uniform sampler2D uLand;
  uniform sampler2D uData;
  uniform sampler2D uCoast;
  uniform sampler2D uLayerA;
  uniform sampler2D uLayerB;
  uniform float uModeA, uModeB;   // 0 sin capa, 1 tierra, 2 mar
  uniform float uOpA, uOpB, uLayerMix;
  uniform float uGrid;
  uniform float uCells;
  uniform vec4 uSel;              // lat0, lat1, lon0, lon1 (grados); lat0 > 90 = sin selección
  uniform vec3 uSelColor;
  uniform vec4 uHoverCell;
  uniform sampler2D uHoverTex;
  uniform vec4 uHoverBox;         // lon0, lat0, lon1, lat1
  uniform float uHoverAmt;
  uniform vec3 uHoverColor;
  uniform float uHoverFill;
  uniform vec3 uSunDir;
  uniform float uAmbient, uSun;
  uniform float uNight, uNightAmbient;
  uniform vec3 uDeep, uShallow, uShelf, uFoam, uAtmo, uSunset, uCity;
  uniform float uSpec, uGloss, uCityI, uRim, uJitter, uTime, uFine, uRimK;
  varying vec3 vPos;
  varying vec3 vWorld;
  varying vec3 vBump;

  vec3 applyLayer(vec3 base, sampler2D t, vec2 uv, float mode, float op, float land) {
    if (mode < 0.5) return base;
    vec4 lay = texture2D(t, uv);
    float m = mode < 1.5 ? land : 1.0 - land;
    return mix(base, lay.rgb, lay.a * m * op);
  }

  float boxEdge(vec2 p, vec4 box, vec2 fw, out float inside) {
    inside = (p.y >= box.y && p.y <= box.x && p.x >= box.z && p.x <= box.w) ? 1.0 : 0.0;
    float e = min(min(p.x - box.z, box.w - p.x) / fw.x, min(p.y - box.y, box.x - p.y) / fw.y);
    return inside * (1.0 - smoothstep(1.0, 2.2, e));
  }

  void main() {
    vec3 n = normalize(vPos);
    float lat = asin(clamp(n.y, -1.0, 1.0));
    float lon = atan(-n.z, n.x);
    vec2 uv = vec2((lon + PI) / (2.0 * PI), (lat + PI * 0.5) / PI);
    // derivadas sin el salto de la costura en lon = ±180°
    vec2 dx = dFdx(uv), dy = dFdy(uv);
    dx.x -= floor(dx.x + 0.5); dy.x -= floor(dy.x + 0.5);

    // costa nítida: umbral del campo de distancia con antialias analítico
    float sd = textureGrad(uCoast, uv, dx, dy).r - 0.5;
    float aa = max(fwidth(sd), 1e-4) * 0.75;
    float land = smoothstep(-aa, aa, sd);
    vec4 data = texture2D(uData, uv);

    // mar: profundidad + plataforma costera + espuma en la orilla (visible al acercarse)
    vec3 ocean = mix(uShallow, uDeep, data.g);
    ocean = mix(ocean, uShelf, smoothstep(-0.5, -0.02, sd) * (0.2 + 0.25 * uFine));
    float foam = (1.0 - land) * smoothstep(-0.07 - aa, -0.015, sd) * uFine;
    vec3 landCol = texture2D(uLand, uv).rgb;
    // variación sutil por faceta (estilo low-poly)
    vec3 fpos = floor(vBump * 46.0);
    landCol *= 1.0 + uJitter * (hash3(fpos) - 0.5) * 2.0;
    // textura de terreno suave al acercarse (manchas de vegetación/suelo; sin grano)
    if (uFine > 0.01) landCol *= 1.0 + 0.07 * uFine * ((vnoise(n * 420.0) + 0.5 * vnoise(n * 1300.0)) / 1.5 - 0.5) * 2.0;
    vec3 col = mix(ocean, landCol, land);
    col = mix(col, uFoam, foam * 0.45);

    // capas de recurso con transición suave (A → B)
    vec3 ca = applyLayer(col, uLayerA, uv, uModeA, uOpA, land);
    vec3 cb = applyLayer(col, uLayerB, uv, uModeB, uOpB, land);
    float layerOn = mix(step(0.5, uModeA), step(0.5, uModeB), uLayerMix);
    col = mix(ca, cb, uLayerMix);

    float latD = degrees(lat), lonD = degrees(lon);
    vec2 fwDeg = vec2(abs(dx.x) + abs(dy.x), abs(dx.y) + abs(dy.y)) * vec2(360.0, 180.0) + 1e-6;

    // cuadrícula de celdas de recurso (visible al acercarse)
    if (uGrid > 0.01) {
      vec2 cell = vec2(uv.x * uCells, uv.y * uCells * 0.5);
      vec2 f = abs(fract(cell) - 0.5);
      vec2 fw = fwDeg * uCells / 360.0;
      float line = 1.0 - min(smoothstep(0.5 - fw.x * 1.2, 0.5, f.x) + smoothstep(0.5 - fw.y * 1.2, 0.5, f.y), 1.0);
      col = mix(col, col * 0.55, (1.0 - line) * uGrid);
    }

    // país bajo el mouse: relleno suave (los contornos son líneas gruesas aparte)
    if (uHoverAmt > 0.001 && lonD >= uHoverBox.x && lonD <= uHoverBox.z && latD >= uHoverBox.y && latD <= uHoverBox.w) {
      float h = texture2D(uHoverTex, vec2((lonD - uHoverBox.x) / (uHoverBox.z - uHoverBox.x), (latD - uHoverBox.y) / (uHoverBox.w - uHoverBox.y))).r;
      col = mix(col, uHoverColor, h * land * uHoverFill * uHoverAmt * (1.0 - 0.7 * layerOn));
    }

    // celda bajo el mouse (solo con la cuadrícula visible)
    vec2 p = vec2(lonD, latD);
    float inH;
    if (uHoverCell.x < 90.5 && uGrid > 0.01) {
      float e = boxEdge(p, uHoverCell, fwDeg, inH);
      col = mix(col, uHoverColor, max(e * 0.85, inH * 0.1) * min(1.0, uGrid * 1.6));
    }
    // celda seleccionada: borde que late y relleno
    float inS;
    if (uSel.x < 90.5) {
      float e = boxEdge(p, uSel, fwDeg * 1.2, inS);
      float pulse = 0.75 + 0.25 * sin(uTime * 4.0);
      col = mix(col, uSelColor, max(e * pulse, inS * 0.2));
    }

    // luz: facetas con relieve (sombreado plano) y terminador suave con el ciclo día/noche
    vec3 fn = normalize(cross(dFdx(vBump), dFdy(vBump)));
    if (dot(fn, n) < 0.0) fn = -fn;
    // relieve fino al acercarse (gradiente de la capa de relieve)
    if (uFine > 0.01) {
      vec2 tx = vec2(1.0 / 720.0, 1.0 / 360.0);
      float rx = texture2D(uData, uv + vec2(tx.x, 0.0)).r - texture2D(uData, uv - vec2(tx.x, 0.0)).r;
      float ry = texture2D(uData, uv + vec2(0.0, tx.y)).r - texture2D(uData, uv - vec2(0.0, tx.y)).r;
      vec3 east = normalize(vec3(-sin(lon), 0.0, -cos(lon)));
      vec3 north = cross(n, east);
      fn = normalize(fn - (east * rx + north * ry) * 1.6 * uFine * land);
    }
    vec3 L = normalize(uSunDir);
    float ndl = dot(n, L);
    // con una capa activa el relieve se suaviza (la rampa de color debe leerse sin manchas de sombreado)
    float diff = mix(max(dot(fn, L), 0.0), max(ndl, 0.0) * 0.9 + 0.1, 0.3 + layerOn * 0.45);
    float day = mix(1.0, smoothstep(-0.1, 0.16, ndl), uNight);
    vec3 lit = col * mix(uNightAmbient, uAmbient + uSun * diff, day);

    // reflejo especular del sol en el mar (con oleaje sutil) — supera 1 en el centro: lo toma el bloom
    vec3 V = normalize(cameraPosition - vWorld);
    vec3 wq = vWorld * 70.0;
    vec3 wn = normalize(n + 0.05 * uFine * (vec3(vnoise(wq + uTime * 0.3), vnoise(wq + 7.1 - uTime * 0.25), vnoise(wq + 3.7)) - 0.5));
    float spec = pow(max(dot(wn, normalize(L + V)), 0.0), uGloss) * uSpec * (1.0 - land) * day * (1.0 - 0.8 * layerOn) * mix(0.2, 1.0, uNight) * uRimK * smoothstep(0.08, 0.35, dot(n, V));
    lit += vec3(1.0, 0.95, 0.85) * spec;

    // luces de ciudades en el lado nocturno
    if (uNight > 0.5) {
      float night = 1.0 - smoothstep(-0.18, 0.02, ndl);
      // núcleos de ciudad: ruido suave a dos escalas (sin grano de píxel)
      float core = smoothstep(0.5, 0.8, vnoise(n * 180.0)) * 0.7 + smoothstep(0.62, 0.9, vnoise(n * 520.0)) * 0.6;
      lit += uCity * uCityI * smoothstep(0.08, 0.6, data.b) * core * night * land * (1.0 - 0.8 * layerOn);
    }

    // borde de atmósfera sobre el globo (dispersión simple)
    float fres = pow(1.0 - max(dot(n, V), 0.0), 3.0);
    vec3 atmo = mix(uAtmo, mix(uSunset, uAtmo, smoothstep(-0.1, 0.45, ndl)), uNight);
    lit += atmo * fres * uRim * uRimK * mix(1.0, smoothstep(-0.35, 0.15, ndl), uNight);

    gl_FragColor = vec4(lit, 1.0);
    #include <colorspace_fragment>
  }
`;

export interface PickResult { lat: number; lon: number }

const col = (c: string) => new THREE.Color(c);

/** Globo 3D interactivo. Solo dibuja: no conoce reglas del juego. */
export class Globe {
  private renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly quality: GlobeQuality;
  private controls: OrbitControls;
  private material: THREE.ShaderMaterial;
  private globe: THREE.Mesh;
  private borders: THREE.LineSegments;
  private atmosphere: THREE.Mesh;
  private clouds: THREE.Mesh | null = null;
  private stars: THREE.Points;
  private background: THREE.Mesh;
  private post: GlobePost;
  private layerCache = new Map<string, THREE.DataTexture>();
  private raf = 0;
  private flight: { from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number } | null = null;
  private down: { x: number; y: number } | null = null;
  private resizeObs: ResizeObserver;
  private time = 0;
  autoRotate = false;
  /** Resaltar país y celda bajo el mouse (solo en la partida). */
  hoverEnabled = true;
  onPick: (p: PickResult) => void = () => {};
  /** Antes de elegir una celda: si devuelve true el clic lo consumió otro objeto (p. ej. un sitio). */
  onPickScreen: (x: number, y: number) => boolean = () => false;
  /** Llamadas por cuadro (animación de objetos sobre el globo). */
  readonly frameHooks = new Set<(dt: number, camera: THREE.PerspectiveCamera) => void>();
  onZoom: (distance: number) => void = () => {};
  /** País bajo el mouse (código ISO3 o null). */
  onHoverCountry: (code: string | null) => void = () => {};
  /** Dirección del sol (unidad, espacio del mundo): la usan las luces de las plantas. */
  readonly sunDir = new THREE.Vector3(0.6, 0.5, 1).normalize();
  /** 0 = noche, 1 = día en el punto que mira la cámara (para atenuar las luces de los modelos). */
  dayAtView = 1;

  constructor(private canvas: HTMLCanvasElement, private world: World) {
    const g = theme.globe;
    const q = globeQuality();
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: q.antialias, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.info.autoReset = false;
    this.quality = { ...q, texSize: Math.min(q.texSize, this.renderer.capabilities.maxTextureSize) };
    // luces de plantas en HDR solo si hay bloom (si no, se saturarían)
    setGlowBoost(this.quality.bloom ? 2.4 : 1);

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.005, 120);
    this.camera.position.set(0, 0, 3.2);

    this.material = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: {
        uLand: { value: buildLandColorTexture(world.grid) },
        uData: { value: buildTerrainDataTexture(world.grid) },
        uCoast: { value: buildCoastSdf(world.shapes, this.quality.texSize) },
        uLayerA: { value: null }, uLayerB: { value: null },
        uModeA: { value: 0 }, uModeB: { value: 0 }, uOpA: { value: g.layerOpacity }, uOpB: { value: g.layerOpacity }, uLayerMix: { value: 1 },
        uGrid: { value: 0 },
        uCells: { value: world.grid.width },
        uSel: { value: new THREE.Vector4(999, 0, 0, 0) },
        uSelColor: { value: col(g.selection) },
        uHoverCell: { value: new THREE.Vector4(999, 0, 0, 0) },
        uHoverTex: { value: null },
        uHoverBox: { value: new THREE.Vector4(0, 0, 0, 0) },
        uHoverAmt: { value: 0 },
        uHoverColor: { value: col(g.hover) },
        uHoverFill: { value: g.hoverFill },
        uSunDir: { value: this.sunDir },
        uAmbient: { value: g.ambient }, uSun: { value: g.sun },
        uNight: { value: 0 }, uNightAmbient: { value: g.nightAmbient },
        uDeep: { value: col(g.oceanDeep) }, uShallow: { value: col(g.oceanShallow) }, uShelf: { value: col(g.oceanShelf) }, uFoam: { value: col(g.foam) },
        uAtmo: { value: col(g.atmosphere) }, uSunset: { value: col(g.atmosphereSunset) }, uCity: { value: col(g.cityLights) },
        uSpec: { value: g.oceanSpecular }, uGloss: { value: g.oceanGloss }, uCityI: { value: g.cityLightsIntensity }, uRim: { value: g.atmosphereRim },
        uJitter: { value: g.facetJitter }, uRelief: { value: g.relief }, uTime: { value: 0 }, uFine: { value: 0 }, uRimK: { value: 1 },
      },
    });
    this.globe = new THREE.Mesh(new THREE.IcosahedronGeometry(1, theme.globeDetail), this.material);
    this.background = buildBackground();
    this.stars = buildStars();
    this.borders = this.buildBorders();
    this.atmosphere = buildAtmosphere();
    this.scene.add(this.background, this.stars, this.globe, this.borders, this.atmosphere);
    if (this.quality.clouds) { this.clouds = buildClouds(); this.scene.add(this.clouds); }
    if (this.quality.dayNight) this.setDayNight(true);
    this.post = new GlobePost(this.renderer, this.scene, this.camera, this.quality);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 1.08;
    this.controls.maxDistance = 6;
    this.controls.zoomSpeed = 0.8;
    this.controls.addEventListener('start', () => { this.flight = null; this.lastInput = performance.now(); });
    this.controls.addEventListener('change', () => (this.lastInput = performance.now()));

    canvas.addEventListener('pointerdown', this.handleDown);
    canvas.addEventListener('pointerup', this.handleUp);
    canvas.addEventListener('pointermove', this.handleMove);
    canvas.addEventListener('pointerleave', this.handleLeave);
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas);
    this.resize();
    this.loop();
  }

  private buildBorders(): THREE.LineSegments {
    const pts: number[] = [];
    for (const s of this.world.shapes) countrySegments(s, 1.0008, pts);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: theme.globe.border, transparent: true, opacity: theme.globe.borderOpacity, depthWrite: false }));
  }

  // ------------------------------------------------------------------ día y noche
  private dayNight = false;
  private timeOfDay: number | null = null;
  /** Ciclo día/noche (sol real con la fecha; noche con luces de ciudades). Sin él, el sol sigue a la cámara. */
  setDayNight(on: boolean) {
    this.dayNight = on;
    const v = on ? 1 : 0;
    this.material.uniforms.uNight.value = v;
    (this.atmosphere.material as THREE.ShaderMaterial).uniforms.uNight.value = v;
    if (this.clouds) (this.clouds.material as THREE.ShaderMaterial).uniforms.uNight.value = v;
  }
  /** Fija la hora (0–1, 0 = medianoche en lon 0) o null para que avance sola (una vuelta cada 4 min). Activa el ciclo. */
  setTimeOfDay(t: number | null) {
    this.timeOfDay = t;
    if (t !== null && !this.dayNight) this.setDayNight(true);
  }
  get isDayNight() { return this.dayNight; }
  /** Día del año (para la declinación del sol). */
  dayOfYear = 80;

  private updateSun() {
    if (!this.dayNight) {
      // el sol sigue a la cámara (siempre se ve la cara iluminada) con un leve desfase
      this.sunDir.copy(this.camera.position).normalize().add(new THREE.Vector3(0.35, 0.45, 0)).normalize();
      this.dayAtView = 1;
      return;
    }
    const t = this.timeOfDay ?? ((this.time / 240) % 1);
    const decl = -23.44 * Math.cos((2 * Math.PI * (this.dayOfYear + 10)) / 365);
    // lon del punto subsolar: mediodía en lon 0 cuando t = 0,5
    lonLatToVec3((0.5 - t) * 360, decl, 1, this.sunDir).normalize();
    const view = this.camera.position.clone().normalize();
    this.dayAtView = THREE.MathUtils.smoothstep(view.dot(this.sunDir), -0.15, 0.2);
  }

  // ------------------------------------------------------------------ mouse
  private hoverPx: { x: number; y: number } | null = null;
  private hoverDirty = false;
  private hoverCode: string | null = null;
  private hoverLines: LineSegments2 | null = null;
  private hoverTexCache = new Map<string, { tex: THREE.CanvasTexture; box: [number, number, number, number] }>();

  private handleDown = (e: PointerEvent) => { this.down = { x: e.clientX, y: e.clientY }; };
  private handleUp = (e: PointerEvent) => {
    if (!this.down || Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 5) return;
    this.down = null;
    const r = this.canvas.getBoundingClientRect();
    if (this.onPickScreen(e.clientX - r.left, e.clientY - r.top)) return;
    const hit = this.rayToSphere(e.clientX - r.left, e.clientY - r.top);
    if (hit) this.onPick(vec3ToLonLat(hit));
  };
  private handleMove = (e: PointerEvent) => {
    if (e.buttons) return;
    const r = this.canvas.getBoundingClientRect();
    this.hoverPx = { x: e.clientX - r.left, y: e.clientY - r.top };
    this.hoverDirty = true;
  };
  private handleLeave = () => { this.hoverPx = null; this.hoverDirty = true; };

  private rayToSphere(x: number, y: number): THREE.Vector3 | null {
    const ndc = new THREE.Vector2((x / this.canvas.clientWidth) * 2 - 1, -(y / this.canvas.clientHeight) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    return ray.ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(), 1), new THREE.Vector3());
  }

  private updateHover(dt: number) {
    const u = this.material.uniforms;
    if (this.hoverDirty || (!this.hoverEnabled && this.hoverCode)) {
      this.hoverDirty = false;
      const hit = this.hoverEnabled && this.hoverPx ? this.rayToSphere(this.hoverPx.x, this.hoverPx.y) : null;
      let code: string | null = null;
      const hc = u.uHoverCell.value as THREE.Vector4;
      if (hit) {
        const { lat, lon } = vec3ToLonLat(hit);
        const c = this.world.grid.cell(lat, lon);
        const res = this.world.grid.res;
        hc.set(c.lat + res / 2, c.lat - res / 2, c.lon - res / 2, c.lon + res / 2);
        code = c.country?.code ?? null;
      } else hc.set(999, 0, 0, 0);
      if (code !== this.hoverCode) this.setHoverCountry(code);
    }
    // aparición/desaparición suave del país resaltado
    const target = this.hoverCode ? 1 : 0;
    u.uHoverAmt.value = THREE.MathUtils.damp(u.uHoverAmt.value, target, 12, dt);
    if (this.hoverLines) this.hoverLines.material.opacity = 0.85 * u.uHoverAmt.value;
  }

  private setHoverCountry(code: string | null) {
    this.hoverCode = code;
    this.onHoverCountry(code);
    if (this.hoverLines) { disposeFatLines(this.hoverLines); this.hoverLines = null; }
    if (!code) return;
    const shape = this.world.shapes.find((s) => s.code === code);
    if (!shape) return;
    let t = this.hoverTexCache.get(code);
    if (!t) {
      t = buildCountryTexture(shape);
      this.hoverTexCache.set(code, t);
      if (this.hoverTexCache.size > 24) {
        const first = this.hoverTexCache.keys().next().value as string;
        this.hoverTexCache.get(first)?.tex.dispose();
        this.hoverTexCache.delete(first);
      }
    }
    const u = this.material.uniforms;
    u.uHoverTex.value = t.tex;
    (u.uHoverBox.value as THREE.Vector4).set(...t.box);
    this.hoverLines = fatLines(countrySegments(shape, 1.0016), { color: theme.globe.hover, width: 1.6, opacity: 0 });
    this.scene.add(this.hoverLines);
  }

  private resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.post.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const pr = this.renderer.getPixelRatio();
    setFatLineResolution(w * pr, h * pr);
    (this.background.material as THREE.ShaderMaterial).uniforms.uAspect.value = w / h;
    (this.stars.material as THREE.ShaderMaterial).uniforms.uPixel.value = pr;
  }

  private lastDist = -1;
  private lastFrame = performance.now();
  private lastInput = 0;
  /**
   * Con una ventana grande abierta el globo casi no se ve: se dibuja como mucho cada `throttleMs`
   * (salvo durante un vuelo de cámara o mientras el jugador lo mueve). Ahorra CPU/batería.
   */
  throttleMs = 0;
  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    if (this.throttleMs > 0 && !this.flight && now - this.lastInput > 800 && now - this.lastFrame < this.throttleMs) return;
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.time += dt;
    const dist = this.camera.position.length();
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / f.dur);
      const k = f.t < 0.5 ? 2 * f.t * f.t : 1 - (-2 * f.t + 2) ** 2 / 2;
      const dir = f.from.clone().normalize().lerp(f.to.clone().normalize(), k).normalize();
      const len = THREE.MathUtils.lerp(f.from.length(), f.to.length(), k) + Math.sin(Math.PI * k) * 0.35 * f.from.angleTo(f.to);
      this.camera.position.copy(dir.multiplyScalar(len));
      if (f.t >= 1) this.flight = null;
    } else if (this.autoRotate) {
      this.camera.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.07 * dt);
    }
    // girar más lento cerca de la superficie
    this.controls.rotateSpeed = Math.max(0.05, Math.min(1, (dist - 1) * 0.7));
    this.controls.update();
    const u = this.material.uniforms;
    const grid = THREE.MathUtils.clamp((1.75 - dist) / 0.45, 0, 1);
    u.uGrid.value = grid * 0.7;
    u.uFine.value = THREE.MathUtils.clamp((1.6 - dist) / 0.4, 0, 1);
    u.uTime.value = this.time;
    // de cerca el borde de atmósfera lavaría el mapa: se atenúa
    u.uRimK.value = THREE.MathUtils.smoothstep(dist, 1.2, 2.0);
    // transición entre capas
    if (u.uLayerMix.value < 1) u.uLayerMix.value = Math.min(1, u.uLayerMix.value + dt / Math.max(0.01, theme.globe.layerFade));
    // los bordes se atenúan de lejos (menos ruido visual) y se marcan de cerca
    (this.borders.material as THREE.LineBasicMaterial).opacity = theme.globe.borderOpacity * THREE.MathUtils.clamp(1.25 - (dist - 1.2) * 0.25, 0.55, 1.1);
    if (Math.abs(dist - this.lastDist) > 0.002) { this.lastDist = dist; this.onZoom(dist); }
    this.updateSun();
    (this.atmosphere.material as THREE.ShaderMaterial).uniforms.uSunDir.value.copy(this.sunDir);
    (this.stars.material as THREE.ShaderMaterial).uniforms.uTime.value = this.time;
    if (this.clouds) {
      const cu = (this.clouds.material as THREE.ShaderMaterial).uniforms;
      cu.uTime.value = this.time;
      cu.uSunDir.value.copy(this.sunDir);
      this.clouds.rotation.y += theme.globe.cloudSpeed * dt;
      // nubes solo de lejos (no tapan los sitios) y más tenues con una capa de recursos
      const layerOn = u.uModeB.value > 0.5 ? 0 : 1;
      cu.uOpacity.value = theme.globe.cloudOpacity * THREE.MathUtils.smoothstep(dist, 1.75, 2.5) * layerOn;
      this.clouds.visible = cu.uOpacity.value > 0.005;
    }
    this.updateHover(dt);
    for (const h of this.frameHooks) h(dt, this.camera);
    const t0 = performance.now();
    this.renderer.info.reset();
    this.post.render(dt);
    this.stats.cpuMs = this.stats.cpuMs * 0.9 + (performance.now() - t0) * 0.1;
    this.stats.frameMs = this.stats.frameMs * 0.95 + dt * 1000 * 0.05;
    this.stats.calls = this.renderer.info.render.calls;
    this.stats.triangles = this.renderer.info.render.triangles;
  };

  /** Métricas del último cuadro (draw calls, triángulos, ms de CPU en render, ms por cuadro suavizado). */
  readonly stats = { calls: 0, triangles: 0, cpuMs: 0, frameMs: 16 };

  /** Tamaño en unidades del mundo que ocupa `px` píxeles de pantalla a la distancia `dist` de la cámara. */
  pixelsToWorld(px: number, dist: number): number {
    const h = Math.max(1, this.canvas.clientHeight);
    return (px * 2 * dist * Math.tan((this.camera.fov * Math.PI) / 360)) / h;
  }

  /** Proyecta un punto 3D a píxeles del lienzo; null si está detrás del globo. */
  toScreen(p: THREE.Vector3): { x: number; y: number } | null {
    const cam = this.camera.position;
    // oculto si la normal del punto mira en sentido contrario a la cámara
    if (p.clone().normalize().dot(cam.clone().sub(p).normalize()) < 0.02) return null;
    const v = p.clone().project(this.camera);
    return { x: ((v.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - v.y) / 2) * this.canvas.clientHeight };
  }

  /** Cambia la capa con un fundido (la anterior se desvanece mientras aparece la nueva). */
  setLayer(layer: LayerDef | null, opacity = theme.globe.layerOpacity) {
    const u = this.material.uniforms;
    const id = layer?.id ?? null;
    if (id === this.layerId) { u.uOpB.value = opacity; return; }
    this.layerId = id;
    // la capa actual pasa a ser la de salida
    u.uLayerA.value = u.uLayerB.value; u.uModeA.value = u.uModeB.value; u.uOpA.value = u.uOpB.value;
    if (!layer) { u.uModeB.value = 0; u.uLayerB.value = null; }
    else {
      let tex = this.layerCache.get(layer.id);
      if (!tex) { tex = buildLayerTexture(this.world.grid, layer); this.layerCache.set(layer.id, tex); }
      u.uLayerB.value = tex;
      u.uModeB.value = layer.aplica === 'tierra' ? 1 : 2;
      u.uOpB.value = opacity;
    }
    u.uLayerMix.value = 0;
  }
  private layerId: string | null = null;

  setSelection(cell: { lat: number; lon: number } | null) {
    const res = this.world.grid.res;
    const v = this.material.uniforms.uSel.value as THREE.Vector4;
    if (!cell) v.set(999, 0, 0, 0);
    else v.set(cell.lat + res / 2, cell.lat - res / 2, cell.lon - res / 2, cell.lon + res / 2);
  }

  /** Vuela la cámara hasta un punto. `distance` es la distancia al centro (1 = superficie). */
  flyTo(lat: number, lon: number, distance = this.camera.position.length(), seconds = 1.4) {
    const to = lonLatToVec3(lon, lat, Math.max(this.controls.minDistance, distance));
    this.flight = { from: this.camera.position.clone(), to, t: 0, dur: seconds };
  }

  jumpTo(lat: number, lon: number, distance: number) {
    this.camera.position.copy(lonLatToVec3(lon, lat, distance));
    this.flight = null;
  }

  zoomBy(factor: number) {
    const d = THREE.MathUtils.clamp(this.camera.position.length() * factor, this.controls.minDistance, this.controls.maxDistance);
    const { lat, lon } = vec3ToLonLat(this.camera.position);
    this.flyTo(lat, lon, d, 0.35);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    this.canvas.removeEventListener('pointerdown', this.handleDown);
    this.canvas.removeEventListener('pointerup', this.handleUp);
    this.canvas.removeEventListener('pointermove', this.handleMove);
    this.canvas.removeEventListener('pointerleave', this.handleLeave);
    if (this.hoverLines) disposeFatLines(this.hoverLines);
    for (const t of this.hoverTexCache.values()) t.tex.dispose();
    this.controls.dispose();
    this.post.dispose();
    this.renderer.dispose();
  }
}
