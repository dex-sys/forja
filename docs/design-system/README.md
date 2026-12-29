# Design system de Forja: v1.3

> **Estado:** v1.0 **aprobada por el PO el 2026-12-12**, con IBM Plex Sans como fuente de la UI.
> La v1.1 (S1-06) solo añade dos tonos de brasa para que el botón primario cumpla AA también
> en *hover* y pulsado (§9, punto 7); **aprobada por el PO el 2026-12-14**.
> La **v1.2** (S1-13, petición del PO del 2026-12-14) cambia Iosevka por **JetBrains Mono** en
> todo lo que viene del APK (§3).
> La **v1.3** (S2-22, petición del PO) pone el **árbol** en **DejaVu Sans Mono** (§3) y hace que
> la selección del código se vea también dentro de la línea del cursor (§2).
> **Fuente de verdad:** [`tokens.json`](tokens.json). Desde el S1-06 la app genera las
> variables CSS **al compilar** y el build **falla si algún contraste WCAG no llega al mínimo**
> (109 de 109 pares cumplen AA). [`tokens.css`](tokens.css) es la copia que usan las maquetas: se
> regenera con `npm run tokens:docs` desde `app/`, y un test avisa si se desincroniza.

| Pantalla | Captura | Maqueta (HTML) |
|---|---|---|
| Bienvenida | [`screens/welcome.png`](screens/welcome.png) | [`mockups/welcome.html`](mockups/welcome.html) |
| Vista principal (árbol, código, usos) | [`screens/workbench.png`](screens/workbench.png) | [`mockups/workbench.html`](mockups/workbench.html) |
| Rastreo de un dato (S3-15, PO delegado) | [`screens/trace.png`](screens/trace.png) | [`mockups/trace.html`](mockups/trace.html) |
| Frida, sesión en vivo (S5-01, falta el visto bueno del PO) | [`screens/frida.png`](screens/frida.png) | [`mockups/frida.html`](mockups/frida.html) |
| Frida, terminal (S5-01, falta el visto bueno del PO) | [`screens/frida-terminal.png`](screens/frida-terminal.png) | [`mockups/frida-terminal.html`](mockups/frida-terminal.html) |
| Frida, estados del panel (S5-01, falta el visto bueno del PO) | [`screens/frida-states.png`](screens/frida-states.png) | [`mockups/frida-states.html`](mockups/frida-states.html) |
| Grafo de flujo de un método (S2-17) | — | [`mockups/flow.html`](mockups/flow.html) |
| Especímenes: tokens, componentes y estados | [`screens/specimen.png`](screens/specimen.png) | [`mockups/specimen.html`](mockups/specimen.html) |

Las maquetas son HTML estático que solo usa tokens. Se abren directamente en el navegador.
Las capturas son a 1440×900 y 1x, renderizadas con Chromium headless.

---

## 1. Dirección

**Forja**: carbón, acero y brasa. Se mantiene tu identidad (paleta carbón/acero con acento
rojo apagado y una monoespaciada para el código: Iosevka hasta la v1.1, JetBrains Mono desde la
v1.2) y se le añade una idea propia del oficio: **los
colores de revenido del acero**.

El acero templado, al calentarse, toma una secuencia de colores de óxido: paja, bronce,
púrpura y azul. Esa secuencia es la **paleta del código**. Es el único sitio donde el diseño
se permite ser atrevido, porque el código es lo que miras ocho horas. Todo lo demás (árbol,
paneles, barras) se queda en carbón, callado y disciplinado.

### Principios visuales

1. **El código es lo principal.** El editor tiene una superficie un paso más clara que lo
   que lo rodea. El color está en la sintaxis, no en la interfaz.
2. **Lo que viene del APK se ve distinto.** Clases, métodos, paquetes y strings van
   **siempre** en una monoespaciada (JetBrains Mono; en el árbol, DejaVu Sans Mono); el texto de la propia Forja va en IBM Plex Sans. Así se distingue
   de un vistazo qué es dato del binario y qué es la herramienta hablando, y un APK no puede
   hacer pasar un nombre de clase por un mensaje de la app.
3. **El rojo significa "actual", no "error".** La brasa marca solo lo activo: pestaña,
   fila seleccionada, cursor, la línea donde aterrizas y la acción principal. Los errores
   llevan un rojo más vivo y **siempre** un icono y un texto.
