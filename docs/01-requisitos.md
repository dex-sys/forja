# Requisitos funcionales y no funcionales

> **Estado:** v1.0 · **aprobado por el PO el 2026-12-12**
> **Prioridad (MoSCoW):** **M** = Must, **S** = Should, **C** = Could.
> **Sprint** indica el sprint previsto (ver `04-plan-sprints.md`).
> Los requisitos marcados con 🟡 son **propuestas del equipo** que no están en el encargo:
> no entran sin el OK explícito del PO.

---

## Requisitos funcionales (RF)

### Lector Cómodo: abrir y explorar

| ID | Requisito | Prio | Sprint |
|---|---|---|---|
| RF-01 | Abrir un **APK** o un **DEX** desde un diálogo, arrastrando el fichero a la ventana o pasándolo como argumento por línea de comandos. Los formatos que jadx soporta con sus plugins (JAR, AAR, AAB, APKS, XAPK) se aceptan si funcionan sin trabajo extra. | M | 1 |
| RF-02 | Mostrar el **progreso de carga** (fase y porcentaje si existe) y permitir **cancelarla**. Un fallo se explica con un mensaje legible, sin trazas crudas. | M | 1 |
| RF-03 | **Árbol de paquetes y clases**: jerárquico, con paquetes de un solo hijo compactados (`com.foo.bar`), iconos por tipo (clase, interfaz, enum, anotación), clases internas y miembros (métodos y campos) desplegables, y filtro por nombre. Los miembros van en el Sprint 2 (S2-20, decisión del PO del 2026-12-13). | M | 1 y 2 |
| RF-04 | **Vista de código Java decompilado**: solo lectura, resaltado sintáctico y semántico (clases, métodos, campos, variables y constantes con estilos distintos), números de línea y guías de indentación. Se decompila **solo la clase que se abre**. | M | 1 |
| RF-05 | **Pestañas** de clases abiertas: abrir, cerrar, reordenar y moverse entre ellas por teclado. Una pestaña "de previsualización" (cursiva) se reutiliza al navegar con un clic simple. | M | 2 |
| RF-06 | **Pantalla de bienvenida** con ficheros y proyectos recientes. | S | 1 |

### Lector Cómodo: navegar

| ID | Requisito | Prio | Sprint |
|---|---|---|---|
| RF-10 | **Ir a definición** con Ctrl+clic o con un atajo (F12) sobre el símbolo bajo el cursor. Funciona entre clases y abre la de destino en su posición exacta. | M | 2 |
| RF-11 | **Historial de navegación** atrás y adelante (Alt+← / Alt+→ y botones del ratón 4/5). | M | 2 |
| RF-12 | **Panel de usos (xrefs)** de una clase, método o campo: agrupados por clase, con la línea de contexto resaltada y navegables con teclado. | M | 2 |
| RF-13 | **Ir a clase o símbolo** (Ctrl+P / Ctrl+N) con búsqueda difusa sobre nombres actuales y originales. | M | 2 |
| RF-14 | **Paleta de comandos** (Ctrl+Shift+P) que da acceso a todas las acciones y muestra su atajo. | S | 4 |
| RF-15 | **Buscar en la clase abierta** (Ctrl+F) con resaltado de coincidencias. | M | 2 |
| RF-16 | **Información al pasar el ratón o con un atajo** sobre un símbolo: firma completa, y nombre original si se ha renombrado. | C | 4 |

### Lector Cómodo: buscar

| ID | Requisito | Prio | Sprint |
|---|---|---|---|
| RF-20 | **Búsqueda global** en nombres de clases, métodos y campos, en texto del código y en recursos (strings y XML), con opciones de mayúsculas, palabra completa y regex. | M | 2 |
| RF-21 | Los resultados llegan **de forma incremental**, la búsqueda es **cancelable** y su progreso se ve. | M | 2 |

### Lector Cómodo: smali y recursos

| ID | Requisito | Prio | Sprint |
|---|---|---|---|
| RF-30 | **Vista smali** de la clase con resaltado, con alternancia Java ↔ smali (atajo) que mantiene el método en foco cuando es posible. | M | 2 |
| RF-31 | **Árbol de recursos** del APK con visor de XML decodificado (incluidos **AndroidManifest.xml** y los `res/values/*.xml`, como **strings.xml**, que jadx genera desde `resources.arsc`) y vista previa de imágenes. | M | 2 |
| RF-32 | **Tabla de strings** (`resources.arsc` / `strings.xml`) filtrable por nombre y valor. | M | 4 |
| RF-33 | 🟡 **Resumen del APK**: paquete, versión, min/target SDK, permisos y **componentes exportados** (activities, services, receivers, providers), cada uno enlazado a su clase. | C | 4 |

