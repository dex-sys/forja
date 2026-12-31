# ADR-0008 · Frida dentro de Forja: el Frida del usuario, en un proceso aparte

- **Estado:** **Decidido por el equipo** por encargo del PO (2026-12-24). Se implementa en el Sprint 6 y se
  confirma en su planning
- **Relacionado:** RF-58 a RF-61, RNF-13, RNF-16, RNF-18, R-11, R-16;
  [ADR-0009](0009-proyecto-con-scripts.md), [ADR-0010](0010-parche-e-instalacion.md)

## Contexto

El PO quiere gestionar scripts de Frida desde Forja, cargarlos en una app y ver y responder a lo que dicen.
Hoy Forja solo copia un hook al portapapeles (RF-44). Hay que decidir de dónde sale Frida, cómo se habla con
él, cómo se arranca en el móvil y cómo se sabe en qué estado está.

## Opciones para el motor

| Opción | A favor | En contra |
|---|---|---|
| A. `frida` para Node, dentro de Electron | Integración directa | Módulo nativo (R-11): si cae, cae la app. La versión la fija Forja, y puede no ser la del servidor del móvil |
| B. Lanzar `frida` y leer su consola | Nada que programar | Es una consola para personas: sin errores con su línea, y cambia con cada versión |
| **C. Un proceso puente con el Python en el que el usuario tiene Frida** | Su misma versión; nada nuevo que repartir; si cae, la app sigue | Sin Frida instalado, esta parte no funciona |
| D. Llevar Frida en el AppImage | Funciona sin instalar nada | 143 MB sin comprimir: pasaría de los 200 MB (RNF-13), y también fija la versión |
| E. Un cliente en JavaScript puro | Sin módulos nativos | No es oficial y no cubre todo |

## Decisión

### 1. El motor

**Opción C**, con **Frida 17 o posterior**.

- Forja trae un programa pequeño, `forja-frida.py`, y lo lanza con el Python que aparece en la primera línea
  del ejecutable `frida`. Hablan por entrada y salida estándar, un JSON por línea, como con el motor de jadx.
- Hay un solo proceso. Lo arranca el usuario al abrir el panel de Frida y termina con la app.
- Desde Frida 17, `Java` no viene incluido. El puente lo carga de `frida-tools`, solo si el script lo usa y
  sin mover los números de línea de los errores.
- Sin Frida instalado, el panel lo dice y enseña la orden para instalarlo. Forja no instala nada.

### 2. Los dispositivos

Solo móviles y emuladores que vea `adb`. **"Local System" no se ofrece nunca:** un script que viniera en un
proyecto ajeno se ejecutaría en el PC del analista.

### 3. Cómo se lanza el servidor

En este orden, el primero que valga:

