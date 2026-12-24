# Sprint 3: Seguir un dato

## Planning (2026-12-23)

**Objetivo:** *"Selecciono un dato y veo en un grafo por qué funciones pasa; veo el flujo de un método y
sus llamadas; y dejo notas que se guardan."*

**Milestone:** [Sprint 3](https://github.com/dex-sys/forja/milestone/3) · **Compromiso:** 61 puntos, el
tope de la velocidad real (55 a 61) · **Release prevista:** `v0.3.0`.

> La planning se hizo dos veces el mismo día. La primera ponía delante los comentarios y dejaba el grafo de un
> método para el Sprint 4. Después, el PO pidió la épica **Rastreo de un dato** (E11) y puso los grafos por
> delante de las notas. Lo que sigue es lo vigente.

**Decisiones del PO:**
- **El rastreo de un dato (#103) es la prioridad.** Se elige un dato en el código y un grafo enseña por qué
  funciones pasa. No es el grafo de llamadas: una función que se llama pero no toca el dato no sale.
- **Después, los grafos** (E10, #48 a #52, en su orden), que reutilizan la vista del rastreo.
- **Las notas (#31) ceden el sitio** y van detrás.
- **Trabajo sin supervisión** hasta la mañana del 2026-12-24, con el equipo como **PO delegado**. Sus
  decisiones están en [su tabla](#decisiones-del-po-delegado). Publicar, cambiar permisos o relajar «cero red»
  sigue reservado al PO.

| Orden | Issue | Historia | Pts |
|---|---|---|---|
| 1 | #88 | La búsqueda global pasa a veces de 50 ms (acción de la retro del S2) | 2 |
| 2 | #104 | S3-15 · Spike: flujo de un dato desde jadx y layout del grafo | 2 |
| 3 | #105 | S3-16 · Rastreo: argumentos y retornos, en una pestaña | 8 |
| 4 | #106 | S3-17 · Rastreo: campos, interfaces y certeza | 8 |
| 5 | #107 | S3-18 · Rastreo: grafos grandes, minimapa y búsqueda | 5 |
| 6 | #108 | S3-19 · Rastreo: exportar a HTML | 2 |
| 7 | #48 | S2-15 · Spike: grafo de flujo desde jadx | 1 |
| 8 | #49 | S2-16 · Motor: grafo de flujo de un método | 5 |
| 9 | #50 | S2-17 · Vista de grafo de flujo de método | 5 |
| 10 | #51 | S2-18 · Modo clase: llamadas entre métodos | 5 |
| 11 | #52 | S2-19 · Grafo de llamadas de un método, abierto a mano, y grafos como imagen | 8 |
| 12 | #28 | S3-02 · Proyecto: guardar, abrir y autoguardado | 5 |
| 13 | #31 | S3-05 · Notas en el código y panel | 5 |

**Pasan al Sprint 4,** con el motivo en cada issue: #23, #27, #29, #30, #32, #35, #36, #37 y #96. Con lo que ya
tenía, suma 59 puntos y publica la `v1.0.0`.

**Orden de recorte:** desde el final de la tabla hacia arriba. La épica E11 no se recorta.

**Cómo trabajamos esta vez:**
- las acciones de la retro del S2: comprobar cada dato en el código, una prueba en `app/e2e` por historia de
  interfaz que mire lo que se pinta, y ningún proceso de prueba abierto al acabar;
- cada PR demuestra su resultado: tabla de criterios con su prueba, un control negativo y capturas revisadas;
- una sola tarea pesada a la vez en el equipo del PO.

**Riesgos:**
- **R-12:** el flujo de datos sale de la representación interna de jadx. El spike (#104) decide antes de
  comprometer la vista.
- **R-13:** layout lento o ilegible con muchos nodos. Hay un límite visible y se dibuja fuera de la interfaz.
- **R-15, nuevo:** que el grafo aparente ser completo cuando no lo es. Lo incierto y lo cortado se dicen
  siempre, y se contrasta una muestra con el smali de un APK real.

## Decisiones del PO delegado

| Fecha | Decisión | Descartado y por qué | Cómo se revierte |
|---|---|---|---|
| 2026-12-23 | **Compromiso de 61 puntos,** con #28 (proyecto) dentro, porque sin él las notas no se guardarían | Dejar #28 fuera y guardar las notas aparte: habría que rehacerlo con el proyecto | Mover #28 y #31 al Sprint 4 |
| 2026-12-23 | **#48 baja de 2 a 1 punto y #50 de 8 a 5:** el layout y la vista los hace antes el rastreo | Mantener los puntos y sacar #52: el PO pidió los cinco | Reestimar en la próxima planning |
| 2026-12-23 | **Al Sprint 4 pasa también #96 (React Native y Hermes),** que era Must | Meterla y sacar las notas: el PO puso las notas en el orden de esta noche y #96 no | Cambiar su milestone |
| 2026-12-23 | **ADR-0006:** el flujo sale del bytecode por la API de entrada de jadx | El SSA de jadx: es API interna, obliga a decompilar (10 a 15 s frente a 0,65 s) y no ve lo que jadx simplifica | Cambiar `MethodCode`, la única pieza que lee instrucciones |
| 2026-12-23 | **Layout propio, sin dependencias nuevas** | dagre y elkjs: 7,7 y 3,2 s con 1.000 nodos, y no saben dónde está el origen | Sustituir `graph/layout.ts` por una de las dos |
| 2026-12-23 | **Solo se empieza desde Java;** en smali la acción sale desactivada | Empezar desde un registro de smali: jadx no dice qué registro hay en cada sitio | Añadir esas anotaciones y habilitar la acción |
| 2026-12-23 | **Maqueta de la vista** ([`trace.html`](../design-system/mockups/trace.html)). El trazo discontinuo y la palabra *possible* marcan lo que no es seguro | Colores para lo seguro y lo posible: no los distingue todo el mundo | Cambiar la vista, que solo depende del protocolo |
| 2026-12-24 | **"Trace this value" con Ctrl+Mayús+T** | Ctrl+Alt+T, el de la maqueta: abre el terminal en Ubuntu. Alt+F12, junto a los otros F12: XFCE lo usa | Una línea en `shortcuts.ts` y otra en `code-editor.ts` |
| 2026-12-24 | **Un grafo nuevo se abre a un tamaño que se lea (75 % como poco),** centrado en el origen, aunque no quepa entero | Encajarlo siempre: con cinco funciones el texto ya era demasiado pequeño. El botón "Fit" lo sigue haciendo | `READABLE` en `graph/view-math.ts` |
| 2026-12-24 | **Al ocultar lo posible se va también lo que colgaba de ello,** y una librería se queda si es el único camino a una función de la app. El pie dice cuántas hay ocultas | Quitar solo las líneas: quedarían funciones sueltas, sin decir cómo llegó el dato | `graph/filter.ts` |
| 2026-12-24 | **El grafo empieza con 100 funciones y crece hasta 1.500:** Mayús+E añade 100 y E sigue solo por la función elegida, 25 más cada vez | Sin máximo: un rastreo puede pasar de miles y nadie lo lee. Dejarlo en 2.000: quedaban tareas sueltas de hasta 65 ms en la ventana | `TRACE_MAX` en `shared/protocol.ts` y `MAX_TRACE_LIMIT` en el motor |
| 2026-12-24 | **El minimapa es solo para el ratón;** con el teclado se mueve el grafo con Mayús+flechas | Darle foco: otra parada del tabulador para hacer lo mismo | `Minimap.tsx` |
| 2026-12-24 | **Buscar en el grafo mira solo lo dibujado** | Buscar también en lo que falta: para eso están la búsqueda global y "Show 100 more" | `graph/find.ts` |
| 2026-12-24 | **Se exporta lo que se ve,** con sus filtros, y el documento lo dice | Exportar siempre el grafo entero: no sería lo que se estaba mirando | `document` en `graph/trace-store.ts` |
| 2026-12-24 | **Exportar con Ctrl+E,** solo en el grafo | Ctrl+S: hará falta para guardar el proyecto (#28) | Una línea en `shortcuts.ts` |
| 2026-12-24 | **Los callbacks se siguen, siempre como posibles** | Cortar ahí: en Android casi toda la interfaz pasa por ellos, y el grafo parecería completo | La llamada a `callBack` en `DataTrace.java` |
| 2026-12-24 | **[ADR-0007](../adr/0007-grafo-de-flujo.md): los bloques del grafo de flujo salen del bytecode** y los coloca un layout propio | Los bloques y regiones de jadx: son API interna y los descarta al acabar. dagre y elkjs: entre 6 y 33 veces más lentos | Cambiar `MethodFlow` en el motor o `graph/flow-layout.ts` |
| 2026-12-24 | **En la vista Java, un bloque sin Java enseña su smali, marcado** | Esconderlo o unirlo a otro: el grafo diría un flujo que no es el del código | `FlowText` en el motor |
| 2026-12-24 | **"Sí" y "no" dicen lo que vale la condición que se lee,** no si el bytecode salta. Si no se puede saber, no dicen nada | Llamar "sí" a la rama que salta: en Java saldría al revés muchas veces, porque el compilador salta cuando la condición es falsa | `FlowConditions` en el motor |
| 2026-12-24 | **Espacio abre el grafo de flujo,** y Espacio o Intro sobre un bloque vuelven al código. También está en el clic derecho y en el menú Go | Otro atajo con Ctrl: Espacio es la tecla de IDA y en el código, que no se edita, no hacía nada | La tecla está en `shortcuts.ts` y `code-editor.ts` |
| 2026-12-24 | **Maqueta del grafo aprobada** ([`flow.html`](../design-system/mockups/flow.html)): los casos y los `catch` son etiquetas sobre el bloque al que llega la flecha, no sobre la flecha | Etiquetas sobre las flechas: con muchos casos se tapan entre sí | `tagsOf` en `flow-model.ts` |
| 2026-12-24 | **Un bloque enseña 30 líneas:** si tiene más, las primeras y la última, que es la de la condición | Enseñarlas todas: un bloque largo no deja ver el grafo | `MAX_LINES` en `flow-model.ts` |
| 2026-12-24 | **Cifra para un método de 500 bloques:** 1 segundo hasta verlo y ninguna tarea de más de 50 ms | Exigir menos: los cuatro mayores de Binary Eye se colocan en 53 ms o menos | Cambiarla en el ADR-0007 |
| 2026-12-24 | **Criterios de #28,** en el [backlog](../03-backlog.md#s3-02--criterios-de-aceptación) | — | Cambiarlos ahí y en el issue |
| 2026-12-24 | **Cada APK se guarda solo en el perfil,** sin preguntar; "Save project as…" lo lleva a un `.forja.json` donde se quiera y desde entonces se autoguarda ahí | Pedir un fichero al abrir: estorba a quien solo quiere mirar | `project-files.ts` |
| 2026-12-24 | **De los proyectos automáticos sin notas, renombres ni marcadores se guardan los 20 últimos.** Los que tienen algo del usuario no se borran nunca | Guardarlos todos: el perfil crecería sin fin | `KEPT_UNUSED` en `project-files.ts` |
| 2026-12-24 | **Si el fichero se cambió fuera de Forja, se pregunta:** "Reload it", "Keep mine" o "Not now" | Que gane el último: se perdería trabajo sin avisar | `conflict` en `main/index.ts` |
| 2026-12-24 | **Dependencia de desarrollo nueva: `ajv` 6.15.0** (MIT, ya venía con eslint). Solo la usan los tests, para comprobar el esquema; no va en la app | Comprobar el esquema a mano: probaría nuestro código y no el esquema | Quitarla de `package.json` con su test |
| 2026-12-24 | **"Show calls in the class" con Ctrl+Mayús+K,** clic derecho o el menú Go. Con el cursor fuera de toda clase, como al abrirla, usa la del fichero | Exigir el cursor dentro: al abrir una clase no haría nada | `classAt` en `code-model.ts` |
| 2026-12-24 | **Las demás clases salen plegadas,** una caja cada una: las que llaman a la izquierda y las llamadas a la derecha | Todas las funciones sueltas: la clase mayor de Binary Eye suma 696 | `calls-model.ts` |
| 2026-12-24 | **Lo que añade el compilador y nadie llama no sale en el grafo,** salvo los inicializadores, que se ejecutan solos | Enseñarlo todo: son puentes y copias que no están en el Java | `unseen` en `Calls.java` |
| 2026-12-24 | **Una nota se ata al símbolo y a la instrucción, no al número de línea,** y la dibuja la app. Enmienda el [ADR-0004](../adr/0004-formato-proyecto.md) | Entregarlas a jadx como comentarios suyos: solo salen en Java, mezcladas con los suyos, y cada cambio decompila la clase otra vez | `NotePlaces.java` y `note-marks.ts` |
| 2026-12-24 | **Maqueta de las notas aprobada** ([`notes.html`](../design-system/mockups/notes.html)): la nota va al final de su línea, en rojo tenue, y una marca junto al número | Una línea propia encima del código, como los comentarios de jadx: movería los números de línea | `.cm-note` en `code-editor.ts` |
| 2026-12-24 | **Un clic fuera no cierra la caja si tiene cambios;** Esc los descarta. Suprimir borra sin preguntar, y Ctrl+Z lo deshace | Preguntar antes de borrar: con deshacer sobra | `NoteBox.tsx`, `edits.ts` |
| 2026-12-24 | **Licencias permitidas en los paquetes npm:** MIT, ISC, BSD, 0BSD, Apache-2.0, OFL-1.1, Zlib, CC0, Unlicense, BlueOak y Python-2.0. Otra hace fallar la compilación | Solo avisar: nadie lee los avisos. Las de copyleft (GPL, LGPL, MPL) no entran sin decidirlo aparte | `ALLOWED_LICENCES` en `scripts/licences.mjs` |
| 2026-12-24 | **La licencia de Chromium no se enseña en "About":** se dice qué fichero es y se abre su carpeta | Mostrarla: son varios megas de HTML ajeno dentro de la app | `LicencesPane.tsx` |
| 2026-12-24 | **La dirección del proyecto sale como texto,** sin enlace | Un enlace que abra el navegador: la app no toca la red ni pide a otro que lo haga | `AboutPane.tsx` |
| 2026-12-24 | **"Show call graph" con Ctrl+Mayús+G,** clic derecho o el menú Go. Si donde está el cursor no hay un método del APK, dice por qué | Abrir el de la clase en su lugar: no es lo que se ha pedido | `callGraphAt` en `code-model.ts` |
| 2026-12-24 | **Las cajas se abren de 25 en 25 y hasta 500.** Cada lado dice cuántas quedan | Abrirlas todas: a `Object.<init>` la llaman miles | `MAX_SHOWN` en `Calls.java` |
| 2026-12-24 | **La imagen es el grafo entero, en PNG o SVG,** sin leyenda ni selección. El rastreo de un dato sigue saliendo en HTML | Exportar solo lo que se ve en pantalla: habría que juntar trozos | `picture.ts` |
| 2026-12-24 | **Ctrl+Z deshace notas solo con el código a la vista.** En un grafo deshace el grafo | Deshacer siempre notas: cambiaría una que no se ve | `canUndo` en `App.tsx` |

## Seguimiento

| Fecha | Historia | Estado | Nota |
|---|---|---|---|
| 2026-12-23 | Planning | Hecho | Compromiso de 61 puntos. Se crean la épica E11 (#103) y sus cinco historias. |
| 2026-12-23 | #88 Búsqueda global | Hecho | El motor baja a `nice 10` al estar listo y cada respuesta lleva 1.000 sitios como mucho. La comprobación de S2-07 pasa 10 de 10. |
| 2026-12-23 | #104 Spike del rastreo | Hecho | [ADR-0006](../adr/0006-rastreo-de-un-dato.md) y maqueta. El prototipo sigue como código de #105. |
| 2026-12-24 | #105 Rastrear un dato | Hecho | "Trace this value" en el menú contextual, en Go y con Ctrl+Mayús+T abre un grafo en una pestaña ([captura](screens/sprint-3/s3-16-trace.png)). 36 tests de contrato con el grafo exacto; 20 aristas al azar de Binary Eye contrastadas con el smali, las 20 correctas; ninguna tarea de más de 50 ms con un grafo de 100 funciones y 417 líneas. |
| 2026-12-24 | #106 Campos, interfaces y certeza | Hecho | Filtros para ocultar lo posible y las librerías ([captura](screens/sprint-3/s3-17-trace-filters.png)); reflexión, código nativo, arrays y callbacks con su test. 48 tests de contrato. Dos muestras de 20 aristas de Binary Eye contra el smali: en la primera salió una mal (una variable confundida con otro valor de su registro), que se arregló en #105; en la segunda, las 20 bien. |
| 2026-12-24 | #107 Grafos grandes | Hecho | El grafo crece por trozos hasta 1.500 funciones, se para y se continúa, con minimapa y búsqueda ([límite](screens/sprint-3/s3-18-trace-limit.png), [búsqueda](screens/sprint-3/s3-18-trace-find.png)). Probado en Element, ampliado hasta 2.000: ninguna tarea de más de 50 ms al ampliarlo; el motor llega a 3,6 GB, 2,4 de ellos por abrir el APK. En Element, el primer rastreo tarda 4,4 s y uno llegó a 6,1 s (#114). |
| 2026-12-24 | #108 Exportar a HTML | Hecho | Un fichero HTML sin red, con el grafo y sus tablas ([en Forja](screens/sprint-3/s3-19-trace-export.png), [el documento](screens/sprint-3/s3-19-trace-document.png)). El e2e lo abre en una ventana aparte: solo pide su propio fichero, y un APK llamado `<img src=x onerror=…>` se lee como texto. 1.500 funciones: 0,6 s y 3,2 MB. Con esto acaba la épica E11 (#103). |
| 2026-12-24 | #48 Spike del grafo de flujo | Hecho | [ADR-0007](../adr/0007-grafo-de-flujo.md). Prototipo en `jadx-adapter` probado con Binary Eye: smali e instrucciones coinciden en 3.564 de 3.564 métodos, y el método mayor (454 bloques) se coloca en 53 ms. |
| 2026-12-24 | #49 Motor del grafo de flujo | Hecho | `method/cfg` da los bloques con su smali o su Java, y las flechas con su tipo y con lo que vale en cada una la condición que se lee. 50 tests de contrato. En los 16.796 métodos de Binary Eye, 13.497 `if` contrastados con el operador del smali: ninguno mal; en otros 1.497 no se puede saber y no dice nada. |
| 2026-12-24 | #50 Vista del grafo de flujo | Hecho | Espacio sobre un método abre su grafo, como en IDA ([bucle](screens/sprint-3/s2-17-flow-loop.png), [switch](screens/sprint-3/s2-17-flow-switch.png), [excepción](screens/sprint-3/s2-17-flow-try.png)). Java o smali sin perder el bloque, y todo con el teclado. El método mayor de Binary Eye (454 bloques) se pinta en unos 0,5 s. |
| 2026-12-24 | #28 Proyecto | Hecho | Lo que se hace en un APK se guarda solo y vuelve al abrirlo: pestañas, orden, Java o smali, cursor ([captura](screens/sprint-3/s3-02-project-restored.png)). "Save project as…" lo lleva a un `.forja.json` ([captura](screens/sprint-3/s3-02-project-saved.png)). Escritura atómica; si no puede guardar, lo dice ([captura](screens/sprint-3/s3-02-project-not-saved.png)). Sin probar a mano: los diálogos nativos, que el e2e contesta por su cuenta. |
| 2026-12-24 | #51 Llamadas en una clase | Hecho | Ctrl+Mayús+K abre quién llama a quién en la clase ([captura](screens/sprint-3/s2-18-calls.png)), con las demás clases plegadas ([desplegada](screens/sprint-3/s2-18-calls-unfolded.png)). Clic a su código, doble clic a su grafo de flujo. 20 tests de contrato. En Binary Eye, las 94.885 instrucciones de llamada del smali, contrastadas con el grafo: ninguna falta. Al abrir una clase muy grande queda a veces una tarea de 50 a 67 ms. |
| 2026-12-24 | #31 Notas | Hecho | `;` sobre una línea escribe una nota ahí mismo, en Java o en smali ([captura](screens/sprint-3/s3-05-notes.png)), y Ctrl+Mayús+N las lista todas ([panel](screens/sprint-3/s3-05-notes-panel.png)). Siguen en su sitio al cerrar y abrir Forja. En las clases mayores de Binary Eye, el motor dice dónde va una nota en 47 ms o menos. Con 1.000 notas en una clase queda a veces una tarea de 55 a 60 ms. |
| 2026-12-24 | #36 About y licencias | Hecho | Help > "About Forja" dice las versiones y deja copiarlas ([captura](screens/sprint-3/s3-10-about.png)), y enseña la licencia de cada componente ([licencias](screens/sprint-3/s3-10-licences.png)). En la app empaquetada son 110, y se leen los 109 textos que se enseñan. Compilar falla con una licencia no permitida. |
| 2026-12-24 | #52 Llamadas de un método | Hecho | Ctrl+Mayús+G abre un método en el centro y cada caja se abre a mano por cada lado, también entre ficheros ([captura](screens/sprint-3/s2-19-call-graph.png)). Los grafos de llamadas y de flujo se exportan en PNG y SVG ([exportado](screens/sprint-3/s2-19-exported.png)). En Binary Eye, abrir de 25 en 25 hasta 301 cajas tarda 165 ms o menos cada vez. |
| 2026-12-24 | #131 Defecto del rastreo | Hecho | Lo encontró el PO: el rastreo se paraba en una función llamada desde una clase interna y decía que nadie la llamaba. En su APK, el grafo pasa de 19 a 64 funciones. Los grafos de llamadas tenían el mismo hueco. |

## Review

*Aceptado por el PO el 2026-12-24, tras leer el informe de la noche.* Pidió además publicar una versión
intermedia, la 0.3.0. Lleva también siete historias del Sprint 4 y la primera parte de #96 (React Native).
Las de su plan que quedan siguen en el [Sprint 4](sprint-4.md).

**Objetivo:** seguir un dato por las funciones que recorre, ver el flujo de un método y sus llamadas, y dejar
notas que se guardan. Las 13 historias del compromiso están fusionadas.

| Qué se puede hacer ahora | Atajo | Captura |
|---|---|---|
| Rastrear un dato | Ctrl+Mayús+T | [grafo del rastreo](screens/sprint-3/s3-16-trace.png) |
| Quitar del rastreo lo posible y las librerías | | [filtros](screens/sprint-3/s3-17-trace-filters.png) |
| Ampliar un rastreo y buscar en él | Mayús+E, E, Ctrl+F | [límite](screens/sprint-3/s3-18-trace-limit.png) |
| Exportar un rastreo a HTML | Ctrl+E | [documento](screens/sprint-3/s3-19-trace-document.png) |
| Ver el flujo de un método | Espacio | [bucle](screens/sprint-3/s2-17-flow-loop.png) |
| Ver las llamadas de una clase | Ctrl+Mayús+K | [clase](screens/sprint-3/s2-18-calls.png) |
| Ver las llamadas de un método | Ctrl+Mayús+G | [método](screens/sprint-3/s2-19-call-graph.png) |
| Escribir notas en el código | ; | [notas](screens/sprint-3/s3-05-notes.png) |
| Guardar el proyecto, solo o en un fichero | Ctrl+S | [proyecto](screens/sprint-3/s3-02-project-restored.png) |

- **Velocidad:** los 61 puntos del compromiso, sin recortes. El Sprint 2 dio 61 y el 1, 55.
- **Calidad al cierre:** la app tiene 887 pruebas unitarias, el motor 505 y hay 104 de punta a punta. Se saltan
  dos: una necesita un APK enorme y la otra, la app empaquetada.
- **Defecto encontrado por el PO:** el rastreo se paraba en las funciones llamadas desde una clase interna
  (#131). Arreglado y comprobado con su APK.
- **Defecto encontrado al cerrar:** «Find usages» fallaba con los símbolos que usa una lambda (#160): el 2 % en
  Binary Eye y el 5,6 % en NewPipe. Arreglado. Venía de la 0.2.0.
- **Sin comprobar:** los diálogos nativos a mano, un lector de pantalla y un escritorio distinto al del PO.
- **Por encima de 50 ms:** abrir una clase muy grande en el grafo de llamadas (50 a 67 ms), una clase con
  1.000 notas (55 a 60 ms) y el árbol de una app enorme (hasta 215 ms). Van a #34.

## Retrospectiva

Propuesta del equipo. El PO puede añadir puntos.

**Qué fue bien**
- **Los spikes antes de la vista** (#48 y #104) evitaron depender de la parte interna de jadx y dieron un
  rastreo de 0,65 s en vez de 10 a 15.
- **Contrastar los grafos con el smali de un APK real** encontró errores que las pruebas propias no veían.
- **La tabla de decisiones del PO delegado** dejó trabajar una noche entera sin preguntar, y cada decisión
  dice cómo se revierte.

**Qué fue mal**
- **El PO encontró en minutos un fallo del rastreo** que 48 pruebas de contrato no cubrían: ninguna tenía una
  llamada desde una clase interna, que en Android está por todas partes. Con #160 pasó lo mismo: salió al
  preguntar por todos los símbolos de dos APK reales, no en nuestras pruebas.
- **Pruebas intermitentes tomadas por ruido.** Dos fallos sueltos de la CI tenían la misma causa en la app:
  una parte de la ventana movía el foco un instante tarde, cuando el usuario ya estaba en otro sitio. El
  primero se arregló en la prueba (#144) y volvió por otro lado (#146).
- **El límite de 50 ms se incumple en varios casos** y se fue apuntando en vez de resolverse.
- **La CI falló varias veces por causas ajenas** (límite de Maven Central, #140), y sin el informe de la
  prueba que fallaba, porque no se podía subir.

**Acciones**
1. **Un fallo intermitente se reproduce antes de tocar la prueba,** retrasando los fotogramas de la ventana.
2. **Quien mueve el foco más tarde comprueba antes que el usuario no lo ha movido.**
3. **Las pruebas del motor parten de casos de APK reales,** no solo de código escrito para la prueba.
4. **#34 (rendimiento) entra en el Sprint 4 justo después de renombrar,** con las cifras de arriba.
5. **S5-01 prueba Frida en un móvil antes de programar nada** del Sprint 5.
