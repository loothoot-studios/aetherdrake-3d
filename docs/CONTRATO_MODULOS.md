# CONTRATO DE MÓDULOS — AETHERDRAKE: Islas del Éter

> **Documento Rector de Arquitectura e Interfaces**  
> **Versión:** 1.0.0  
> **Propósito:** Definir fronteras estrictas, firmas públicas, eventos y reglas de rendimiento para permitir desarrollo paralelo con múltiples agentes (`/swarm`) sin conflictos ni ediciones cruzadas.

---

## 1. Reglas Técnicas Obligatorias (NO NEGOCIABLES)

Todo código incorporado al proyecto DEBE cumplir estas cuatro reglas. Cualquier cambio que las viole se rechaza automáticamente.

### Regla 1 — Stack Gráfico y Presupuesto 60 FPS en Android (Brave)
- **Tecnología:** HTML5 + ES Modules nativos (sin bundler obligatorio) + **Three.js r128** (`three.module.js` vía `importmap` en `index.html`).
- **Contexto WebGL1 obligatorio:** Instanciar siempre `THREE.WebGL1Renderer` (nunca WebGL2) con:
  - `antialias: false` (o `true` solo si `devicePixelRatio <= 1.25`, configurable en `PerformanceTier`).
  - `powerPreference: 'high-performance'`.
  - `pixelRatio` limitado estrictamente a `Math.min(window.devicePixelRatio || 1, 1.5)`.
  - `shadowMap.enabled = false` (usar sombras proyectadas falsas con discos `MeshBasicMaterial` semitransparentes).
- **Presupuesto por frame (gama media Android @ 60 FPS, `< 16.6 ms`):**
  - Máximo **70 draw calls** en vista de isla y **45 draw calls** en escena de combate.
  - Máximo **35.000 triángulos** visibles simultáneamente.
  - Usar `THREE.InstancedMesh` para decoración repetitiva (árboles, rocas, pasto, monedas flotantes, partículas).
  - Usar únicamente `MeshLambertMaterial`, `MeshToonMaterial` o `MeshBasicMaterial` con *vertex colors*. **Prohibido** `MeshStandardMaterial`, `MeshPhysicalMaterial`, `PMREMGenerator` o `EffectComposer` post-processing.
  - **Cero asignaciones en caliente:** Prohibido instanciar `new THREE.Vector3()`, `new THREE.Matrix4()`, `new THREE.Color()` u objetos temporales dentro de `update(dt)` o `render()`. Reutilizar objetos pre-asignados a nivel de módulo.
  - Iluminación máxima: 1 `HemisphereLight` + 1 `DirectionalLight` (sin sombras dinámicas).

### Regla 2 — Cero CSS `backdrop-filter` ni `blur()`
- **Prohibición absoluta:** Ningún archivo `.css`, estilo inline ni SVG puede usar:
  - `backdrop-filter` / `-webkit-backdrop-filter`
  - `filter: blur(...)`
  - Sombras difusas gigantes (`box-shadow` con blur-radius `> 8px`) sobre elementos animados.
- **Alternativas aprobadas:** Fondos sólidos o translúcidos planos (`rgba(14, 21, 36, 0.94)`), bordes nítidos de `1px`–`2px`, gradientes lineales simples y animaciones exclusivamente sobre propiedades compuestas por GPU (`transform`, `opacity`).

### Regla 3 — Gráficos y Dragones 3D 100% Procedurales
- **Cero modelos externos:** Prohibido cargar `.glb`, `.gltf`, `.obj`, `.fbx` o imágenes de textura pesadas.
- Toda isla, hábitat, granja, montaña de cría, huevo y dragón se construye proceduralmente en `js/render/` usando primitivas livianas de Three.js (`IcosahedronGeometry`, `OctahedronGeometry`, `ConeGeometry`, `CylinderGeometry`, `BoxGeometry`) con caché compartida (`AssetPool.js`).
- Los dragones se ensamblan a partir de su descriptor genético (`speciesId`, `elements`, `rarity`, `stage: 'baby' | 'juvenile' | 'adult'`), reutilizando geometrías base escaladas y materiales cacheados por paleta elemental.

