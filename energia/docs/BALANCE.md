# Balance global (Fase 6 + pulido del motor)

## Cómo se mide
- **Arnés**: `packages/sim/test/balance.ts`. El jugador juega solo con un **bot de estrategia simple** que usa exactamente la
  toma de decisiones de la IA (`decideCompetitor` + `decideTeam` sobre el estado del jugador, mismos comandos, misma
  información pública) contra las 5 IA. 15 años, partida estándar (Panamá, dificultad `normal` = 1,2 MUSD).
- **Pruebas**: `packages/sim/test/balance-strategies.test.ts` (parte de `npm test`, ≈ 15 s) exige las condiciones de abajo
  con 6 semillas para conservador, agresivo y diversificado (3 para pasivo).
- **Reporte**: `npm run balance` (desde `energia/`; `BALANCE_SEEDS=1,2,…` y `BALANCE_YEARS=15` opcionales) imprime las
  tablas de este documento.

| Estrategia | Perfil del bot |
|---|---|
| pasivo | No hace nada: solo paga gastos fijos y su equipo inicial. |
| solar conservador | Solar FV en Panamá, 1 proyecto a la vez de 10–15 MW, proveedores de calidad, socio 60 %, deuda 60 %, busca PPA y vende el proyecto listo para construir solo si el comprador paga ≥ 1,1 × lo invertido. |
| agresivo apalancado | Solar y eólica, 2 proyectos a la vez de 20–50 MW, equipos baratos, deuda 80 %, oferta casi todo (también EPC) con margen de 3 %, reserva de solo 4 meses, construye y vende en crisis. |
| diversificado internacional | Fondo con equipo financiero; I+D de mercados (Centroamérica, Rep. Dominicana, Costa Rica, Colombia), se expande cuando tiene ≥ 2,5 MUSD, 1 proyecto a la vez de 15–30 MW, vende RTB con valor. |

## Condiciones exigidas (y resultado)
Actualizado en el pulido del motor (dificultad `normal` = 1,2 MUSD; crédito puente; bots con mejor manejo de liquidez).

| Condición | Prueba | Resultado (6 semillas, 15 años) |
|---|---|---|
| Pasivo pierde dinero y quiebra en pocos años | quiebra en 3–8 años, patrimonio cae todos los años | 6/6 quiebran, años 5,6–6,9 |
| Conservador crece de forma modesta y estable | ≥ 4/6 sobreviven (1, 3 y 5 siempre), patrimonio final 1,5–15 × | **4/6 sobreviven** con 3,1–8,8 ×; quiebran 2 y 6 (años 5,3 y 4,5) |
| Agresivo puede crecer mucho o quebrar | ≥ 2 quiebras y algún resultado > 5 × | 3/6 quiebran; los otros terminan en 5,1 ×, 16,1 × y 18,3 × |
| Diversificado internacional viable con buen equipo | ≥ 4/6 sobreviven (1, 3 y 5 siempre), ≥ 2 países, > 3 × | **4/6 sobreviven** con 5,8–11 × y 3 países; quiebran 2 y 6 (años 5,7 y 4,0) |
| IA con resultados variados, ninguna domina siempre | ≥ 2 ganadoras distintas, dispersión > 0,3 ×, ninguna > 12 ×, alguna quiebra | primeros lugares: Vientos 11, Solaris 4, Meridian 3 de 18; varias quiebras por partida |
| TIR de proyectos típicos en rangos reales | combinaciones desarrolladas en la realidad: 3–22 % | tabla de abajo (sin cambios) |

### Reporte (`npm run balance`, semillas 1–6, dificultad normal)
| Estrategia | Quiebras | Mediana × capital | Mín | Máx |
|---|---|---|---|---|
| pasivo | 6/6 | 0,0 | 0,0 | 0,0 |
| solar conservador | 2/6 | 5,3 | 0,0 | 8,8 |
| agresivo | 3/6 | 5,1 | 0,0 | 18,3 |
| diversificado | 2/6 | 9,2 | 0,0 | 11,0 |

Antes del pulido: conservador 3/6 quiebras, agresivo 4/6, diversificado 3/6.

