# Product backlog

> **Estado:** v1.0 · **aprobado por el PO el 2026-12-12**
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
| *F1–F4 · Ambicioso* | *Futuro: no se implementa en estos 3 sprints* | — |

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

**S1-11 · Smoke test e2e sin red** (E9 · 3 pts · Must)
Como equipo queremos detectar regresiones de extremo a extremo y garantizar cero red.
- [ ] Playwright para Electron en CI (`xvfb-run`): arranca, abre un fixture, abre una clase
  y comprueba que se ve el código.
- [ ] Se ejecuta dentro de `unshare -rn` (sin red) y falla si algo intenta conectarse.
- [ ] Guarda capturas de cada pantalla como artefacto del job (material para la review).

**S1-12 · Pipeline de release (esqueleto)** (E8 · 5 pts · Must)
Como investigador quiero descargar y ejecutar el incremento sin compilar nada.
- [ ] Al hacer push de un tag `v*`: JRE con jlink, motor y Electron empaquetados en un
  **AppImage x86_64**, publicado en GitHub Releases con notas generadas.
- [ ] El AppImage arranca en Debian 13 sin Java instalado.
- [ ] Tag `v0.1.0` al cerrar el sprint.

**Total Sprint 1: 55 pts** (12 historias)

---

## Sprint 2: Navegar (en borrador, se refina en su planning)

| ID | Historia (resumen) | Épica | Pts | Prio | Criterios clave |
|---|---|---|---|---|---|
| S2-01 | Pestañas de clases (RF-05) | E3 | 3 | M | Pestaña de previsualización; Ctrl+W, Ctrl+Tab y Ctrl+PgUp/PgDn; reordenar arrastrando |
| S2-02 | Ir a definición con Ctrl+clic o F12 (RF-10) | E4 | 5 | M | Abre la clase de destino en la posición exacta; símbolo subrayado al pasar el ratón con Ctrl |
| S2-03 | Historial atrás y adelante (RF-11) | E4 | 3 | M | Alt+←/→ y botones 4/5 del ratón; recupera la posición de desplazamiento |
| S2-04 | Panel de usos / xrefs (RF-12) | E4 | 5 | M | Agrupados por clase con línea de contexto; incremental y cancelable; navegable con teclado |
| S2-05 | Ir a clase o símbolo, búsqueda difusa (RF-13) | E4 | 5 | M | Responde en menos de 50 ms con 50 000 clases; nombres actuales y originales |
| S2-06 | Paleta de comandos (RF-14) | E4 | 3 | S | Todas las acciones con su atajo |
| S2-07 | Búsqueda global (RF-20, RF-21) | E5 | 8 | M | Símbolos, código y recursos; regex y mayúsculas; resultados en streaming; cancelable |
| S2-08 | Buscar en la clase abierta con estilo propio (RF-15) | E5 | 2 | M | Coincidencias resaltadas; F3 y Shift+F3 |
| S2-09 | Vista smali y alternancia Java ↔ smali (RF-30) | E6 | 5 | M | Gramática smali propia; se mantiene el método en foco |
| S2-10 | Árbol de recursos y visor XML/Manifest (RF-31) | E6 | 5 | M | XML decodificado y resaltado; imágenes; límites de tamaño (RNF-18) |
| S2-11 | Tabla de strings (RF-32) | E6 | 3 | M | Virtualizada; filtro por nombre y valor; copiar |
| S2-12 | Atajos completos y hoja de atajos (RF-50) | E4 | 3 | M | Ctrl+/; todas las acciones del S1 y S2 |
| S2-13 | Info al pasar el ratón sobre un símbolo (RF-16) | E4 | 3 | C | Firma completa y nombre original |
| S2-14 | 🟡 Resumen del APK (RF-33) | E6 | 5 | C | Permisos y componentes exportados enlazados a su clase |

**Must + Should: 50 pts** · Could: 8 pts (entran si sobra capacidad)

---

## Sprint 3: Workbench RE (en borrador)

