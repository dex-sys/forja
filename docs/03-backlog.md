# Product backlog

> **Estado:** v1.1 · aprobado por el PO el 2026-12-12 · **refinamiento del 2026-12-13:** el PO
> añade la épica E10 (grafos) al Sprint 2 y pasa S2-06, S2-11, S2-13 y S2-14 al Sprint 3 ·
> **2026-12-14:** el PO confirma los recursos en el Sprint 2 (S2-10, con AndroidManifest.xml y
> strings.xml explícitos en sus criterios); la tabla de strings (S2-11) sigue en el Sprint 3;
> S1-13 (JetBrains Mono) entra en el Sprint 1, y S1-11 (e2e) pasa al final del Sprint 2;
> cuestionario del PO: entran S1-14 (el foco pasa al código) en el Sprint 1 y S2-21
> (homoglifos) en el Sprint 2, y S1-12 publica sumas y atestación
> **Estimación:** puntos de historia (Fibonacci: 1, 2, 3, 5, 8). Las historias de más de 8
> puntos se dividen.
> **Refinamiento:** las historias del **Sprint 1** tienen criterios de aceptación completos
> (cumplen la Definition of Ready). Las del S2 y S3 están en borrador y se refinan en la
> planning de su sprint.
> **Rol:** "investigador" = el PO como usuario de la herramienta.

## Épicas

| Épica | Descripción | Sprints |
|---|---|---|
| **E0 · Fundaciones** | Repo, CI, plantillas, tablero y pipeline de release | 1 |
| **E1 · Motor y puente** | Motor JVM, protocolo JSON-RPC, ciclo de vida y adaptador de jadx | 1–2 |
| **E2 · Design system y shell** | Tokens, componentes base, layout y endurecimiento de Electron | 1 |
| **E3 · Leer** | Abrir APK, árbol, vista de código y pestañas | 1–2 |
| **E4 · Navegar** | Ir a definición, historial, xrefs, ir a clase y paleta | 2 |
| **E5 · Buscar** | Búsqueda global y en fichero | 2 |
| **E6 · Smali y recursos** | Smali, manifest, strings y recursos | 2 |
| **E7 · Workbench RE** | Renombrar, proyecto, marcadores, notas y hook de Frida | 3 |
| **E8 · Empaquetado y release** | AppImage, .deb, licencias, "Acerca de" y v1.0 | 1, 3 |
| **E9 · Calidad transversal** | Rendimiento, accesibilidad y privacidad (habilitadores) | 1–3 |
| **E10 · Grafos** | Grafos al estilo IDA con el diseño de Forja: flujo de un método (bloques smali o Java), llamadas dentro de una clase y relaciones entre clases. Absorbe la antigua F3 | 2 |
| **E11 · Rastreo de un dato** | Seguir un dato concreto por las funciones que recorre, en un grafo dentro de una pestaña | 3 |
| **E12 · Frida en vivo** | Scripts, sesión, servidor, parche con objection e instalación con `adb` | 5 |
| *F1, F2, F4 · Ambicioso* | *Futuro: no se implementa en estos 3 sprints* | — |

---

## Sprint 1: historias listas (DoR)

**S1-01 · Repositorio y gobierno del proyecto** (E0 · 3 pts · Must)
Como investigador quiero un repo organizado con tablero y plantillas para seguir el
progreso de cada historia.
- [ ] Monorepo `/engine`, `/app`, `/docs` y `/.github`; LICENSE elegida, NOTICE con la
  atribución de jadx y README con cómo ejecutarlo.
- [ ] Plantillas de issue (historia, bug, spike) y de PR con la checklist de la DoD.
- [ ] Milestones Sprint 1–3; tablero (To do / In progress / Review / Done) con un campo
  "Points"; etiquetas `epic:*`, `prio:*` y `type:*`.
- [ ] Las historias de este backlog creadas como issues y asignadas a su milestone.

**S1-02 · CI en cada PR** (E0 · 3 pts · Must)
Como investigador quiero que cada cambio se compile y pruebe solo para que `main` siempre
funcione.
- [ ] Jobs `engine` (Gradle build + tests) y `app` (lint, tipos, tests y build) en cada PR
  y push a `main`.
- [ ] Protección de `main`: CI en verde obligatoria y solo se entra vía PR.
- [ ] El CI completo tarda menos de 10 min.

**S1-03 · Spike: puente stdio y mediciones** (E1 · 2 pts · Must, *timebox* 1 día)
Como equipo queremos validar el ADR-0001 con datos antes de construir encima.
- [ ] Prototipo desechable: Electron lanza la JVM, abre un APK y recibe el código de una
  clase.
- [ ] Mediciones documentadas: arranque de la JVM (con y sin caché AOT), latencia de ida y
  vuelta, coste de un payload de 2 MB en el main y tiempo de `load()` con el corpus.
- [ ] Conclusión: el ADR-0001 se confirma o se ajusta (main o `utilityProcess`).

**S1-04 · Motor: servidor JSON-RPC y ciclo de vida** (E1 · 5 pts · Must)
Como investigador quiero que el motor arranque, se apague y se recupere de forma fiable
para no perder tiempo con cuelgues.
- [ ] `initialize` / `shutdown` / `exit` con negociación de `protocolVersion`.
- [ ] `$/cancelRequest` y `$/progress` funcionando, con tests.
- [ ] Logs solo por stderr. Un test verifica que stdout contiene solo mensajes con framing.
- [ ] El motor termina si se cierra stdin. Si muere, el main lo detecta y la UI muestra un
  aviso con la opción "Reiniciar motor" (RF-53, versión básica).
