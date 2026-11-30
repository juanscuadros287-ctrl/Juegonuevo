# Diseño de juego y datos técnicos — diagnóstico y plan de mejoras

Estado revisado: motor de las fases 2–6 más el pulido (rama `claude/clever-wright-88kr4x`), datos en `packages/data`,
`docs/BALANCE.md` y las capturas de `docs/capturas`. Este documento **no cambia código ni datos**: es el plan para
repartir entre agentes. Cada ítem del backlog (§4) trae criterios de aceptación y pruebas.

Herramientas de análisis nuevas (no forman parte de `npm test`), desde `energia/`:

| Script | Qué mide | Comando |
|---|---|---|
| `tools/analisis/ritmo.analisis.ts` | decisiones por mes, meses sin nada que decidir, hueco más largo, 1.ª planta en operación (piloto y bots) | `npx vitest run -c tools/analisis/vitest.config.ts tools/analisis/ritmo.analisis.ts --silent=false` (`RITMO_SEEDS`, `RITMO_YEARS`) |
| `tools/analisis/cronica.analisis.ts` | crónica mes a mes de un novato que sigue la guía (crear solar → estudios → permisos → PPA → deuda → obra) con su caja | `npx vitest run -c tools/analisis/vitest.config.ts tools/analisis/cronica.analisis.ts --silent=false` (`CRONICA_SEED`, `CRONICA_MW`, `CRONICA_SOCIO`, `CRONICA_DEUDA`, `CRONICA_YEARS`) |

Los valores de referencia de §2 son de fuentes públicas hasta 2025 y **aproximados**: al pasarlos al YAML hay que
verificarlos y dejar `fuente`/`supuesto` como exige el esquema.

---

## 1. Diagnóstico de jugabilidad

### 1.1 Lo que funciona
- **Bucle de desarrollo creíble y legible**: identificar → estudios → permisos (grafo por país) → PPA → financiación →
  obra → operación/venta, con costo, plazo y probabilidad en cada paso, Gantt, viabilidad Monte Carlo y vista previa de
  financiamiento. Es el corazón del juego y está bien.
- **Mundo vivo con causa y efecto**: spot endógeno (merit order, canibalización solar), clima ENSO, eventos con zona, IA
  con las mismas reglas, tipo de cambio. Pocos juegos del género tienen esta profundidad.
- **Riesgo real**: el pasivo quiebra en 5,6–7 años; el agresivo gana mucho o quiebra; nada es gratis.
- **Rejugabilidad base**: semilla editable en «Nueva partida», 3 dificultades, 13 países, 20 tecnologías.

### 1.2 Los primeros 30 minutos (medido con `cronica` y `ritmo`, semilla 1)
Un novato que sigue la guía (crear un solar de 20 MW en el arco seco el día 1, estudios más precisos, PPA con gran
cliente, deuda 65 %, socio 50 %) vive esto:

| Mes | Caja | Qué pasa |
|---|---|---|
| 0–2 | 1,20 → 0,98 M | crea el proyecto, encarga estación solarimétrica (12 meses), prefactibilidad, EIA, conexión; pide uso de suelo |
| 2–12 | 0,98 → 0,74 M | aprobaciones espaciadas; **el registro se llena de `fuelPriceChange`** (gas, GNL, carbón: ≈ 2 avisos/mes que no afectan a un solar en Panamá) y licitaciones que gana Solaris |
| 12–22 | 0,74 → 0,36 M | factibilidad, licencia, acceso a red; **el PPA con gran cliente falla 3 veces** sin explicación de por qué |
| 25,8 | 0,62 M | cierre financiero: el banco da 9,6 M (limitado por DSCR, ≈ 50 % y no 65 %); **aporte propio ≈ 4,8 M** |
| 26 | 0,60 M | **la obra arranca sin que el juego compruebe que hay capital** |
| 28–30 | −0,16 → −0,68 M | caja negativa 3 meses → **quiebra en el mes 30** |

Variantes: con socio al 80 % quiebra en el mes 35; con **5 MW y PPA firmado** (75,5 USD/MWh) quiebra en el mes 33. En las
tres semillas de `ritmo` el piloto quiebra antes de 5 años sin haber operado una planta.

Conclusiones:
1. **Trampa de capital (crítica)**: con 1,2 MUSD el camino «natural» (construir lo propio) es imposible y nada lo impide.
   `startConstruction` (`project/commands.ts`) no verifica el aporte de capital; la UI lo muestra en rojo en la vista previa
   de Financiación (captura 18), pero la guía (`Tutorial.tsx`) termina en «construcción» y empuja justo a la trampa.
   Las estrategias que sobreviven (bots conservador y diversificado) **nunca operan una planta**: terminan con 0 MW y
   viven de vender proyectos listos para construir (RTB).
2. **Tiempos muertos**: ≈ 1 evento de decisión por mes (0,9–1,3); entre 7 y 26 meses sin ninguna decisión en 5 años; huecos
   de 66–197 días (a ×8 son 2–7 s, aceptable; a ×1–×2, que es como juega un novato, son 1–3 minutos mirando barras).
   La primera planta propia —la parte más vistosa (modelos 3D, despacho, mercado)— no llega en la primera hora.
3. **Ruido**: de 478 eventos «de decisión» en 9 corridas, 242 son `opportunityOpened` (en su mayoría no elegibles para
   una empresa nueva) y los `fuelPriceChange` no se filtran por relevancia. La señal importante (permiso rechazado, PPA
   fallido, falta de caja en 4 meses) se pierde.
4. **Resultados opacos**: «No se consiguió el PPA» sin causa ni qué lo mejoraría; «limitada por la cobertura de deuda»
   aparece recién en el cierre. El jugador no aprende y lo vive como azar arbitrario.
5. **Decisiones triviales**: elegir estudio (casi siempre el de menor σ), pedir el siguiente permiso disponible, renovar
   el PPA. Son clics obligatorios sin dilema. Con 10+ proyectos se vuelve microgestión.

### 1.3 Partida de 10+ años (arnés `npm run balance`, 6 semillas × 15 años)
- **Curva en diente de sierra**: el patrimonio sube de golpe con cada venta de RTB (cada ≈ 3 años) y baja entre ventas
  (p. ej. conservador 1: 1,0 0,8 1,7 1,5 2,5 2,3 2,1 1,8 5,1…). Mucho tiempo «pagando la estructura y esperando».
- **Estrategia dominante**: «desarrollar → vender RTB» es la única segura para un capital pequeño; operar llega tarde y
  solo al agresivo (que quiebra 3/6). Entre las IA, **Vientos del Istmo gana 11/18** (pendiente conocido en `CLAUDE.md`).
