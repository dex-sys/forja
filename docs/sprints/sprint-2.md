# Sprint 2: Navegar

## Planning (2026-12-18)

**Objetivo:** *"Sigo el rastro de cualquier símbolo (definición, usos, búsqueda, smali y
recursos) sin tocar el ratón."*

**Milestone:** [Sprint 2](https://github.com/dex-sys/forja/milestone/2) · **Compromiso:**
55 puntos, la velocidad del Sprint 1 · **Release prevista:** `v0.2.0`.

**Decisiones del PO en la planning:**
- **El grafo pasa al Sprint 3.** Salen la épica E10 entera (S2-15 a S2-19, 28 pts) y del
  objetivo "veo el flujo de un método como en IDA". Con ellos el sprint pasaba de 82 pts, y
  de 69 solo en Must.
- **Ir a definición (S2-02) y buscar usos (S2-04) son lo más importante:** van primero y no se
  recortan.
- **S1-11, las pruebas e2e sin red de los dos sprints, va al final**, como se decidió el
  2026-12-14.

Las historias, en el orden en que se harán:

| Orden | Issue | Historia | Pts |
|---|---|---|---|
| 1 | #73 | Comprobación sin red en cada PR de la app (acción de la retro del S1) | 1 |
| 2 | #14 | S2-02 · Ir a definición con Ctrl+clic o F12 | 5 |
| 3 | #16 | S2-04 · Panel de usos / xrefs | 5 |
| 4 | #15 | S2-03 · Historial atrás y adelante | 3 |
| 5 | #17 | S2-05 · Ir a clase o símbolo, búsqueda difusa | 5 |
| 6 | #13 | S2-01 · Pestañas de clases | 3 |
| 7 | #58 | S2-20 · Miembros en el árbol | 3 |
| 8 | #21 | S2-09 · Vista smali y alternancia Java ↔ smali | 5 |
| 9 | #20 | S2-08 · Buscar en la clase abierta con estilo propio | 2 |
| 10 | #22 | S2-10 · Árbol de recursos y visor XML/Manifest | 5 |
| 11 | #19 | S2-07 · Búsqueda global | 8 |
| 12 | #64 | S2-21 · Marcar identificadores con caracteres no ASCII (homoglifos) | 2 |
| 13 | #24 | S2-12 · Atajos completos y hoja de atajos | 3 |
| 14 | #11 | S1-11 · Pruebas e2e sin red de los Sprints 1 y 2 | 5 |

**Orden de recorte (aprobado por el PO el 2026-12-18):** si vamos por detrás,
primero S2-12 (la hoja de atajos; los atajos de cada historia van con ella) y después S2-08.
S2-02 y S2-04 no se recortan.

> **2026-12-21, decisión del PO:** S2-08 pasa delante de S2-10, que reutiliza su barra para
> Ctrl+F en los recursos. Así S2-08 deja de poder recortarse, y el único recorte que queda es
> S2-12.

**Por qué este orden:**
- La comprobación sin red va primero, para que vigile todo el sprint.
- Ir a definición y usos abren la navegación; el historial y las pestañas viven de ella.
- La búsqueda global, la historia más grande, va cuando ya están las piezas que reutiliza
  (resultados navegables y smali).

**Cómo trabajamos** (acciones de la retro del S1):
- una pasada de `/code-review` por PR; los defectos no críticos, a mantenimiento (§3.1);
- perfiles aislados en todas las comprobaciones locales;
- antes de la release, seguir el README en un Debian 13 limpio;
- más margen al estimar las historias de foco y teclado.

**Consecuencia para el Sprint 3:** recibe el grafo (15 pts Must, 5 Should y 8 Could), así que
supera de largo los 55 pts. Su planning tendrá que recortar alcance.

## Seguimiento

| Fecha | Historia | Estado | Nota |
|---|---|---|---|
| 2026-12-18 | Planning | Hecho | Compromiso de 55 pts (tablero ajustado: S1-11 a 5 pts, S2-20 y S2-21 con sus puntos). El grafo (#48–#52) pasa al milestone del Sprint 3. |
| 2026-12-18 | #73 | Decisión del PO | Aprueba el orden de recorte (S2-12 y después S2-08). Sobre la comprobación sin red, el PO apuntó que casi todos los usuarios tendrán internet. El equipo aclaró que precisamente por eso importa: no prueba que Forja funcione sin red, sino que no envía nada fuera del equipo cuando hay red (RNF-16), y fue la que cazó la descarga del diccionario. El PO mantiene #73 como primera tarea. |
| 2026-12-18 | S2-02 | Decisión del PO | **El menú contextual del código sale siempre** con las acciones de navegación (ir a definición y, con S2-04, buscar usos). Las que no se pueden usar donde se abre siguen en la lista, desactivadas y con su atajo. Entra como criterio de S2-02 (#14). |
| 2026-12-18 | #73 | Hecho | Fusionada (#75). La comprobación sin red y del *sandbox* corre en todos los PR; `package` y `verify` son checks obligatorios de `main`. Control negativo: un `fetch` deliberado hace fallar `verify`. |
| 2026-12-18 | S2-02 | Hecho | Fusionada (#76 cierra #14). La pasada de revisión encontró tres fallos en el código nuevo; se corrigieron en el mismo PR, con control negativo. El PO lo probó en su equipo. |
| 2026-12-18 | S2-04 | Hallazgo | Los usos de constantes (`R.id.share`) no están en las listas de jadx: javac copia el valor y jadx escribe el nombre al decompilar. El panel lo avisa y ofrece buscar en todas las clases. |
| 2026-12-18 | S2-04 | Hecho | Fusionada (#77 cierra #16). La pasada de revisión encontró cuatro fallos en el código nuevo (sobrecargas de constructor, `new Outer.Inner()`, dos formas de que el panel se quedara buscando); se corrigieron en el mismo PR, con control negativo. |
| 2026-12-18 | S2-03 | Decisión del PO | Solo los saltos entran en el historial; el árbol sigue la navegación sin quitar el foco; botones atrás y adelante junto a la ruta de la clase. Criterios refinados en #15. |
| 2026-12-18 | S2-03 | Hecho | Fusionada (#78 cierra #15). La pasada de revisión encontró dos fallos en `pathTo` (hermanas ofuscadas `a` y `a$b`, y una rama que no carga); se corrigieron en el mismo PR, con control negativo. |
| 2026-12-18 | S2-05 | Decisión del PO | Clases y miembros en la misma búsqueda, con las clases primero; Ctrl+N y Ctrl+P la abren. Una caja flotante sobre el código. Criterios refinados en #17. |
| 2026-12-18 | S2-05 | Hallazgo | La primera versión tardaba 231 ms con 50 000 clases y una letra, que casi todos los nombres contienen (el criterio pide menos de 50 ms). Con un índice sin reservas de memoria, el descarte de los nombres que no pueden entrar y la búsqueda repartida entre núcleos, baja a 6–12 ms (hasta 35 con la máquina cargada); con Element, 5–38 ms (una vez 47 ms con la máquina cargada). |
| 2026-12-18 | S2-05 | Hallazgo | En la prueba, `onCreate` ponía por delante clases con las letras sueltas (`RepeatOnLifecycleKt$repeatOnLifecycle…`), porque las clases van primero. Ahora una mayúscula tras una minúscula de la consulta tiene que caer en un inicio de palabra, como en IntelliJ; las clases siguen primero (decisión del PO). |
| 2026-12-18 | S2-05 | Hecho | Fusionada (#79 cierra #17). La pasada de revisión encontró cinco fallos en el código nuevo (la espera del índice y su construcción no se podían cancelar, los métodos desaparecían si coincidían 50 clases o más, la caja se reabría al reabrir el APK y un Intro rápido abría un resultado de la consulta anterior); se corrigieron en el mismo PR, cada uno con su control negativo. |
| 2026-12-20 | S2-01 | Decisión del PO | La previsualización la reutilizan el clic simple y el Intro del árbol, ir a definición, un uso, Ctrl+N y Atrás/Adelante; se fija con doble clic. Un historial único para todas las pestañas. Ctrl+Tab va en el orden de la barra. Criterios refinados en #13. |
| 2026-12-20 | S2-01 | Hallazgo | Al preguntar al PO dije que el árbol ya abría una clase con un clic; la abría con Intro o doble clic. Se lo corregí y volvió a decidir: el clic simple previsualiza y deja el foco en el árbol, como pide RF-05. |
| 2026-12-20 | S2-01 | Hecho | Fusionada (#80 cierra #13). La pasada de revisión encontró tres fallos en el código nuevo (las pestañas llamaban a acciones de un render anterior, volver a abrir una clase desde el árbol perdía dónde se había dejado y una pestaña fija de una clase interna no se juntaba con la de su clase); se corrigieron en el mismo PR, cada uno con su control negativo. |
| 2026-12-20 | S2-20 | Decisión del PO | Bajo cada clase, sus clases internas, sus campos y sus métodos, cada grupo en el orden del código. Cada fila con su nombre y su firma. Todos los miembros, también los sintéticos, marcados. Se abren como las clases. Criterios refinados en #58. |
| 2026-12-20 | S2-20 | Hallazgo | jadx solo conoce la línea de un método después de decompilar su clase, así que el árbol la lee de la información de depuración del dex. Las clases internas, que en S1-09 iban por nombre, pasan a ir también en el orden del código. |
| 2026-12-20 | S2-20 | Hecho | Fusionada (#81 cierra #58). La pasada de revisión encontró dos fallos en el código nuevo: jadx cambia los miembros de una clase al decompilarla (133 de 2963 clases de Binary Eye), y el filtro releía la información de depuración en cada tecla. Se corrigieron en el mismo PR; el primero, con control negativo. |
| 2026-12-21 | S2-09 | Decisión del PO | El smali se ve en la misma pestaña, con un selector «Java \| Smali» y Ctrl+Mayús+S. Cada pestaña recuerda su vista y las clases nuevas se abren en Java. Ir a definición, buscar usos y el menú contextual funcionan también en el smali. Criterios refinados en #21. |
| 2026-12-21 | S2-09 | Hallazgo | jadx da el smali sin decompilar, y no cambia al decompilar la clase (comprobado en 290 clases). Los ids de Forja ya tienen forma smali (`Lpkg/C;->m(I)V`), así que la navegación en smali reutiliza la de Java sin cambios. |
| 2026-12-21 | S2-09 | Hecho | PR #82 fusionado. Una pasada de revisión con 4 hallazgos: 3 arreglados en el PR con su test (pestaña en smali con el sitio del Java, smali en la cola de las decompilaciones, clases sintéticas que las pestañas tomaban como suyas) y 1 descartado tras comprobarlo (el smali no cambia al decompilar: 0 diferencias en 2.899 clases de Binary Eye y 773 de NewPipe). |
| 2026-12-21 | S2-10 | Decisión del PO | Los recursos van en un nodo «Recursos» al final del árbol de clases. Desde el Manifest se navega a sus clases (activities, services, receivers, providers), que jadx ya enlaza. Los ficheros que no son texto ni imagen muestran una ficha con tipo y tamaño. Ctrl+F en los recursos reutiliza la barra de S2-08, que pasa delante. |
| 2026-12-21 | S2-08 | Decisión del PO | Ctrl+F ya funcionaba desde S1-10 con el panel de CodeMirror. La historia lo cambia por una barra propia: contador, interruptores de mayúsculas, palabra y regex con Alt+C/W/R, anterior y siguiente, avisos, y marcas de las coincidencias junto a la barra de desplazamiento. La barra sigue abierta, con su texto, al cambiar de clase o de pestaña. |
| 2026-12-21 | S2-08 | Hecho | PR #83 fusionado. Una pasada de revisión con 3 hallazgos, arreglados en el PR con su test y control negativo: Esc en un botón de la barra no la cerraba, un segundo Ctrl+F perdía la regex, y F3 con la barra cerrada ignoraba la dirección. |
| 2026-12-21 | S2-10 | Hallazgo | jadx enlaza con sus clases las del Manifest binario de un APK, pero no las de un Manifest en texto. El adaptador lee él mismo los componentes (`ManifestAnnotations`), así que funciona en los dos casos y los tests no dependen de un APK binario. |
| 2026-12-21 | S2-10 | Hallazgo | R8 acorta los nombres de los recursos: en Binary Eye, 632 de 926 ficheros se llaman como `res/-1.xml`. jadx recupera el nombre de verdad desde `resources.arsc`, y el árbol usa ese; la ficha dice la ruta real en el APK. |
| 2026-12-21 | S2-10 | Hallazgo | Buscar usos no mira los recursos. De una activity que solo nombra el Manifest, el panel dice «No usages found». Queda como mejora posible: usos en el Manifest y en los layouts. |
| 2026-12-22 | S2-10 | Hecho | PR #84 fusionado. Una pasada de revisión con 4 hallazgos, arreglados en el PR con su test y control negativo: texto decodificado sin límite, una imagen con el tamaño de la anterior, un tipo desconocido que tiraba la ficha y `->` en una ruta tomado por un miembro. |
| 2026-12-22 | S2-07 | Decisión del PO | La búsqueda va en una pestaña del editor (Ctrl+Mayús+F), con nombres, código y recursos activados. El APK se decompila al buscar por primera vez y el texto queda en memoria, nada en disco. Las clases del paquete de la app se buscan primero. |
| 2026-12-22 | S2-07 | Hallazgo | jadx conserva procesadas las dependencias de cada clase decompilada, medio MB por clase: recorrer Element agotaría el heap. Afectaba ya a «Search all classes» de S2-04. Se descargan cada 1000 clases. |
| 2026-12-22 | S2-07 | Hallazgo | jadx no es determinista: al decompilar otra vez Binary Eye, 283 de 2899 clases cambian, casi siempre por declaraciones que se mueven. Los resultados se vuelven a localizar por el texto de su línea. |
| 2026-12-22 | S2-07 | Hecho | PR #85 fusionado. Una pasada de revisión con 6 hallazgos, arreglados en el PR con su test. Element entero: 3 min 7 s la primera búsqueda en el código y 1,1 s la segunda, con 4 GB de heap. La lista de resultados es propia: el árbol de React Aria pasaba de 50 ms en cada actualización. |
| 2026-12-23 | S2-21 | Decisión del PO | Se marca todo carácter no ASCII de los nombres del APK, con subrayado y un indicador U+ en el árbol y las pestañas. El filtro y Ctrl+N encuentran los nombres que imitan letras latinas; la búsqueda global sigue siendo literal. |
| 2026-12-23 | S2-21 | Hallazgo | El issue partía de que jadx conserva esos nombres, y no es así: los renombra (`Mainctivity`). Forja conserva ahora los de letras visibles de izquierda a derecha y deja renombrados los demás. Informado al PO. |
| 2026-12-23 | S2-21 | Hecho | PR #86 fusionado. Una pasada de revisión con 6 hallazgos, arreglados en el PR con su test: entre otros, la ficha no salía al mover el ratón dentro del código y algunos caracteres invisibles no se veían en smali. El PO aprueba mostrar los nombres reales. |
| 2026-12-23 | S2-12 | Decisión del PO | La hoja se abre con Ctrl+/, F1 y un botón en la barra de estado (en un teclado español, Ctrl+/ es Ctrl+Mayús+7). Es una ventana con buscador. Atajos nuevos para cambiar de zona, fijar la pestaña, cerrar las demás y cerrar los usos. |
| 2026-12-23 | S2-12 | Hecho | PR #87 fusionado. Una pasada de revisión con 6 hallazgos, arreglados en el PR con sus pruebas: entre otros, mantener Esc pulsado para cerrar la hoja podía cancelar la apertura de un APK. La regresión destapó que la búsqueda (S2-07) pasa a veces de 50 ms por unos milisegundos: #88, mantenimiento. |
| 2026-12-23 | S1-11 | Decisión del PO | Playwright y axe-core como dependencias de desarrollo; un APK propio ampliado en vez de uno real; la auditoría de accesibilidad entra ya. El check será obligatorio en `main` tras 10 pasadas seguidas sin fallos. Los grafos quedan fuera, porque pasaron al Sprint 3. |
| 2026-12-23 | S1-11 | Hallazgo | axe encuentra cuatro defectos no críticos: la pestaña activa apunta a un panel que no existe (#89) y tres textos de Ctrl+N no llegan al contraste mínimo (#90). La prueba los admite con su issue y falla si aparece otro. |
| 2026-12-23 | S1-11 | Hecho | PR #91 fusionado. Una pasada de revisión con 1 hallazgo, que la guarda de red cazó también en el primer CI: Playwright lanzaba un `git fetch` en los PR. Tras 10 pasadas seguidas en verde, `e2e` es un check obligatorio de `main`. |
| 2026-12-23 | #93, #94, #95 | Decisión del PO | Tras probar la candidata 0.2.0, pide ver la selección de texto, una fuente más estándar en el árbol (elige DejaVu Sans Mono) y una barra de menús clásica. Entran en la 0.2.0. Los comentarios, el gráfico de llamadas entre clases (#52) y React Native con Hermes (#96) van al Sprint 3, los comentarios (#31) los primeros. |
| 2026-12-23 | #93, #94 | Hecho | PR #97. La línea del cursor tapaba la selección. Revisión sin hallazgos importantes. |
| 2026-12-23 | #95 | Hecho | PR #98. Revisión: tres hallazgos, corregidos con sus pruebas. |
| 2026-12-23 | #99 | Hecho | PR #101. El PO pregunta si los usos funcionan entre ficheros. Comparado con el bytecode de Binary Eye, no falta ningún fichero con un uso directo, pero 3.733 métodos no mostraban las llamadas a través de su interfaz o su clase padre; ahora, ninguno. Revisión: tres hallazgos, corregidos. Queda #100, a mantenimiento. |

## Review

*Aceptado por el PO el 2026-12-23, tras probar la candidata 0.2.0.* Pidió comprobar antes que «Find
usages» funciona entre ficheros; de ahí salió #99, arreglado antes de publicar.

**Objetivo:** seguir el rastro de cualquier símbolo sin tocar el ratón. Las 14 historias del compromiso
están fusionadas, y también lo que el PO pidió al probar la primera candidata.

| Qué se puede hacer ahora | Atajo | Captura |
|---|---|---|
| Ir a la definición | F12, Ctrl+clic | [menú del código](screens/sprint-2/s2-02-menu.png) |
| Ver los usos de un símbolo | Mayús+F12 | [panel de usos](screens/sprint-2/s2-04-usages.png) |
| Volver atrás y adelante | Alt+←/→ | [el árbol sigue la navegación](screens/sprint-2/s2-03-tree-follows.png) |
| Ir a una clase o un símbolo | Ctrl+N | [miembros](screens/sprint-2/s2-05-members.png) |
| Tener varias clases abiertas | Ctrl+Tab | [pestañas](screens/sprint-2/s2-01-many.png) |
| Ver los miembros en el árbol | → | [miembros en el árbol](screens/sprint-2/s2-20-members.png) |
| Cambiar entre Java y smali | Ctrl+Mayús+S | [smali](screens/sprint-2/s2-09-smali.png) |
| Buscar en la clase | Ctrl+F | [barra de búsqueda](screens/sprint-2/s2-08-find.png) |
| Buscar en todo el APK | Ctrl+Mayús+F | [búsqueda global](screens/sprint-2/s2-07-search.png) |
| Leer el Manifest y los recursos | | [Manifest](screens/sprint-2/s2-10-manifest.png) |
| Descubrir nombres que imitan a otros | | [ficha del carácter](screens/sprint-2/s2-21-tip.png) |
| Consultar los atajos | F1, Ctrl+/ | [hoja de atajos](screens/sprint-2/s2-12-sheet.png) |
| Usar los menús clásicos | Alt, F10 | [barra de menús](screens/sprint-2/s2-23-edit.png) |
| Ver el texto seleccionado | Mayús+flechas | [selección](screens/sprint-2/s2-22-selection.png) |
| Leer el árbol en DejaVu Sans Mono | | [árbol](screens/sprint-2/s2-22-tree.png) |

- **Velocidad:** los 55 puntos del compromiso, sin recortes, y 6 más de dos historias añadidas al final
  (S2-22 y S2-23): 61 puntos y 16 historias. El Sprint 1 dio 55.
- **Calidad al cierre:**
  - la app tiene 389 tests, el motor 281 y hay 27 pruebas de punta a punta, todos en verde;
  - cinco checks son obligatorios en `main`; dos de ellos vigilan que Forja no se conecte a nada;
  - la revisión de cada PR encontró 55 defectos en total; 54 se arreglaron en su mismo PR.
- **Rendimiento con Element** (31 420 clases, 4 GB de heap): la primera búsqueda en el código tarda
  3 min 7 s, porque decompila todo el APK; las siguientes, 1,1 s.
- **Deuda conocida**, en mantenimiento y sin sprint: #69 (Esc y un paquete plegado), #71 (se cierra al
  comprobar el README con esta release), #88 (la búsqueda pasa a veces de 50 ms), #89 y #90
  (accesibilidad), #100 (ficheros con un uso que jadx no escribe).
- **Sin comprobar:** un lector de pantalla real, un teclado español físico (AltGr y la barra de menús), y en
  Hyprland la pantalla completa y Alt+arrastrar.

## Retrospectiva

Propuesta del equipo. El PO puede añadir puntos.

**Qué fue bien**
- **El orden funcionó.** Definición y usos primero, y la búsqueda cuando ya existían las piezas que
  reutiliza. No hubo que recortar nada.
- **Una sola pasada de revisión por PR bastó.** Se arreglaron sus hallazgos con un test que fallaba
  antes, sin las once pasadas de S1-14.
- **La comprobación sin red en cada PR** vigiló todo el sprint. La de S1-11 cazó una conexión en su
  primer CI, aunque era de la herramienta de pruebas.
- **Preguntar al PO al empezar cada historia** evitó rehacer trabajo.

**Qué fue mal**
- **Dos preguntas al PO partían de un dato falso:** que un clic en el árbol ya abría la clase (S2-01) y
  que jadx conservaba los nombres no ASCII (S2-21). Hubo que corregirlas después.
- **El foco y el teclado siguen dando defectos** en casi todas las historias de interfaz: paneles
  vacíos con el foco, Esc que actúa dos veces, flechas que no responden.
- **Las pruebas de punta a punta llegaron al final.** Hasta S1-11, las de cada historia eran scripts
  locales, fuera del repositorio y del CI.
- **El límite de 50 ms se mide solo en local** y con margen escaso: #88 apareció al cerrar el sprint.
- **Quedaron procesos de prueba abiertos cinco días** tras la release v0.1.0: la comprobación sin red
  cerraba su lanzador y no la app. Arreglado al cerrar el sprint.
- **La selección de texto no se veía y nadie del equipo lo notó.** Las pruebas miraban qué estaba
  seleccionado, no qué se pintaba. Lo encontró el PO al usar la app.

**Acciones para el Sprint 3**
1. **Comprobar en el código o en jadx cada dato** antes de usarlo en una pregunta al PO.
2. **Cada historia de interfaz añade su prueba a `app/e2e`** en el mismo PR, con el foco al abrir, al
   cerrar y al cargar despacio.
3. **Arreglar #88 al empezar,** antes de los grafos, que también cargarán la ventana.
4. **Al acabar cada historia, comprobar que no quedan procesos de prueba abiertos.**
5. **Recortar en la planning:** el Sprint 3 pasa de 92 puntos, y #96 está sin estimar, frente a una velocidad de
   55 a 61.
6. **Dar al PO una versión para probar a mitad de sprint,** no solo al cierre.
