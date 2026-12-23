# Sprint 3: Anotar y seguir el flujo

## Planning (2026-12-23)

**Objetivo:** *"Hago una sesión de análisis completa: comento, renombro, sigo las llamadas en un gráfico,
saco un hook de Frida, cierro y al día siguiente lo encuentro todo igual."*

**Milestone:** [Sprint 3](https://github.com/dex-sys/forja/milestone/3) · **Compromiso:** 54 puntos ·
**Release prevista:** `v0.3.0`.

**Decisiones del PO en la planning:**
- **Entra su lista y la sesión de análisis.** Los comentarios van primero.
- **Habrá un Sprint 4,** que publica la v1.0.0. Recoge el gráfico de un método al estilo IDA (S2-15 a S2-18),
  el rendimiento (S3-08), los ajustes (S3-07), la paleta (S2-06), la información al pasar el ratón (S2-13), el
  resumen del APK (S2-14), importar `.jadx` (S3-13) y la release (S3-12): 45 puntos.
- **Los comentarios se añaden con `;`,** como en IDA, o con el clic derecho. Se ven en el código y en un
  panel que los lista.
- **Gráfico de llamadas (#52):** parte de un método y se abre a mano, también entre ficheros; se quitan
  nodos, se salta al código y se exporta la imagen.
- **React Native y Hermes (#96):** detectarlo y sacar sus textos y nombres de funciones, sin desensamblar.

| Orden | Issue | Historia | Pts |
|---|---|---|---|
| 1 | #88 | La búsqueda global pasa a veces de 50 ms (acción de la retro del S2) | 2 |
| 2 | #28 | S3-02 · Proyecto: guardar, abrir y autoguardado | 5 |
| 3 | #31 | S3-05 · Comentarios en el código y panel | 5 |
| 4 | #96 | S3-14 · Detectar React Native y Hermes, con sus textos y funciones | 5 (provisional) |
| 5 | #52 | S2-19 · Gráfico de llamadas entre clases | 8 |
| 6 | #29 | S3-03 · Recordar la sesión: pestañas, posiciones y árbol | 3 |
| 7 | #27 | S3-01 · Renombrar símbolos | 8 |
| 8 | #32 | S3-06 · Copiar como hook de Frida | 5 |
| 9 | #23 | S2-11 · Tabla de strings | 3 |
| 10 | #30 | S3-04 · Marcadores | 3 |
| 11 | #37 | S3-11 · Recuperación completa si cae el motor | 2 |
| 12 | #36 | S3-10 · "Acerca de" y licencias | 2 |
| 13 | #35 | S3-09 · Paquete .deb | 3 |

**Por qué este orden:**
- #88 va primero porque los gráficos también cargarán la ventana.
- Los comentarios necesitan dónde guardarse: el proyecto (#28) va justo antes.
- La prueba corta de Hermes va antes del gráfico, que marcará dónde el Java pasa a JavaScript.
- Renombrar es la historia más grande de las que quedan y toca todas las vistas: va cuando el proyecto ya
  guarda.

**Orden de recorte (propuesta del equipo, pendiente del PO):** primero #30 (marcadores), después #23 (tabla
de strings). La lista del PO no se recorta.

**Cómo trabajamos** (acciones de la retro del S2):
- comprobar en el código o en jadx cada dato antes de usarlo en una pregunta al PO;
- cada historia de interfaz añade su prueba a `app/e2e`, y mira lo que se pinta, no solo el estado;
- al acabar cada historia, ningún proceso de prueba abierto;
- una versión para que el PO la pruebe a mitad de sprint, tras el gráfico (#52).

**Riesgos:**
- **Hermes:** su formato cambia entre versiones. La estimación se revisa al acabar la prueba corta.
- **El gráfico** necesita colocar los nodos, y eso puede pedir una dependencia nueva: se pregunta antes.

## Seguimiento

| Fecha | Historia | Estado | Nota |
|---|---|---|---|
| 2026-12-23 | Planning | Hecho | Compromiso de 54 puntos. Se crea el Sprint 4 con 45. |
