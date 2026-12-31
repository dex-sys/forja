# Arquitectura (propuesta)

> **Estado:** v1.0 · **aprobado por el PO el 2026-12-12**
> Las decisiones se detallan en los ADR de `docs/adr/`.

## 1. Vista general

```
┌──────────────────────────── Electron ─────────────────────────────┐
│                                                                    │
│  Renderer (sandbox, sin Node)          Main (Node)                 │
│  ┌──────────────────────────┐          ┌────────────────────────┐  │
│  │ UI: React 19 + React Aria│  IPC     │ Ventanas, menús,       │  │
│  │ Editor: CodeMirror 6     │◄────────►│ diálogos de fichero,   │  │
│  │ Design system (CSS vars) │ preload  │ ciclo de vida del      │  │
│  │ Estado de navegación     │ (API     │ motor, cliente         │  │
│  └──────────────────────────┘ tipada)  │ JSON-RPC               │  │
│                                         └───────────┬────────────┘  │
└─────────────────────────────────────────────────────┼──────────────┘
                                                      │ stdin/stdout
                                JSON-RPC 2.0, framing │ Content-Length
                                (stderr = logs)       │ (sin red, sin puertos)
┌─────────────────────────────────────────────────────▼──────────────┐
│ Engine (JVM, JRE propio incluido con jlink)                        │
│  server    ─ dispatcher JSON-RPC, cancelación, progreso            │
│  protocol  ─ DTOs propios (records), versión del protocolo         │
│  core      ─ sesiones, caché, scheduler (prioriza lo visible)      │
│  jadx-adapter ─ ÚNICO módulo que importa jadx.* (capa             │
│                 anticorrupción frente a cambios de la API)         │
│        │                                                           │
│        ▼                                                           │
│  jadx-core 1.5.x + jadx-dex-input (+ plugins de entrada)           │
└────────────────────────────────────────────────────────────────────┘
```

## 2. Flujos clave

**Abrir APK.** El renderer llama a `project.open(path)` y el main reenvía la petición al
motor. Este hace `JadxDecompiler.load()` en un hilo de trabajo y emite notificaciones
`$/progress`; al terminar devuelve el resumen y la raíz del árbol. El árbol se pide **por
niveles** (`tree/children`) para no serializar 50 000 nodos de golpe. El filtro del árbol
(`tree/filter`) busca en el motor, que tiene todas las clases: devuelve solo las ramas que llevan
a una coincidencia, con los mismos nodos que `tree/children` (S1-09).

**Proyecto, S3-02.** El proceso main es el único que lee y escribe ficheros de proyecto (ADR-0004); el
renderer solo manda su parte (`ui`: las pestañas de código) y nunca ve una ruta.
- **Uno por APK en el perfil**, `userData/projects/<sha256>.forja.json` (0600), que se escribe con el primer
  cambio. "Save project as…" lo lleva donde diga el usuario, a un solo fichero `.forja`, y deja en el perfil un enlace
  (`{"format":"forja-link","path":…}`). Al arrancar se borran los
  proyectos del perfil sin nada del usuario (renombres, notas, marcadores), salvo los 20 usados por última
  vez. Los enlaces se quedan aunque su fichero no esté (puede ser un disco sin montar) o no se pueda usar:
  al abrir el APK se dice, y no se guarda nada hasta que vuelva y se pulse "Try again", o hasta un "Save project
  as…" (#191). Nada fuera del perfil se borra.
- **`project/project-work`** decide qué pasa al abrir, guardar y salir; **`project-files`** lee y escribe
  los ficheros; **`project-saver`** escribe 2 s después del último cambio (10 s como mucho desde el primero),
  de uno en uno y nunca sobre lo que otro cambió (fecha y tamaño); **`atomic-write`** (temporal, `fsync`,
  `rename`) lo comparten los proyectos, los recientes y la exportación de rastreos.
- **La ventana manda su trabajo** 300 ms después de tocar las pestañas y 1 s después de mover el cursor, con
  el número de sesión del proyecto, para que nada caiga en otro. Antes de salir o de abrir otra cosa, el main
  se lo pide (`project:collect`) y espera como mucho 1 s, y 3 s a que se escriba.
- **Un `.forja` es un ZIP** con `project.json` y `scripts/` ([ADR-0011](adr/0011-proyecto-en-un-fichero.md)). **`archive`** lo lee y lo
  escribe. Mientras está abierto, sus scripts están en `projects/open/<huella de la ruta>/scripts`, y cada cambio de ahí vuelve al
  fichero.
- **Un proyecto puede venir de fuera:** su ZIP tiene topes de tamaño y de entradas, y sus nombres no deciden dónde se escribe. El
  JSON se analiza con límites (20 MB, 200 pestañas, 4.096
  caracteres, o 70.000 en el identificador de lo que lleva una nota, un marcador o un nombre),
  se rechazan las claves `__proto__`, `constructor` y `prototype`, los campos que no se conocen se conservan,
  y la ruta del APK pasa las mismas comprobaciones que cualquier fichero que se abre.

**La sesión, S3-03.** `ui` lleva además `tree` y la primera línea de cada pestaña (`top`). El árbol se
restaura por niveles desde la raíz: carga de 20 en 20 nodos y los enseña de 300 en 300 filas, cediendo entre
tandas, porque lo que cuesta es dibujar cada fila nueva. Los ids no dicen quién es su padre, así que solo se
llega a lo que existe. Mientras no termina, lo que falta se sigue guardando. El scroll
no avisa al main: `top` viaja con el siguiente cambio y al salir. Un `tree/…` o `top` mal escrito se descarta
sin rechazar el fichero.

**La vida del motor con un proyecto abierto, S3-11.** El proyecto es del main y de la ventana; el motor es
desechable. El estado `open` lleva `engine`: `ready`, `stopped` o `reopening`, y `life`, cuántas veces se ha
reabierto. Solo un cierre de verdad vuelve a `none`.
- **Si el proceso muere**, `ProjectController` pasa a `stopped` sin tocar el proyecto. Los servicios piden al
  motor a través de `projectEngine`, que mientras no está listo, y también para lo que estaba en vuelo,
  falla con una sola frase (`ENGINE_STOPPED`).
- **"Restart engine"** (`project:recover`) comprueba antes el APK (SHA-256). El mismo: arranca el motor y lo
  abre otra vez sin salir de `open`; el resumen es un objeto nuevo, así que ninguna respuesta de la vida
  anterior vale en la nueva. Otro o ninguno: lo de S3-02 ("APK changed", "Locate…"). Nunca se reinicia solo.
- **El autoguardado no se entera:** el proyecto sigue abierto para `project-work`, con la misma sesión.
- **La ventana** vuelve a pedir, cuando `life` sube, lo que falló por el motor parado: el código en pantalla,
  las ramas del árbol, el filtro, la búsqueda, los usos, los grafos y los nombres de las notas. Guarda el
  código de las últimas 30 clases vistas para enseñarlo mientras no hay motor. Los números de los rastreos
  mueren con el motor: el dibujo se queda y para seguir hay que rastrear otra vez.
- **Sin memoria** el motor termina (`-XX:+ExitOnOutOfMemoryError`) y el aviso lo dice.

