<h1 align="center">Forja</h1>

<p align="center"><b>Analiza apps de Android sin soltar el teclado:</b><br>
lee su código con <a href="https://github.com/skylot/jadx">jadx</a>, sigue un dato por él y compruébalo en la app abierta con Frida.</p>

<p align="center">
<a href="https://github.com/dex-sys/forja/releases/latest"><b>Descargar</b></a> ·
<a href="docs/guia.md"><b>Guía</b></a> ·
<a href="CHANGELOG.md">Novedades</a> ·
<a href="SECURITY.md">Seguridad</a>
</p>

<p align="center"><img src="docs/img/principal.png" alt="Forja con un APK abierto: árbol de clases, código Java decompilado y panel de usos" width="860"></p>

*Forja is a keyboard-first desktop app for Linux to read, trace and hook Android apps, built on jadx. The interface is in
English; the documentation, in Spanish.*

- **Local.** Sin telemetría ni cuentas. Solo sale a internet para bajar Frida, y si pulsas el botón que lo dice.
- **Con teclado.** Todo tiene atajo o está en la paleta de comandos (`Ctrl+Shift+P`).
- **Lista para usar.** Lleva su propio Java. Para Linux x86_64.

> La 1.0.0 está en pruebas. La candidata está en [releases](https://github.com/dex-sys/forja/releases), como versión preliminar.

## Qué puedes hacer

### Leer una app

Código Java con colores según lo que es cada nombre, y el smali a un atajo. Ir a la definición, ver quién usa cada cosa y buscar en
nombres, código y recursos. Un resumen enseña permisos, firma y componentes exportados. Abre
APK, AAB, DEX, JAR y apps repartidas en varios APK, y lee los bundles Hermes de React Native.

### Seguir un dato

¿De dónde viene esta URL? ¿Adónde va esta contraseña? Forja dibuja por qué funciones pasa el valor, y separa lo seguro de lo
posible. Hay además grafos de flujo de un método y de quién llama a quién.

<p align="center"><img src="docs/img/rastreo.png" alt="Rastreo de una dirección web: las funciones por las que pasa hasta la conexión" width="760"></p>

### Dejar tu trabajo escrito

Renombra lo ofuscado, y cambia en todo el proyecto. Añade notas y marcadores. Todo se guarda en un proyecto, y se
pueden traer los nombres y comentarios que ya tenías en jadx-gui.

### Probarlo con Frida

Convierte un método en un hook desde el código, cárgalo en la app y cámbialo sobre la marcha, con consola y terminal. En un
emulador o un móvil con root, Forja arranca `frida-server`. Sin root, mete Frida en una copia del APK y la instala.

<p align="center"><img src="docs/sprints/screens/sprint-6/s5-06-session.png" alt="Sesión de Frida: un script que acepta cualquier PIN, cargado en una app de prueba, y su consola" width="760"></p>

## Descargar y ejecutar

Baja el paquete y `SHA256SUMS` de la [última versión](https://github.com/dex-sys/forja/releases/latest).

**Debian 13 o Ubuntu 24.04 y posteriores:**

```sh
sha256sum --ignore-missing -c SHA256SUMS
sudo apt install ./forja_<versión>_amd64.deb
forja                      # o: forja app.apk
```

**Otras distribuciones:**

```sh
sha256sum --ignore-missing -c SHA256SUMS
chmod +x Forja-<versión>-x86_64.AppImage
./Forja-<versión>-x86_64.AppImage
```

- **¿No arranca?** Casi siempre es FUSE o el *sandbox* de Chromium: [qué hacer](docs/guia.md#si-no-arranca).
- **¿Quieres comprobar de dónde sale el paquete?** Cada uno lleva una
  [atestación de procedencia](docs/guia.md#comprobar-de-dónde-sale-el-paquete).

Después, sigue el [primer análisis](docs/guia.md#tu-primer-análisis) de la guía con una app libre.

## Antes de fiarte

- **El Java es una reconstrucción** de jadx, y a veces se equivoca. Si algo no cuadra, mira el smali.
- **El rastreo no lo ve todo.** Que no salga un camino no demuestra que no exista.
- **Usa Frida solo con apps que puedas analizar,** y en un móvil de pruebas.

El resto, en los [límites conocidos](docs/guia.md#límites-conocidos). ¿Has encontrado un fallo de seguridad? Avisa
[en privado](SECURITY.md).

## Documentación

| | |
|---|---|
| [Guía](docs/guia.md) | Instalar, primer análisis y Frida |
| [Compatibilidad](docs/compatibilidad.md) y [rendimiento](docs/rendimiento.md) | Qué se promete entre versiones, y tiempos medidos |
| [Arquitectura](docs/02-arquitectura.md) y [decisiones](docs/adr/) | Cómo está hecha y por qué |
| [Todo lo demás](docs/README.md) | Visión, requisitos, sprints y sistema de diseño |

## Desarrollo

Forja no decompila: eso lo hace `jadx-core`, en un proceso Java aparte con el que habla la ventana.

```
/engine   Motor JVM sobre jadx-core (Gradle)
/app      Aplicación Electron (React + CodeMirror 6)
/docs     Visión, requisitos, ADRs, design system, sprints
/.github  Plantillas de issue y PR, workflows de CI
```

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

### Cómo se trabaja

- `main` siempre se puede ejecutar. Hay una rama por historia (`feat/s1-09-class-tree`) y
  los cambios entran **solo por Pull Request**, con la checklist de la Definition of Done.
- Commits con [Conventional Commits](https://www.conventionalcommits.org/).
- Milestones = sprints. Release etiquetada al cerrar cada sprint.

## Licencia y atribución

[Apache-2.0](LICENSE). Forja es un proyecto independiente: **no está afiliado al proyecto
jadx ni respaldado por él**. jadx es © Skylot y colaboradores, Apache-2.0. Ver
[NOTICE](NOTICE).
