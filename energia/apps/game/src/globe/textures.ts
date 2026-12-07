import * as THREE from 'three';
import type { ResourceGrid } from '@voltaje/sim';
import type { LayerDef } from '@voltaje/data';
import type { CountryShape } from '../world/loadWorld';
import { theme } from '../theme/theme';

const hex = (c: string) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const mix = (a: number[], b: number[], t: number) => a.map((x, i) => x + (b[i] - x) * t);

function countryPath(shapes: CountryShape[], w: number, h: number): Path2D {
  const path = new Path2D();
  for (const s of shapes) for (const poly of s.polys) for (const ring of poly) {
    for (let i = 0; i < ring.length; i += 2) {
      const x = ((ring[i] + 180) / 360) * w, y = ((90 - ring[i + 1]) / 180) * h;
      if (i === 0) path.moveTo(x, y); else path.lineTo(x, y);
    }
    path.closePath();
  }
  return path;
}

/** Rellena las celdas sin valor con el promedio de sus vecinas (`passes` veces) y suaviza con una caja 3×3 (`blur` veces). */
function dilateAndBlur(vals: (number[] | null)[], w: number, h: number, passes: number, blur: number): number[][] {
  let cur = vals;
  for (let p = 0; p < passes; p++) {
    const next = cur.slice();
    for (let i = 0; i < w * h; i++) {
      if (cur[i]) continue;
      const r = Math.floor(i / w), c = i % w;
      let acc: number[] | null = null, k = 0;
      for (const j of [r > 0 ? i - w : -1, r < h - 1 ? i + w : -1, r * w + ((c + 1) % w), r * w + ((c - 1 + w) % w)]) {
        const v = j >= 0 ? cur[j] : null;
        if (!v) continue;
        acc = acc ? acc.map((x, q) => x + v[q]) : v.slice();
        k++;
      }
      if (acc) next[i] = acc.map((x) => x / k);
    }
    cur = next;
  }
  const dim = cur.find((v) => v)?.length ?? 4;
  let out = cur.map((v) => v ?? new Array<number>(dim).fill(0));
  for (let p = 0; p < blur; p++) {
    const next: number[][] = new Array(w * h);
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
      const acc = new Array<number>(dim).fill(0);
      let k = 0;
      for (let dr = -1; dr <= 1; dr++) {
        const rr = r + dr;
        if (rr < 0 || rr >= h) continue;
        for (let dc = -1; dc <= 1; dc++) { const v = out[rr * w + ((c + dc + w) % w)]; for (let q = 0; q < dim; q++) acc[q] += v[q]; k++; }
      }
      next[r * w + c] = acc.map((x) => x / k);
    }
    out = next;
  }
  return out;
}

/** DataTexture RGBA de la grilla (fila 0 de la grilla = norte; la textura empieza en el sur). */
function gridTexture(w: number, h: number, px: number[][], srgb: boolean): THREE.DataTexture {
  const data = new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const v = px[r * w + c], o = ((h - 1 - r) * w + c) * 4;
    for (let q = 0; q < 4; q++) data[o + q] = Math.max(0, Math.min(255, Math.round(v[q] ?? 255)));
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

const isLand = (grid: ResourceGrid, i: number) => grid.countryIdAt(i) !== 0 || grid.valueAt('dist_costa_km', i) <= 0;

/**
 * Color de la tierra por bioma (lluvia, temperatura, relieve) a la resolución de la grilla, extendido hacia el mar
 * para que el recorte por la costa (campo de distancia) nunca muestre un hueco.
 */
export function buildLandColorTexture(grid: ResourceGrid): THREE.DataTexture {
  const g = theme.globe;
  const C = { ice: hex(g.ice), desert: hex(g.desert), steppe: hex(g.steppe), grass: hex(g.grass), forest: hex(g.forest), rain: hex(g.rainforest), mtn: hex(g.mountain), snow: hex(g.snow) };
  const w = grid.width, h = grid.height;
  const vals: (number[] | null)[] = new Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (!isLand(grid, i)) { vals[i] = null; continue; }
    const t = grid.valueAt('temperatura', i), p = grid.valueAt('lluvia', i), rel = grid.valueAt('relieve', i);
    let col: number[];
    if (t < -8) col = C.ice;
    else if (p < 200) col = C.desert;
    else if (p < 450) col = mix(C.desert, C.steppe, (p - 200) / 250);
    else if (p < 800) col = mix(C.steppe, C.grass, (p - 450) / 350);
    else if (p < 1600) col = mix(C.grass, C.forest, (p - 800) / 800);
    else col = mix(C.forest, C.rain, Math.min(1, (p - 1600) / 900));
    if (t < 0 && t >= -8) col = mix(col, C.ice, (-t) / 10);
    col = mix(col, C.mtn, Math.min(0.55, rel * 0.6));
    // cumbres nevadas: relieve alto y frío
    if (rel > 0.5 && t < 10) col = mix(col, C.snow, Math.min(0.75, (rel - 0.5) * 2.5 * (1 - Math.max(0, t) / 10)));
    vals[i] = [...col, 255];
  }
  return gridTexture(w, h, dilateAndBlur(vals, w, h, 6, 1), true);
}