- **Juego tardío sin objetivos**: cuando la empresa ya tiene 10–20 MUSD no hay metas, megaproyectos, compras de activos,
  refinanciación, salida a bolsa ni cambio de escala que haga sentir el crecimiento. El ranking existe (Empresa · Resumen)
  pero nadie lo pone como meta.
- **Flota que no envejece de forma interesante**: hay degradación y desmantelamiento automático, pero no repotenciación,
  extensión de vida, reciclaje ni decisiones de fin de contrato.
- **Rejugabilidad**: siempre Panamá en 2026; sin escenarios ni modificadores de partida; las semillas cambian el azar
  pero no el reto.

### 1.4 Curva de dificultad y riesgo de estrategia dominante
| Riesgo | Evidencia | Mitigación propuesta (ítem) |
|---|---|---|
| Quiebra del novato por construir sin capital | `cronica` (3 variantes) | plan de caja + bloqueo/aviso (M-01), guía con rama RTB (U-03) |
| Flip de RTB domina el juego temprano | bots conservador/diversificado 0 MW y 5–11 × | rutas de capital (M-02), refinanciación (M-08), proyectos pequeños operables (D-12) |
| Agresivo binario | 3/6 quiebras, 16–18 × el resto | eventos con decisión y opciones de rescate (M-04, M-02) |
| Microgestión a escala | decisiones triviales repetidas | delegación por políticas (M-05), bandeja de pendientes (U-01) |
| IA eólica domina | Vientos 11/18 | revisar sitios/FC de su estrategia (M-12) |
| Sin metas en sandbox | no hay logros ni informes | hitos, informe anual, estadísticas (G-…, M-06) |

---

## 2. Datos técnicos a incluir o mejorar

Formato: qué falta hoy → valores de referencia (aprox.) → cómo encaja en YAML/motor → esfuerzo (S ≤ 1 día de agente,
M 2–4, L 1–2 semanas, XL > 2 semanas).

### 2.1 Red: capacidad por nodo, curtailment y colas de interconexión — **L, prioridad alta**
- **Hoy**: un `red.limite_vre_frac` por país (`power.yaml`); conexión = estudio + permiso con probabilidad; sin capacidad
  por zona, sin cola, sin pérdidas, sin costo de refuerzos compartidos.
- **Referencias**:
  - LBNL *Queued Up* 2024: ≈ 2.600 GW en colas de EE. UU. a fines de 2023; mediana ≈ 5 años de la solicitud a la operación
    para lo construido en 2018–2023; solo ≈ 13–20 % de lo solicitado llega a operar. ERCOT es más rápido (≈ 2–3 años) por
    su modelo «connect and manage».
  - Chile (CEN): vertimiento solar y eólico ≈ 5–6 TWh en 2024, concentrado en el norte, con cientos de horas a precio cero.
  - España (REE/OMIE): cientos de horas con precio cero o negativo en 2024; capacidad de acceso publicada por nudo;
    garantía de acceso 40 EUR/kW e hitos administrativos con plazos (RD-ley 23/2020).
  - México (CENACE), Colombia (UPME), Panamá (ETESA, Plan de Expansión): redes saturadas en zonas de buen recurso.
  - Pérdidas: HVAC ≈ 1–3 % por 100 km a plena carga según tensión; HVDC ≈ 3 %/1.000 km + 0,7 % por estación conversora.
- **Encaje**: `power.yaml → paises.<iso>.zonas: [{ id, nombre, poligono|centro+radio, capacidad_mw, refuerzo_usd_kw,
  tiempo_refuerzo_meses, cola_inicial_mw }]`. El vertimiento sale de MW conectados de todos los actores en la zona frente a
  `capacidad_mw` (reemplaza el límite nacional dentro de cada zona). Comando `requestInterconnection` con depósito
  (USD/kW) que se pierde si se retira; estudio de conexión decide cupo/refuerzo; costo de refuerzo compartido por los de la
  misma ventana (clúster). Pérdidas en líneas propias: `perdidas_pct_100km`. Selector de capacidad por zona para la UI y
  capa «Red» en el globo (ver G-02). Mismo código para la IA (ya elige sitios con `evaluateSite`).

### 2.2 Certificados de energía y carbono — **M, prioridad alta**
- **Hoy**: carbono como costo de las térmicas (`countries/*.yaml → carbono`; EU ETS 75 USD/t en España); ningún ingreso por
  atributos ambientales.
- **Referencias**:
  - Garantías de origen (UE): picos de 5–10 EUR/MWh en 2022–2023 y caída a ≈ 0,3–1 EUR/MWh en 2024–2025 por sobreoferta.
  - I-REC en Latinoamérica: ≈ 0,3–2 USD/MWh (más alto con año/tecnología/región específicos).
  - REC voluntarios en EE. UU.: ≈ 1–5 USD/MWh; REC de cumplimiento (RPS) mucho más caros según el estado.
  - EU ETS: 60–85 EUR/t en 2024–2025; CBAM en fase definitiva desde 2026 (aplica a hidrógeno y fertilizantes: interesa para
    exportar amoníaco).
  - Créditos voluntarios de carbono: renovables conectadas a red < 2–3 USD/t (casi sin adicionalidad); créditos del
    Artículo 6 y CORSIA más caros. Impuestos al carbono: Chile 5 USD/t, Colombia ≈ 5–6 USD/t, México federal ≈ 3–4 USD/t.
- **Encaje**: `markets.yaml → certificados: { i_rec, go, rec_usa }` como índices mensuales (como los combustibles) con
  país → esquema. Ingreso = MWh renovables × precio, liquidado aparte (categoría nueva `ingresos_certificados`) salvo que el
  PPA los incluya (`PpaContract.incluyeAtributos`). Los PPA corporativos piden los atributos (precio +2–5 %).

### 2.3 PPA corporativos 24/7 y por hora — **M**
- **Hoy**: PPA por producción, bloque (P50 × 90 %) o financiero.
- **Referencias**: compromisos 24/7 sin carbono (Google, Microsoft, Iron Mountain); EnergyTag y certificados horarios;
  BNEF: récord de PPA corporativos en 2024 impulsado por centros de datos; prima por perfil firme ≈ 10–40 USD/MWh sobre
  el PPA «según producción» según el mercado.
- **Encaje**: nueva modalidad `24_7` en `ppa_modalidades` con `cobertura_horaria_objetivo` (p. ej. 80–90 %). El motor ya
  tiene perfiles horarios: la cobertura = Σ min(producción propia del portafolio del jugador en el país, carga del cliente)
  por hora / Σ carga. Multa por hora no cubierta (compra al spot). Hace valiosas las **baterías y la combinación
  solar + eólica + geotermia** (decisión significativa nueva). Clientes nuevos «centro de datos 24/7» en `clients.yaml`.