### Regla 4 — Persistencia Automática y Reloj Offline por Timestamps (`Date.now()`)
- **Fuente única de tiempo:** Ningún temporizador puede depender de `setInterval` o `dt` acumulado para avanzar progreso real. Todos los procesos temporizados almacenan timestamps absolutos en milisegundos UTC:
  ```js
  { startedAt: Number, durationMs: Number, endsAt: Number }
  ```
- **Progreso offline real:** Al iniciar o volver a primer plano (`visibilitychange`), `TimeManager` calcula `offlineDeltaMs = Math.max(0, Date.now() - state.meta.lastTickAt)` y ejecuta la liquidación exacta de:
  1. Oro acumulado en cada hábitat (topeado a `maxGoldCap`).
  2. Cosechas de granjas finalizadas.
  3. Crías e incubaciones finalizadas.
  4. Despejes de obstáculos y mejoras de edificios finalizadas.
  5. Recarga de energía de Arena.
- **Guardado automático:** `SaveManager` guarda en `localStorage` bajo clave versionada (`aetherdrake_save_v1`) + respaldo (`aetherdrake_save_v1_backup`) con debounce en mutaciones críticas (`1500 ms`), guardado periódico cada `15 s` y guardado síncrono obligatorio en `visibilitychange` (`hidden`) y `pagehide` (esencial en Brave Android).

---

## 2. Reglas de Dependencias entre Capas

La arquitectura es estrictamente unidireccional. Un módulo **NUNCA** puede importar de una capa prohibida:

```text
js/data/     ──▶ (NO importa nada; constantes y tablas puras)
js/core/     ──▶ Solo importa js/data/ y otros js/core/ (PROHIBIDO DOM y Three.js)
js/render/   ──▶ Importa 'three', js/data/, solo LECTURA de StateStore y EventBus (PROHIBIDO mutar estado o tocar DOM HUD)
js/ui/       ──▶ Importa js/data/, EventBus y comandos públicos de js/core/ (PROHIBIDO importar Three.js)
js/audio/    ──▶ Solo importa EventBus (Web Audio API procedural pura; PROHIBIDO Three.js y DOM)
js/main.js   ──▶ Único punto de ensamblaje que inicializa e inyecta las capas
```

---

## 3. Especificación de Módulos y Contratos Públicos

### 3.1 Capa `js/data/` (Datos Estáticos Inmutables)

| Archivo | Exportaciones Exactas | Responsabilidad |
| :--- | :--- | :--- |
| `js/data/elements.js` | `ELEMENTS` (map por id), `ELEMENT_IDS` (array de 8), `ELEMENT_MATRIX` (8×8), `getElementMultiplier(atkElem, defElem)` | Catálogo de los 8 elementos, colores hex, nivel de desbloqueo y matriz de daño. |
| `js/data/rarities.js` | `RARITIES` (`C`, `R`, `VR`, `E`, `L`, `H`), `RARITY_ORDER`, `getRarityConfig(code)` | Multiplicadores de stats, oro, comida, tiempos base, XP y nivel máximo por rareza. |
| `js/data/dragons.js` | `DRAGON_SPECIES` (catálogo inicial ≥ 32 especies cubriendo puros, híbridos, `E`, `L`, `H`), `MOVES` (ataques por elemento), `getSpeciesById(id)`, `getAllSpecies()` | Definición genética, stats base, rasgos 3D procedurales (`bodyShape`, `hornType`, `wingStyle`, `tailStyle`) y set de ataques. |
| `js/data/buildings.js` | `HABITAT_DEFS`, `FARM_RECIPES`, `SPECIAL_BUILDINGS`, `OBSTACLE_DEFS`, `getHabitatDef(elementId)` | Costes, dimensiones en grilla (`w × h`), capacidad de oro/dragones por nivel y recetas de granja. |
| `js/data/islands.js` | `ISLAND_DEFS` (6 islas flotantes), `getIslandDef(islandId)` | Dimensiones de grilla, bioma, paleta 3D, requisitos de desbloqueo y layout inicial de obstáculos. |
| `js/data/progression.js` | `PLAYER_UNLOCKS`, `ARENA_LEAGUES`, `CAMPAIGN_CHAPTERS`, `ECONOMY_CONSTANTS`, `getXpForNextLevel(level)`, `getFoodCostPerFeed(level, rarity)`, `getGemSkipCost(remainingMs)` | Curvas matemáticas centrales de XP, alimentación, aceleración por gemas, campaña y ligas. |

