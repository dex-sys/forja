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

## Implementación (S1-12, 2026-12-17)

- **Módulos:** `./gradlew :server:jre` ejecuta `jdeps --print-module-deps` sobre los jars que
  se distribuyen y enlaza con `jlink` el JDK del *toolchain* (Temurin 25 en CI). Hoy salen
  `java.base`, `java.desktop`, `java.sql` y `jdk.unsupported`, más sus dependencias: **58 MB**.
  Una dependencia nueva cambia la lista sola, sin mantenerla a mano.
- **Java de la app empaquetada:** siempre el JRE incluido (`resources/engine/jre`), nunca el del
  sistema ni `JAVA_HOME`. Solo `FORJA_JAVA` lo sustituye, para diagnosticar. Tampoco le llegan `JAVA_TOOL_OPTIONS`,
  `_JAVA_OPTIONS` ni `JDK_JAVA_OPTIONS` (#200): un agente que ese JRE no trae le impediría arrancar. En desarrollo no
  cambia nada.
- **Empaquetado:** electron-builder con el Electron que ya instala y comprueba
  `scripts/ensure-electron.mjs`. Los *bundles* son autocontenidos y no se distribuye
  `node_modules`. *Fuses* de Electron: sin `ELECTRON_RUN_AS_NODE`, sin `NODE_OPTIONS`, sin
  `--inspect` y la app solo se carga desde su asar.
- **Licencias:** el paquete lleva `resources/licenses/` con la licencia y el NOTICE de Forja, los
  avisos de los paquetes npm que van en los *bundles* (se generan a partir de lo que de verdad
  se empaqueta), el NOTICE de jadx y los avisos de las bibliotecas del motor. La compilación del
  motor falla si distribuye una biblioteca que no figura en ellos. El JRE lleva su carpeta
  `legal/` (GPLv2 con la Classpath Exception).
- **Código fuente del JRE (#170, 2026-12-28):** la GPLv2 pide el de la compilación exacta que se
  distribuye. `:server:jre` apunta en `jre/release` de qué Temurin sale, `JRE-SOURCE.txt` lo dice
  dentro del paquete y `scripts/release/jre-source.mjs` baja el archivo de Adoptium, comprueba su
  SHA-256 y lo adjunta a la release (unos 120 MB). En un PR solo se comprueba que existe. Con un
  Java que no sea Temurin, ese paso falla: ese paquete no se puede distribuir.
- **Lo que añade electron-builder al AppImage (#170):** metía seis bibliotecas (`libindicator`,
  `libappindicator`, `libgconf-2`, `libnotify`, `libXss`, `libXtst`) con las que Electron no enlaza.
  No hay opción para quitarlas: `packaging/after-pack.cjs` le da una copia de sus herramientas sin
  ellas. Lo que arranca el AppImage (AppImageKit, squashfuse, liblzma, `AppRun`) está en los avisos.
  `scripts/check-appimage.mjs`, dentro de `npm run dist`, falla si aparece un fichero o un binario
  que no sea de la app, de Electron, del JRE o de ese arranque.
- **Comprobación en CI:** el AppImage abre un APK en un contenedor Debian 13 sin Java y dentro
  de `unshare -rn`, con nftables contando cualquier intento de conexión
  (`app/scripts/release/`).

## Formatos de paquete (S3-09, 2026-12-24)

- **AppImage** (electron-builder) y **.deb** (`app/scripts/deb.mjs`, con `dpkg-deb`). Los dos salen
  de la misma carpeta `release/linux-unpacked`, con el mismo motor y el mismo JRE.
- **No se usa el destino `deb` de electron-builder:** descarga fpm de GitHub al compilar y su
  `postinst` deja `chrome-sandbox` SUID root. El nuestro no descarga nada y no instala nada SUID.
- **AppArmor:** el perfil que permite `userns` se copia a `/etc/apparmor.d/io.github.dex-sys.forja` en el
  `postinst`, solo si existe `abi/4.0`, y se borra al desinstalar. Si AppArmor 4 llega después, al
  actualizar la distribución, un *trigger* de dpkg lo copia entonces. El nombre es largo para no pisar un
  perfil `forja` que el usuario haya escrito para el AppImage. No va como *conffile* en `/etc`: AppArmor 3
  (Debian 12, Ubuntu 22.04) no entiende la sintaxis y un perfil que no entiende hace fallar su servicio.
- **Dependencias:** la lista de `Depends` se saca a mano de las entradas `NEEDED` de los binarios
  (`app/scripts/deb-control.mjs`). Hay que repasarla al subir de versión Electron o el JDK; la CI
  instala el paquete en un Debian 13 limpio.

