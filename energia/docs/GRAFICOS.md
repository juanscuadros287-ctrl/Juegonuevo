# Gráficos del globo y de las plantas

Mejora visual de diciembre de 2026: misma estética low-poly limpia, más viva y legible. Todo color y parámetro está en `apps/game/src/theme/theme.ts` (`theme.globe` y `theme.models`); nada de colores sueltos en el código.

## Qué cambió

### Globo (`globe/Globe.ts`, `globe/textures.ts`, `globe/sky.ts`)
| Antes | Ahora |
|---|---|
| Mapa base horneado en un lienzo de 8192 px (costa = máscara de píxeles, ≈ 5 km, borrosa de cerca) | **Costa vectorial con campo de distancia (SDF)** de 8192 × 4096 (4096 en calidad baja) generado desde los polígonos (`buildCoastSdf`, chaflán 3-4 sobre la rasterización con antialias). En el shader, umbral + `fwidth`: la costa queda nítida a cualquier zoom. Ya no hay mapa base de 8192 px: el color de la tierra es una textura de la grilla (720 × 360, `buildLandColorTexture`) recortada por el SDF (menos memoria y carga más rápida). |
| Sombreado plano sin relieve | **Relieve en facetas**: la capa `relieve` de la grilla inclina las normales de cada faceta (desplazamiento solo para el sombreado; la geometría sigue en la esfera, así que sitios y marcas no se hunden). De cerca se suma un relieve fino por gradiente y una textura de terreno suave. Variación sutil de brillo por faceta (`facetJitter`). Cumbres nevadas (`snow`). |
| Mar con dos tonos | Profundidad + **plataforma costera** (`oceanShelf`) + **línea de espuma** en la orilla al acercarse (`foam`) + **reflejo especular** del sol con oleaje sutil (`oceanSpecular`, `oceanGloss`). |
| Halo aditivo uniforme | **Atmósfera con dispersión simple**: intensidad según la distancia del rayo al centro (máxima en el limbo), borde sobre el globo, tono atardecer en el terminador con día/noche (`atmosphereSunset`, `atmosphereRim`). Se atenúa al acercarse para no lavar el mapa. |
| — | **Nubes procedurales** (calidad media/alta): fbm 3D en una esfera facetada, bordes definidos en dos niveles, giro lento, menos nubes en los desiertos subtropicales; se ocultan al acercarse (< 1,75) y con una capa de recursos activa. |
| — | **Ciclo día/noche opcional** (`?noche=1` o `__voltaje.setTimeOfDay(h)`): sol real con la declinación del día del año de la partida, terminador suave, **luces de ciudades** (heurística de habitabilidad agrupada: temperatura, lluvia y relieve de la grilla) y las luces de las plantas resaltan de noche (con bloom). Sin él, el sol sigue a la cámara como antes. |
| 1800 puntos iguales | **Estrellas** con tamaño, brillo y tinte variados, banda tipo vía láctea y centelleo; fondo con el mismo degradado que `theme.css` (`spaceCenter`, `spaceEdge`). |

### Interacción
- **País bajo el mouse**: relleno suave (recorte del país en su recuadro lon/lat) + contorno blanco de 1,6 px, con aparición/desaparición suave. **Celda bajo el mouse**: borde fino cuando la cuadrícula está visible. Solo en la partida y sin ventanas/diálogos abiertos (`Globe.hoverEnabled`).
- **Celda seleccionada**: borde que late.
- **Transición entre capas**: fundido de `layerFade` s (0,45) de la capa anterior a la nueva. Con una capa activa el relieve se suaviza y el reflejo y las luces se atenúan para que la rampa se lea sin manchas.
- **Contornos gruesos** (`globe/fatLines.ts`, `LineSegments2`): países por presencia (2,2 px / 1,6 px), eventos (1,8 px; 2,6 px si es grave) y hover. Antes eran líneas de 1 px.
- **Eventos del mundo** (`globe/worldMarks.ts`): la zona del motor (`WorldEventView.region`: lat/lon/radio) se dibuja como **casquete sobre la esfera** con su radio real, borde nítido y una onda que se expande (más marcada si es grave). Los eventos de todo un país muestran el contorno grueso y un brillo difuso más chico. Antes: sprite borroso centrado en el país.
- **Íconos de tamaño constante en pantalla** (oportunidades 26 px, eventos 28/34 px, oficinas 22–30 px), dibujados a 128 px con sombra. Antes crecían hasta tapar el país al acercarse (oficina de Panamá a 1,1).