**Cortes y restos (#200).** Si cae el proceso de la ventana (`render-process-gone`), el main pregunta si recargarla o
salir: la página toma de él el proyecto y el trabajo, como al arrancar. Cada arranque del motor tiene su carpeta temporal
(`forja-engine-…`, 0700, por `java.io.tmpdir`), que el main borra cuando el proceso termina, sea como sea; solo queda si
cae Forja entera. Al volver a abrir el mismo APK, los grafos y las tablas son nuevos, y la búsqueda conserva lo escrito
pero no el fallo.

**Notas, S3-05.** Una nota se ata a `{node, offset}` (ADR-0004), nunca a un número de línea, y jadx no la
conoce: la dibuja la app.
- **El motor traduce** (`jadx-adapter/NotePlaces`): `note/anchor` da el ancla de una línea de Java o smali
  (la sentencia, la declaración o el método que la contiene) y `note/places`, la línea de cada ancla en la
  vista que se muestra, con `exact: false` si esa vista no escribe la instrucción y se usa su sentencia. `node/describe` dice el
  nombre, la clase y el orden de cada nodo, sin decompilar. Protocolo 0.15.
- **El renderer** edita la lista con funciones puras (`project/edits.ts`: escribir, borrar, deshacer y
  rehacer, 100 pasos) y manda al main solo lo cambiado (`project:marks-changed`, analizado con los mismos
  límites que el fichero), con el número de sesión. El main lo pasa a `project-saver` como las pestañas.
- **En el editor** (`code/code-marks.ts`) cada nota es un widget tras el final de la línea y una marca junto
  al número; el texto se pone como texto, con los caracteres invisibles y bidi a la vista. Solo se piden las
  líneas al mostrar una clase, y después las de las notas nuevas.
- **Lo que se está escribiendo** no se pierde: las cajas abiertas se apuntan en `marks/drafts.ts`, y el
  renderer las guarda antes de responder a la recogida del main (al cerrar, abrir otro APK o guardar). La
  caja no es modal (`data-modeless`): los atajos de la app siguen.
- **El panel** (`marks/MarksPanel`) comparte sitio y aspecto con el de usos. Toma las filas por tandas (una
  por fotograma) para que miles de notas no paren la ventana.

**Marcadores, S3-04.** Un marcador es una nota sin texto: la misma ancla `{node, offset}`, las mismas
traducciones del motor (`note/anchor`, `note/places`, `node/describe`, sin cambios de protocolo), la misma
pila de deshacer y el mismo panel, con los dos lados. El motor admite 10.000 anclas o ids por petición: con
notas y marcadores juntos, el renderer las parte.
- **La marca** es una columna propia del editor (`cm-bookmarks`), a la izquierda del número; hueca y
  discontinua si la vista no escribe la instrucción.
- **Siguiente y anterior** recorren el orden del panel (pide los nombres si faltan) desde el último al que se
  fue; los que no están en el APK se saltan.
- **La fila del panel** dice el nombre del marcador; si no tiene, su línea, solo si el código de su clase ya
  se ha mostrado en esta sesión; si no, nada más que el miembro. **Nunca se decompila para llenar la lista.**

**Miembros en el árbol, S2-20.** `tree/children` de una clase devuelve sus clases internas, sus
campos y sus métodos, con el `nodeId` de ir a definición (`Lpkg/C;->m(I)V`), y sin decompilar:
- **Orden del código.** jadx escribe las clases internas y los métodos por su línea de origen, pero
  solo la conoce después de decompilar. El árbol la lee de la información de depuración del dex
  (`ICodeReader.getDebugInfo()`, la primera línea del método), que no decompila. Una clase interna
  va por la línea de su primer método. Los campos no tienen línea: van en el orden de jadx. Sin
  información de depuración, todo queda en el orden del dex.
- **La fila:** `params` (los tipos de los parámetros), `type` (retorno o tipo del campo; ninguno en
  un constructor) y `synthetic` (sintético o puente). Un constructor lleva el nombre de su clase;
  `<clinit>` se queda con el suyo.
- **Una foto al cargar.** Al decompilar, jadx cambia los miembros de la clase: reordena los campos
  que inicializa, cambia flags y renombra algunos métodos (uno que sobrescribe toma el nombre del
  de su padre; `$values` pasa a `values`). En Binary Eye, 133 de 2963 clases. El árbol guarda la
  lista, los flags y los nombres de cada clase al cargar, como hace con sus clases internas, para
  no cambiar bajo los pies del usuario ni leer listas que otro hilo está cambiando. Ctrl+N (S2-05)
  también tiene los nombres de la carga. Las líneas se leen la primera vez que se piden y se
  guardan, así que el filtro no las vuelve a leer en cada tecla.
- **Abrir un miembro** es ir a su declaración en su clase, como ir a definición (S2-02), con el
  modo de apertura del árbol (S2-01). El filtro del árbol sigue buscando solo clases.

**Abrir clase.** `class/code(classId)` devuelve el código y un **mapa de anotaciones
compacto**: `[inicio, fin, tipo, nodeId, esDeclaración]`, sacado de `ICodeInfo` y
`ICodeMetadata`. El renderer lo usa para dos cosas:

- **Resaltado semántico**: decoraciones de CodeMirror según el tipo de símbolo.
- **Ir a definición sin ida y vuelta al motor**: el `nodeId` ya identifica el destino; solo
  se pide al motor la clase de destino si no está en caché.

Los offsets de jadx son índices UTF-16 sobre un `String` de Java, igual que en JavaScript,
así que se usan tal cual.

Cómo lo resuelve S1-10:
- **Clases internas:** una clase interna se sirve con su clase de primer nivel, y la vista se
  coloca en su declaración.
- **Valores de un `enum`:** jadx no los marca como declaraciones, así que el adaptador los
  busca en el código.
- **Dos capas de color:** las anotaciones van por encima de la gramática Lezer de Java; donde
  jadx sabe qué es un nombre, manda su color.
- **CSP:** CodeMirror vive en un *shadow root*. Ahí sus estilos van en hojas construidas
  (`adoptedStyleSheets`), que la CSP `style-src 'self'` permite; en el documento añadiría
  elementos `<style>`, que bloquea.

**Vista smali, S2-09.** `class/smali(classId)` devuelve el smali de la clase de primer nivel (con
las clases que jadx pone dentro de ella), con anotaciones como las de `class/code`:
- **El texto es el de jadx** (`ClassNode.getDisassembledCode()`, baksmali sobre el dex). No
  decompila: jadx lo saca del dex y lo guarda. Sale igual antes y después de decompilar: lo
  comprobamos en las 2.899 clases de Binary Eye y en 773 de NewPipe. Tarda como mucho 77 ms la
  primera vez y 1 ms después.
- **Corre en los hilos compartidos**, no en los de decompilar. Así no espera detrás de
  decompilaciones que jadx no puede parar, y el smali sirve para leer una clase cuyo Java tarda o
  falla.
- **Las anotaciones las lee el adaptador** (`SmaliAnnotations`), línea a línea y saltando strings y
  comentarios. Son las declaraciones de `.class`, `.method` y `.field`, y cada clase o miembro del
  proyecto que nombra (`Lcom/a/B;`, `Lcom/a/B;->run()V`). Smali escribe los ids tal cual, así que
  ir a definición, buscar usos y el menú funcionan sin cambios. Un miembro nombrado a través de una
  subclase lleva a donde se declara, como resuelve jadx en el Java. Lo de fuera del APK
  (`Ljava/lang/Object;`) lo colorea la gramática.
- **Alternar mantiene el método.** La app busca la declaración que contiene el cursor: en Java,
  por la sangría de jadx; en smali, por `.method` y `.end method`. Después va a esa declaración en
  la otra vista, como ir a definición. Si no está, como un método sintético que jadx no escribe, va
  a su clase con una nota.
- **La vista va con la pestaña y con el sitio.** Cada pestaña tiene la suya. Un sitio del
  historial o de una pestaña (un desplazamiento en el texto) guarda en qué vista estaba. Lo que no
  es un sitio (una definición, un miembro del árbol, Ctrl+N) se abre en la vista de la pestaña, y en
  Java si la clase se abre de nuevo. Los usos son sitios del Java.

**Grafo de flujo de un método, S2-16.** `method/cfg(methodId, view)` devuelve los bloques del método
y las aristas entre ellos, con sus líneas en Java o en smali. Se explica en «Grafo de flujo», más
abajo.

**Llamadas de una clase, S2-18.** `class/calls(classId)` devuelve las funciones de la clase, las que
las llaman, las que llaman y las aristas entre ellas. Se explica en «Llamadas de una clase», más abajo.

**Hook de Frida, S3-06.** `method/signature(methodId)` devuelve un método como hay que nombrarlo al
ejecutarse: clase, nombre y tipos originales (los de `.overload`), si es estático, abstracto, nativo,
constructor o `<clinit>`, cuántos se llaman igual y si otro toma lo mismo y devuelve otra cosa
(`sameParams`). Sale de `MethodInfo`, sin decompilar. Protocolo 0.17.
- **El script lo escribe el renderer** (`code/frida-hook.ts`, puro). Los nombres vienen de un APK que puede ser
  hostil: todos pasan por una función que los deja como literal de JavaScript en ASCII imprimible, también en
  el comentario, y los miembros se piden con corchetes.
- **Con `sameParams`** (por ejemplo, un método puente) `.overload` elegiría el primero: el script busca en
  `.overloads` el que además devuelve ese tipo. Frida llama `java.lang.Object` a lo que en el código es un
  tipo genérico (`T extends View`), también en los parámetros de un constructor (`isGeneric`): si no hay uno
  exacto valen esos nombres, y si quedan varios se enganchan todos y se dice.
- **Un método que empieza por `$` o se llama `class`** se pide con `$find`: Frida se guarda esos nombres. Al que
  empieza por `$` lo llama `_$x` (comprobado con Frida 17.31.1), junto con uno que se llame así de verdad: por eso
  cuentan juntos en `overloads` y `sameParams`. Si no está, se prueba con `$x`.
- **Un constructor al que le faltan parámetros en su firma genérica** (`hiddenParams`, protocolo 0.28) no se
  engancha y se dice: el de un `enum` o el de una clase interna, si llevan tipos genéricos. Frida toma los
  parámetros de esa firma, donde no están los que añade el compilador, y leería cada uno en el sitio de otro.
- **Los procesos del Manifest** (`processes` en `apk/summary`, protocolo 0.29, #260): los que no son el principal, con las
  clases de sus componentes. El hook de una de ellas lo dice.
- **Sobre `new Foo(…)` o `Foo::new`** en el Java no se copia nada, y se dice adónde ir: jadx da la clase, no cuál de sus
  constructores. En el smali la llamada sí dice cuál es.
- **Va al portapapeles por el evento `copy`** (`code/copy-text.ts`): la sesión deniega la Clipboard API. Una
  respuesta que llega tarde, con otra clase en pantalla u otro hook pedido, no copia nada.
- **Las pruebas** ejecutan el script contra un `Java` falso, que guarda los nombres como Frida 17. Los scripts de un
  método con `$` y de un constructor genérico se han probado también en un emulador (Android 14).

**Llamadas alrededor de un método, S2-19.** `method/calls(shown, open, way, more)` recibe las funciones que
hay en pantalla y, si `open` es una de ellas, añade hasta `more` (100 como mucho) de las que la llaman
(`way: callers`) o de las que llama (`callees`). Devuelve primero las de `shown`, en su orden, todas las
aristas entre todas, cuántas quedan (`left`) y si no se pudieron leer todas las llamadas (`partial`). Cada
función dice en `callers` y `callees` cuántas otras la llaman y llama (-1 si aún no está contado).

**Renombrar, S3-01.** `node/rename` cambia solo el *alias* de jadx: los ids, el smali, la firma de Frida y
las referencias `R` siguen con el nombre del APK. Protocolo 0.20.
- **Sin `CodeData` de jadx:** su actualización recorre todas las clases en cada cambio y no quita alias. El
  adaptador (`Renames`) cambia el alias del nodo, y una pasada propia (`UserNamesPass`) pone al decompilar los
  nombres de las variables y repone los que jadx vuelve a elegir (constantes de un `enum` ofuscado).
- **Con nada decompilando** (`DecompileGate` en exclusiva): se olvidan de la caché, de la búsqueda y de jadx
  las clases que enseñan el nombre (`changed`), según las listas de usos del arranque (`UseLists`) y las de
  ahora. No se decompila ninguna.
- **Constantes globales:** jadx las escribe por su nombre donde aparece su valor y sus listas no ven esos
  sitios. Al renombrar una, o la clase que la tiene, entran además en `changed` las clases cuyo código guardado
  (caché y búsqueda) contiene el nombre antiguo.
- **Esperar sin frenar:** el renombrado toma la puerta a intentos cortos, así que una clase que tarda minutos
  lo retrasa a él, no a las demás lecturas; va en su propio hilo y se puede cancelar mientras espera.
  Lo cancela Esc en la caja (`project:cancel-rename`). Al salir o abrir otro fichero con uno esperando, la app guarda
  lo demás y pregunta. Una vez que empieza a cambiar nombres ya no se cancela: responde lo que hizo, para que app y motor no
  tengan nombres distintos.
- **Abrir otro APK no espera sin límite** (#195): jadx no puede parar una clase a medias, y el proyecto de antes no se
  cierra mientras alguien lo lee. A los 2 s, `project/open` falla con `PROJECT_BUSY` (protocolo 0.27) y la app abre el
  fichero en un motor nuevo; así tampoco quedan la memoria ni los hilos del anterior.
- **Árbol e índice de símbolos** se actualizan en el sitio; el índice busca por el nombre nuevo y el original.
- **Variables:** su id es `<método>#arg:<n>` o `#var:<registro>:<versión>`, estable para la misma versión de
  jadx. Renombrar una sí decompila su clase, para ver los nombres que ya hay y que jadx lo ha aplicado.
- **Paquetes** no se renombran.
- **Importar de jadx-gui, S3-13.** `renames/check` (protocolo 0.24) dice de cada nombre si se podría dar, con qué
  métodos se renombra y el id que usa Forja, sin cambiar nada ni decompilar. El proceso principal lee el `.jadx`
  (`shared/jadx-project.ts`), pregunta y une lo nuevo al proyecto, que se vuelve a abrir. El plan se rehace tras la
  pregunta, con lo que el usuario haya hecho mientras.

**Información de un símbolo, S2-13.** `node/describe` devuelve también `signature`: la declaración en una línea
(modificadores, tipos sin paquete y la clase de un miembro). Protocolo 0.22.
- **La escribe el adaptador** (`Headers`) con lo que jadx cargó, sin decompilar. Los tipos llevan el nombre que
  enseña la app, así que una clase renombrada sale con el nuevo. Es para leerla: no tiene por qué compilar, y no
  lleva `throws`, los parámetros de tipo de una clase o método ni los nombres de los parámetros. Los tipos anidados se
  cortan a partir del noveno nivel: los escribe el APK, y puede anidar miles.
- **La app no la guarda:** la pide cada vez, y tras un renombrado no queda nada viejo. El nombre del APK lo saca
  del id (`code/symbol-info.ts`) y solo lo enseña si es otro.
- **De un parámetro o variable** la app enseña la línea que lo declara, sin preguntar al motor.
- **La ventanita es la de CodeMirror** (`hoverTooltip`, en `code/symbol-tip.ts`) con una fuente síncrona: se abre
  con el nombre y se completa al llegar la firma. Con una promesa, CodeMirror volvería a buscar bajo el ratón, y
  `I` podría abrirse en otro símbolo.

**Usos (xrefs), S2-04.** Son dos métodos, para que la respuesta sea incremental y cancelable.
- **`node/usages(nodeId)`:** devuelve las clases de primer nivel que usan el símbolo, según las
  listas que jadx calcula al cargar (`getUseIn()` de clases, métodos y campos). Para una clase
  incluye también a quienes usan sus clases internas, porque `R.id.share` nombra `R`. No
  decompila nada, así que responde al momento.
- **`node/usagesIn(nodeId, classId)`:** decompila una de esas clases (o la toma de la caché) y
  devuelve los sitios a partir de **sus propias anotaciones**, con su línea. Así las posiciones son
  siempre las del código que se ve. No se usa `getUsePlacesFor()`. jadx marca `new Foo(…)` como
  la clase, así que el constructor se reconoce por el número de argumentos de la llamada.
- **La app pide una clase cada vez**, de dos en dos, y cancela las que faltan al parar o empezar
  otra búsqueda.
- **Constantes:** javac copia su valor en el código, jadx vuelve a escribir su nombre
  (`R.id.share`) y sus listas no ven esos usos. Por eso `node/usages` devuelve `partial: true`
  para una constante global de jadx (`ConstStorage`) o una clase que tenga alguna. La app lo
  avisa y ofrece buscar en todas las clases (`everywhere: true`).

**Ir a clase o símbolo, S2-05.** `symbols/search(query, limit)` devuelve las clases y los
miembros cuyo nombre contiene las letras de la consulta en orden: primero las clases y después
los miembros, cada grupo del mejor al peor, como mucho `limit` (50 por defecto). Los miembros se
guardan hasta la mitad del límite: muchas clases que coinciden por letras sueltas no pueden
ocultar un método que se llama exactamente así (`run`).
- **Índice:** `SymbolIndex` guarda una entrada por clase (también las internas), método y campo,
  sin anónimas, sintéticas, constructores ni `<clinit>`. Cada una lleva el nombre de jadx, el del
  APK si jadx lo renombró y una máscara de sus letras. Se construye en segundo plano en cuanto el
  APK abre, en lectura como cualquier petición: con Element tarda 1,1 s. Se puede cancelar, y
  abrir otro APK o cerrar lo cancela en vez de esperarlo. Una búsqueda que llega mientras se
  construye espera a tramos de 20 ms y deja de esperar si la cancelan, para no ocupar un hilo.
- **Puntuación (`Fuzzy`):** inicios de palabra (la primera letra, una mayúscula tras otra que no lo
  es, el primer dígito de un número, lo que sigue a `_`, `$` u otro signo), letras
  seguidas, mismo caso, prefijo y nombre entero suman; los huecos y la longitud restan.
- **Mayúsculas, como en IntelliJ:** una mayúscula tras una letra que no lo es (la `C` de
  `onCreate`) tiene que caer en un inicio de palabra, o el nombre no coincide: así `onCreate` no
  encuentra `RepeatOnLifecycle`. Las demás (la primera, o `URL`) solo restan si no caen en uno, así
  `BA` es `[B]arcode[A]ctivity` y `URL` encuentra `UrlHandler`. En minúsculas no se exige nada.
- **Para que quepa en 50 ms:** no reserva memoria por nombre (un `Matcher` con sus búferes y
  montículos de `long`). Con los montículos llenos, no puntúa los nombres que ni en el mejor caso
  podrían entrar. Reparte el índice entre los núcleos y une los mejores de cada parte. Un test
  compara el resultado con puntuarlo todo a mano, con 1, 3 y 8 partes.
- **Medido** (mediana de 7, ya con el índice): 50 000 clases inventadas, 6–12 ms
  (hasta 35 con la máquina cargada); Element, 5–38 ms en
  cuatro mediciones (una vez 47 ms para `a`, con la máquina cargada).
  `SymbolsOnLargeApkTest` lo mide con `FORJA_LARGE_APK`, porque los APK no están en el repositorio.

**Pestañas, S2-01.** Solo en el renderer; el motor no cambia.
- **Modelo puro** (`code/tabs.ts`, con sus tests): la lista de pestañas, la activa y, de cada clase
  vista, su clase de nivel superior. Abrir, cerrar, fijar, mover y recorrer son funciones sin
  estado de React.
- **Una pestaña por clase de nivel superior.** El motor responde a una clase interna con el código
  de la suya (`ClassCodeResult.classId`), así que dos pestañas mostrarían lo mismo. Al llegar un
  código, la app apunta las clases que declara (sus anotaciones de declaración). Si aun así dos
  pestañas acaban en la misma clase (una interna abierta antes de conocerla), se juntan en la más
  antigua.
- **Un solo editor:** la app no monta un `CodePane` por pestaña. El panel de la activa sigue
  montado, y cambiar de pestaña es pedir su clase con el sitio donde se dejó, como hace el
  historial (S2-03). La caché del motor responde al momento.
- **Historial:** cambiar de pestaña pasa por el mismo `go()` que los demás saltos, que guarda en
  la pestaña que se deja su cursor y su desplazamiento.

**Renombrar en la ventana, S3-01.** El orden es siempre motor, fichero y ventana: si la respuesta se pierde, no
se escribe nada, y al reiniciar todo dice el nombre de antes.
- `ProjectWork.rename()` pregunta al motor de uno en uno, guarda el nombre en el proyecto y responde con el
  anterior, las clases que cambian (`changed`) y los demás métodos de la familia.
- Con `changed`, el código a la vista se pide otra vez sin moverse: el cursor sigue en el mismo símbolo, aunque
  jadx añada líneas. Las otras pestañas lo piden al volver a ellas. El árbol pide solo las ramas que cambian.
- Al abrir un proyecto o reiniciar el motor, `renames/set` va antes de que la ventana pida nada. Lo que el motor
  no acepta sigue en el fichero, y se dice cuántos son.
- Deshacer comparte pila con las notas y los marcadores, en el orden en que se hicieron. Con un grafo o la
  búsqueda delante, Ctrl+Z desde el árbol deshace solo un cambio de nombre: lo demás no se vería.
- **Lo que ya estaba abierto (#163)** no necesita nada nuevo del motor:
  - Los grafos de llamadas y de flujo se marcan como viejos con cualquier cambio de nombre y se piden otra vez al
    estar delante, sin mover lo desplegado, el zoom ni la selección. `changed` no basta para saber cuáles: solo
    cuenta el código que el motor conserva. Los títulos se piden con `node/describe`.
  - La búsqueda y el rastreo dicen que sus nombres son de antes y ofrecen renovarlos.
  - **Un rastreo no se repite desde un sitio del código que ha cambiado:** podría seguir otro valor. Si el motor
    aún lo tiene, se redibuja; si no, hay que rastrear otra vez desde el código. Un campo sí, porque se busca por
    su identificador.

**Ficheros hostiles, #240.** Lo que un APK dice de sí mismo (tamaños, cuentas, posiciones) no se cree:
- **Código** (`CodeInput`, `DexCheck`): cada DEX se revisa antes de que lo lea jadx, con las reglas con que Android lo
  verificaría. El que no las cumple se queda fuera, y también el que está cifrado. **Nunca en silencio:** `project/open` lo dice
  en `leftOut: {count, names}` y la app lo avisa sobre el código. Unas instrucciones raras no dejan fuera un DEX, porque una app
  empaquetada las tiene; solo se anula la que pediría una memoria imposible.
- **ZIP** (`ZipLimits`): una entrada no puede ocupar más de lo que cabe en el fichero. Se mira dentro de un ZIP que esté en el
  APK, no más abajo. Si el código de la app (`classes*.dex`) no cabe en un tercio de la memoria del motor, el APK no se abre y se
  dice; otro DEX que no quepa se queda fuera, con el mismo aviso.
- **Recursos** (`BoundedStream`, `ResourceDecoder`): nada se reserva sin comprobar que está en el fichero, y un XML tiene 15 s. El
  que no se puede leer lo dice en su pestaña y cuenta como fallido en la búsqueda.
- **Cadenas y smali:** una cadena se corta en 1.000.000 de caracteres y un smali en 16 millones, contando las
  clases de dentro, con una nota. Un Java más largo que eso no se enseña, y se dice.
- **Comprobado** con 29 APK y DEX reales, hasta 31.000 clases, y con el APK del propio Android: mismas clases, smali y recursos que antes, y ni un rechazo. Los casos
  hostiles están en `HostileFilesTest`.

**Recursos, S2-10.** El árbol termina en un nodo `res:` con los ficheros del APK. `tree/children`
lo despliega como un paquete, y `resource/content(nodeId)` devuelve lo que guarda un fichero:
- **El árbol lo arma el adaptador** (`ResourceTree`) la primera vez que se pide, a partir de
  `getResources()` de jadx. Decodificar `resources.arsc` tarda medio segundo en Binary Eye, y abrir
  el proyecto no lo espera.
  - Los `res/values*/*.xml` que jadx saca de la tabla van donde los pondría Android.
  - Los nombres son los que jadx recupera de la tabla: R8 deja `res/-1.xml` y jadx lo devuelve a
    `res/drawable/mtrl_switch_thumb_unchecked.xml`. Afecta a 632 de los 926 ficheros de Binary Eye.
    La ficha enseña la ruta real en el APK.
  - Solo entran los ficheros de dentro de un APK o AAR. Un `.dex` o `.smali` suelto no entra, porque
    jadx lo lista con su ruta en disco.
  - Las rutas se limpian de partes vacías, `.` y `..`; son solo nombres del árbol, y Forja no
    escribe nada en disco.
- **Cada fichero se lee al abrirlo**, en los hilos compartidos, con los límites de RNF-18:
  - el texto hasta 8 MB;
  - las imágenes hasta 16 MB;
  - lo que pase de su límite se describe sin leerlo.
- **Qué se enseña depende del fichero:**
  - el XML lo decodifica jadx;
  - el texto se reconoce por su contenido: sin NUL en los primeros 8 KB y UTF-8 válido;
  - una imagen se identifica por sus primeros bytes (PNG, JPEG, GIF, WebP, BMP) y viaja en base64;
  - lo demás (dex, `.so`, fuentes, archivos) es una ficha con tipo, tamaño y ruta.
- **El Manifest lleva anotaciones.** `ManifestAnnotations` busca los `android:name`,
  `targetActivity` y `backupAgent` de `application`, `activity`, `activity-alias`, `service`,
  `receiver`, `provider` e `instrumentation`. Completa los nombres relativos con el paquete del
  Manifest y anota los que son clases del proyecto. jadx solo enlaza las clases del Manifest
  binario, y no las de uno en texto, así que lo hace el adaptador. Así ir a definición, buscar
  usos y el menú funcionan igual que en el código.
- **El filtro del árbol también busca ficheros**, después de las clases y dentro del mismo límite.
  Busca por nombre, o por ruta si la consulta lleva `/`.
- **La app usa su propia gramática para XML y JSON**, como hace con smali, sin dependencias nuevas.

**Tabla de strings, S2-11.** `resource/strings(locale, from)` devuelve los idiomas con su número de cadenas
y un tramo de 5.000 filas del idioma pedido (`""`, el de por defecto): nombre, valor, tipo (cadena, plural o
lista), fichero y línea, y el `nodeId` de su campo en `R` si alguna clase del APK lo tiene.
- **Sale de los `res/values*/*.xml` que jadx genera** (`StringsTable`, leídos con StAX sin DTD ni entidades
  externas). No decompila nada, va a los hilos compartidos y abrir o cerrar un proyecto la cancela.
- **El valor es el texto del XML** sin escapar una vez: los escapes de Android (`\n`, `\"`) se quedan, y las
  etiquetas de dentro, como texto.
- **El campo de `R` se busca por el identificador** del recurso, porque los nombres pueden estar ofuscados.
  Solo cuentan los campos que la clase tiene en el APK, no los que jadx le añade. Si R8 quitó `R`, no hay
  usos que buscar.
- **Límites:** 200.000 filas y 20 millones de caracteres por idioma (se dice cuántas faltan) y 10.000
  caracteres por valor (la fila lo marca). No salen las cadenas cuyo valor empieza por `res/`: jadx no las
  escribe en el XML.
- **En la app** (`table/`) es una pestaña, una por proyecto, con la lista virtualizada. El estado (idioma,
  filtro, selección) vive fuera de la vista, y el filtro va en trozos de 10 ms. Copiar usa el evento `copy`,
  porque la sesión deniega la API del portapapeles.

**Resumen del APK, S2-14.** `apk/summary`, sin parámetros, lee el manifiesto que jadx decodifica y no decompila nada.
Protocolo 0.23.
- **`ApkSummary` es Java puro y el manifiesto es hostil:** StAX sin DTD ni entidades externas, solo cuenta un elemento
  en su sitio y hay límites (2.000 filas por lista, 500 caracteres por texto). Android encuentra los atributos por su
  número: uno con otro espacio de nombres cuenta igual, y `odd` hace que la app lo avise.
- **Un manifiesto dañado no se completa con valores por defecto:** lo que no se llegó a leer va a `null`, y `target` a 0.
- **Exportado:** manda `android:exported`. Sin él, lo está si tiene un filtro propio; un proveedor, solo con target 16 o
  menor. Son las reglas de Android; los tres APK del corpus dan lo mismo que `aapt2`.
- **Los nombres:** en un manifiesto binario jadx escribe el alias de la clase, con un punto antes de una interna. El
  motor busca por alias y devuelve el original y el id. `targetActivity` ya viene con el original.
- **En la app** (`summary/`) el estado vive fuera de la vista, por proyecto, como el de la tabla de strings.

**React Native y Hermes, S3-14.** Al abrir, `ReactNativeApp` mira los nombres de las entradas y los primeros
512 bytes del bundle (`assets/index.android.bundle`, o un `.bundle`/`.hbc` de `assets/` que sea Hermes), y
`project/open` devuelve `reactNative: {bundle, kind, version}`. `resource/content` responde `show: "hermes"`
para un fichero con el número mágico de Hermes, y `hermes/content(nodeId, from)` da un tramo de 5.000
funciones y 5.000 cadenas, como filas en listas.
- **`HermesFile` es Java puro y el fichero es hostil:** cada cuenta y posición se compara con su longitud antes
  de reservar o leer, sin recursión; no decompila ni desensambla nada. Se guarda el último leído.
- **Límites:** 64 MB de fichero, 200.000 filas de cada tabla, 10.000 caracteres por cadena, 500 por nombre y 20
  millones de caracteres en total (cadenas y nombres por separado); la tabla dice si recorta.
- **En la app** (`table/HermesPane`) comparte la rejilla, los estilos y el filtro en trozos con la tabla de
  strings; el estado de cada fichero vive fuera de la vista, por proyecto.
- **La búsqueda global mira sus dos tablas** (protocolo 0.21). Con «Resources», `search/text` incluye los
  `.bundle` y `.hbc`: si es Hermes, cada fila que coincide es un sitio con `table` (`strings` o `functions`) y
  `line`, su índice; si es JavaScript, se busca como texto. Todas las filas comparten los 2 s de un fichero (si no
  llegan, o si el fichero tiene más de lo que Forja lee, `partial` lo cuenta y la app lo dice), y
  de los 100 sitios que se envían las funciones tienen la mitad si hacen falta. Abrir un resultado elige la fila
  en la tabla, aunque aún no haya llegado.
- **Los grafos de llamadas dicen dónde se cambia de lenguaje** (`ReactNativeCalls`). `fromJavaScript`: un método con
  `@ReactMethod`, o que sobrescribe uno que la tiene, como en los módulos que genera React Native. `toJavaScript`: el que
  llama a un método de una interfaz que extiende `JavaScriptModule`, a `callFunction` o `callFunctionOnModule` de quien
  ejecuta el JavaScript, a `emitDeviceEvent` de un `ReactContext`, o a `RCTDeviceEventEmitter.emit`.

**Búsqueda global, S2-07.** `search/names` responde de una vez con los nombres que contienen el
texto. `search/text(scope, from, to)` busca en un tramo del código o de los recursos:
- **Por tramos, no por notificaciones.** Los elementos tienen un orden fijo. La respuesta trae lo
  encontrado, el total y `next`, donde seguir: vuelve a los 250 ms aunque no haya acabado el tramo.
  Así los resultados llegan poco a poco, y para cancelar basta con no pedir más.
- **Orden:** primero las clases del paquete del Manifest, luego las que comparten sus dos primeros
  segmentos y al final el resto, casi todo librerías.
- **El texto se guarda, el código no.** Buscar decompila cada clase una vez y guarda su texto
  comprimido (`CodeTexts`, hasta 128 MB). No pasa por la caché LRU, o echaría las clases que el
  usuario tiene abiertas. Binary Eye (2899 clases): unos 15 s la primera vez y décimas después.
- **Y se guarda en disco para la próxima sesión** (S3-08, `TextStore`): `~/.cache/forja/<sha256>/search-text`, carpeta
  0700 y fichero 0600. La app manda la carpeta en `project/open` (`cacheDir`, protocolo 0.26) si el ajuste está puesto.
  Se lee en la primera búsqueda de código, no al abrir.
  - **Solo se añade al final.** Cada clase lleva su CRC32C: la lectura acaba en la primera que no cuadra y el resto se
    corta, así que un cierre brusco pierde como mucho la última. Las longitudes se comprueban antes de reservar memoria.
  - **La cabecera lleva una clave:** APK y su ruta, que jadx escribe en el código de un DEX o un JAR, versión de jadx,
    sus opciones y el digest del adaptador, cuyas pasadas también deciden el código. Con otra clave, el fichero empieza de nuevo.
  - **Nunca hay nombres del usuario.** Una clase que enseña uno, según las mismas listas que usa renombrar, ni se lee ni
    se escribe en lo que queda de sesión. Las constantes globales, que jadx escribe sin que ninguna lista lo diga, se
    buscan por su nombre en el texto.
  - **No es de fiar, y no hace falta que lo sea:** el CRC detecta daños, no malicia. Lo peor que puede hacer un fichero
    falso es un resultado de búsqueda equivocado; el código que se enseña sale siempre de jadx.
  - **Otro Forja con el mismo APK** solo lee (`tryLock`). Si el disco falla, se sigue sin guardar.
  - **La app** (`main/project/searched-code.ts`) cuenta, borra y, al abrir un APK, quita los usados hace más tiempo si
    pasan de 512 MB; lo que añada la última búsqueda puede pasarse hasta entonces. Solo toca ficheros `search-text` en carpetas con nombre de SHA-256, y no sigue enlaces.
- **Hay que descargar lo que jadx procesa.** Decompilar una clase deja procesadas sus dependencias:
  medio MB por clase, que en Element agotaría el heap. `DecompileGate` deja decompilar a la vez, y
  cada 1000 clases para un momento y llama a `ClassNode.unload()`. Quien abre una clase no espera
  por ello más de un cuarto de segundo. Lo usa también buscar usos.
- **La ventana va antes** (#88): en cuanto contesta a `initialize`, el motor baja a `nice 10`, hilo a hilo
  (en Linux la prioridad es de cada uno, y los nuevos la heredan). Con el equipo libre decompila igual de
  rápido; cuando falta CPU, cede el turno. No arranca ya con ella: en un núcleo saturado tardaría 13 s y
  no 2.
- **Una posición no basta para volver a un resultado.** Al decompilar otra vez una clase, jadx
  cambia declaraciones de sitio en una de cada diez, más o menos. El resultado lleva su línea, y
  la app la busca en el código que enseña (`resolvePlace`).
- **Una regex no puede bloquear un hilo:** cada clase o fichero tiene 2 s. Lo que no se pudo buscar
  se cuenta y se dice.
- **Hilos propios** (`forja-searcher`), con menos prioridad: abrir una clase no espera a la búsqueda.

**Nombres con caracteres no ASCII, S2-21.** jadx renombra por defecto todo nombre que no sea ASCII, y
así no habría nada que marcar. Forja apaga ese renombrado, y una pasada propia (`OddNamesPass`),
justo antes del de jadx, decide:
- **Se conservan** los nombres hechos de letras y dígitos visibles que se leen de izquierda a derecha.
- **Se renombran como antes** los que llevan caracteres invisibles o de control, marcas combinantes o
  letras de derecha a izquierda: ocultan o reordenan el código, y una marca no basta.
- **Los nombres ASCII no cambian:** los de Binary Eye y NewPipe son idénticos antes y después.
- **Los que imitan a letras latinas** (`LookAlikes`) solo cuentan para el filtro del árbol y
  `symbols/search`, y solo si el nombre real no coincide. Cambian una letra por otra, sin mover
  posiciones.
- **`text/characters`** da el nombre Unicode de cada carácter; lo sabe el JRE, así que la app no
  lleva la tabla.

**Rastreo de un dato, S3-16** ([ADR-0006](adr/0006-rastreo-de-un-dato.md)). El motor sigue un valor
por las funciones del proyecto y responde con un grafo:
- **Una sesión por grafo.** `trace/start` recibe el sitio del código donde está el dato y `trace/more`
  sigue. Cada respuesta llega en unos 250 ms y trae **el grafo entero** hasta ese momento, así que la app
  no tiene que juntar trozos. Un paso no se parte: en Element, el primer rastreo tardó 4,4 s (#114).
  `trace/close` lo olvida, y se guardan los 32 últimos.
- **Un hilo propio** (`forja-tracer`) y un grafo cada vez: todos comparten lo leído del código. Abrir
  una clase o buscar no esperan a un rastreo.
- **Lo cierto se sigue antes que lo posible.** Al llegar al límite de funciones (100 si no se pide
  otro), lo que se queda fuera es lo menos seguro, y cada nodo dice cuánto falta.
- **`trace/expand` sigue por lo que quedó fuera** (S3-18): por un nodo o por todos, con las funciones de más
  que se pidan y 1.500 en total. El motor guarda los pasos que no dio, así que no repite nada, y el grafo
  final es el mismo que con un límite mayor desde el principio.
  Si una rama añade una función que otra también dejó fuera, la otra queda enlazada a ella, sin seguir por el resto.
- **El grafo cruza a la ventana como texto.** Copiarlo objeto a objeto la paraba 100 ms con 2.000 funciones.
  Un worker lo lee y prepara todo el dibujo (filtros, columnas, sitio de cada caja y líneas); la ventana solo
  pinta lo que se ve.
- **Exportar a HTML** (S3-19) no pasa por el motor. El worker del dibujo escribe el documento y el proceso
  principal pregunta dónde y lo guarda entero o nada; la ventana no llega a saber la ruta. El documento lleva
  su propia CSP (`default-src 'none'`), que solo admite su hoja de estilo y su script, los dos fijos, por su
  hash. Los nombres del APK entran por una única plantilla que los escapa. El proceso principal solo guarda un
  documento que empiece con esa política.
- **`trace/place` lleva de vuelta al código** y se pide al hacer clic, porque puede decompilar una
  clase. Si jadx no escribe esa función en Java, da su sitio en el smali.
- **Cuatro piezas:** `MethodCode` lee el bytecode de un método y sabe qué instrucción usa cada valor;
  `TraceCode`, quién puede responder a una llamada y quién usa un campo; `DataTrace` hace el recorrido, y
  `TracePlaces` relaciona Java y bytecode. `LibraryModel` dice qué se supone de las funciones de fuera.

**Grafo de flujo, S2-16.** `method/cfg` saca el grafo del bytecode, no del Java de jadx:
- **Los bloques salen de la API de entrada de jadx** (`MethodFlow`). Sus instrucciones son, una a una,
  las líneas del smali de la clase (`FlowText`). Si no cuadran, o si el método no tiene código, responde
  con el error `NoCode`. Con un JAR o un AAR no cuadran nunca, porque su desensamblado no es smali.
- **También las clases que el árbol no lista** (las de una lambda, las anónimas). Su código está en la
  clase que las contiene, y `classId` es el de esa.
- **Las aristas** son de salto, de `switch` y de excepción. Las de excepción solo salen de bloques con
  una instrucción que Dalvik marca como capaz de lanzar.
- **El código muerto se queda**, detrás de lo que se ejecuta. El `nop` que solo alinea los datos de un
  `switch` o de un array, no.
- **`back` marca las aristas que cierran un bucle.** Sin ellas el grafo no tiene ciclos.
- **`holds` dice si la condición que enseña el bloque se cumple en esa arista.** El bytecode suele saltar
  cuando la condición de Java es falsa. En smali es la del salto. En Java se mira si cada camino cae
  dentro o fuera del cuerpo del `if`, `while` o `for`. Si no se puede saber, es `null`: mejor nada que
  un «sí» falso. Pasa, por ejemplo, con los ternarios, con los `do/while` y cuando jadx escribe el
  mismo código en dos sitios.
- **La vista Java usa las marcas de jadx** (`InsnCodeOffset`). Un bloque sin línea propia enseña su
  smali. El cuerpo de una lambda se salta: sus direcciones son de otro método.
- **Límites:** 1.000 bloques, los más cercanos a la entrada, y 200 líneas por bloque. Se dice cuánto falta.
- **Hilos:** la vista Java puede decompilar y va con `class/code`. La de smali va con los compartidos.
  Se guardan los 32 últimos grafos.

**Vista del grafo de flujo, S2-17** ([ADR-0007](adr/0007-grafo-de-flujo.md)). Comparte con el rastreo el
lienzo (`GraphStage`: zoom, arrastre, foco, teclas y minimapa); lo suyo son los bloques y las líneas.
- **El grafo cruza a la ventana como texto** (`flow:get`), como el del rastreo, y se cancela con `flow:cancel`.
  El mismo worker mide las cajas y las coloca (`flow-model`, `flow-layout`); la ventana solo pinta lo que se ve,
  y colorea el código de un bloque la primera vez que lo pinta, con la gramática del editor.
- **La fila de un bloque es su camino más largo desde la entrada**, sin contar las aristas `back`. Una línea que
  salta filas o sube tiene su carril, así que nunca pasa por debajo de una caja.
- **"yes" y "no" salen solo de `holds`**, nunca de que el salto se tome: el bytecode salta a menudo cuando la
  condición de Java es falsa. Sin `holds`, la arista que salta dice "jump".
- **Las etiquetas de bloque** (Start, Loop, Case, Catch…) van sobre la caja a la que llega la línea, así que no
  se tapan entre sí, y las líneas entran por su izquierda.

**Llamadas de una clase, S2-18.** `class/calls` usa el bytecode y las piezas del rastreo (`TraceCode`,
`LibraryModel`):
- **Solo las llamadas desde o hacia la clase**, no las de las demás entre sí. Una llamada a través de una
  interfaz o una superclase lo dice (`through`), y las implementaciones de una función abstracta de la clase
  salen como aristas propias.
- **La reflexión y lo que se enlaza al ejecutar no hacen aristas**: la función que lo hace lleva una nota.
- **Lo que no se dibuja se dice en la función**, para que «nadie la llama» sea siempre cierto. Una llamada que
  pueden responder más de 12 funciones solo lleva a la que nombra, y las de la clase que pueden responderla
  llevan la nota `shared`. Las que pierden aristas por el límite llevan `cut`.
- **Límite:** 1.500 funciones, primero las de la clase y después las de más llamadas. Se dice cuánto falta.
- **Ir a la declaración es un `trace/place`** (`TracePoint.DECLARATION`): la clase de una lambda no está en el
  árbol, y el motor sabe en cuál la escribe jadx.
- **Abrir o cerrar un proyecto cancela** los `class/calls` en marcha, que si no lo harían esperar.

**Llamadas alrededor de un método, S2-19.** `method/calls` usa el mismo análisis que `class/calls` (una sola
idea de qué es una llamada: puentes, `through`, implementaciones y notas), y un test comprueba que dicen lo
mismo de cada par de funciones.
- **La respuesta no depende del orden** en que se abrieron las cajas: siempre son todas las aristas entre lo
  que hay en pantalla. El motor no guarda el grafo; guarda lo ya leído de cada función.
- **La relación es simétrica:** una llamada que nombra una función abstracta cuenta para ella y para las que
  pueden ejecutarse, así que si A sale entre las que llama B, B sale entre las que llaman a A.
- **Contar no hace esperar:** contar quién llama a cada función puede recorrer mucho código. Pasados 250 ms
  se responde con -1 en lo que falte y la app lo vuelve a pedir sin abrir nada; lo ya leído no se repite.
- **Límite:** 500 funciones en pantalla. Abrir o cerrar un proyecto cancela lo que esté en marcha.

**Vista del grafo de un método, S2-19** (`ego-model`, `ego-store`, `EgoPane`). Comparte con las llamadas de
una clase las cajas, el panel lateral, Buscar y las formas de ir al código.
- **La columna la decide cómo se abrió:** quien llama, a la izquierda de la caja abierta; lo llamado, a la
  derecha. Una caja que ya estaba no se mueve de columna, y la caja abierta no se mueve en pantalla.
- **Deshacer es del conjunto de cajas**, no de la vista. Lo ya pedido se guarda, así que quitar, deshacer y
  rehacer solo vuelven a dibujar.

**Imagen de un grafo, S2-19** (`picture.ts`, en el worker). Se pinta el dibujo entero, no lo que se ve, como
caminos y textos, con los colores y letras de `tokens.json`; de ahí sale el SVG (texto escapado con la misma
plantilla que la exportación del rastreo, sin scripts ni referencias) o el PNG, a 2x y como mucho 16.000 px
de lado y 100 millones de píxeles. Primero se elige el fichero (`picture:choose`) y después llega la imagen
(`picture:save`): el proceso principal comprueba que es lo que dice su extensión y la escribe entera o no la
escribe, y la ventana nunca conoce la ruta.

**Vista de las llamadas, S2-18.** El mismo lienzo y las mismas formas que el rastreo (`calls-model`).
- **Las otras clases van plegadas:** una caja por clase, a la izquierda las que llaman y a la derecha las
  llamadas. E, un clic o Intro la despliegan en sus funciones, en el mismo sitio.
- **Las columnas son el camino más largo** desde las funciones que ninguna otra de la clase llama, sin las
  que cierran un ciclo. Las que no tienen llamadas van juntas debajo.
- **El motor responde una vez** (`calls:get`, `calls:cancel`): plegar y filtrar solo se vuelven a dibujar en
  el worker.
- **Un clic espera 250 ms** antes de ir al código, para que un doble clic abra el grafo de flujo sin pasar
  por él. Con el teclado no espera.

**Licencias y "About", S3-10.** `scripts/third-party-notices.mjs` deja en `build/licenses/`, junto a los
ficheros de texto, un `index.json` (`format: 1`): cada componente con su versión, su licencia y dónde está su
texto (fichero y desplazamientos en caracteres), sin duplicarlo. Las filas del motor salen de la tabla de
`engine/licenses/THIRD-PARTY-NOTICES.txt`; las del JRE y de Electron las añade el proceso principal al leer
sus carpetas. Dos cosas más van en el índice (#170): qué Temurin es el JRE y dónde está su código
(`JRE-SOURCE.txt`, fila `jre:source`) y lo que arranca el AppImage.
- **La comprobación de licencias (RNF-19)** es el mismo script: cada paquete npm del bundle tiene que estar en
  la lista permitida de `scripts/licences.mjs` (MIT, ISC, BSD, Apache-2.0, OFL-1.1…; en SPDX, `OR` pasa con un
  lado y `AND` con los dos), y cada biblioteca del motor tiene que traer su texto. Corre en `npm run dist`, así
  que lo exige el job obligatorio `package` de CI. Al final, `scripts/check-appimage.mjs` abre el AppImage y
  falla si lleva un fichero o un binario que los avisos no cubren (ADR-0003).
- **El renderer manda ids, nunca rutas** (`about:licences`, `about:licence`, `about:show-in-folder`): el proceso
  principal solo lee lo que ha listado, dentro de carpetas fijas (los enlaces se resuelven) y hasta 1 MB. El
  HTML de Chromium no se muestra: solo se abre su carpeta.

### Paleta de comandos (S2-06)

Es la barra de menús aplanada: no hay un segundo registro de acciones, ni IPC, ni motor. `menu/commands.ts`
tiene lo que comparten las dos: el estado de la pantalla aplicado a lo que tenía el foco (`stateFor`) y qué se
puede hacer ahora (`canRun`); `menu/palette-rows.ts` aplana `MENUS`, filtra y ordena (puro); y
`menu/CommandPalette.tsx` la dibuja. Al abrirse guarda el foco y lee el estado una vez. Al elegir, cierra,
devuelve el foco, espera dos frames y **vuelve a leer el estado** antes de ejecutar, como el menú: así Copiar
o Trace encuentran el cursor, los diálogos se abren (con la paleta delante no se abrirían) y lo que ya no se
puede hacer no se hace. Un comando nuevo en `MENUS` aparece solo.

### Ajustes (S3-07)

Un solo `userData/settings.json` (0600) para toda la app: son de este ordenador, no del proyecto.
`shared/settings.ts` dice qué hay, los valores por defecto y qué se acepta: un valor malo vuelve al suyo sin
arrastrar a los demás. `main/settings.ts` lo lee una vez, antes de arrancar el motor (64 KB como mucho y solo un
fichero normal; si algo falla, los valores por defecto), y lo escribe entero en cada cambio con `atomic-write`.
Si no se puede escribir, el cambio vale hasta cerrar Forja y el diálogo dice por qué.
- **Texto del código:** `ui/code-text.ts` cambia `--code-size` y `--code-line-height` en la raíz y avisa a los
  editores para que midan otra vez. `main.tsx` lo aplica antes de pintar.
- **Opciones de jadx:** `project/open` las lleva en `options` (protocolo 0.25); sin ellas, el motor usa las de siempre.
  El estado del proyecto abierto guarda las suyas: «Restart engine» manda esas y no las de ahora, porque el código en
  pantalla sigue ahí. También forman parte de `projectKeyOf`, así que con otras la ventana no reutiliza búsquedas ni
  grafos.
- **Desofuscación:** la de jadx con las longitudes de su línea de comandos (3 y 64), menos los paquetes
  (`Deobfuscation`): el árbol enseña los del APK. Los identificadores no cambian con ninguna opción, así que las notas y
  los nombres del usuario siguen en su sitio (`JadxOptionsContractTest`).
- **El `.jobf` de al lado del APK no se lee nunca.** jadx lo haría al desofuscar, y es tan poco de fiar como el APK.
- **Memoria del motor:** automática (la de RNF-07) o de 1 a 16 GB, hasta el 75 % de la RAM. Cambiarla no toca el
  motor que tiene un APK abierto: al abrir el siguiente, `ProjectController` para el motor si se arrancó con otra
  memoria, y «Restart engine» usa la nueva.
- **"Reopen now"** (`ProjectWork.reopen`): guarda, y abre otra vez el mismo APK con el trabajo tal como está. Si el APK
  ya no es el mismo, pregunta como al abrirlo.

## 3. Identificadores estables

Los `nodeId` se construyen con los **nombres originales (raw)** de jadx: clase
`Lcom/a/b;`, método `Lcom/a/b;->m(I)V`, campo `Lcom/a/b;->f:I`. Los recursos (S2-10) van con su
ruta en el APK: `res:` es el nodo que los agrupa, `res:res/values/` una carpeta (termina en `/`) y
`res:res/values/strings.xml` un fichero. Así sobreviven a los
renombres y a reinicios, y sirven también como claves en el fichero de proyecto (ADR-0004) y
en los hooks de Frida, que necesitan precisamente los nombres de runtime.

## 4. Hilos y rendimiento en el motor

- `JadxArgs.threadsCount` se fija al número de núcleos menos 1, y un **scheduler propio con
  prioridad**: lo que pide la UI para la pestaña visible pasa delante de búsquedas y
  precargas.
- El código decompilado se cachea en `ICodeCache` (memoria con LRU); en disco solo va el texto de la búsqueda.
- La cancelación se propaga por `$/cancelRequest` a tareas interrumpibles.
- Las decompilaciones de `class/code` tienen hilos propios, fuera del pool que atiende el árbol y
  el filtro: jadx no puede parar una clase a medias, y unas pocas lentas dejarían el árbol
  esperando (revisión de S1-10). La app cancela la petición anterior al abrir otra clase; si aún
  no había empezado, no llega a correr.
- **Cuánto lleva** (#263, protocolo 0.30). jadx no lo dice, así que el adaptador lo cuenta y sale como `percentage` en
  `$/progress`. Cada parte pesa lo que tarda, medido con APKs reales: es trabajo hecho, no una previsión del tiempo.
  - *Una clase* (`DecompileProgress`): jadx procesa antes las clases que usa. Se mira desde otro hilo cuáles están ya, por
    tamaño. De la propia clase se sabe la pasada, con marcas metidas entre las de jadx. Una pasada larga no se puede partir:
    la barra espera ahí y el tiempo sigue. Solo `class/code` con `progressToken` lo cuenta, desde los 150 ms.
  - *Abrir* (`LoadProgress`): se cuentan las clases leídas y las recorridas para saber quién usa qué, casi la mitad del
    tiempo. Esa pasada la recorre Forja llamando al método privado de jadx. Si una versión nueva lo cambia, la hace jadx y
    la barra salta; `ProgressContractTest` avisa.
- `System.out` se redirige a stderr al arrancar, para que **nada** contamine el canal stdio.

## 5. Estructura del monorepo

```
/engine                     Gradle (Kotlin DSL), JDK 25
  /protocol                 DTOs + versión del protocolo
  /jadx-adapter             único consumidor de jadx.*
  /server                   JSON-RPC (lsp4j.jsonrpc), main()
  /contract-tests           fixtures .smali propias → suite de contrato
/app                        Electron + electron-vite + React 19 + TS
  /src/main                 proceso main: ventanas, motor, cliente RPC
  /src/preload              API tipada vía contextBridge
  /src/renderer             UI, design system, vistas
  /src/shared/protocol.ts   tipos del protocolo (espejo de /engine/protocol)
/docs                       visión, requisitos, ADRs, design system, sprints
/.github                    plantillas de issue y PR, workflows
```

## 6. Calidad y CI (resumen)

| Job | Contenido |
|---|---|
| `engine` | `./gradlew build`: compila, Spotless, tests unitarios, ArchUnit (regla de que solo `jadx-adapter` importe `jadx.*`) y tests de contrato |
| `app` | `npm ci`, ESLint, `tsc --noEmit`, Vitest y build |
| `e2e` | Playwright para Electron en *headless* **y sin red** (`unshare -rn`): recorre los flujos principales con un APK propio, audita la accesibilidad con axe-core, falla si algo intenta conectarse y guarda capturas como artefactos |
| `package` | `npm run dist`: el inventario de licencias falla ante un paquete npm no permitido o un texto que falta, y `check-appimage.mjs`, ante algo en el AppImage que no esté en él. Comprueba que el código fuente del JRE se puede bajar |
| `release` (al etiquetar) | electron-builder → AppImage y, desde el S3, .deb (`dpkg-deb`), JRE con jlink y GitHub Release |

## 7. ADRs

| ADR | Decisión | Estado |
|---|---|---|
| [0001](adr/0001-puente-electron-jvm.md) | Puente Electron↔JVM: JSON-RPC 2.0 por **stdio** | **Aceptado** |
| [0002](adr/0002-stack-renderer.md) | Renderer: **React 19 + React Aria + CodeMirror 6** | **Aceptado** (PO) |
| [0003](adr/0003-empaquetado-jre.md) | JRE propio con **jlink** (Temurin 25) y caché AOT | **Aceptado** |
| [0004](adr/0004-formato-proyecto.md) | Fichero de proyecto **JSON propio y versionado** | **Aceptado** |
| [0005](adr/0005-aislamiento-jadx.md) | Capa anticorrupción frente a jadx y suite de contrato | **Aceptado** |