- [ ] Regla ArchUnit: `jadx.*` solo dentro de `jadx-adapter`.

**S1-05 · Motor: abrir un APK y servir árbol y código** (E1 · 5 pts · Must)
Como investigador quiero que el motor cargue un APK y me sirva clases bajo demanda para no
esperar a que se decompile todo.
- [ ] `project/open` con progreso y cancelación. Los errores se traducen a mensajes
  legibles.
- [ ] `tree/children(nodeId)`: paquetes y clases por niveles.
- [ ] `class/code(classId)`: código más anotaciones `[inicio, fin, tipo, nodeId, esDecl]`.
  Decompilación perezosa y caché LRU.
- [ ] Suite de contrato inicial con fixtures smali propias (≥ 5 clases: herencia, clase
  interna, sobrecarga, lambda y campo estático).

**S1-06 · Design system v1 en código** (E2 · 5 pts · Must)
Como investigador quiero una interfaz coherente y cuidada para trabajar horas sin cansarme.
- [ ] Tokens (color, tipografía, espaciado, radios, elevación, movimiento y foco) como
  variables CSS, generados de una sola fuente (`tokens.json`).
- [ ] Iosevka incluida en la app (OFL) con ligaduras que se pueden activar o desactivar.
- [ ] Componentes base: botón, botón de icono, campo, pestañas, separador de paneles, fila
  de árbol, barra de estado, *tooltip* y *scrollbars*.
- [ ] Página de especímenes (solo en desarrollo) con todos los estados: normal, hover,
  foco, activo, deshabilitado y error.
- [ ] Contraste AA comprobado automáticamente en los tokens; `prefers-reduced-motion`
  respetado.

**S1-07 · Shell de la aplicación endurecida** (E2 · 5 pts · Must)
Como investigador quiero una ventana con paneles redimensionables y segura frente a APKs
maliciosos.
- [ ] Layout: barra lateral (árbol), zona de editor y barra de estado. Paneles
  redimensionables con ratón y con teclado; los tamaños se recuerdan.
- [ ] `contextIsolation`, `sandbox`, sin `nodeIntegration`, CSP estricta, navegación y
  ventanas nuevas bloqueadas y permisos denegados.
- [ ] API del preload tipada y mínima; el main valida los parámetros.
- [ ] Funciona bajo XWayland en Hyprland; Wayland nativo probado y documentado.

**S1-08 · Abrir APK desde la UI** (E3 · 3 pts · Must)
Como investigador quiero abrir un APK con un atajo, arrastrándolo o desde la terminal.
- [ ] Ctrl+O abre el diálogo nativo; se puede arrastrar y soltar; `forja ruta.apk` abre el
  APK al arrancar.
- [ ] Pantalla de carga con fase y progreso, y botón y tecla (Esc) para cancelar.
- [ ] Bienvenida con recientes (RF-06), guardados localmente.

**S1-09 · Árbol de paquetes y clases** (E3 · 8 pts · Must)
Como investigador quiero recorrer paquetes y clases con fluidez, también en APKs enormes.
- [ ] Árbol virtualizado; desplazamiento fluido con más de 50 000 nodos (RNF-04).
- [ ] Paquetes compactados, iconos por tipo y clases internas anidadas.
- [ ] Teclado según el patrón WAI-ARIA *tree*: ↑↓ para moverse, ←→ para plegar y desplegar,
  Inicio/Fin, *type-ahead*, e Intro para abrir.
- [ ] Filtro por nombre (campo sobre el árbol con atajo de foco) con coincidencias
  resaltadas.
- [ ] Captura revisada contra el design system.

**S1-10 · Vista de código Java** (E3 · 8 pts · Must)
Como investigador quiero leer el código decompilado con una tipografía y un resaltado
impecables.
- [ ] CodeMirror 6 de solo lectura con tema propio a partir de los tokens; Iosevka;
  números de línea; guías de indentación; línea activa sutil.
- [ ] Resaltado sintáctico (Lezer Java) más **semántico** a partir de las anotaciones de
  jadx (clase, método, campo, variable y constante).
- [ ] Abrir una clase desde el árbol: indicador de carga si tarda más de 150 ms, sin
  bloquear la UI (RNF-01). Desde la caché: p95 ≤ 150 ms (RNF-03).
- [ ] Selección y copia; Ctrl+F básico de CodeMirror con estilo propio.
- [ ] Comparativa de capturas con jadx-gui (CE-1).

*S1-11 (e2e sin red) pasó al final del Sprint 2 por decisión del PO del 2026-12-14: ver
allí.*

**S1-12 · Pipeline de release (esqueleto)** (E8 · 5 pts · Must)
Como investigador quiero descargar y ejecutar el incremento sin compilar nada.
- [ ] Al hacer push de un tag `v*`: JRE con jlink, motor y Electron empaquetados en un
  **AppImage x86_64**, publicado en GitHub Releases con notas generadas.
- [ ] El AppImage arranca en Debian 13 sin Java instalado.
- [ ] **Cero red mínimo (RNF-16):** en CI, el AppImage arranca, abre un APK y muestra código
  dentro de `unshare -rn`, y el job falla si algo intenta conectarse. Cubre RNF-16 hasta la
  e2e completa de S1-11 *(añadido por el PO el 2026-12-14, al pasar S1-11 al Sprint 2)*.
- [ ] **Integridad:** la release publica `SHA256SUMS` y una atestación de procedencia de
  GitHub, que se comprueba con `gh attestation verify`; sin claves que gestionar *(decisión
  del PO del 2026-12-14)*.
