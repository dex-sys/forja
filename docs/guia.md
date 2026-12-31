# Guía de Forja

Para instalar Forja, hacer un primer análisis y usarla con Frida. La interfaz está en inglés, así que los nombres de botones
y menús van como salen en pantalla.

- [Instalar](#instalar)
- [Tu primer análisis](#tu-primer-análisis)
- [Usar Frida](#usar-frida)
- [Cuándo sale Forja a la red](#cuándo-sale-forja-a-la-red)
- [Límites conocidos](#límites-conocidos)

## Instalar

Hace falta un Linux x86_64. No hace falta Java: Forja lleva el suyo. Descarga el paquete y `SHA256SUMS` de la
[última versión](https://github.com/dex-sys/forja/releases/latest).

**En Debian 13 o Ubuntu 24.04 y posteriores, usa el `.deb`:**

```sh
sha256sum --ignore-missing -c SHA256SUMS
sudo apt install ./forja_<versión>_amd64.deb
forja
```

Para actualizar, instala el `.deb` nuevo del mismo modo. Para quitarla, `sudo apt remove forja`; tus proyectos no se tocan.

**En otras distribuciones, el AppImage:**

```sh
sha256sum --ignore-missing -c SHA256SUMS
chmod +x Forja-<versión>-x86_64.AppImage
./Forja-<versión>-x86_64.AppImage
```

El `.deb` pone Forja en el menú de aplicaciones y en el "Abrir con" de los `.apk`, sin hacerla predeterminada. En Ubuntu instala
también un perfil de AppArmor (`/etc/apparmor.d/io.github.dex-sys.forja`), que le permite usar el *sandbox* de Chromium.

### Si no arranca

| Qué dice | Qué hacer |
|---|---|
| `AppImages require FUSE to run` | `sudo apt install libfuse2t64`, o ejecútalo con `--appimage-extract-and-run` |
| `Forja needs the Chromium sandbox` | En Ubuntu, usa el `.deb`, que trae el permiso que falta |

**Por qué hace falta el *sandbox*:** Forja enseña código de APK que no son de fiar, así que no arranca sin él. El *sandbox*
necesita *user namespaces* sin privilegios. Debian 13 los permite; Ubuntu 24.04 y posteriores los restringen con AppArmor.

Si en Ubuntu prefieres el AppImage, crea un perfil de AppArmor que le permita `userns`, como los que trae el sistema para otras
apps en `/etc/apparmor.d/`. Quitar la restricción a todo el equipo (`kernel.apparmor_restrict_unprivileged_userns=0`) también
funciona, pero lo deja menos protegido.

### Comprobar de dónde sale el paquete

`SHA256SUMS` dice que el fichero llegó entero. La atestación dice además que lo compiló GitHub con el código de este repositorio:

```sh
gh attestation verify forja_<versión>_amd64.deb --repo dex-sys/forja
```

Sirve igual para el AppImage. Hace falta GitHub CLI 2.49 o posterior, con la sesión iniciada (`gh auth login`). Debian 13 trae la
2.46: instala la del [repositorio oficial](https://github.com/cli/cli/blob/trunk/docs/install_linux.md).

Antes de publicarse, cada versión abre un APK en un Debian 13 sin Java y sin red, y la publicación se cancela si algo intenta
conectarse ([`app/scripts/release`](../app/scripts/release)).

Cada una adjunta también el código fuente del Java que incluye (`OpenJDK…-jdk-sources_….tar.gz`), de Eclipse Adoptium. No lleva
atestación, porque no lo compilamos nosotros.

## Tu primer análisis

El ejemplo es [Binary Eye](https://f-droid.org/packages/de.markusfisch.android.binaryeye/), un lector de códigos QR libre. La
pregunta: **¿manda a algún sitio lo que escaneas?** Su código está ofuscado, como el de casi cualquier app.

Los nombres de clases de esta guía son los de la
[versión 184](https://f-droid.org/repo/de.markusfisch.android.binaryeye_184.apk); en otra serán distintos. Si ese enlace ya no va,
F-Droid la habrá pasado a su [archivo](https://f-droid.org/archive/de.markusfisch.android.binaryeye_184.apk). Su SHA-256 es
`6995b9a4242ea54141ac0a31a8b933a764c84d64e45d6082a33d7d808fdabedb`.

Si te pierdes: `F1` enseña todos los atajos y `Ctrl+Shift+P`, todas las acciones. Todo está también en los menús.

### 1. Abrir

`Ctrl+O` y elige el APK, o arrástralo a la ventana. A la izquierda queda el árbol de paquetes y ficheros. El menú **View** lleva
al resumen del APK: permisos, firma y componentes.

### 2. Buscar

Una app que usa la red suele llamar a `openConnection`. Pulsa `Ctrl+Shift+F`, escríbelo y pulsa `Enter`. La primera búsqueda
tarda unos segundos, porque hay que decompilarlo todo.

![Búsqueda de openConnection: cuatro resultados, todos en la clase u81](img/buscar.png)

Todo está en una clase, `u81`. Baja con `↓` hasta `new URL(str).openConnection()` y pulsa `Enter`.

### 3. Rastrear un dato

¿De dónde viene esa dirección? Pon el cursor en el `str` de la línea y pulsa `Ctrl+Shift+T`. Forja dibuja por qué funciones
pasa el valor. Elige **Comes from** y quita **Possible paths** para quedarte con lo seguro.

![Rastreo de str hacia atrás: la función f de u81 recibe el valor desde t81](img/rastreo.png)

Con las flechas se va de una función a otra, y `Enter` abre su código. La dirección llega desde `t81`, que se crea en el método
`h` de `u81`. Ahí se lee que, si nadie da una dirección, se usa `sf.b.H`: un campo de los ajustes.

### 4. Renombrar y anotar

Vuelve a `u81` por su pestaña, o con `Alt+←` hasta llegar. Ya sabes qué hace `f`, así que ponle nombre: cursor encima, `N`, `openUrl` y `Enter`. Cambia en todo
el proyecto. Con `;` dejas una nota en la línea.

![El método ya se llama openUrl, y la caja de la nota está abierta](img/nota.png)

`Ctrl+Z` deshace nombres, notas y marcadores.

### 5. Ver quién lo usa

Cursor en `h` y `Shift+F12`: sus usos. Uno está en `dk`, justo después de escanear.

![Usos de h: la llamada en dk va dentro de una condición sobre los ajustes G y H](img/principal.png)

Solo se llama si `k01Var.G` está activo y `k01Var.H` no está vacío. `F12` sobre `H` lleva a su clase. Busca ahí `send_scan` con `Ctrl+F`:
los ajustes se llaman `send_scan_active` y `send_scan_url`.

**Respuesta:** por este camino, Binary Eye solo manda lo escaneado si activas esa opción y escribes una dirección. Añade también un
`deviceId`, que sale de otro ajuste.

### 6. Guardar

`Ctrl+S` guarda un fichero `.forja` con tus nombres, notas, marcadores, pestañas y scripts de Frida. Se abre como
un APK.

**Para llevarte el trabajo a otro equipo, copia dos cosas juntas:** ese fichero y el APK.

Si abres un proyecto de una versión anterior (un `.forja.json` con una carpeta al lado), Forja te pregunta si lo pasa a un solo
fichero. Puedes decir que no y seguir como estaba.

### Para seguir

| Atajo | Qué hace |
|---|---|
| `Ctrl+N` | Ir a una clase o un símbolo por su nombre |
| `F12` | Ir a la definición |
| `Alt+←` y `Alt+→` | Atrás y adelante |
| `Ctrl+Shift+S` | Cambiar entre Java y smali |
| `Espacio` | Grafo de flujo del método |
| `Ctrl+Shift+G` | Grafo de quién llama a quién |
| `Ctrl+Shift+L` | Tabla de textos de la app |
| `Ctrl+Shift+H` | Copiar el método como hook de Frida |

## Usar Frida

Forja no trae Frida: usa la de tu equipo. **Hazlo solo con apps que puedas analizar, y en un móvil de pruebas.** Un script puede
cambiar o borrar datos de la app.

En el equipo:

```sh
sudo apt install adb pipx
pipx install frida-tools      # trae Frida
frida --version               # tiene que ser la 17 o posterior
```

En el móvil, activa la depuración por USB. Luego abre **View → Frida**: el panel dice qué falta y cómo arreglarlo.

| Tienes | Qué hace Forja | Qué necesitas además |
|---|---|---|
| Un emulador con root | **Start frida-server** lo copia, lo arranca y lo para al terminar | Una imagen sin Google Play: las que lo llevan no dan root |
| Un móvil con root | Lo mismo; el móvil te pedirá permiso | Permitir root a «Shell» en la app que lo gestiona |
| Un móvil sin root | **Patch the APK…** mete Frida en una copia de la app. Después, **Install…** la pone en el móvil y **Open and attach** la abre | Las herramientas de abajo |

### Sin root

```sh
pipx install objection
sudo apt install aapt apktool apksigner zipalign
```

El `apktool` de Debian 13 y de Ubuntu 24.04 vale. En otras hace falta el [2.9.2 o posterior](https://apktool.org/docs/install),
salvo el 3.0.0 y el 3.0.1. Los demás tienen un fallo de seguridad, y Forja se niega a usarlos.

- La copia va firmada con otra clave, así que Android no la instala sobre la original. Hay que desinstalar esa antes, **y se
  pierden sus datos.** Forja pregunta siempre.
- Una app que comprueba su propia firma puede no arrancar.
- No sirve todavía con apps repartidas en varios APK, como muchas de Google Play. Leerlas sí se puede.

### Un script

1. En el panel, elige la app y pulsa **Open** o **Attach**.
2. En el código, con el cursor en un método, abre el menú con `Shift+F10` y añade su hook a un script.
3. En la pestaña Frida, `Ctrl+Enter` carga el script. Si lo cambias, púlsalo otra vez: hasta entonces la app sigue con el anterior.

Debajo están la consola, con lo que dice la app, y una terminal para probar JavaScript dentro de ella. Los scripts se guardan
dentro del proyecto. Para editar uno con otro programa, pulsa el botón de la carpeta que hay encima: te enseña dónde está mientras
el proyecto siga abierto. **Si te pasan un proyecto con scripts, léelos antes:** Forja no los carga sin tu permiso.

**Si un hook no dice nada,** casi siempre es por una de estas dos cosas:

- **La app ya llamó al método antes de cargar el script.** Es lo normal en lo que pasa al abrir una pantalla. Deja encendido
  **Load when attached** y usa **Restart**. En un APK parcheado, parchéalo con **Wait for Forja at start**.
- **La clase corre en otro proceso de la app.** El propio hook lo dice en sus primeras líneas. Con `frida-server`, elige ese
  proceso (`com.ejemplo.app:otro`) en la lista de apps, pulsa **Wait for it** y abre esa pantalla en el móvil. En un APK
  parcheado, deja encendido **Keep the app in one process** al parchearlo.

## Cuándo sale Forja a la red

Nunca por su cuenta: no hay telemetría, ni avisos de versión nueva, ni se envía nada de lo que analizas. Solo sale en un caso, y
porque pulsas un botón que lo dice: descargar `frida-server` o el gadget de Frida desde github.com. También puedes elegir un fichero
que ya tengas.

`adb`, Frida y `objection` son programas aparte. Forja los usa solo con el panel de Frida abierto.

## Límites conocidos

- **El Java es una reconstrucción.** Lo hace jadx, y a veces se equivoca o no puede. Si algo no cuadra, mira el smali.
- **El rastreo no lo ve todo.** Se para en la reflexión y en las llamadas con demasiadas respuestas posibles, y lo dice. Que no salga
  un camino no demuestra que no exista.
- **Muy grandes, algo más lentas.** En una app de 30.000 clases, la primera búsqueda en el código tarda unos minutos; las
  siguientes, segundos. Las medidas, en [rendimiento](rendimiento.md).
- **Pausas muy cortas.** Al abrir un paquete grande, filtrar el árbol o quitar el filtro, la ventana puede pararse un momento,
  casi siempre menos de una décima de segundo. Y un APK pequeño o mediano tarda en abrirse algo más que con jadx solo: entre 0,3 y 0,7 s en los que medimos.
- **Solo Linux x86_64.** Se prueba en Debian 13.
- **Las apps repartidas en varios APK** se leen (`.apks`, `.apkm`, `.xapk`), pero no se parchean ni se instalan desde Forja.
- **Las pestañas de grafos** no se guardan con el proyecto.

¿Algo falla? [Cuéntalo](https://github.com/dex-sys/forja/issues/new/choose). Si es de seguridad, [en privado](../SECURITY.md).