4. **El foco nunca se pierde.** Anillo de acero claro de 2 px, visible sobre cualquier
   superficie, incluido el botón rojo.
5. **Una sola transición con intención:** el aterrizaje (§6). Nada más se anima.

### Decisiones tomadas frente a lo que habría salido por defecto

| Por defecto habría salido… | Decidido | Por qué |
|---|---|---|
| Inter para la UI y monoespaciada en todo lo pequeño | **IBM Plex Sans** para la UI y una monoespaciada (**JetBrains Mono** desde la v1.2) solo para datos del APK (DejaVu Sans Mono en el árbol desde la v1.3) | Separar el texto de la app del texto del binario es información y defensa (principio 2). Plex tiene un aire de ingeniería que encaja con el acero |
| Cabeceras de panel en MAYÚSCULAS espaciadas ("EXPLORER") | Mayúscula solo inicial, peso medio | Menos ruido, más legible |
| Anillo de foco del color de acento (rojo) | Anillo de **acero claro** | Un anillo rojo parece un error y desaparece sobre el botón primario |
| Línea de destino resaltada en rojo saturado | **Tinte de brasa suave con marcador lateral** que se enfría | El rojo a línea completa es la convención de *breakpoint* o error en los IDEs. Corregido en la autocrítica |
| Ligaduras activadas | **Desactivadas por defecto**, activables en Ajustes | En ingeniería inversa cada carácter importa (`==`, `!=`, `->`) |
| Degradado como decoración | Solo en la **marca**: una barra de acero que pasa del gris a los colores de revenido | Es el logotipo y cuenta la idea; no se usa como fondo |

---

## 2. Color

### Superficies y líneas

| Token | Valor | Uso |
|---|---|---|
| `bg-sunken` | `#111417` | Campos de texto y huecos |
| `bg-app` | `#16191D` | Chrome: cabecera, barra lateral, paneles, barra de estado |
| `bg-editor` | `#1B1F24` | Superficie del código y pestaña activa |
| `bg-raised` / `bg-hover` | `#21262C` | Botones y *hover* |
| `bg-overlay` | `#262C33` | Paleta de comandos, menús y popovers |
| `bg-selected` | `#2C333B` | Selección sin foco |
| `bg-selected-focus` | `#263240` | Selección con foco (tinte de acero) |
| `line-subtle` / `line-default` / `line-strong` | `#21262C` / `#2C333B` / `#3A424C` | Separadores |
| `line-control` | `#626D78` | Borde de campos y botones (≥ 3:1, WCAG 1.4.11) |

### Texto, acento y señales

| Token | Valor | Uso |
|---|---|---|
| `fg-strong` / `fg-default` / `fg-muted` / `fg-subtle` | `#EDF0F3` / `#C9D0D7` / `#A0A9B3` / `#848F9A` | Jerarquía de texto. Incluso `fg-subtle` (*placeholders*, números de línea) cumple 4,5:1 |
| `accent` (brasa) | `#CC5E4F` | Marcadores de "actual" (barra de 2 px) y cursor |
| `accent-strong` | `#A8463B` | Fondo de la **única** acción primaria de cada pantalla |
| `accent-strong-hover` / `accent-strong-pressed` | `#B34C40` / `#933D33` | El primario en *hover* (sube un poco) y pulsado (se hunde); su texto mantiene ≥ 4,5:1 (v1.1) |
| `accent-text` | `#DB7563` | Texto en acento (etiqueta "Project") |
| `focus-ring` (acero) | `#B4C5D7` | Anillo de foco |
| `danger` / `warning` / `success` / `info` | `#EA6C61` / `#D9B86E` / `#88B794` / `#86ACDB` | Siempre acompañados de icono o texto |

### Sintaxis: colores de revenido

| Token | Color | Se aplica a |
|---|---|---|
| `syntax.type` | paja `#D9B86E` | Clases, interfaces y tipos |
| `syntax.annotation` | paja pálida `#E3D3A0` | Anotaciones |
| `syntax.string` | bronce `#D69C6B` | Strings (claves, URLs: lo que más se busca en RE) |
| `syntax.number` / `syntax.constant` | rosa óxido `#D293A9` | Números y constantes `static final` |
| `syntax.field` | púrpura `#B89CDB` | Campos |
| `syntax.method` | azul `#86ACDB` | Métodos y constructores |
| `syntax.keyword` | gris azulado `#93A5BB` | Palabras clave y tipos primitivos (frecuentes y discretas) |
| `syntax.text` | `#C9D0D7` | Variables locales y parámetros |
| `syntax.comment` | `#848F9A` itálica | Comentarios de jadx (`/* loaded from … */`) |
| `syntax.jadx-warning` | paja itálica | `/* JADX WARN … */`: avisos del descompilador, que conviene ver |
| **declaración** | peso 600 | El miembro en su definición, gracias a la metadata de jadx (`isDecl`) |

