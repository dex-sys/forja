# app

Aplicación Electron de Forja: React 19, React Aria y CodeMirror 6 (ADR-0002), con los
tokens del design system.

Ahora es la ventana endurecida (S1-07) con el design system en código (S1-06): barra lateral,
separador, zona principal y barra de estado. El contenido llega con las historias S1-08 a S1-10.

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
