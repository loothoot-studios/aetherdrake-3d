# PLAN MAESTRO — AETHERDRAKE: Islas del Éter

> **Documento Rector de Diseño de Juego**  
> **Versión:** 1.0.0  
> **Plataforma objetivo:** Web móvil 3D (Android gama media/alta, navegador Brave, 60 FPS en WebGL1)  
> **Género:** Gestión de islas flotantes, crianza genética y combate táctico 3v3 de dragones

---

## 1. Visión e Identidad Original

**AETHERDRAKE: Islas del Éter** sitúa al jugador como un **Archicriador** en un archipiélago suspendido sobre un mar de nubes tras la Fractura del Núcleo Etéreo. A diferencia de clones pasivos con tiempos artificiales punitivos, el juego prioriza:

1. **Sesiones móviles ágiles (2 a 5 minutos):** Recolección táctil inmediata, producción de comida escalonada y combates 3v3 dinámicos.
2. **Progresión real y transparente:** Cada nivel de dragón, mejora de hábitat y cruce genético tiene fórmulas claras y verificables sin muros *pay-to-win*.
3. **Estética 3D low-poly procedural:** Islas flotantes facetadas, arquitectura elemental y dragones ensamblados proceduralmente según sus genes, rareza y etapa evolutiva, manteniendo **60 FPS constantes** en Android sin modelos pesados.
4. **Progreso offline auténtico:** Toda economía, granja, cría, incubación y recarga de energía opera con marcas de tiempo reales (`Date.now()`).

---

## 2. Los 8 Elementos y Tabla de Fortalezas/Debilidades

Cada dragón posee entre **1 y 4 elementos**.
- El **Elemento Primario** (`elements[0]`) define su afinidad defensiva en combate y su paleta cromática principal.
- Todos sus elementos (`elements[]`) definen en qué Hábitats puede vivir y qué ataques elementales aprende.

### 2.1 Catálogo de Elementos

| ID | Elemento | Color Primario | Color Acento | Nv. Desbloqueo | Arquetipo de Estadísticas |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `tierra` | **Tierra** | `#8D6E48` | `#D4A359` | 1 | Tanque (HP alto, DEF alta, SPD baja) |
| `fuego` | **Fuego** | `#D94826` | `#FFB347` | 1 | Atacante físico/explosivo (ATK alto) |
| `agua` | **Agua** | `#1E88E5` | `#64D8CB` | 2 | Equilibrado / Resistente (HP y DEF estables) |
| `natura` | **Natura** | `#2E9E5B` | `#A4E869` | 4 | Sostenibilidad (HP alto, velocidad media) |
| `rayo` | **Rayo** | `#E6B800` | `#FFF176` | 7 | Velocista / Crítico (SPD y ATK altos) |
| `hielo` | **Hielo** | `#4FC3F7` | `#E1F5FE` | 11 | Control defensivo (DEF alta, buen ATK) |
| `metal` | **Metal** | `#78909C` | `#CFD8DC` | 15 | Fortaleza blindada (máxima DEF) |
| `eter` | **Éter** | `#8E44AD` | `#E066FF` | 20 | Maestro arcano (máximo ATK y SPD alta) |

### 2.2 Matriz 8×8 de Multiplicadores de Daño (Atacante → Defensor Primario)

Regla de equilibrio estricto: cada elemento es **fuerte (`2.0x`)** contra exactamente **2** elementos, **débil (`0.5x`)** al atacar a exactamente **2** elementos y **neutral (`1.0x`)** frente a los **4** restantes. La matriz es antisimétrica y libre de ciclos de 2 nodos.

