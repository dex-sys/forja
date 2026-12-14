# Sprint 1: Esqueleto andante y lectura

## Planning (2026-12-12)

**Objetivo:** *"Abro un APK real desde el AppImage descargado y leo cualquier clase
decompilada en un visor que ya se ve mejor que jadx-gui."*

**Milestone:** [Sprint 1](https://github.com/dex-sys/forja/milestone/1) · **Compromiso:**
55 puntos; sigue en 55 desde el 2026-12-14 (entran S1-13, 2 pts, y S1-14, 1 pt; S1-11, 3 pts,
pasa al Sprint 2) ·
**Release prevista:** `v0.1.0` (AppImage).

| Issue | Historia | Pts |
|---|---|---|
| #1 | S1-01 · Repositorio y gobierno del proyecto | 3 |
| #2 | S1-02 · CI en cada PR | 3 |
| #3 | S1-03 · Spike: puente stdio y mediciones | 2 |
| #4 | S1-04 · Motor: servidor JSON-RPC y ciclo de vida | 5 |
| #5 | S1-05 · Motor: abrir un APK y servir árbol y código | 5 |
| #6 | S1-06 · Design system v1 en código | 5 |
| #7 | S1-07 · Shell de la aplicación endurecida | 5 |
| #8 | S1-08 · Abrir APK desde la UI | 3 |
| #9 | S1-09 · Árbol de paquetes y clases | 8 |
| #10 | S1-10 · Vista de código Java | 8 |
| #11 | ~~S1-11 · Smoke test e2e sin red~~ *(pasa al final del Sprint 2 el 2026-12-14)* | ~~3~~ |
| #12 | S1-12 · Pipeline de release (esqueleto) | 5 |
| #62 | S1-13 · Fuente monoespaciada: JetBrains Mono *(añadida por el PO el 2026-12-14)* | 2 |
| #66 | S1-14 · El foco pasa al código al abrir una clase *(decisión del PO del 2026-12-14)* | 1 |

**Decisiones del PO en la inception:** nombre Forja; repo público `dex-sys/forja` con
Apache-2.0; React + React Aria + CodeMirror 6; UI en inglés; IBM Plex Sans para la UI e
Iosevka para el código; sprints por objetivo; corpus de F-Droid; solo x86_64; RF-33 y
RF-45 como Could.

**Orden de recorte acordado** (si vamos por detrás, y siempre con el OK del PO): primero
el filtro del árbol (parte de S1-09), después la medición AOT (parte de S1-12). El walking
skeleton no se recorta.

## Seguimiento

| Fecha | Historia | Estado | Nota |
|---|---|---|---|
| 2026-12-12 | S1-01 | En curso | Repo creado; 43 issues, etiquetas y milestones. Plantillas y guía fusionadas (#44). Tablero pendiente del permiso `project` del token de `gh`. |
| 2026-12-12 | S1-03 | Review | Spike hecho ([informe](../spikes/s1-03-puente-stdio.md)): ADR-0001 confirmado; arranque del motor 0,41 s; Element (31 k clases) tarda 20–25 s en `load()`, lo que **incumplía RNF-02** → el PO lo recalibró (opción A: no más lento que jadx-gui en la misma máquina, con la UI siempre respondiendo y cancelable); AOT aplazado al S3-08; riesgo nuevo R-11 (CPU sin AVX2). |
| 2026-12-12 | S1-03 | Hecho | Fusionado (#45). El PO eligió la opción A para RNF-02; anotado en #5 (cancelar = reiniciar el motor) y #34 (AOT). |
| 2026-12-12 | S1-01 | Hecho | Tablero de Projects creado (público, enlazado al repo) con Status y Points; #1 cerrado. |
| 2026-12-12 | S1-02 | Hecho | CI (`engine` 1 min 33 s en frío, `app` 16 s) y protección de `main` (#46). La revisión cazó la CSP rota en dev; corregido y verificado con capturas. |
| 2026-12-12 | S1-04 | Review | Motor con ciclo de vida, cancelación y progreso (29 tests JUnit, 8 pasadas sin fallos intermitentes); la app detecta caídas y reinicia el motor. Demo e2e con el motor real: listo en ~0,5 s, `kill -9` → aviso → reinicio en ~0,6 s; al salir no quedan procesos. [Capturas](screens/sprint-1/). |
| 2026-12-13 | S1-04 | Hecho | Fusionado (#47) tras atender 8 hallazgos de la revisión (logs de la JVM por stdout, apagado durante el arranque, Java antiguo…); verificado con un Java 21 real. |
| 2026-12-13 | Backlog | Refinamiento | El PO añade la épica **E10 · Grafos** al Sprint 2 con sus cuatro modos (#48–#52, RF-54 a RF-56) y pasa S2-06, S2-11, S2-13 y S2-14 al Sprint 3. El Sprint 2 queda en 72 pts frente a ~55: orden de recorte S2-19 y después S2-18. |
| 2026-12-13 | S1-05 | En curso | Adaptador de jadx, suite de contrato y servicio de proyecto. |
| 2026-12-13 | S1-05 | Review | 81 tests en el motor (34 de contrato) tras atender 8 hallazgos de la revisión (concurrencia al reabrir, JAR/AAR, nombres cualificados, una carrera de jadx…). Medido con 3 APKs reales: abrir cuesta lo mismo que `load()` de jadx; `class/code` en caché p95 ≤ 2,3 ms (RNF-03). |
| 2026-12-13 | S1-05 | Hecho | Fusionado (#54); la segunda revisión, centrada en la concurrencia, salió limpia. |
| 2026-12-13 | S1-06 | Review | Design system v1.1 en código: tokens generados al compilar (el build falla si un contraste no llega a AA; 83 de 83 cumplen), fuentes empaquetadas, ligaduras activables, 9 componentes base sobre React Aria y espécimen de desarrollo con todos los estados. La autocrítica cazó un fallo de AA en el *hover* del primario (3,48:1) y una inyección de estilos de React Aria que la CSP bloqueaba. [Capturas](screens/sprint-1/). |
| 2026-12-13 | S1-06 | Hecho | Fusionado (#55). La revisión encontró un fallo real: el campo de texto no se marcaba en rojo cuando lo invalidaba su propia validación. Corregido. |
| 2026-12-13 | S1-07 | Review | Ventana con barra lateral redimensionable que recuerda su ancho. Endurecimiento: protocolo `forja://app/` con la CSP en cabecera, todos los permisos denegados, sin red, sin ventanas ni navegación, e IPC validado. 27 comprobaciones en *headless* sobre el build real, todas en verde. La revisión encontró dos fallos, ya corregidos: al quitar el menú nativo se perdía el zoom con el teclado (RNF-12), y con zoom la barra lateral podía tapar la zona principal. Pendiente: probar Wayland y XWayland en el equipo del PO. |
| 2026-12-13 | S1-07 | Review | Fusionado (#56). Falta un criterio: la prueba de Wayland y XWayland en el equipo del PO. |
| 2026-12-13 | S1-08 | Review | Abrir con Ctrl+O, arrastrando o desde la línea de comandos (instancia única). Pantalla de carga con fases y cancelar con Esc (reinicia el motor). Bienvenida con recientes. Los ficheros que no se pueden abrir se rechazan sin cerrar el proyecto abierto. 41 comprobaciones *headless* sobre el build real, todas en verde. Incidencia: una limpieza del sistema vació el scratchpad (Node 24, scripts del tablero y de comprobación); se reinstaló Node 24 verificando la suma y se rehicieron los scripts. |
| 2026-12-13 | S1-07 | Review | Prueba en el escritorio del PO, con su permiso: Wayland nativo y XWayland con los mismos resultados (ventana, escala 1, fuentes, selector real del portal, instancia única). Hecha con perfil aislado; las ventanas se cerraron y no quedó ningún proceso. Cierra el último criterio: se fusiona con el PR de S1-08. |
| 2026-12-13 | S1-08 | Review | La revisión encontró 2 fallos, corregidos con un test cada uno, que falla sin el arreglo: cancelar mientras el motor arranca mostraba un error falso, y dos operaciones simultáneas sobre los recientes podían perder una entrada. |
| 2026-12-13 | S1-07, S1-08 | Hecho | Fusionadas (#57 cierra #7 y #8). |
| 2026-12-13 | S1-09 | En curso | **Decisión del PO:** los miembros del árbol (RF-03) salen de S1-09 y pasan a la historia nueva S2-20 (#58, 3 pts), después de S1-10. Interpretación del filtro: busca en todo el APK, desde el motor (con un árbol perezoso, filtrar solo lo desplegado no serviría). |
| 2026-12-13 | S1-09 | Review | Árbol virtualizado por niveles con filtro en todo el APK (`tree/filter`, protocolo 0.2), teclado WAI-ARIA y `/` para filtrar. Con Element (55 767 nodos) todo desplegado, el desplazamiento va a p50 16,7 ms y p95 16,8 ms. La medición destapó dos fallos, corregidos con test: desplegar miles de nodos era cuadrático (ahora los avisos se agrupan) y el primer recorrido iba a 30 fps (`TreeLayout` calcula por delante). **Pendiente:** *long tasks* de 55 a 90 ms al pintar el filtro o al desplegar un paquete de unas 1000 clases (RNF-01); la causa está en React Aria. Propuesta: abordarlo en S3-08. Pasan 136 tests de la app, 93 del motor, las 26 comprobaciones funcionales y las 28 de endurecimiento. |
| 2026-12-13 | S1-09 | Review | `/code-review` encontró 5 fallos y están corregidos. Primero: un filtro nuevo enseñaba un momento la respuesta del anterior. Segundo: el foco se perdía cuando una respuesta sustituía el árbol que lo tenía. Tercero: Esc podía llevarse el foco del campo cuando terminaba de revelar la clase. Cuarto: → → sobre un paquete que aún cargaba saltaba al hermano siguiente. Quinto: un filtro con punto no encontraba clases de paquetes que jadx renombra (`a.do`). El del motor lleva un test de contrato que fallaba antes del arreglo. Los de la app llevan una comprobación funcional cada uno: tres fallaban con el código anterior, y la de Esc no consigue provocar la carrera con Binary Eye. |
| 2026-12-13 | S1-09 | Hecho | Fusionada (#59 cierra #9). **Decisión del PO:** las *long tasks* de 55 a 90 ms (RNF-01) se abordan en S3-08, que verificará RNF-01 con el benchmark del corpus. |
| 2026-12-13 | S1-10 | Review | Vista de código con CodeMirror 6 de solo lectura: tema sacado de los tokens, Iosevka, números de línea, guías de sangría y línea activa. Colorea con la gramática de Java y, por encima, con las anotaciones de jadx; el protocolo pasa a la 0.3 con el tipo `constant`, y los valores de un `enum` se anotan aunque jadx no los marque. Medido con Element: desde la caché, p95 de 53 ms (RNF-03 pide ≤ 150); en frío, p95 de 512 ms. El aviso de carga sale a los 159–180 ms, solo en las aperturas lentas. Hay una *long task* de 95 ms en la primera apertura y ninguna después. CE-1: [comparativa con jadx-gui](screens/sprint-1/s1-10-ce1-vs-jadx-gui.png) con su tema por defecto y con el oscuro, capturada en un weston *headless*, sin red y con un HOME aislado. La autocrítica cazó dos fallos de CSP, ya corregidos: los estilos de CodeMirror (el editor vive ahora en un *shadow root*) y teclear sobre una selección (ahora se rechaza `beforeinput`). Pasan 149 tests de la app y 95 del motor, más las comprobaciones sobre el build real: 29 funcionales, 26 de regresión del árbol y 28 de endurecimiento. **Sin verificar de punta a punta:** el estado de error de la vista, porque no hay forma real de provocarlo (si el motor cae, el proyecto se cierra). **Para la review:** al abrir una clase, el foco se queda en el árbol; `/` desde el código va al filtro; la declaración de una clase interna sale centrada. **Incidencia:** un reinicio de la máquina vació el scratchpad; los scripts de comprobación viven ahora en `.local-checks/`, fuera de git. **Para el NOTICE de S1-12:** entran 15 paquetes de CodeMirror y Lezer, todos MIT. |
| 2026-12-13 | S1-10 | Review | `/code-review` encontró 3 fallos y están corregidos, cada uno con una prueba que fallaba antes. **Primero:** volver a una clase que fue lenta enseñaba "Decompiling…" al instante aunque llegara de la caché, porque el aviso se guardaba por clase y no por petición (comprobación nueva: aviso a los 21 ms antes, ninguno después). **Segundo:** buscar los valores de un `enum` costaba valores × anotaciones, y se paga en cada petición, también desde la caché: una clase generada con 300 `enum` entre 60 000 campos tardaba 23,2 s desde la caché; ahora, 57 ms (test de contrato nuevo, límite 1 s). **Tercero:** las decompilaciones compartían el pool del árbol y del filtro, y jadx no puede pararlas, así que unas pocas lentas dejaban el árbol esperando. Ahora tienen hilos propios, y abrir otra clase cancela la petición anterior (test del servidor nuevo). Una segunda pasada sobre los arreglos encontró uno más: con 2 núcleos el pool nuevo tenía un solo hilo, y la clase siguiente esperaba a la que el usuario dejó; ahora tiene tantos hilos como el compartido (test con 2 núcleos). Tras los arreglos: 98 tests del motor, 152 de la app; 29 funcionales de la vista, 26 del árbol y 28 de endurecimiento; caché p95 58 ms. |
| 2026-12-13 | S1-10 | Hecho | Fusionada (#60 cierra #10). |
| 2026-12-14 | S2-10 | Backlog | **Decisión del PO:** pide ver los recursos (AndroidManifest.xml, strings.xml…) en el Sprint 2. Ya estaban en S2-10 (#22, RF-31); sus criterios nombran ahora el manifest, los `res/values/*.xml` que jadx genera desde `resources.arsc` y Ctrl+F dentro del fichero. La tabla de strings filtrable (S2-11, #23) sigue en el Sprint 3. El Sprint 2 se queda en 75 pts. |
| 2026-12-14 | S1-12, S2-01 | Planificación | **Decisión del PO:** S1-12 (release con AppImage) se queda en el Sprint 1, porque su objetivo dice "desde el AppImage descargado". Orden: S1-13, S1-11 y S1-12; S2-01 (pestañas) se adelanta si el sprint sigue abierto. |
| 2026-12-14 | S1-13 | En curso | **Decisión del PO:** JetBrains Mono sustituye a Iosevka en todo lo que viene del APK (código, árbol, migas y glifos). Historia nueva S1-13 (#62, 2 pts): el compromiso del sprint pasa a 57 pts. |
| 2026-12-14 | S1-13 | En curso | **Decisiones del PO**, viendo el código a 13/20 y a 14/22: el código sigue en 14/22. JetBrains Mono es un 20 % más ancha que Iosevka, así que la barra lateral empieza en 320 px en vez de 280, para que en el árbol quepan los mismos caracteres. |
| 2026-12-14 | S1-13 | Review | JetBrains Mono v2.304 sustituye a Iosevka: release oficial, bajada por dos vías (zip y git) que coinciden byte a byte, con los SHA-256 en el design system (§12). Son 3 ficheros de unos 93 KB, frente a cerca de 1 MB cada uno de Iosevka. Con la fuente nueva: 31 comprobaciones de la vista de código (la fuente se carga de verdad en 400, 600 y cursiva, con las ligaduras desactivadas), 26 del árbol y 28 de endurecimiento, más 152 tests de la app. Se corrigió una comprobación que dependía de la suerte: buscaba una cadena entre las líneas pintadas. CE-1 repetida (`s1-13-ce1-vs-jadx-gui.png`). |
| 2026-12-14 | S1-13 | Review | `/code-review` encontró un fallo y está corregido: el ancho de la barra se guardaba al arrancar aunque nadie la moviera, así que cualquier perfil que hubiera abierto la app ya tenía 280 guardado y nunca vería los 320. Ahora solo se guarda al mover la barra, con una clave nueva (`v2`). De la antigua se respeta cualquier ancho salvo 280, que se toma como el valor por defecto. Pruebas que fallaban sin el arreglo: 3 tests de `layout` y una comprobación funcional en tres arranques (perfil nuevo, perfil antiguo con 280 y relanzamiento). Además apuntó algo para el PO: JetBrains Mono trae cirílico y griego, así que un nombre con una letra cirílica que imita a una latina (`MainАctivity`) se ve igual que el latino. Con el subconjunto latino de Iosevka, esa letra salía en otra fuente y se notaba por casualidad. |
| 2026-12-14 | S1-13 | Hecho | Fusionada (#63 cierra #62). Además, la propuesta #64 del equipo (marcar identificadores con caracteres no ASCII, por los homoglifos) queda pendiente del PO, sin sprint. |
| 2026-12-14 | S1-11, S1-12 | Planificación | **Decisión del PO:** S1-11 pasa al final del Sprint 2, para probar de punta a punta los dos sprints; el equipo la re-estima de 3 a 5 pts. RNF-16 (cero red) se verificaba con ella, así que el PO añade a S1-12 una comprobación mínima: en CI, el AppImage arranca, abre un APK y muestra código dentro de `unshare -rn`. El Sprint 1 queda en 54 pts, con S1-12 como única historia pendiente; el Sprint 2 sube a 80. |
| 2026-12-14 | Review (adelantada) | Decisiones del PO | **Cuestionario de decisiones pendientes:** (1) la propuesta #64 (homoglifos) entra en el Sprint 2 como **S2-21** (2 pts, Must), y el Sprint 2 sube a 82; (2) en cuanto salga v0.1.0, review y retro del Sprint 1; S2-01 no se adelanta; (3) la release publica `SHA256SUMS` y una atestación de procedencia de GitHub (criterio nuevo en S1-12); (4) se aprueba el design system v1.1 (los dos tonos de brasa del botón primario). Vista de código: (5) al abrir una clase **el foco pasa al código**, y Esc vuelve al árbol (historia nueva **S1-14**, #66, 1 pt; el Sprint 1 queda en 55); se confirman sin cambios (6) `/` lleva al filtro desde el código, (7) la declaración de una clase interna sale centrada y (8) el editor sin anillo de foco. |
| 2026-12-14 | S1-14 | Review | Al abrir una clase, el foco pasa al código en cuanto se muestra; si tarda, cuando llega, salvo que la persona haya movido el foco mientras tanto. Si falla, el foco va a "Try again" ([captura](screens/sprint-1/s1-14-fail.png)). Esc vuelve a la clase en el árbol; antes cierra la búsqueda o quita la selección. **Pruebas:** 14 comprobaciones funcionales nuevas (foco al abrir, Esc, reabrir, clase interna, doble clic, clase lenta, moverse mientras tanto, fallo y reintento); el estado de error se prueba de punta a punta por primera vez, inyectando el fallo en el IPC. Controles negativos: sin S1-14 fallan 7, y sin la protección de "no quitar el foco" falla la de moverse mientras tanto. Regresión: vista de código 38 de 38, árbol 26 de 26, endurecimiento 28 de 28 y 155 tests. |
| 2026-12-14 | S1-14 | Review | `/code-review` encontró un fallo y está corregido. Para saber si la persona había movido el foco, se comparaba el elemento del DOM; pero el árbol a veces rehace la fila él solo (al llegar una respuesta del filtro), y entonces el foco se quedaba en el árbol sin que nadie lo moviera. Ahora, si la fila de origen ya no está en la página, cuenta la clase de la fila. Prueba nueva (`race`): abrir con ↓ e Intro mientras llega otra respuesta del filtro. Sin el arreglo fallaba 3 de 3; con él pasa 3 de 3. Regresión completa en verde. |

## Review

*Pendiente.*

## Retrospectiva

*Pendiente.*