**Selección y línea activa (S2-22).** `syntax.selection` (`#1E3966`) es un azul que destaca sobre el
editor, con los colores del código a 4,5:1 o más. Solo los comentarios bajan, a 3:1 o más, y
mientras están seleccionados: un azul que los respete apenas se vería. La selección se pinta
debajo del texto, así que mientras la hay la línea del cursor no se marca: su fondo la taparía.
El número de línea activo sigue marcado.

El resaltado es **semántico**: viene de las anotaciones de `ICodeMetadata`, no de una
gramática. Así un campo es púrpura donde se declara y también en `this.f1127a`.

**Smali (S2-09)** usa los mismos tokens, sin colores nuevos. Las clases y miembros del APK llevan
el color de las anotaciones del motor, igual que en Java, y la gramática propia de Forja colorea
el resto:

| En smali | Token | Por qué |
|---|---|---|
| Directivas (`.method`, `.line`, `.end method`) | `syntax.annotation` | Son metadatos, como las anotaciones de Java |
| Opcodes (`invoke-virtual`) y flags (`public`, `synthetic`) | `syntax.keyword` | Frecuentes y discretos |
| Tipos primitivos (`I`, `[B`, `V`) | `syntax.keyword` | Como los primitivos de Java |
| Descriptores de clase (`Ljava/lang/String;`) | `syntax.type` | |
| Métodos y campos tras `->` | `syntax.method` / `syntax.field` | |
| Registros (`v0`, `p1`) | `syntax.text` | Son las variables locales y los parámetros |
| Etiquetas (`:cond_0`) | `syntax.constant` | Destinos de salto, que conviene distinguir de un vistazo |

**Selector de vista (S2-09).** «Java | Smali» va a la derecha de la barra de ruta del código. Es un
grupo segmentado compacto, con la opción activa sobre `bg-selected`. Las flechas se mueven entre
las opciones y cada una tiene un tooltip con su atajo (Ctrl+Mayús+S).

**Recursos (S2-10).**
- **Texto:** el XML y el JSON salen en el mismo editor, con la misma paleta:
  - elementos en `syntax.type`;
  - atributos y claves en `syntax.field`;
  - valores en `syntax.string`;
  - referencias a recursos (`@string/app`, `?attr/x`) en `syntax.constant`;
  - la declaración XML en `syntax.annotation`.

  Las clases que nombra el Manifest llevan el color de clase, igual que en Java. La ruta sobre
  el código son sus carpetas, y no hay selector Java | Smali.
- **Imágenes:** van centradas sobre un damero de `bg-raised` y `bg-sunken`, que se ve solo bajo
  la imagen y marca sus bordes y su transparencia.
  - Las pequeñas se amplían por un factor entero, hasta 128 px de lado y como mucho 8×, con
    `image-rendering: pixelated`, para que cada píxel sea un cuadrado nítido.
  - Bajo la imagen, una línea dice sus píxeles, su tipo, su peso y la ampliación («Shown at 4×»).
- **Lo que no es texto ni imagen:** una ficha centrada en `bg-raised`, con el icono del tipo
  ampliado sobre una tesela `bg-sunken`, el nombre en la fuente del código y el tipo. Debajo
  van el tamaño, la ruta y, si jadx recuperó el nombre, la ruta real en el APK. Cierra con una
  frase que dice por qué no se abre.
- **Foco:** la imagen y la ficha toman el foco como lo toma el código. Esc vuelve al árbol, y la
  barra de búsqueda se aparta mientras no hay texto.

**Caracteres no ASCII (S2-21).** En los nombres del APK, cada carácter no ASCII lleva un subrayado
ondulado en `odd-mark`, un color paja que no se usa para nada más y que no es el rojo de la
selección. Nunca depende solo del color:
- en el árbol y las pestañas, un indicador «U+» con borde, que no se corta aunque se corte el nombre;
- con el ratón, con el foco o con el cursor encima, una ficha con el carácter en grande, su código y
  su nombre. No toma el foco ni el ratón.