| Atacante \ Defensor | Tierra | Fuego | Agua | Natura | Rayo | Hielo | Metal | Éter |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Tierra** | 1.0x | **2.0x** | 0.5x | 1.0x | **2.0x** | 1.0x | 0.5x | 1.0x |
| **Fuego** | 0.5x | 1.0x | 0.5x | **2.0x** | 1.0x | **2.0x** | 1.0x | 1.0x |
| **Agua** | **2.0x** | **2.0x** | 1.0x | 0.5x | 0.5x | 1.0x | 1.0x | 1.0x |
| **Natura** | 1.0x | 0.5x | **2.0x** | 1.0x | 1.0x | 0.5x | 1.0x | **2.0x** |
| **Rayo** | 0.5x | 1.0x | **2.0x** | 1.0x | 1.0x | 1.0x | **2.0x** | 0.5x |
| **Hielo** | 1.0x | 0.5x | 1.0x | **2.0x** | 1.0x | 1.0x | 0.5x | **2.0x** |
| **Metal** | **2.0x** | 1.0x | 1.0x | 1.0x | 0.5x | **2.0x** | 1.0x | 0.5x |
| **Éter** | 1.0x | 1.0x | 1.0x | 0.5x | **2.0x** | 0.5x | **2.0x** | 1.0x |

### 2.3 Resumen Rápido de Cobertura Elemental

| Elemento | Fuerte contra (`2.0x`) | Débil al defender (recibe `2.0x`) | Justificación Temática |
| :--- | :--- | :--- | :--- |
| **Tierra** | Fuego, Rayo | Agua, Metal | Sofoca llamas y descarga rayos; la erosión y el taladro la fracturan. |
| **Fuego** | Natura, Hielo | Agua, Tierra | Incinera flora y derrite hielo; el agua y la tierra lo extinguen. |
| **Agua** | Fuego, Tierra | Natura, Rayo | Apaga fuego y erosiona roca; las raíces la absorben y el rayo la electrifica. |
| **Natura** | Agua, Éter | Fuego, Hielo | Absorbe agua y drena energía etérea; vulnerable al fuego y las heladas. |
| **Rayo** | Agua, Metal | Tierra, Éter | Conduce a través del agua y el metal; la tierra lo aísla y el éter lo disipa. |
| **Hielo** | Natura, Éter | Fuego, Metal | Marchita la flora y cristaliza el éter; el calor lo funde y el acero lo quiebra. |
| **Metal** | Hielo, Tierra | Rayo, Éter | Tritura hielo y perfora roca; vulnerable a sobrecargas y desmaterialización. |
| **Éter** | Metal, Rayo | Natura, Hielo | Corroe materia densa y absorbe rayo; la vida lo consume y el frío lo solidifica. |

---

## 3. Sistema de 6 Rarezas (Común a Heroico)

| Código | Rareza | Color Badge | Elementos | Nv. Máx. Base | Mult. Stats | Mult. Oro/min | Tiempo Cría Base | Tiempo Incub. Base | XP Eclosión | Rasgos 3D Procedurales |
| :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `C` | **Común** | `#9E9E9E` | 1–2 | 20 | `1.00x` | `1.0x` | 5 min | 5 min | 40 | Cuerpo base, cuernos cortos, cola lisa |
| `R` | **Raro** | `#29B6F6` | 2 | 25 | `1.20x` | `1.5x` | 25 min | 20 min | 120 | Cresta dorsal baja, alas extendidas |
| `VR` | **Muy Raro** | `#AB47BC` | 2–3 | 30 | `1.42x` | `2.2x` | 1 h 30 m | 1 h | 320 | Cuernos curvos, placas en cola, detalle bicolor |
| `E` | **Épico** | `#FF9800` | 2–3 | 35 | `1.70x` | `3.4x` | 4 h | 3 h | 850 | Armadura pectoral, espinas dorsales, alas dobles |
| `L` | **Legendario** | `#FDD835` | 3–4 | 40 | `2.05x` | `5.2x` | 10 h | 8 h | 2.400 | Corona elemental, cristales incrustados, estela suave |
| `H` | **Heroico** | `#FF2E63` | 4 | 50 | `2.50x` | `8.0x` | 20 h | 16 h | 6.500 | Anillos orbitales de Éter, cresta real, núcleo luminoso |

### 3.1 Etapas Evolutivas Visuales 3D

