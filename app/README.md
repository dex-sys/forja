# app

Aplicación Electron de Forja: React 19, React Aria y CodeMirror 6 (ADR-0002), con los
tokens del design system.

Ahora es un esqueleto: ventana, preload, motor y barra de estado. Ya tiene el design system en
código (S1-06); la interfaz llega con las historias S1-07 a S1-10.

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