### Workbench RE

| ID | Requisito | Prio | Sprint |
|---|---|---|---|
| RF-40 | **Renombrar** clases, métodos, campos y variables locales (y paquetes si jadx lo soporta sin fricción). El cambio se ve en todas las vistas abiertas y se puede deshacer. | M | 4 |
| RF-41 | **Proyecto**: guardar y abrir una sesión con la referencia al APK (ruta + SHA-256), renombres, notas, marcadores y estado de la UI (pestañas y posiciones). Autoguardado. Aviso si el APK ha cambiado. | M | 3 |
| RF-42 | **Marcadores** en clase, método o línea: crear, listar, saltar y borrar, por teclado. | M | 4 |
| RF-43 | **Notas** sobre un símbolo o una línea, visibles en el código (como comentario de jadx) y en un panel de notas. | M | 3 |
| RF-44 | **Copiar como hook de Frida** un método: genera un script `Java.perform` con los **nombres originales de runtime** (aunque se haya renombrado), la sobrecarga exacta (`.overload(...)`), soporte para constructores (`$init`), métodos estáticos y clases internas (`$`), y log de argumentos y valor de retorno. | M | 4 |
| RF-45 | 🟡 Importar renombres y comentarios de un proyecto `.jadx` de jadx-gui. | C | 4 |
| RF-46 | Exportar o importar mappings (Tiny/Enigma) mediante el plugin `jadx-rename-mappings`. | C | backlog |

### Grafos (añadidos por el PO el 2026-12-13)

| ID | Requisito | Prio | Sprint |
|---|---|---|---|
| RF-54 | **Grafo de flujo de un método** al estilo IDA y con el diseño de Forja: bloques básicos con sus instrucciones **smali** o con su **Java**, aristas de rama (sí/no), switch, excepción y bucle; zoom, minimapa, teclado y salto al código. | M | 3 |
| RF-55 | **Grafo de una clase**: llamadas entre sus métodos y con los vecinos externos. | S | 3 |
| RF-56 | **Grafo entre clases**: herencia, interfaces y llamadas alrededor de una clase, con profundidad configurable. | C | 3 |

### Rastreo de un dato (añadido por el PO el 2026-12-23)

| ID | Requisito | Prio | Sprint |
|---|---|---|---|
| RF-57 | **Rastreo de un dato**: elegir una variable, un parámetro, un campo o el valor de una llamada y ver en un grafo por qué funciones pasa, de dónde viene y a dónde va. Las aristas dicen el motivo (argumento, retorno o campo); lo seguro se distingue de lo posible, y donde el análisis se corta, se dice. Salto al código y vuelta al grafo, límite de nodos con expansión y exportación a un HTML sin red. | M | 3 |

### Análisis en vivo con Frida (añadido por el PO el 2026-12-24)

| ID | Requisito | Prio | Sprint |
|---|---|---|---|
| RF-58 | **Estado de Frida en el dispositivo:** qué móvil hay, si Frida está lista (servidor o gadget), qué versión tiene y qué falta. | M | 5 |
| RF-59 | **Gestionar scripts de Frida:** crear, editar, renombrar, borrar y activar. Se guardan con el proyecto como ficheros normales. | M | 5 |
| RF-60 | **Sesión en vivo:** conectarse a una app o arrancarla, cargar y quitar scripts, ver su salida, llamar a sus funciones y mandarles mensajes. | M | 5 |
| RF-61 | **Arrancar y parar `frida-server`** en un móvil con root o en un emulador. | M | 5 |
| RF-62 | **Parchear el APK** con el gadget de Frida mediante `objection`, sin tocar el original. | M | 5 |
| RF-63 | **Instalar con `adb`** el APK parcheado en el móvil elegido, y abrirlo. | M | 5 |
| RF-64 | **Hooks de una clase o de un rastreo entero** en un solo script. | C | Sin asignar |
| RF-65 | **Superficie de ataque** en el resumen del APK, al estilo de drozer: qué componentes alcanzan otras apps y cómo (intents, enlaces, proveedores), y los permisos que define la app. | S | Sin asignar |