Todos los dragones comparten 3 etapas morfológicas procedurales determinadas por su nivel actual:

- **Cría (Nv. 1–4):** Escala `0.55`, cabeza proporcionalmente mayor (`1.25x`), alas reducidas, animación de saltito rítmico.
- **Joven (Nv. 5–14):** Escala `0.80`, cuello alargado, alas operativas con aleteo suave, primeros ornamentos del elemento primario.
- **Adulto (Nv. 15+):** Escala `1.00`, morfología completa de especie, accesorios de rareza activos y flotación/postura majestuosa.

---

## 4. Loop Económico Completo

```mermaid
flowchart LR
    D["Dragones en Hábitats"] -->|"Generación pasiva (Date.now)"| O["Oro"]
    O -->|"Construir / Mejorar"| H["Hábitats e Islas"]
    O -->|"Sembrar recetas"| G["Granjas"]
    G -->|"Cosecha temporizada"| C["Comida"]
    C -->|"Alimentar dragones"| D
    D -->|"Escuadrón 3v3"| B["Combate (Campaña y Arena)"]
    B -->|"Oro, Comida, Gemas, Rango"| O
    B -->|"Hitos y Ligas"| GEM["Gemas"]
    H -->|"Construcción y Despeje"| XP["XP del Jugador"]
    D -->|"Eclosión"| XP
    G -->|"Cosecha"| XP
    XP -->|"Subir Nivel"| U["Desbloqueo de Elementos, Islas y Edificios"]
    GEM -->|"Acelerar / Slots Incubadora / Santuario"| H
```

### 4.1 Oro (`gold`)

- **Producción por dragón:**
  $$\text{Oro/min} = \text{baseGoldPerMin} \times \text{rarityGoldMult} \times (1 + 0.14 \times (\text{nivel} - 1))$$
- **Capacidad del Hábitat:** Cada hábitat acumula oro en su propio depósito interno (`storedGold`) hasta alcanzar `maxGoldCap`. Al llenarse, la producción de ese hábitat se pausa hasta que el jugador toque el hábitat para recolectar.
  - **Hábitat Nv. 1:** 2 dragones máx., capacidad base `1.500`–`15.000` (según elemento).
  - **Hábitat Nv. 2:** 3 dragones máx., capacidad `2.5x` base.
  - **Hábitat Nv. 3:** 4 dragones máx., capacidad `5.5x` base.
- **Indicador táctil:** Cuando un hábitat supera el `20%` de su capacidad, aparece un ícono flotante de moneda recolectable con un solo toque.
- **Sumideros de Oro:** Compra/mejora de Hábitats, compra de Granjas, cultivo de Comida, despeje de obstáculos en islas, desbloqueo de nuevas Islas y mejora de la Montaña/Santuario de Cría.

### 4.2 Comida (`food`)

Las **Granjas** (hasta 8 desbloqueables por nivel del jugador) producen comida invirtiendo Oro y tiempo real:

| ID Receta | Nombre | Nv. Jugador | Coste Oro | Duración | Producción Comida | XP |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `brote` | Brote Etéreo | 1 | 50 | 30 seg | 25 | 8 |
| `baya` | Baya Solar | 1 | 250 | 5 min | 135 | 25 |
| `raiz` | Raíz de Basalto | 4 | 1.500 | 30 min | 820 | 90 |
| `flor` | Flor de Bruma | 8 | 8.500 | 2 h | 4.800 | 320 |
| `fruto` | Fruto del Nexo | 14 | 45.000 | 6 h | 26.000 | 1.100 |
| `ambrosia` | Ambrosía Celeste | 22 | 220.000 | 12 h | 130.000 | 3.800 |

- **Regla de Alimentación:** Cada dragón requiere **4 raciones** para subir 1 nivel.
  $$\text{Coste por ración} = \lfloor 15 \times 1.26^{(\text{nivel} - 1)} \times \text{rarityFoodMult} \rfloor$$
  donde `rarityFoodMult`: `C=1.0`, `R=1.1`, `VR=1.25`, `E=1.45`, `L=1.7`, `H=2.0`.