| ID | Historia (resumen) | Épica | Pts | Prio | Criterios clave |
|---|---|---|---|---|---|
| S3-01 | Renombrar símbolos con propagación (RF-40) | E7 | 8 | M | Tecla F2/Shift+F6; validación de identificador Java; refresco de pestañas afectadas; deshacer |
| S3-02 | Proyecto: guardar, abrir y autoguardado (RF-41, ADR-0004) | E7 | 5 | M | Escritura atómica; aviso si cambia el SHA-256; recientes |
| S3-03 | Restauración de sesión: pestañas, posiciones y árbol | E7 | 3 | M | Al reabrir el proyecto todo queda como estaba |
| S3-04 | Marcadores (RF-42) | E7 | 3 | M | Ctrl+F11 (o similar), panel y saltos por teclado |
| S3-05 | Notas inline y panel de notas (RF-43) | E7 | 5 | M | Se ven como comentario de jadx en el código; se editan desde el panel |
| S3-06 | Copiar como hook de Frida (RF-44) | E7 | 5 | M | Nombres raw, `.overload` exacto, `$init`, internas con `$`, estáticos; tests con fixtures |
| S3-07 | Ajustes (RF-51) | E2 | 3 | S | Fuente, ligaduras, interlineado y opciones de jadx |
| S3-08 | Endurecimiento del rendimiento | E9 | 5 | M | Benchmark con el corpus; caché en disco; RNF-02, RNF-03 y RNF-07 verificados y documentados |
| S3-09 | Paquete .deb e integración con el escritorio | E8 | 3 | M | `.desktop`, icono, asociación de `.apk` opcional; AppImage y .deb en la release |
| S3-10 | "Acerca de" y licencias generadas (RF-52, RNF-19) | E8 | 2 | M | Atribución de jadx; inventario completo |
| S3-11 | Recuperación completa ante caída del motor (RF-53, RNF-23) | E1 | 2 | M | Matar el motor no pierde trabajo; e2e |
| S3-12 | Release v1.0.0 | E8 | 1 | M | Notas, capturas y guía de instalación |
| S3-13 | 🟡 Importar proyecto `.jadx` de jadx-gui (RF-45) | E7 | 5 | C | Renombres y comentarios importados |

**Must + Should: 45 pts** · Could: 5 pts

---

## Backlog futuro: épicas "Ambicioso" (no se implementan ahora)

| Épica | Qué sería | Viabilidad | Riesgos y dependencias |
|---|---|---|---|
| **F1 · Frida en vivo** | Conectar a un dispositivo o emulador (USB/ADB), listar clases cargadas, activar y desactivar hooks generados desde la vista de código y ver la salida en un panel | **Alta-media.** Existe el binding `frida` para Node, pero es un módulo nativo que hay que recompilar para la ABI de Electron. Alternativa más simple: lanzar `frida` por CLI como proceso hijo | Requiere dispositivo rooteado o emulador, o frida-gadget. Hay que revisar RNF-16: el tráfico a un dispositivo local por USB/ADB es aceptable, pero conviene escribirlo como excepción explícita. Ya en v1, los nodeId raw dejan los hooks preparados |
| **F2 · Diff entre dos APKs** | Comparar dos versiones: clases y métodos añadidos, eliminados y cambiados, con diff de código | **Media.** Con nombres sin ofuscar es directo (dos `JadxDecompiler`). **Con ofuscación**, que cambia entre versiones, hace falta emparejar por firma o similitud: es un problema abierto | Memoria (dos APKs grandes, unas 2 veces la RAM); el emparejamiento difuso es investigación. Hace falta un spike |
| **F3 · Grafo de llamadas** | Grafo de llamadas alrededor de un método (*ego graph* con profundidad N), navegable | **Alta.** jadx ya da las aristas (`JavaMethod.getUsed()` / `getUseIn()`); el layout con elkjs o Cytoscape | Escala: hay que limitar la profundidad y agrupar; obtener las aristas obliga a decompilar las clases vecinas (coste) |
| **F4 · Resúmenes de clase con IA** | Explicación en lenguaje natural de una clase o método | **Media-baja dentro de las restricciones.** **Choca con "100 % local, sin red"** si se usa una API en la nube. Opción coherente: un modelo **local** (llama.cpp u Ollama) con modelos de código de 7–14B, con calidad aceptable y dependiente del hardware | Decisión de producto: o solo local, o una excepción opcional y explícita. Tamaño de los modelos, latencia y riesgo de alucinaciones (hay que mostrar fuentes y líneas) |
| *Otros candidatos* | Exportar o importar mappings (RF-46), exportar proyecto Gradle, tema claro, Windows, ARM64 | — | — |
