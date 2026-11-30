# Motor — pulido después de la Fase 6

Todo en `packages/sim` y `packages/data`. Solo se agregó API (campos opcionales, parámetros opcionales, comandos nuevos).
`SAVE_VERSION` sigue en 6 (los campos nuevos del estado son opcionales). Balance: `docs/BALANCE.md`.

## 1. Dificultad al crear partida
- `game.yaml`: `dificultades: [{ id, nombre, caja_usd, descripcion, supuesto }]` — `realista` 750 000, `normal` 1 200 000,
  `holgada` 3 000 000 — y `dificultad_defecto: normal`. `empresa_inicial.caja_usd` queda como respaldo.
- `gameData.game.dificultades` / `gameData.game.dificultad_defecto` (`@voltaje/data`); en el motor `SimConfig.difficulties`
  (`{ id, name, cashUsd, description }`) y `SimConfig.defaultDifficultyId`; `resolveDifficulty(config, id?)`.
- `createNewGame(config, { seed, companyName, difficultyId? })`: aplica la caja de la dificultad (id desconocido ⇒ la por
  defecto) y guarda `GameState.difficultyId` (opcional; las partidas anteriores no lo tienen). Las IA no cambian.

## 2. Ingresos de baterías
- `power.yaml → almacenamiento_firme.horas_plenas: 5`: el crédito firme del almacenamiento se reconoce a prorrata de su
  duración (`firmCredit(ctx, techId)`; 4 h ⇒ 0,85 × 0,8 = 0,68). Mismo cálculo en la operación, la economía y la previsión.
- Batería de 40 MW / 4 h en Chile (prueba en `test/polish.test.ts`): ingresos brutos 165–230 kUSD/MW-año (antes
  175–350), capacidad ≈ 65–80 kUSD/MW-año (< 60 % del total), arbitraje neto positivo. Referencia: CNE (potencia de
  suficiencia ≈ 8–9 USD/kW-mes), ELCC 4 h ≈ 80–90 %, Lazard LCOS 2024.

## 3. Pedidos de la UI de la Fase 5
- `WorldEventView.severity: 'leve' | 'moderado' | 'grave'` (`events.yaml → gravedad` o la del tipo: desastre, conflicto y
  salud graves; económico y social moderados; el resto leve; crisis petrolera y crisis cambiaria graves), `tone`
  (`'info' | 'bueno' | 'malo'`) y `region?`. `worldEventSeverity(ctx, defId, kind?)`.
- `SimEvent` `worldEvent`: `name`, `eventSeverity`, `region?`; `worldEventEnded`: `name`.
- Zona afectada: `events.yaml → region: { radio_km, fuera }` en huracán, terremoto, inundación y sequía.
  `WorldEventRegion = { lat, lon, radiusKm, countryCode }`: centro en una celda de tierra del país al azar (dentro de
  `zona` si el país la tiene, p. ej. Texas), con un flujo propio por evento (no altera el flujo `events`); sin grilla no
  hay zona. Los daños y los paros de obra fuera de la zona se multiplican por `fuera` (0,05–0,1); la sequía baja la
  hidrología de todo el país. `regionExposure`, `distanceKm`. `triggerWorldEvent(..., events, { region })` para pruebas.
- `selectPlantDispatch(state, ctx, projectId, { policy? })`: con una política candidata calcula plan, perfil horario y
  previsión sin tocar la partida (copia superficial del proyecto); `candidate: { policy, policyText, error? }`.
- `PlantDispatchView.forecastMonth?: MonthRevenueForecast` = ingresos previstos del mes en curso por fuente
  (`energyMwh, ppaUsd, spotUsd, capacityUsd, servicesUsd, purchasesUsd, chargeUsd, netUsd`), solo en operación. Sin el
  ruido diario ni fallas futuras (prueba: capacidad ±10 % y spot ±25 % del cierre real). Hidrógeno: no incluye la venta de H2.

## 4. Crédito puente de desarrollo (`finance/bridge.ts`)
- Datos: `markets.yaml → credito_puente` (tasa 14 %, comisión 2 %, límite mín(60 % del desarrollo invertido, 35 % del
  valor de venta), 36 meses, mínimo 100 kUSD).
- Solo proyectos en desarrollo con PPA firmado o contrato de licitación, fuera de venta. Intereses capitalizados cada mes
  (categoría `intereses_capitalizados`, sin caja); el saldo cuenta como deuda (`totalDebt`, balance). Se paga con la venta,
  al empezar la obra (`startConstruction` lo exige), al abandonar o al vencer (pago forzoso).
- Comandos `drawBridgeLoan {projectId, amountUsd}`, `repayBridgeLoan {projectId, amountUsd?}`; `bridgeQuote(state, ctx, p)`
  (disponible, monto máximo, límite, saldo, tasa, comisión, bloqueos); `Project.bridge?`. Eventos `bridgeLoanDrawn`,
  `bridgeLoanRepaid`.

## 5. Bots e IA (mismas reglas para todos)
Crédito puente antes de vender en crisis; venta si el plazo del PPA ya no alcanza o si no hay caja para construir un RTB
con PPA (quien vende proyectos); venta antes de que venza el puente; I+D y contratación solo con caja para la estructura.

## 6. Rendimiento
Suite completa ≈ 40 s (CPU de este entorno; balance con 21 partidas de 15 años). 10 años con 5 IA < 5 s.
