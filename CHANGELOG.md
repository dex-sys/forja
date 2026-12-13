# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). El proyecto
sigue [SemVer](https://semver.org/lang/es/). Cada sprint cierra con una release etiquetada.

## [Sin publicar]

### Añadido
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