### Transversales

| ID | Requisito | Prio | Sprint |
|---|---|---|---|
| RF-50 | **Atajos de teclado** para todas las acciones del alcance y una **hoja de atajos** consultable (Ctrl+/). | M | 2 |
| RF-51 | **Ajustes**: tamaño de fuente de código, ligaduras sí/no, interlineado y opciones de jadx más útiles (desofuscación, nivel de comentarios, mostrar código inconsistente). | S | 4 |
| RF-52 | **Acerca de**: versión, atribución de jadx y licencias de terceros. | M | 4 |
| RF-53 | Si el motor JVM falla, la app lo detecta, lo explica y permite **reiniciarlo** sin perder el proyecto. | M | 1 (básico) / 4 (completo) |

---

## Requisitos no funcionales (RNF)

> Las cifras se miden en el **equipo de referencia del PO** (el portátil o sobremesa con
> Debian 13) con un **corpus de APKs** fijado en el Sprint 1 (ver riesgos R-1 y la pregunta
> abierta Q-3). Son objetivos iniciales: se recalibran tras la primera medición en el
> Sprint 1 y cualquier cambio se aprueba con el PO.

### Rendimiento

| ID | Requisito | Verificación |
|---|---|---|
| RNF-01 | **UI nunca bloqueada:** ninguna *long task* de más de 50 ms en el renderer durante la carga, la búsqueda o la decompilación. Todo el trabajo de jadx corre en el proceso JVM, en hilos de trabajo. | Traza de rendimiento en el benchmark |
| RNF-02 | **Carga** *(recalibrado por el PO el 2026-12-12 tras el spike S1-03)*: feedback visual en menos de 200 ms; la UI sigue respondiendo y se puede cancelar durante toda la carga; progreso por fases y tiempo transcurrido visibles; tiempo de carga **no superior al de jadx-gui en la misma máquina (+10 % como mucho)**. Referencia en el equipo del PO: Element (31 k clases), 20–25 s. | Benchmark con el corpus, comparado con jadx-gui |
| RNF-03 | **Abrir una clase:** primera decompilación de una clase típica con p95 ≤ 1,5 s. Desde la caché, p95 ≤ 150 ms del clic al código pintado. | Benchmark |
| RNF-04 | **Fluidez:** árbol de más de 50 000 nodos y fichero de más de 10 000 líneas con desplazamiento sin saltos (virtualización en árbol, listas y editor). | Prueba manual con trazas |
| RNF-05 | **Caché:** caché LRU en memoria del código decompilado y caché opcional en disco (`~/.cache/forja/<sha256-del-apk>/`), que se puede borrar desde los ajustes. *La de disco guarda el texto de la búsqueda global, no las clases abiertas, que ya cumplen RNF-03 ([rendimiento](rendimiento.md)).* | Test |

### Arranque

| ID | Requisito | Verificación |
|---|---|---|
| RNF-06 | Ventana visible y usable (bienvenida) en ≤ 1,5 s en frío. El motor JVM arranca **en paralelo** y queda listo en ≤ 2 s, acelerado con la caché AOT/CDS del JDK. | Medición en el smoke test |

### Memoria

| ID | Requisito | Verificación |
|---|---|---|
| RNF-07 | Heap del motor configurable (Ajustes: de 1 a 16 GB, hasta el 75 % de la RAM). Por defecto, el mínimo entre el 50 % de la RAM y 4 GB. Las clases que no están abiertas se pueden descargar (`JavaClass.unload()`). Renderer por debajo de 500 MB con el APK grande del corpus. | Benchmark |

### Usabilidad y teclado

| ID | Requisito | Verificación |
|---|---|---|
| RNF-08 | **Todas** las acciones del alcance se pueden hacer por teclado. El orden de foco es lógico y el foco **siempre es visible**. Atajos coherentes con las convenciones de los IDEs (VS Code / IntelliJ). | Demo de cada review solo con teclado |
| RNF-09 | Interfaz **coherente con el design system**: tokens únicos de color, tipografía, espaciado y estados, sin valores sueltos. | Lint de CSS más revisión visual con capturas |
| RNF-09b | **Idioma:** UI en inglés, con todos los textos en un único módulo de *strings* (no se monta i18n ahora). Terminología de RE estándar (xrefs, smali, hook, overload). | Revisión en el PR |

### Accesibilidad