- [ ] Tag `v0.1.0` al cerrar el sprint.

**S1-13 · Fuente monoespaciada: JetBrains Mono** (E2 · 2 pts · Must) *(añadida por el PO el
2026-12-14; va antes de S1-11, para que la e2e y la release salgan con la fuente final)*
Como investigador quiero el código y todo lo que viene del APK en JetBrains Mono.
- [ ] JetBrains Mono (OFL-1.1, release oficial v2.304, con su procedencia verificada)
  sustituye a Iosevka en el código, el árbol, las migas y los glifos de tipo: 400, 400
  itálica y 600.
- [ ] Ligaduras desactivadas por defecto y activables, como hasta ahora.
- [ ] El PO elige el tamaño del código viendo capturas a 13 y a 14 px; el resto de tamaños
  se revisa con la anchura de la fuente nueva.
- [ ] Iosevka sale del paquete; design system v1.2, NOTICE y licencia de la fuente al día
  (RNF-19).
- [ ] Comprobaciones funcionales de S1-09 y S1-10 con la fuente nueva; capturas nuevas y
  CE-1 repetida.

**S1-14 · El foco pasa al código al abrir una clase** (E3 · 1 pt · Must) *(decisión del PO del
2026-12-14, en el cuestionario de la review; hasta ahora el foco se quedaba en el árbol)*
Como investigador quiero que, al abrir una clase, el teclado pase al código, y volver al árbol
con Esc para abrir la siguiente.
- [ ] Al abrir una clase (Intro o doble clic), el foco pasa al área del código al momento y
  entra en el código en cuanto se muestra; si mientras tanto la persona lo lleva a otro sitio,
  se queda allí.
- [ ] Si la clase no se puede decompilar, el foco pasa a "Try again"; tras reintentar, al código.
- [ ] Esc en el código vuelve a la clase en el árbol. Si la búsqueda está abierta, Esc la cierra
  primero; si hay texto seleccionado, primero lo deselecciona.
- [ ] Sin cambios, confirmados por el PO: `/` lleva al filtro desde el código, la declaración de
  una clase interna sale centrada y el editor no lleva anillo de foco.

**Total Sprint 1: 55 pts** (13 historias: los 55 de la planning, más S1-13 y S1-14, menos S1-11)

---

## Sprint 2: Navegar (en borrador, se refina en su planning)