### 2.4 Costos de capital y operación actualizados — **S, prioridad media-alta**
Valores de referencia para revisar `technologies/*.yaml` (hoy con IRENA 2023 / ATB 2024 / Lazard 2024):

| Tecnología | Hoy (base) | Referencia 2024–2025 (aprox.) | Comentario |
|---|---|---|---|
| Solar FV | 950 USD/kW | IRENA 2024: promedio mundial ≈ 690 USD/kW; LatAm ≈ 650–900; EE. UU. (ATB) ≈ 1.300–1.600 USD/kWac | bajar base o subir aranceles/costo local por país; módulos ≈ 0,09–0,12 USD/W en 2024–2025 |
| Eólica en tierra | 1.500 | IRENA 2024 ≈ 1.040 promedio (China baja el promedio); fuera de China 1.300–1.900 | ok si el factor país lo corrige |
| Eólica marina | 3.500 | IRENA 2024 ≈ 2.800; Europa/EE. UU. 3.500–5.000 en 2024–2025 por tasas y cadena | ok; agregar volatilidad (cancelaciones 2023–2024) |
| Baterías 4 h | 1.200 USD/kW (≈ 300 USD/kWh) | BNEF 2024–2025: sistema llave en mano ≈ 120–165 USD/kWh; IRENA 2024 ≈ 190 USD/kWh de proyecto; EE. UU. más caro por aranceles | **probablemente alto**: revisar con el balance (baterías en Chile) |
| Geotermia | 4.500 | IRENA 2024 ≈ 3.500–5.500 | ok |
| Hidro pasada/embalse | 2.600 / 3.200 | IRENA 2024 ≈ 2.000–3.500 (muy sitio-dependiente) | ok |
| Gas CC | 1.100 | Lazard 2025 / EIA: 1.200–2.400 USD/kW por la escasez de turbinas de gas (plazos 4–7 años) | **subir** y alargar entrega (ver 2.7) |
| Electrolizador | 2.000 | IEA GHR 2024: ≈ 2.000 fuera de China, ≈ 750–1.300 en China | agregar proveedor asiático barato |
| Nuclear / SMR | 8.500 / 11.000 | Vogtle ≈ 11.000–12.000 USD/kW real; estimaciones de SMR > 10.000 tras NuScale/UAMPS 2023 | ok |

LCOE de control (Lazard LCOE+ 2025, sin subsidios, aprox.): solar utility ≈ 38–78 USD/MWh, eólica en tierra ≈ 37–86,
gas CC ≈ 48–109, punta de gas ≈ 150–220. IRENA 2024: solar ≈ 43, eólica en tierra ≈ 34, marina ≈ 79, hidro ≈ 57,
geotermia ≈ 60, bioenergía ≈ 87 USD/MWh (promedios mundiales ponderados). Usar el catálogo (`typicalEconomics` con
`staticMarket`) como prueba de rango.

### 2.5 Curvas de degradación reales — **S**
- **Hoy**: una tasa lineal por tecnología (`degradacion_anual`).
- **Referencias**: FV: pérdida del primer año (LID/LeTID) 1–2,5 % y luego ≈ 0,5–0,8 %/año (Jordan et al. 2022 mide medianas
  ≈ 0,75 %/año en flotas recientes; más en clima cálido y húmedo). Eólica: ≈ 0,5 %/año en turbinas modernas (Hamilton et al.,
  LBNL 2020) y más en flotas antiguas (Staffell y Green 2014 ≈ 1,6 %/año). Baterías LFP: calendario ≈ 1–2 %/año + ciclos;
  se compensa con **aumentos de capacidad** (augmentation) cada 3–5 años. Electrolizadores: ≈ 1 %/año de eficiencia,
  reemplazo de pilas a 60–80 mil horas.
- **Encaje**: `degradacion: { primer_ano, anual, clima_calido_extra, aumento_cada_anos?, costo_aumento_frac_capex? }`;
  la economía y la operación ya leen la degradación en un solo lugar. Comando opcional `augmentStorage`.

### 2.6 Tasas de financiación por país — **S/M**
- **Hoy**: `prima_riesgo_pais` (Damodaran ene-2025) + bancos genéricos (SOFR + 2,2–3,2 %).
- **Referencias**: IEA *Cost of Capital Observatory* 2024: WACC nominal de solar a escala ≈ 4–6 % en Europa/EE. UU. y
  ≈ 8–13 % en emergentes; deuda en moneda local más cara (Brasil CDI 10–15 %, Colombia IBR 9–12 %). Bancos de desarrollo
  (BID Invest, IFC, CAF) con garantías parciales de riesgo; bonos verdes con −20 a −50 pb («greenium» chico); *tax equity*
  en EE. UU.; transferibilidad de créditos fiscales (IRA §6418, se vende a 0,90–0,95 USD por dólar).
- **Encaje**: `countries/*.yaml → finanzas.bancos_locales` (spread y moneda), `deuda_moneda_local` (con indexación al tipo
  de cambio), `bono_verde` habilitado por I+D; venta de créditos fiscales en USA. Riesgo cambiario de la deuda local.

### 2.7 Cadena de suministro con cuellos de botella — **M**
- **Hoy**: colas por proveedor y demanda mundial; transformadores solo en el plazo de líneas.
- **Referencias**: transformadores de potencia 2–4 años de entrega y precios +60–80 % desde 2020 (Wood Mackenzie 2024);
  turbinas de gas grandes con plazos de 4–7 años (2025, demanda de centros de datos); turbinas eólicas 12–18 meses;
  módulos 2–4 meses; aranceles de EE. UU. (AD/CVD, sección 201/301) y UFLPA; contenido local (Indonesia TKDN, Brasil
  FINAME).
- **Encaje**: componente `transformador` como pedido aparte en todo proyecto conectado (hito «subestación» espera su
  llegada); comando `reserveEquipment` (reserva de turno con depósito 5–10 % que se pierde si no se usa) para comprar
  plazo; `aranceles_por_origen` en países. Decisión significativa: pagar por adelantado para asegurar la fecha del PPA.

### 2.8 Incentivos con fecha de vigencia — **S, prioridad alta**
- **Hoy**: ITC 30 % fijo en Texas; incentivos de Panamá sin fecha.
- **Referencias**: ley de EE. UU. de julio 2025 (One Big Beautiful Bill Act): eólica y solar pierden §45Y/48E si inician obra
  después del 4-jul-2026 y no entran en servicio antes de fines de 2027 (aprox.; verificar el texto final y las guías del
  Tesoro); almacenamiento y geotermia conservan crédito más tiempo; §45V (hidrógeno) exige iniciar obra antes de 2028.