### 4.3 Gemas (`gems`)

Moneda premium **100% obtenible jugando** sin dependencia de compras reales:

- **Fuentes:**
  - Subir de nivel de jugador: `+2` Gemas (Nv. 2–10), `+3` Gemas (Nv. 11–25), `+5` Gemas (Nv. 26+).
  - Completar nuevas especies en el Códice Dracónico: `+1` a `+15` según rareza.
  - Racha diaria de conexión (ciclo de 7 días): hasta `+18` Gemas por semana.
  - Recompensas de Jefes de Campaña y ascensos de Liga en la Arena.
- **Usos:**
  - **Acelerar temporizadores (Granja, Cría, Incubación, Despeje, Mejora):**
    $$\text{Gemas} = \max\left(1,\; \left\lceil \frac{\text{minutosRestantes}}{30} \right\rceil\right)$$
    *(Temporizadores menores a 2 minutos pueden acelerarse gratis como cortesía UX).*
  - **Expandir Torre de Incubación:** Slot 1 gratis; Slot 2 (`15` Gemas), Slot 3 (`45` Gemas), Slot 4 (`90` Gemas).
  - **Árbol de Cría (2.º centro de cría):** Desbloqueable en Nv. 12 (`60` Gemas) o vía hito de Campaña.
  - **Desbloqueo anticipado de Islas** (alternativa opcional al requisito de Oro + Nivel).

### 4.4 Experiencia (`xp`) y Progresión del Jugador

$$\text{XP requerida para nivel } L \to L+1 = \lfloor 100 \times L^{1.62} \rfloor$$

| Nivel Jugador | Hito de Desbloqueo | Máx. Hábitats | Máx. Granjas |
| :---: | :--- | :---: | :---: |
| **1** | Isla Alba, Tierra, Fuego, Montaña de Cría, Incubadora (1 slot) | 3 | 2 |
| **2** | Elemento Agua, Campaña Cap. 1 | 4 | 2 |
| **4** | Elemento Natura, Desbloqueo de Crianza (dragones Nv. 4+) | 6 | 3 |
| **5** | Isla Brasa, Arena de los Vientos (Ligas 3v3) | 8 | 3 |
| **7** | Elemento Rayo | 10 | 4 |
| **10** | Isla Coral, Mejora de Hábitats a Nv. 2 | 13 | 5 |
| **11** | Elemento Hielo | 14 | 5 |
| **12** | Árbol de Cría (segundo centro) | 15 | 5 |
| **15** | Elemento Metal, Santuario de Cría Nv. 2 | 18 | 6 |
| **16** | Isla Céfiro | 20 | 6 |
| **20** | Elemento Éter, Mejora de Hábitats a Nv. 3 | 24 | 7 |
| **23** | Isla Escarcha | 28 | 7 |
| **25** | Santuario de Cría Nv. 3 (habilita linaje Heroico por cruce) | 30 | 8 |
| **30** | Isla Nexo Etéreo | 36 | 8 |

### 4.5 Islas Flotantes Desbloqueables

Cada isla es una grilla lógica independiente sobre un bloque flotante 3D low-poly conectado por puentes de corriente etérea. Contiene obstáculos iniciales (árboles, rocas, cristales corruptos) que se despejan con Oro + tiempo corto (10 s a 15 min) otorgando XP.

| ID | Nombre | Nv. Req. | Coste Oro | Coste Alternativo Gemas | Grilla | Bioma Visual 3D |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| `isla_alba` | **Isla Alba** | 1 | Gratis | — | `12×12` | Pradera celeste, piedra caliza |
| `isla_brasa` | **Isla Brasa** | 5 | 15.000 | 25 | `14×14` | Basalto oscuro, vetas de magma |
| `isla_coral` | **Isla Coral** | 10 | 85.000 | 60 | `14×14` | Arena turquesa, arrecifes flotantes |
| `isla_cefiro` | **Isla Céfiro** | 16 | 350.000 | 120 | `16×16` | Ruinas doradas, pilares de viento |
| `isla_escarcha` | **Isla Escarcha** | 23 | 1.200.000 | 220 | `16×16` | Nieve facetada, cristales cian |
| `isla_nexo` | **Isla Nexo Etéreo** | 30 | 4.500.000 | 400 | `18×18` | Obsidiana violeta, monolitos rúnicos |

