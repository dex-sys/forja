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
- Pendiente: la prueba en el equipo del PO, de las dos plataformas, con capturas.