### 3.2 Capa `js/core/` (Lógica Pura y Estado — Cero DOM / Cero Three.js)

| Archivo | Exportaciones Exactas | Responsabilidad |
| :--- | :--- | :--- |
| `js/core/EventBus.js` | `eventBus` (`on(event, fn)`, `off(event, fn)`, `once(event, fn)`, `emit(event, payload)`) | Bus de eventos síncrono desacoplado entre todas las capas. |
| `js/core/StateStore.js` | `stateStore` (`getState()`, `initState(savedData)`, `mutate(fn, reason)`, `createInitialState()`) | Fuente única de verdad inmutable hacia afuera; gestiona el árbol de estado del jugador. |
| `js/core/TimeManager.js` | `TimeManager` (`now()`, `tick()`, `processOfflineProgress()`, `createTimer(durationMs)`, `getRemainingMs(timer)`, `isFinished(timer)`) | Reloj basado en `Date.now()`, liquidación offline y verificación de timers completados. |
| `js/core/SaveManager.js` | `SaveManager` (`load()`, `save(force)`, `scheduleSave()`, `exportSaveString()`, `importSaveString(str)`, `resetSave()`, `bindLifecycleHooks()`) | Persistencia automática en `localStorage` con validación de versión, respaldo y hooks de Brave Android. |
| `js/core/EconomyEngine.js` | `EconomyEngine` (`canAfford(cost)`, `spend(cost)`, `grant(rewards)`, `addXp(amount)`, `collectHabitatGold(buildingUid)`, `collectAllGold()`, `startFarmCrop(buildingUid, recipeId)`, `harvestFarm(buildingUid)`, `skipTimerWithGems(timerRef)`) | Operaciones de Oro, Comida, Gemas, XP, subida de nivel del jugador, recolección y granjas. |
| `js/core/IslandEngine.js` | `IslandEngine` (`unlockIsland(islandId, useGems)`, `canPlaceBuilding(islandId, gx, gz, w, h)`, `placeBuilding(islandId, type, defId, gx, gz)`, `moveBuilding(buildingUid, gx, gz)`, `upgradeBuilding(buildingUid)`, `startClearObstacle(islandId, obstacleUid)`, `completeClearObstacle(islandId, obstacleUid)`) | Gestión espacial de grillas, colocación/movimiento de edificios, desbloqueo de islas y despeje. |
| `js/core/DragonEngine.js` | `DragonEngine` (`createDragonInstance(speciesId)`, `feedDragon(dragonUid)`, `assignDragonToHabitat(dragonUid, habitatUid)`, `moveDragonToStorage(dragonUid)`, `sellDragon(dragonUid)`, `getDragonStats(dragonUid)`, `getDragonStage(level)`, `getGoldPerMinute(dragonUid)`) | Ciclo de vida de instancias de dragones, cálculo de stats/etapas, alimentación y asignación a hábitats. |
| `js/core/BreedingEngine.js` | `BreedingEngine` (`getBreedCandidates(parentAUid, parentBUid)`, `startBreeding(centerUid, parentAUid, parentBUid)`, `collectEggToHatchery(centerUid)`, `hatchEgg(eggUid, targetHabitatUid)`, `sellEgg(eggUid)`, `unlockHatcherySlot()`) | Algoritmo genético, probabilidades, contador *pity*, Montaña/Árbol de Cría y Torre de Incubación. |
| `js/core/CombatEngine.js` | `CombatEngine` (`startCampaignBattle(chapterId, nodeId, teamUids)`, `startArenaBattle(teamUids)`, `executeMove(moveIndex)`, `switchActiveDragon(slotIndex)`, `fleeBattle()`, `getBattleSnapshot()`, `getArenaEnergy()`) | Motor por turnos 3v3, cálculo de daño elemental/STAB/crítico, IA enemiga y entrega de recompensas. |

