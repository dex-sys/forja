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
