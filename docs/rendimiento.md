# Rendimiento: qué cumple Forja y qué no

Medido el 2026-12-24 en el equipo de referencia (Xeon E5-1650, 12 hilos, 16 GB, Debian 13) con jadx 1.5.6 y los tres
APK del corpus, salvo las filas con otra fecha. El equipo estaba ocupado con otras
tareas, así que los tiempos pueden ser algo peores que en reposo.

Se midieron con la primera versión del benchmark. La revisión lo corrigió después: podía no contar una pausa que llegara
justo después de pintar una clase, así que **las pausas al abrir clases pueden ser mayores** que las anotadas.

| Requisito | Límite | Binary Eye (2.899 clases) | NewPipe (7.724) | Element (31.420) |
|---|---|---|---|---|
| RNF-02 · Abrir, frente a jadx solo (2026-12-28) | +10 % | **+13 a +15 %, no cumple** | **+12 a +13 %, no cumple** | +8 % |
| RNF-02 · Primer aviso en pantalla | 200 ms | 64 ms | 46 ms | 57 ms |
| RNF-03 · Clase nueva, p95 | 1,5 s | 0,65 s | 0,34 s | 0,56 s |
| RNF-03 · Clase ya vista, p95 | 150 ms | 79 ms | 77 ms | 96 ms |
| RNF-01 · Pausa al abrir el paquete mayor (2026-12-28) | 50 ms | **55 ms, no cumple** | **78 ms, no cumple** | **65 ms, no cumple** |
| RNF-01 · Pausa al quitar el filtro del árbol (2026-12-28) | 50 ms | **85 ms, no cumple** | **102 ms, no cumple** | **83 ms, no cumple** |
| RNF-01 · Pausa al filtrar el árbol (2026-12-28) | 50 ms | **71 ms, no cumple** | menos de 50 ms | menos de 50 ms |
| RNF-07 · Memoria de la ventana (2026-12-28) | 500 MB | 411 MB | 399 MB | 409 MB |

- **Element, 100 clases seguidas:** la peor pausa fue de 351 ms. Incluye escribir en el filtro para encontrar cada clase,
  y no se ha separado qué parte es de cada cosa.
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

Las filas del árbol y de su filtro llegan por partes, de 150 en 150, y la ventana atiende entre una y otra. La peor pausa,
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

## Qué ha costado algo

Guardar al abrir lo que jadx marca en cada clase (#165), para que decompilarla otra vez dé el mismo código. Medido el
2026-12-28: unos 0,2 s más en NewPipe y 0,1 s en Binary Eye, y entre 1 y 2 MB de memoria. Con ello **NewPipe deja de
cumplir RNF-02**: el mismo día, sin el cambio, daba +5 %. Binary Eye ya no lo cumplía el 2026-12-24 (+13 %). Element
sigue dentro (+8 %; daba −1 % el 2026-12-24, sin medirlo el mismo día no se sabe cuánto es de esto).

## Qué falta

- **El árbol aún pasa de 50 ms,** sobre todo al quitar el filtro. Bajar más pediría un árbol propio en vez del de
  React Aria, que en cada cambio copia todas las filas abiertas.
- **RNF-01 y RNF-02** en las filas de arriba que dicen «no cumple».

## Cómo repetirlo

Las órdenes están en [`app/README.md`](../app/README.md) y [`engine/README.md`](../engine/README.md). No se ejecutan en la
CI: en una máquina compartida, los tiempos no dicen nada.