### 3.3 Capa `js/render/` (Three.js r128 WebGL1 — 100% Procedural)

| Archivo | Exportaciones Exactas | Responsabilidad |
| :--- | :--- | :--- |
| `js/render/AssetPool.js` | `assetPool` (`getGeometry(key, factoryFn)`, `getMaterial(key, factoryFn)`, `disposeAll()`) | Caché global de geometrías y materiales compartidos para minimizar memoria y draw calls. |
| `js/render/SceneManager.js` | `SceneManager` (`init(canvas)`, `setMode('island' \| 'combat')`, `startLoop()`, `stopLoop()`, `resize()`, `getPerformanceStats()`) | Configuración estricta de `WebGL1Renderer`, luces livianas, cielo degradado, loop `requestAnimationFrame` con delta acotado y monitoreo FPS. |
| `js/render/CameraController.js` | `CameraController` (`init(camera, domElement)`, `focusIsland(islandId)`, `focusPoint(x, z)`, `setPlacementMode(active)`, `update(dt)`) | Cámara isométrica/perspectiva suave optimizada para gestos táctiles Android (pan 1 dedo, pinch zoom 2 dedos, raycasting para tap). |
| `js/render/IslandRenderer.js` | `IslandRenderer` (`syncIslands(state)`, `renderIsland(islandDef)`, `setGridOverlay(islandId, visible, previewRect)`, `pickGridCell(ndcX, ndcY)`) | Generación procedural de islas flotantes facetadas, nubes instanciadas, obstáculos (`InstancedMesh`) y puentes etéreos. |
| `js/render/BuildingRenderer.js` | `BuildingRenderer` (`syncBuildings(state)`, `getBuildingMesh(uid)`, `pickBuilding(ndcX, ndcY)`, `update(dt)`) | Generación procedural de hábitats por elemento (niveles 1–3), granjas con estados de cultivo, Montaña de Cría y Torre de Incubación con huevos visibles. |
| `js/render/DragonMeshFactory.js` | `DragonMeshFactory` (`buildDragonMesh(speciesDef, stage)`, `buildEggMesh(speciesDef)`) | Ensamblaje procedural liviano de dragones (cuerpo, cabeza, alas, cola, cuernos, ornamentos por rareza y etapa) y huevos elementales. |
| `js/render/DragonAnimator.js` | `DragonAnimator` (`syncDragons(state)`, `update(dt)`, `playFeedEffect(dragonUid)`) | Animación procedural sin *skinning* pesado (aleteo, respiración, órbita/caminata dentro del hábitat, rebote de crías). |
| `js/render/CombatSceneRenderer.js` | `CombatSceneRenderer` (`enterBattle(snapshot)`, `playTurnAnimation(turnEvent)`, `exitBattle()`, `update(dt)`) | Arena flotante 3v3 dedicada, posicionamiento de equipos y animaciones de ataque/cambio/derrota. |
| `js/render/VFXPool.js` | `VFXPool` (`init(scene)`, `spawnBurst(type, position, colorHex)`, `spawnProjectile(from, to, colorHex, onHit)`, `update(dt)`) | Pool fijo de partículas `InstancedMesh` (cero GC en combate/recolección/subida de nivel). |

### 3.4 Capa `js/ui/` (Interfaz Móvil DOM — Cero `backdrop-filter` / `blur()`)