En el código se marcan solo los identificadores: en las cadenas y los comentarios las tildes son texto.

**Hoja de atajos (S2-12).** Es una ventana sobre la app, con el mismo aspecto que la de Ctrl+N: buscador
arriba y los grupos en dos columnas, que pasan a una si no caben. Cada fila lleva la acción, dónde
funciona, atenuado, y sus teclas a la derecha.
- **Barra de menús (S2-23):** en la cabecera, entre la marca y el nombre del fichero, con la superficie
  y las filas del menú contextual. Cada entrada sale siempre, desactivada si no se puede usar.
- **Una sola lista** (`shortcuts/shortcuts.ts`) da las teclas a la hoja, los menús y los tooltips. Un
  atajo nuevo se añade ahí; no se escriben teclas a mano en otro sitio.
- **Zonas de F6:** árbol, pestañas, código o búsqueda, usos y barra de estado. Una zona nueva se marca
  con `data-area`.

**Búsqueda global (S2-07).** Es una pestaña del editor, siempre la primera, con una lupa.
- **Arriba**, el campo con los mismos interruptores que la barra de S2-08 y un botón primario
  «Search», que pasa a «Stop» mientras busca. Debajo, los ámbitos (Names, Code, Resources) y el
  estado, en cifras tabulares, sobre una línea fina de progreso.
- **Los resultados** usan las filas del panel de usos: sección, clase o fichero con su cuenta, y
  línea con la coincidencia en `syntax.match`. Un clic selecciona; doble clic o Intro abren.
- **Para lectores de pantalla** se anuncian el comienzo y el final, no cada cambio del progreso.

**Barra de búsqueda (S2-08).** Una fila sobre el código, en `bg-app` como los paneles, con:
- el campo en la fuente del código (lo que se busca es código) y, dentro de su extremo derecho,
  el contador en cifras tabulares: «3 of 17», «17 matches» o «No matches»;
- tres interruptores de icono (mayúsculas, palabra completa y regex), que encendidos toman
  `bg-selected` como la vista activa del selector;
- anterior, siguiente y cerrar, como botones de icono.

Cada control tiene un tooltip con su atajo. Una regex no válida pone el borde del campo en
`color.danger`, y el aviso lleva icono y texto. Las coincidencias usan `syntax.match` y la
actual `syntax.match-current`. Junto a la barra de desplazamiento, unas marcas finas señalan
dónde están en toda la clase, con la actual en `syntax.type`. Las marcas no capturan el ratón.
La barra de desplazamiento del editor, que vive en el *shadow root*, usa ahora el mismo estilo
que las del resto de la app.

---

## 3. Tipografía

| Rol | Fuente | Tamaños |
|---|---|---|
| Interfaz | **IBM Plex Sans** 400/500/600 (OFL) | 11 · 12 · **13 (base)** · 14 · 16 · 21 · 36 |
| Datos del APK y código (`font-code`) | **JetBrains Mono** 400/400 itálica/600 (OFL) | Código 14/22 (configurable); identificadores en la UI, 12–13 |
| Nombres en el árbol (`font-tree`) | **DejaVu Sans Mono** 400 (licencia Bitstream Vera) | 12–13 |

- **v1.3: DejaVu Sans Mono en el árbol** (S2-22, petición del PO): clases, paquetes, miembros,
  recursos y el resultado de su filtro. El código, las pestañas, los resultados de búsqueda, la
  ruta y Ctrl+N siguen en JetBrains Mono, igual que los glifos de tipo. Tiene el mismo ancho por
  carácter, así que la barra lateral no cambia. Trae cirílico y griego.
- Las ligaduras están **desactivadas** por defecto (`"calt" 0`) y se activan en Ajustes.
- Las cifras de la barra de estado y del gutter son tabulares.
- Las fuentes se incluyen en la app y no dependen de las del sistema. Van en
  `app/src/renderer/src/assets/fonts/`, con sus licencias al lado (las maquetas las usan
  desde ahí). IBM Plex Sans es el subconjunto latino de Fontsource; JetBrains Mono, los
  *webfonts* completos de la release oficial v2.304 (latino, cirílico y griego); DejaVu Sans
  Mono, el TTF completo del paquete de Debian, sin modificar (§12).
