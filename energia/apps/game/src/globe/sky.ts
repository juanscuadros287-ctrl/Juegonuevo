/**
 * Entorno del globo: fondo del espacio (degradado de pantalla, igual al de theme.css), estrellas con tamaño, color y
 * centelleo, atmósfera con dispersión simple (más ancha y anaranjada en el terminador) y nubes procedurales opcionales.
 * Todo con colores de `theme.globe`.
 */
import * as THREE from 'three';
import { theme } from '../theme/theme';

const col = (c: string) => new THREE.Color(c);

/** Ruido de valor 3D + fbm (compartido por nubes y oleaje). */
export const NOISE_GLSL = /* glsl */ `
  float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float vnoise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
`;

/** Degradado radial del fondo dibujado en pantalla (detrás de todo). */
export function buildBackground(): THREE.Mesh {
  const g = theme.globe;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uCenter: { value: col(g.spaceCenter) }, uEdge: { value: col(g.spaceEdge) }, uAspect: { value: 1 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }`,
    fragmentShader: /* glsl */ `uniform vec3 uCenter; uniform vec3 uEdge; uniform float uAspect; varying vec2 vUv;
      void main(){
        vec2 p = (vUv - vec2(0.5, 0.6)) * vec2(uAspect, 1.0);
        float t = clamp(length(p) / 0.85, 0.0, 1.0);
        gl_FragColor = vec4(mix(uCenter, uEdge, smoothstep(0.0, 1.0, t)), 1.0);
        #include <colorspace_fragment>
      }`,
    depthWrite: false,
    depthTest: false,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  m.frustumCulled = false;
  m.renderOrder = -10;
  return m;
}

/** Estrellas: tamaños y brillos variados, leve tinte cálido/frío, banda más densa (vía láctea) y centelleo. */
export function buildStars(): THREE.Points {
  const n = theme.globe.stars;
  const pos = new Float32Array(n * 3), size = new Float32Array(n), tint = new Float32Array(n), phase = new Float32Array(n);
  // generador determinista (las estrellas no cambian entre partidas)
  let s = 12345;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const band = new THREE.Vector3(0.3, 0.9, 0.3).normalize();
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.set(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1);
    if (v.lengthSq() > 1 || v.lengthSq() < 1e-4) { i--; continue; }
    v.normalize();
    // 40 % se concentran cerca del plano de la «vía láctea»
    if (rnd() < 0.4) v.addScaledVector(band, -v.dot(band) * 0.85).normalize();
    v.multiplyScalar(45 + rnd() * 10);
    pos.set([v.x, v.y, v.z], i * 3);
    const r = rnd();
    size[i] = r > 0.985 ? 3.2 : r > 0.9 ? 2.1 : 1.1 + rnd() * 0.6;
    tint[i] = rnd();
    phase[i] = rnd() * 6.283;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aTint', new THREE.BufferAttribute(tint, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: col(theme.globe.starColor) }, uPixel: { value: 1 } },
    vertexShader: /* glsl */ `attribute float aSize; attribute float aTint; attribute float aPhase; uniform float uTime; uniform float uPixel;
      varying float vA; varying float vTint;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.75 + 0.25 * sin(uTime * (0.6 + aTint * 1.7) + aPhase);
        vA = (aSize > 2.0 ? 1.0 : 0.55 + 0.25 * aTint) * tw;
        vTint = aTint;
        gl_PointSize = aSize * uPixel;
      }`,
    fragmentShader: /* glsl */ `uniform vec3 uColor; varying float vA; varying float vTint;
      void main(){
        vec2 d = gl_PointCoord - 0.5;
        float r = length(d);
        float a = smoothstep(0.5, 0.0, r);
        vec3 c = uColor * mix(vec3(1.0, 0.86, 0.72), vec3(0.8, 0.9, 1.15), vTint);
        gl_FragColor = vec4(c, a * a * vA);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const p = new THREE.Points(geo, mat);
  p.renderOrder = -5;
  p.frustumCulled = false;
  return p;
}

