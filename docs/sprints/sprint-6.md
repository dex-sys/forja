# Sprint 6: Frida en vivo

> **Hecho, del 2026-12-29 al 2026-12-30.** El PO lo pidió el 2026-12-24, *"sí o sí para el siguiente sprint"*, y encargó al equipo
> tomar las decisiones y documentarlas antes de tocar nada. La planning lo confirma o lo cambia.
>
> **Era el Sprint 5.** El 2026-12-28 el PO puso delante uno de [mantenimiento](sprint-5.md). Las historias conservan su
> número, `S5-01` a `S5-11`.

**Objetivo:** *"Conecto el móvil, arranco Frida o meto el gadget en la app, y manejo mis scripts sin salir de
Forja."*

**Milestone:** [Sprint 6](https://github.com/dex-sys/forja/milestone/5) · **Compromiso:** 60 puntos, y
3 opcionales. Los sprints 3 y 4 se planificaron con 61 y 59.

## Qué se pidió y qué se ha decidido

| Lo que pidió el PO | Decisión | Dónde |
|---|---|---|
| Integrar el motor de Frida | Forja usa **el Frida que ya tiene instalado el usuario**, en un proceso aparte | [ADR-0008](../adr/0008-frida-en-forja.md) |
| Gestionar scripts e interactuar con ellos | Lista, editor, sesión con consola y llamadas a sus funciones. **Ningún script se ejecuta solo** | [ADR-0008](../adr/0008-frida-en-forja.md), S5-05, S5-06 y S5-10 |
| Rediseñar el fichero del proyecto | **El mismo fichero, y una carpeta al lado** con los scripts. Los proyectos de hoy se abren igual | [ADR-0009](../adr/0009-proyecto-con-scripts.md) |
| Cómo lanzar el servidor | Gadget si la app lo lleva; si no, el `frida-server` que ya esté en marcha; si no, **lo arranca Forja con un botón**, con root o en un emulador | [ADR-0008](../adr/0008-frida-en-forja.md) |
| Autoparche con objection | Con el `objection` del usuario, **sobre una copia y comprobando el resultado**. El gadget solo se descarga si no hay otro, con un botón | [ADR-0010](../adr/0010-parche-e-instalacion.md) |
| `adb` para instalar el APK parcheado | Se elige el móvil, y **nunca se desinstala nada sin confirmarlo** | [ADR-0010](../adr/0010-parche-e-instalacion.md) |
| Estado de Frida en el cliente | Nueve estados, cada uno con lo que se puede hacer | [ADR-0008](../adr/0008-frida-en-forja.md) |

## Historias

Los criterios de aceptación de cada una están en su issue.

| Orden | Issue | Historia | Pts | Prio |
|---|---|---|---|---|
| 1 | [#147](https://github.com/dex-sys/forja/issues/147) | S5-01 · Frida en un móvil de verdad, y la maqueta del panel | 3 | M |
| 2 | [#148](https://github.com/dex-sys/forja/issues/148) | S5-02 · El puente con Frida | 8 | M |
| 3 | [#149](https://github.com/dex-sys/forja/issues/149) | S5-03 · Dispositivos y estado de Frida | 5 | M |
| 4 | [#150](https://github.com/dex-sys/forja/issues/150) | S5-04 · El proyecto guarda scripts | 5 | M |
| 5 | [#151](https://github.com/dex-sys/forja/issues/151) | S5-05 · Gestionar scripts de Frida | 8 | M |
| 6 | [#152](https://github.com/dex-sys/forja/issues/152) | S5-06 · Sesión en vivo | 8 | M |
| 7 | [#153](https://github.com/dex-sys/forja/issues/153) | S5-07 · Arrancar frida-server | 5 | M |
| 8 | [#154](https://github.com/dex-sys/forja/issues/154) | S5-08 · Parchear el APK con objection | 8 | M |
| 9 | [#155](https://github.com/dex-sys/forja/issues/155) | S5-09 · Instalar y abrir con adb | 5 | M |
| 10 | [#156](https://github.com/dex-sys/forja/issues/156) | S5-10 · Terminal de Frida, y hablar con un script | 5 | M |
| 11 | [#157](https://github.com/dex-sys/forja/issues/157) | S5-11 · Hooks de una clase o de un rastreo entero | 3 | C |
| Final | — | Release del sprint, que publica el PO | 1 | M |

**Orden de recorte:** solo S5-11. Lo demás es lo que pidió el PO.

**Primero el móvil.** S5-01 va delante porque nada de esto se ha podido probar en un dispositivo.

## Qué hace falta del PO

1. **Un móvil Android conectado, o un emulador.** Con root para S5-07 y sin root para S5-08; vale uno de cada.
2. **Ver la maqueta** del panel de Frida, que se hace en S5-01.

**Ya decidido por el PO (2026-12-24):** la red se admite donde no haya alternativa, como `adb`, el servidor de
Frida y `objection` ([ADR-0008, punto 6](../adr/0008-frida-en-forja.md#6-excepción-a-cero-red-rnf-16)).

## Definition of Ready

| Punto | Estado |
|---|---|
| Criterios comprobables y como mucho 8 puntos por historia | Cumplido |
| Dependencias | Cumplido: el orden de la tabla las respeta |
| Maqueta aprobada | Cumplido: el PO la aprobó el 2026-12-29 |
| Prioridad del PO | Cumplido para lo que pidió; S5-11 es propuesta del equipo |

## Decisiones

| Fecha | Decisión | Descartado y por qué | Cómo se revierte |
|---|---|---|---|
| 2026-12-29 | **Se empieza con el emulador** (decisión del PO) | Esperar al móvil: el PO no lo tiene a mano, y casi todo se puede hacer sin él. S5-07 (con root), S5-08 y S5-09 no se dan por terminadas sin un móvil. S5-07 se cerró después sin él, por decisión del PO | — |
| 2026-12-29 | **El depurador (#222) se aparta** (decisión del PO) | Terminar su spike ahora. Lo aprendido está en la issue | Ponerla en un sprint |
| 2026-12-29 | **La consola es también la terminal de Frida** (lo pidió el PO al ver la maqueta): se escribe cualquier JavaScript y responde la app. S5-10 pasa de 3 a 5 puntos | Solo llamar a las funciones de un script, como estaba escrito: no es la sesión interactiva que se espera de Frida | S5-10 |
| 2026-12-29 | **Los scripts se editan dentro de la pestaña de Frida,** con la lista a la izquierda, como en la maqueta que aprobó el PO | Una pestaña por script, como decía el criterio de S5-05: el editor quedaría lejos de su consola y del dispositivo | Abrir cada script en su pestaña |

## Seguimiento

| Fecha | Issue | Estado | Nota |
|---|---|---|---|
| 2026-12-29 | #147 S5-01 | Hecho. El PO dio el visto bueno a la maqueta, con la terminal que pidió | Probado en un emulador ([ADR-0008](../adr/0008-frida-en-forja.md)). Tres cosas no eran como se había decidido: sin servidor, Frida 17 no da error; una app `debuggable` no necesita root ni parche; y `su -c` no vale en todos los dispositivos. |
| 2026-12-29 | #148 S5-02 | Hecho | El puente funciona con un Frida de verdad: en la CI sobre un proceso normal, y a mano en el emulador. Aún no lo usa ninguna pantalla: lo arrancará el panel (S5-03). |
| 2026-12-29 | #149 S5-03 | Hecho | El panel dice qué hay y qué falta ([sin servidor](screens/sprint-6/s5-03-not-running.png), [con servidor](screens/sprint-6/s5-03-server.png), [app depurable](screens/sprint-6/s5-03-debuggable.png)). Los botones de arrancar, descargar, parchear y conectarse llegan con S5-06, S5-07 y S5-08; "App con gadget, cerrada", con S5-08, que es quien la parchea. |
| 2026-12-29 | #150 S5-04 | Hecho | El proyecto guarda, copia y protege los scripts, y avisa de los que faltan ([aviso](screens/sprint-6/s5-04-missing.png)). Todavía no se crean desde la ventana: la lista y el editor son S5-05. |
| 2026-12-29 | #151 S5-05 | Hecho | La lista y el editor, en la pestaña de Frida ([un hook añadido](screens/sprint-6/s5-05-hook.png), [a qué script](screens/sprint-6/s5-05-choose.png), [leer antes](screens/sprint-6/s5-05-review.png), [cambiado dos veces](screens/sprint-6/s5-05-conflict.png), [borrado](screens/sprint-6/s5-05-deleted.png)). Pedir la lectura ya funciona; quien impide ejecutar un script sin leer es S5-06, que es quien los ejecuta. El editor aún no tiene su propio buscar. |
| 2026-12-29 | #152 S5-06 | Hecho | Sesión en vivo, probada con Frida en el emulador ([elegir](screens/sprint-6/s5-06-choose.png), [en marcha](screens/sprint-6/s5-06-session.png), [en el móvil](screens/sprint-6/s5-06-phone.png), [error](screens/sprint-6/s5-06-error.png), [app cerrada](screens/sprint-6/s5-06-ended.png)). Con dos o más scripts, Frida cerraba la app al abrirla, recargar o desconectarse: Forja lo evita ([ADR-0008](../adr/0008-frida-en-forja.md)). Falta un móvil de verdad. |
| 2026-12-29 | #156 S5-10 | Hecho | La terminal, probada con Frida en el emulador ([completar](screens/sprint-6/s5-10-terminal.png), [a toda altura](screens/sprint-6/s5-10-full.png), [llamar a una función](screens/sprint-6/s5-10-call.png), [dejar de esperar](screens/sprint-6/s5-10-stop.png)). Un cambio sobre la maqueta: los objetos largos salen en varias líneas, sin plegarse. |
| 2026-12-29 | #153 S5-07 | Hecho. El PO lo dio por bueno sin un móvil con root | Arranca y para `frida-server`, probado en el emulador ([la descarga que ofrece](screens/sprint-6/s5-07-offer.png), [descargando](screens/sprint-6/s5-07-downloading.png), [en marcha](screens/sprint-6/s5-07-on.png), [puerto ocupado](screens/sprint-6/s5-07-port.png), [sin root](screens/sprint-6/s5-07-no-root.png), [sin red](screens/sprint-6/s5-07-no-network.png)). No queda ningún proceso ni matando Forja. `su -c` y `adb` como root, probados después en el emulador, el primero con Magisk 31.1 ([en marcha](screens/sprint-6/s5-07-magisk.png), [permiso denegado](screens/sprint-6/s5-07-denied.png)): se para con "Stop", al cerrar Forja y al matarla, y no queda ningún proceso. |
| 2026-12-29 | #154 S5-08 | Hecho | Parchea con `objection`, probado en un móvil sin root: parchear, instalar a mano, abrir y usar la terminal ([antes de empezar](screens/sprint-6/s5-08-ready.png), [conseguir el gadget](screens/sprint-6/s5-08-offer.png), [parcheando](screens/sprint-6/s5-08-patching.png), [cuando no sale bien](screens/sprint-6/s5-08-not-patched.png), [qué falta](screens/sprint-6/s5-08-cannot.png)). En el mismo móvil se han probado el panel, la sesión (S5-06) y la terminal (S5-10): funcionan. Instalar desde Forja es S5-09. |
| 2026-12-29 | #155 S5-09 | Hecho | Instala con `adb` y abre la app, probado en un móvil sin root: rechazo por la firma, desinstalar con confirmación, instalar, abrir y usar la terminal; también un APK sin parchear y una versión anterior ([antes de instalar](screens/sprint-6/s5-09-ready.png), [otra firma](screens/sprint-6/s5-09-signature.png), [confirmar](screens/sprint-6/s5-09-uninstall.png), [instalada](screens/sprint-6/s5-09-installed.png), [conectado](screens/sprint-6/s5-09-attached.png), [sin espacio](screens/sprint-6/s5-09-no-room.png)). El bloqueo del móvil y la falta de espacio se han probado con un móvil simulado. Las apps repartidas en varios APK siguen fuera. |

## Review

**Aceptada por el PO el 2026-12-30,** con la retrospectiva. Cierra con la `v0.5.0`, que encargó publicar.

**Objetivo:** conectar el móvil, arrancar Frida o meter el gadget en la app, y manejar los scripts sin salir de Forja.
**Cumplido.** Están hechas las diez historias comprometidas.

| Qué se puede hacer | Historias |
|---|---|
| Ver qué móvil hay, qué tiene de Frida y qué le falta | #147, #148, #149 |
| Guardar scripts en el proyecto, editarlos y añadirles hooks desde el código | #150, #151 |
| Entrar en una app, cargar y recargar scripts, y leer su consola | #152 |
| Escribir JavaScript y llamar a las funciones de un script | #156 |
| Arrancar y parar `frida-server` | #153 |
| Parchear el APK, instalarlo y abrirlo, sin root | #154, #155 |

- **Velocidad:** 60 puntos más el de la versión. S5-11 (#157), opcional, sale del sprint por decisión del PO (2026-12-30).
- **Calidad al cierre:** el motor no ha cambiado (571 métodos de prueba). El resto, en la tabla:

| Pruebas | 0.4.1 | 0.5.0 |
|---|---|---|
| Unitarias de la app | 1.138 | 1.564 |
| De punta a punta | 166 | 185 |

- **Revisión antes de publicar:** de todo lo que cambia desde la 0.4.1. Diez hallazgos, y siete más al revisar sus arreglos,
  todos arreglados (#238).
- **Arreglado al cierre:** una app recién abierta podía caer al salir de ella (#234), y el motivo al perder el móvil era
  falso (#232).
- **Defecto leve, anotado:** si Forja muere de golpe, su `adb track-devices` sigue abierto (#237).
- **Sin comprobar:** un móvil físico con root (#153, aceptado así por el PO), otros gestores de root que no sean Magisk, y
  tirar del cable a mano. Las apps repartidas en varios APK no se pueden parchear ni instalar.

## Retrospectiva

Aceptada por el PO el 2026-12-30.

**Las acciones del Sprint 5**

| Acción | Resultado |
|---|---|
| 1. Todas las pruebas unitarias antes de pedir la revisión | Cumplida en #155 y en #236. En las demás no quedó anotado |
| 2. Un arreglo pequeño se revisa igual que uno grande | Cumplida. En #236 y #238 la revisión de los arreglos encontró quince cosas más |
| 3. Frida se prueba en un móvil antes de programar | A medias: se empezó en el emulador, por decisión del PO. El móvil llegó en #154 |
| 4. Se revisa todo lo que cambia antes de cada versión | Cumplida: diez hallazgos que ninguna revisión de PR había visto |

**Qué fue bien**
- **La maqueta antes que el código.** El PO vio que faltaba la terminal cuando aún era barato añadirla.
- **Probar con el Frida de verdad** cambió el diseño varias veces: sin servidor no da error, y con dos scripts cerraba la app.
- **Forja comprueba el resultado** en lugar de fiarse de `objection` o de `adb`.

**Qué fue mal**
- **Procesos de prueba olvidados.** Tres se quedaron casi nueve horas gastando CPU en el equipo del PO, que fue quien lo notó.
- **Una prueba que fallaba a veces escondía un fallo de verdad** (#234). La primera explicación era falsa, y el primer arreglo
  lo empeoraba: solo se vio al repetirlo cientos de veces.
- **Un arreglo de la revisión final traía otro fallo:** si Frida se colgaba al abrir una app, ya no se podía reintentar.
- **Volvió a pasar con la 0.5.0 a punto de salir** (#246): otra prueba que fallaba a veces, y otro error de verdad. Con
  Frida 17.0.0, cancelar la apertura de una app y volver a abrirla podía cerrarla. Repetir el caso miles de veces dio con la
  causa, y confirma la acción 2.
- **El móvil llegó tarde,** y con él el fallo de #232.

**Acciones**
1. **Al acabar cada sesión se comprueba que no queda ningún proceso de pruebas,** y las pruebas usan programas que terminan solos.
2. **Una prueba que falla a veces se repite con la CPU ocupada antes de explicarla.** El arreglo se da por bueno con las mismas
   repeticiones.
3. **Los arreglos de una revisión se vuelven a probar con el caso contrario:** qué pasa si lo que se espera no llega nunca.
