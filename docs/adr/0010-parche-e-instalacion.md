# ADR-0010 · Parchear un APK con objection e instalarlo con adb

- **Estado:** **Decidido por el equipo** por encargo del PO (2026-12-24). Se implementa en el Sprint 6 y se
  confirma en su planning
- **Relacionado:** RF-62, RF-63, RNF-16, RNF-18, R-17, R-18; [ADR-0008](0008-frida-en-forja.md),
  [ADR-0009](0009-proyecto-con-scripts.md)

## Contexto

Sin root, Frida necesita ir dentro de la app: el *gadget*. El PO pide integrar el parche automático con
`objection` y la instalación con `adb`.

## Decisión

### 1. Se usa el `objection` del usuario, como programa aparte

Es GPL-3.0: Forja lo ejecuta, pero no lo incluye ni copia su código. Necesita además `apktool`, `aapt`,
`zipalign` y `apksigner`; antes de empezar se dice cuál falta. Hacer el parche nosotros se descarta: sería
mantener otro `objection`.

### 2. `objection`, sin red y sin tocar nada del usuario

`objection` descarga el gadget y busca actualizaciones por su cuenta. Para que no lo haga:

- El gadget de cada arquitectura se consigue una vez: el que `objection` ya tenga descargado, un fichero del
  usuario (`.so` o `.so.xz`) o, si no hay otro, la descarga del
  [ADR-0008](0008-frida-en-forja.md#6-excepción-a-cero-red-rnf-16).
- Forja le prepara una carpeta propia con ese gadget y le indica siempre la versión y la arquitectura.
- Las demás herramientas conservan la carpeta personal de verdad, para que sigan funcionando los scripts que
  el usuario tenga para lanzarlas.
- Trabaja sobre una **copia** del APK. El original no se toca.
- **No se usa un `apktool` con fallos conocidos** que dejen a un APK escribir fuera de su carpeta (#240): hace falta la 2.9.2 o
  posterior, y no valen la 3.0.0 ni la 3.0.1. La 2.7.0 de Debian vale desde la revisión que lo arregla (`-6+deb12u1` o `-7`). Se mira al comprobar las herramientas, y se dice antes de empezar.
- **Se vigila el disco mientras trabaja:** si queda menos de 1 GB libre, el parche se para y se limpia lo que dejó.

### 3. Forja comprueba el resultado, no se fía del mensaje

En las pruebas, `apktool` falló al reconstruir y `objection` dijo igualmente "Signed the new APK": dejó un
APK **sin el gadget**. El parche solo se da por bueno si el APK contiene el gadget elegido (SHA-256), su
configuración y una firma válida. Si no, se dice que ha fallado y se enseña el registro.

### 4. Qué lleva el APK parcheado

- El gadget escucha solo en `127.0.0.1` del móvil. La app arranca con normalidad; "Wait for Forja at start"
  hace que espere, para engancharla desde el primer momento. De serie el gadget **espera** (visto en S5-01), así que Forja
  tiene que escribir su configuración (`on_load: resume`) para que arranque con normalidad. Se comprueba en S5-08.
- "Trust user certificates" es opcional y viene desactivado.
- **Queda firmado con la clave pública de `objection`** y puede llevar un permiso de internet que no tenía.
  El diálogo lo dice, y que es solo para pruebas.

### 5. Instalar con `adb`

- Se elige siempre el móvil, aunque solo haya uno, y se ve cuál es antes de instalar.
- **Forja nunca desinstala por su cuenta.** Si la app ya está con otra firma, Android rechaza la nueva. Forja
  explica que hay que desinstalarla y que **se borran sus datos en el móvil**, y pide confirmarlo con el
  nombre de la app y del móvil a la vista. La pregunta la hace un diálogo del sistema, no la ventana (#240).
- Después ofrece abrir la app y conectarse.
- Instala una copia hecha al elegir el APK: lo que se enseñó es lo que se instala, aunque el fichero cambie.
- El nombre del paquete sale del APK, así que se comprueba antes de ponerlo en ninguna orden. Lo mismo con la pantalla que
  Android dice que abre la app.

### 6. Fuera del Sprint 6

Las apps repartidas en varios APK (*split*), una clave de firma propia y las apps que detectan el parche. Si
el APK es parte de un *split*, se dice antes de empezar.

## Lo que se ha probado (2026-12-24, equipo del PO)

Con objection 1.12.5, apktool 3.0.3 y gadget 17.32.1 para `arm64-v8a`, sobre un APK libre de 7,2 MB:

| Prueba | Resultado |
|---|---|
| Parchear sin red | Sale bien en 16 s. El APK pasa a 22 MB y lleva el gadget y su configuración |
| Parchear con red, contando conexiones | Ninguna |
| Sin tener el gadget de esa arquitectura | Intenta ir a GitHub: Forja lo pide antes de empezar |
| Un APK que `apktool` no sabe reconstruir | `objection` dice que ha ido bien, y no es verdad |

**S5-01 (2026-12-29, emulador con Android 14):** la app parcheada sin red se instala, se abre y admite scripts. Encima de
la original, Android la rechaza (`INSTALL_FAILED_UPDATE_INCOMPATIBLE`), como se esperaba. Se repitió el parche malo que
`objection` da por bueno. Si a `objection` se le cambia la carpeta personal, `apktool` tiene que conservar la suya, o no
arranca.

**S5-08 (2026-12-29, móvil Samsung sin root, Android 14, `arm64-v8a`):** con Frida 17.31.1 y una app de prueba que no es
`debuggable`:

- Parchear desde Forja tarda 7 s. El APK se instala, se abre, el panel dice "Gadget ready" y la terminal responde.
- **"Wait for Forja at start"** hace que la app no dibuje nada hasta que Forja se conecta, y entonces sigue.
- `objection` no intenta ninguna conexión: lo cuenta una prueba con el de verdad. Además, Forja le pone un proxy que no lleva
  a ninguna parte, por si una versión nueva lo intentara.

Lo que hacía `objection` y Forja evita:

| Qué hacía | Qué hace Forja |
|---|---|
| Vaciar la carpeta de *frameworks* de `apktool` del usuario | Le da a `apktool` una carpeta propia, y no deja que vacíe la del usuario |
| Dejar ficheros de Java en `/tmp` al cancelar | Todo va a una carpeta de trabajo, que se borra siempre |
| Poner el gadget de 64 bits en una app que solo trae librerías de 32 | Solo ofrece los procesadores que trae la app. Android busca en una única carpeta: si no, la app perdería sus librerías |
| Exigir `adb` aunque no lo use | No hace falta para parchear |

**S5-09 (2026-12-29, el mismo móvil):** con la app original instalada, Forja parchea, Android rechaza la copia por la firma,
Forja pide confirmación, desinstala, instala, abre y se conecta. Desde la confirmación hasta la sesión pasan unos 5 s.

- `am start` con solo el nombre del paquete no abre la app. Forja pregunta a Android qué pantalla la abre.
- `adb` no instala un fichero que no acabe en `.apk`. La copia de Forja siempre acaba así.
- Solo se ofrece desinstalar tras un rechazo por la firma o por ser una versión anterior. Si el mensaje de Android nombra otro
  paquete, no se ofrece: se borrarían los datos de una app que no estorba.
- Todas las apps con gadget escuchan en el mismo puerto. Si ya hay otra abierta, se dice en vez de conectarse a ella.
- `adb` desinstala la app para todos los usuarios del móvil, también de un perfil de trabajo.

La CI no tiene `objection` ni `apktool`: allí se prueba con unos simulados, y con los de verdad en el equipo del desarrollador.

**Un solo proceso (#260).** `objection` pone el gadget en la primera pantalla: lo que el Manifest lleva a otro proceso
(`android:process`) no lo carga. Si el APK tiene algo así, Forja ofrece quitar ese atributo antes de montarlo, y no da el
resultado por bueno si queda alguno. Un servicio con `isolatedProcess` sigue aparte.

## Consecuencias

- (+) Sirve para un móvil sin root, sin salir de Forja.
- (−) Depende de cinco programas del usuario y de sus versiones (R-17). La comprobación del resultado evita
  dar por bueno un parche roto.
- (−) Algunas apps comprueban su firma y no arrancarán parcheadas (R-18).