/**
 * Atmósfera: cáscara de radio `R` dibujada por detrás; la intensidad depende de la distancia del rayo al centro
 * (máxima en el limbo del globo) y del sol (azul de día, naranja en el terminador, casi nada de noche).
 */
export function buildAtmosphere(R = 1.075): THREE.Mesh {
  const g = theme.globe;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uDay: { value: col(g.atmosphere) }, uSunset: { value: col(g.atmosphereSunset) }, uSunDir: { value: new THREE.Vector3(0, 0, 1) }, uNight: { value: 0 }, uR: { value: R } },
    vertexShader: /* glsl */ `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `uniform vec3 uDay; uniform vec3 uSunset; uniform vec3 uSunDir; uniform float uNight; uniform float uR; varying vec3 vW;
      void main(){
        vec3 d = normalize(vW - cameraPosition);
        vec3 c = cameraPosition - dot(cameraPosition, d) * d;   // punto del rayo más cercano al centro
        float h = length(c);
        float t = clamp((h - 1.0) / (uR - 1.0), 0.0, 1.0);
        float inten = pow(1.0 - t, 2.4) * step(1.0, h + 0.002);
        float sun = dot(normalize(c), normalize(uSunDir));
        vec3 color = mix(uDay, mix(uSunset, uDay, smoothstep(-0.15, 0.45, sun)), uNight);
        float lit = mix(1.0, smoothstep(-0.45, 0.1, sun), uNight);
        gl_FragColor = vec4(color * inten * lit * 0.9, 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(R, 12), mat);
  m.renderOrder = 1;
  return m;
}

/** Nubes procedurales sobre una esfera facetada (estilo low-poly); se desvanecen al acercarse. */
export function buildClouds(): THREE.Mesh {
  const g = theme.globe;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 0, 1) }, uColor: { value: col(g.cloud) }, uOpacity: { value: g.cloudOpacity },
      uNight: { value: 0 }, uNightAmbient: { value: g.nightAmbient },
    },
    vertexShader: /* glsl */ `varying vec3 vP; varying vec3 vW; void main(){ vP = normalize(position); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `${NOISE_GLSL}
      uniform float uTime; uniform vec3 uSunDir; uniform vec3 uColor; uniform float uOpacity; uniform float uNight; uniform float uNightAmbient;
      varying vec3 vP; varying vec3 vW;
      void main(){
        // menos nubes en los desiertos subtropicales y más en latitudes medias y en el ecuador
        float lat = abs(vP.y);
        float belt = 0.55 + 0.25 * smoothstep(0.25, 0.6, lat) + 0.2 * (1.0 - smoothstep(0.0, 0.18, lat)) - 0.25 * smoothstep(0.85, 1.0, lat);
        vec3 q = vP * 4.5 + vec3(uTime * 0.02, 0.0, uTime * 0.013);
        float f = fbm(q + 0.8 * vec3(fbm(q * 1.9), 0.0, fbm(q * 1.9 + 5.2)));
        float cov = f * belt + 0.16;
        // bordes definidos con dos niveles (más «ilustración» que niebla)
        float a = (smoothstep(0.59, 0.635, cov) * 0.7 + smoothstep(0.67, 0.72, cov) * 0.3) * uOpacity;
        if (a < 0.01) discard;
        vec3 fn = normalize(cross(dFdx(vW), dFdy(vW)));
        if (dot(fn, vP) < 0.0) fn = -fn;
        float diff = max(dot(fn, normalize(uSunDir)), 0.0);
        float day = mix(1.0, smoothstep(-0.15, 0.2, dot(vP, normalize(uSunDir))), uNight);
        vec3 c = min(uColor * mix(uNightAmbient, 0.84 + 0.14 * diff, day), vec3(0.97));
        gl_FragColor = vec4(c, a * mix(0.35, 1.0, day));
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
  });
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1.012, 40), mat);
  m.renderOrder = 2;
  return m;
}
