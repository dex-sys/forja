# Plan de sprints, DoR, DoD y riesgos

> **Estado:** v1.0 · **aprobado por el PO el 2026-12-12**

## 1. Cadencia y ceremonias

- **Duración:** cada sprint se cierra por **objetivo cumplido y review con el PO**, no por
  calendario, porque el equipo de desarrollo es un agente que trabaja por sesiones. La
  velocidad se mide en puntos terminados (que cumplen la DoD) por sprint.
  *(Si prefieres sprints de calendario, por ejemplo de 1 semana, se cambia aquí.)*
- **Planning:** el PO aprueba el objetivo y el sprint backlog. Las historias se refinan hasta
  cumplir la DoR.
- **Seguimiento:** el tablero de GitHub (To do / In progress / Review / Done) más una nota
  breve en `docs/sprints/sprint-N.md` al terminar cada historia: qué se hizo, qué queda y
  bloqueos.
- **Review:** demo del incremento **ejecutable** (AppImage de la release etiquetada), hecha
  **solo con teclado**, capturas de cada pantalla con autocrítica frente al design system, y
  comparativa con jadx-gui (CE-1). El PO acepta o rechaza cada historia.
- **Retrospectiva:** qué fue bien, qué mejorar y 1–3 acciones concretas para el siguiente
  sprint. Velocidad real frente a la planificada.

## 2. Definition of Ready (una historia entra en un sprint si…)

1. Sigue el formato "Como [rol] quiero [algo] para [valor]".
2. Tiene **criterios de aceptación verificables**: cada uno se puede comprobar con un test o
   una demo.
3. Está **estimada** y vale ≤ 8 puntos (si no, se divide).
4. Sus dependencias están resueltas o planificadas antes dentro del mismo sprint.
5. Si tiene UI: los tokens y componentes que necesita existen en el design system, o la
   historia incluye crearlos, y hay una maqueta o referencia visual aprobada.
6. El PO la ha priorizado.

## 3. Definition of Done (común a todas las historias)

- [ ] Los criterios de aceptación se cumplen y se pueden **demostrar en el build de `main`**.
- [ ] El código está **revisado**: PR con descripción, checklist de la DoD y revisión
  automática (`/code-review`, **una pasada** por PR). Sus hallazgos **críticos** (ver 3.1) se
  corrigen en el PR, cada uno con su prueba y sin otra pasada sobre los arreglos; los **no
  críticos** se documentan en una issue de mantenimiento.
- [ ] Hay **tests donde aportan**: unitarios en el motor, el protocolo y la lógica; de
  contrato si se toca el adaptador de jadx; e2e si cambia un flujo principal.
- [ ] La **CI está en verde**: build, lint, tipos, tests, e2e sin red y licencias.
- [ ] **No rompe nada anterior**: el smoke e2e y la suite de contrato pasan.
- [ ] **Revisado contra el design system**: capturas en el PR; solo tokens, sin valores
  sueltos; foco visible; contraste AA; `prefers-reduced-motion` respetado; usable con
  teclado.
- [ ] Está **documentado**: docs, ADR si hay una decisión nueva, CHANGELOG y atajos nuevos
  en la hoja de atajos.
- [ ] **Sin red ni licencias nuevas problemáticas**: cualquier dependencia nueva está
  revisada (licencia y que no use red).
- [ ] Commits con **Conventional Commits**; la rama de la historia se fusiona por PR a
  `main`.

### 3.1 Defectos críticos y cola de mantenimiento

Decisión del PO (2026-12-17). Un defecto, lo encuentre la revisión, una prueba o el uso, es
**crítico** si cumple al menos una de estas condiciones:

- incumple un criterio de aceptación de la historia o un requisito no funcional: privacidad y
  cero red, seguridad, licencias o accesibilidad básica (foco visible, uso con teclado);
- pierde o corrompe datos del usuario, o cuelga la app o el motor;
- deja inservible una función principal sin un camino alternativo;
- rompe algo que ya funcionaba: una regresión, también la que mete el propio PR.

Un defecto crítico se corrige en el PR, o en una historia del sprint si es anterior al PR.
Cualquier otro es **no crítico**: un caso límite con alternativa sencilla, un detalle de
pulido o un comportamiento mejorable que no incumple ningún criterio. Ese no se arregla en el
PR. Se abre una **issue de mantenimiento**:

