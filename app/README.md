# app

Aplicación Electron de Forja: React 19, React Aria y CodeMirror 6 (ADR-0002), con los
tokens del design system.

Ahora abre ficheros (S1-08) en la ventana endurecida (S1-07), con el design system en código
(S1-06): bienvenida con recientes y pantalla de carga; con el proyecto abierto, el árbol de
clases con su filtro (S1-09) y el código Java de la clase elegida (S1-10).

```sh
npm ci && npm run dev     # desarrollo
npm run specimen          # página de especímenes del design system (solo desarrollo)
npm run tokens:docs       # regenera docs/design-system/tokens.css para las maquetas
npm run lint && npm run typecheck && npm test && npm run build
```

- `src/renderer/src/ui/`: componentes base sobre React Aria (botones, campo, pestañas,
  separador de paneles, fila de árbol, barra de estado, *tooltip*) y las fuentes empaquetadas.
- Los tokens salen de `docs/design-system/tokens.json` al compilar, y el build falla si un
  contraste no llega a AA. Ver [el design system](../docs/design-system/README.md#11-en-la-app-s1-06).

## Pruebas de punta a punta (S1-11)

Playwright maneja la app construida, en *headless*, con el motor instalado y el APK de fixtures.
No descarga ningún navegador.

```sh
(cd ../engine && ./gradlew :server:installDist :contract-tests:fixtureApk)
npm run build
npm run e2e            # la suite
npm run e2e:offline    # la suite sin red: falla si algo intenta conectarse (util-linux, iproute2, nft)
FORJA_E2E_CONTROL=1 npm run e2e:offline -- controls   # control: esta pasada tiene que fallar
```

- `fixtureApk` construye también los APK del rastreo, los grafos y la tabla de strings (`forja-strings.apk`).
- Las capturas quedan en `e2e/out/screens/`, el informe en `e2e/out/report/`.
- Cada arranque usa un `HOME` nuevo. La caché (`e2e/out/cache`) se comparte, porque sin ella
  fontconfig indexa las fuentes en cada arranque.
- Las violaciones de axe conocidas van en `e2e/axe-allowed.json`, cada una con su issue. Falla una
  nueva y también una que ya no ocurre.

## Medidas de rendimiento (#34)

No son pruebas: no van con `npm run e2e` ni en CI. Miden la app construida, sin ventanas, sobre los
APK públicos del corpus (tras `installDist` y `npm run build`):

```sh
FORJA_BENCH_DIR=<carpeta de los APK> npm run bench              # o: npm run bench -- -g newpipe
```

- El resultado queda en `e2e/out/bench/`, un JSON por APK y pasada.
- El APK se copia al directorio temporal: si `/tmp` está en memoria, pon `TMPDIR` en disco (ruta
  corta). Element necesita 5 GB libres; si no los hay, se salta.

## Las capturas de la guía (S7-05)

`e2e/guide/` hace los pasos de [`docs/guia.md`](../docs/guia.md) y saca sus capturas en `docs/img/`. Si un paso deja de funcionar,
falla. Conviene pasarla antes de cada versión, con el APK que la guía enlaza:

```sh
FORJA_GUIDE_APK=<binaryeye_184.apk> npm run guide
```

## El puente con Frida (S5-02)

`bridge/forja-frida.py` corre con el Python en el que el usuario tiene Frida
([ADR-0008](../docs/adr/0008-frida-en-forja.md)); `src/main/frida/` lo busca, lo lanza y habla con él: un JSON por línea.

- **Solo lo arranca el panel de Frida** (S5-03). Con el panel cerrado no hay ningún proceso.
- **Qué Python:** el de la primera línea del `frida` del `PATH` o de `~/.local/bin`. `FORJA_FRIDA_PYTHON` dice otro.
- **Nunca ofrece este PC.** Solo las pruebas, con un envoltorio que no se reparte (`__fixtures__/local-bridge.py`).
- **`Java`** se añade en la primera línea del script, y solo si lo usa: así los errores conservan su línea. A los de esa
  línea se les corrige la columna.
- **Límites:** 1 MB de texto y 64 KB de binario por mensaje; lo que llega más rápido de lo que Forja lee se descarta, y se
  dice cuánto.
- **Un script atascado en un bucle** no deja quitarlo ni cargar otro. Antes de tocarlo se le pregunta algo que Frida
  contesta siempre; si no responde en 1 s, se interrumpe. Al recargar
  se avisa con el evento `interrupted`: quizá solo estaba ocupado. Frida 17.0.0 no sabe interrumpir: con ella hay que
  cerrar la app.
- **Pruebas de contrato** (`frida-contract.test.ts`): con un Frida de verdad y un proceso normal. Sin Frida se saltan; en
  CI es obligatorio (`FORJA_FRIDA_REQUIRED=1`, versión fijada en `bridge/requirements-test.txt`), y se repiten con la primera
  que Forja admite, la 17.0.0 (`FORJA_FRIDA_OLDEST=1`).

## El panel de Frida (S5-03)

View → Frida, o la paleta. Dice qué hay y qué falta, con una acción en cada estado.

- **`main/frida/frida-panel.ts`** junta lo que dicen `adb` y el puente; `renderer/src/frida/frida-view.ts` decide qué se
  enseña. Cerrar la pestaña, el proyecto o la app lo para todo menos el servidor de `adb`, que usan otros programas.
- **No hay consultas continuas:** `adb track-devices` avisa de cada cambio, también de un móvil sin autorizar, que Frida no
  ve. Lo que nadie avisa, como arrancar `frida-server` a mano, se ve con "Check again".
- **Frida recuerda cómo contestó un dispositivo la primera vez.** Por eso el puente pregunta cada vez con un gestor nuevo.
- **La versión de Frida del móvil** no la dice Frida: se busca su programa (`*frida-server*`) y se le pregunta. Con otro
  nombre, "Not known".
- **Lo que va en una orden de `adb`** (el paquete del APK, el nombre del programa) se comprueba antes: viene de fuera.
- **Pruebas:** `e2e/devices.spec.ts`, con un `adb` y un Frida simulados (`e2e/fixtures/phone/`).

## Vista de código (S1-10)

- **Editor:** CodeMirror 6 de solo lectura (`code/`), con el tema sacado de los tokens:
  - JetBrains Mono a 14/22 px, números de línea, una guía de sangría por cada nivel de 4 espacios
    (también a través de las líneas en blanco) y la línea activa apenas marcada.
  - El cursor es de 2 px en brasa. El editor no lleva anillo de foco: el cursor y la línea
    activa ya dicen dónde está el foco.
- **Colores, en dos capas:**
  - **Gramática:** la de Lezer para Java (palabras clave, cadenas, números, comentarios,
    anotaciones, puntuación).
  - **Semántica:** las anotaciones de jadx (`class/code`) colorean paquetes, clases, métodos,
    campos, constantes (`static final`, también los valores de un `enum`) y variables locales,
    y las declaraciones van en peso 600. Esta capa va por encima: donde jadx sabe qué es un
    nombre, manda su color.
  - **Además:** los avisos de jadx (`/* JADX WARN … */`) van en paja y cursiva. En las líneas
    `package` e `import`, las clases del *framework* (`android.content.Context`), que jadx no
    anota, también salen como tipos.
- **Abrir una clase:** con un clic, Intro o doble clic en el árbol (S2-01). El clic la muestra y deja
  el foco en el árbol, para seguir mirando; Intro y el doble clic llevan el foco al código.
  - **El foco pasa al código** (S1-14, decisión del PO), para moverse o buscar con Ctrl+F sin
    pulsar Tab. Al abrir la clase va al área del código en ese momento, y entra en el código en
    cuanto se muestra. Si el área conserva el foco más de 150 ms (mientras se decompila), muestra
    el anillo de foco (RNF-08). Con una transición retrasada, una clase rápida no lo hace
    parpadear; es un retardo, no un movimiento, así que `prefers-reduced-motion` no lo quita.
  - **Solo decide dónde está el foco:** al llegar una clase, el foco entra en su código si está
    en el propio área, y solo entonces. Si mientras tanto la persona lo lleva a otro sitio (con
    el teclado, el ratón o un lector de pantalla), se queda allí; si vuelve al área, por ejemplo
    con un clic en "Decompiling…", el código lo toma al llegar. No se adivina nada a partir de
    teclas o clics ni se guarda una espera: varias revisiones mostraron que ese camino siempre
    deja casos fuera.
  - **El área nunca deja caer el foco por sí sola.** El editor y el aviso de error, al
    desaparecer, pasan el foco al área (`ui/useHandOffFocus.ts`, una limpieza de
    `useLayoutEffect`, que React ejecuta antes de quitar el DOM). Si el código nuevo cierra el
    panel de búsqueda que tenía el foco, el editor lo recupera. Así no hace falta detectar
    después un foco perdido: un foco en ninguna parte (`<body>`) siempre lo ha dejado ahí la
    persona, por ejemplo con un clic en un texto de la cabecera, y se respeta.
  - **Un clic alrededor del código** (los números de línea, las migas) lleva el foco al editor, no
    al área ni al contenedor de desplazamiento de CodeMirror: ahí no corren sus teclas, y Esc no
    cerraría antes la búsqueda. En las migas, solo un clic simple: arrastrar o hacer doble clic
    selecciona su texto para copiarlo, y el foco no se mueve.
  - **Mientras llega otra clase,** el "Try again" de un error anterior está desactivado: reintentaría
    la clase nueva, no la que nombra.
  - Si la clase falla, el foco va a "Try again", y al reintentar con éxito, al código.
  - **Esc vuelve al árbol**, a la clase seleccionada, para abrir la siguiente. Antes Esc cierra
    la búsqueda si está abierta y quita la selección de texto si la hay. Mantenerlo pulsado no
    sigue de largo: las repeticiones no salen del código ni vacían el filtro. Abrir otra vez la
    clase que ya está a la vista también devuelve el foco al código. Tras reabrir el APK, el
    árbol recupera sus ramas y su selección (S3-03), y Esc llega a la clase. Si su paquete está
    plegado, el árbol se despliega hasta ella (#69). Si está en el árbol, Esc no
    espera: si la fila de la clase no está dibujada, el foco va a la fila que tiene el foco del
    árbol; si no hay, a la selección (desplazando el árbol hasta ella) si está en el árbol; si
    no, a la primera fila a la vista. La selección no cambia: el contenedor solo se enfoca cuando
    React Aria va a ir a la selección, porque si no lo tomaría por un Shift+Tab y seleccionaría
    la última fila. Con un filtro sin resultados, el foco va al árbol vacío.
  - Una clase interna abre su clase de primer nivel, con la declaración centrada y el cursor
    en ella.
  - Las migas muestran el paquete y la cadena de clases, de fuera adentro.
- **Mientras carga:**
  - Sigue a la vista el código anterior.
  - A los 150 ms lo sustituye "Decompiling X…", un texto fijo sin animación.
  - Si el motor devuelve un error, aparece el motivo con un botón para reintentar.
  - Las respuestas que llegan tarde, de una clase anterior, se descartan, y abrir otra clase
    cancela la petición anterior en el motor: si aún no había empezado, no llega a decompilarse.
  - El aviso es de cada petición: una clase que fue lenta y vuelve desde la caché no lo enseña.
- **Solo lectura de verdad:** el contenido sigue siendo editable para que existan el cursor, la
  selección y Ctrl+F. Pero se cancela todo `beforeinput`: si no, al teclear sobre una selección
  el navegador editaría el DOM antes de que CodeMirror lo repusiera, dejando atributos `style`
  que la CSP rechaza.
- **Copiar y buscar:**
  - Copiar funciona con la selección normal (Ctrl+A, Ctrl+C).
  - Ctrl+F abre la búsqueda de CodeMirror con los campos y botones de la app. Intro y
    Mayús+Intro van a la siguiente y a la anterior coincidencia, y Esc vuelve al código.
  - `/` desde el código lleva al filtro del árbol: en un texto de solo lectura no escribe nada.
- **Ir a definición** (S2-02): **Ctrl+clic** o **F12** sobre un símbolo lleva a su declaración.
  - **Ctrl sobre un símbolo lo subraya**, como un enlace, si lleva a algún sitio. No llevan a
    ningún sitio una declaración ni un paquete; tampoco `this`, `super` y `new`.
  - **Una clase, un método o un campo** abren la clase que los declara, con el cursor en el nombre
    y la línea centrada. El motor responde con la clase de primer nivel, igual que desde el árbol.
  - **Una variable local, o un miembro de la misma clase** (incluidas sus clases internas): el
    cursor salta en el código abierto, sin pedir nada al motor.
  - **Si jadx no escribe el miembro** (un método sintético, un `valueOf` de enum, una lambda
    incrustada), se abre su clase con una nota: "`valueOf` is not in the decompiled code.
    Showing its class."
  - No se necesita nada nuevo del motor: cada referencia del código ya trae el id del símbolo, y la
    declaración está marcada en la clase que lo declara.
- **Atrás y adelante** (S2-03; decisiones del PO del 2026-12-18):
  - **Solo los saltos entran en el historial:** abrir una clase desde el árbol o el filtro, ir a
    definición (también dentro de la misma clase) y abrir un uso. Mover el cursor o desplazarse no.
  - **Alt+← / Alt+→**, los botones 4 y 5 del ratón, o las flechas a la izquierda de la ruta de la
    clase, que se desactivan si no hay adónde ir y muestran su atajo. Se capturan antes que el
    editor, cuyo Alt+flecha movería el cursor por la sintaxis.
  - **Al volver, todo como estaba:** el cursor y el desplazamiento al píxel. Se guardan al salir de
    cada visita; una clase que aún se estaba decompilando conserva el sitio con el que se abrió.
  - **Como un navegador:** un salto nuevo después de volver atrás descarta lo que había adelante.
    Guarda las 100 últimas visitas y empieza de cero con cada proyecto.
  - **El árbol sigue la navegación sin quitar el foco:** despliega los paquetes hasta la clase, la
    selecciona y la desplaza a la vista si no se veía; Esc desde el código va a ella. Con el filtro
    puesto, el filtro no se toca; al quitarlo, el árbol ya está abierto en esa clase.
- **Buscar usos** (S2-04): **Mayús+F12** o "Find usages" en el menú, sobre una clase, un método, un
  campo o una variable local; también sobre su declaración.
  - **Un panel bajo el código** con los usos agrupados por clase: el número de usos, y cada uso con su
    línea y el nombre marcado. El separador cambia su altura con el ratón o con las flechas.
  - **Se llena poco a poco:** el motor dice qué clases buscar (`node/usages`) y la app pide cada
    una (`node/usagesIn`), dos a la vez para no hacer esperar al código. "Stop" corta la búsqueda,
    y otra búsqueda o cerrar el panel cancela lo que quede en el motor.
  - **Teclado:** el foco va a la primera fila; las flechas recorren los usos, Intro abre uno con el
    cursor encima y el foco en el código, y Esc vuelve al código sin cerrar el panel.
  - **Una variable local** se busca en el código abierto, sin pedir nada al motor.
  - **Constantes** (`R.id.share`, un `static final String`) y clases que las tienen: jadx escribe su
    nombre donde javac había copiado el valor, y no apunta esos usos. El panel lo avisa y ofrece
    **"Search all classes"**, que recorre todas las clases.
  - **Un constructor** también se usa en `new Foo(…)`, que jadx marca como la clase sin decir qué
    constructor llama. Las sobrecargas se distinguen por el número de argumentos: si dos tienen
    los mismos, la llamada sale en las dos. `new Foo[n]` no cuenta, ni `Outer` en `new Outer.Inner()`.
- **Ir a clase o símbolo** (S2-05; decisiones del PO del 2026-12-18): **Ctrl+N** o **Ctrl+P**, desde
  cualquier sitio con un APK abierto.
  - **Una caja sobre el código**, como la paleta de comandos: el fondo `bg-overlay`, radio 8 y la
    sombra de los *overlays* (sistema de diseño §4).
  - **Clases y miembros juntos:** primero las clases que coinciden y después los métodos y campos,
    cada grupo del mejor al peor. Cada fila lleva el glifo de su tipo, el nombre con las letras
    marcadas, los parámetros o el tipo, y el paquete o la clase. Si jadx renombró el símbolo, también
    se encuentra por su nombre en el APK, que sale en la fila ("in the APK").
  - **Búsqueda difusa:** las letras en orden, no necesariamente juntas. Las mayúsculas cuentan como
    inicio de palabra (`BAct` → `BarcodeActivity`); una tras una minúscula, como la `C` de
    `onCreate`, tiene que serlo. Puntúan más los inicios de palabra, las letras seguidas, el prefijo
    y el nombre entero. Salen las 50 mejores; si hay más, lo dice.
  - **Teclado:** el cursor se queda en la caja y las flechas eligen la fila. Intro abre la clase, o la
    clase del miembro con el cursor en su declaración. El salto entra en el historial y el árbol lo
    sigue. Esc o un clic fuera la cierran, y el foco vuelve a donde estaba, también al editor, que
    vive en un *shadow root* (React Aria no puede devolverlo ahí).
  - **Cada tecla pregunta al motor** (`symbols/search`), y el proceso principal cancela la búsqueda
    anterior. La lista no parpadea: se quedan los resultados de antes hasta que llegan los nuevos.
    Intro antes de que lleguen espera la respuesta de lo escrito y abre su primer resultado, no
    uno de la consulta anterior.
  - **Los métodos y campos guardan hasta la mitad de la lista**, aunque coincidan más de 50 clases.
  - **Va con el proyecto abierto:** volver a abrir el APK la encuentra cerrada.
- **Pestañas** (S2-01; decisiones del PO del 2026-12-20):
  - **Una por clase de nivel superior.** Una clase interna se abre en la pestaña de su clase, en su
    declaración, porque el código es el mismo. Al llegar el código de una clase se apuntan las
    clases que declara; así, ir a una interna de una clase abierta usa su pestaña desde el primer
    salto.
  - **Previsualización:** una pestaña con el nombre en cursiva, como mucho una. La reutilizan el clic
    y el Intro del árbol, ir a definición, abrir un uso, Ctrl+N y Atrás/Adelante. Si la clase ya
    tiene pestaña, se activa esa. Un lector de pantalla la oye como "…, preview".
  - **Fijar:** doble clic en la clase del árbol o en la pestaña, o "Keep open" en su menú.
  - **Cerrar:** Ctrl+W, la ×, el botón central o el menú ("Close", "Close others"). Al cerrar la
    activa se muestra la de su derecha, o la de su izquierda si era la última. La × no se lleva el
    foco: se queda donde estaba.
  - **Moverse:** Ctrl+Tab y Ctrl+PgDn a la siguiente; Ctrl+Mayús+Tab y Ctrl+PgUp a la anterior, en
    el orden de la barra y dando la vuelta. Con el foco en la barra, las flechas la recorren sin
    abrir nada, e Intro o Espacio muestran la pestaña.
  - **Reordenar:** arrastrando (la pestaña se atenúa y una barra marca dónde caerá; Esc lo anula) o
    con Ctrl+Mayús+PgUp/PgDn.
  - **Cada pestaña recuerda** el cursor y el desplazamiento al dejarla, también si se vuelve a ella
    desde el árbol.
  - **Historial único:** cambiar de pestaña, también al cerrar la activa, es un salto. Volver a una
    clase cuya pestaña se cerró la reabre en la previsualización.
  - **Muchas pestañas:** la barra se desplaza y la activa queda a la vista. Su ancho sale del código,
    nunca de las pestañas (`contain: inline-size`); sin eso, una rejilla de ancho automático
    ensanchaba toda la ventana.
  - **Dos clases con el mismo nombre** llevan al lado la última parte de su paquete.
  - **Un solo editor:** el panel de la pestaña activa sigue montado al cambiar de pestaña, así que
    CodeMirror no se recrea; la caché del motor devuelve el código al momento.
  - **Detalle de React Aria:** `<Tabs>` pinta sus hijos dos veces, una fuera de la vista para
    construir su colección. Por eso `ClassTabs` envuelve a `<Tabs>` y guarda fuera su estado (el
    arrastre, el menú): dentro, las pestañas quedaban unidas a la copia oculta.
    Además, guarda cada pestaña tal como la pintó hasta que cambia su objeto o sus
    `dependencies`, así que las pestañas llaman a los manejadores a través de una referencia con
    los últimos.
  - **No se recuerdan entre sesiones** (fuera de alcance).
- **Menú contextual** (decisión del PO): se abre **siempre**, con clic derecho, **Mayús+F10** o la
  tecla de menú.
  - Las acciones que no se pueden usar ahí siguen en la lista, desactivadas, y cada una muestra su
    atajo: "Go to definition" (F12), "Find usages" (Mayús+F12) y "Copy" (Ctrl+C).
  - Desde el teclado se abre en el cursor; con el ratón, en el puntero.
  - Esc lo cierra y el foco vuelve al código. React Aria no puede devolverlo solo, porque el editor
    vive en un *shadow root*.
  - **"Copy" usa `execCommand('copy')`**, una vez cerrado el menú y con el foco en el editor, que
    copia su propia selección. La API Clipboard no sirve: la sesión deniega todos los permisos
    (S1-07).
- **CSP:** CodeMirror inyecta sus estilos en tiempo de ejecución. Por eso el editor vive en un
  *shadow root*:
  - Ahí usa hojas de estilo construidas (`adoptedStyleSheets`), que `style-src 'self'` permite.
  - En el documento añadiría elementos `<style>`, que la CSP bloquea.
  - Los estilos propios del panel de búsqueda nombran `.cm-panel.cm-search`, para pesar más
    que el tema base del panel.
- **Medido con Element** (30 clases de la app, de Intro a código pintado):
  - **Desde la caché:** p50 41 ms, p95 53 ms (RNF-03 pide ≤ 150 ms).
  - **En frío:** p50 81 ms, p95 512 ms y máximo 3,3 s.
  - **El aviso de carga:** apareció en todas las aperturas de más de 300 ms, entre los 159 y los
    180 ms, y en ninguna de menos de 120 ms.
  - ***Long tasks*:** una de 95 ms en la primera apertura (CodeMirror se inicializa); ninguna
    después.
- **Fuera de esta historia:** smali (S2-09).

## Barra de menús (S2-23)

File, Edit, View, Go, Tabs y Help en la cabecera (`src/renderer/src/menu/`), dibujada por la app: el
menú nativo de Electron sigue quitado.

- **Teclado:** un solo tabulador. Alt sola o F10 llevan a la barra y la dejan; ←/→ cambian de menú,
  también con uno abierto; Intro, Espacio o ↓ abren; una letra salta; Esc cierra y, otra vez, sale.
  Es además un área de F6.
- **Mismas funciones que las teclas:** cada entrada muestra su atajo de `shortcuts.ts` y aparece
  siempre, desactivada si no se puede usar. Un test falla si un atajo no tiene entrada ni motivo.
- **Foco:** lo que lo tenía (también el cursor dentro del *shadow root*) se guarda al ir a la barra,
  la acción se aplica a eso, y al cerrar se devuelve.
- **Ventana:** salir (Ctrl+Q), pantalla completa (F11) y zoom van por IPC validado. La plataforma
  *headless* no tiene pantalla completa: las pruebas solo comprueban que se pide.

## Árbol de clases (S1-09)

- **Componentes:** el `Tree` de React Aria con su `Virtualizer`, filas de 24 px. Solo se montan
  las filas que se ven, también con el árbol entero de Element desplegado (55 767 nodos).
- **Carga por niveles:** `TreeStore` (`project/tree/tree-store.ts`) pide los hijos de un nodo
  al desplegarlo y los guarda.
  - Cada fila lee sus propios hijos con `useSyncExternalStore`, así que desplegar un nodo solo
    vuelve a pintar esa fila.
  - Si la carga tarda más de 150 ms, aparece la fila "Loading…".
  - Si falla, el nodo se pliega y un aviso dice por qué.
- **Teclado (patrón WAI-ARIA *tree*):**
  - ↑↓ para moverse; → despliega y, sobre un nodo ya desplegado, baja al primer hijo; ← pliega o
    sube al padre.
  - Inicio y Fin, búsqueda por las primeras letras, e Intro (o doble clic) abre una clase o
    pliega y despliega un paquete. Un clic simple en una clase la previsualiza (S2-01).
  - El chevron no recibe foco: se pulsa con el ratón.
  - React Aria pone el rol `treegrid` a la lista, porque sus filas podrían llevar controles; la
    navegación con el teclado es la del patrón *tree*.
- **Filtro:**
  - Se enfoca con `/` desde cualquier sitio que no sea un campo de texto. El código, que es de
    solo lectura, no cuenta como campo.
  - Busca en todo el APK con `tree/filter`: el motor tiene todas las clases y el árbol del
    renderer solo las que se han desplegado.
  - **Al escribir:** cada pulsación lanza un filtro nuevo tras 80 ms de espera, y el *main*
    cancela el anterior.
  - **Resultado:** el árbol podado sale desplegado entero, con la coincidencia subrayada en
    brasa. Se muestran como mucho 2000 coincidencias, con un aviso cuando hay más.
  - **Teclas:** ↓ o Intro llevan a la primera coincidencia. Esc vuelve al árbol completo,
    desplegado hasta la clase elegida, con el foco en ella.
- **Escala** (medida con Element):
  - **Avisos agrupados:** las cargas que terminan juntas comparten un aviso a React, como mucho
    uno cada 50 ms. Con un aviso por carga, desplegar miles de nodos repintaba el árbol entero
    miles de veces y no terminaba.
  - **`TreeLayout`** (`project/tree/tree-layout.ts`): el `ListLayout` de React Aria recorre
    todas las filas cada vez que el desplazamiento entra en filas sin calcular. Calcular unas 8
    pantallas por delante deja ese recorrido en uno cada varias decenas de fotogramas: de 30 a
    60 fps con 55 767 filas.
  - **Pendiente:** pintar una respuesta del filtro o desplegar un paquete de unas 1000 clases
    deja una *long task* de 55 a 90 ms. Viene de React Aria: *layout* forzado en su
    `Virtualizer` y la colección construida de forma síncrona. El PO lo ha llevado a S3-08.
- **Respuestas de otro proyecto:** `TreeService`, en el *main*, devuelve `null` si entre la
  petición y la respuesta se abrió otro fichero, para no mezclar nodos de dos APKs con el mismo
  id.
- **Idioma de React Aria:** la app se envuelve en `I18nProvider locale="en-US"`. Sin él, React
  Aria anunciaba la selección en el idioma del sistema ("seleccionado"), mientras la interfaz
  está en inglés.

## Abrir ficheros (S1-08)

- **Tres caminos:**
  - Ctrl+O (diálogo nativo);
  - arrastrar el fichero a cualquier punto de la ventana;
  - la línea de comandos: `forja app.apk`, o en desarrollo
    `node_modules/electron/dist/electron . app.apk`.
- **Una sola instancia:** si Forja ya está abierta, `forja otro.apk` abre el fichero en esa ventana y
  la segunda instancia sale. El motor tiene un proyecto cada vez.
- **Formatos:** APK, DEX, JAR y AAR, y también APKS, APKM, XAPK, AAB, CLASS, SMALI y ZIP, que
  son los que lista el diálogo de jadx-gui. Antes de llegar al motor, el proceso principal
  comprueba que el fichero existe, es un fichero normal, se puede leer y tiene una de esas
  extensiones. Si no, lo rechaza **sin tocar el proyecto abierto**: el motor cierra el proyecto
  anterior en cuanto empieza una carga.
- **Carga:** el motor informa de fases (leer, cargar clases, indexar), no de porcentajes, así que
  la pantalla muestra los pasos y el tiempo que lleva, sin barra animada (design system §2.5).
- **Cancelar** (botón o Esc) reinicia el motor, porque jadx no puede interrumpir la carga (spike
  S1-03). Vuelve la bienvenida, y el proyecto anterior también se cierra. Si la respuesta del
  motor ya había llegado, el proyecto queda abierto y no hay nada que cancelar.
- **Recientes** (RF-06): los 10 últimos ficheros abiertos, en `recent-files.json` dentro de la
  carpeta de datos de la app (`app.getPath('userData')`), con permisos 600. Se escribe de forma
  atómica y se valida al leerlo. La bienvenida marca los que ya no existen, y cualquiera se
  puede quitar de la lista con su botón (también con el teclado: → desde la fila).
- **El renderer no elige rutas:**
  - los ficheros soltados pasan por `webUtils.getPathForFile` en el preload: un `File` fabricado
    por la página no tiene ruta y no abre nada;
  - los recientes solo se abren si están en la lista que guarda el proceso principal.
- El estado del proyecto vive en el proceso principal (`src/main/project/`). El renderer solo
  lo muestra, así que el diálogo, soltar un fichero, los recientes y la línea de comandos van
  por el mismo camino.
- **Proyecto** (S3-02, [ADR-0004](../docs/adr/0004-formato-proyecto.md)): `shared/project-file.ts`
  analiza y escribe el `.forja.json`; en `src/main/project/`, `project-work.ts` decide qué pasa al
  abrir, guardar y salir, y la ventana le manda sus pestañas (`renderer/src/project/work.ts`).
- **Los scripts del proyecto** (S5-04, [ADR-0009](../docs/adr/0009-proyecto-con-scripts.md)): `script-files.ts` lee y
  escribe la carpeta `p.forja/` que va al lado de `p.forja.json`. No sigue enlaces, y nunca escribe sobre un fichero que
  no esté en la lista. `ProjectWork` hace una cosa cada vez con ella: también "Save as", que la copia. La lista
  y el editor (S5-05) están en `renderer/src/frida/`, dentro de la pestaña Frida.

## Seguridad del proceso de renderizado (S1-07)

Un APK es contenido hostil: nada de lo que muestre la ventana puede salir de ella.

- **Ventana:** `sandbox`, `contextIsolation`, sin `nodeIntegration`, sin `<webview>`, sin
  navegar al soltar ficheros, sin DevTools en la app empaquetada y sin menú nativo. El zoom de
  la interfaz (RNF-12), que iba en ese menú, lo atiende el proceso principal
  (`src/main/zoom.ts`): Ctrl+= / Ctrl+- / Ctrl+0 y Ctrl+rueda, del 80 % al 200 %.
- **Origen propio:** el build se sirve desde `forja://app/` y no desde `file://`. El manejador
  (`src/main/app-protocol.ts`) solo entrega ficheros de `out/renderer` con un tipo conocido, y
  envía la CSP como cabecera, así que admite directivas que una `<meta>` ignora, como
  `frame-ancestors`. La CSP sale de un único módulo (`src/shared/csp.ts`).
- **Sesión:** todos los permisos denegados, sin corrector ortográfico (descargaría
  diccionarios) y **ninguna petición de red**, salvo al servidor de desarrollo. La CSP ya prohíbe
  conectarse; el bloqueo de la sesión es la segunda barrera.
- **Toda `webContents`:** sin ventanas nuevas, sin navegar fuera de la app y sin `<webview>`.
- **IPC:** cada canal se registra con `handleFromApp`. Solo responde al documento de la app en
  el marco superior y valida los argumentos antes de llamar al manejador. El preload expone una
  API mínima y tipada (`window.forja`).

## Linux: Wayland y XWayland

Electron 45 usa **Wayland nativo** cuando hay sesión Wayland (comprobado en Hyprland). Para
forzar una plataforma, pasa el *flag* al lanzar el build:

```sh
npm run build
node_modules/electron/dist/electron --ozone-platform=wayland .   # Wayland nativo
node_modules/electron/dist/electron --ozone-platform=x11 .       # XWayland
```

- **Wayland nativo:** la opción por defecto. En el log sale
  `'--ozone-platform=wayland' is not compatible with Vulkan`; es un aviso y Chromium sigue con GL.
- **XWayland:** según la documentación de Hyprland, con escalado fraccional las ventanas X11 se
  ven borrosas salvo que se use `xwayland { force_zero_scaling = true }` (riesgo R-4).

### Probado en el equipo del PO (2026-12-13)

El equipo: Hyprland 0.57 sobre Debian 13, con dos monitores a escala 1 (3440×1440 y 1920×1080).
Forja corría con un perfil aislado. Resultado igual con `--ozone-platform=wayland` y con `x11`:

| Comprobación | Wayland nativo | XWayland |
|---|---|---|
| Ventana en el escritorio, con la plataforma pedida (según `hyprctl clients`) | ✅ | ✅ |
| Escala: `scaleFactor` 1, `devicePixelRatio` 1 | ✅ | ✅ |
| Fuentes: IBM Plex Sans en la interfaz, Iosevka en los identificadores | ✅ | ✅ |
| Ctrl+O abre el selector real (`xdg-desktop-portal-gtk`) | ✅ | ✅ |
| Una segunda instancia le pasa el fichero a la primera, que lo abre | ✅ | ✅ |
| Consola sin errores; al cerrar no queda ningún proceso | ✅ | ✅ |

- **Nitidez:** a escala 1, las capturas del compositor (`grim`) son iguales en las dos
  plataformas: [comparación](../docs/sprints/screens/sprint-1/s1-07-wayland-vs-xwayland.png).
- **No probado:**
  - el **escalado fraccional**, porque el equipo del PO no lo usa (riesgo R-4);
  - **arrastrar desde un gestor de archivos real**, que necesita manos. La lógica de soltar está
    probada con eventos sintéticos.
- **Observación:** la configuración de Hyprland del PO pone las ventanas al 90 % de opacidad
  (75 % sin foco) con desenfoque, y el fondo se transparenta detrás de Forja. La app pinta su
  fondo opaco, pero el contraste AA del design system se verifica sobre fondos opacos. Quien
  quiera los contrastes exactos puede excluir a Forja de esa opacidad con una regla de ventana
  de Hyprland.
