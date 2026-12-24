# ADR-0006 · Rastreo de un dato: bytecode, precisión y dibujo

- **Estado:** **Aceptado** (PO delegado, 2026-12-23)
- **Relacionado:** RF-57, RNF-01, RNF-16, RNF-21, R-12, R-13, R-15; spike #104

## Contexto

El rastreo enseña por qué funciones pasa un dato. Hace falta saber, en cada función, qué
instrucciones usan un valor y de dónde sale, y quién llama a quién. jadx tiene esa información
en su representación interna (SSA), que no es API pública (R-12). Además, hay que relacionar
cada paso con una línea del código y dibujar el grafo sin parar la ventana.

## Decisión

### 1. El flujo sale del bytecode, no del SSA de jadx

El motor lee las instrucciones con la API de entrada de jadx (`ICodeReader`, `InsnData`), la
misma que usan sus plugins, y calcula él los usos y las definiciones de cada registro.

| | Bytecode por la API de entrada | SSA de jadx (`jadx.core`) |
|---|---|---|
| Preparación en Binary Eye | 17.294 métodos, 395.092 instrucciones: **0,65 s** | Decompilar las 2.899 clases: **10 a 15 s** |
| Cuándo está | Siempre, clase por clase | Durante la decompilación; después jadx la descarta |
| Qué ve | Lo que se ejecuta | Lo que queda tras simplificar: puentes, *inline* y código quitado |
| Si jadx no puede con un método | Funciona igual | No hay datos |
| Riesgo de API | Bajo: paquete `jadx.api.plugins.input` | Alto: interna |

De `jadx.core` se usan solo los nodos de clases, métodos y campos y sus listas de uso, que
`jadx-adapter` ya usaba para *Find usages*.

### 2. Qué se sigue

- El valor y lo que se calcula con él, hacia delante y hacia atrás.
- **Pasos:** argumento (cuál), valor devuelto y campo. El recorrido recuerda por qué llamada
  entró: lo que una función devuelve vuelve solo a quien le pasó el dato.
- **Una función que se llama pero no recibe, devuelve ni toca el dato no aparece.**
- **Cierto:** el bytecode lo dice y no hay otra opción. **Posible:** hay varias implementaciones
  o varias escrituras del campo, o el dato pasa por un *array*, una colección o una función de librería.
- **Hojas:** las funciones de Android, Java y las librerías conocidas. No se entra en ellas.
- **Cortes, siempre visibles en el nodo:** límite de nodos, más de 12 implementaciones, código
  nativo, sin implementación, nadie la llama desde el código, reflexión, excepción lanzada,
  campo de fuera del APK y campo que nadie escribe.

### 3. Relación con el código

De la posición del cursor a la variable, por el registro que jadx guarda en cada variable. De
cada paso a su línea, por la dirección de bytecode que jadx guarda en cada sentencia. Se calcula
**al hacer clic**, porque obliga a decompilar esa clase. Si jadx no escribe el método en Java, se
abre su smali.

Medido en 1 de cada 40 clases de Binary Eye, empezando en todo lo que se puede elegir en ellas:

| Relación | Resultado |
|---|---|
| De una variable a su definición | 916 de 930 (98 %) |
| De una llamada a una función del APK a su instrucción | 272 de 279 (97 %) |
| De una llamada a una función de fuera (`getDeviceId()`) a su instrucción | 383 de 391 (98 %) |
| De un paso del grafo a su línea | 1.201 de 1.201 dan una línea: 1.087 (91 %) nombran la función o el campo |

Lo que no se puede elegir son, sobre todo, parámetros de métodos sin código (interfaces), excepciones
de un `catch` y variables que jadx declara antes de darles valor. Si el nombre aparece en la sentencia un
número de veces distinto del que dice el bytecode, no se elige ninguna: podría ser otro valor. Las líneas que
no nombran el paso son bucles `for`, cadenas unidas con `+` y llamadas a `super(…)`, donde Java no lo escribe.

**Desde smali no se puede empezar un rastreo:** jadx no da anotaciones de registros en su
smali. La acción sale desactivada en esa vista.

### 4. Quién llama a quién