| Archivo | Exportaciones Exactas | Responsabilidad |
| :--- | :--- | :--- |
| `js/ui/UIManager.js` | `UIManager` (`init()`, `openModal(modalId, props)`, `closeModal()`, `showToast(message, type)`) | Orquestador central de modales (uno activo a la vez), notificaciones toast y delegación de eventos. |
| `js/ui/HUDController.js` | `HUDController` (`init(rootEl)`, `renderResources(state)`, `renderIslandSwitcher(state)`, `renderActionDock()`) | Barra superior (Oro, Comida, Gemas, Nivel/XP), selector rápido de islas y dock inferior táctil (Construir, Cría, Dragones, Combate, Códice). |
| `js/ui/FloatingIndicators.js` | `FloatingIndicators` (`init(layerEl)`, `updatePositions(camera, projections)`) | Indicadores 2D ligeros sobre edificios (moneda lista, granja lista, huevo listo, barra de temporizador) mediante `transform: translate3d()`. |
| `js/ui/BuildModal.js` | `BuildModal` (`render(props)`) | Catálogo de construcción (Hábitats, Granjas, Especiales) y activación del modo colocación en grilla. |
| `js/ui/BuildingInspectorModal.js` | `BuildingInspectorModal` (`render({ buildingUid })`) | Panel contextual al tocar Hábitat (recolectar, ver dragones, mejorar, mover), Granja (elegir receta, acelerar) u Obstáculo (despejar). |
| `js/ui/DragonDetailModal.js` | `DragonDetailModal` (`render({ dragonUid })`) | Ficha del dragón: stats, elementos, botón Alimentar (`x1` / `x4`), mover de hábitat, vender, rango de combate. |
| `js/ui/BreedingModal.js` | `BreedingModal` (`render({ centerUid })`) | Selección de progenitores, vista previa de posibles resultados/probabilidades, inicio de cría y aceleración por gemas. |
| `js/ui/HatcheryModal.js` | `HatcheryModal` (`render()`) | Gestión de slots de la Torre de Incubación, timers en vivo, eclosión con destino (Hábitat/Almacén/Vender) y compra de slots. |
| `js/ui/CombatHUD.js` | `CombatHUD` (`render(snapshot)`, `showResult(result)`) | Interfaz de combate 3v3: barras de HP, efectividad elemental visible en cada botón de ataque (`2x` / `0.5x`), botón de cambio y resumen de botín. |
| `js/ui/CodexModal.js` | `CodexModal` (`render()`) | Libro de colección de especies descubiertas, filtros por elemento/rareza y reclamo de recompensas de Gemas. |
| `js/ui/OfflineSummaryModal.js` | `OfflineSummaryModal` (`render(summary)`) | Modal de bienvenida al regresar tras `≥ 60 s` offline mostrando oro acumulado, cosechas, huevos listos y energía recargada. |

### 3.5 Capa `js/audio/` (Audio Procedural Web Audio API)

| Archivo | Exportaciones Exactas | Responsabilidad |
| :--- | :--- | :--- |
| `js/audio/AudioManager.js` | `AudioManager` (`init()`, `unlockOnUserGesture()`, `setMuted(muted)`, `setVolume(vol)`, `playSfx(sfxId)`) | Motor Web Audio API puro (cero archivos externos); sintetiza chimes de oro, cría, eclosión, golpes elementales, victoria y UI clicks al escuchar `EventBus`. |

---

## 4. Catálogo Oficial de Eventos (`EventBus`)

Ningún módulo debe inventar eventos fuera de este catálogo sin actualizar primero este contrato.