---

## 5. Reglas de Crianza Genética e Incubación

### 5.1 Requisitos de Cruce

1. Ambos progenitores (`parentA`, `parentB`) deben tener **Nivel ≥ 4**.
2. No pueden ser la misma instancia de dragón ni estar actualmente en otro cruce activo.
3. Un centro de cría (`Montaña de Cría` o `Árbol de Cría`) debe estar libre.

### 5.2 Algoritmo de Resolución Genética

1. **Pool Elemental:** Se combina el conjunto de elementos de ambos padres: `E_pool = unique(parentA.elements ∪ parentB.elements)`.
2. **Candidatos Válidos:** Se filtran todas las especies del catálogo `DRAGON_SPECIES` cuyos elementos son un subconjunto de `E_pool` (y para especies de 2+ elementos, al menos un elemento proviene de `parentA` y otro de `parentB` cuando ambos padres aportan diversidad).
3. **Techo de Rareza por Nivel de Padres y Santuario:**
   - Base: permite hasta rareza `VR`.
   - Padres promedio **Nv. ≥ 10** y Santuario Nv. 2: desbloquea `E`.
   - Padres promedio **Nv. ≥ 15** y ambos con ≥ 2 elementos (o rareza `E+`): desbloquea `L`.
   - Padres promedio **Nv. ≥ 20**, Santuario Nv. 3 y `|E_pool| ≥ 4`: desbloquea `H`.
4. **Cálculo de Pesos:**
   - Cada especie candidata recibe un peso base según su rareza: `C: 50`, `R: 28`, `VR: 14`, `E: 6`, `L: 2.2`, `H: 0.6`.
   - **Bonus por Nivel de Padres:** `+4%` de peso relativo a rarezas `VR+` por cada nivel promedio de los padres por encima de 10.
   - **Sistema Anti-Frustración (*Pity* de Esencia):** Cada cruce fallido que cumplía requisitos para `L` o `H` otorga `+1` punto de *Resonancia Genética* (`pityCounter`). Al acumular `12` puntos para `L` o `25` para `H`, la probabilidad se multiplica progresivamente hasta garantizar el resultado.
5. **Determinismo y Trazabilidad:** El resultado se resuelve al iniciar el cruce (permitiendo mostrar la duración exacta del temporizador), pero la especie se revela recién al transferir el huevo o eclosionar.

### 5.3 Flujo de Incubación y Eclosión

1. **Fase 1 — Cría (Montaña/Árbol):** Temporizador real `{ startedAt, durationMs, endsAt }`. Al llegar a `Date.now() >= endsAt`, el huevo queda listo para recoger.
2. **Fase 2 — Transferencia a Torre de Incubación:** Requiere al menos 1 slot libre (1 a 4 slots). Inicia el temporizador de incubación basado en `Date.now()`.
3. **Fase 3 — Eclosión:** Cuando `Date.now() >= endsAt`, el jugador elige:
   - **Colocar en Hábitat:** Lista los hábitats que acepten al menos uno de los elementos del dragón y tengan cupo libre. Otorga XP de eclosión y registra la especie en el Códice.
   - **Guardar en Almacén (Torre de Reserva):** Si no hay hábitat disponible, el dragón se conserva sin perderse hasta que el jugador construya o libere espacio.
   - **Vender Huevo:** Reembolsa Oro según rareza (`50%` del valor base de especie).

---

## 6. Sistema de Combate 3v3

### 6.1 Estructura de Batalla