- con el formulario "Defecto no crítico (mantenimiento)": dónde se encontró, qué pasa, pasos,
  qué debería pasar, causa, arreglo propuesto con la prueba que lo cubriría, y por qué no es
  crítico;
- con las etiquetas `type:bug` y `mantenimiento`, y su épica;
- **sin milestone**: no entra en ningún sprint. Va al tablero en *To do* y el PO la asigna
  fuera de los sprints, como tarea de mantenimiento;
- enlazada desde el PR donde se encontró, en su apartado de deuda conocida.

Si dudas de que un defecto sea crítico, lo decide el PO.

## 4. Plan de los sprints

### Sprint 1: Esqueleto andante y lectura (55 pts)

**Objetivo:** *"Abro un APK real desde el AppImage descargado y leo cualquier clase
decompilada en un visor que ya se ve mejor que jadx-gui."*

| Historia | Pts |
|---|---|
| S1-01 Repositorio y gobierno · S1-02 CI | 3 + 3 |
| S1-03 Spike del puente (timebox) | 2 |
| S1-04 Motor: JSON-RPC y ciclo de vida · S1-05 Motor: abrir APK, árbol y código | 5 + 5 |
| S1-06 Design system v1 · S1-07 Shell endurecida | 5 + 5 |
| S1-08 Abrir APK · S1-09 Árbol · S1-10 Vista de código | 3 + 8 + 8 |
| S1-12 Pipeline de release (con cero red mínimo en CI) | 5 |
| S1-13 Fuente JetBrains Mono (añadida por el PO el 2026-12-14) | 2 |
| S1-14 El foco pasa al código al abrir una clase (decisión del PO del 2026-12-14) | 1 |

> **Cambio del PO (2026-12-14):** S1-11 (e2e sin red, 3 pts) pasa al final del Sprint 2, para
> probar de punta a punta los dos sprints. Hasta entonces, S1-12 comprueba en CI que el AppImage
> funciona sin red (RNF-16).

**Antes de picar código (inception, dentro del S1):**

1. El PO aprueba este borrador: visión, RF/RNF, ADRs y plan.
2. Design system en papel: tokens y 2 pantallas maquetadas (bienvenida y vista principal
   con árbol y código), en HTML estático para verlas tal como se renderizan. El PO las
   aprueba.
3. Se crea el repo público `dex-sys/forja` (Apache-2.0), con milestones, tablero y los issues
   del backlog.

**Release:** `v0.1.0` (AppImage), con `SHA256SUMS` y atestación de procedencia. En cuanto se
publique: review y retro del Sprint 1 (decisión del PO del 2026-12-14; S2-01 no se adelanta).

> **Aviso sobre la capacidad:** la velocidad del S1 es desconocida y 55 puntos es una carga
> alta. Si a mitad del sprint vamos por detrás, las primeras en salir (de vuelta al backlog
> y con tu OK) son el filtro del árbol (parte de S1-09) y la medición AOT (parte de S1-12).
> El walking skeleton no se recorta.
>
> *Actualización 2026-12-12 (spike S1-03):* la medición AOT sale del S1-12 y pasa al
> S3-08, porque no mejora el arranque y solo acelera `load()` un 10–15 %.

### Sprint 2: Navegar y ver el flujo (69 Must + 5 Should + 8 Could)

**Objetivo:** *"Sigo el rastro de cualquier símbolo (definición, usos, búsqueda, smali y
recursos) sin tocar el ratón, y veo el flujo de un método como en IDA."*

Historias S2-01 a S2-05, S2-07 a S2-10, S2-12, S2-20 (miembros en el árbol) y S2-21
(homoglifos, aprobada por el PO el 2026-12-14), y la épica E10
(grafos): S2-15 a S2-17 (Must), S2-18 (Should) y S2-19 (Could). Al final, S1-11: las pruebas
e2e sin red de los dos sprints (5 pts, movida desde el S1 el 2026-12-14). **Release:** `v0.2.0`.