- **Encaje**: `incentivos.<tec>.vigencia: { inicio_obra_antes?, operacion_antes?, desde? }`; `credito_fiscal` del proyecto
  se fija según las fechas reales. Crea **carreras contra el reloj** (muy jugables) y es exacto para una partida que
  empieza en 2026.

### 2.9 Riesgos climáticos y físicos — **S/M**
- **Hoy**: huracán, sismo, inundación, sequía con zona.
- **Agregar**: granizo (en EE. UU. el granizo es ≈ la mitad de las pérdidas aseguradas de FV por valor; Fighting Jays, Texas,
  2024), incendios forestales (Chile 2024), calor extremo (derrateo de FV y térmicas, cortes de punta), heladas (ERCOT
  feb-2021 con precios al techo 9.000 USD/MWh), olas de calor que suben la demanda. Mitigaciones con costo: módulos con
  vidrio grueso y posición de defensa del seguidor (+1–3 % CAPEX, vulnerabilidad × 0,3), cortafuegos, invernización.
- **Encaje**: nuevos eventos en `events.yaml` con `amenaza` y vulnerabilidad por tecnología; `mitigaciones_clima` por
  tecnología en el YAML como opción en `selectSuppliers` o comando `hardenPlant`.

### 2.10 Hidrógeno y derivados — **M/L**
- **Hoy**: electrolizador que vende H2 a un precio; sin derivados ni compradores específicos.
- **Referencias**: LCOH verde ≈ 4–8 USD/kg (IEA GHR 2024) frente a gris ≈ 1–2,5; subasta H2Global 2024: amoníaco verde
  entregado ≈ 1.000 EUR/t; demanda de **bunkering en el Canal de Panamá** (metanol y amoníaco verdes para navieras; acuerdos
  2023–2025); agua ≈ 9 L/kg estequiométrico y 20–30 L/kg con tratamiento y enfriamiento; CBAM en la UE.
- **Encaje**: `hidrogeno.derivados: [{ id: amoniaco|metanol, capex_usd_t_ano, consumo_h2, precio_ref }]` como producto del
  modo hidrógeno; clientes «naviera» y «exportación a la UE» con contratos de compra (offtake) de 10–15 años; cuello: agua
  y certificación del origen (horaria en la UE: RFNBO, adicionalidad, correlación temporal).

### 2.11 Almacenamiento de larga duración — **M**
- **Referencias**: hierro-aire de 100 h (Form Energy; meta ≈ 20 USD/kWh de celda), baterías de flujo (8–12 h), aire
  comprimido (CAES), almacenamiento térmico; LDES Council 2024. Eficiencias bajas (40–70 %), CAPEX por kW alto y por kWh bajo.
- **Encaje**: tecnología nueva `almacenamiento_larga` (modo almacenamiento con `horas` 24–100 y `ciclos_ano_max` bajos);
  el despacho ya optimiza por día: hace falta ampliar `storageDay` a semana (desplazar energía entre días tipo laborable/fin
  de semana) o a estación con el perfil mensual.

### 2.12 Repotenciación, extensión de vida, fin de vida y reciclaje — **M**
- **Referencias**: repotenciación eólica: 2–3 × energía con menos turbinas, ≈ 70–80 % del costo de un proyecto nuevo y con
  permisos más cortos (UE RED III: procedimiento ≤ 6 meses en repotenciación); FV: reemplazo de inversores a los 10–15 años,
  repotenciación de módulos; reciclaje de FV ≈ 15–45 USD por módulo en EE. UU.; responsabilidad del productor (UE WEEE);
  palas de fibra de vidrio sin reciclaje barato (prohibición de vertederos en varios países de la UE).
- **Encaje**: comandos `repowerProject` (nuevo CAPEX con descuento, nuevo FC con la tecnología del año, permisos
  reducidos, mantiene el punto de conexión: muy valioso con la red saturada de 2.1) y `extendLife` (O&M ↑, vida +5–10 años);
  `costo_desmantelamiento` con reciclaje por país; reemplazo de inversores como evento programado de O&M.

### 2.13 Empleo local y agua — **S**
- **Referencias**: IRENA/OIT *Annual Review* 2024: ≈ 16 millones de empleos renovables en 2023; intensidad de obra ≈ 2–4
  empleos-año/MW (FV) y 0,1–0,3 empleos/MW permanentes en O&M. Consumo de agua (Macknick et al., NREL 2012): FV ≈ 0,1 m³/MWh
  (limpieza), CC con torre húmeda ≈ 0,7–1 m³/MWh, carbón ≈ 2–2,6 m³/MWh, CSP húmeda ≈ 3–3,5 m³/MWh (seca −90 % con
  −5–7 % de rendimiento).
- **Encaje**: `empleo_obra_por_mw`, `empleo_om_por_mw`, `agua_m3_mwh` por tecnología; el empleo local suma reputación con la
  comunidad (eje existente) y se muestra en estadísticas; el agua pesa en permisos (concesión) y en sequías (las térmicas
  húmedas y la CSP se derratean). Barato y da **valores que el jugador puede presumir** (empleo, CO2 evitado).

### 2.14 Proyectos distribuidos y comerciales (C&I) — **M**
- **Referencias**: Panamá: generación distribuida con medición neta hasta 500 kW por cliente (ASEP) y autoconsumo industrial;
  techos comerciales ≈ 700–1.000 USD/kW; contratos de arrendamiento o PPA en sitio de 10–20 años; plazos de 3–6 meses.
- **Encaje**: tecnología o variante `solar_techo` (0,1–5 MW, permisos mínimos, deuda pequeña, cliente privado). Da a una
  empresa nueva **algo que operar en el primer año** y rompe la dependencia del flip de RTB (ver M-02, D-12).

### 2.15 Mercado y operación: lo que falta para el juego tardío — **M**
- Picos de precio de una hora (ERCOT 2021, 2023): hoy no existen por los días tipo; agregar «días extremos» sorteados con el
  clima (ola de calor, helada) para dar valor real a baterías y térmicas de punta.
- Precios negativos con primas de producción (PTC, CfD con tope): hoy el piso es 0 en casi todos los países.
- Interconexiones en el despacho (pendiente conocido): SIEPAC/MER entre Panamá y Costa Rica.

---

## 3. Mejoras de diversión y profundidad