- **v1.2: JetBrains Mono en lugar de Iosevka** (petición del PO del 2026-12-14). Es un 20 %
  más ancha. El PO eligió seguir en 14/22 viendo el código a 13/20 y a 14/22, y la barra
  lateral empieza en 320 px en vez de 280, para que en el árbol quepan los mismos caracteres
  que antes. El ancho solo se guarda cuando la persona mueve la barra. Hasta la v1.1 se guardaba
  también al arrancar, así que un perfil antiguo con 280 se toma como el valor por defecto y pasa
  a 320; cualquier otro ancho guardado se respeta. Las ligaduras de JetBrains Mono también van en `calt`, así que siguen
  desactivadas por defecto.
- **Alternativa descartada: Iosevka Aile para la UI** (misma familia que el código, aspecto
  muy "terminal"): ver [`screens/alt-aile-workbench.png`](screens/alt-aile-workbench.png) y
  [`screens/alt-aile-welcome.png`](screens/alt-aile-welcome.png). Era más uniforme, pero el
  texto de la UI y el del APK casi no se distinguían. **El PO eligió IBM Plex Sans el
  2026-12-12.**

---

## 4. Espaciado, tamaños, radios y elevación

- **Espaciado** sobre una base de 4 px: `2 · 4 · 6 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48 · 64`.
- **Tamaños fijos:** fila de árbol o lista 24, pestaña 34, cabecera 40, barra de estado 26,
  icono 16, foco 2, marcador 2.
- **Radio según lo que flota:** paneles 0 (se tocan borde con borde), etiquetas 3,
  controles 4, popovers 6, diálogos y paleta 8.
- **Elevación:** solo los *overlays* (paleta, menús) llevan sombra:
  `0 16px 40px rgba(5,7,9,.55)` más un borde de 1 px. Los paneles no llevan sombra: se
  separan con líneas.

## 5. Iconografía