### Plantas (`models/kit.ts`, `globe/siteVisual.ts`, `globe/sites.ts`)
- **Oclusión ambiental falsa** (`fakeAO`): como cada pieza es una geometría unitaria con base en y = 0, el shader oscurece el pie de cada pieza y aclara apenas la cima (`onBeforeCompile` sobre los materiales `solid`, `solid2`, `gloss`; sin coste de draw calls).
- **Variación de material por instancia** (`colorJitter`): ±5 % de brillo y un leve corrimiento de tono, determinista por índice.
- **Iluminación coherente con el sol del globo**: la luz direccional de los modelos usa `Globe.sunDir`; la hemisférica apunta hacia afuera del globo; de noche (día/noche) ambas bajan y quedan las luces.
- **Luces en HDR con bloom**: `setGlowBoost(2,4)` solo en calidad alta (las luces superan el umbral de 1,05; nada más brilla). Sin bloom queda en 1.
- **Sombra de contacto** bajo cada sitio (detalle 1 y 2) para asentar la maqueta sobre el mapa (`contactShadow`).
- **Transición al cambiar de etapa**: la maqueta crece con un leve rebote y un anillo del color de la etapa se expande y desvanece.
- LOD sin cambios de umbral (0 pin, 1 estructuras, 2 detalle); la sombra no se dibuja con el pin (una llamada menos por planta lejana).

## Calidad gráfica (`globe/quality.ts`)
Sale de los ajustes existentes (texturas y antialias); no hace falta un ajuste nuevo.

| Nivel | Cuándo | Qué incluye |
|---|---|---|
| alta | texturas 8192 + antialias (por defecto) | MSAA ×4 en el render target HDR, bloom sutil a media resolución, nubes, SDF 8192 |
| media | texturas 8192 sin antialias | FXAA, nubes, SDF 8192 |
| baja | texturas 4096 | render directo (sin post-proceso ni nubes), SDF 4096 — la prueba de humo usa `?tex=4096&aa=0` |

`?fx=0|1|2` fuerza baja/media/alta; `?noche=1` activa el ciclo día/noche.

## Rendimiento
Medido con `node apps/game/src/models/tools/rendimiento.mjs 60` (1280 × 800, plantas sintéticas alrededor de Panamá con `__voltaje.stressSites`). En este entorno el render es por CPU (swiftshader): los ms por cuadro solo sirven para comparar; las **draw calls y los triángulos son los mismos que en una Mac**.

TABLA_RENDIMIENTO

Lectura:
- El globo vacío pasa de 4–7 llamadas a ≈ 20–23 (fondo, estrellas, nubes, atmósfera, contornos gruesos, pasadas de post-proceso). Los triángulos extra son las nubes (≈ 32 k) y los contornos gruesos de los países (instanciados, 2 triángulos por segmento): baratos en GPU.
- Con decenas de plantas el coste lo ponen las plantas, igual que antes: ~5–6 llamadas por planta lejana (pin) y ~60–70 por planta de cerca, pero las de detalle completo solo son las 3–6 que entran en pantalla a 1,08. Las del otro lado del globo no se dibujan (ya existía).
- Bloom a media resolución (5 pasadas de desenfoque) y MSAA en HDR son lo único que cuesta GPU de forma apreciable; en Apple Silicon (M1 en adelante) el presupuesto de 16,6 ms queda holgado. En calidad baja no hay ninguna pasada extra.
- Carga: el SDF de 8192 × 4096 se calcula en ≈ 1 s en una Mac (dos pasadas de chaflán sobre Int16); a cambio desaparecen los dos lienzos de 8192 px del mapa base y la máscara.

## Capturas
`docs/capturas/graficos/` (`*-antes.png` / `*-despues.png`; las «después» en calidad alta con `fx=2`). Se regeneran con `npm run build && node apps/game/src/models/tools/graficos.mjs despues` (`SOLO_MODELOS=1` para solo la vista previa de modelos, `ONLY=01,05` para filtrar).

| Captura | Qué muestra |
|---|---|
| 01-menu | globo del menú: atmósfera, nubes, estrellas, reflejo |
| 02-america | vista de juego: relieve en facetas, plataforma costera |
| 03-capa-solar / 04-capa-viento-cerca | capas legibles (relieve suavizado, sin nubes) |
| 05-costa-cerca | costa SDF nítida a 1,1, espuma, país y celda bajo el mouse |
| 06/07-plantas, 08-bateria-chile | plantas con sombra de contacto, AO e íconos de tamaño fijo |
| 09-eventos / 10-evento-panama | zona del huracán con su radio real, contornos gruesos |
| 11-terminador | ciclo día/noche: terminador, luces de ciudades |
| 12–14-modelos | vista previa de modelos (AO y variación de color) |

## Fuera del alcance (pedidos a la UI)
- **Leyenda de la capa** (`ui/LayerPanel.tsx`): hoy es una barra de 10 px con dos números. Propuesta: barra de 14 px con 3–5 marcas intermedias (`fmtNum` de los cuantiles del rango) y la unidad debajo, y el valor de la celda bajo el mouse marcado con un triángulo sobre la barra (`Globe.onHoverCountry` ya existe; haría falta `onHoverCell`, trivial de añadir).
- **Ajustes**: casilla «Ciclo día/noche» que llame `getGlobe()?.setDayNight(v)` y guarde el valor en `settings.ts`; hoy se activa con `?noche=1`.
- **Nombre del país bajo el mouse** como etiqueta flotante (usar `Globe.onHoverCountry`).