/**
 * Datos del terreno a la resolución de la grilla: R = relieve (0–1, 0 en el mar), G = profundidad aproximada del
 * mar (0 costa – 1 abierto), B = densidad de luces nocturnas (heurística de habitabilidad agrupada), A = 255.
 */
export function buildTerrainDataTexture(grid: ResourceGrid): THREE.DataTexture {
  const w = grid.width, h = grid.height;
  const vals: number[][] = new Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const land = isLand(grid, i);
    const rel = land ? grid.valueAt('relieve', i) : 0;
    const depth = land ? 0 : Math.min(1, Math.sqrt(grid.valueAt('dist_costa_km', i) / 700));
    let lights = 0;
    if (land && grid.countryIdAt(i) !== 0) {
      const t = grid.valueAt('temperatura', i), p = grid.valueAt('lluvia', i);
      // habitable: templado, ni desierto extremo ni selva cerrada, relieve bajo
      const temp = Math.max(0, 1 - Math.abs(t - 18) / 15);
      const rain = p < 150 ? 0.2 : p > 3000 ? 0.4 : 1;
      lights = temp * rain * (1 - Math.min(1, rel * 1.3));
      // agrupado en «ciudades»: ruido de valor determinista por celda
      const r = Math.floor(i / w), c = i % w;
      const hsh = Math.sin(r * 127.1 + c * 311.7) * 43758.5453;
      const n = hsh - Math.floor(hsh);
      lights *= n > 0.8 ? 1 : n > 0.55 ? 0.3 : 0.04;
    }
    vals[i] = [rel * 255, depth * 255, lights * 255, 255];
  }
  return gridTexture(w, h, dilateAndBlur(vals, w, h, 0, 1), false);
}

/**
 * Campo de distancia con signo de la costa (8 bits: 0,5 = costa, > 0,5 tierra), rasterizado desde los polígonos.
 * Con un umbral en el shader la costa queda nítida a cualquier zoom (sin el píxel de una máscara) y permite dibujar
 * la franja de playa y espuma. `R` = píxeles de distancia codificados a cada lado.
 */