- **Acciones:** trazos de [Lucide](https://lucide.dev) (ISC, paquete `lucide-react`), 16 px y
  trazo 1,6, en `currentColor`.
- **Tipo de símbolo:** glifos propios en JetBrains Mono 600, 16×16: `C` clase, `I` interfaz (solo
  contorno), `E` enum, `@` anotación, `R` *record*, `m` método y `f` campo, con el color de
  revenido de su tipo. El mismo color en el árbol y en el código refuerza la asociación. El
  lector de pantalla oye el nombre del tipo ("Class", "Interface"…).
  `R` se añadió en el S1-06, porque el motor distingue los *records*: van en paja, como las
  clases.
- **Recursos (S2-10):** los ficheros llevan un icono de Lucide en el hueco del glifo, en
  `fg-subtle`. Así no se confunden con los símbolos y se reconocen por su forma: `FileBadge`
  para el Manifest, `FileCode` para XML, `FileImage`, `Braces` para JSON, `Table` para la tabla,
  `Binary` para dex, `Cpu` para `.so`, `Type` para fuentes, etc. Las carpetas y el nodo
  «Resources» van en `fg-muted`. El Manifest lleva el color de las anotaciones, porque es el
  fichero que más se busca.

## 6. Movimiento

| Token | Valor | Uso |
|---|---|---|
| `duration-fast` | 90 ms | *Hover* y pulsado |
| `duration-base` | 140 ms | Abrir y cerrar *overlays* |
| `duration-slow` | 220 ms | Mostrar u ocultar paneles |
| `duration-cooling` | 900 ms | **El aterrizaje** |

**El aterrizaje** es la transición con intención. Tras saltar a una definición, un uso o un
resultado de búsqueda, la línea de destino se enciende en brasa y **se enfría** hasta el
color del editor, como el metal al sacarlo de la fragua. Le dice al ojo dónde has caído sin
añadir ningún adorno.

Con `prefers-reduced-motion`, **todas** las duraciones pasan a 0 (lo hace `tokens.css`) y el
aterrizaje se sustituye por un marcador estático de brasa en el borde de la línea.

## 7. Estados

| Estado | Tratamiento |
|---|---|
| Hover | La superficie sube un paso (`bg-hover`) |
| Pulsado | `bg-selected` |
| Foco | Anillo de 2 px de `focus-ring`, con desplazamiento de 2 px (‑2 px dentro de filas y listas) |
| Seleccionado (sin foco) | `bg-selected` y barra de brasa de 2 px a la izquierda |
| Seleccionado con foco | `bg-selected-focus`, la barra de brasa y el anillo |
| Activo (pestaña) | Superficie del editor, barra de brasa arriba y texto fuerte |
| Previsualización (pestaña) | Etiqueta en itálica: se reemplaza al siguiente clic simple |
| Deshabilitado | Sin relleno, borde tenue y `fg-disabled`. Un botón *ghost* deshabilitado no lleva borde |
| Error | Borde `danger` y mensaje bajo el campo que dice qué pasa y cómo arreglarlo |
| Coincidencia de filtro o búsqueda | Subrayado de brasa en el árbol; fondo `syntax.match` en el código |

## 8. Accesibilidad (verificado)

- **Contraste:** el build de la app (y `npm run tokens:docs`) comprueba 109 pares (texto ≥ 4,5:1,
  UI y foco ≥ 3:1). Entran todos los colores de sintaxis sobre fondo normal, línea activa,
  selección y coincidencia, y, desde el S1-06, los fondos que usan los componentes: botones
  (`bg-raised`), *hover*, campos (`bg-sunken`), *tooltips* y filas seleccionadas; en el S1-08, el
  texto de las filas de lista con *hover*. **109 de 109 cumplen**. En la primera pasada fallaron 5, que se ajustaron; en el S1-06, uno más (§9,
  punto 7).
- Foco siempre visible; movimiento reducido respetado; el tamaño de la fuente de código es
  configurable y el diseño se basa en filas de altura fija que escalan con el zoom.
- Roles ARIA en las maquetas (`tree`, `tablist`, `listbox`). En la app los pone React Aria.

---

## 9. Autocrítica de las pantallas

**Corregido durante la revisión** (comparando la primera y la segunda pasada de capturas):

1. El **aterrizaje** era una barra roja saturada a todo lo ancho que parecía un
   *breakpoint*. Ahora es un tinte suave con marcador.
2. El **texto de "drop"** de la bienvenida salía a 16 px por un error de especificidad CSS
   (`.intro p` pisaba `.drop-hint`).
3. El botón **"Forward" deshabilitado** mostraba un borde que el botón "Back" no tenía.
4. En el panel de usos, el **símbolo buscado** no se distinguía de otras llamadas a
   métodos. Ahora lleva el fondo de coincidencia.
5. La **marca** era un arcoíris pastel; ahora es acero que vira (gris, paja, bronce,
   púrpura y azul).
6. Con las **ligaduras**, `==` se convertía en una doble barra que cuesta distinguir de `=`
   a 1x. Ahora están desactivadas por defecto.
7. **(S1-06)** En la maqueta, el **botón primario en *hover*** pasaba a `accent` y su texto
   quedaba en **3,48:1**, por debajo de AA. Nadie lo veía porque ese par no estaba en las
   comprobaciones. Ahora el *hover* sube a `accent-strong-hover` (4,56:1) con el borde en
   brasa viva, y el pulsado baja a `accent-strong-pressed` (6,21:1). También se añadieron a
   las comprobaciones los pares que usan los componentes.

**Pendiente de vigilar** (no lo doy por resuelto):

- **La comparativa con jadx-gui (CE-1) aún no está hecha.** Para que sea honesta necesita la
  app real abriendo el mismo APK. Será la primera comparativa de la review del Sprint 1.
- La bienvenida deja la mitad inferior vacía a 900 px de alto. Es intencionado (pocas
  cosas y bien ordenadas), pero se revisa con contenido real.
- En el panel de usos, las líneas largas se truncan con "…". En el S2 hará falta un
  *tooltip* o ensanchar el panel.
- Los glifos de tipo (16 px con letra de 11 px) y el código a 14 px en pantallas 1x son
  justos. **Hay que verlos en tu pantalla bajo XWayland** (riesgo R-4), donde el
  renderizado de fuentes puede cambiar.
- Las maquetas imitan el DOM de CodeMirror 6, pero no son CodeMirror. Si el editor real
  obliga a alguna concesión (gutter, línea activa), lo veremos en el S1-10.

## 10. Fuera de v0.1

Tema claro (los tokens son semánticos, así que añadirlo es posible), densidad compacta y
temas de sintaxis alternativos. Van al backlog si los pides.

## 11. En la app (S1-06)

- **Tokens:** el plugin `forja:tokens` de `app/electron.vite.config.ts` lee `tokens.json` y
  sirve `virtual:forja/tokens.css` (las variables y el bloque de movimiento reducido) y
  `virtual:forja/tokens` (el JSON, para el espécimen). El generador está en
  `app/src/shared/design-tokens.ts` y lo comparten el build, los tests y `npm run tokens:docs`.
- **Componentes** (`app/src/renderer/src/ui/`): `Button` (normal, `primary`, `ghost`),
  `IconButton` (siempre con nombre y *tooltip*), `TextField` (descripción y error con icono),
  `Tabs` (con pestaña de previsualización), `PanelSplitter` (ratón y teclado según el patrón
  WAI-ARIA *window splitter*: flechas, Inicio, Fin e Intro para plegar), `TreeRowContent` y
  `KindGlyph`, `StatusBar`, `Tooltip`, `Kbd` y las *scrollbars* (en `base.css`). Están hechos
  sobre React Aria: los estados salen de sus atributos (`data-hovered`, `data-pressed`,
  `data-focus-visible`, `data-selected`, `data-disabled`, `data-invalid`), así que el foco solo
  se dibuja al usar el teclado.
- **Espécimen:** `npm run specimen` en `app/` abre la app de desarrollo con todos los tokens,
  la matriz de estados de cada componente, los componentes en vivo y la tabla de contrastes.
  Solo existe en desarrollo: el build no lo incluye.
- **Ligaduras:** `setCodeLigatures(true)` (`ui/ligatures.ts`) las activa para todo el código.
  La opción se guarda en los Ajustes.
- **Ajustes (S3-07):** el marco de «Acerca de», con el foco en el primer ajuste. `Segmented` para elegir entre
  pocas opciones (sin *tooltip* si la etiqueta ya lo dice todo), `Switch` para sí o no y un campo con − y + para el
  tamaño. Cada cambio se aplica y se guarda al momento: no hay «Aceptar».
- **CSP:** React Aria inyecta un `<style>` en línea que la CSP estricta bloquea. `index.html`
  lleva un marcador que lo evita y `base.css` incluye su regla; un test avisa si una versión
  nueva de React Aria cambia el identificador del que depende.

## 12. Licencias de los recursos

- JetBrains Mono e IBM Plex Sans: SIL OFL 1.1. Ver `app/src/renderer/src/assets/fonts/OFL-*.txt`.
- **Procedencia de JetBrains Mono:** release oficial
  [v2.304](https://github.com/JetBrains/JetBrainsMono/releases/tag/v2.304). GitHub no publica
  *digest* para ese zip (es de 2023), así que los ficheros se bajaron por dos vías, el zip de
  la release y el repositorio git en el tag v2.304 (commit `cd5227b`), y coinciden byte a byte:

  | Fichero en la app | Original | SHA-256 |
  |---|---|---|
  | `jetbrains-mono-400-normal.woff2` | `JetBrainsMono-Regular.woff2` | `a9cb1cd82332b23a47e3a1239d25d13c86d16c4220695e34b243effa999f45f2` |
  | `jetbrains-mono-400-italic.woff2` | `JetBrainsMono-Italic.woff2` | `cb6a1b246318ed3885d7dffa14a2609297fe80e9b8e500bea33b52fa312a36a4` |
  | `jetbrains-mono-600-normal.woff2` | `JetBrainsMono-SemiBold.woff2` | `918edad542a1da608fd2ba8daebaff9ac802309103fe760eed465b8b4e47faf1` |
- **DejaVu Sans Mono:** licencia Bitstream Vera (los cambios de DejaVu son de dominio público),
  en `app/src/renderer/src/assets/fonts/LICENSE-DejaVu.txt`. El fichero
  `dejavu-sans-mono-400-normal.ttf` es `DejaVuSansMono.ttf` del paquete `fonts-dejavu-mono`
  2.37-8 de Debian, sin modificar (SHA-256 `54bf827eb99404e8f430c330ad30f063334f637eba0109b6a18d4f566a8e9dd8`).
- Iconos: trazos de Lucide (`lucide-react`), licencia ISC. Se atribuye en "Acerca de".
- Componentes: React Aria (`react-aria-components`), Apache-2.0.