| ID | Requisito | Verificación |
|---|---|---|
| RNF-10 | Contraste **WCAG 2.2 AA**: 4,5:1 en texto y 3:1 en componentes de UI e indicador de foco. Comprobado también con los colores del resaltado sintáctico. | Comprobación automática de los tokens |
| RNF-11 | Respeto de `prefers-reduced-motion`: sin animaciones no esenciales cuando está activo. | Test e2e con la preferencia emulada |
| RNF-12 | Roles y atributos ARIA correctos en árbol, pestañas, listas y diálogos. Zoom de la interfaz del 80 % al 200 % sin romper el diseño. Lectores de pantalla (Orca): *best effort*. | Auditoría con axe-core en e2e |

### Empaquetado y plataforma

| ID | Requisito | Verificación |
|---|---|---|
| RNF-13 | Distribución en **AppImage** y **.deb** para Linux x86_64, **con el JRE incluido** (no hace falta Java instalado). Tamaño objetivo ≤ 200 MB. | Pipeline de release |
| RNF-14 | Funciona en Debian 13 + Hyprland bajo **XWayland** (obligatorio) y con Wayland nativo (`--ozone-platform=wayland`, deseable), y con escalado HiDPI. | Prueba manual en la review |
| RNF-15 | Cada sprint acaba con una **release etiquetada** y ejecutable en GitHub. | Release |

### Seguridad y privacidad

| ID | Requisito | Verificación |
|---|---|---|
| RNF-16 | **Cero red:** ninguna conexión saliente ni puerto abierto. Sin telemetría, informes de fallos remotos ni auto-actualización. El motor se comunica **solo por stdio**. **Excepción desde el Sprint 6** (PO, 2026-12-24: solo donde no hay alternativa): desde el panel de Frida y con una acción del usuario, Forja lanza `adb` y Frida y puede descargar `frida-server` o el gadget ([ADR-0008](adr/0008-frida-en-forja.md)). | El AppImage arranca y abre un APK bajo `unshare -rn` (sin red) en la CI de la release (S1-12); la e2e completa corre también bajo `unshare -rn` (S1-11, al final del Sprint 2); y se revisan las dependencias nuevas en cada PR |
| RNF-17 | **Electron endurecido:** `contextIsolation`, `sandbox`, sin `nodeIntegration`, CSP estricta, navegación y ventanas nuevas bloqueadas, y todos los permisos (cámara, notificaciones, etc.) denegados. Los enlaces externos, como mucho, se copian, nunca se abren solos. | Test e2e más checklist de seguridad de Electron |
| RNF-18 | **El APK es una entrada no confiable:** su contenido (strings, XML, nombres) se pinta siempre como texto, nunca como HTML. Se usan las protecciones de jadx (`jadx.api.security`) contra *path traversal* y *zip bombs*, con límites de tamaño en la vista previa de recursos. | Tests con fixtures maliciosos |

### Licencias

| ID | Requisito | Verificación |
|---|---|---|
| RNF-19 | Cumplir Apache-2.0 de jadx (LICENSE y NOTICE redistribuidos) y las licencias del JRE (GPLv2 + Classpath Exception), de Electron/Chromium y de las fuentes JetBrains Mono e IBM Plex Sans (OFL-1.1). El inventario de licencias de terceros se **genera** en el build y se muestra en "Acerca de". Ninguna dependencia nueva puede tener una licencia incompatible. | Paso de CI de licencias |

### Mantenibilidad frente a cambios de la API de jadx

| ID | Requisito | Verificación |
|---|---|---|
| RNF-20 | Solo **un módulo** del motor (`jadx-adapter`) importa `jadx.*`. El protocolo RPC es **nuestro**, está versionado y no expone tipos de jadx. | Regla de arquitectura en un test (ArchUnit) |
| RNF-21 | La versión de jadx está **fijada** en un version catalog. Cada actualización va en un PR dedicado que debe pasar la **suite de contrato** (fixtures smali/dex propios contra cada operación del protocolo). | CI |
| RNF-22 | Calidad de código: TypeScript `strict`, ESLint y Prettier en la app. Java con formato automático (Spotless). Conventional Commits. Tests unitarios en el adaptador y el protocolo, y smoke test e2e en cada PR. | CI |
| RNF-23 | **Robustez:** las peticiones largas tienen timeout y se pueden cancelar. Una caída del motor no pierde trabajo, gracias al autoguardado del proyecto. | Test e2e (se mata el motor) |
