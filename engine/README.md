# engine

Motor JVM de Forja sobre `jadx-core`: expone JSON-RPC 2.0 por stdio (ADR-0001) y aísla
la API de jadx en un único módulo (ADR-0005).

| Módulo | Contenido |
|---|---|
| `protocol` | DTOs, nombres de métodos, códigos de error y versión del protocolo. Solo depende del JDK (regla ArchUnit); su espejo en TypeScript es `app/src/shared/protocol.ts`, y un test comprueba que coinciden |
| `server` | `Main`, ciclo de vida de la sesión (`initialize`/`shutdown`/`exit`) y `Tasks`, el único camino para las peticiones con trabajo real: pool de trabajo, progreso y cancelación |
| `jadx-adapter` | El **único** módulo que ve jadx. Lo declara como dependencia `implementation`, así que fuera de aquí ni siquiera compila; la regla ArchUnit es la segunda red (y un test demuestra que detecta una violación). Traduce jadx a los DTOs de `protocol`: árbol, código con anotaciones y caché LRU |
| `contract-tests` | Suite de contrato con fixtures smali propias: fija el comportamiento de jadx del que depende Forja. Se ejecuta en cada actualización de jadx (ADR-0005) |

```sh
./gradlew build                      # Spotless, compilación, tests y reglas ArchUnit
./gradlew spotlessApply              # aplica el formato
./gradlew :server:installDist        # build/install/forja-engine (lo usa `npm run dev` de la app)
./gradlew -q :jadx-adapter:loadBench -Papk=<apk>   # RNF-02: jadx solo frente a abrir en Forja (#34)
./gradlew -q :jadx-adapter:traceBench -Papk=<apk>  # lo que tarda en responder el rastreo de un dato (#114)
```

## Protocolo (versión 0.1)

Framing `Content-Length` sobre stdin/stdout. **stdout solo lleva mensajes JSON-RPC**: los logs
y cualquier `System.out` van a stderr (lo verifica `EngineProcessTest`).

| Mensaje | Dirección | Notas |
|---|---|---|
| `initialize {protocolVersion, client}` | app → motor | Devuelve `{protocolVersion, engine: {version, javaVersion, pid}}`. Si la versión **mayor** no coincide: error `-32010` y la app no usa el motor |
| `shutdown` | app → motor | Cancela las tareas en curso. Después solo se acepta `exit` |
| `exit` | app → motor | Sale con código 0 tras `shutdown`, con 1 si no. Cerrar stdin equivale a `exit` |
| `$/cancelRequest {id}` | app → motor | La petición responde `-32800`; la tarea para en su siguiente comprobación |
| `$/progress {token, value}` | motor → app | `begin`/`report`/`end` (forma de LSP) si la petición trae `progressToken` |
| `project/open {path, progressToken, options}` | app → motor | Ruta absoluta de un APK, DEX, JAR o AAR. Primero comprueba y lee el fichero: si eso falla o se cancela, el proyecto abierto sigue igual. Al empezar la carga cierra el anterior, aunque la carga falle después (dos APKs grandes no caben a la vez). `options` (S3-07), si va, es `{deobfuscation, commentsLevel, showInconsistentCode}`, con `commentsLevel` `error`, `warn`, `info` o `debug`. Un `project/open` nuevo cancela el que siga pendiente. Progreso con códigos de fase (`reading`, `loading`, `indexing`) que la app traduce con sus strings. Devuelve `{project: {name, sizeBytes, sha256, classCount, loadMillis, jadxVersion}, roots}` |
| `hermes/content {nodeId, from}` | app → motor | Un fichero Hermes (S3-14): `{version, functionCount, stringCount, functionRows, stringRows, functions: [[nombre, parámetros, tamaño, posición]], strings: [[texto, esIdentificador]], cut}`, un tramo de 5.000 de cada desde `from`. Los parámetros van sin `this`; -1 si no se leen. Un fichero que no se puede leer da `InputUnreadable` con la razón. Un `project/open` la cancela. |
| `project/close` | app → motor | Libera la memoria del proyecto |
| `tree/children {nodeId}` | app → motor | Un nivel del árbol (`null` = raíces): subpaquetes y después clases, por nombre. Paquetes compactados (`com.example`); las clases del paquete por defecto, agrupadas en `pkg:` (nombre vacío); las internas cuelgan de su clase, sin las anónimas. Cada nodo: `{id, kind, name, hasChildren, classes}`, donde `classes` es el número de clases de primer nivel de un paquete y sus subpaquetes (no viene en una clase) |
| `tree/filter {query, limit}` | app → motor | El árbol podado a las clases cuyo nombre contiene `query` (sin distinguir mayúsculas), con los nodos que llevan a ellas: los mismos nodos y el mismo orden que `tree/children`. Con un punto en `query` se busca en el nombre cualificado tal como lo enseña el árbol: el paquete *raw*, aunque jadx lo renombre, más los nombres de la clase y de las clases de las que cuelga (`$` cuenta como punto). Devuelve `{roots: [{node, match, children}], matches, truncated}`: `match` es el rango del nombre que coincide (`null` en un nodo de paso). Cuenta todas las coincidencias pero solo devuelve las `limit` primeras (2000 por defecto, como mucho 10 000). Cancelable: la app cancela el filtro anterior en cada tecla |
| `node/rename {nodeId, name}` | app → motor | Da otro nombre a una clase, método, campo, parámetro o variable local (S3-01); con `name: null` vuelve al que tenía antes del usuario (el de jadx o el de un nombre raro, S2-21). Devuelve `{name, refused?: {reason, detail?}, changed, family}`. `reason`: `notAnIdentifier`, `reservedWord`, `taken`, `outsideTheApk` (la familia sobrescribe un método de fuera del APK), `constructor`, `unknown` o `notRenamable`; si rechaza, no cambia nada. `changed` son las clases de primer nivel que hay que volver a pedir: el motor las olvida, sin decompilar ninguna. `family`, los otros métodos renombrados a la vez |
| `renames/set {renames: [{node, name}]}` | app → motor | Todos los nombres del usuario, al abrir el proyecto; sustituye los que hubiera. Como mucho 10 000, de 200 caracteres. Devuelve `{refused: [{node, reason}]}` |
| `renames/check {renames: [{node, name}]}` | app → motor | Si cada nombre se podría dar, sin cambiar nada ni decompilar (S3-13, al importar de jadx-gui). Mismos límites que `renames/set`. Devuelve `{checked: [{node, family, reason?}]}` en el mismo orden: `node` es el id de Forja (un parámetro dado como `#var:` vuelve como `#arg:n`), `family` los otros métodos que se renombrarían con él. No mira si el nombre está ocupado |
| `method/signature {methodId}` | app → motor | Un método como lo nombra un script de Frida (S3-06): `{className, name, params, returns, isStatic, isAbstract, isNative, isConstructor, isStaticInit, isGeneric, hiddenParams, overloads, sameParams}`, con los nombres originales. Sin decompilar |
| `class/code {classId}` | app → motor | `{classId, code, annotations}`. Cada anotación es `[start, end, kind, nodeId, declaration]` (y el `renameId` detrás en los parámetros y variables que se pueden renombrar); `kind` es `package`, `class`, `method`, `field`, `constant` (un campo `static final`, desde la versión 0.3 del protocolo) o `local`. jadx no marca como declaraciones los valores de un `enum`; el adaptador los busca en el código (cada uno abre una línea, un nivel dentro de su `enum`) y los anota como `constant`, en una sola pasada por el cuerpo de cada `enum`: las anotaciones se recalculan en cada petición, también desde la caché, y las clases generadas tienen cientos de `enum` entre decenas de miles de símbolos. Decompila al pedirlo y guarda en una caché LRU acotada. Una clase interna se sirve con su clase de primer nivel. Cancelable mientras no haya empezado: la app cancela la anterior al abrir otra |