### 3.1 Eventos con decisiones (el cambio con mayor impacto en la sensación de juego)
Hoy los eventos solo pasan. Propuesta: **eventos de decisión** con 2–4 respuestas, cada una con costo, plazo y riesgo
conocidos a priori, mismo flujo RNG para todos (la IA elige con una regla por estrategia). Pausan el juego si el jugador lo
activa en Ajustes. Datos en `events.yaml → decisiones:`.

| Evento | Disparador | Opciones (efecto) |
|---|---|---|
| Protesta comunitaria | `communityConflict` en obra o permiso social pendiente | negociar beneficio compartido (USD/MW-año, +comunidad, −TIR); mesa técnica con especialista social (tiempo, prob. según equipo); seguir con seguridad privada (rápido, −10 comunidad, riesgo de escalada y paro judicial) |
| Hallazgo arqueológico | estudio con bloqueo | rescate (caro, seguro), rediseño del trazado (−MW, rápido), apelar (barato, 40 %) |
| Gobierno pide contenido local | elección de gobierno o licitación | aceptar proveedor local (CAPEX +5 %, +gobierno), rechazar (−puntaje en licitaciones públicas) |
| Pedido irregular de un funcionario | permiso lento con reputación de gobierno baja | denunciar (plazo +, +reputación clientes), ignorar (plazo ++). **No hay opción de pagar**: el juego no premia la corrupción |
| Oferta de compra no solicitada | proyecto RTB o planta con TIR alta | vender, contraofertar (+precio, 50 %), rechazar |
| Renegociación del PPA por crisis | crisis cambiaria o del comprador estatal | aceptar recorte (−precio, +gobierno), arbitraje internacional (costo, 18–36 meses, resultado incierto) |
| Huelga en obra | `huelga_nacional` o accidente | aumento salarial (costo), esperar (plazo), reemplazar contratista (multa al EPC, riesgo) |
| Socio en apuros | socio de capital con evento económico | comprar su parte con descuento, buscar otro socio (tiempo), dejar el proyecto sin aportes (riesgo) |

### 3.2 Metas, hitos y logros (sandbox con objetivos personales)
- **Hitos de carrera** (se marcan solos, con fecha): primer permiso, primer PPA, primer cierre financiero, primera planta,
  10/100/1.000 MW, primer país extranjero, primera licitación ganada, primer GWh, 1 Mt de CO2 evitado, empresa n.º 1 del
  ranking, 10 años sin pérdidas.
- **Logros con condición** (rejugabilidad): «Isla 100 % renovable», «sin deuda», «solo geotermia», «sobrevivir a un
  huracán asegurado», «ganar una licitación a menos de 30 USD/MWh», «cero conflictos comunitarios en 10 años», «flota de
  5 tecnologías», «empezar en dificultad realista y llegar a 50 MUSD».
- **Metas elegidas al empezar** (opcional, 1–3): patrimonio objetivo en N años, MW renovables, países, reputación. Se
  muestran en la barra con progreso. No terminan la partida: es sandbox.
- **Estadísticas de partida**: MWh, CO2 evitado (frente al factor de emisión de la red del país), empleo creado, inversión
  movilizada, TIR realizada por proyecto, aciertos de licitación, historial de valor de la empresa contra la IA.

### 3.3 Informe anual con calificación
Al cerrar cada año, una ventana «Informe anual» (salteable): P&G, flujo de caja, proyectos que avanzaron, MW, TIR de la
cartera, reputación, comparación con la IA y **calificación crediticia interna** (AAA–CCC calculada con apalancamiento,
DSCR de la cartera, meses de caja y diversificación). La calificación **tiene efecto**: baja el spread corporativo y abre
bonos verdes (encaja con 2.6). Comentario del «directorio» con 2–3 recomendaciones (ver asesor).

### 3.4 Asesor / mentoría
Panel «Asesor» con reglas deterministas (no IA generativa) sobre selectores existentes: «En 4 meses no tendrás caja para
la estructura: considera vender P2 o pedir crédito puente»; «Tu aporte para la obra de P1 es 4,8 M y tienes 0,6 M»;
«El PPA con gran cliente falló 2 veces: con un comercial la probabilidad sube de 45 % a 54 %»; «La zona norte de Chile
vierte 18 %: mira el sur». Cada consejo enlaza al lugar del juego. Es la forma más barata de convertir los sistemas
profundos en decisiones comprensibles.

### 3.5 Noticias y titulares del mundo
Una cinta de titulares (y una pestaña en Mundo) generada desde eventos ya existentes con plantillas: licitaciones ganadas
por rivales («Solaris gana 41 MW a 61,8 USD/MWh»), precios de combustibles **solo cuando cambian > 15 % o afectan a
una planta del jugador**, elecciones, desastres, avances tecnológicos, récords de precio spot, quiebras de rivales. Agrupa
el ruido que hoy va al registro y da sensación de mundo.

### 3.6 Escenarios opcionales (rejugabilidad)
Definidos en `data/escenarios/*.yaml` (país inicial, año, caja, tecnologías e I+D iniciales, eventos forzados con fecha,
metas, condiciones de victoria opcionales). `createNewGame(..., { scenarioId })`.

| Escenario | Reto |
|---|---|
| Transición de una isla (República Dominicana o una isla ficticia pequeña, demanda 2 TWh, red débil) | reemplazar el fuel oil: solar + baterías + eólica con límite de inercia; meta 70 % renovable en 10 años |
| Crisis del gas (España 2027) | GNL × 3 durante 18 meses: térmicas caras, spot alto; aprovechar PPA y baterías, sobrevivir a la intervención de precios (tope tipo «excepción ibérica») |
| El precipicio fiscal (Texas 2026) | carrera para iniciar obra antes del 4-jul-2026 con turbinas y transformadores escasos |
| Sequía del Canal (Panamá 2026) | El Niño fuerte dos años: hidro −30 %, spot al techo, racionamiento |
| Geotermia del Rift (Kenia) | capital alto, pozos secos, KPLC comprador único con atrasos de pago |
| Empresa heredada | empiezas con 3 plantas viejas (FV 2012, eólica 2010, motor de fuel oil) y deuda: repotenciar o vender |
| Modo libre con modificadores | sliders: capital, frecuencia de desastres, volatilidad de combustibles, agresividad de la IA, permisos ×0,5–×2 |

### 3.7 Dificultad por eventos
Hoy la dificultad solo cambia la caja. Agregar perfiles que escalen **frecuencia y gravedad de eventos**, probabilidad de
permisos, volatilidad de mercados y agresividad de la IA (`game.yaml → dificultades[].mult`). La prueba de balance sigue
usando `normal`.

