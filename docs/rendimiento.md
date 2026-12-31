# Rendimiento: qué cumple Forja y qué no

Medido el 2026-12-24 en el equipo de referencia (Xeon E5-1650, 12 hilos, 16 GB, Debian 13) con jadx 1.5.6 y los tres
APK del corpus, salvo las filas con otra fecha. El equipo estaba ocupado con otras
tareas, así que los tiempos pueden ser algo peores que en reposo.

Se midieron con la primera versión del benchmark. La revisión lo corrigió después: podía no contar una pausa que llegara
justo después de pintar una clase, así que **las pausas al abrir clases pueden ser mayores** que las anotadas.

| Requisito | Límite | Binary Eye (2.899 clases) | NewPipe (7.724) | Element (31.420) |
|---|---|---|---|---|
| RNF-02 · Abrir, frente a jadx solo (2026-12-30) | +10 % | **+13 %, no cumple** | **+12 %, no cumple** | +2 % |
| RNF-02 · Primer aviso en pantalla | 200 ms | 64 ms | 46 ms | 57 ms |
| RNF-03 · Clase nueva, p95 | 1,5 s | 0,65 s | 0,34 s | 0,56 s |
| RNF-03 · Clase ya vista, p95 | 150 ms | 79 ms | 77 ms | 96 ms |
| RNF-01 · Pausa al abrir el paquete mayor (2026-12-31) | 50 ms | **79 ms, no cumple** | **76 ms, no cumple** | **67 ms, no cumple** |
| RNF-01 · Pausa al quitar el filtro del árbol (2026-12-31) | 50 ms | **76 ms, no cumple** | **78 ms, no cumple** | **74 ms, no cumple** |
| RNF-01 · Pausa al filtrar el árbol (2026-12-31) | 50 ms | **63 ms, no cumple** | **57 ms, no cumple** | **55 ms, no cumple** |
| RNF-01 · Pausa al ir a la pestaña de una clase muy larga (2026-12-31) | 50 ms | sin medir | **54 ms, no cumple** | sin medir |
| RNF-07 · Memoria de la ventana (2026-12-28) | 500 MB | 411 MB | 399 MB | 409 MB |

