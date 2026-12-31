<p align="center"><img src="docs/img/principal.png" alt="Forja con un APK abierto: árbol de clases, código Java decompilado y panel de usos" width="860"></p>

# Forja

**Frontend de escritorio para el descompilador de Android [jadx](https://github.com/skylot/jadx),
pensado para leer y navegar cómodamente y para usarse con el teclado.** 100 % local y sin
telemetría.

> **Estado:** séptima versión, [v0.5.1](https://github.com/dex-sys/forja/releases/tag/v0.5.1), de seguridad: además de leer y navegar
> el código, rastrear un dato y ver grafos de flujo y de llamadas, se renombra, se importan los nombres y comentarios de
> jadx-gui, hay ajustes, resumen del APK y paleta de comandos, y se usa Frida sin salir de ella. La 1.0.0 está en pruebas: su candidata es la `v1.0.0-rc.1`.
>
> **¿Empiezas ahora?** La [guía](docs/guia.md) va de la instalación a un primer análisis, y explica cómo usar Frida.

## Qué es

Forja usa `jadx-core` como motor (en un proceso JVM hijo) y le pone encima una interfaz
Electron cuidada:

- **Lector:** árbol de clases, Java decompilado con resaltado semántico, ir a definición,
  usos (xrefs), búsqueda global, smali y recursos (AndroidManifest, strings).
- **Workbench de ingeniería inversa:** renombrar con persistencia, proyectos, marcadores,
  notas, "copiar como hook de Frida" y los scripts de Frida del proyecto, que se cargan y recargan en la app abierta, con una terminal para hablar con ella. En un emulador o con root, Forja arranca `frida-server` por ti; sin root, mete el gadget de Frida en una copia del APK con `objection`, la instala en el móvil con `adb` y la abre.

No reimplementa ningún descompilador: todo el análisis lo hace jadx.

## Descargar y ejecutar

Para Linux x86_64 (se prueba en Debian 13; el `.deb`, también en Ubuntu 24.04 y 26.04). Cada [release](https://github.com/dex-sys/forja/releases)
publica un paquete `.deb`, el AppImage, `SHA256SUMS` y una atestación de procedencia de GitHub.
No hace falta tener Java: los dos llevan el suyo. El `.deb` existe desde la 0.3.0.

### Paquete .deb (Debian, Ubuntu)

```sh
# Integridad y procedencia (con --ignore-missing basta con haber bajado este fichero)
sha256sum --ignore-missing -c SHA256SUMS
gh attestation verify forja_<versión>_amd64.deb --repo dex-sys/forja

sudo apt install ./forja_<versión>_amd64.deb   # con ./ delante: apt instala también sus dependencias
sudo apt remove forja                          # desinstalar
```

Forja aparece en el menú de aplicaciones y como orden `forja` (`forja app.apk`). Con clic derecho
sobre un `.apk`, "Abrir con" ofrece Forja. La instalación no la hace predeterminada: eso se elige
en el escritorio. En Ubuntu 23.10 y posteriores el paquete instala un perfil de AppArmor
(`/etc/apparmor.d/io.github.dex-sys.forja`) que le permite usar el *sandbox* de Chromium. Si
actualizas la distribución desde una versión anterior, se crea al llegar el AppArmor nuevo.

### AppImage

```sh
# Integridad: el fichero es el publicado…
sha256sum --ignore-missing -c SHA256SUMS
# …y lo compiló el workflow de release de este repositorio, a partir de su código.
gh attestation verify Forja-0.5.1-x86_64.AppImage --repo dex-sys/forja

chmod +x Forja-0.5.1-x86_64.AppImage
./Forja-0.5.1-x86_64.AppImage              # o, con un fichero: ./Forja-…AppImage app.apk
```

`gh attestation` necesita GitHub CLI 2.49 o posterior, y Debian 13 trae la 2.46: instala la del
[repositorio oficial de GitHub CLI](https://github.com/cli/cli/blob/trunk/docs/install_linux.md).
Pide además haber iniciado sesión con cualquier cuenta de GitHub (`gh auth login`).
`sha256sum` funciona con lo que trae el sistema.

A partir de la 0.4.0, cada release adjunta también el código fuente del Java que incluye
(`OpenJDK…-jdk-sources_….tar.gz`). Es el archivo de Eclipse Adoptium, sin tocar: está en
`SHA256SUMS`, y no lleva la atestación porque no lo compilamos nosotros.

Forja no se conecta a nada por su cuenta. Solo sale a internet para descargar `frida-server` o el gadget de Frida, desde la
pestaña Frida y si pulsas el botón que lo dice. Antes de publicarse, cada release abre un APK en un Debian 13 sin
Java y sin red, con el AppImage y con el `.deb` instalado, y la publicación se cancela si algo
intenta conectarse ([`app/scripts/release`](app/scripts/release)).

**Si no arranca** (lo de FUSE es solo del AppImage, y el `.deb` ya trae su perfil de AppArmor):
- *"AppImages require FUSE to run"*: instala `libfuse2t64`, o ejecútalo con
  `--appimage-extract-and-run`.
- *"Forja needs the Chromium sandbox"*: Forja enseña código de APKs que no son de fiar, así
  que solo funciona dentro del *sandbox* de Chromium, y este necesita *user namespaces* sin
  privilegios. Debian 13 los permite por defecto. Ubuntu 24.04 y posteriores los restringen
  con AppArmor: el AppImage añade entonces `--no-sandbox` por su cuenta, y Forja se niega a
  arrancar así. La solución es un perfil de AppArmor para Forja que permita `userns`, como el
  que Ubuntu trae para otras apps Electron en `/etc/apparmor.d/`. Desactivar la restricción
  para todo el sistema (`kernel.apparmor_restrict_unprivileged_userns=0`) también funciona,
  pero debilita todo el sistema.

## Documentación

Toda la documentación del proyecto está en español, en [`docs/`](docs/README.md):

| | |
|---|---|
| [**Guía**](docs/guia.md) | Instalar, primer análisis, Frida y límites conocidos |
| [Visión](docs/00-vision.md) | Problema, principios y criterios de éxito |
| [Requisitos](docs/01-requisitos.md) | RF y RNF numerados |
| [Arquitectura](docs/02-arquitectura.md) y [ADRs](docs/adr/) | Puente JSON-RPC por stdio, React + CodeMirror 6, JRE con jlink |
| [Backlog](docs/03-backlog.md) y [plan de sprints](docs/04-plan-sprints.md) | Historias, DoR, DoD y riesgos |
| [Design system](docs/design-system/README.md) | Tokens, maquetas y estados |

**¿Has encontrado un fallo de seguridad?** Avisa en privado: [SECURITY.md](SECURITY.md).

## Estructura

```
/engine   Motor JVM sobre jadx-core (Gradle)          · Sprint 1
/app      Aplicación Electron (React + CodeMirror 6)  · Sprint 1
/docs     Visión, requisitos, ADRs, design system, sprints
/.github  Plantillas de issue y PR, workflows de CI
```

## Desarrollo

Requisitos: **JDK 25**, **Node 24 LTS** (versión en [`.nvmrc`](.nvmrc)) y `unzip`. Gradle no hace
falta: el motor trae su wrapper.

```sh
# Motor: formato (Spotless), compilación y tests; installDist deja los jars donde la app los
# busca en desarrollo (engine/server/build/install/forja-engine/lib)
cd engine && ./gradlew build installDist

# App: dependencias, comprobaciones y ventana de desarrollo
cd app
npm ci                  # .npmrc impide que los paquetes de terceros ejecuten scripts
npm run lint && npm run typecheck && npm test
npm run dev             # instala el binario de Electron si falta y abre la app
```

`npm run dev` instala Electron con [`app/scripts/ensure-electron.mjs`](app/scripts/ensure-electron.mjs).
En CPUs sin AVX2, el extractor oficial cae con SIGILL; en ese caso el script descarga el mismo zip,
verifica su checksum y lo descomprime con `unzip` (riesgo R-11).

La CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) ejecuta lo mismo en cada PR y en
cada push a `main`.

## Cómo se trabaja

- `main` siempre se puede ejecutar. Hay una rama por historia (`feat/s1-09-class-tree`) y
  los cambios entran **solo por Pull Request**, con la checklist de la Definition of Done.
- Commits con [Conventional Commits](https://www.conventionalcommits.org/).
- Milestones = sprints. Release etiquetada al cerrar cada sprint.

## Licencia y atribución

[Apache-2.0](LICENSE). Forja es un proyecto independiente: **no está afiliado al proyecto
jadx ni respaldado por él**. jadx es © Skylot y colaboradores, Apache-2.0. Ver
[NOTICE](NOTICE).