### 3.8 Delegación y automatización (escala sin microgestión)
El piloto de las pruebas (`helpers.ts → pilot`) y `worker/devPilot.ts` ya saben empujar un proyecto. Hacerlo jugable:
cada proyecto tiene **política del gerente** («todo automático hasta el cierre financiero», «pedir permisos, consultarme
PPA y financiación», «manual»). Requiere un gerente de proyecto asignado (Fase 6: costo real) y su habilidad decide la
calidad (p. ej. elige estudio barato o preciso). Las decisiones grandes (PPA, financiación, obra, venta) siempre pasan por
la bandeja de pendientes.

### 3.9 Juego tardío
- **Compras de activos (M&A)**: comprar proyectos RTB o plantas de la IA (o de la IA quebrada en subasta) con la misma
  valoración `saleValuation`. Da uso a la caja grande y crea rivalidad.
- **Refinanciación** tras la operación comercial: deuda más barata y más larga cuando el riesgo de obra desaparece (práctica
  real) ⇒ libera caja para crecer sin vender (ataca el flip dominante).
- **Plataforma o yieldco / salida a bolsa**: vender una cartera operativa a un vehículo con flujo estable (venta parcial con
  control) o ampliar capital con dilución; requiere calificación del informe anual.
- **Megaproyectos**: interconexión regional, hub de hidrógeno del Canal, bombeo de 1 GW: varios años, consorcio con socios.

### 3.10 Multijugador
No. Todo el diseño (determinismo, IA con las mismas reglas) permite comparar partidas con la misma semilla: una
**tabla local de récords por semilla/escenario** da la competencia sin red.

---

## 4. Backlog priorizado

Puntaje = impacto (1–5) × 10 / esfuerzo (S = 1, M = 2, L = 3, XL = 5). Áreas: **Motor** (`packages/sim`), **Datos**
(`packages/data`), **UI/UX** (`apps/game/src/ui`), **Gráficos** (`apps/game/src/globe`, `models`). Toda regla nueva vale
igual para la IA (regla de `CLAUDE.md`); todo cambio que mueva la economía corre `npm run balance` y actualiza
`docs/BALANCE.md`; todo cambio de estado sube `SAVE_VERSION` con migración (o usa campos opcionales).

### 4.1 Las 10 de mayor prioridad
El orden no es solo el puntaje: pesan más los ítems que atacan los problemas medidos en §1 (trampa de capital, ruido,
opacidad, flip dominante, falta de metas). Ítems baratos con puntaje alto pero impacto menor (D-02, M-12, U-04, M-10, G-05)
van en §4.2 y pueden repartirse en paralelo.

| # | Id | Mejora | Área | Impacto | Esfuerzo | Puntaje |
|---|---|---|---|---|---|---|
| 1 | M-01 | Plan de caja de la obra y bloqueo/aviso si falta capital | Motor + UI | 5 | S | 50 |
| 2 | U-01 | Bandeja «Pendientes» + filtro de ruido de eventos | UI + Motor | 5 | M | 25 |
| 3 | M-03 | Resultados explicados (causas y qué los mejora) | Motor + UI | 4 | S | 40 |
| 4 | M-02 | Rutas de capital: venta con participación retenida, ampliación de capital | Motor | 5 | M | 25 |
| 5 | D-08 | Incentivos con fecha de vigencia (precipicio fiscal de EE. UU.) | Datos + Motor | 4 | S | 40 |
| 6 | M-06 | Hitos, logros, estadísticas e informe anual con calificación | Motor + UI | 4 | M | 20 |
| 7 | M-04 | Eventos con decisiones (8 eventos de §3.1) | Motor + Datos + UI | 5 | L | 17 |
| 8 | M-08 | Refinanciación tras COD y compra de activos (M&A) | Motor | 4 | M | 20 |
| 9 | U-02 | Asesor con reglas sobre selectores | UI (+ selector) | 4 | M | 20 |
| 10 | D-01 | Zonas de red: capacidad, vertimiento y cola de interconexión | Datos + Motor + UI | 5 | L | 17 |

Orden recomendado de reparto: **M-01, M-03, D-08** (rápidos, desbloquean la experiencia del novato) → **U-01, U-02, M-02**
(primeros 30 minutos) → **M-06, M-08** (largo plazo) → **M-04, D-01** (profundidad).

### 4.2 Fichas de los ítems (top 10 y siguientes)

#### M-01 · Plan de caja de la obra y bloqueo/aviso — Motor + UI · S
- Selector `constructionCashPlan(state, ctx, projectId)`: aporte propio por mes (equity × presupuesto mensual previsto del
  hito), caja libre proyectada (caja − estructura − otros compromisos), mes en que la caja se vuelve negativa, faltante.
- `startConstruction` rechaza si el faltante al inicio > 0 **y** no hay socio/crédito que lo cubra (mensaje con el monto),
  salvo `force: true` (la UI pide confirmación explícita). La IA ya lo respeta (usa el mismo comando).
- UI: tarjeta en Construcción y Financiación «Aporte propio 4,8 M · caja 0,6 M · faltan 4,2 M» con acciones (más socio,
  vender, crédito puente si aplica). La guía (`Tutorial.tsx`) cambia el paso 6: «Construir o vender listo para construir»
  y muestra ambas rutas.
- **Aceptación**: `cronica` con 20 MW/socio 50 % ya no quiebra por la obra (el comando se rechaza con el faltante);
  balance sin cambios fuera de ±1 quiebra por estrategia.
- **Pruebas**: `project.test.ts`: obra rechazada con caja insuficiente y aceptada con socio 90 %; `constructionCashPlan`
  coincide ±5 % con el gasto real de los 3 primeros meses; prueba de humo: el aviso aparece.

#### U-01 · Bandeja «Pendientes» y filtro de ruido — UI + Motor · M
- Selector `selectPendingActions(state, ctx)`: por proyecto, el siguiente paso accionable (ya existe «próximo paso»),
  decisiones esperando (PPA fallido, hallazgo, cierre listo, obra lista), riesgos (caja < 6 meses, plazo de PPA en riesgo,
  crédito puente por vencer, persona con renuncia > 5 %), oportunidades **elegibles** (con `canBid.ok`).
- Botón en la barra con contador; clic lleva al lugar. Opción «pausar al aparecer un pendiente crítico».
- Filtro: `fuelPriceChange` y `supplyPriceChange` solo se notifican si afectan a una planta/obra/oferta del jugador o si el
  cambio supera ±25 %; el resto va a Noticias (§3.5). `opportunityOpened` solo notifica las elegibles.
- **Aceptación**: en `ritmo` (contando solo eventos notificados) el ruido baja > 60 % sin perder ningún `malo` del jugador.
- **Pruebas**: selector con casos (caja corta, PPA vencido, oportunidad no elegible excluida); prueba de humo de la bandeja.

