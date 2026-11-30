# Voltaje

Simulador de una empresa de desarrollo de proyectos de energía sobre un globo 3D: elige sitios con recurso real,
haz estudios, consigue permisos, PPA y financiación, construye y opera plantas de 20 tecnologías en 13 países,
compite con 5 empresas de IA, contrata a tu equipo y expande tus oficinas. Todo en español.

![Resumen de la empresa](docs/capturas/83-empresa-resumen.png)

## Jugar en el navegador
Requisitos: Node.js 22 y npm.

```bash
cd energia
npm install
npm run dev          # abre http://localhost:5173
```

Para una versión optimizada: `npm run build` y luego `npm run preview -w @voltaje/game` (http://localhost:4173).
Funciona mejor en Chrome, Edge o Safari recientes con aceleración gráfica.

Las partidas se guardan en el navegador (IndexedDB) y se pueden exportar e importar como `.json`
(Guardar → «Exportar a archivo…», o «Importar archivo…» en el menú principal).

## Instalar en Mac (Apple Silicon) desde GitHub Actions
Cada push que toca `energia/` corre el flujo **Voltaje** (`.github/workflows/voltaje.yml`): pruebas y un `.dmg`.
1. En GitHub, pestaña **Actions** → flujo **Voltaje** → la ejecución más reciente en verde.
2. Al final de la página, en **Artifacts**, descarga **Voltaje-macOS-AppleSilicon** (un `.zip` con el `.dmg`).
3. Abre el `.dmg` y arrastra **Voltaje** a **Aplicaciones**.
4. La app no está firmada: la primera vez haz **clic derecho → Abrir** sobre Voltaje y confirma **Abrir**
   (si macOS dice que está dañada, en Terminal: `xattr -dr com.apple.quarantine /Applications/Voltaje.app`).

En la app las partidas también se guardan en IndexedDB (dentro del almacenamiento de la app, se conservan entre
sesiones y actualizaciones). Para compilar el `.dmg` en una Mac: `npm run mac` (requiere Rust).

## Primeros pasos
La guía de primeros pasos (se activa en «Nueva partida» o en Ajustes) te lleva por el ciclo completo:
explorar capas → desarrollar un sitio → estudios → permisos → financiación → construcción. Pulsa **H** para la ayuda
con todos los atajos. Lo esencial:

| Tecla | Qué hace |
|---|---|
| Espacio · 1–4 | pausa · velocidades |
| P · F · E | proyectos · finanzas · eventos |
| M · C · I | mercado (licitaciones) · contratos · I+D |
| B · G · U · O | empresa: resumen global · equipo · reputación · oficinas |
| L · W · X · T · R · V | mercado eléctrico · mundo · países · tecnologías · competidores · proveedores |

**Ajustes** (menú principal o Menú → Ajustes): texturas del globo 4096/8192 px, antialias, sonido y volumen, guía.

## Desarrollo
| Comando (desde `energia/`) | Qué hace |
|---|---|
| `npm run typecheck` | TypeScript estricto |
| `npm test` | pruebas del motor y de los datos |
| `npm run balance` | reporte de balance (docs/BALANCE.md) |
| `npm run build && npm run screens` | prueba de humo de la UI y capturas en `docs/capturas/` |

Documentación: `CLAUDE.md` (arquitectura y reglas), `docs/ESPEC.md`, `docs/UI.md`, `docs/MOTOR_FASE*.md`.