| Evento | Emisor | Suscriptores | Payload |
| :--- | :--- | :--- | :--- |
| `state:loaded` | `StateStore` | `SceneManager`, `HUDController`, `IslandRenderer`, `BuildingRenderer`, `DragonAnimator` | `{ state }` |
| `state:mutated` | `StateStore` | `SaveManager`, `HUDController` | `{ reason, state }` |
| `time:offline_settled` | `TimeManager` | `UIManager`, `HUDController`, `BuildingRenderer` | `{ offlineMs, goldReady, cropsFinished, breedingsFinished, eggsReady, energyGained }` |
| `time:timer_completed` | `TimeManager` | `BuildingRenderer`, `FloatingIndicators`, `AudioManager`, `UIManager` | `{ kind, targetUid }` |
| `economy:resources_changed` | `EconomyEngine` | `HUDController`, `AudioManager` | `{ delta, resources }` |
| `economy:gold_collected` | `EconomyEngine` | `VFXPool`, `AudioManager`, `HUDController` | `{ buildingUid, amount, worldPos }` |
| `player:level_up` | `EconomyEngine` | `UIManager`, `AudioManager`, `HUDController`, `VFXPool` | `{ newLevel, gemsReward, unlocks }` |
| `island:unlocked` | `IslandEngine` | `IslandRenderer`, `CameraController`, `HUDController`, `AudioManager` | `{ islandId }` |
| `building:placed` | `IslandEngine` | `BuildingRenderer`, `AudioManager`, `VFXPool` | `{ building }` |
| `building:upgraded` | `IslandEngine` | `BuildingRenderer`, `AudioManager`, `VFXPool` | `{ building }` |
| `building:moved` | `IslandEngine` | `BuildingRenderer` | `{ building }` |
| `obstacle:cleared` | `IslandEngine` | `IslandRenderer`, `AudioManager`, `VFXPool` | `{ islandId, obstacleUid, xpReward }` |
| `dragon:fed` | `DragonEngine` | `DragonAnimator`, `VFXPool`, `AudioManager`, `DragonDetailModal` | `{ dragonUid, leveledUp, newLevel, newStage }` |
| `dragon:assigned` | `DragonEngine` | `DragonAnimator`, `BuildingRenderer` | `{ dragonUid, habitatUid }` |
| `breeding:started` | `BreedingEngine` | `BuildingRenderer`, `AudioManager` | `{ centerUid, breedingJob }` |
| `egg:moved_to_hatchery` | `BreedingEngine` | `BuildingRenderer`, `AudioManager` | `{ egg }` |
| `egg:hatched` | `BreedingEngine` | `DragonAnimator`, `VFXPool`, `AudioManager`, `UIManager` | `{ dragon, isNewSpecies }` |
| `combat:started` | `CombatEngine` | `SceneManager`, `CombatSceneRenderer`, `CombatHUD`, `AudioManager` | `{ snapshot }` |
| `combat:turn_resolved` | `CombatEngine` | `CombatSceneRenderer`, `VFXPool`, `CombatHUD`, `AudioManager` | `{ turnLog, snapshot }` |
| `combat:ended` | `CombatEngine` | `SceneManager`, `CombatHUD`, `AudioManager`, `EconomyEngine` | `{ victory, rewards, mode }` |
| `render:building_tapped` | `CameraController` | `UIManager`, `EconomyEngine` | `{ buildingUid, worldPos }` |
| `render:obstacle_tapped` | `CameraController` | `UIManager` | `{ islandId, obstacleUid }` |
| `render:grid_tapped` | `CameraController` | `IslandEngine`, `BuildModal` | `{ islandId, gx, gz }` |
| `ui:placement_mode_changed` | `UIManager` | `CameraController`, `IslandRenderer` | `{ active, defId, w, h }` |

---

## 5. Esquema Raíz del Estado Persistente (`aetherdrake_save_v1`)

```json
{
  "version": 1,
  "meta": {
    "createdAt": 0,
    "lastTickAt": 0,
    "lastSavedAt": 0,
    "settings": { "muted": false, "volume": 0.7, "quality": "auto" }
  },
  "player": {
    "level": 1,
    "xp": 0,
    "gold": 500,
    "food": 200,
    "gems": 25,
    "arenaEnergy": { "current": 6, "max": 6, "lastRegenAt": 0 },
    "dailyStreak": { "day": 1, "lastClaimDate": "" },
    "pity": { "legendary": 0, "heroic": 0 }
  },
  "islands": {
    "isla_alba": { "unlocked": true, "obstacles": [] }
  },
  "buildings": {},
  "dragons": {},
  "hatchery": { "maxSlots": 1, "eggs": [] },
  "storageDragonUids": [],
  "codex": { "discoveredSpecies": [], "claimedRewards": [] },
  "campaign": { "clearedNodes": [] },
  "arena": { "leagueIndex": 0, "points": 0, "wins": 0 }
}
```