#### M-03 · Resultados explicados — Motor + UI · S
- Los sorteos (`project/outcomes.ts`) devuelven la probabilidad usada y sus factores (base del país, equipo, reputación,
  gobierno, eventos) en el `SimEvent` (`odds: { p, factors: [{label, mult}] }`).
- Texto: «No se consiguió el PPA (probabilidad 45 %: base 40 %, comercial ×1,0, reputación clientes 25 ×0,93…). Con un
  comercial de habilidad 70: 54 %.»
- Antes de actuar, cada botón (pedir permiso, PPA, financiamiento) muestra la probabilidad y el plazo esperado.
- **Aceptación**: todo `permitDecided`, `ppaResult`, `financingResult`, `studyCompleted` con resultado malo trae `odds`.
- **Pruebas**: la probabilidad del evento coincide con la del Monte Carlo para el mismo estado (misma función).

#### M-02 · Rutas de capital para el desarrollador pequeño — Motor · M
- `sellProject { stakeRetained?: 0.1–0.49, devFeeUsd? }`: vende la mayoría y conserva una participación minoritaria
  (dividendos pro rata, sin control) + honorario de desarrollo; opcional contrato de gestión de activos (ingreso mensual).
- `raiseEquity { amountUsd }`: ronda de capital de la empresa; valoración = patrimonio + valor de la cartera ×
  descuento; diluye una «participación del fundador» que entra en el puntaje final (estadística). Plazo 3–6 meses,
  probabilidad según reputación y calificación.
- Socio de capital hasta 90 % en proyectos (hoy ≤ 80 %).
- **Aceptación**: el bot conservador del arnés con una regla «retener 20 %» termina con MW operando > 0 en ≥ 3/6 semillas;
  ninguna estrategia supera los límites de `balance-strategies.test.ts` (ajustar si cambian, documentado).
- **Pruebas**: dividendos de la participación retenida = fracción × flujo del equity del proyecto; dilución consistente en
  el balance; IA con el mismo comando.

#### D-08 · Incentivos con fecha de vigencia — Datos + Motor · S
- Esquema `incentivos.<tec>.vigencia { inicio_obra_antes?, operacion_antes?, desde? }`; el crédito se fija al iniciar obra
  y se pierde si la operación llega tarde (con aviso 6 meses antes).
- USA: eólica y solar con fechas de la ley de 2025 (verificar); almacenamiento y geotermia más largas; Panamá: revisar
  vigencia de las leyes 37/2013 y 44/2011.
- **Aceptación**: un solar en Texas que inicia obra en agosto de 2026 no recibe ITC; uno que inicia en junio sí si opera
  antes de fin de 2027.
- **Pruebas**: `phase4.test.ts`/nuevo: ambos casos; vista previa de sitio muestra el incentivo vigente y la fecha límite.

#### M-06 · Hitos, logros, estadísticas e informe anual — Motor + UI · M
- Estado `stats` (acumulados: MWh, CO2 evitado con el factor de red del país, empleo, inversión, licitaciones) y
  `milestones` (id → fecha). Datos en `data/logros.yaml` (condición declarativa sobre selectores).
- Informe anual al cerrar el año (`selectAnnualReport`) con calificación AAA–CCC (fórmula documentada); la calificación
  ajusta el spread de deuda corporativa (si se implementa 2.6) o solo es informativa en la v1.
- UI: ventana Informe anual, pestaña «Logros» en Empresa, toasts de hito, metas opcionales elegidas en Nueva partida.
- **Aceptación**: 30+ logros; el informe se genera en < 50 ms; partidas viejas migran con `stats` vacío.
- **Pruebas**: determinismo (mismo estado ⇒ mismo informe); logros que se disparan una sola vez; migración.

#### M-04 · Eventos con decisiones — Motor + Datos + UI · L
- `events.yaml → decisiones: [{ id, disparador, opciones: [{ id, texto, costo, plazo, efectos, prob? }] }]`; estado
  `pendingDecisions` por actor con vencimiento (si no decides, se aplica la opción por defecto). Comando
  `resolveDecision { decisionId, optionId }`. La IA elige con una regla por estrategia en `ai/brain.ts`.
- Los 8 eventos de §3.1 en la v1; textos con costo y probabilidad visibles.
- **Aceptación**: cada evento tiene al menos una opción claramente mejor según el contexto (no hay opción dominante en
  todos los casos: revisar con el arnés que ninguna opción se elija > 80 % por los bots en todas las semillas).
- **Pruebas**: determinismo con guardar/cargar a mitad de una decisión; vencimiento aplica la opción por defecto; IA
  resuelve sin intervención.

#### M-08 · Refinanciación y compra de activos — Motor · M
- `refinanceProject { projectId, lenderId }` disponible 12+ meses después del COD: nueva deuda dimensionada con P50 real
  medido (σ menor) y sin prima de obra; comisión de prepago 1–2 %; caja liberada al equity.
- `buyProject { ownerActorId, projectId, priceUsd }`: compra de RTB o plantas de la IA a `saleValuation` del vendedor
  (± oferta); la IA vende con su regla de liquidez; subasta de activos de una IA quebrada (mejor oferta en 60 días).
- **Aceptación**: una planta de 20 MW con 2 años de operación refinancia y libera ≥ 10 % de su equity en el arnés;
  compras respetan información pública (prueba existente de la IA).
- **Pruebas**: balance contable (deuda vieja cancelada, nueva registrada); el vendedor IA recibe la caja; estado coherente
  tras guardar/cargar.

#### U-02 · Asesor — UI (+ selector) · M
- `selectAdvice(state, ctx)`: lista priorizada de 10–20 reglas deterministas con texto y destino (ver §3.4); sin
  `Math.random`; se recalcula con las vistas del worker solo con el panel abierto.
- **Aceptación**: en `cronica` (20 MW) el asesor avisa del faltante de capital ≥ 3 meses antes de la quiebra y de los PPA
  fallidos repetidos.
- **Pruebas**: una prueba por regla con un estado armado.

#### D-01 · Zonas de red, vertimiento y cola — Datos + Motor + UI · L
- Ver §2.1. v1: 3–6 zonas por país en PAN, CHL, ESP, MEX, USA (las demás una zona = país, como hoy).
- **Aceptación**: en Chile, 1 GW adicional en la zona norte sube el vertimiento de esa zona y no el del sur; el catálogo y
  la vista previa muestran la capacidad libre de la zona del sitio; la IA ve la misma información pública.
- **Pruebas**: vertimiento monótono en MW conectados; cola con depósito que se pierde al retirar; refuerzo compartido.