| ID | Historia (resumen) | Épica | Pts | Prio | Criterios clave |
|---|---|---|---|---|---|
| S2-01 | Pestañas de clases (RF-05) | E3 | 3 | M | Pestaña de previsualización; Ctrl+W, Ctrl+Tab y Ctrl+PgUp/PgDn; reordenar arrastrando |
| S2-02 | Ir a definición con Ctrl+clic o F12 (RF-10) | E4 | 5 | M | Abre la clase de destino en la posición exacta; símbolo subrayado al pasar el ratón con Ctrl |
| S2-03 | Historial atrás y adelante (RF-11) | E4 | 3 | M | Alt+←/→ y botones 4/5 del ratón; recupera la posición de desplazamiento |
| S2-04 | Panel de usos / xrefs (RF-12) | E4 | 5 | M | Agrupados por clase con línea de contexto; incremental y cancelable; navegable con teclado |
| S2-05 | Ir a clase o símbolo, búsqueda difusa (RF-13) | E4 | 5 | M | Responde en menos de 50 ms con 50 000 clases; nombres actuales y originales |
| S2-07 | Búsqueda global (RF-20, RF-21) | E5 | 8 | M | Símbolos, código y recursos; regex y mayúsculas; resultados en streaming; cancelable |
| S2-08 | Buscar en la clase abierta con estilo propio (RF-15) | E5 | 2 | M | Barra propia con contador, mayúsculas/palabra/regex (Alt+C/W/R), coincidencias resaltadas y marcadas junto a la barra de desplazamiento; Intro/F3 y Mayús+Intro/Mayús+F3; sigue abierta de clase en clase. *Decisiones del PO del 2026-12-21* |
| S2-09 | Vista smali y alternancia Java ↔ smali (RF-30) | E6 | 5 | M | Gramática smali propia; se mantiene el método en foco |
| S2-10 | Árbol de recursos y visor XML/Manifest (RF-31) | E6 | 5 | M | XML decodificado y resaltado: **AndroidManifest.xml**, **`res/values/*.xml`** (strings.xml, colors, dimens…, que jadx genera desde `resources.arsc`, con sus variantes como `values-es`), layouts y demás XML; vista previa de imágenes; Ctrl+F dentro del fichero; límites de tamaño (RNF-18). *Criterios explícitos por petición del PO del 2026-12-14; la tabla de strings filtrable es S2-11, en el S3. Decisiones del PO del 2026-12-21: nodo «Recursos» al final del árbol, ir a las clases que nombra el Manifest, y ficha con tipo y tamaño para lo que no es texto ni imagen.* |
| S2-12 | Atajos completos y hoja de atajos (RF-50) | E4 | 3 | M | Ctrl+/; todas las acciones del S1 y S2 |
| S2-15 | Spike: grafo de flujo desde jadx | E10 | 2 | M | Bloques y regiones de un método; correspondencia con smali y Java; elkjs frente a dagre; ADR-0007 |
| S2-16 | Motor: grafo de flujo de un método (RF-54) | E10 | 5 | M | `method/cfg` con bloques smali o Java y aristas tipadas; perezoso, cacheado y cancelable |
| S2-17 | Vista de grafo de flujo de método (RF-54) | E10 | 8 | M | Estilo IDA con el diseño de Forja; modos smali y Java; zoom, minimapa y teclado; clic → código |
| S2-18 | Modo clase: llamadas entre métodos (RF-55) | E10 | 5 | S | Métodos de la clase y vecinos plegados; clic → código, doble clic → flujo |
| S2-19 | Grafo de llamadas de un método, abierto a mano, y grafos como imagen (RF-56) | E10 | 8 | C | Desde un método, cada caja se abre a mano (quién la llama y a quién llama), también entre clases; exportar PNG y SVG |
| S2-20 | Miembros en el árbol (RF-03) | E3 | 3 | M | Métodos y campos bajo cada clase, sin decompilar; clic o Intro → su línea en el código. Decisión del PO del 2026-12-13: sale de S1-09 y va después de S1-10 |
| S2-21 | Marcar identificadores con caracteres no ASCII (homoglifos) | E3 | 2 | M | Los nombres con letras que imitan a las latinas (`MainАctivity` con `А` cirílica) se marcan en el árbol, las migas y el código, con algo más que color; al pasar el ratón o con el foco se ve qué caracteres son (`А` U+0410). A decidir en la planning: que el filtro encuentre también las variantes. *Propuesta del equipo (#64), aprobada por el PO el 2026-12-14* |
| S1-11 | Pruebas e2e sin red de los Sprints 1 y 2 (RNF-16) | E9 | 5 | M | **Al final del sprint.** Playwright para Electron en CI (`xvfb-run`) dentro de `unshare -rn`, y falla si algo intenta conectarse. Recorre los flujos principales de los dos sprints: abrir un APK, árbol y filtro, código, pestañas, navegación, búsqueda, smali, recursos y grafos. Incluye el estado de error de la vista de código, sin probar de punta a punta desde S1-10. Guarda capturas como artefacto del job. *Movida desde el S1 por el PO el 2026-12-14; re-estimada de 3 a 5 pts porque cubre los dos sprints* |

**Must: 69 pts** · Should: 5 · Could: 8 · **Total: 82 pts**, por encima de la
velocidad de referencia (~55 pts comprometidos en el S1). Orden de recorte: S2-19, después S2-18.
El compromiso se fija en la planning del Sprint 2 con la velocidad real del Sprint 1.

### Épica E10 · Grafos (añadida por el PO el 2026-12-13)

> **Pasa al Sprint 3** por decisión del PO en la planning del Sprint 2 (2026-12-18), para
> ajustar el compromiso a la velocidad real (55 pts).

Petición del PO: *grafos de flujo de ejecución al estilo IDA Pro, adaptados a nuestro
diseño, con varios modos*. Modos elegidos: **los cuatro** (método con bloques smali,
método con Java por bloque, clase y entre clases). Todos comparten la misma vista y las
mismas interacciones; el diseño se aprueba con una maqueta antes de implementarlo.

**S2-15 · Spike: grafo de flujo desde jadx** (E10 · 2 pts · Must, *timebox* 1 día)
- [ ] Prototipo dentro de `jadx-adapter`: bloques básicos (instrucciones, sucesores, tipo de
  salto) y regiones (if, bucle, switch, try) de un método, por la API de jadx o con una pasada
  propia registrada como plugin.
- [ ] Correspondencia bloque ↔ smali (offsets) y bloque ↔ rango de Java: viable o no, y con
  qué límites.
- [ ] Layout: elkjs (layered) frente a dagre con el método más grande del corpus; tiempo y
  legibilidad. Sin módulos nativos (R-11).
- [ ] Informe y ADR-0007 (extracción del grafo; el layout lo decide el ADR-0006, del rastreo).

**S2-16 · Motor: grafo de flujo de un método** (E10 · 5 pts · Must · RF-54)
- [ ] `method/cfg(methodId, mode)`: bloques con instrucciones smali (`smali`) o con su Java
  (`java`), y aristas tipadas: rama tomada y no tomada, incondicional, caso de switch,
  excepción y retroceso (bucle). Entrada y salidas marcadas; offsets para saltar al código.
- [ ] Perezoso, cacheado y cancelable; límite de tamaño con respuesta parcial explícita.
- [ ] Tests de contrato con fixtures smali propias: if/else, bucle, switch y try/catch.

**S2-17 · Vista de grafo de flujo de método** (E10 · 8 pts · Must · RF-54)
- [ ] Se abre desde el código (atajo y menú contextual sobre un método); alterna entre smali
  y Java sin perder el bloque seleccionado.
- [ ] Layout jerárquico con aristas ortogonales. Rama sí y rama no se distinguen por color
  **y** por etiqueta o forma (nunca solo por color); los bucles, resaltados.
- [ ] Zoom, desplazamiento, "encajar" y minimapa; recorrer bloques con el teclado; clic o
  Enter en un bloque salta a su línea en el código.
- [ ] Extensión del design system aprobada con maqueta; texto del APK en JetBrains Mono; contraste
  verificado; `prefers-reduced-motion`.
- [ ] Rendimiento con un método de ~500 bloques (cifra objetivo a fijar en el spike).

**S2-18 · Modo clase: llamadas entre métodos** (E10 · 5 pts · Should · RF-55)
- [ ] Nodos: los métodos de la clase y, plegados, los externos que llaman o son llamados;
  filtro para ocultar externos y librerías.
- [ ] Clic en un método → su código; doble clic → su grafo de flujo (S2-17).

**S2-19 · Grafo de llamadas de un método, abierto a mano** (E10 · 8 pts · Could · RF-56)
*Criterios fijados por el PO el 2026-12-23 (#52). Sustituyen a «modo entre clases: herencia y llamadas»: la
herencia y la profundidad automática quedan fuera.*
- [ ] Se parte de UN método, en el centro; cada caja se abre a mano hacia quién la llama y a quién llama,
  también en otros ficheros. Nada se abre solo, y las cajas se pueden quitar.
- [ ] De una caja se va a su código y se vuelve al grafo como estaba.
- [ ] Las llamadas a través de una interfaz o una clase padre están y se distinguen.
- [ ] El grafo se exporta como imagen. Todo con teclado y con ratón.

---

## Sprint 3: Workbench RE (en borrador)

> **Planning del Sprint 3 (2026-12-23), decisión del PO:** habrá un Sprint 4 (v1.0.0). El Sprint 3 es la
> épica E11 (rastreo de un dato, #103 a #108), la E10 (S2-15 a S2-19), S3-02 y S3-05. El resto de esta tabla
> pasa al Sprint 4. Los criterios están en cada issue y el orden, en [`sprints/sprint-3.md`](sprints/sprint-3.md).

| ID | Historia (resumen) | Épica | Pts | Prio | Criterios clave |
|---|---|---|---|---|---|
| S3-01 | Renombrar símbolos con propagación (RF-40) | E7 | 8 | M | Tecla F2/Shift+F6; validación de identificador Java; refresco de pestañas afectadas; deshacer |
| S3-02 | Proyecto: guardar, abrir y autoguardado (RF-41, ADR-0004) | E7 | 5 | M | Escritura atómica; aviso si cambia el SHA-256; recientes. Detalle abajo |
| S3-03 | Restauración de sesión: pestañas, posiciones y árbol | E7 | 3 | M | Al reabrir el proyecto todo queda como estaba |
| S3-04 | Marcadores (RF-42) | E7 | 3 | M | Ctrl+F11 (o similar), panel y saltos por teclado |
| S3-05 | Notas inline y panel de notas (RF-43) | E7 | 5 | M | Se escriben con `;` y se ven en su línea; se editan en el código y en el panel. Detalle abajo |
| S3-06 | Copiar como hook de Frida (RF-44) | E7 | 5 | M | Nombres raw, `.overload` exacto, `$init`, internas con `$`, estáticos; tests con fixtures |
| S3-07 | Ajustes (RF-51) | E2 | 3 | S | Fuente, ligaduras, interlineado y opciones de jadx |
| S3-08 | Endurecimiento del rendimiento | E9 | 5 | M | Benchmark con el corpus; caché en disco; RNF-01, RNF-02, RNF-03 y RNF-07 verificados y documentados. RNF-01 incluye las *long tasks* de 55 a 90 ms medidas en S1-09 al pintar el filtro o desplegar un paquete de unas 1000 clases *(decisión del PO del 2026-12-13)* |
| S3-09 | Paquete .deb e integración con el escritorio | E8 | 3 | M | `.desktop`, icono, asociación de `.apk` opcional; AppImage y .deb en la release |
| S3-10 | "Acerca de" y licencias generadas (RF-52, RNF-19) | E8 | 2 | M | Atribución de jadx; inventario completo |
| S3-11 | Recuperación completa ante caída del motor (RF-53, RNF-23) | E1 | 2 | M | Matar el motor no pierde trabajo; e2e |
| S3-12 | Release v1.0.0 | E8 | 1 | M | Notas, capturas y guía de instalación |
| S3-13 | 🟡 Importar proyecto `.jadx` de jadx-gui (RF-45) | E7 | 5 | C | Renombres y comentarios importados |
| S3-14 | React Native y Hermes (#96) | E6 | — | S | Avisa de que el APK es React Native y muestra las cadenas y funciones del bytecode Hermes; en dos partes |
| S2-06 | Paleta de comandos (RF-14) | E4 | 3 | S | Todas las acciones con su atajo *(movida desde el S2 el 2026-12-13)* |
| S2-11 | Tabla de strings (RF-32) | E6 | 3 | M | Virtualizada; filtro por nombre y valor; copiar *(movida desde el S2 el 2026-12-13)* |
| S2-13 | Info al pasar el ratón sobre un símbolo (RF-16) | E4 | 3 | C | Firma completa y nombre original *(movida desde el S2 el 2026-12-13)* |
| S2-14 | 🟡 Resumen del APK (RF-33) | E6 | 5 | C | Permisos y componentes exportados enlazados a su clase *(movida desde el S2 el 2026-12-13)* |

**Must + Should: 51 pts** · Could: 13 pts (incluye las historias movidas desde el S2;
se replanifica en su planning con la velocidad real)

### S3-02 · Criterios de aceptación

*(PO delegado, 2026-12-24)*

1. Lo que se hace en un APK se guarda solo: cerrar y abrir Forja devuelve las pestañas, las vistas y las
   posiciones. *(Las ramas abiertas del árbol: S3-03.)*
2. "Save project as…" escribe un `.forja.json` donde se diga; desde entonces el autoguardado (2 s tras el
   último cambio, y al cerrar) va ahí.
3. Abrir un `.forja.json` (diálogo, arrastrar, línea de órdenes, recientes) abre su APK con él.
4. Escritura atómica (temporal, `fsync`, `rename`): un corte nunca deja medio fichero.
5. Si el APK ha cambiado (SHA-256), se avisa antes de usarlo, con "Open anyway" y "Cancel"; si no está,
   "Locate…".
6. Un proyecto dañado o más nuevo se rechaza diciendo por qué y nunca se sobrescribe.
7. JSON Schema en `docs/`, comprobado por un test contra lo que escribe la app; migraciones encadenadas, con
   tests.
8. La ruta del APK es relativa cuando se puede (mismo árbol), para mover juntos proyecto y APK.
9. Ningún dato sale del equipo; los ficheros del perfil son 0600.

### S3-03 · Criterios de aceptación

1. Al reabrir, vuelven las ramas abiertas del árbol (hasta 500, padres antes que hijos, sin parar la
   ventana), el nodo seleccionado, a la vista, y el texto del filtro. Un nodo que ya no existe se salta.
2. Cada pestaña de código vuelve con su cursor y su primera línea a la vista, y el foco en el código.
3. La pestaña de una clase que el APK no tiene dice "This class is not in this APK." y se puede cerrar.
4. Un proyecto de un Forja anterior se abre, y uno de este lo abre un Forja anterior (`formatVersion` 1).
   Un campo nuevo mal escrito se ignora sin perder nada más.
5. El scroll no provoca guardados: la primera línea se guarda con el siguiente cambio y al salir.

Fuera: las pestañas de grafos (issue aparte), los paneles, el historial de Atrás/Adelante, los resultados de
búsqueda y el texto de Ctrl+F.

### S2-14 · Criterios de aceptación

1. View > "APK summary", o la paleta, abre una pestaña "Summary", una por proyecto, con el paquete, la versión y los SDK.
2. Dice si la app se puede depurar, si permite copias y si puede usar HTTP sin cifrar, y si lo declara o es lo que
   Android hace por defecto para su target.
3. Lista los permisos que pide y los componentes que otras apps pueden alcanzar: por qué, y qué permiso exigen. Los que
   dependen de un recurso (`@bool/…`) salen, y lo dicen.
4. Cada componente abre su clase, también si es interna o está renombrada, y al volver el foco está donde estaba. Si la
   clase no está en el APK, lo dice y no hay enlace. Los nombres son los originales, los que usa `adb`.
5. Sin manifiesto, ilegible, demasiado grande o dañado: lo dice, y del dañado enseña lo que hay antes del fallo, sin
   inventar el resto. Si hay atributos fuera del espacio de nombres de Android, cuentan y lo avisa.
6. Los textos del APK se pintan como texto, con sus caracteres raros marcados y cortados a 500. Hasta 2.000 permisos y
   2.000 componentes; si hay más, dice cuántos.
7. Se hace con el teclado y sin violaciones nuevas de axe.

Fuera: la firma, los valores de `@string` y `@bool`, el contenido de la configuración de red, los componentes no
exportados y recuperar la pestaña al reabrir el proyecto.

### S2-11 · Criterios de aceptación

*(PO delegado, 2026-12-24)*

1. Una pestaña "Strings" lista las cadenas, plurales y listas del APK, virtualizada, sin parar la ventana.
2. Se filtra por nombre, por valor o por los dos, sin distinguir mayúsculas.
3. Se copia un valor, el nombre, `R.string.…`, un rango o todo lo filtrado.
4. Todo se hace con el teclado.
5. Se ve cada idioma del APK, con el valor por defecto al lado.
6. De una cadena se va a su línea en el XML y a dónde se usa.
7. Los nombres y valores del APK se pintan como texto, con los caracteres ocultos marcados.

### S3-04 · Criterios de aceptación

*(PO delegado, 2026-12-24)*

1. Ctrl+F11 sobre una línea de Java o smali pone un marcador; otra vez lo quita. También con el menú
   contextual, el menú Edit y un clic a la izquierda del número.
2. Se ve como una bandera junto al número, distinta del punto de las notas: los dos caben en una línea.
3. Alt+AvPág y Alt+RePág van al siguiente y al anterior en el orden del panel, abriendo la clase, dan la
   vuelta y dicen "3 of 12".
4. El panel de notas tiene dos lados, Notes y Bookmarks (Ctrl+Mayús+B): Intro salta, Suprimir borra y F2 pone
   nombre (opcional, 200 caracteres; sin él, la fila dice la línea si la clase ya se ha visto).
5. Se guardan en el proyecto (10.000 como mucho), sobreviven a reabrir y a "Reload it", y se deshacen con las
   notas.
6. Los que el APK no tiene van en el último grupo del panel y se conservan.

### S3-14 · Criterios de aceptación

*(PO delegado, 2026-12-24)*. Primera parte:

1. Al abrir una app React Native se dice que su lógica está en el bundle y de qué tipo es (bytecode Hermes N,
   JavaScript, formato desconocido, o que no hay bundle), con «Open it». Se puede cerrar.
2. Un fichero Hermes se abre como tabla, «Strings» o «Functions», con filtro y copia. El JavaScript se abre
   como texto.
3. Se busca con el filtro de la tabla.

Segunda parte:

4. «Search the APK», con «Resources», encuentra las cadenas y los nombres de función de un fichero Hermes; un
   resultado abre su tabla en esa fila, elegida y a la vista.
5. Los grafos de llamadas de una clase y de un método marcan dónde Java pasa a JavaScript: «JavaScript may call
   it» en un método con `@ReactMethod` e «It calls JavaScript» en el que llama a JavaScript.

Fuera de la historia: desensamblar las instrucciones y otros empaquetadores.

### S3-05 · Criterios de aceptación

Del PO:

1. `;` sobre una línea (o el menú contextual, o el menú Edit) abre una caja ahí mismo; Intro guarda, Esc
   cancela y el foco vuelve al código.
2. La nota se ve en el código, distinta de los comentarios de jadx, en Java y en smali.
3. Un panel las lista todas: saltar, editar y borrar.
4. Sobreviven a cerrar y abrir Forja y a que jadx escriba el código de otra forma: van atadas al símbolo, no
   a la línea.

*(PO delegado, 2026-12-24)*:

5. Una nota por ancla: `;` en una línea que ya tiene una la edita. Guardarla vacía la borra.
6. Si la vista no escribe esa instrucción, la nota sale en la sentencia a la que pertenece, y se dice.
7. Deshacer y rehacer los cambios de notas (Ctrl+Z, Ctrl+Mayús+Z); en un campo de texto esas teclas siguen
   siendo del campo.
8. Una caja con cambios no se cierra con un clic fuera. Si se va su código, se cierra la app o se guarda el
   proyecto, lo escrito se guarda como nota: solo Esc lo descarta.
9. Las de símbolos que este APK no tiene se conservan y el panel las enseña aparte.
10. El texto de una nota o de un nombre nunca se interpreta, y los caracteres invisibles y bidi se ven.
11. Nada bloquea la ventana más de 50 ms. Con 1.000 notas en una clase, guardar una o abrir el panel está
    en el límite: a veces queda una tarea de 55 a 60 ms.

Fuera: notas en recursos o en el manifiesto, en los bloques del grafo de flujo y exportarlas.

### S3-06 · Criterios de aceptación

1. "Copy as Frida hook" (Ctrl+Mayús+H, clic derecho o el menú Edit) copia el hook del método nombrado bajo el
   cursor, o del que lo contiene, en Java y en smali.
2. El script usa los nombres originales, el `.overload(…)` exacto, `$init` en los constructores y `$` en las
   clases internas, y registra los argumentos y el valor devuelto.
3. Ningún nombre del APK puede ejecutar nada en el script.
4. Un método abstracto, `<clinit>` o de fuera del APK no tiene hook, y se dice por qué.
5. Probado con fixtures contra un `Java` falso; falta probarlo en un dispositivo.

### S3-11 · Criterios de aceptación

*(PO delegado, 2026-12-24)*

1. Si el motor se cae con un proyecto abierto, todo sigue en pantalla: código, pestañas, árbol, grafos y
   notas. El código se lee, se selecciona, se copia y se busca en él; las notas que ya están se editan.
2. Lo que necesita el motor lo dice en su sitio ("The engine is stopped. Restart it to go on."), sin diálogos.
3. "Restart engine" reabre el mismo APK sin cambiar de pantalla, con su fase, el tiempo y "Cancel". Al volver:
   las mismas pestañas, posiciones, árbol, filtro y notas; lo que esperaba se carga; se anuncia una vez y el
   foco queda donde estaba. Todo con el teclado.
4. Si el APK ha cambiado o no está, se pregunta como al abrir un proyecto (S3-02).
5. Nunca se reinicia solo. A la tercera caída seguida (cada una a menos de 60 s del reinicio) se dice; si fue
   por memoria, también, con el heap que tenía.
6. El autoguardado y las notas siguen con el motor parado y nunca escriben un proyecto vacío.

---

### S3-07 · Criterios de aceptación

1. Ctrl+coma, File > "Settings…" o la paleta abren los Ajustes con o sin APK. Esc, un clic fuera o la × los
   cierran y el foco vuelve donde estaba.
2. Tamaño de la fuente del código (de 11 a 24 px), interlineado y ligaduras: se ven al momento, un clic cae en su
   línea y siguen ahí al volver a abrir Forja.
3. Desofuscar nombres, nivel de los comentarios de jadx y mostrar código inconsistente, con los nombres que jadx da
   a sus opciones en el código. Por defecto, todo queda como estaba. Los paquetes, el smali y los *hooks* de Frida
   conservan los nombres del APK.
4. Memoria del motor: automática o a elegir hasta el 75 % de la RAM.
5. Las opciones de jadx y la memoria valen al abrir un APK. Si el que hay se abrió con otras, lo dice y "Reopen now"
   lo vuelve a abrir: siguen las notas, los marcadores, los nombres y las pestañas; las búsquedas, los grafos y lo que
   se podía deshacer, no. «Restart engine» usa la memoria nueva y las opciones de jadx con que se abrió.
6. Un `settings.json` roto da los valores por defecto, uno a uno. Si un cambio no se puede guardar, se dice.
7. Los nombres de un `.jobf` que venga junto al APK no se leen.
8. Todo con el teclado y sin violaciones nuevas de axe.

Fuera: opciones por proyecto, tema, fuente de la interfaz, teclas a elegir, longitud de los nombres y "Restore
defaults".

### S3-13 · Criterios de aceptación

1. File > "Import from jadx-gui…", con un APK abierto, pide un `.jadx`. Abrir o soltar uno dice cómo importarlo.
2. Antes de cambiar nada dice cuántos nombres y notas entran, cuántos hay ya, cuáles no y por qué, y avisa si se hizo
   para otro APK o si hay variables locales, que otra versión de jadx puede numerar distinto. La lista se puede copiar.
3. Lo del usuario se queda: ni su nombre (tampoco el de un método que lo sobrescribe) ni su nota se cambian. Importar
   dos veces no cambia nada.
4. Entran nombres de clases, métodos, campos, parámetros y variables, y comentarios de clases, campos, métodos e
   instrucciones. No los de paquetes ni los de un `catch`.
5. El fichero es hostil: 20 MB y 10.000 entradas de cada como mucho, y las rutas que lleva no se abren ni se miran.
6. Si cambia el proyecto, se para el motor o no se puede guardar, no se importa nada y lo dice.

Fuera: importar sin APK abierto, pestañas, mappings, exportar, elegir en cada conflicto y deshacerlo con Ctrl+Z.

### S2-13 · Criterios de aceptación

1. Con el ratón medio segundo sobre un nombre del código, en Java o en smali, sale una ventanita. De una clase, un
   método o un campo enseña su firma; de un parámetro o una variable, la línea que lo declara y su número.
2. Si la app enseña otro nombre para el miembro, su clase o su paquete (por jadx o por el usuario), añade el del
   APK. De una variable no: la app no guarda su nombre anterior.
3. `I` la abre en el cursor y la lee un lector de pantalla. La cierran `I`, mover el cursor o salir del código. Donde
   no hay símbolo lo dice.
4. Se queda mientras el ratón está en el nombre o en ella. Esc la cierra esté donde esté el foco, y solo a ella: la
   barra de buscar sigue abierta.
5. No sale con el botón pulsado, ni sobre lo seleccionado, ni sobre un paquete o una llamada de fuera del APK.
6. Los nombres se pintan como texto, con los caracteres que no se ven escritos por su código, y se cortan a 500.
7. Si el motor no responde enseña el nombre; si falla, además el del APK, y dice que no hay firma.
8. Sin violaciones nuevas de axe.

Fuera: `throws`, Javadoc, enlaces o copiar en la ventanita, y los ficheros de recursos.

### S2-06 · Criterios de aceptación

1. Ctrl+Mayús+P, o View > "Command palette…", la abre con o sin APK; las mismas teclas, Esc o un clic fuera la
   cierran y el foco vuelve donde estaba. Con un diálogo o un menú abierto no hace nada.
2. Salen todas las acciones de la barra de menús, cada una con su nombre (el mismo que en el menú), su menú y
   sus teclas.
3. Se busca por nombre, menú, teclas ("ctrl f") u otras palabras ("xref", "cfg", "hook"). Primero lo que se
   puede hacer; dentro de eso, lo que empieza por lo escrito.
4. Lo que ahora no se puede hacer sale al final, desactivado y diciendo dónde se puede.
5. Intro ejecuta la acción sobre lo que tenía el foco, como desde el menú.
6. Todo con el teclado y sin violaciones nuevas de axe.

Fuera: símbolos o ficheros recientes en la misma caja, historial de uso y búsqueda difusa.

---

## Sprint 5: Mantenimiento

Los fallos moderados y leves anotados hasta la 0.4.0: issues, orden y decisiones en
[`sprints/sprint-5.md`](sprints/sprint-5.md).

---

## Sprint 6: Frida en vivo

Historias, orden y decisiones en [`sprints/sprint-6.md`](sprints/sprint-6.md). Los criterios de aceptación
están en las issues #147 a #156.

---

## Sprint 7: Forja 1.0.0

Historias S7-01 a S7-06, defectos pendientes, orden y condiciones en [`sprints/sprint-7.md`](sprints/sprint-7.md).

---

## Sin sprint: aprobadas por el PO

| Issue | Historia | Épica | Pts | Prio |
|---|---|---|---|---|
| #204 | Superficie de ataque del APK en el resumen, al estilo de drozer (RF-65), pedida el 2026-12-28 | E6 | 8 | S (propuesta) |
| #157 | S5-11 · Hooks de una clase o de un rastreo entero (RF-64), fuera del Sprint 6 desde el 2026-12-30 | E12 | 3 | C |

---

## Backlog futuro: épicas "Ambicioso" (no se implementan ahora)

| Épica | Qué sería | Viabilidad | Riesgos y dependencias |
|---|---|---|---|
| ~~**F1 · Frida en vivo**~~ → **adelantada al Sprint 6 como E12** | Ver [`sprints/sprint-6.md`](sprints/sprint-6.md) | Decidida en los ADR 0008, 0009 y 0010 | — |
| **F2 · Diff entre dos APKs** | Comparar dos versiones: clases y métodos añadidos, eliminados y cambiados, con diff de código | **Media.** Con nombres sin ofuscar es directo (dos `JadxDecompiler`). **Con ofuscación**, que cambia entre versiones, hace falta emparejar por firma o similitud: es un problema abierto | Memoria (dos APKs grandes, unas 2 veces la RAM); el emparejamiento difuso es investigación. Hace falta un spike |
| ~~**F3 · Grafo de llamadas**~~ → **adelantada al Sprint 2 como E10** (S2-18, S2-19) | Grafo de llamadas alrededor de un método (*ego graph* con profundidad N), navegable | **Alta.** jadx ya da las aristas (`JavaMethod.getUsed()` / `getUseIn()`); el layout con elkjs o Cytoscape | Escala: hay que limitar la profundidad y agrupar; obtener las aristas obliga a decompilar las clases vecinas (coste) |
| **F4 · Resúmenes de clase con IA** | Explicación en lenguaje natural de una clase o método | **Media-baja dentro de las restricciones.** **Choca con "100 % local, sin red"** si se usa una API en la nube. Opción coherente: un modelo **local** (llama.cpp u Ollama) con modelos de código de 7–14B, con calidad aceptable y dependiente del hardware | Decisión de producto: o solo local, o una excepción opcional y explícita. Tamaño de los modelos, latencia y riesgo de alucinaciones (hay que mostrar fuentes y líneas) |
| *Otros candidatos* | Exportar o importar mappings (RF-46), exportar proyecto Gradle, tema claro, Windows, ARM64 | — | — |
