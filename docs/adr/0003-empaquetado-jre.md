# ADR-0003 · Empaquetado del JRE: jlink (Temurin 25) más caché AOT

- **Estado:** **Aceptado** (PO, 2026-12-12)
- **Relacionado:** RNF-06, RNF-13, RNF-19

## Contexto

El usuario no debe necesitar Java instalado y el arranque debe ser rápido. `jadx-core`
compila con target **Java 11**, así que funciona con cualquier JRE moderno. En el equipo de
desarrollo está OpenJDK 25.

## Opciones

| Opción | Tamaño aprox. | A favor | En contra |
|---|---|---|---|
| **A. JRE mínimo con `jlink`** (módulos que calcule `jdeps`) | 45–60 MB | Autocontenido, reproducible y pequeño | Hay que mantener la lista de módulos (automatizable) |
| B. Exigir Java en el sistema | 0 | Paquete mínimo | Frágil (versiones, `JAVA_HOME`); mala experiencia |
| C. JDK completo incluido | ~300 MB | Trivial | Enorme |
| D. GraalVM `native-image` | 80–150 MB | Arranque casi instantáneo | jadx carga plugins por `ServiceLoader` y usa reflexión; builds lentos y que consumen mucha memoria; riesgo alto → **spike futuro**, no ahora |

## Decisión

**Opción A.** En CI, **Eclipse Temurin 25 (LTS)** y `jlink --strip-debug --no-man-pages
--no-header-files --compress=zip-6` con los módulos que dé `jdeps`. Además:

- **Caché AOT del JDK 25** (JEP 483/514/515). **Medido en el spike S1-03:** no mejora la
  disponibilidad del motor (unos 415 ms con y sin ella), pero acelera `load()` y la
  decompilación un 10–15 %. Ocupa 28 MB. **Se aplaza al S3-08** como optimización y no
  entra en el pipeline del S1-12.
- El motor se empaqueta como `engine/lib/*.jar` más un lanzador, dentro de
  `extraResources` de electron-builder: `resources/engine/{jre,lib,aot}`.
- Opciones por defecto de la JVM: `-Xmx` según RNF-07, G1, `-XX:+ExitOnOutOfMemoryError`
  (el main detecta la salida y ofrece reiniciar, RF-53) y `-Djava.awt.headless=true`.
- **En desarrollo** se usa el JDK del sistema (`JAVA_HOME`) o el que ponga Gradle
  (toolchains). No hace falta jlink para `npm run dev`.

## Consecuencias

- (+) AppImage o .deb de unos 180 MB: Electron ~110 MB, JRE ~55 MB y motor ~15 MB.
- (+) El JRE se distribuye bajo GPLv2 + Classpath Exception, lo que está permitido; se
  incluyen su `LICENSE` y `ASSEMBLY_EXCEPTION`.
- (−) Cada actualización del JDK pasa por CI y benchmark.
- **Riesgo conocido de AppImage:** el *sandbox* de Chromium necesita *user namespaces* sin
  privilegios. Debian 13 los tiene activados por defecto, pero se documenta en la guía de
  resolución de problemas.