- **Escuadrón:** 3 dragones activos del jugador vs. 3 dragones enemigos.
- **Orden de Turno:** Determinado por `SPD` (velocidad actual del dragón en pista).
- **Acciones por turno:**
  - Seleccionar 1 de hasta 4 ataques aprendidos (uno por cada elemento del dragón + ataque físico neutral).
  - **Cambiar dragón** (consume el turno actual para aprovechar ventaja elemental).

### 6.2 Fórmulas de Estadísticas y Daño

$$\text{HP} = \lfloor \text{baseHP} \times \text{rarityStatMult} \times (1 + 0.11 \times (\text{nivel} - 1)) \times \text{rankBonus} \rfloor$$
$$\text{ATK} = \lfloor \text{baseATK} \times \text{rarityStatMult} \times (1 + 0.09 \times (\text{nivel} - 1)) \times \text{rankBonus} \rfloor$$
$$\text{DEF} = \lfloor \text{baseDEF} \times \text{rarityStatMult} \times (1 + 0.08 \times (\text{nivel} - 1)) \times \text{rankBonus} \rfloor$$

$$\text{Daño} = \max\left(1,\; \left\lfloor \text{poderAtaque} \times \frac{\text{ATK}_{\text{atacante}}}{\text{DEF}_{\text{defensor}}} \times M_{\text{elem}} \times M_{\text{STAB}} \times M_{\text{crit}} \times \text{rand}(0.92, 1.08) \right\rfloor\right)$$

- $M_{\text{elem}} \in \{0.5, 1.0, 2.0\}$ según la Matriz 8×8 contra `defensor.elements[0]`.
- $M_{\text{STAB}} = 1.15$ si el elemento del ataque pertenece a `atacante.elements`, `1.0` en caso contrario.
- $M_{\text{crit}} = 1.50$ con probabilidad base `8%` (`14%` si atacante es `rayo`).
- `rankBonus` (maestría por combates ganados con ese dragón): `C=1.00`, `B=1.05`, `A=1.12`, `S=1.20`, `S+=1.28`.

### 6.3 Modos de Combate y Energía

- **Campaña del Archipiélago:** 6 capítulos (1 por isla), 6 nodos por capítulo (5 combates + 1 Jefe). Sin límite artificial estricto, progresión por dificultad real.
- **Arena de los Vientos (Ligas):** 6 Ligas (*Bronce, Plata, Oro, Platino, Diamante, Maestro*). Usa **Energía de Arena** (máx. 6 cargas; recarga 1 carga cada 20 minutos vía timestamp `Date.now()`).

---

## 7. Hoja de Ruta por Fases

| Fase | Objetivo Principal | Módulos Involucrados |
| :---: | :--- | :--- |
| **Fase 1** | Núcleo de datos, estado, reloj offline, persistencia y escena 3D base de Isla Alba a 60 FPS | `js/data/*`, `js/core/EventBus`, `TimeManager`, `StateStore`, `SaveManager`, `js/render/SceneManager`, `CameraController`, `IslandRenderer` |
| **Fase 2** | Construcción de hábitats/granjas, producción de oro/comida y HUD táctil base | `EconomyEngine`, `IslandEngine`, `BuildingRenderer`, `HUDController`, `BuildModal` |
| **Fase 3** | Dragones 3D procedurales, alimentación, etapas evolutivas y Códice | `DragonMeshFactory`, `DragonAnimator`, `DragonEngine`, `DragonDetailModal`, `CodexModal` |
| **Fase 4** | Crianza genética, Torre de Incubación y progreso offline completo | `BreedingEngine`, `BreedingModal`, `HatcheryModal`, `OfflineSummaryModal` |
| **Fase 5** | Combate 3v3 (Campaña y Arena), VFX procedurales livianos y Audio Web Audio API | `CombatEngine`, `CombatSceneRenderer`, `VFXPool`, `CombatHUD`, `js/audio/*` |
| **Fase 6** | Islas 2 a 6, balanceo final, telemetría FPS en Brave Android y pulido | Todos los módulos congelados + pruebas de estrés móvil |
