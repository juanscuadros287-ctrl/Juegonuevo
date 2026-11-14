/**
 * Ajustes del jugador (no son parte de la partida): calidad gráfica, sonido y guía de primeros pasos.
 * Se guardan en localStorage (en la app de Mac también: el WebView de Tauri conserva su almacenamiento).
 * Los parámetros de la URL `?tex=` y `?aa=` (prueba de humo) tienen prioridad sobre la calidad guardada.
 */
export interface Settings {
  /** Resolución de las texturas del globo (se limita a lo que admite la GPU). */
  texSize: 4096 | 8192;
  antialias: boolean;
  sound: boolean;
  /** Volumen 0–1. */
  volume: number;
  /** Mostrar la guía de primeros pasos. */
  tutorial: boolean;
  /** Pasos de la guía ya vistos (se marcan solos al cumplirse). */
  tutorialDone: string[];
}

const KEY = 'voltaje.ajustes';
const DEFAULTS: Settings = { texSize: 8192, antialias: true, sound: true, volume: 0.5, tutorial: true, tutorialDone: [] };

function read(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    const v = JSON.parse(raw) as Partial<Settings>;
    return { ...DEFAULTS, ...v, texSize: v.texSize === 4096 ? 4096 : 8192, volume: Math.max(0, Math.min(1, Number(v.volume ?? DEFAULTS.volume))) };
  } catch {
    return { ...DEFAULTS };
  }
}

let current = read();
const listeners = new Set<() => void>();

export const settings = {
  get: () => current,
  set(patch: Partial<Settings>) {
    current = { ...current, ...patch };
    try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* sin almacenamiento: solo en esta sesión */ }
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) { listeners.add(l); return () => void listeners.delete(l); },
};

/** Calidad gráfica efectiva (la URL manda; si no, los ajustes). */
export function graphicsQuality(): { texSize: number; antialias: boolean } {
  const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
  const tex = Number(params.get('tex')) || current.texSize;
  const aa = params.has('aa') ? params.get('aa') !== '0' : current.antialias;
  return { texSize: tex, antialias: aa };
}