1. **La app ya lleva el gadget** ([ADR-0010](0010-parche-e-instalacion.md)): no hace falta servidor ni root.
2. **Ya hay un `frida-server` en marcha:** se usa. Forja nunca para uno que no ha arrancado.
3. **Lo arranca Forja,** con el botón "Start frida-server" y solo en un móvil con root o en un emulador:
   - la primera vez hace falta el fichero: el usuario elige uno que tenga, o pulsa "Download"
     ([punto 6](#6-excepción-a-cero-red-rnf-16)). Se comprueba que es para la arquitectura del móvil;
   - se copia a `/data/local/tmp/`, si no está ya el mismo (SHA-256);
   - si `adb` ya entra como root, se lanza tal cual; si no, con `su`, que se llama `su -c` o `su 0` según el dispositivo (el del emulador solo admite `su 0`). Como `su` puede sacar un aviso en el
     móvil, solo se prueba al pulsar el botón. Forja no ejecuta `adb root`, que reinicia la conexión;
   - escucha solo en `127.0.0.1` del móvil, **nunca en `0.0.0.0`**;
   - vive lo que vive la conexión de `adb` que lo lanzó: se para con "Stop", al cerrar la pestaña, al salir y también si
     Forja muere de golpe ([S5-07](#lo-que-se-ha-probado-s5-07-2026-12-29-en-el-emulador)).

Sin root y sin gadget, depende de la app (comprobado en S5-01):

- **Si es `debuggable`, Frida entra sin servidor y sin parche,** por la depuración de Android. Solo necesita el fichero
  del gadget en el PC, que se consigue como el del parche ([ADR-0010](0010-parche-e-instalacion.md)).
- **Si no lo es,** el panel propone parchear el APK. Forja lo mira antes de conectar: con el gadget en el PC, Frida se
  queda esperando y no da ningún error.

### 4. El estado de Frida en el cliente

El panel lo muestra siempre, con lo que se puede hacer:

| Estado | Cómo se sabe | Qué ofrece |
|---|---|---|
| Falta Frida o `adb` en el PC | No está, o es anterior a la 17 | La orden de instalación, para copiar |
| Sin dispositivo | `adb` no ve ninguno | Conectar uno |
| Sin autorizar o desconectado | Lo dice `adb` | Aceptar la clave en el móvil |
| Servidor listo | Frida responde con `access: full` | Elegir una app |
| Servidor de otra versión | Frida rechaza la conexión, o cambia la versión mayor | Qué versión hace falta |
| Gadget listo | En la lista de apps hay un "Gadget" (`re.frida.Gadget`), con el PID de la app | Conectarse a `Gadget` |
| App depurable | Nada en marcha, y la app instalada es `debuggable` | Conectarse, si el fichero del gadget está en el PC; si no, elegirlo o descargarlo |
| App con gadget, cerrada | El APK instalado es el que parcheó Forja (SHA-256) | Abrirla |
| Nada en marcha | Frida responde con `access: jailed`: desde la 17 habla con `adb` sin servidor, y **no** da error | Arrancar el servidor o parchear. **Si hay root no se sabe hasta pulsar "Start frida-server"**; si no lo hay, se dice entonces |

Se comprueba al abrir el panel, cuando `adb track-devices` avisa de un cambio y con "Check again". No hay
consultas continuas en segundo plano. (Hasta S5-03 el aviso iba a ser el de Frida, que no ve los móviles sin autorizar.)

### 5. Seguridad

- **Ningún script se ejecuta solo.** Los de un proyecto que viene de fuera piden una revisión la primera vez,
  y cada vez que cambian. Lo aprobado se apunta en el perfil del usuario, no en el proyecto.
- **En la terminal solo se ejecuta lo que el usuario escribe** y confirma con Intro. Nunca lo que llega del móvil o del
  proyecto, tampoco el historial.
- **Lo que llega del móvil es hostil,** como el APK (RNF-18): se valida en el proceso principal, se pinta
  como texto y se limita (1 MB por mensaje y 100.000 líneas de consola).
- `adb` y el puente se lanzan con listas de argumentos, nunca a través de un intérprete de órdenes.
- **Una app no puede llenar la memoria del PC** (#240). El puente vigila la suya y, si pasa de 1 GB, deja la app y lo dice.
  Después Forja arranca otro puente: el de antes sigue recibiendo lo atrasado, y la siguiente app lo pagaría.
- **Límite aceptado: el proceso principal se fía de la ventana para saber qué ha pulsado el usuario** al conectarse a una app
  o escribir en la terminal. Si alguien llegara a controlar la ventana, que está aislada y no ejecuta nada del APK, podría
  hacer las dos cosas en el móvil. Lo que toca el PC o borra datos no depende de ella: los scripts del proyecto piden su
  aprobación en el proceso principal, y desinstalar una app lo pregunta un diálogo del sistema.

### 6. Excepción a «cero red» (RNF-16)

El PO la aceptó el 2026-12-24: *"El 0 red puede ser flexible en caso de no existir alternativa. Por ejemplo
el caso de objection el servidor de frida y de adb"*. La regla queda así desde el Sprint 6:

> Abrir y analizar un APK no toca la red, y Forja nunca abre un puerto. **Solo desde el panel de Frida, y con
> una acción del usuario,** Forja lanza `adb` y Frida, que usan el puerto local de `adb`
> (`127.0.0.1:5037`), y puede descargar `frida-server` o el gadget.

- **Descargar es el último recurso:** antes se usa lo que ya haya en el equipo o el fichero que elija el
  usuario.
- El botón dice qué se baja, cuánto ocupa y de dónde: solo de las versiones publicadas de Frida en GitHub, y
  la misma versión que hay en el PC.
- Se comprueba el SHA-256 que publica GitHub. Si no coincide, o no lo publica, el fichero se borra y se dice.
- No se envía nada del APK, del móvil ni del proyecto.
- La descarga la hace siempre Forja, no `objection`: así la excepción está en un solo sitio y se puede probar.

`adb` puede dejar su servidor en marcha. Forja no lo para, porque otros programas lo usan. Forja no conecta
móviles por Wi-Fi: si el usuario ya conectó uno, aparece en la lista.

## Lo que se ha probado (2026-12-24, equipo del PO)

Con Frida 17.31.1 y sobre un proceso del propio PC: cargar y quitar dos scripts, recibir mensajes, un error
con su línea y una llamada a una función del script. Arranca en 68 ms y ve los dispositivos en 32 ms. Las
únicas conexiones de red que intenta son a `127.0.0.1:5037` y `::1:5037`.

**No se ha podido probar nada en un móvil:** no había ninguno conectado. El servidor (arrancarlo, pararlo y
su root), el gadget y cómo se detecta cada estado se comprueban en S5-01, antes de programar el resto.

## Lo que se ha probado (S5-01, 2026-12-29, en un emulador)

Android 14 `x86_64`, Frida 17.31.1, `adb` sin ser root y una app de prueba propia.

| Prueba | Resultado |
|---|---|
| Arrancar `frida-server` con `su 0` y pararlo por su PID | Bien. Escucha solo en `127.0.0.1`, y no queda ningún proceso |
| Script que cambia un método, llamarle una función, quitarlo | Bien ([capturas](../sprints/screens/sprint-6/s5-01-script.png)). Conectarse tarda 0,24 s; al quitarlo, la app vuelve a lo suyo |
| Error en un script | Llega con su línea |
| Cerrar la app durante la sesión | Se avisa con `process-terminated` |
| Servidor 16.7.19 | `ProtocolError`: pide que coincida la versión mayor |
| App parcheada con `objection`, sin servidor | Bien ([captura](../sprints/screens/sprint-6/s5-01-gadget.png)). Con la configuración de serie del gadget, la app espera al abrirse hasta que alguien se conecta ([ADR-0010](0010-parche-e-instalacion.md)) |
| App `debuggable`, sin servidor ni parche | Bien, con el gadget en la caché de Frida del PC |
| App sin `debuggable`, sin servidor ni parche | Sin el gadget en el PC, un error claro; con él, más de 30 s sin respuesta |

**Sin probar:** un móvil de verdad, con y sin root; `adb` como root; `su -c`; y el estado "sin autorizar", que un emulador
no da.

## Lo que se ha probado (S5-02, 2026-12-29)

Con el puente que se reparte, Frida 17.31.1, sobre un proceso del PC y en el mismo emulador:

- **Un script en un bucle sin fin** deja colgado a quien quiera quitarlo, desconectarse o cargar otro, y una vez pedido no
  hay vuelta atrás. Por eso el puente pregunta antes si responde, y si no, lo interrumpe. La app sigue abierta.
- **Los errores de `Java` saltan dentro de su propio fichero.** La línea del usuario se saca de la pila.
- **Un mensaje con miles de niveles anidados** lo pierde el propio Frida antes de dárselo al puente: queda en el registro,
  pero no en la consola.
- **Arrancar una app parada, cargar un script y seguir** funciona: el script ve la primera actividad.

## Lo que se ha probado (S5-03, 2026-12-29, en el emulador)

- **Frida recuerda la primera respuesta de un dispositivo:** un servidor arrancado o parado después no se ve hasta
  preguntar con un gestor de dispositivos nuevo.
- **La versión del servidor** no sale por la conexión. `ps` da el nombre del programa sin su carpeta, y `--version` responde
  sin root.
- **`run-as` dice si la app es `debuggable`** sin leer nada más del móvil.
- **El fichero del gadget** se llama `gadget-android-arm64.so` también en un emulador `x86_64`: se mira por dentro para qué
  procesador es.

## Lo que se ha probado (S5-06, 2026-12-29, en el emulador)

Con Frida 17.31.1, con `frida-server` y sin él, sobre una app `debuggable`:

- **Varios scripts con `Java` se estorban.** Cada uno cambia Android por dentro encima del anterior. Tal como lo hace
  Frida, la app se cierra al abrirla con dos, al quitar uno que no sea el último, y al desconectarse. Forja lo evita:
  - Al abrir una app, un solo script de Forja espera a que estén sus clases, y avisa a los demás.
  - Ese script entra el primero y sale el último.
  - Para quitar o recargar uno, salen antes los que entraron después, y vuelven a entrar. **Empiezan de cero**, y la
    consola lo dice. El recargado queda el último: recargarlo otra vez no toca a los demás.
- **Sin servidor no se puede esperar al arranque.** Frida para la app como un depurador, y nada de Java responde hasta que
  sigue. Los scripts entran justo después, y la consola avisa de que pueden faltar los primeros pasos.
- **Sin servidor, Frida a veces no llega a abrir la app** (también sin Forja). A los 30 s se dice que se abra en el móvil y
  se conecte: eso ha ido bien siempre.
- **La salida se guarda en el proceso principal,** hasta 100.000 líneas, y la ventana la va pidiendo a trozos. Así una
  ráfaga no la para: con 6.000 mensajes a 1.000 por segundo no hubo ninguna tarea de más de 50 ms. Filtrar 100.000 líneas
  sí tarda unos 80 ms.
- **Cerrar la pestaña de Frida termina la sesión:** no queda nada en marcha que no se vea.

**Límites de Frida que siguen ahí:** dos scripts que cambian el mismo método no se suman, y quitar un script justo cuando
la app está dentro de un método que él cambia puede cerrarla.

**Sin probar:** un móvil de verdad. Que se suelte el cable solo se ha simulado.

## Lo que se ha probado (S5-10, 2026-12-29, en el emulador)

La terminal, con Frida 17.31.1 (con `frida-server` y sin él) y, sobre un proceso del PC, con la 17.0.0:

- **Cada script lleva una puerta de Forja** en su primera línea (`bridge/forja-talk.js`), sin mover sus errores de sitio ni
  salir en `rpc.exports`. Por ella se ejecuta lo escrito, con `Script.evaluate`: así un `let` sigue ahí en la línea siguiente.
- **"In no script"** es el script de Forja que ya entraba el primero. Recargar otro nunca lo reinicia, y por eso es donde
  empieza la terminal. Lo definido dentro de un script del usuario se pierde al recargarlo.
- **Un script que no usa `Java` lo recibe** la primera vez que se le pide desde la terminal, y desde entonces cuenta como el
  último de los que lo usan.
- **Los valores se leen en el móvil,** no en Forja: hasta 4 niveles, 100 elementos y 200.000 caracteres. Las propiedades que
  se calculan salen como `[Getter]`, sin ejecutarlas.
- **Tab solo sigue nombres** (`Process.enumerateM`), sin llamar a nada: detrás de `f().` no propone. Leer una propiedad que se
  calcula sí la ejecuta, como en la terminal de Frida.
- **Un bucle en la terminal** no deja entrar a ningún script: al cargar otro se corta, y se dice.
- **Abandonar una llamada** la suelta siempre. Si el script estaba en un bucle sin fin, además se interrumpe, y conserva lo
  que tenía. Con Frida 17.0.0 no se puede interrumpir.
- **Un script de `frida-compile`** no lleva la puerta: se llaman sus funciones y recibe mensajes, pero no se puede ejecutar
  JavaScript dentro de él.

## Lo que se ha probado (S5-07, 2026-12-29, en el emulador)

Arrancar y parar `frida-server` 17.31.1, con Android 14 `x86_64` y `su 0`:

- **Va atado a su conexión de `adb`,** en vez de guardar su PID: un proceso del móvil espera a que se cierre la entrada y
  entonces lo mata. Tras parar, cerrar la pestaña o matar Forja con `SIGKILL` no queda ningún proceso. Un PID guardado no
  serviría en el último caso, y podría ser ya de otro.
- **Parar con una sesión abierta** desconecta antes, y la app sigue abierta.
- **Se copia una vez,** con un nombre propio (`forja-frida-server-` y el principio de su SHA-256). Al cambiar de versión solo
  se borran los que tienen ese nombre. El fichero se comprueba otra vez antes de copiarlo: se va a ejecutar como root.
- **Con el puerto 27042 ocupado** lo dice, y no toca a quien lo ocupa.
- **La descarga** (45 MB) sale de `api.github.com` y de donde esta diga, con un `User-Agent` que no nombra a Forja. El
  `.xz` lo abre el Python de Frida, porque Node no sabe.
- **Las versiones antiguas no tienen SHA-256** en GitHub (la 17.0.0, por ejemplo). De esas no se descarga nada: hay que
  elegir un fichero.
- **No usa el proxy del sistema.** Detrás de uno hay que elegir un fichero.

**En un móvil sin root** (Samsung, Android 14) dice que no hay root y no copia nada.

**S5-07, con root (2026-12-29, emulador con Android 14, `x86_64`, Frida 17.31.1).** Con `adb` como root y con el `su -c` de
Magisk 31.1:

| Prueba | Resultado |
|---|---|
| Arrancar | El servidor corre como root y escucha solo en `127.0.0.1:27042` |
| "Stop", cerrar Forja y matarla de golpe | No queda ningún proceso ni el puerto abierto, en los seis casos |
| Con Magisk, abrir una app que no es `debuggable` | Se entra en ella, y la terminal responde |
| Magisk no da el permiso | Se dice que hay que permitirlo para "Shell" en la app que gestiona el root |

Falta un móvil de verdad: el aviso con el que Magisk pregunta en la pantalla no salió en el emulador, y el permiso se dio con su
propia herramienta. Tampoco se han probado otros gestores de root. El PO dio la historia por buena así el 2026-12-29.

## Al dejar una app (#232 y #234, 2026-12-30)

- **Una app recién abierta y aún parada se reanuda y se espera 0,3 s antes de salir de ella.** Si se sale a la vez que da sus
  primeros pasos, puede caer dentro del código de Frida: 3 de 200 veces con la CPU ocupada; con la espera, ninguna de 1.000.
  Reanudarla después de salir también falla, y una app que termina al instante se quedaba bloqueada más a menudo.
- **Sin servidor, Frida dice "la app terminó" también cuando se pierde el dispositivo.** Forja mira hasta 1 s si `adb` deja de
  verlo antes de decir el motivo. Comprobado en el emulador con `adb reconnect` y cerrando la app.
- **Límite conocido:** si alguien mata el puente con `SIGKILL` mientras un script está en un bucle sin fin, nadie lo
  interrumpe y la app sigue gastando CPU hasta que se cierre. Al cerrar Forja, o si es Forja la que muere, el puente sí lo
  interrumpe.

## Consecuencias

- (+) Ni un MB más en el AppImage, y siempre la versión de Frida que el usuario usa fuera de Forja.
- (+) Forja no redistribuye Frida, así que no añade licencias.
- (−) Depende de lo que haya instalado. Se mitiga con el estado del panel y con pruebas de contrato.
- (−) La CI no tiene un móvil. El puente se prueba contra un proceso normal; el resto, con un puente simulado
  y a mano en la review.
- **Un proceso dice llamarse como quiere.** Solo se le pide la versión a un programa de `/data/local/tmp`, donde ninguna app
  puede escribir: si no, una app podría hacer que Forja ejecutara lo suyo.
- **Los otros procesos de una app (#260).** Una sesión sigue siendo de un proceso, y ahora se elige cuál. Nadie puede abrir uno
  solo, así que Forja espera a que nazca: pide al servidor que pare lo que empieza en el dispositivo, deja seguir al momento
  todo lo demás y se queda con el que tiene ese nombre. Cancelar, salir o que Forja muera lo deja todo como estaba. Los nombres
  los da Android (`ps`): Frida llama a todos por el de la app y a veces da uno por otro.
- **Frida 17.0.0** funciona con el puente, con dos límites suyos: no interrumpe un script atascado ni da la columna de los
  errores.