Las listas de uso son las del momento de abrir el APK (`UseLists`): jadx cambia las suyas al descompilar, y
quita las funciones del compilador (`access$…`) que escribe en el sitio de su llamada (#131). Guardarlas cuesta
entre 9 y 57 ms y un 2 % de memoria en Binary Eye y NewPipe.

Las listas de uso de jadx no bastan. Hubo que añadir las llamadas de un método a sí mismo, los
puentes del compilador, las clases anónimas, los métodos heredados que responden a una interfaz
y las llamadas a través de interfaces de fuera (`Runnable`, `List`), que salen de una sola pasada
por el código (0,8 s, una vez por APK). Comprobado al revés, desde cada llamada: **65.439 parejas,
ninguna falta y ninguna sobra**. Campos: 55.563 accesos, ninguno falta.

### 5. Dibujo

Layout **propio**, por columnas: el origen en el centro, lo que viene de otras funciones a su izquierda
y a donde va a su derecha, cada función a tantas columnas como pasos. Dentro de cada columna se ordena
para cruzar pocas líneas. Corre en un *Web Worker*, que la CSP actual ya permite.

| Nodos | dagre 3.1 (MIT) | elkjs 0.12 (EPL-2.0) | Propio (unas 300 líneas) |
|---|---|---|---|
| 100 | 120 ms | 238 ms | **4 ms** |
| 500 | 1.896 ms | 1.260 ms | **28 ms** |
| 1.000 | 7.703 ms | 3.161 ms | **51 ms** |

Los tres se midieron con los mismos grafos inventados. El propio no solapa cajas y da siempre el mismo dibujo. No
se ha comparado cuántas líneas se cruzan con cada uno. Las dos librerías deciden solas las columnas y no saben cuál es
el origen; con el propio, la distancia al origen se lee en el dibujo. No añade dependencias.

La vista es propia: cajas HTML y líneas SVG, solo las que se ven. El nombre de una función se
escribe siempre como texto.

### 6. Protocolo

Sesión con `trace/start`, `trace/more` y `trace/close`. Cada respuesta trae **el grafo entero hasta ese
momento** y dice si ha terminado: una función ya enviada puede cambiar después (otro corte, una arista que
pasa a ser cierta). `trace/place` da la línea de un paso.

## Rendimiento medido

En Binary Eye, 1.556 rastreos con un límite de 100 funciones, después del primero (99 ms):

| | Mediana | p90 | Máximo |
|---|---|---|---|
| Rastreo completo | 0,9 ms | 6,3 ms | 925 ms |
| Funciones en el grafo | 12 | 100 | 100 |
| Volver a la línea de un paso | 0,6 ms | 4,5 ms | 382 ms |

El 30 % llega al límite de 100, y es por los pasos posibles: en los 312 rastreos de variables que llegan,
el 92 % de las aristas lo son. El 76 % de sus funciones no tiene paquete: son librerías ofuscadas, que no se
reconocen por su nombre. Por eso el motor sigue primero lo cierto, y la vista podrá ocultar lo posible (#106). Con un límite de 2.000, el más lento de 100 rastreos al azar tardó 839 ms.

## Grafos grandes (#107)

El límite de 100 se amplía de 100 en 100, hasta 1.500. Medido en la app, ampliando un rastreo hasta 2.000, que
era entonces el máximo:

| | Binary Eye (7,5 MB) | Element (74 MB) |
|---|---|---|
| Abrir el APK | 4,2 s | 26,9 s |
| Primer rastreo del proyecto | 0,9 s | 4,4 s |
| Los demás, con límite 100: mediana y p90 | 4,3 y 19,5 ms (79) | 8,1 y 63,4 ms (270) |
| El más lento de ellos | 88 ms | 6,1 s |
| Cada ampliación de 100, de 100 a 2.000 | 0,11 a 0,38 s | 0,10 a 0,39 s |
| Tareas de más de 50 ms al ampliar | ninguna | ninguna |
| Memoria del motor: APK abierto y final | 0,37 y 0,61 GB | 2,4 y 3,6 GB |

- **Al abrir la pestaña del grafo sí hay alguna tarea de más de 50 ms:** 55 ms en Binary Eye, 67 y 54 ms en
  Element, y hasta 116 ms en otras pruebas, casi siempre en el primer grafo de la sesión.
- **Antes de hacer el dibujo en el worker,** a partir de unas 600 funciones cada ampliación paraba la ventana
  de 50 a 128 ms: la mitad por recibir el grafo como objetos y la otra mitad por preparar el dibujo.
- **Con 2.000 funciones quedaban tareas sueltas** de 53 a 65 ms al encajar, buscar o cambiar de dirección. Ahora
  la ventana repinta a trozos lo que cambia y el máximo es 1.500. Con él, en Binary Eye, 2 de 282 acciones
  pasaron de 50 ms, con 51 y 54.
- **Los segundos de Element** pueden ser pasos que no se parten; está en #114.

## Callbacks (#106)

Si una función de fuera recibe el dato y un objeto al que Android puede llamar (una interfaz como
`View.OnClickListener`, o una clase cuyo nombre acaba en `Listener`, `Callback`, `Receiver`…), el dato puede
acabar en las funciones de ese objeto que aceptan su tipo. Sale siempre como **posible**. Los tipos que
guardan valores (`List`, `Map`, `CharSequence`) no cuentan como callback, ni las funciones que lo quitan
(`removeOnClickListener`, `unregisterReceiver`). Con ellos, los rastreos de Binary Eye que llegan al límite pasan
de 491 a 500 de 1.571.

Una lambda que se enlaza al ejecutar (`invokedynamic`) se dice como corte: "linked when it runs". En un DEX es raro,
porque D8 convierte las lambdas en clases.

Una función que nadie llama en el APK, pero que responde a un método de Android o de una librería, dice
"la llama Android o una librería" y no "nadie la llama".

## Lo que se pierde (y se dice)

- Lo que devuelve una función que solo llama Android o una librería.
- Lo que una función mete en una colección que recibió como parámetro.
- Las constantes que el compilador copió en cada uso.
- Lo que viaja dentro de una excepción, por reflexión, por código nativo o por un `Intent`.
- Los campos de clases de Android.
- El valor que una función de fuera devuelve a través de un objeto que no sea una colección o un valor
  conocido: se supone por los nombres y tipos (`LibraryModel`), y por eso sale como posible.

## Consecuencias

- (+) El rastreo no depende de que jadx decompile bien ni de su representación interna.
- (+) Es rápido: se puede calcular al momento, sin índice en disco.
- (−) Mantenemos un lector de instrucciones propio. Lo cubren tests de contrato con el grafo exacto.
- (−) Mantenemos un layout propio. Lo cubren tests: sin solapes, repetible y con ciclos.
- (−) Un 2 % de las variables y llamadas no se puede elegir. La acción lo dice.