> **Cambio del PO (2026-12-13):** entran los grafos al estilo IDA con sus cuatro modos y pasan
> al Sprint 3 S2-06 (paleta), S2-11 (tabla de strings), S2-13 (hover) y S2-14 (resumen del APK).
> De esos 14 puntos solo 6 estaban comprometidos (los otros 8 eran Could), así que el sprint
> queda en **72 pts** frente a ~55 de referencia. Orden de recorte: S2-19 y después S2-18.
>
> **Cambio del PO (2026-12-13, S1-09):** los miembros del árbol (parte de RF-03) salen de S1-09
> y pasan a S2-20 (3 pts, Must), después de S1-10. El sprint queda en **75 pts**.

> **Planning del Sprint 2 (2026-12-18), decisión del PO:**
> - **Compromiso:** 55 pts, la velocidad real del Sprint 1.
> - **El grafo pasa al Sprint 3:** S2-15 a S2-19, y el objetivo pierde "veo el flujo de un
>   método como en IDA".
> - **Ir a definición y buscar usos van primero** y no se recortan.
>
> Detalle en [`sprints/sprint-2.md`](sprints/sprint-2.md).

### Sprint 3: Seguir un dato (61 pts)

**Objetivo:** *"Selecciono un dato y veo en un grafo por qué funciones pasa; veo el flujo de un método y sus
llamadas; y dejo notas que se guardan."*

**Release:** `v0.3.0`. Detalle y orden en [`sprints/sprint-3.md`](sprints/sprint-3.md).

### Sprint 4: Sesión de análisis completa (59 pts)