Patrimonio por año (MUSD) de las partidas que sobreviven:
- conservador 1: 1,0 0,8 1,7 1,5 2,5 2,3 2,1 1,8 5,1 4,8 4,6 7,5 7,3 10,9 10,6
- conservador 3: 1,0 0,8 2,4 2,2 1,9 3,1 2,9 2,6 −1,8 2,1 1,8 2,8 2,4 2,1 3,8
- conservador 4: 1,0 0,8 1,7 1,4 1,2 2,0 1,8 1,3 1,0 4,5 3,6 3,4 5,6 5,3 6,4
- conservador 5: 1,0 0,8 0,8 0,6 2,3 2,0 1,8 3,5 3,3 3,0 5,3 5,0 4,7 10,8 10,5
- diversificado 1: 0,9 0,7 2,3 2,0 4,0 3,7 3,3 3,1 8,7 8,3 8,0 13,9 13,5 13,2 12,8 (3 países)
- diversificado 4: 0,9 0,7 2,1 1,8 1,5 3,0 2,6 8,1 6,5 6,1 8,6 8,2 7,8 7,3 11,8 (3 países)
- agresivo 3: 1,0 0,7 0,5 7,2 6,9 3,2 3,6 9,4 9,0 8,0 7,2 12,4 18,1 21,9 22,0 (87 MW operando)

Las partidas que quiebran (conservador y diversificado 2 y 6) son las de un primer proyecto malo: hallazgo bloqueante con
dos mitigaciones, EIA rechazado, PPA fallido dos veces o firmado barato (≈ 63–66 USD/MWh) y refuerzos de red. Sin PPA no hay
crédito puente (ningún prestamista financia el desarrollo de un proyecto merchant) y la caja inicial cubre ≈ 2,5–3 años de
estructura más un solo proyecto. Es el riesgo real de un desarrollador pequeño; un jugador humano puede reducirlo (sitio,
equipo, socio, PPA corporativo) o elegir la dificultad `holgada`.

### TIR del capital de proyectos típicos (sitio típico del país, sin PPA, mercado de referencia de la Fase 4)
| Tecnología | PAN | CRI | COL | DOM | CHL | MEX | BRA | KEN | ESP | USA | IDN | PHL |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| solar FV | 15,0 | 12,3 | 7,2 | 20,7 | 9,4 | 11,3 | 3,8 | 14,4 | 6,6 | 3,7 | 11,1 | 15,8 |
| eólica | 10,1 | 14,9 | −7,1 | 18,6 | 14,4 | 5,7 | −1,2 | 12,8 | 6,0 | 5,3 | −1,6 | 11,2 |
| geotermia | 10,1 | 9,4 | 5,6 | 10,8 | 4,5 | 5,4 | 1,6 | 11,1 | 4,7 | 1,2 | 10,7 | 13,1 |
| hidro de pasada | 8,7 | 9,3 | 9,2 | 17,6 | 6,2 | 8,2 | 3,7 | 11,6 | 6,4 | 4,5 | 11,5 | 11,9 |
| gas CC | 8,0 | −5,7 | 0,0 | 20,4 | — | 17,8 | — | −0,7 | — | 10,4 | 13,2 | 9,5 |

Referencia: IEA *Cost of Capital Observatory* 2024 (TIR del capital de renovables ≈ 8–16 % en emergentes, 5–9 % en
mercados maduros con PPA). Las celdas bajas o negativas son combinaciones que el mercado real no desarrolla en el sitio
típico (eólica en Colombia fuera de La Guajira, en Brasil fuera del noreste o en Indonesia; gas con GNL caro donde casi no
despacha): la prueba exige el rango solo en las combinaciones habituales y que la eólica típica de Colombia NO sea negocio.

