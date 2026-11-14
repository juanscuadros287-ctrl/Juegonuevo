/**
 * Sonido mínimo generado con WebAudio (sin archivos): clic de la interfaz y notificaciones.
 * Desactivable y con volumen en los ajustes. El contexto de audio se crea con la primera interacción
 * (los navegadores no permiten sonar antes).
 */
import { settings } from './settings';

let ac: AudioContext | null = null;
let lastNotify = 0;

function ctx(): AudioContext | null {
  if (!settings.get().sound || settings.get().volume <= 0) return null;
  try {
    if (!ac) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
    }
    if (ac.state === 'suspended') void ac.resume();
    return ac;
  } catch {
    return null;
  }
}

/** Tono corto con envolvente (ataque rápido, caída exponencial). */
function tone(freq: number, start: number, dur: number, gain: number, type: OscillatorType = 'sine', endFreq?: number) {
  const a = ctx();
  if (!a) return;
  const t0 = a.currentTime + start;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
  const v = gain * settings.get().volume;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t0 + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(a.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

export const sound = {
  click() { tone(1400, 0, 0.045, 0.08, 'triangle', 900); },
  notify(kind: 'info' | 'good' | 'warn' | 'bad') {
    // a velocidad alta llegan muchos avisos juntos: como mucho uno cada 0,6 s
    const now = performance.now();
    if (now - lastNotify < 600) return;
    lastNotify = now;
    if (kind === 'good') { tone(660, 0, 0.16, 0.12); tone(990, 0.09, 0.22, 0.1); }
    else if (kind === 'bad') { tone(330, 0, 0.22, 0.14, 'triangle'); tone(247, 0.14, 0.3, 0.12, 'triangle'); }
    else if (kind === 'warn') tone(520, 0, 0.22, 0.11, 'triangle');
    else tone(880, 0, 0.14, 0.07);
  },
  /** Clic de UI en cualquier botón (un solo oyente en el documento). Devuelve la función para quitarlo. */
  install() {
    const on = (e: MouseEvent) => {
      const b = (e.target as HTMLElement | null)?.closest?.('button');
      if (b && !b.disabled) sound.click();
    };
    document.addEventListener('click', on, true);
    return () => document.removeEventListener('click', on, true);
  },
};
