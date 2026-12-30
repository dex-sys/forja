# Sprint 5: Mantenimiento

## Planning (2026-12-28)

> El PO aceptó el Sprint 4 y pidió arreglar antes de Frida los fallos moderados y leves anotados hasta ahora. Frida
> pasa al [Sprint 6](sprint-6.md), sin cambios. El alcance y la versión los eligió él; los puntos y el orden son
> del equipo.

**Objetivo:** *"Lo que ya hace Forja lo hace bien, también con ficheros raros, clases enormes y solo con el teclado."*

**Milestone:** [Sprint 5](https://github.com/dex-sys/forja/milestone/6) · **Compromiso:** 61 puntos ·
**Release prevista:** `v0.4.1`, que publica el PO.

| Orden | Issue | Qué se arregla | Gravedad | Pts |
|---|---|---|---|---|
| 1 | #190 | Más límites y limpieza de datos con ficheros dañados | Moderada | 5 |
| 2 | #191 | El proyecto guardado se puede sustituir, quedar antiguo o callar un aviso | Moderada | 5 |
| 3 | #189 | Nombres muy largos que no se abren ni guardan sus notas | Moderada | 5 |
| 4 | #192 | Un grafo y jadx leen a la vez el mismo método | Moderada | 2 |
| 5 | #193, #100 | Usos que «Find usages» no encuentra o calla | Moderada | 3 + 2 |
| 6 | #194 | Llamadas por una interfaz propia dibujadas como de `Object` | Moderada | 3 |
| 7 | #195 | Esperas por una clase lenta al abrir otro APK y al renombrar | Moderada | 5 |
| 8 | #197 | Grafo de flujo de un método grande dentro de un `try` | Moderada | 5 |
| 9 | #196 | Volver a otra línea u otro sitio tras renombrar o moverse | Moderada | 5 |
| 10 | #198, #168 | Foco perdido y avisos del lector de pantalla; AvPág en la paleta | Moderada | 4 + 1 |
| 11 | #199 | Hooks de Frida que no cargan o son de otro método | Moderada | 5 |
| 12 | #200 | Recuperarse de una caída y no dejar restos | Leve | 5 |
| 13 | #185 | Firmas de las listas con el nombre original de los tipos | Leve | 3 |
| 14 | #201 | Nombre al exportar, Ctrl+F en clases enormes y `package-info` | Leve | 3 |

**Orden:** primero lo que puede perder trabajo o parar Forja, luego lo que da una respuesta equivocada, y al final lo que
molesta. **Orden de recorte:** desde el final de la tabla hacia arriba.

**Además, sin puntos** (acción 4 de la [retrospectiva del Sprint 4](sprint-4.md#retrospectiva)): instalar el `.deb` en
Ubuntu e importar un `.jadx` guardado por la propia jadx-gui.

**Fuera, por decisión del PO:** el rendimiento (#114 y #124). RNF-01 y RNF-02 siguen sin cumplirse del todo.
**#140 se cierra** sin trabajo: ya estaba arreglado en la 0.3.0.

## Cómo trabajamos

- Un PR por fila, con una prueba por caso que falla sin el arreglo, una revisión y la CI en verde.
- Los casos se leyeron en el código, y no todos se han reproducido. **Lo primero de cada fila es reproducirlos;** el que
  no se pueda se dice y no se arregla a ciegas.
- Los detalles de #190 se publican con su arreglo, no antes: el repositorio es público.
- Sin funciones nuevas. Lo que se encuentre por el camino sigue la regla de siempre
  ([plan, apartado 3.1](../04-plan-sprints.md)).

## Decisiones

| Fecha | Decisión | Descartado y por qué | Cómo se revierte |
|---|---|---|---|
| 2026-12-28 | **Mantenimiento antes que Frida** (decisión del PO) | Seguir con Frida: añadiría código sobre fallos conocidos | Cambiar el orden de los sprints 5 y 6 |
| 2026-12-28 | **La versión es la 0.4.1** (decisión del PO) | 0.5.0: solo hay arreglos, y ese número queda para Frida | Cambiarla antes del tag |
| 2026-12-28 | **Las historias de Frida conservan su número, `S5-01` a `S5-11`,** aunque pasen al Sprint 6 | Renumerarlas: los ADR y las issues ya las citan, y S2-06 o S3-01 también se hicieron en otro sprint | Renombrar issues y documentos |

## Seguimiento

| Fecha | Issue | Estado | Nota |
|---|---|---|---|
| 2026-12-28 | #190 Ficheros dañados | Hecho | Un nombre enorme en la tabla de recursos agotaba la memoria al abrir el APK; reproducido, y arreglado con un tope. Un proyecto con millones de entradas se rechaza, y Forja no escribe lo que después no abriría. Lo que el motor escribe en la terminal va sin caracteres de control. Los tres APK del corpus abren igual. |
| 2026-12-29 | #191 El proyecto guardado | Hecho | Si el proyecto guardado no está o no se puede usar, el enlace no se toca: Forja lo avisa y no guarda hasta que vuelva o se elija otro sitio. Reabrir el proyecto abierto toma lo último, también lo escrito mientras se lee el APK. Los avisos van numerados, y cerrar uno no esconde el siguiente. De paso, "Try again" ya recoge lo que la ventana aún no había mandado. |
| 2026-12-29 | #189 Nombres muy largos | Hecho | Lo que el motor nombra vuelve a él tal cual, mida lo que mida. Las notas, marcadores y nombres se guardan sobre identificadores de hasta 70.000 caracteres; si no cabe, lo dice, igual que si un cambio no llega a guardarse. Un APK de prueba nuevo tiene una clase, un método y un fichero con nombres de 5.000. |
| 2026-12-29 | #192 Un lector para cada uno | Hecho | Reproducido sin depender del azar: si se prepara un rastreo de un método mientras jadx lo lee, jadx se pierde. Ahora cada uno lee su copia. |
| 2026-12-29 | #193 y #100 Usos que faltaban | Hecho | La búsqueda sigue las funciones del compilador (`access$…`) hasta quien las llama, con las listas que jadx tenía al cargar: la respuesta ya no depende de lo que se haya abierto. Las clases cuyo bytecode usa el símbolo y cuyo Java no lo escribe salen en un grupo aparte, con acceso a su smali. |
| 2026-12-29 | #194 Interfaces propias | Hecho | Reproducido con ficheros de prueba. La función es de la clase o interfaz de fuera que la declara, según lo que jadx sabe de Android y Java; si nadie la conoce, de la primera que jadx no conoce o de la que nombra el código. También pasaba con una clase que amplía `Activity` y promete `Runnable`: salía `Activity.run`. |
| 2026-12-29 | #195 Clases lentas | Hecho | Si a los 2 s el APK de antes sigue ocupado, el nuevo se abre en otro motor. Esc cancela el renombrado que espera, y al salir o abrir otro fichero se guarda lo demás y se pregunta por él, con el motivo de verdad. Uno que ya ha empezado termina, para que el motor y el proyecto no tengan nombres distintos. |
| 2026-12-29 | #197 Flujo dentro de un `try` | Hecho | 500 bloques con 4 manejadores: de 27 s a unos 40 ms, juntando las líneas que van a un mismo bloque cuando son demasiadas. Los grafos normales no cambian. Cerrar la pestaña detiene el dibujo. De paso, el grafo de llamadas de una cadena de 700 funciones que llaman a la misma librería baja de 1,8 s a 0,1 s. |
| 2026-12-29 | #196 Volver al sitio | Hecho | Los cuatro casos se han reproducido. Cada sitio guarda el símbolo en el que está, contado desde el final, como ya hacía el código en pantalla al renombrar; si el símbolo no está, su línea y su columna. De paso, la barra de estado corta los textos largos: con un nombre de casi 200 letras ensanchaba toda la ventana. |
| 2026-12-29 | #198 y #168 Foco y lector de pantalla | Hecho | Ocho casos reproducidos con el teclado, cada uno con su prueba. Sin pestañas, el foco va al árbol; lo que desaparece se lo da a lo que lo contiene. "Use the original name" ya se había arreglado con #195. No se ha probado con un lector de pantalla de verdad, solo lo que se le entrega. |
| 2026-12-29 | #199 Hooks de Frida | Hecho | Los cuatro casos se han reproducido, los dos primeros con Frida 17.31.1 en un emulador: a `$x` lo llama `_$x`, y en el constructor de un `enum` o de una clase interna con tipos genéricos no ve los parámetros que añade el compilador, así que Forja lo dice y no copia nada. Los scripts nuevos cargan y registran las llamadas allí. De paso, una lista ya no sale como `[object Object]`. |
| 2026-12-29 | #200 Cortes y restos | Hecho | Los tres primeros casos, reproducidos en la app: con la ventana caída se ofrece recargar y todo sigue; reabrir el mismo APK no hereda los fallos del motor anterior; la carpeta temporal desaparece al salir y también si se mata el motor. Las variables de Java, con pruebas de la orden que lanza el motor; no con el paquete instalado. |
| 2026-12-29 | #185 Tipos de las firmas | Hecho | El árbol, los símbolos, las notas y los grafos escriben los tipos como el código, y al renombrar una clase se rehacen las firmas que la nombran. Con NewPipe (99.000 nombres) el índice pasa de 224 a 287 ms, una vez por APK. |
| 2026-12-29 | #201 Tres detalles | Hecho | El nombre al exportar, la búsqueda más allá de 10.000 coincidencias (se siguen contando y marcando 10.000, pero F3 llega a todas, en los dos sentidos) y el título de `package-info`. Una prueba por caso. |
| 2026-12-29 | `.deb` en Ubuntu | Hecho | En una máquina virtual con Ubuntu 24.04.5 y su restricción de AppArmor activa: se instala, abre un APK como usuario normal con el sandbox puesto, no intenta conectarse fuera y al desinstalarlo solo queda la caché de AppArmor. Era el paquete de la CI de #217, sin #185 ni #201. De paso, con las variables de Java puestas también abre (#200). |
| 2026-12-29 | `.jadx` de jadx-gui | Hecho | Guardado por jadx-gui 1.5.7 con tres nombres y dos comentarios: entra todo, cada cosa en su sitio. El fichero se queda como prueba de punta a punta. |
| 2026-12-29 | Revisión antes de publicar | Hecho | De todo lo que cambia desde la 0.4.0, a petición del PO. Seis hallazgos, arreglados con una prueba cada uno. El más serio, de #185: en un APK al que le falta la clase que contiene a otra, un campo con cierto tipo genérico dejaba sin funcionar «Go to class or symbol». |

## Review

**Aceptada por el PO el 2026-12-30,** con la retrospectiva. Cierra con la `v0.4.1`, que encargó publicar tras una última revisión.

**Objetivo:** que lo que ya hace Forja lo haga bien, también con ficheros raros, clases enormes y solo con el teclado.
Están hechas las 14 filas de la tabla y las dos comprobaciones sin puntos. No hay funciones nuevas.

| Qué cambia para quien la usa | Issues |
|---|---|
| Un APK o un proyecto dañados no agotan la memoria ni paran la ventana | #190 |
| El proyecto guardado no se sustituye ni se queda antiguo sin avisar | #191 |
| Las clases y métodos con nombres de miles de letras se abren y guardan sus notas | #189 |
| «Find usages», los grafos y los rastreos no callan usos ni dibujan funciones que no existen | #192, #193, #100, #194 |
| Una clase lenta o un método enorme no dejan esperando | #195, #197 |
| «Back», las pestañas y el foco vuelven a donde se estaba | #196, #198, #168 |
| Los hooks de Frida copiados cargan, o Forja dice por qué no se puede | #199 |
| Tras una caída se puede seguir, y no quedan ficheros temporales | #200 |
| Las firmas usan los nombres del código; buscar, exportar y `package-info`, afinados | #185, #201 |

- **Velocidad:** los 61 puntos de la tabla, como en los sprints 2, 3 y 4.
- **Calidad al cierre:** la CI del último PR pasa entera. El motor tiene 571 métodos de prueba, contados en el código (545 en la
  0.4.0); las de la app y las de punta a punta, en la tabla de abajo.

| Pruebas | 0.4.0 | 0.4.1 |
|---|---|---|
| Unitarias de la app | 1.074 | 1.138 |
| De punta a punta | 142 | 166 |

- **Rendimiento:** no era el objetivo. El índice de símbolos de NewPipe tarda 287 ms en vez de 224, una vez por APK.
  RNF-01 y RNF-02 siguen sin cumplirse del todo (#114 y #124, fuera por decisión del PO).
- **Defectos nuevos, leves y anotados:** deshacer un renombrado que espera a una clase lenta no se puede cancelar (#210), y
  volver a un marcador que no llegó a verse puede acabar en otra línea tras renombrar (#212).
- **Sin comprobar:** un lector de pantalla de verdad (#198); un APK real con una clase que no termina de decompilarse
  (#195); y, en Frida, los nombres con espacios y un método llamado `class` (#199).

## Retrospectiva

Aceptada por el PO el 2026-12-30.

**Las acciones del Sprint 4**

| Acción | Resultado |
|---|---|
| 1. Lo que lee datos del APK se prueba con ficheros hostiles en su propio PR | Cumplida en #190 y #189, que traen los suyos |
| 2. Un fallo de tiempos se da por arreglado cuando la prueba lo fuerza | Cumplida en #192 y #195. En #217 no: la prueba que fallaba en la CI pasa con otra forma de matar la ventana, pero la causa es una suposición |
| 3. Lo que depende de los nombres del usuario se comprueba en un APK real con muchos nombres | A medias: en #185 se midió con NewPipe, pero los renombrados se probaron en los APK de prueba |
| 4. Probar el `.deb` en Ubuntu y un `.jadx` de jadx-gui | Cumplida, las dos sin fallos |
| 5. Probar Frida en un móvil antes de programar | A medias: se ha probado en un emulador, por #199. Falta el móvil |

**Qué fue bien**
- **Reproducir primero.** Cambió el arreglo de varias filas: en #199, probar con Frida enseñó que a `$x` lo llama `_$x`.
- **Probar donde se usa costó poco:** el emulador, una máquina virtual y jadx-gui, y cada uno resolvió una duda abierta.
- **La revisión de cada PR** siguió encontrando fallos. El más serio, en #201: una búsqueda que podía no terminar.

**Qué fue mal**
- **Arreglos que estropeaban otra cosa.** La primera versión de #201 traía tres fallos nuevos, y solo los vio la revisión.
- **Un cambio de protocolo a medias** (#216): subió en Java y no en TypeScript. Hay una prueba para eso, pero solo se había
  lanzado una parte de ellas antes de la revisión.
- **El guion que comprueba el paquete supone un perfil limpio.** En Ubuntu pareció un fallo al reabrir, y era el guion.
- **Ninguna revisión de PR vio el fallo más serio** que quedaba en #185. Salió al revisar el sprint entero.

**Acciones**
1. **Antes de pedir la revisión se lanzan todas las pruebas unitarias,** no solo las de la carpeta tocada.
2. **Un arreglo pequeño se revisa igual que uno grande:** los tres detalles de #201 dieron siete hallazgos.
3. **Frida se prueba en un móvil antes de programar nada** del Sprint 6. El emulador ya funciona.
4. **Antes de cada versión se revisa todo lo que cambia desde la anterior,** no solo cada PR.
