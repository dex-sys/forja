# ADR-0007 · Grafo de flujo de un método: bloques, código y dibujo

- **Estado:** **Aceptado** (PO delegado, 2026-12-24)
- **Relacionado:** RF-54, RNF-01, R-11, R-12, R-13; [ADR-0005](0005-aislamiento-jadx.md),
  [ADR-0006](0006-rastreo-de-un-dato.md); spike #48

## Contexto

El grafo de flujo parte un método en bloques básicos (instrucciones que siempre se ejecutan seguidas) y une
con flechas por dónde se puede seguir. Se tiene que poder leer en smali y en Java, y saltar de un bloque a su
línea. Había tres dudas: de dónde salen los bloques, cuánto Java se puede repartir entre ellos y quién coloca
las cajas.

## Decisión

### 1. Los bloques salen del bytecode

Se usa el mismo lector de instrucciones que el rastreo de un dato (ADR-0006). Un bloque empieza al principio
del método, donde llega un salto, después de un salto, de un `return` o de un `throw`, en los límites de un
`try` y en cada `catch`.

| | Bytecode | Bloques y regiones de jadx (`jadx.core`) |
|---|---|---|
| Cuándo están | Siempre | Mientras decompila; después jadx los descarta |
| Qué enseñan | Lo que se ejecuta | Lo que queda tras simplificar |
| Si jadx no puede con el método | Funciona igual | No hay grafo |
| Riesgo de API (R-12) | Bajo | Alto: interna |

De las instrucciones salen también las estructuras que pedía el spike: el `if` (rama tomada y no tomada), el
`switch` (un caso por clave), el `try` (excepción) y el bucle (una flecha que vuelve a un bloque por el que ya se
ha pasado).

Medido en Binary Eye (7,5 MB): los bloques de sus 16.799 métodos con código se calculan en **265 ms**, todos
juntos. La mediana es 1 bloque por método, el p90 es 11, el p99 es 52 y el mayor tiene 454.

### 2. Relación con el código

| Relación | Resultado en Binary Eye |
|---|---|
| Líneas de instrucción del smali e instrucciones del bytecode, una a una y en orden | 3.564 de 3.564 métodos |
| Líneas de Java con dirección de bytecode | 24.165 de 26.158 (92 %) |
| Líneas de Java repartidas entre varios bloques | ninguna |
| Bloques con alguna línea de Java, en métodos de varios bloques | 9.672 de 13.057 (74 %) |

- **En smali, cada bloque tiene su texto exacto.**
- **En Java, no todos los bloques tienen línea.** Los que no, son trozos de una condición compuesta (`a && b`), de
  la cabecera de un `for` o saltos. Tampoco tienen dirección algunas líneas: declaraciones, `case`, `break`,
  `while (true)` y operadores ternarios.
- **Un bloque sin Java enseña su smali, y se marca.** El grafo no quita bloques ni los une para que cuadren.

### 3. Dibujo

Layout **propio**, por filas y de arriba abajo, con líneas en ángulo recto. La fila de un bloque es su camino más
largo desde la entrada. Una línea que salta filas tiene su propio carril, así que nunca pasa por debajo de una
caja, y la de un bucle sube por otro. Corre en el mismo *Web Worker* que el dibujo del rastreo.

**Añadido el 2026-12-29 (#197).** Con cientos de bloques en un `try`, cada uno tiene una línea a cada manejador, y los
carriles crecen como bloques × filas × manejadores: 500 bloques y 4 manejadores tardaban 27 s. Si hacen falta más de
20.000 carriles, las líneas que van a un mismo bloque se juntan en una que baja por fuera del dibujo y no ocupa
ninguno; primero las de excepción. El mismo método tarda ahora unos 40 ms, y los grafos por debajo del límite se
dibujan igual que antes. El grafo de llamadas comparte huecos con la misma regla. Cerrar la pestaña detiene el dibujo:
se cierra el *worker* y el siguiente empieza en otro.

Los cuatro métodos más grandes de Binary Eye:

| Bloques | dagre 3.1 (MIT) | elkjs 0.12 (EPL-2.0, 1,6 MB) | Propio (270 líneas) |
|---|---|---|---|
| 454 | 312 ms | 780 ms | **53 ms** |
| 422 | 440 ms | 680 ms | **26 ms** |
| 268 | 180 ms | 322 ms | **24 ms** |
| 233 | 225 ms | 492 ms | **15 ms** |

En esos cuatro, ninguna línea del propio pasa por debajo de un bloque. En cuatro métodos medianos (8 a 19 bloques) no se
cruza ninguna línea, y en los dos que se miraron el flujo se sigue de un vistazo. No se ha comparado cuántas líneas se
cruzan con cada librería. No añade dependencias ni módulos nativos (R-11).

### 4. Protocolo

`method/cfg` recibe el método y la vista (`java` o `smali`) y devuelve los bloques con sus líneas y las flechas con
su tipo. Es una sola respuesta: calcularla cuesta menos que trocearla. Como mucho lleva 1.000 bloques, los más
cercanos a la entrada, y dice cuántos faltan. Un bloque lleva 200 líneas como mucho.

### 5. Cifra objetivo de la vista (#50)

Con un método de unos 500 bloques y su clase ya decompilada: el grafo aparece en **1 segundo** como mucho y ninguna
tarea de la ventana pasa de 50 ms al moverlo, acercarlo o recorrerlo.

## Consecuencias

- (+) El grafo existe aunque jadx no sepa decompilar el método, que es cuando más falta hace.
- (+) Smali y Java comparten bloques: cambiar de vista no mueve la selección.
- (−) En Java, uno de cada cuatro bloques de los métodos con varios enseña smali.
- (−) Mantenemos un segundo layout propio. Lo cubren tests: sin solapes, sin líneas bajo las cajas y repetible.