---

## 6. Protocolo de Trabajo en Paralelo (`/swarm`)

Para que múltiples agentes trabajen en paralelo sin pisar archivos ajenos:

1. **Propiedad exclusiva por archivo:** Cada agente asignado a un módulo (ej. `js/data/*` o `js/render/*`) SOLO puede crear o editar archivos bajo su lista asignada.
2. **Prohibición de modificar módulos `CONGELADO`:** Un módulo marcado como `CONGELADO` solo puede abrirse mediante decisión explícita del coordinador actualizando primero este documento.
3. **Mocks contra el contrato:** Durante el desarrollo paralelo, si una capa depende de otra aún en progreso (ej. `js/ui/` esperando `js/core/`), el agente programa estrictamente contra las firmas y eventos definidos en las Secciones 3 y 4.
4. **Cierre de módulo:** Al terminar un archivo, el agente verifica cumplimiento de las 4 Reglas Técnicas Obligatorias (Sección 1) y notifica al coordinador para cambiar su estado a `CONGELADO`.

---

## 7. Tabla de Estado de Módulos

> **Estados válidos:**
> - `ABIERTO` — Disponible para creación o edición dentro de su fase asignada.
> - `CONGELADO` — Contrato/implementación cerrada; prohibido editar sin autorización del arquitecto coordinador.

