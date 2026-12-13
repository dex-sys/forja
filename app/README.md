# app

Aplicación Electron de Forja: React 19, React Aria y CodeMirror 6 (ADR-0002), con los
tokens del design system.

Ahora abre ficheros (S1-08) en la ventana endurecida (S1-07), con el design system en código
(S1-06): bienvenida con recientes, pantalla de carga, y cabecera, paquetes de primer nivel y
barra de estado del proyecto abierto. El árbol y el código llegan con S1-09 y S1-10.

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
    pliega y despliega un paquete.
  - El chevron no recibe foco: se pulsa con el ratón.
  - React Aria pone el rol `treegrid` a la lista, porque sus filas podrían llevar controles; la
    navegación con el teclado es la del patrón *tree*.
- **Filtro:**
  - Se enfoca con `/` desde cualquier sitio que no sea un campo de texto.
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
    `Virtualizer` y la colección construida de forma síncrona. Propuesto para S3-08.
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
