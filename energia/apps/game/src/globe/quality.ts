/**
 * Nivel de efectos del globo derivado de la calidad gráfica existente (ajustes: texturas y antialias).
 * - alta  (8192 px + antialias): MSAA, bloom sutil para luces, nubes, costa con campo de distancia de 8192 px.
 * - media (8192 px sin antialias): FXAA, nubes, costa de 8192 px.
 * - baja  (4096 px): sin post-proceso ni nubes, costa de 4096 px (la prueba de humo usa `?tex=4096&aa=0`).
 * `?fx=0|1|2` fuerza baja/media/alta; `?noche=1` activa el ciclo día/noche (hasta que la UI tenga el ajuste).
 */
import { graphicsQuality } from '../ui/settings';

export type FxTier = 'baja' | 'media' | 'alta';

export interface GlobeQuality {
  tier: FxTier;
  /** Resolución del campo de distancia de la costa. */
  texSize: number;
  antialias: boolean;
  bloom: boolean;
  fxaa: boolean;
  clouds: boolean;
  dayNight: boolean;
}

export function globeQuality(maxTexture = 16384): GlobeQuality {
  const q = graphicsQuality();
  const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
  const fx = params.get('fx');
  let tier: FxTier = q.texSize >= 8192 ? (q.antialias ? 'alta' : 'media') : 'baja';
  if (fx === '0') tier = 'baja'; else if (fx === '1') tier = 'media'; else if (fx === '2') tier = 'alta';
  return {
    tier,
    texSize: Math.min(q.texSize >= 8192 ? 8192 : 4096, maxTexture),
    antialias: q.antialias,
    bloom: tier === 'alta',
    fxaa: tier === 'media',
    clouds: tier !== 'baja',
    dayNight: params.get('noche') === '1',
  };
}