| Capa / Ruta | Archivo | Fase | Estado | Dependencias Permitidas |
| :--- | :--- | :---: | :---: | :--- |
| **Docs** | `docs/PLAN_MAESTRO.md` | 0 | `CONGELADO` | — |
| **Docs** | `docs/CONTRATO_MODULOS.md` | 0 | `CONGELADO` | — |
| **Base** | `index.html` | 0–1 | `CONGELADO` | `css/base.css`, `js/main.js`, importmap Three.js r128 |
| **Base** | `css/base.css` | 0–1 | `CONGELADO` | Ninguna (regla cero blur/backdrop-filter) |
| **Base** | `js/main.js` | 1 | `CONGELADO` | Ensamblaje de todas las capas |
| **`js/data/`** | `js/data/elements.js` | 1 | `CONGELADO` | Ninguna |
| **`js/data/`** | `js/data/rarities.js` | 1 | `CONGELADO` | Ninguna |
| **`js/data/`** | `js/data/dragons.js` | 1 | `CONGELADO` | `elements.js`, `rarities.js` |
| **`js/data/`** | `js/data/buildings.js` | 1 | `CONGELADO` | `elements.js` |
| **`js/data/`** | `js/data/islands.js` | 1 | `CONGELADO` | `buildings.js` |
| **`js/data/`** | `js/data/progression.js` | 1 | `CONGELADO` | `elements.js`, `rarities.js`, `islands.js` |
| **`js/core/`** | `js/core/EventBus.js` | 1 | `CONGELADO` | Ninguna |
| **`js/core/`** | `js/core/StateStore.js` | 1 | `CONGELADO` | `js/data/*`, `EventBus.js` |
| **`js/core/`** | `js/core/TimeManager.js` | 1 | `CONGELADO` | `js/data/*`, `EventBus.js`, `StateStore.js` |
| **`js/core/`** | `js/core/SaveManager.js` | 1 | `CONGELADO` | `EventBus.js`, `StateStore.js`, `TimeManager.js` |
| **`js/core/`** | `js/core/EconomyEngine.js` | 1–2 | `CONGELADO` | `js/data/*`, `EventBus.js`, `StateStore.js`, `TimeManager.js` |
| **`js/core/`** | `js/core/IslandEngine.js` | 1–2 | `CONGELADO` | `js/data/*`, `EventBus.js`, `StateStore.js`, `TimeManager.js`, `EconomyEngine.js` |
| **`js/core/`** | `js/core/DragonEngine.js` | 3 | `ABIERTO` | `js/data/*`, `EventBus.js`, `StateStore.js`, `EconomyEngine.js` |
| **`js/core/`** | `js/core/BreedingEngine.js` | 4 | `ABIERTO` | `js/data/*`, `EventBus.js`, `StateStore.js`, `TimeManager.js`, `DragonEngine.js`, `EconomyEngine.js` |
| **`js/core/`** | `js/core/CombatEngine.js` | 5 | `ABIERTO` | `js/data/*`, `EventBus.js`, `StateStore.js`, `TimeManager.js`, `DragonEngine.js`, `EconomyEngine.js` |
| **`js/render/`** | `js/render/AssetPool.js` | 1 | `CONGELADO` | `three` |
| **`js/render/`** | `js/render/SceneManager.js` | 1 | `CONGELADO` | `three`, `EventBus.js`, `AssetPool.js` |
| **`js/render/`** | `js/render/CameraController.js` | 1 | `CONGELADO` | `three`, `EventBus.js` |
| **`js/render/`** | `js/render/IslandRenderer.js` | 1 | `CONGELADO` | `three`, `js/data/*`, `EventBus.js`, `AssetPool.js` |
| **`js/render/`** | `js/render/BuildingRenderer.js` | 1–2 | `CONGELADO` | `three`, `js/data/*`, `EventBus.js`, `AssetPool.js` |
| **`js/render/`** | `js/render/DragonMeshFactory.js` | 3 | `ABIERTO` | `three`, `js/data/*`, `AssetPool.js` |
| **`js/render/`** | `js/render/DragonAnimator.js` | 3 | `ABIERTO` | `three`, `js/data/*`, `EventBus.js`, `DragonMeshFactory.js` |
| **`js/render/`** | `js/render/CombatSceneRenderer.js` | 5 | `ABIERTO` | `three`, `EventBus.js`, `AssetPool.js`, `DragonMeshFactory.js`, `VFXPool.js` |
| **`js/render/`** | `js/render/VFXPool.js` | 5 | `ABIERTO` | `three`, `AssetPool.js` |
| **`js/ui/`** | `js/ui/UIManager.js` | 1–2 | `CONGELADO` | `EventBus.js` |
| **`js/ui/`** | `js/ui/HUDController.js` | 1–2 | `CONGELADO` | `js/data/*`, `EventBus.js`, `StateStore.js`, `UIManager.js` |
| **`js/ui/`** | `js/ui/FloatingIndicators.js` | 1–2 | `CONGELADO` | `EventBus.js`, `StateStore.js`, `TimeManager.js` |
| **`js/ui/`** | `js/ui/BuildModal.js` | 1–2 | `CONGELADO` | `js/data/*`, `StateStore.js`, `IslandEngine.js`, `UIManager.js` |
| **`js/ui/`** | `js/ui/BuildingInspectorModal.js` | 1–2 | `CONGELADO` | `js/data/*`, `StateStore.js`, `EconomyEngine.js`, `IslandEngine.js`, `UIManager.js` |
| **`js/ui/`** | `js/ui/DragonDetailModal.js` | 3 | `ABIERTO` | `js/data/*`, `StateStore.js`, `DragonEngine.js`, `UIManager.js` |
| **`js/ui/`** | `js/ui/BreedingModal.js` | 4 | `ABIERTO` | `js/data/*`, `StateStore.js`, `BreedingEngine.js`, `UIManager.js` |
| **`js/ui/`** | `js/ui/HatcheryModal.js` | 4 | `ABIERTO` | `js/data/*`, `StateStore.js`, `BreedingEngine.js`, `UIManager.js` |
| **`js/ui/`** | `js/ui/OfflineSummaryModal.js` | 1–4 | `CONGELADO` | `UIManager.js` |
| **`js/ui/`** | `js/ui/CombatHUD.js` | 5 | `ABIERTO` | `js/data/*`, `EventBus.js`, `CombatEngine.js`, `UIManager.js` |
| **`js/ui/`** | `js/ui/CodexModal.js` | 3 | `ABIERTO` | `js/data/*`, `StateStore.js`, `EconomyEngine.js`, `UIManager.js` |
| **`js/audio/`** | `js/audio/AudioManager.js` | 5 | `ABIERTO` | `EventBus.js` |