Añadido por el PO en la planning del Sprint 3 (2026-12-23), porque no cabía todo: S3-01, S3-03, S3-04, S3-06 a
S3-14, S2-06, S2-11, S2-13 y S2-14. **Release:** `v0.4.0`. La `v1.0.0` (#38)
salió del sprint el 2026-12-28 y es ahora la del Sprint 7.

### Sprint 5: Mantenimiento (61 pts)

**Objetivo:** *"Lo que ya hace Forja lo hace bien, también con ficheros raros, clases enormes y solo con el teclado."*
Pedido por el PO el 2026-12-28, delante de Frida. **Release:** `v0.4.1`. Detalle en
[`sprints/sprint-5.md`](sprints/sprint-5.md).

### Sprint 6: Frida en vivo (60 pts)

**Objetivo:** *"Conecto el móvil, arranco Frida o meto el gadget en la app, y manejo mis scripts sin salir de
Forja."* Pedido por el PO el 2026-12-24. **Release:** `v0.5.0`. Detalle en
[`sprints/sprint-6.md`](sprints/sprint-6.md).

### Sprint 7: Forja 1.0.0 (38 pts)

**Objetivo:** *"Hago un análisis entero con Forja, de principio a fin, y me fío de ella."* Sin funciones nuevas: compatibilidad,
seguridad, rendimiento, pruebas en equipos de verdad y guía. **Release:** `v1.0.0-rc.1` y después `v1.0.0` (#38). Detalle en
[`sprints/sprint-7.md`](sprints/sprint-7.md).

## 5. Riesgos

| ID | Riesgo | Prob. | Impacto | Mitigación |
|---|---|---|---|---|
| R-1 | `load()` de jadx lento o con mucha memoria en APKs grandes, sin cumplir RNF-02 y RNF-07 | **Materializado** | Alto | **Spike S1-03:** Element (31 k clases) tarda 20–25 s, monohilo y con cerca de la mitad en `UsageInfoVisitor`. RNF-02 recalibrado por el PO (opción A, comparado con jadx-gui); cancelar = reiniciar el motor; caché AOT en S3-08 (−13 %) |
| R-2 | stdout del motor contaminado por alguna biblioteca, lo que rompe el framing | Media | Alto | Redirigir `System.out` a stderr al arrancar; test específico (S1-04) |
| R-3 | Empaquetado del JRE en el AppImage: tamaño, permisos o *sandbox* de Chromium | Media | Medio | Pipeline de release **ya en el S1** (S1-12), no al final; documentar los *user namespaces* |
| R-4 | Detalles de XWayland o Hyprland: escalado fraccional borroso, fuentes, arrastrar y soltar | Media | Medio | Probar en la review en el equipo del PO; Wayland nativo como alternativa con un *flag*. **Probado el 2026-12-13** (Hyprland 0.57, escala 1): Wayland y XWayland sin diferencias, fuentes y selector de ficheros correctos. Quedan sin probar el escalado fraccional y arrastrar desde un gestor de archivos |
| R-5 | Cambios de API de jadx o retraso en Maven Central (1.5.7 no publicada) | Media | Medio | ADR-0005: capa anticorrupción, versión fijada y suite de contrato |
| R-6 | Renombrar es costoso: hay que redecompilar las clases afectadas | Media | Medio | Recarga incremental solo de las clases visibles y las que usan el símbolo; el resto se invalida en la caché (S3-01) |
| R-7 | El perfeccionismo estético alarga las historias | Alta | Medio | Design system aprobado **antes**; la revisión visual es un punto de la DoD con criterios, no un gusto; iteraciones estéticas como historias explícitas |
| R-8 | Errores de accesibilidad en árbol, pestañas y paleta, o fricción al tematizar React Aria a fondo | Baja | Medio | Se usan los componentes sin estilos de React Aria (patrones WAI-ARIA ya resueltos), estilizados solo con tokens; axe-core en e2e; demo solo con teclado |
| R-9 | Velocidad desconocida en el S1 | Alta | Bajo | Orden de recorte acordado (ver aviso de capacidad) |
| R-10 | Toolchain local desactualizada (Node 20 fuera de soporte) | Cierta | Bajo | Node 24 LTS fijado en `.nvmrc`; instrucciones en el README. Confirmado: Electron 45 exige Node ≥ 22.12 |
| R-11 | **CPU del equipo de referencia sin AVX2** (Xeon E5-1650): los módulos nativos de npm pueden caer con SIGILL | Cierta | Medio | Detectado en el spike S1-03 (extractor de Electron). Evitar dependencias nativas; si alguna es imprescindible, probarla en el equipo del PO; Electron y la JVM funcionan |
| R-12 | **Grafos:** los bloques básicos y las regiones son API interna de jadx (`jadx.core`), no pública | Media | Alto | Spike S2-15 antes de comprometer la vista; todo dentro de `jadx-adapter` con tests de contrato (ADR-0005). El rastreo de un dato lo evita leyendo el bytecode por la API de entrada (ADR-0006), y el grafo de flujo también (ADR-0007) |
| R-13 | **Grafos:** layout lento o ilegible en métodos enormes (miles de bloques) o en grafos entre clases | Media | Medio | Límite de tamaño con respuesta parcial y aviso; plegado; layout fuera del hilo de UI; cifra objetivo en el spike |
| R-14 | **Sprint 2 sobrecargado** (75 pts frente a ~55) tras añadir la épica E10 y S2-20 | Alta | Medio | Orden de recorte acordado (S2-19, S2-18); compromiso fijado en la planning con la velocidad real del S1 |
| R-15 | **Rastreo de un dato:** el grafo aparenta ser completo y el investigador se fía de un camino que falta o que no ocurre | Alta | Alto | Certeza y cortes visibles en cada arista y nodo; tests con el conjunto exacto de nodos y aristas; 20 aristas de un APK real contrastadas con el smali en cada entrega |
| R-16 | **Frida depende del móvil** (root, versión de Android, fabricante) y la CI no tiene ninguno | Cierta | Alto | S5-01 en un móvil de verdad antes de programar; puente simulado en la CI; lista de comprobación a mano en cada review |
| R-17 | **Las herramientas son del usuario** (`frida`, `objection`, `apktool`, `adb`) y cambian de versión | Alta | Medio | Se comprueba la versión antes de usarlas; Forja verifica el APK resultante en vez de fiarse del mensaje; pruebas de contrato del puente |
| R-18 | **Una app parcheada no arranca** porque comprueba su firma o detecta Frida | Alta | Medio | Se avisa antes de parchear; la alternativa es `frida-server` con root |

## 6. Preguntas abiertas (no bloquean la aprobación)

- ~~**Q-1** Idioma de la UI~~ → **inglés** (decidido por el PO el 2026-12-12).
- **Q-2** ¿Sprints por objetivo (propuesta) o de calendario?
- **Q-3** Corpus de rendimiento: ¿tienes un APK "grande y real" de los que analizas
  habitualmente (solo en local, nunca en el repo)? Si no, propongo 3 de F-Droid (pequeño,
  mediano y grande) con checksum fijado.
- **Q-4** RF-33 (resumen del APK) y RF-45 (importar `.jadx`) son propuestas mías: ¿entran
  como Could?
- **Q-5** Arquitectura objetivo: asumo **solo x86_64**. ¿Necesitas ARM64?