#### Siguientes (ordenados por puntaje)

| Id | Mejora | Área | Imp. | Esf. | Puntaje | Aceptación / prueba clave |
|---|---|---|---|---|---|---|
| D-02 | Actualizar CAPEX/O&M con IRENA 2024, Lazard 2025, BNEF (tabla §2.4); subir gas CC y bajar baterías | Datos | 3 | S | 30 | catálogo dentro de los rangos de Lazard 2025; `npm run balance` y BALANCE.md actualizados |
| D-05 | Degradación con primer año y aumentos de baterías (§2.5) | Datos + Motor | 3 | S | 30 | energía del año 1 de FV −1,5 % frente a hoy; prueba de economía |
| M-12 | Revisar dominio de Vientos del Istmo (11/18) | Datos (competitors) | 3 | S | 30 | ninguna IA gana > 50 % en 18 partidas del arnés |
| U-03 | Guía con dos rutas (construir con socio / vender RTB) y paso de caja (incluido en M-01; separar solo si M-01 se reparte entre dos agentes) | UI | 4 | S | 40 | prueba de humo de la guía; nadie llega a «obra» sin ver el aporte propio |
| D-13 | Empleo local y agua por tecnología (§2.13) | Datos + Motor | 2 | S | 20 | empleo suma reputación comunidad; agua pesa en sequías |
| U-04 | Noticias y titulares (§3.5) | UI + selector | 3 | S | 30 | cinta sin duplicados; agrupa combustibles |
| M-05 | Delegación por políticas del gerente (§3.8) | Motor + UI | 4 | M | 20 | 10 proyectos avanzan sin clics hasta el cierre; las decisiones grandes van a Pendientes |
| M-07 | Escenarios (`data/escenarios`, §3.6), 3 en la v1: isla, crisis de gas, precipicio fiscal | Motor + Datos + UI | 4 | M | 20 | `createNewGame(..., {scenarioId})` determinista; metas visibles |
| D-12 | Solar distribuida / C&I (§2.14) | Datos + Motor | 4 | M | 20 | un novato puede operar 1–3 MW en el primer año sin quebrar (`cronica`) |
| D-03 | Certificados (I-REC/GO/REC) y créditos de carbono (§2.2) | Datos + Motor | 3 | M | 15 | ingreso separado en Finanzas; PPA corporativo con atributos |
| D-04 | PPA 24/7 con cobertura horaria (§2.3) | Motor + Datos | 4 | M | 20 | cobertura calculada con perfiles horarios; batería sube la cobertura |
| D-07 | Transformadores y reserva de turnos de fabricación (§2.7) | Datos + Motor | 3 | M | 15 | hito subestación espera transformador; reserva acorta el plazo y su depósito se pierde si no se usa |
| D-09 | Riesgos climáticos nuevos y mitigaciones (§2.9) | Datos + Motor | 3 | M | 15 | granizo en Texas con vulnerabilidad × 0,3 si se mitigó |
| D-06 | Financiación por país: bancos locales, deuda en moneda local, bonos verdes, venta de créditos fiscales (§2.6) | Datos + Motor | 3 | M | 15 | deuda en COP sigue el tipo de cambio; DSCR en USD |
| M-09 | Repotenciación, extensión de vida, reciclaje (§2.12) | Motor + Datos | 3 | M | 15 | repotenciar conserva el cupo de red y reduce permisos |
| M-10 | Dificultad por eventos (§3.7) | Motor + Datos | 3 | S | 30 | multiplicadores por perfil; arnés sigue en `normal` |
| M-11 | Días extremos de precio (ola de calor, helada) y precios negativos | Motor + Datos | 3 | M | 15 | ERCOT con horas > 1.000 USD/MWh en días extremos; valor de baterías sube |
| D-10 | Hidrógeno: amoníaco/metanol, bunkering del Canal, CBAM (§2.10) | Datos + Motor | 3 | L | 10 | offtake de 10–15 años; agua como restricción |
| D-11 | Almacenamiento de larga duración (§2.11) | Datos + Motor | 2 | M | 10 | despacho semanal; no rompe `storageDay` |
| M-13 | Tabla local de récords por semilla/escenario | UI | 2 | S | 20 | guardada en IndexedDB, no en la partida |
| M-14 | Interconexiones en el despacho (SIEPAC) | Motor | 3 | L | 10 | flujo limitado por capacidad; precios convergen |

### 4.3 Gráficos (globo y modelos)

| Id | Mejora | Imp. | Esf. | Puntaje | Aceptación |
|---|---|---|---|---|---|
| G-01 | Plantas que muestran su estado: palas quietas con vertimiento o falla, humo en térmicas según despacho, paneles sucios en sequía, daño visible tras desastres | 3 | M | 15 | estado desde selectores (sin leer el recurso real) |
| G-02 | Capa «Red»: zonas de capacidad (verde/ámbar/rojo) y vertimiento por zona; subestaciones y líneas de alta tensión existentes (OpenStreetMap, generadas con `tools/build-resources.ts`) | 4 | L | 13 | capa conmutables como las de recursos; depende de D-01 para el color |
| G-03 | Tiempo y clima en el globo: nubes y ciclo día/noche suaves, trayectoria del huracán, sequía coloreada | 2 | M | 10 | apagable en Ajustes; < 2 ms por cuadro |
| G-04 | «Timelapse» de la empresa al cierre de año (cámara recorre las plantas nuevas) | 2 | M | 10 | se salta con Esc |
| G-05 | Gráficas del informe anual y de estadísticas (patrimonio vs IA, MW por tecnología, CO2 evitado) | 3 | S | 30 | ECharts existente (`ui/Chart.tsx`) |

---

## 5. Pruebas y métricas de seguimiento

- **Ritmo** (`tools/analisis/ritmo.analisis.ts`): objetivo tras U-01/M-05: ≥ 1,5 eventos notificados y relevantes por mes
  en los primeros 3 años, ningún hueco > 120 días sin un pendiente, primera planta propia antes del mes 24 en la ruta de
  menor riesgo (con D-12 o M-02).
- **Novato** (`tools/analisis/cronica.analisis.ts`): ninguna quiebra por iniciar una obra sin capital (M-01).
- **Balance** (`npm run balance`): mantener las condiciones de `balance-strategies.test.ts`; agregar una estrategia
  «desarrollar y retener» cuando exista M-02/M-08 y exigir que sea viable (≥ 3/6 sobreviven con MW > 0).
- **Datos**: prueba de rangos del catálogo contra la tabla §2.4 (LCOE Lazard 2025) en `phase4.test.ts`.