**Ids de nodo** (nombres originales, sobreviven a renombres): `pkg:com.a`, `Lcom/a/B;`,
`Lcom/a/B;->m(I)V`, `Lcom/a/B;->f:I` y `local:<offset de su declaración>` para variables locales
(válido solo dentro del mismo código).

**Anotaciones** como tuplas `[inicio, fin, tipo, nodeId, esDeclaración]` (offsets UTF-16, iguales
en Java y en JavaScript). El tipo es `package`, `class`, `method`, `field` o `local`. Ojo: el
rango puede caer en una palabra clave: `super`/`this` en llamadas a constructores, y `new` en la
declaración de una clase anónima. Un nombre cualificado (`Outer.Inner`) lleva una anotación por
clase, y en `new Foo()` el nombre apunta a la clase (jadx a veces lo marca como constructor si
decompila clases relacionadas a la vez; se normaliza para que el resultado sea siempre el mismo).

**Cancelar `project/open`:** jadx no puede interrumpir su fase `loading`, así que la cancelación
se nota al acabar la fase. Para parar al instante, la app reinicia el motor (spike S1-03). Si la
cancelación llega cuando el motor ya respondió, manda la respuesta: la app debe tomar el proyecto
como abierto (o pedir `project/close`).

**Concurrencia:** las lecturas (`tree/children`, `tree/filter`, `class/code`) usan el proyecto bajo un candado de
lectura, y abrir o cerrar lo sustituye bajo el de escritura: nunca se cierra un proyecto mientras
se decompila una de sus clases. Las aperturas van en un hilo propio, fuera del pool de trabajo,
para que el árbol y el código no esperen detrás de una carga. Las decompilaciones también tienen
sus hilos, tantos como el pool compartido (núcleos menos 1, al menos dos): jadx no puede parar
una clase a medias, y unas pocas lentas ocuparían todo el pool y dejarían esperando a
`tree/children` y `tree/filter`. Con un solo hilo, la clase siguiente esperaría a la que el
usuario dejó.

Errores: `-32002` antes de `initialize`, `-32600` tras `shutdown`, `-32602` parámetros no
válidos, `-32603` error interno con un mensaje legible (la traza va a stderr), `-32011` no hay
proyecto abierto, `-32012` nodo desconocido y `-32013` fichero que no se puede abrir (no existe,
sin permiso, no es un fichero normal, o no es un APK, DEX, JAR ni AAR), con un mensaje legible.

## Rendimiento medido (S1-05, equipo de referencia)

| APK | Abrir | Clases | Árbol completo | `class/code` en frío p50 / p95 | En caché p95 | Heap |
|---|---|---|---|---|---|---|
| Binary Eye | 2,8 s | 2.898 | 3.032 nodos, 31 ms | 12 / 438 ms | 1,1 ms | 104 MB |
| NewPipe | 7,8 s | 7.723 | 11.369 nodos, 162 ms | 38 / 1.398 ms | 2,3 ms | 272 MB |
| Element | 23,9 s | 31.420 | 55.767 nodos, 239 ms | 65 / 1.257 ms | 1,0 ms | 1,5 GB |

Abrir cuesta lo mismo que el `load()` de jadx solo (spike S1-03: 2,8 y 25,0 s). En caché se
cumple RNF-03 con margen; en frío, las clases grandes pasan del segundo (S1-10 muestra un
indicador de carga).