export function buildCoastSdf(shapes: CountryShape[], width = 4096, R = 8): THREE.DataTexture {
  const W = width, H = width / 2;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#fff';
  ctx.fill(countryPath(shapes, W, H), 'nonzero');
  const img = ctx.getImageData(0, 0, W, H).data;
  canvas.width = canvas.height = 1; // libera la memoria del lienzo
  const n = W * H;
  // distancia al borde dentro (inD) y fuera (outD) en unidades de 1/6 px; chaflán 6/8 en dos pasadas
  const BIG = 0x7fff, lim = (R + 2) * 6;
  const inD = new Int16Array(n), outD = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const f = img[i * 4] / 255;
    if (f >= 1) { inD[i] = BIG; outD[i] = 0; }
    else if (f <= 0) { inD[i] = 0; outD[i] = BIG; }
    else if (f >= 0.5) { inD[i] = Math.round((f - 0.5) * 6); outD[i] = 0; }
    else { inD[i] = 0; outD[i] = Math.round((0.5 - f) * 6); }
  }
  const pass = (d: Int16Array) => {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let v = d[i];
      if (v === 0) continue;
      v = Math.min(v, d[x > 0 ? i - 1 : i + W - 1] + 6);
      if (y > 0) {
        const u = i - W;
        v = Math.min(v, d[u] + 6, d[x > 0 ? u - 1 : u + W - 1] + 8, d[x < W - 1 ? u + 1 : u - W + 1] + 8);
      }
      d[i] = Math.min(v, lim);
    }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      let v = d[i];
      if (v === 0) continue;
      v = Math.min(v, d[x < W - 1 ? i + 1 : i - W + 1] + 6);
      if (y < H - 1) {
        const u = i + W;
        v = Math.min(v, d[u] + 6, d[x < W - 1 ? u + 1 : u - W + 1] + 8, d[x > 0 ? u - 1 : u + W - 1] + 8);
      }
      d[i] = v;
    }
  };
  pass(inD); pass(outD);
  const data = new Uint8Array(n);
  for (let y = 0; y < H; y++) {
    const row = (H - 1 - y) * W; // textura: fila 0 = sur
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const sd = (inD[i] - outD[i]) / 6;
      data[row + x] = Math.max(0, Math.min(255, Math.round(127.5 + (sd / R) * 127.5)));
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Recorte de un país en su recuadro lon/lat (para resaltarlo al pasar el mouse). `box` = lon0, lat0, lon1, lat1. */
export function buildCountryTexture(shape: CountryShape, maxPx = 512): { tex: THREE.CanvasTexture; box: [number, number, number, number] } {
  let lon0 = 180, lon1 = -180, lat0 = 90, lat1 = -90;
  for (const poly of shape.polys) for (const ring of poly) for (let i = 0; i < ring.length; i += 2) {
    lon0 = Math.min(lon0, ring[i]); lon1 = Math.max(lon1, ring[i]); lat0 = Math.min(lat0, ring[i + 1]); lat1 = Math.max(lat1, ring[i + 1]);
  }
  lon0 -= 0.5; lon1 += 0.5; lat0 -= 0.5; lat1 += 0.5;
  const aspect = (lon1 - lon0) / Math.max(0.01, lat1 - lat0);
  const w = Math.max(16, Math.round(aspect >= 1 ? maxPx : maxPx * aspect)), h = Math.max(16, Math.round(aspect >= 1 ? maxPx / aspect : maxPx));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  const path = new Path2D();
  for (const poly of shape.polys) for (const ring of poly) {
    for (let i = 0; i < ring.length; i += 2) {
      const x = ((ring[i] - lon0) / (lon1 - lon0)) * w, y = ((lat1 - ring[i + 1]) / (lat1 - lat0)) * h;
      if (i === 0) path.moveTo(x, y); else path.lineTo(x, y);
    }
    path.closePath();
  }
  g.fill(path, 'nonzero');
  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return { tex, box: [lon0, lat0, lon1, lat1] };
}

/** Textura de una capa de recurso con su rampa de color. Las celdas no aplicables se rellenan con vecinas. */
export function buildLayerTexture(grid: ResourceGrid, layer: LayerDef): THREE.DataTexture {
  const w = grid.width, h = grid.height, n = w * h;
  const ramp = layer.rampa.map(hex);
  const [lo, hi] = layer.rango;
  const value = new Float32Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    const land = grid.countryIdAt(i) !== 0;
    if ((layer.aplica === 'tierra') !== land) continue;
    if (layer.aplica === 'tierra' && grid.valueAt('temperatura', i) <= -29 && layer.id !== 'temperatura') continue; // Antártida
    value[i] = grid.valueAt(layer.id, i);
  }
  // dilatación: 3 pasadas
  for (let pass = 0; pass < 3; pass++) {
    const copy = value.slice();
    for (let i = 0; i < n; i++) {
      if (!Number.isNaN(copy[i])) continue;
      const r = Math.floor(i / w), c = i % w;
      let s = 0, k = 0;
      for (const j of [r > 0 ? i - w : -1, r < h - 1 ? i + w : -1, r * w + ((c + 1) % w), r * w + ((c - 1 + w) % w)]) {
        if (j >= 0 && !Number.isNaN(copy[j])) { s += copy[j]; k++; }
      }
      if (k) value[i] = s / k;
    }
  }
  const data = new Uint8Array(n * 4);
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const i = r * w + c;
      const o = ((h - 1 - r) * w + c) * 4; // DataTexture: fila 0 = sur
      const v = value[i];
      if (Number.isNaN(v)) continue;
      const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo))) * (ramp.length - 1);
      const k = Math.min(ramp.length - 2, Math.floor(t));
      const col = mix(ramp[k], ramp[k + 1], t - k);
      data[o] = col[0]; data[o + 1] = col[1]; data[o + 2] = col[2]; data[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Color de la rampa para un valor (para leyendas y la ficha). */
export function rampCss(layer: LayerDef): string {
  return `linear-gradient(90deg, ${layer.rampa.join(', ')})`;
}