## Ajustes y justificación
| Ajuste | Antes | Ahora | Justificación |
|---|---|---|---|
| Capital inicial (`game.yaml`) | 750 kUSD | 1,2 MUSD | Un solo proyecto cuesta 300–600 kUSD de desarrollo y tarda 2–3 años; con 750 kUSD cualquier demora de permisos o un PPA fallido quebraba a todas las estrategias (0/6 sobrevivían). 1–3 MUSD es el capital semilla típico de un desarrollador pequeño. Pasivo sigue quebrando en 5,6–6,9 años. |
| Prima del comprador por riesgo de obra (`power.yaml → comprador`) | 0 | +0,5 pp listo para construir, +0,25 pp en obra | Sin ella un RTB de 20 MW con PPA se vendía a ≈ 140 kUSD/MW (el conservador multiplicaba por 17); con ella ≈ 60–100 kUSD/MW, el rango de transacciones de M&A en Latinoamérica. La valoración es muy sensible: con +1 pp (≈ 50 kUSD/MW) ninguna estrategia de venta sobrevivía. |
| IA: venta de proyectos listos para construir (`ai/brain.ts`) | vendía siempre al estar listo | solo si el comprador paga ≥ 1,1 × lo invertido (o tras 5 años); si no, sigue buscando PPA | Vender un proyecto merchant a un comprador que lo valora en el piso (30 % del desarrollo) destruía caja. Regla de decisión con información pública. |
| IA: canal de PPA (`ai/brain.ts`) | el primero de la lista | el de mayor probabilidad de cierre | Comportamiento racional; mismo código para jugador e IA. |
| Equipo inicial explícito (`team.yaml`) | implícito en los gastos fijos | 2 personas (jugador) y 2–4 por IA; su costo se descuenta de los gastos fijos | El gasto total no cambia; ahora rota, se puede despedir o capacitar y tiene efectos. |
| Reputación de oficina (`team.yaml`) | — | +0,1/mes (oficina), +0,2/mes (sede), reversión 1 %/mes hacia 40 | Equilibrio ≈ 50 con oficina y ≈ 60 con sede: la presencia ayuda, no garantiza. |
| Dificultad (`game.yaml → dificultades`) | una sola caja | realista 750 k, **normal 1,2 M (por defecto)**, holgada 3 M | Solo cambia la caja del jugador; las IA no cambian. El arnés usa `normal`. |
| Crédito puente de desarrollo (`markets.yaml → credito_puente`, comando `drawBridgeLoan`) | — | 14 %/año capitalizado, comisión 2 %, límite mín(60 % del desarrollo, 35 % del valor de venta), 36 meses, solo con PPA firmado o contrato | Deuda de desarrollo/mezzanine real (11–18 %) contra proyectos con ingresos asegurados. Se paga con la venta, al empezar la obra, al abandonar o al vencer: no es gratis (intereses, comisión, deuda en el balance). |
| Bots e IA: liquidez (`ai/brain.ts`) | en crisis vendían cualquier proyecto en desarrollo | con < 12 meses de estructura libres piden crédito puente (lo justo para 18 meses) antes de vender | Evita ventas de urgencia de proyectos con PPA. Mismo comando para todos. |
| Bots e IA: plazo del PPA | construían aunque el plazo de operación comercial ya no alcanzara; esperaban sin caja | si no alcanza para cierre financiero + obra × 1,25 + 2 meses, venden; quien vende RTB y no tiene caja para su parte, vende ya; venden antes de que venza el crédito puente | Las multas del PPA y el pago forzoso del puente quebraban partidas ya ganadoras. |
| Bots e IA: I+D y contratación | investigaban y contrataban con la caja justa | I+D solo con caja libre para 24 meses de estructura; contratar exige además 12 meses de estructura | No comprometerse sin caja. |
| Eventos (`events.yaml → region`) | daños en todo el país | huracanes, sismos e inundaciones afectan una zona (centro al azar en el país, radio 50–400 km); fuera de ella la vulnerabilidad × 0,05–0,1 | Realismo (Chile mide 4.300 km); la prima del seguro sigue a nivel país (conservadora). |
| Potencia firme del almacenamiento (`power.yaml → almacenamiento_firme`) | crédito 0,85 a cualquier duración | × mín(1, horas/5) | Batería de 4 h en Chile: 165–230 kUSD/MW-año de ingresos brutos (antes 175–350). |

No se tocaron costos de equipos, permisos, precios ni probabilidades de los países: el juego no se hizo «gratis».

## Lectura de diseño
- La estrategia de desarrollador pequeño (desarrollar → PPA → vender RTB) es viable pero arriesgada: ≈ la mitad de las
  partidas fracasa porque un primer proyecto sin PPA o con un permiso rechazado consume la caja. Un jugador humano puede
  bajar el riesgo con equipo (abogado/social: más aprobaciones y plazos más cortos), socios y PPA corporativos.
- El agresivo gana mucho solo si sus primeras obras salen bien; la deuda al 80 % hace que un sobrecosto o un año seco lo
  quiebre.
- Ninguna IA domina: Solaris (agresiva) gana o quiebra; Meridian (fondo) es la más estable; EGESA y Vientos dependen de
  su primer proyecto.

## Límites
- Los bots son las reglas de la IA, no un jugador óptimo: subestiman lo que logra un humano (que puede elegir sitios,
  negociar socios y reaccionar antes a una crisis).
- 6 semillas × 15 años: la dispersión es grande; las cifras sirven para comparar estrategias, no como promedio exacto.