**Lo que no cumple en la tabla es un límite conocido de la 1.0.0.** El PO lo aceptó el 2026-12-31 (#241): pausas de hasta 79 ms, y
0,35 y 0,65 s de más al abrir. Los requisitos no cambian: siguen siendo la meta.

- **Element, 100 clases seguidas:** la peor pausa fue de 351 ms. Incluye escribir en el filtro para encontrar cada clase,
  y no se ha separado qué parte es de cada cosa. Es de antes de corregir el benchmark y no se ha repetido: no entra en lo aceptado.
- **Binary Eye abre en 3,5 s** frente a 3,1 s de jadx solo: son 0,4 s fijos que en un APK pequeño pesan más.
- **RNF-02 compara con la carga de jadx, no con la ventana de jadx-gui.** Desde la segunda vez, jadx-gui puede abrir
  antes, porque guarda en disco parte de lo calculado. No se ha medido.
- **Estas medidas son con la memoria automática del motor.** Desde #33 se puede cambiar en los Ajustes; no se ha medido
  con otra.

## Qué ha mejorado ya

El motor deja de guardar una copia del grafo de usos de jadx que nadie volvía a leer. Memoria ocupada tras abrir:

| | Antes | Después |
|---|---|---|
| Element | 1.571 MB | 1.271 MB (−19 %) |
| Binary Eye | 102 MB | 87 MB (−14 %) |

Las filas del árbol y de su filtro llegan por partes, entonces de 150 en 150, y la ventana atiende entre una y otra. La peor pausa,
en ms, medida el 2026-12-28 con y sin el cambio en el mismo equipo:

| | Binary Eye | NewPipe | Element |
|---|---|---|---|
| Abrir el paquete mayor | 166 → 55 | 78 → 78 | 97 → 65 |
| Quitar el filtro | 196 → 85 | 100 → 102 | 103 → 83 |
| Filtrar | 58 → 71 | 68 → menos de 50 | 94 → menos de 50 |

- Es la peor de todas las repeticiones: 15 con el cambio y 10 sin él; en Element, 5 y 5. Al filtrar en Binary Eye pasaron
  de 50 ms 2 de 15, frente a 8 de 10 antes.
- **En NewPipe solo mejora el filtro.** Quitarlo sigue parando unos 100 ms.
- A cambio, el árbol tarda algo más en estar entero: en Element, unos 0,2 s donde antes eran 0,1.
- Se probó también con 300 filas: en Binary Eye las pausas eran algo mayores.

La primera búsqueda en el código tras volver a abrir un APK lee del disco lo que buscó la sesión anterior, en vez de
decompilarlo todo. Medido en el motor el 2026-12-28, con seis hilos, una vez por APK; los resultados son los mismos:

| | Primera vez | Al volver a abrir | En disco |
|---|---|---|---|
| Binary Eye | 9,5 s | 0,3 s | 2,9 MB |
| NewPipe | 31,8 s | 1,2 s | 16 MB |
| Element | 172 s | 2,1 s | 44 MB |

- Abrir el APK no cambia: el fichero se lee al buscar.
- **Con nombres puestos por el usuario se gana menos:** las clases que los enseñan se decompilan otra vez. Con unos 1.900
  nombres repartidos por Element, 4.589 de 31.420 clases y 52 s (medido antes del último ajuste, que ahorra unos segundos).

Cambiar de pestaña con una clase muy larga (#124, #241). El editor analizaba otra vez todo el código en cada cambio, y el árbol
se dibujaba entero dos o tres veces por acción. Ahora el análisis se guarda y el árbol solo se dibuja si cambia lo suyo. Medido el
2026-12-30 en NewPipe, con `RecyclerView`: veces que se pasó de 50 ms, de 40 cambios.

| | Antes | Después |
|---|---|---|
| A la clase larga | 40 (de 61 a 127 ms) | 7 (de 50 a 59 ms; el primero tras abrir, unos 150) |
| Desde ella | 40 (de 69 a 106 ms) | 9 (de 51 a 69 ms) |

- **Las filas del árbol llegan ahora de 75 en 75.** Al quitar el filtro en NewPipe, sin otros paquetes abiertos, ninguna pausa de
  más de 50 ms en 40 veces; con 150 eran 10 de 40. El árbol tarda unos 50 ms más en estar entero.
- **Las pausas de la tabla son la peor de 15,** con el equipo en reposo. De 50 ms se pasa, según el APK, en 3 a 10 de 15 al abrir el
  paquete mayor, en 7 a 9 al quitar el filtro, en 2 o 3 al filtrar y en 2 al ir a la clase larga.
- **El benchmark contaba su propio trabajo.** Playwright recorría la página en el hilo de la ventana mientras esperaba, y eso
  eran hasta 35 ms. Las medidas de antes del 2026-12-30 lo llevan dentro, así que no se comparan con las nuevas.
- **Abrir (RNF-02) no ha cambiado.** Se probó a preparar dos partes a la vez y no se notó. Son 0,35 s de más en Binary Eye y 0,65 s
  en NewPipe.

El primer rastreo de un dato (#114). Preparar qué clase hereda de cuál buscaba cada una en una lista que crecía con ellas. Medido en
el motor el 2026-12-31 con Element: un campo y una variable de unas 150 clases repartidas por el APK, 222 rastreos.

| | Antes | Después |
|---|---|---|
| Primera respuesta del proyecto | 4,4 s | 0,4 s |
| Las demás, mediana | 3 ms | 3 ms |
| La más lenta | 0,53 s | 0,32 y 0,48 s, en dos veces |

- **Un rastreo largo responde cada 250 ms más o menos.** Ahora también si un campo o una función se usa en miles de sitios: los
  lee a trozos.

## Qué ha costado algo

Guardar al abrir lo que jadx marca en cada clase (#165), para que decompilarla otra vez dé el mismo código. Medido el
2026-12-28: unos 0,2 s más en NewPipe y 0,1 s en Binary Eye, y entre 1 y 2 MB de memoria. Con ello **NewPipe deja de
cumplir RNF-02**: el mismo día, sin el cambio, daba +5 %. Binary Eye ya no lo cumplía el 2026-12-24 (+13 %). Element
sigue dentro (+8 %; daba −1 % el 2026-12-24, sin medirlo el mismo día no se sabe cuánto es de esto).

## Qué falta

- **El árbol aún pasa de 50 ms,** sobre todo al quitar el filtro. Bajar más pediría un árbol propio en vez del de
  React Aria, que en cada cambio copia todas las filas abiertas.
- **RNF-01 y RNF-02** en las filas de arriba que dicen «no cumple», aceptadas como límite conocido (#241).

## Cómo repetirlo

Las órdenes están en [`app/README.md`](../app/README.md) y [`engine/README.md`](../engine/README.md). No se ejecutan en la
CI: en una máquina compartida, los tiempos no dicen nada.
