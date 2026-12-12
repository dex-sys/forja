# ADR-0002 · Stack del renderer: React 19 + React Aria + CodeMirror 6

- **Estado:** **Aceptado**. Lo decidió el PO el 2026-12-12.
- **Relacionado:** RNF-04, RNF-08–RNF-12, RNF-22

## Contexto

El valor diferencial es la **estética y la experiencia**, así que el stack tiene que
permitir un control fino del aspecto (temas desde tokens propios), rendimiento con listas
enormes y una navegación por teclado accesible. El editor es **de solo lectura**, pero
necesita decoraciones semánticas (que vienen de jadx), clic para ir a definición, guías de
indentación y números de línea. Lo mantiene una sola persona.

## Editor: CodeMirror 6 frente a Monaco

| Criterio | **CodeMirror 6** | Monaco |
|---|---|---|
| Control del aspecto | Total: el tema es CSS más una API de temas; se integra con tokens propios | Limitado: el tema está atado al modelo de VS Code y cuesta que no "parezca VS Code" |
| Peso | Unos cientos de KB, modular | Varios MB, monolítico, con workers |
| Decoraciones semánticas propias | De primera clase (`Decoration`, `ViewPlugin`) | Posibles (semantic tokens o decorations), con más fricción |
| Documentos grandes | Renderiza solo la parte visible (viewport) | Bueno |
| Funciones incluidas | Las que se añadan (búsqueda, plegado, etc. como extensiones) | Muchas de serie (minimapa, widget de búsqueda) |
| Smali | Gramática propia sencilla (`StreamLanguage`) | Monarch, también sencillo |

**Elección: CodeMirror 6.** No necesitamos un IDE, necesitamos un lector bonito y preciso.

## Framework de UI: opciones consideradas

| Opción | A favor | En contra |
|---|---|---|
| **React 19 + React Aria Components + TS** ✅ | El ecosistema mayor. **React Aria** trae el árbol (con virtualización), pestañas, listas, *combobox*, menús y diálogos con patrones WAI-ARIA y teclado ya resueltos, **sin estilos**, así que el aspecto es 100 % nuestro | Más código repetitivo. Con listas enormes hay que cuidar la reconciliación (virtualización y memoización). Bundle mayor (irrelevante en Electron) |
| Svelte 5 + TS | Reactividad fina; CSS con ámbito por componente; poco código | Primitivas accesibles menos maduras: árbol, pestañas y paleta habría que hacerlos a mano |
| SolidJS + TS | Rendimiento excelente | El ecosistema más pequeño |

## Decisión

- **React 19 + TypeScript (`strict`)**. Se evalúa el *React Compiler* en el S1, que reduce la
  memoización manual, y se adopta solo si no da problemas.
- **React Aria Components** (Adobe, Apache-2.0) como base de los componentes interactivos:
  `Tree`, `Tabs`, `ListBox`, `GridList`, `ComboBox` (para la paleta), `Menu`, `Dialog`,
  `Tooltip` y `Virtualizer` en colecciones grandes. Se estilizan **solo** con nuestros
  tokens: variables CSS y los atributos `data-*` de estado que expone React Aria
  (`data-focus-visible`, `data-selected`, etc.).
- **Estilos:** CSS Modules más variables CSS generadas desde `tokens.json`. Sin framework de
  utilidades, para que todo valor pase por un token (RNF-09).
- **CodeMirror 6** envuelto en un componente React propio (sin wrappers de terceros), con
  tema y extensiones propias.
- **Estado:** estado local y contexto por defecto, más un store ligero (Zustand, MIT) para el
  estado global de navegación, pestañas y proyecto. Se confirma en S1-07.

## Resto del stack

- **electron-vite** (build de main, preload y renderer) y **electron-builder** (empaquetado).
- **npm** como gestor de paquetes (pnpm complica `electron-builder` por cómo organiza
  `node_modules`).
- **Node 24 LTS** fijado en `.nvmrc`. ⚠️ El Node 20.19 instalado en el equipo está **fuera
  de soporte desde abril de 2026**.
- Electron: la **última versión estable** al iniciar el Sprint 1, fijada; se actualiza con un
  PR dedicado.
- Iconos: un conjunto con licencia permisiva (por ejemplo Lucide, ISC), adaptado al design
  system. Se decide en el design system.
- Tests: Vitest con Testing Library (unitarios y de componentes), Playwright para Electron
  (e2e y capturas) y axe-core (accesibilidad).

## Consecuencias

- (+) Accesibilidad y teclado de los componentes complejos resueltos por una biblioteca
  probada: baja el riesgo R-8 y el esfuerzo de S1-09 y S2-05/06.
- (+) El aspecto sigue dependiendo al 100 % de nuestros tokens: React Aria no trae estilos.
- (−) Hay que vigilar el rendimiento del árbol con más de 50 000 nodos: se usa `Virtualizer`
  de React Aria, y si no llega a RNF-04, una lista virtualizada propia con
  `@tanstack/react-virtual` y roles ARIA hechos a mano.
- (−) Dos modelos de componentes conviven (React y la vista de CodeMirror): la frontera es un
  único componente `CodeView` con una API imperativa y explícita.
