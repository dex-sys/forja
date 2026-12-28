# Rendimiento: qué cumple Forja y qué no

Medido el 2026-12-24 en el equipo de referencia (Xeon E5-1650, 12 hilos, 16 GB, Debian 13) con jadx 1.5.6 y los tres
APK del corpus. Son las cifras **de partida** de #34, antes de tocar la ventana. El equipo estaba ocupado con otras
tareas, así que los tiempos pueden ser algo peores que en reposo.

Se midieron con la primera versión del benchmark. La revisión lo corrigió después: podía no contar una pausa que llegara
justo después de pintar una clase, así que **las pausas al abrir clases pueden ser mayores** que las anotadas.

| Requisito | Límite | Binary Eye (2.899 clases) | NewPipe (7.724) | Element (31.420) |
|---|---|---|---|---|
| RNF-02 · Abrir, frente a jadx solo (2026-12-28) | +10 % | **+13 a +15 %, no cumple** | **+12 a +13 %, no cumple** | +8 % |
| RNF-02 · Primer aviso en pantalla | 200 ms | 64 ms | 46 ms | 57 ms |
| RNF-03 · Clase nueva, p95 | 1,5 s | 0,65 s | 0,34 s | 0,56 s |
| RNF-03 · Clase ya vista, p95 | 150 ms | 79 ms | 77 ms | 96 ms |
| RNF-01 · Pausa al abrir el paquete mayor | 50 ms | **142 ms, no cumple** | **70 ms, no cumple** | **101 ms, no cumple** |
| RNF-01 · Pausa al quitar el filtro del árbol | 50 ms | **202 ms, no cumple** | **83 ms, no cumple** | **110 ms, no cumple** |
| RNF-01 · Pausa al filtrar el árbol | 50 ms | **76 ms, no cumple** | **78 ms, no cumple** | **58 ms, no cumple** |
| RNF-07 · Memoria de la ventana | 500 MB | 417 MB | 371 MB | 391 MB |

- **Element, 100 clases seguidas:** la peor pausa fue de 351 ms. Incluye escribir en el filtro para encontrar cada clase,
  y no se ha separado qué parte es de cada cosa.
- **Binary Eye abre en 3,5 s** frente a 3,1 s de jadx solo: son 0,4 s fijos que en un APK pequeño pesan más.
- **RNF-02 compara con la carga de jadx, no con la ventana de jadx-gui.** Desde la segunda vez, jadx-gui puede abrir
  antes, porque guarda en disco parte de lo calculado. No se ha medido.
- **La memoria del motor no se puede configurar todavía** (RNF-07): llega con los Ajustes (#33).

## Qué ha mejorado ya

El motor deja de guardar una copia del grafo de usos de jadx que nadie volvía a leer. Memoria ocupada tras abrir:

| | Antes | Después |
|---|---|---|
| Element | 1.571 MB | 1.271 MB (−19 %) |
| Binary Eye | 102 MB | 87 MB (−14 %) |

## Qué ha costado algo

Guardar al abrir lo que jadx marca en cada clase (#165), para que decompilarla otra vez dé el mismo código. Medido el
2026-12-28: unos 0,2 s más en NewPipe y 0,1 s en Binary Eye, y entre 1 y 2 MB de memoria. Con ello **NewPipe deja de
cumplir RNF-02**: el mismo día, sin el cambio, daba +5 %. Binary Eye ya no lo cumplía el 2026-12-24 (+13 %). Element
sigue dentro (+8 %; daba −1 % el 2026-12-24, sin medirlo el mismo día no se sabe cuánto es de esto).

## Qué falta

- **Las pausas del árbol y de su filtro.** Está diseñado: pintar las ramas grandes por partes. Es la segunda mitad de #34.
- **No hay caché en disco.** Lo que más ahorraría es guardar el texto de la búsqueda global: en Element la primera tarda
  unos 3 minutos en cada sesión. El PO decidió «nada en disco» el 2026-12-22, y cambiarlo le toca a él.

## Cómo repetirlo

Las órdenes están en [`app/README.md`](../app/README.md) y [`engine/README.md`](../engine/README.md). No se ejecutan en la
CI: en una máquina compartida, los tiempos no dicen nada.
