# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). El proyecto
sigue [SemVer](https://semver.org/lang/es/). Cada sprint cierra con una release etiquetada.

## [Sin publicar]

## [1.0.0-rc.2] - 2026-12-31

Segunda candidata a la 1.0.0, con lo que salió al usar la primera en un análisis de verdad. Lo que se guardó con las versiones
anteriores se abre en esta.

### Añadido
- **Un proyecto es ahora un solo fichero comprimido, `nombre.forja`** (#264), con los scripts dentro. Ya no hay ni `.forja.json` ni
  carpeta al lado. Los de antes se abren igual, y Forja pregunta si los convierte y qué hace con lo viejo. Los scripts se siguen
  editando en otro programa: el botón de la carpeta, sobre cada script, enseña dónde están
  ([ADR-0011](docs/adr/0011-proyecto-en-un-fichero.md)).
- **Frida entra también en los otros procesos de una app** (#260), donde un hook se quedaba callado sin decir por qué:
  - Con `frida-server` salen en la lista de apps. **Wait for it** espera a que el proceso nazca y entra antes de que haga
    nada, solo si es de la app; **Close and wait** cierra antes el que ya está en marcha.
  - Al parchear un APK, **Keep the app in one process** lo junta todo donde está el gadget. Sale solo si hace falta, y encendido.
  - El hook que genera Forja dice si su clase corre en otro proceso, y que no dirá nada hasta que la app llame al método.
- **Al parchear un APK se ve cuánto lleva** (#262): una barra que avanza con lo que ya está hecho, y el tiempo que ha pasado.
- **Al abrir un APK y al decompilar una clase lenta también** (#263): la barra cuenta las clases leídas, las que usa la clase y
  las pasadas de jadx. Es trabajo hecho, no una previsión del tiempo.

### Cambiado
- **El README empieza por lo que hace Forja,** con capturas. Los detalles de instalación pasan a la [guía](docs/guia.md#instalar).
- **La salida de una sesión de Frida se guarda donde digas** (#264), y no con el proyecto: puede llevar contraseñas. El
  fichero solo lo puede leer tu usuario.

### Corregido
- **Forja ya no toma otro proceso de una app por la app** (#260). Frida da a veces ese, y los hooks iban al que no era.

## [1.0.0-rc.1] - 2026-12-31

Versión candidata a la 1.0.0, para probarla en un análisis de verdad. No trae funciones nuevas: la guía y arreglos. Lo que se
guardó con las versiones anteriores se abre en esta.

### Añadido
- **[Guía](docs/guia.md)** (#243): instalar Forja, un primer análisis con un APK libre, Frida y los límites conocidos.

### Corregido
- **Cambiar a la pestaña de una clase muy larga ya no para la ventana cada vez** (#124), y el árbol responde antes al quitar el
  filtro (#241).
- **El primer rastreo de un dato en un APK muy grande ya no tarda segundos** (#114): en Element, de 4,4 s a 0,4 s. Y ninguna
  respuesta se alarga por un campo o una función que se usa en miles de sitios.
- **Deshacer o rehacer un renombrado que espera a una clase lenta se ve y se puede cancelar** (#210).
- **Volver a un marcador o una nota que no llegó a verse va a su línea,** aunque un renombrado la haya movido (#212).
- **Si Forja muere de golpe, su `adb` se cierra también** (#237).
- **La ventana sale también en Wayland sin tarjeta gráfica** (#242), como en muchas máquinas virtuales: antes Forja arrancaba y
  no se veía nada.

## [0.5.1] - 2026-12-30

Séptima versión: los arreglos de la auditoría de seguridad previa a la 1.0.0. Conviene actualizar, sobre todo si abres APK que
no son de fiar.

### Corregido
- **Un proyecto con pestañas de un tipo que esta versión no conoce se abre sin ellas** (#239), en vez de darse por dañado.
- **Una app que manda mensajes sin parar ya no llena la memoria del equipo** (#240): Forja la deja y dice por qué. Los mensajes
  que salen de la consola liberan su memoria, y la siguiente app no paga lo que dijo la anterior.
- **Los errores de una app en la consola se distinguen de lo que dice Forja** (#240), y un mensaje de varias líneas no puede
  hacerse pasar por otros.

### Seguridad
Resultado de la auditoría previa a la 1.0.0 (#240):
- **La ventana no puede usar la red de ninguna forma,** tampoco para resolver nombres, descargar o WebRTC.
- **No se parchea con un `apktool` con fallos conocidos:** hace falta la 2.9.2 o posterior, y no valen la 3.0.0 ni la 3.0.1.
- **El parche se para si el disco se queda sin sitio,** y no acepta herramientas ni nombres raros dentro del APK.
- **Desinstalar una app para poner la parcheada lo confirma un diálogo del sistema.**
- **La salida guardada de una sesión queda siempre fuera de git,** diga lo que diga el proyecto.
- **Abrir algo que no es un fichero normal** ya no deja Forja esperando.
- **Un APK preparado para ello ya no agota la memoria del motor ni lo deja sin responder.** Lo que un fichero dice de sí mismo se
  comprueba antes de creerlo: el código, los ZIP, los recursos y el Manifest. Lo que no se puede leer no impide ver el resto.
- **Si una parte del código no se puede leer, Forja lo avisa** y dice cuál: dañada, cifrada o hecha para esconder algo. El código
  de la propia app se lee antes que lo demás que lleve el APK.
- **Electron 45.8.3.**
- Cómo avisar de un fallo de seguridad, en [SECURITY.md](SECURITY.md).

## [0.5.0] - 2026-12-30

Sexta versión (Sprint 6): Frida, sin salir de Forja. Hace falta tener Frida instalado en el equipo, y `adb`.

### Añadido
- **Panel de Frida** (#149): el Frida de este equipo, los móviles y emuladores que ve `adb`, y qué falta para usarlo en cada
  uno. No se ejecuta nada de Frida ni de `adb` hasta abrirlo, ni después de cerrarlo.
- **El proyecto puede guardar scripts de Frida** (#150), como ficheros normales en una carpeta a su lado. "Save as" se los
  lleva, y al abrir se dice cuáles faltan. Un proyecto con scripts no lo abre un Forja anterior; los demás, como siempre.
- **Scripts de Frida** (#151), en la pestaña Frida: se crean, editan con colores de JavaScript, renombran, desactivan y
  borran, y borrar se deshace. "Add Frida hook to script…" sobre un método lo añade a uno nuevo o a uno que ya hay. Lo
  escrito se guarda solo. Si otro programa cambia un script se vuelve a leer, y si los dos lo cambiaron, Forja pregunta
  cuál se queda. Uno que no se ha escrito aquí pide que se lea antes.
- **Sesión en vivo con Frida** (#152): te conectas a una app abierta, o la abres desde Forja con los scripts puestos desde
  el arranque, y los cargas, recargas (Ctrl+Enter) y quitas sin cerrarla. La consola dice la hora, el script y el nivel,
  se filtra, se copia y se limpia, y un error lleva a su línea. Aguanta 1.000 mensajes por segundo; si se pierde alguno, lo
  dice. Si la app se cierra o el móvil se desconecta, dice por qué, y volver es un botón. La salida solo se guarda si lo
  pides, en la carpeta `sessions/` del proyecto.
- **Terminal de Frida** (#156), bajo la consola: se escribe cualquier JavaScript y responde la app, y lo que se define sigue
  ahí. Se elige en qué script se ejecuta, o en ninguno. Tab completa, Mayús+Intro añade una línea, las flechas traen lo
  anterior y Ctrl+C deja de esperar. También se llaman las funciones que exporta cada script y se le mandan mensajes. Solo
  se ejecuta lo que escribes y confirmas.
- **Forja arranca `frida-server`** (#153) en un emulador o en un móvil con root, y lo para con "Stop", al cerrar la pestaña o
  al salir; uno que no arrancó Forja no se toca. Usa el fichero que elijas o lo descarga de GitHub con un botón que dice qué,
  cuánto y de dónde, y comprueba su SHA-256. Escucha solo dentro del dispositivo. Si no puede, dice por qué: sin root, sin
  permiso, otro procesador, otra versión, el puerto ocupado o sin red. Forja solo sale a internet para esta descarga y la del
  gadget, y solo si lo pides.
- **Parchear el APK para usar Frida sin root** (#154), con el `objection` de tu equipo: "Patch the APK…", en el panel de
  Frida, mete el gadget en una copia y te dice antes qué falta y qué cambia. El original no se toca. Solo da por bueno el
  resultado si ve el gadget dentro y la firma es válida, aunque `objection` diga que ha ido bien. Puede hacer que la app
  espere a Forja al abrirse y que acepte tus certificados. Las apps repartidas en varios APK aún no se pueden parchear.
- **Instalar un APK con `adb`** (#155), el parcheado o cualquier otro, desde la pestaña Frida: enseña la app y el móvil, que
  siempre eliges tú, y al acabar la abre y se conecta. Si Android no la admite, dice por qué con palabras: otra firma, una
  versión anterior, sin espacio, bloqueada… Forja no desinstala nada sin preguntar, con el nombre de la app y del móvil, y
  avisando de que se borran sus datos.

## [0.4.1] - 2026-12-29

Quinta versión (Sprint 5): solo arreglos. Lo que ya hacía Forja lo hace mejor con ficheros dañados, nombres larguísimos,
clases enormes y con el teclado.

### Corregido
- Un APK o un proyecto dañados o hechos a propósito tienen menos por donde molestar (#190): un nombre enorme en la tabla
  de recursos ya no impide abrir el APK, un proyecto con millones de entradas se rechaza en vez de parar la ventana, lo
  que el motor escribe en la terminal va sin caracteres de control, y una pestaña de nombre imposible ya no evita que se
  guarden las demás.
- El proyecto guardado ya no se sustituye ni se queda antiguo sin que te enteres (#191). Si está en un disco sin montar,
  Forja lo dice y no guarda nada hasta que vuelva y pulses "Try again", o hasta que elijas "Save project as…"; antes
  empezaba otro vacío en su lugar. Volver a abrir el proyecto que ya tienes abierto conserva lo último que hiciste. Y
  cerrar un aviso ya no esconde los siguientes.
- Las clases, los métodos y los ficheros con nombres larguísimos se abren como los demás, con sus grafos, su rastreo y sus
  notas (#189). Antes salían en el árbol, pero no se podían abrir, y una nota en un método así se perdía sin avisar.
- Un rastreo o un grafo de llamadas ya no puede estropear el Java de un método que se esté decompilando a la vez (#192).
- "Find usages" encuentra los usos de un campo o método privado desde otra clase a través de una función del compilador,
  y da la misma lista antes y después de abrir esas clases (#193).
- "Find usages" ya no calla las clases que usan un símbolo sin que su Java lo muestre, como un `super()` que jadx omite:
  salen al final, en "Only in the smali", y llevan a su smali (#100).
- Los grafos y los rastreos ya no dibujan una función de `Object` que no existe cuando el código llama a través de una
  interfaz propia que amplía una de Android o de Java: sale la de verdad, y esa llamada aparece entre las suyas (#194).
- Abrir otro APK ya no se queda en "Reading the file" si una clase del anterior no termina de decompilarse, y Esc cancela
  un renombrado que está esperando a una clase así (#195).
- El grafo de flujo de un método con cientos de bloques dentro de un `try` se dibuja al momento, con las líneas a cada
  `catch` juntas; antes podía tardar minutos. Y cerrar la pestaña de un grafo detiene su dibujo, así que ya no hace
  esperar a los demás (#197).
- Después de renombrar, "Back" y las pestañas vuelven a la misma función, aunque el código se haya movido; antes volvían a
  la misma línea, que ya era otra cosa. Las líneas largas conservan el desplazamiento lateral, un nombre muy largo ya no
  ensancha la ventana, la caja de renombrar se cierra si otra clase ocupa su pestaña, y una nota o un marcador lento de
  encontrar ya no te saca de la clase que has abierto mientras tanto (#196).
- El foco del teclado ya no se pierde al abrir un APK, cerrar la última pestaña o un panel, parar una búsqueda de usos,
  reintentar en una tabla, cerrar un aviso o agotar Undo y Redo en un grafo. Y un lector de pantalla oye el principio y
  el final de una búsqueda en vez de cada clase, y que el filtro del árbol no encuentra nada (#198).
- En la paleta de comandos, RePág y AvPág avanzan una página en vez de saltar al principio o al final (#168).
- "Copy as Frida hook" ya no copia scripts que no cargan o que son de otro método (#199): funciona con los métodos que
  empiezan por `$` y con los nombres con espacios del smali, y sobre `new Foo(…)`, o en un constructor cuyos parámetros
  Frida no lee bien, dice por qué no se puede. El script escribe también
  el contenido de una lista, que salía como `[object Object]`. El grafo de llamadas tampoco abre ya el del método de alrededor sobre
  `new Foo(…)`.
- Forja se recupera de más cortes y no deja restos (#200): si se cierra el proceso de la ventana, ofrece recargarla con el
  proyecto como estaba; después de abrir otra vez el mismo APK, las tablas y la búsqueda ya no dicen que el motor está
  parado; las carpetas temporales de jadx se borran al terminar; y las opciones de Java que tengas en el sistema
  (`JAVA_TOOL_OPTIONS`, `_JAVA_OPTIONS`) ya no afectan al motor.
- "Go to class or symbol", la búsqueda de nombres, el árbol y los grafos escriben los tipos de las firmas con el nombre que
  tienen en el código, también después de renombrar una clase o con "Deobfuscate names"; antes salía el del APK (#185).
- Tres detalles (#201): un rastreo exportado como `login v1.2` se guarda con `.html`; buscar en una clase con más de 10.000
  coincidencias sigue desde el cursor, y F3 llega a todas; y una clase `package-info` se llama así en su pestaña, no
  `package`.
- "Save project as…" ya no escribe un proyecto que Forja después no abriría por ser demasiado grande: lo dice, y todo sigue
  en el fichero de antes.

## [0.4.0] - 2026-12-28

Cuarta versión (resto del Sprint 4): renombrar, importar de jadx-gui, los ajustes, el resumen del APK y la paleta de
comandos. Arregla además varios casos en que un APK dañado o hecho a propósito paraba o colgaba Forja: si usas la 0.3.0,
actualiza. Es una versión intermedia antes de la 1.0.0.

### Añadido
- **La primera búsqueda ya no empieza de cero** (S3-08): Forja guarda en tu equipo el código que ha buscado, y al volver
  a abrir un APK no lo decompila otra vez. Está en `~/.cache/forja` y solo lo puede leer tu usuario. En los Ajustes se
  ve cuánto ocupa, se borra y se apaga. Los nombres que pones tú no se guardan ahí.
- **Ajustes** (S3-07): Ctrl+coma, o File > "Settings…". Tamaño, interlineado y ligaduras del código; de jadx, desofuscar
  nombres, cuánto cuenta de su trabajo en el código y si enseña el que no pudo decompilar bien; y la memoria del motor.
  Lo de jadx y la memoria valen al abrir un APK: "Reopen now" vuelve a abrir el que tienes con tus notas, nombres y
  pestañas. Por defecto, todo sigue como estaba.
- **Importar de jadx-gui** (S3-13): File > "Import from jadx-gui…" trae los nombres y comentarios de un proyecto `.jadx`
  al APK abierto. Antes dice qué entra y qué no, con el motivo, y deja copiar la lista. Lo que ya habías escrito se queda
  como está.
- **Resumen del APK** (S2-14): View > "APK summary", o la paleta, abre una pestaña con el paquete, la versión, los SDK,
  si se puede depurar, copiar y usar HTTP sin cifrar, los permisos que pide y los componentes que otras apps pueden
  alcanzar, con el motivo y el permiso que exigen. Cada uno abre su clase.
- **Qué es un símbolo** (S2-13): con el ratón medio segundo sobre un nombre del código, o con I en el cursor, sale la
  firma de la clase, el método o el campo, en Java y en smali. Si tiene otro nombre en el APK, también lo dice. De un
  parámetro o una variable enseña la línea que lo declara. Esc cierra solo la ventanita.
- **React Native y Hermes** (S3-14, segunda parte): "Search the APK", con Resources marcado, encuentra las cadenas y los
  nombres de función de un bundle Hermes, y un resultado abre su tabla en esa fila. Los grafos de llamadas dicen qué
  método puede llamar JavaScript («JavaScript may call it») y cuál lo llama («It calls JavaScript»).
- **Paleta de comandos** (S2-06): Ctrl+Mayús+P, o View > "Command palette…", con o sin APK. Tiene todas las
  acciones de la barra de menús, con su menú y sus teclas; se busca por nombre, menú, teclas u otras palabras
  ("xref", "cfg", "hook") e Intro la ejecuta sobre lo que tenía el foco. Las que ahora no se pueden hacer
  salen al final, atenuadas y diciendo dónde.
- **Renombrar** (S3-01): N o F2 sobre una clase, un método, un campo, un parámetro o una variable del código (o
  F2 en el árbol, el clic derecho o Edit > "Rename…") le da otro nombre, y cambia a la vez en todo el código, el
  árbol, las pestañas, la búsqueda y los usos. Un método cambia con los que lo sobrescriben. Ctrl+Z y
  Ctrl+Mayús+Z lo deshacen y rehacen, y la caja puede devolver el nombre original. Se guarda con el proyecto.
  Smali, los hooks de Frida y los identificadores conservan los nombres del APK. Si un nombre no vale o ya está
  cogido, o el método viene de Android, se dice por qué. Los grafos ya abiertos cambian también, sin perder lo
  desplegado ni el zoom; una búsqueda o un rastreo dicen que sus nombres son de antes y ofrecen renovarlos (#163).

### Cambiado
- Forja usa menos memoria con un APK abierto: 300 MB menos en Element, un 19 %.
- Abrir un paquete de miles de clases, filtrar el árbol y quitar el filtro paran menos la ventana: las filas llegan por
  partes, de 150 en 150 (S3-08).

### Corregido
- Los paquetes cumplen con las licencias de lo que llevan dentro (#170): la AppImage ya no incluye seis bibliotecas que
  Forja no usaba ni mencionaba, el código fuente del Java incluido se publica con cada versión, y "About" dice cuál es.
- En el manifiesto, las clases internas y las renombradas también llevan a su código (#184).
- Si el motor se queda sin memoria al abrir un APK, Forja lo dice.
- Fin y los saltos a una fila lejana del árbol ya funcionan siempre: en algunos paquetes de unas 260 clases la tecla no
  hacía nada (#34).
- Un APK con recursos dañados o hechos a propósito ya no puede parar ni colgar el motor al filtrar el árbol, buscar
  o abrir el Manifest: lo que ocuparía demasiado se descarta y se dice.
- La ventana ya no se cuelga con el clic derecho, los atajos o la barra de menús en una clase `package-info` (#169).
- Todos los controles enseñan el anillo de foco al llegar con el tabulador: faltaba en algunos botones, en la lista
  vacía de recientes y en la hoja de atajos (#129).
- Un lector de pantalla puede saltar de la pestaña activa a su código (#89).
- Esc desde el código llega siempre a la clase en el árbol, aunque su paquete esté plegado (#69).
- Sin un idioma UTF-8 en el sistema, ya se abre un APK con acentos en la ruta (#130).
- Una clase que se vuelve a decompilar, tras una búsqueda global o al salir de la memoria, ya no cambia: su clase
  anónima sigue dentro y las líneas no se mueven (#165).
- Al cerrar la paleta u otro diálogo, el cursor del código ya no salta a veces a la primera línea.
- Una nota escrita y terminada con Intro muy deprisa, antes de que se abra su caja, ya no se queda sin guardar.

## [0.3.0] - 2026-12-24

Tercera versión (Sprint 3 y parte del 4): rastrear un dato por las funciones que recorre, ver el flujo y las
llamadas en grafos, y guardar el análisis con notas, marcadores y sesión. Es una versión intermedia antes de
la 1.0.0.

### Añadido
- **La sesión vuelve entera** (S3-03): al reabrir, el árbol tiene sus ramas abiertas, su selección (a la
  vista) y su filtro, y cada pestaña de código, además del cursor, la primera línea que se veía. Si una clase
  ya no está en el APK, su pestaña lo dice y ofrece cerrarla. Las pestañas de grafos todavía no se guardan.
- **Si el motor se cae, no se pierde nada** (S3-11): el código, las pestañas, el árbol, los grafos y las notas
  siguen en pantalla, y el código se puede leer, seleccionar y buscar. Un aviso ofrece "Restart engine", que
  vuelve a abrir el mismo APK sin cambiar de pantalla (con "Cancel") y pide otra vez lo que se quedó
  esperando. Si el APK ya no está o ha cambiado, se avisa como al abrir un proyecto. Si se cae tres veces
  seguidas, o sin memoria, se dice. Nunca se reinicia solo. Un motor sin memoria ahora termina
  (`-XX:+ExitOnOutOfMemoryError`, ADR-0003) en vez de quedarse a medias.
- **Marcadores** (S3-04): Ctrl+F11 sobre una línea (o un clic a la izquierda de su número, el clic derecho o el
  menú Edit) pone o quita un marcador, en Java y en smali. Alt+AvPág y Alt+RePág van al siguiente y al anterior,
  también de otra clase, y dicen "Bookmark 3 of 12". El panel de notas tiene ahora dos lados, Notes y
  Bookmarks (Ctrl+Mayús+B): Intro salta, F2 le pone nombre y Suprimir borra. Se guardan con el proyecto y
  comparten Ctrl+Z y Ctrl+Mayús+Z con las notas.
- **React Native y Hermes** (S3-14, primera parte): al abrir una app React Native se avisa de que su lógica
  está en el bundle y de qué tipo es, con «Open it». El bytecode Hermes (probado con las versiones 84, 94, 96
  y 98) se abre como dos tablas, cadenas y funciones (nombre, parámetros, tamaño y posición), con filtro y
  copia; el JavaScript sin compilar, como texto. La búsqueda global aún no mira dentro de Hermes.
- **Copiar como hook de Frida** (S3-06): Ctrl+Mayús+H sobre un método (o clic derecho, o el menú Edit) copia
  un script `Java.perform` que lo engancha con sus nombres originales y su sobrecarga exacta, también
  constructores, estáticos y clases internas, y registra los argumentos y lo que devuelve. No se ha probado
  todavía en un dispositivo. Úsalo solo en aplicaciones que tengas permiso para probar.
- Atajos: en el filtro, una letra suelta junto a Ctrl, Mayús o Alt es una tecla, no una palabra.
- **Tabla de strings** (S2-11): View > "Strings table" (Ctrl+Mayús+L), o "Show as a table" en un
  `strings.xml`, abre en una pestaña las cadenas, plurales y listas del APK, idioma a idioma. Se filtra por
  nombre y valor (también letras que imitan a las latinas), se copia un valor, un rango o todo, Intro lleva a
  su línea en el XML y Mayús+F12 busca quién la usa. El idioma que no es el de por defecto enseña también el
  valor original.
- **Notas en el código** (S3-05): `;` sobre una línea, como en IDA (o clic derecho, o el menú Edit), abre una
  caja ahí mismo; Intro guarda, Mayús+Intro hace otra línea y Esc cancela. La nota se ve al final de su línea,
  en Java y en smali, atada al símbolo y no al número de línea: sigue en su sitio al cerrar y abrir Forja y
  cuando jadx escribe el código de otra forma. El panel "Notes" (Ctrl+Mayús+N) las lista por clase, con
  filtro: Intro salta a la línea, F2 edita y Suprimir borra. Ctrl+Z y Ctrl+Mayús+Z deshacen y rehacen los
  cambios de notas. Se guardan con el proyecto.
- **"About Forja"** (S3-10): Help > "About Forja" dice las versiones (Forja, motor, jadx, Java, Electron,
  Chromium, Node.js y sistema), con "Copy details" para un informe de error, la atribución de jadx y la
  dirección del proyecto como texto. Su pestaña Licences enseña, sin red, la licencia de cada componente que
  se distribuye, con un filtro. La de Chromium no se muestra: se dice qué fichero es y se abre su carpeta. La
  compilación falla si un paquete npm trae una licencia no permitida o una biblioteca no trae su texto.
- **Paquete .deb** (S3-09): `sudo apt install ./forja_…_amd64.deb` instala Forja en `/opt/Forja` con su entrada
  de menú, su icono y la orden `forja`, y "Abrir con" la ofrece para los `.apk` sin hacerla predeterminada. En
  Ubuntu 23.10 y posteriores trae el perfil de AppArmor que necesita el *sandbox* de Chromium. Cada release lo
  comprobará en un Debian 13 sin Java y sin red, igual que el AppImage.
- **Proyecto** (S3-02): lo que se hace en un APK se guarda solo, y al volver a abrirlo vuelven sus pestañas,
  su orden, Java o smali, el cursor y la pestaña activa. File > "Save project as…" (Ctrl+S la primera vez) lo
  guarda en un `.forja.json` donde se quiera, con su [esquema](docs/forja-project.schema.json), y desde
  entonces se autoguarda ahí. Se abre como un APK (diálogo, arrastrar, línea de órdenes o recientes). Avisa si
  el APK ha cambiado o no está, rechaza sin tocarlo un proyecto dañado o más nuevo, pregunta si el fichero se
  cambió fuera de Forja y dice cuándo no ha podido guardar. Nada sale del equipo.
- **Rastreo de un dato** (S3-16): "Trace this value" (Ctrl+Mayús+T, clic derecho o el menú Go) sobre una
  variable, un parámetro, un campo o una llamada abre en una pestaña el grafo de las funciones por las que
  pasa, de dónde viene y a dónde va. Cada línea dice por qué: argumento, devuelto o campo. Lo que solo es
  posible va con trazo discontinuo y lo dice, y donde el análisis se corta también. Un clic o Intro lleva a
  la línea, y Atrás vuelve al grafo como estaba.
- **Filtros del rastreo** (S3-17): "Possible paths" y "Library functions" quitan del grafo lo que solo es
  posible y las funciones de librería, y el pie dice cuántas hay ocultas. El rastreo sigue también a los
  callbacks: lo que se le da a Android con un `OnClickListener` puede acabar en su `onClick`.
- **Grafos grandes** (S3-18): el rastreo se dibuja mientras avanza y se puede parar y continuar. Enseña 100
  funciones y dice cuántas quedan fuera: "Show 100 more" (Mayús+E) añade más, hasta 1.500, y "Follow it" (E)
  sigue solo por la función elegida. Un minimapa enseña qué parte se ve y la mueve, Ctrl+F busca una función
  o una clase del grafo, y Mayús+flechas lo desplazan.
- **Exportar un rastreo** (S3-19): Ctrl+E, el botón del grafo o File > "Export the trace…" lo guardan en un
  fichero HTML que se abre en cualquier navegador, sin red. Lleva el grafo tal como se ve, con zoom, y dos
  tablas con sus funciones y sus pasos. Dice de qué APK es (nombre y SHA-256) y si el rastreo está completo.
- **Grafo de flujo de un método** (S2-17): Espacio sobre un método, como en IDA (o clic derecho, o el menú Go),
  abre en una pestaña sus bloques, de arriba abajo, con las líneas en ángulo recto. "yes" y "no" van con color y
  etiqueta, los bucles resaltados y las excepciones discontinuas. Java o smali sin perder el bloque elegido, con
  zoom, minimapa y todo con el teclado: flechas entre bloques, e Intro, Espacio o un clic van a su línea.
- **Llamadas de una clase** (S2-18): Ctrl+Mayús+K sobre una clase (o clic derecho, o el menú Go) abre en una
  pestaña quién llama a quién: sus funciones, y una caja plegada por cada otra clase que las llama o a la que
  llaman, que se despliega con E o un clic. Un clic o Intro en una función lleva a su código; doble clic o
  Espacio, a su grafo de flujo. Los filtros quitan las demás clases y las de librería, Ctrl+F busca una
  función y el panel lateral lleva a la línea de cada llamada.
- **Grafo de llamadas de un método** (S2-19): Ctrl+Mayús+G sobre un método (o clic derecho, o el menú Go) lo
  abre solo, en medio. Cada caja dice cuántos la llaman y a cuántos llama, y se abre a mano por cada lado
  (sus botones, o las teclas [ y ]), también entre ficheros, de 25 en 25 y hasta 500; nada se abre solo. Supr
  quita una caja, Ctrl+Z y Ctrl+Mayús+Z deshacen y rehacen, e Intro o un clic llevan a su código.
- **Exportar un grafo como imagen** (S2-19): Ctrl+E, el botón del grafo o File > "Export the image…" guardan
  en PNG o SVG el grafo entero (llamadas de un método, de una clase o flujo), tal como está, con sus colores y
  sus letras. El SVG no lleva código ni pide nada a la red. Un grafo enorme sale a menor tamaño y lo dice.

### Corregido
- En "Go to class or symbol" se leen bien el paquete, las letras que coinciden y la ayuda de teclas: no llegaban
  al contraste mínimo (#90).
- Un fichero con una sola clase ya no dice "1 classes" (#123).
- El rastreo de un dato y los grafos de llamadas ya no se paran en una función a la que se llama desde una
  clase interna o una lambda: el compilador pone una función suya en medio (`access$…`) y se perdía (#131).
- "Find usages" ya no falla cuando el símbolo lo usa una lambda o una clase anónima. Pasaba con entre el 2 % y
  el 6 % de los símbolos de una app real. El uso sale en la clase donde está escrita (#160).
- Un menú de la barra abierto justo después de cerrar otro ya no se cierra solo.
- Al abrir el panel de notas y marcadores, el foco ya no salta a la primera fila si el usuario ya está en otra:
  un Intro muy rápido se perdía (#146). Y F10 justo después de cerrar la hoja de atajos se queda en el menú, que
  al salir devuelve el foco al código (#145).
- Un APK cuyo proyecto se guardó con una versión más nueva de Forja lo dice y no empieza otro en su lugar.
- La ventana ya no se detiene más de 50 ms durante una búsqueda global (#88): el motor cede la CPU a la
  ventana y sus respuestas llevan 1.000 sitios como mucho.

## [0.2.0] - 2026-12-23

Segunda versión (Sprint 2): seguir el rastro de cualquier símbolo con el teclado, con definición, usos,
búsqueda, smali y recursos.

### Añadido
- **Barra de menús** (S2-23): File, Edit, View, Go, Tabs y Help en la cabecera, con todas las acciones
  y su atajo; lo que no se puede usar sale desactivado. Se abre con el ratón, con Alt o con F10, y al
  cerrarla el cursor vuelve a su sitio. Son nuevos abrir un reciente desde el menú, salir con Ctrl+Q y
  la pantalla completa con F11.
- **Ir a definición** (S2-02): Ctrl+clic o F12 sobre una clase, un método, un campo o una variable
  local lleva a su declaración, en la clase que la declara y con la línea centrada. Ctrl subraya los
  símbolos que llevan a algún sitio. Si jadx no escribe el miembro, se abre su clase con una nota.
- **Menú contextual del código** (decisión del PO): con clic derecho, Mayús+F10 o la tecla de menú.
  Muestra siempre sus acciones con su atajo y desactiva las que no se pueden usar ahí: "Go to
  definition", "Find usages" y "Copy".
- **Buscar usos** (S2-04): Mayús+F12 abre bajo el código un panel con los usos de una clase, un
  método, un campo o una variable local, agrupados por clase y con su línea. Se llena mientras
  busca, se puede parar y se recorre con el teclado. Para las constantes, que jadx escribe por
  nombre sin apuntar dónde, avisa y ofrece buscar en todas las clases.
- Motor: `node/usages` y `node/usagesIn`; el protocolo pasa a la versión 0.4.
- **Atrás y adelante** (S2-03): Alt+←/→, los botones 4 y 5 del ratón o las flechas junto a la
  ruta de la clase recorren los saltos: abrir una clase, ir a definición, abrir un uso. Al volver,
  el cursor y el desplazamiento quedan como estaban. El árbol sigue la navegación: marca y
  despliega la clase en la que se está, sin quitar el foco al código (decisiones del PO).
- **Ir a clase o símbolo** (S2-05): Ctrl+N o Ctrl+P abre una caja sobre el código que busca
  clases, métodos y campos por partes de su nombre (`BAct` → `BarcodeActivity`), también por su
  nombre en el APK si jadx lo renombró. Primero salen las clases. Intro lleva a la declaración y el
  salto entra en el historial.
- **Pestañas** (S2-01): cada clase abierta tiene una pestaña sobre el código. Un clic en el árbol, ir
  a definición, un uso o Ctrl+N la abren en la pestaña de previsualización (en cursiva), que se
  reutiliza; el doble clic la deja fija. Ctrl+W cierra, Ctrl+Tab y Ctrl+PgUp/PgDn recorren la barra,
  y se reordenan arrastrando o con Ctrl+Mayús+PgUp/PgDn. Cada pestaña recuerda dónde se dejó.
- Motor: `symbols/search`, con un índice de los nombres que se construye al abrir el APK; el
  protocolo pasa a la versión 0.5. Con Element (31 420 clases, 579 378 nombres) cada búsqueda tarda
  entre 5 y 38 ms.
- **Miembros en el árbol** (S2-20): al desplegar una clase salen, sin decompilarla, sus clases
  internas, sus campos y sus métodos, cada grupo en el orden del código. Los métodos llevan los
  tipos de sus parámetros y, atenuado, su tipo de retorno (`onCreate(Bundle) void`); los campos,
  su tipo. También salen los que generó el compilador, marcados con «synthetic». Se abren como
  las clases: un clic previsualiza con el cursor en la declaración, Intro lleva el foco al código y
  el doble clic fija la pestaña.
- Motor: `tree/children` de una clase devuelve sus miembros, con `params`, `type` y `synthetic`;
  el protocolo pasa a la versión 0.6.
- **Vista smali** (S2-09): un selector «Java | Smali» sobre el código, o Ctrl+Mayús+S, alterna la
  clase entre el Java de jadx y su smali. Al alternar se va a la declaración del método, campo o
  clase en el que estaba el cursor, en la otra vista; si jadx no escribe ese miembro en el Java, a
  su clase con una nota. El smali tiene gramática y colores propios, y en él funcionan ir a
  definición, buscar usos y el menú contextual. Cada pestaña recuerda su vista, que también vuelve
  con Atrás y Adelante; una clase que se abre de nuevo sale en Java (decisiones del PO).
- Motor: `class/smali`, con las declaraciones y las clases y miembros del APK que nombra el smali;
  el protocolo pasa a la versión 0.7.
- **Buscar en la clase** (S2-08): Ctrl+F abre una barra propia sobre el código, con el texto
  seleccionado si lo hay. Cuenta las coincidencias («3 of 17») y las marca en el código y junto a
  la barra de desplazamiento. Intro y F3 van a la siguiente, y Mayús+Intro y Mayús+F3 a la
  anterior; las dos dan la vuelta en los extremos. Alt+C, Alt+W y Alt+R activan mayúsculas,
  palabra completa y regex. La barra sigue abierta con su texto al cambiar de clase, de pestaña o
  de vista (decisiones del PO), y Esc la cierra.
- **Recursos** (S2-10): el árbol termina en «Resources», con los ficheros del APK en sus carpetas y
  el AndroidManifest.xml primero.
  - **Texto:** el Manifest, los layouts, los `res/values*/*.xml` que jadx saca de `resources.arsc`
    y los JSON se abren en el editor, resaltados.
  - **El Manifest lleva a sus clases:** desde una activity, un service, un receiver, un provider o
    la Application se puede ir a definición (Ctrl+clic, F12), buscar usos (Mayús+F12) o usar el
    menú contextual. Ctrl+F busca en el fichero.
  - **Imágenes:** se ven sobre un damero; las pequeñas, ampliadas sin difuminar.
  - **El resto** (dex, `.so`, fuentes…) y lo que pasa de 8 MB de texto o 16 MB de imagen muestra
    una ficha con tipo, tamaño y ruta.
  - Los nombres son los que jadx recupera de la tabla, no los que deja R8 (`res/-1.xml`).
  - El filtro del árbol también encuentra ficheros, por nombre o, con `/`, por ruta.
- Motor: `resource/content`, y `tree/children` y `tree/filter` con los recursos; el protocolo pasa
  a la versión 0.8.
- **Búsqueda global** (S2-07): Ctrl+Mayús+F abre la pestaña «Search», la primera de la barra, que
  busca en los nombres de clases, métodos y campos, en el código y en los recursos.
  - Se lanza con Intro. Tiene mayúsculas, palabra completa y regex, y se puede apagar cada ámbito.
  - Los resultados llegan mientras busca, con su progreso; Stop la para y deja lo encontrado. Las
    clases del paquete de la app van primero. Se detiene al llegar a 10 000 resultados.
  - La primera búsqueda en el código decompila el APK entero y guarda el texto comprimido en
    memoria; las siguientes no tienen que esperar. Nada se escribe en disco.
  - Abrir un resultado lleva a su línea; al volver a la pestaña, todo sigue como estaba.
- Motor: `search/names` y `search/text`; el protocolo pasa a la versión 0.9.
- **Nombres con caracteres no ASCII** (S2-21): `MainАctivity`, con la `А` cirílica, se ve igual que
  `MainActivity`. Ahora esa letra lleva un subrayado ondulado en el árbol, las pestañas, la ruta, el
  código y los resultados, y el árbol y las pestañas añaden un indicador «U+».
  - Al pasar el ratón o con el foco se dice qué carácter es: U+0410 CYRILLIC CAPITAL LETTER A.
  - El filtro del árbol y Ctrl+N encuentran también las letras cirílicas, griegas y de ancho completo
    que imitan a las latinas. La búsqueda global sigue siendo literal.
- Motor: `text/characters`; el protocolo pasa a la versión 0.10.
- **Hoja de atajos** (S2-12): F1, Ctrl+/ o el botón de la barra de estado abren una ventana con todos los
  atajos por grupos y un buscador, por acción o por tecla. Al cerrarla, el foco vuelve a donde estaba.
- **Atajos nuevos** (S2-12): F6 y Mayús+F6 pasan de una zona a otra; Ctrl+Mayús+Intro deja fija la
  pestaña de previsualización; Ctrl+Mayús+W cierra las demás; Mayús+Esc cierra el panel de usos.
- **Pruebas de punta a punta sin red** en cada PR (S1-11): 18 pruebas con Playwright recorren los flujos
  de los Sprints 1 y 2 en un entorno sin red, y fallan si algo intenta conectarse. Incluyen una
  auditoría de accesibilidad con axe-core.

### Corregido
- Recorrer muchas clases («Search all classes» de los usos, y ahora la búsqueda global) ya no llena
  la memoria: jadx conservaba procesadas las dependencias de cada clase decompilada, y ahora se
  descargan cada 1000 clases (S2-07).
- «Go to line» (Ctrl+Alt+G) devuelve el cursor al código al cerrarse, y usa el estilo de la app (S2-12).
- El README pedía `./gradlew build` para desarrollar, pero la app en desarrollo busca los jars de
  `installDist`.
- La comprobación sin red y del *sandbox* corre en **todos los PR**, como checks obligatorios de
  `main` (#73, acción de la retro del Sprint 1).
- El README dice qué versión de `gh` hace falta para comprobar la atestación: la de Debian 13 no la
  trae (#71).
- «Find usages» de un método incluye las llamadas hechas a través de la interfaz que implementa o de la
  clase padre. `super.metodo()` no cuenta, porque nunca ejecuta el que lo sobrescribe (#99).
- La selección de texto se ve también en la línea del cursor, que la tapaba, y con un azul más claro de
  distinguir (#93).

### Cambiado
- Los nombres con letras de otros alfabetos salen como en el APK. Antes jadx los renombraba
  (`MainАctivity` → `Mainctivity`). Los que llevan caracteres invisibles o de derecha a izquierda se
  siguen renombrando, porque ocultan o reordenan el código (S2-21).
- El árbol usa DejaVu Sans Mono, una fuente mono más estándar; el código sigue en JetBrains Mono (S2-22).
- Con una ventana o un menú abiertos, ningún atajo actúa sobre lo que hay detrás (S2-12).
- El filtro del árbol dice «Filter classes and files» y cuenta «N matches», porque también
  encuentra ficheros (S2-10).
- Ctrl+F ya no abre el panel de búsqueda de CodeMirror, sino la barra de S2-08. La barra de
  desplazamiento del editor tiene ahora el mismo estilo que las del resto de la app.
- Las clases internas del árbol salen en el orden del código, como los miembros, y no por nombre
  (S2-20).

## [0.1.0] - 2026-12-17

Primera versión (Sprint 1): abre un APK, muestra su árbol de clases y el código Java, sin red.

### Añadido
- Pipeline de release (S1-12): al etiquetar `v*`, un **AppImage x86_64** con el motor y su propio
  JRE (`jlink`, 58 MB), publicado en GitHub Releases con notas generadas, `SHA256SUMS` y una
  atestación de procedencia (`gh attestation verify`).
  - **Comprobado antes de publicar:** el AppImage abre un APK en un Debian 13 limpio, sin Java
    y sin red (`unshare -rn`), y la publicación se cancela si algo intenta conectarse (RNF-16).
  - **Licencias en el paquete:** las de Forja y jadx (su NOTICE incluido) y las de cada
    biblioteca que se distribuye, generadas a partir de lo que de verdad se empaqueta.
  - **Endurecimiento:** *fuses* de Electron (sin `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS` ni
    `--inspect`; la app solo se carga desde su asar). La app empaquetada usa siempre su JRE,
    nunca el Java del sistema.
- Al abrir una clase, **el foco pasa al código**, y **Esc vuelve al árbol** (S1-14, decisión del
  PO). Si la clase tarda, el foco espera en el área del código, con su anillo; si mientras tanto
  la persona lo lleva a otro sitio, se queda allí. Si falla, el foco va a "Try again".
- Design system v1.2 (S1-13), por petición del PO: **JetBrains Mono** en todo lo que viene del
  APK (código, árbol, migas y glifos de tipo), en lugar de Iosevka. El código sigue en 14/22 y
  la barra lateral empieza en 320 px, para que los nombres del árbol quepan como antes.
- Vista de código Java (S1-10):
  - **Editor de solo lectura** con el tema de Forja: JetBrains Mono, números de línea, guías de
    sangría y línea activa.
  - **Colores semánticos:** clases, métodos, campos, constantes (también los valores de un
    `enum`) y variables salen de las anotaciones de jadx, con las declaraciones en negrita, y la
    gramática de Java colorea el resto. Los avisos de jadx van en paja y cursiva.
  - **Abrir desde el árbol:** una clase interna abre su clase
    de primer nivel en su declaración. Las migas muestran dónde se está.
  - **Carga:** si tarda más de 150 ms, "Decompiling…" sustituye al código anterior. Desde la
    caché, con Element, el p95 es de 53 ms.
  - **Copiar, y buscar con Ctrl+F** en el estilo de la app.
  - **Motor:** las constantes son un tipo propio de anotación y el protocolo pasa a la versión
    0.3. Los valores de un `enum` se anotan como declaraciones, aunque jadx no las marca.
- Árbol de paquetes y clases (S1-09):
  - **Árbol virtualizado:** carga un nivel cada vez; los paquetes plegados muestran cuántas
    clases tienen, y las clases internas cuelgan de su clase.
  - **Teclado del patrón WAI-ARIA *tree*:** ↑↓, ← y →, Inicio y Fin, búsqueda por las primeras
    letras, e Intro o doble clic para abrir una clase.
  - **Filtro** (tecla `/`, también desde el código): busca en todo el APK y marca la parte del
    nombre que coincide; con un punto busca también en el paquete. Esc vuelve al árbol completo,
    abierto hasta la clase elegida.
  - **Motor:** `tree/filter`, y el número de clases de cada paquete en `tree/children`. El
    protocolo pasa a la versión 0.2.
  - **Fluido con APKs enormes:** con Element entero desplegado (55 767 filas), el desplazamiento
    va a 60 fps.
- Ventana de la app (S1-07): barra lateral, separador redimensionable con ratón y teclado,
  zona principal y barra de estado; el ancho de la barra lateral se recuerda entre sesiones.
- Zoom de la interfaz del 80 % al 200 % con Ctrl+= / Ctrl+- / Ctrl+0 y Ctrl+rueda (RNF-12).
- Abrir ficheros (S1-08):
  - **Cómo:** Ctrl+O, arrastrar a la ventana o `forja app.apk`, con una sola instancia.
  - **Pantalla de carga:** fases y tiempo transcurrido; se cancela con el botón o con Esc.
  - **Bienvenida:** los 10 ficheros recientes, guardados en local.
  - **Proyecto abierto:** la cabecera con el fichero, los paquetes de primer nivel y la versión
    de jadx en la barra de estado.
  - **Ficheros que no se pueden abrir:** se rechazan antes de llegar al motor, sin cerrar el
    proyecto abierto.
- Design system v1.1 en código (S1-06): los tokens salen de `tokens.json` al compilar y el
  build falla si algún contraste no llega a AA (83 de 83 pares cumplen); IBM Plex Sans y
  una monoespaciada empaquetadas (JetBrains Mono desde S1-13), con ligaduras de código que se pueden activar o desactivar; componentes
  base sobre React Aria (botón, botón de icono, campo, pestañas, separador de paneles con
  teclado, fila de árbol con glifos de tipo, barra de estado, *tooltip* y *scrollbars*), y página
  de especímenes solo para desarrollo (`npm run specimen`) con todos los estados.

- El motor abre APKs y sirve árbol y código (S1-05): `project/open` con progreso por fases y
  errores legibles, `tree/children` (paquetes compactados, clases internas anidadas, paquete por
  defecto agrupado) y `class/code` con anotaciones semánticas, decompilación perezosa y caché
  LRU. Nuevos módulos `jadx-adapter` (único que ve jadx) y `contract-tests` (fixtures smali
  propias). Abrir cuesta lo mismo que el `load()` de jadx: 2,8 s Binary Eye y 23,9 s Element.
- Inception del Sprint 1 aprobada: visión, requisitos, ADR-0001 a ADR-0005, backlog, plan
  de sprints y design system v1.0.
- Gobierno del repositorio: plantillas de issue (historia, bug, spike) y de PR con la
  Definition of Done, guía de contribución y registro del Sprint 1.
- Motor con ciclo de vida completo (S1-04): `initialize` con negociación de la versión del
  protocolo, `shutdown`/`exit`, cancelación (`$/cancelRequest`) y progreso (`$/progress`);
  stdout reservado al canal JSON-RPC.
- La app arranca el motor, detecta si se cae y ofrece "Restart engine"; al salir lo apaga de
  forma ordenada. Barra de estado con el estado del motor.
- CI en cada PR y push a `main` (S1-02): job `engine` (Gradle 9.9 con wrapper verificado,
  Spotless, JUnit) y job `app` (ESLint, TypeScript, Vitest y build de electron-vite).
- Esqueleto del motor (`protocol`, `server`) y de la app (Electron 45, React 19, TypeScript 6),
  con la versión del protocolo compartida y probada en los dos lados.
- Spike S1-03: prototipo desechable del puente Electron↔JVM por stdio y su informe de
  mediciones (arranque, latencia, payloads, carga y decompilación con 3 APKs reales).

### Corregido
- El botón primario en *hover* no cumplía AA (3,48:1): ahora usa dos tonos de brasa nuevos
  (4,56:1 en *hover* y 6,21:1 pulsado).

### Seguridad
- **Solo con el *sandbox* de Chromium** (S1-12, RNF-17). Donde el sistema restringe los *user
  namespaces* (Ubuntu 24.04), el AppImage añadía `--no-sandbox` por su cuenta, y su entrada
  `.desktop` lo llevaba siempre. Ahora la entrada no lo lleva, y Forja se niega a arrancar
  con `--no-sandbox` y explica cómo arreglarlo. La comprobación de release verifica que cada
  *renderer* corre en su propio *user namespace*.
- **Ninguna conexión al arrancar con un perfil nuevo** (S1-12, RNF-16). Al crear la sesión,
  el corrector ortográfico de Electron descargaba de los servidores de Google
  (`redirector.gvt1.com`) el diccionario del idioma del sistema, antes de que la app lo
  desactivara. Lo detectó la comprobación sin red de la release, que vigila la red desde el
  arranque hasta 30 s después de abrir una clase. Ahora la sesión no tiene
  idiomas de corrector, y la dirección de descarga usa un esquema que no sale de la app.
- Proceso de renderizado endurecido (S1-07):
  - **Servido desde `forja://app/`**, no desde `file://`, con la CSP como cabecera y sin
    acceso a nada fuera del build.
  - **Permisos y red:** todos los permisos denegados y ninguna petición de red desde la
    sesión.
  - **Ventana:** sin ventanas nuevas, sin navegación fuera de la app, sin `<webview>` y sin
    menú nativo.
  - **IPC:** solo responde al documento de la app y valida los argumentos.
