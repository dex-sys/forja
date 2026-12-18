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
| 9 | #22 | S2-10 · Árbol de recursos y visor XML/Manifest | 5 |
| 10 | #19 | S2-07 · Búsqueda global | 8 |
| 11 | #20 | S2-08 · Buscar en la clase abierta con estilo propio | 2 |
| 12 | #64 | S2-21 · Marcar identificadores con caracteres no ASCII (homoglifos) | 2 |
| 13 | #24 | S2-12 · Atajos completos y hoja de atajos | 3 |
| 14 | #11 | S1-11 · Pruebas e2e sin red de los Sprints 1 y 2 | 5 |

**Orden de recorte (aprobado por el PO el 2026-12-18):** si vamos por detrás,
primero S2-12 (la hoja de atajos; los atajos de cada historia van con ella) y después S2-08.
S2-02 y S2-04 no se recortan.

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

## Review

*Pendiente.*

## Retrospectiva

*Pendiente.*
