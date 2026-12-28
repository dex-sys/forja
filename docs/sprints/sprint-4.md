# Sprint 4: Listo para usarlo de verdad

## Planning (2026-12-24)

> La hizo el equipo como **PO delegado**, por encargo del PO en la madrugada del 24: *"Si terminas sprint 3
> haz lo mismo que hemos hecho con el 4"*. No la ha revisado, pero ese
> mismo día aceptó el Sprint 3 y pidió seguir con este, empezando por renombrar (#27), y publicar una versión
> intermedia, la 0.3.0.

**Objetivo:** *"Forja se instala, guarda mi trabajo aunque algo falle, y me deja nombrar, marcar y sacar lo
que encuentro."*

**Milestone:** [Sprint 4](https://github.com/dex-sys/forja/milestone/4) · **Release prevista:** `v1.0.0`
(#38). Al final se cerró con la `v0.4.0`, y #38 salió del sprint ([review](#review)).

| Orden | Issue | Historia | Pts | Prio |
|---|---|---|---|---|
| 1 | #36 | S3-10 · "Acerca de" y licencias | 2 | M |
| 2 | #35 | S3-09 · Paquete .deb | 3 | M |
| 3 | #32 | S3-06 · Copiar como hook de Frida | 5 | M |
| 4 | #23 | S2-11 · Tabla de strings | 3 | M |
| 5 | #30 | S3-04 · Marcadores | 3 | M |
| 6 | #37 | S3-11 · Recuperación ante una caída del motor | 2 | M |
| 7 | #29 | S3-03 · Restauración de sesión | 3 | M |
| 8 | #96 | S3-14 · React Native y Hermes | 8 | M |
| 9 | #27 | S3-01 · Renombrar símbolos | 8 | M |
| 10 | #34 | S3-08 · Endurecimiento del rendimiento | 5 | M |
| 11 | #33, #18 | S3-07 · Ajustes; S2-06 · Paleta de comandos | 3 + 3 | S |
| 12 | #39, #26, #25 | Importar `.jadx`; resumen del APK; info al pasar el ratón | 5 + 5 + 3 | C |
| Final | #38 | S3-12 · Release v1.0.0 | 1 | M, **reservada al PO** |

**Orden de recorte:** desde el final de la tabla hacia arriba, sin contar #38.

**Cómo trabajamos:** igual que en el Sprint 3. Una rama y un PR por historia, que se fusiona con la CI en
verde, su tabla de criterios, un control negativo, un e2e y capturas revisadas.

## Decisiones del PO delegado

| Fecha | Decisión | Descartado y por qué | Cómo se revierte |
|---|---|---|---|
| 2026-12-24 | **Primero lo acotado y ya diseñado** (#36, #35, #32, #23, #30); renombrar (#27) y Hermes (#96), después | Empezar por los dos grandes: si se tuercen, la mañana acaba sin nada terminado | Cambiar el orden de la tabla |
| 2026-12-24 | **El .deb lo hace un script propio** (`scripts/deb.mjs`) con `dpkg-deb` | El de electron-builder: descarga una herramienta al empaquetar e instala Chromium con permisos de root (SUID) | `npm run dist` en `package.json` |
| 2026-12-24 | **Comprimido con xz:** 135 MB, y unos 31 s al empaquetar | zstd: 3 s, pero 165 MB, y Debian 11 no lo abre | `deb.mjs` |
| 2026-12-24 | **El perfil de AppArmor se instala solo si el sistema lo entiende** (Ubuntu 23.10 o posterior), y si falla no impide instalar | Instalarlo siempre: en Debian 12 daría un error. No instalarlo: en Ubuntu, Forja no arrancaría | `packaging/deb/postinst` |
| 2026-12-24 | **El perfil se llama `io.github.dex-sys.forja`,** y llega solo si AppArmor 4 se instala después que Forja | `forja`: es el nombre que el usuario habría puesto al suyo para el AppImage, y se lo pisábamos | `packaging/deb/` |
| 2026-12-24 | **La ficha del paquete (AppStream) va con licencia CC0-1.0.** Solo cubre ese fichero, no Forja | Apache-2.0: el validador de AppStream no la admite para la ficha | `metadata_license` en el `.metainfo.xml` |
| 2026-12-24 | **El hook de Frida se copia; no se ejecuta ni se guarda.** Va con Ctrl+Mayús+H | Lanzar Frida desde Forja: necesita red local y un dispositivo, y Forja no se conecta a nada | `code/frida-hook.ts` |
| 2026-12-24 | **Si Frida no distingue dos métodos, el script engancha los dos** y lo dice al arrancar | Elegir uno: podría ser el que no es, sin aviso | `code/frida-hook.ts` |
| 2026-12-24 | **Un método abstracto o `<clinit>` no tiene hook,** y se dice por qué | Dar un script que fallaría al cargarlo | `code/frida-hook.ts` |
| 2026-12-24 | **La tabla de strings lee los XML que genera jadx,** no el `resources.arsc` | Leer la tabla binaria aparte: sería un segundo lector que mantener. Se pierden las cadenas que empiezan por `res/` | `StringsTable.java` |
| 2026-12-24 | **Los escapes de Android (`\n`, `\"`) se ven tal cual** | Interpretarlos: lo copiado dejaría de ser lo que hay en el XML | `ValuesXml.java` |
| 2026-12-24 | **Notas y marcadores comparten panel, fichero y deshacer** | Un panel aparte: dos listas de lo mismo que mantener y otra zona de la ventana ocupada | `marks/` y `project/edits.ts` |
| 2026-12-24 | **Alt+AvPág sigue desde el último marcador visitado,** no desde el cursor | Desde el cursor: tras moverse por el código, "siguiente" repetiría o saltaría marcadores | `marks/list.ts` (`stepFrom`) |
| 2026-12-24 | **Como mucho 10.000 marcadores por proyecto,** con nombres de 200 caracteres | Sin límite: el fichero viene de fuera y podría traer millones | `shared/project-file.ts` |
| 2026-12-24 | **Si el motor se cae, el usuario lo reinicia; Forja no lo hace sola** | Reinicio automático: un APK que tumba el motor lo haría caer una y otra vez | `ProjectController.recover` |
| 2026-12-24 | **Con el motor parado se leen las 30 últimas clases vistas** | Guardar todas: gastaría memoria justo cuando puede faltar | `code/useClassCode.ts` |
| 2026-12-24 | **Vuelven como mucho 500 ramas abiertas del árbol,** mostradas de 300 en 300 filas | Sin tope: con 2.000 ramas de Binary Eye la ventana iba a tirones diez segundos | `MAX_EXPANDED` en `shared/project-file.ts` y `RESTORE_ROWS` en `tree-store.ts` |
| 2026-12-24 | **Desplazarse por el código no guarda por sí solo:** la primera línea a la vista va con el siguiente cambio, o al salir | Guardar a cada desplazamiento: escribiría el fichero sin parar | `useWorkSync.ts` |
| 2026-12-24 | **Las pestañas de grafos no vuelven todavía** (#141) | Meterlas en #29: hay que decidir qué se guarda de cada una | #141 |
| 2026-12-24 | **#96 se entrega en dos partes.** Primera: el aviso y las tablas de cadenas y funciones. Quedan para otra la búsqueda global dentro de Hermes y las marcas en los grafos | Esperar a tenerlo todo: la parte que más ayuda ya está, y el resto toca la búsqueda y los grafos | #96 sigue abierto |
| 2026-12-24 | **El lector de Hermes es nuestro y no lee instrucciones.** Comprueba cada tamaño antes de leer: el fichero es hostil | Usar una herramienta existente: habría que repartir otro programa y confiar en que aguante un fichero malicioso | `HermesFile.java` |
| 2026-12-24 | **Si la estructura del fichero no cuadra, se dice y no se enseña nada** | Enseñar lo que salga: serían nombres inventados | `HermesFile.java` |
| 2026-12-24 | **Hasta 64 MB por fichero, 200.000 filas por tabla y 10.000 caracteres por cadena,** y se avisa si se corta | Sin topes: un APK hostil agotaría la memoria | `HermesFile.java` |
| 2026-12-24 | **Se renombra solo desde el Java y el árbol,** no desde el smali | Desde el smali: allí se ven los nombres del APK, y habría que enseñar dos nombres a la vez | `CodeView.tsx` |
| 2026-12-24 | **Un método se renombra con toda su familia** (los que lo sobrescriben o implementa), y si viene de Android no se deja | Renombrar uno solo: el código dejaría de compilar y mentiría sobre qué llama a qué | `Renames.java` |
| 2026-12-24 | **El nombre se guarda por el identificador original,** y las variables, por su registro en jadx | Guardar el nombre viejo y el nuevo: dos clases pueden llamarse igual. Si cambia la versión de jadx, los nombres de las variables no se aplican, pero siguen en el fichero | `shared/project-file.ts` |
| 2026-12-24 | **Los paquetes no se renombran** | Incluirlos: moverían clases de sitio en el árbol, y es otra historia | `Renames.java` |
| 2026-12-24 | **Los grafos, los rastreos y las búsquedas ya abiertos conservan los nombres de antes** | Rehacerlos en cada cambio: se perdería lo que el usuario tiene desplegado. Va en una segunda parte | #163 |
| 2026-12-24 | **La paleta enseña las acciones de los menús,** y las que ahora no se pueden hacer, al final y atenuadas | Esconderlas: parecería que no existen. Meter clases y ficheros recientes: para eso están Ctrl+N y el menú File | `menu/palette-rows.ts` |
| 2026-12-24 | **Sin caché en disco por ahora,** aunque la historia la pedía | Hacerla ya: el PO decidió «nada en disco» el 2026-12-22, y dejar en el equipo el código de un APK confidencial es decisión suya | [rendimiento](../rendimiento.md) |
| 2026-12-24 | **#34 se entrega en dos partes.** Primera: medir y ahorrar memoria en el motor. Segunda: las pausas del árbol | Esperar a tenerlo todo: los 300 MB de Element ya sirven, y el árbol toca lo mismo que renombrar | #34 sigue abierto |
| 2026-12-28 | **Partes de 150 filas,** y si el usuario elige otra fila mientras llegan, manda su elección | 300 filas: pausas algo mayores en Binary Eye. Un árbol propio: es rehacer el teclado y la accesibilidad | `tree-store.ts`, `ClassTree.tsx` |
| 2026-12-28 | **Cambiar una opción de jadx no reabre el APK por sí solo:** lo dice y ofrece un botón | Reabrir al momento: se perderían las búsquedas, los grafos y lo que se puede deshacer sin haberlo pedido | `SettingsDialog.tsx`, `ProjectWork.reopen` |
| 2026-12-28 | **El código fuente de Temurin se adjunta a cada release** (unos 120 MB) | Una oferta por escrito: obliga a atender peticiones durante tres años. Solo un enlace a Adoptium: dependería de que no lo retiren | `release.yml`, `scripts/release/jre-source.mjs` |
| 2026-12-28 | **Desofuscar no toca los paquetes** | Como jadx (`p000a`): el árbol diría una cosa y el código otra | `Deobfuscation.java` |
| 2026-12-28 | **Caché en disco, activada de serie** (decisión del PO del 2026-12-25). Guarda solo el texto de la búsqueda y como mucho 512 MB entre todos los APK | Guardar también las clases abiertas: ya se abren a tiempo. Apagada de serie: casi nadie la encontraría | Ajustes, "Keep code on disk"; `searched-code.ts` |
| 2026-12-28 | **Una clase que enseña un nombre del usuario no se guarda ni se lee del disco** | Guardarla con el nombre: al cambiarlo, la búsqueda enseñaría el viejo | `ProjectSearch.java` |
| 2026-12-28 | **Apagar la caché borra lo que hay** | Dejarlo: quien la apaga no quiere ese código en su equipo | `main/index.ts` |
| 2026-12-28 | **Una versión intermedia, la 0.4.0,** antes de la 1.0.0 (decisión del PO) | Esperar a la 1.0.0: los arreglos para APK hostiles tardarían en llegar a quien usa la 0.3.0 | #38 sigue abierto para la 1.0.0 |

## Seguimiento

La fila de #36 está en el [Sprint 3](sprint-3.md#seguimiento), que es donde se terminó.

| Fecha | Historia | Estado | Nota |
|---|---|---|---|
| 2026-12-24 | #35 Paquete .deb | Hecho | `npm run dist` hace el AppImage y el .deb (135 MB). Instala el icono, la entrada del menú y "Abrir con Forja" para los APK, sin pasar a ser el programa por defecto. Instalado, abierto sin red y desinstalado en un contenedor de Debian 13. Sin probar: Ubuntu, Debian 12 y un escritorio de verdad. |
| 2026-12-24 | #32 Hook de Frida | Hecho | Ctrl+Mayús+H, el clic derecho o el menú Edit copian un script que engancha el método, con sus nombres originales y su sobrecarga ([menú](screens/sprint-4/s3-06-hook-menu.png), [copiado](screens/sprint-4/s3-06-hook-copied.png)). **Sin probar con Frida de verdad ni en un dispositivo.** |
| 2026-12-24 | #23 Tabla de strings | Hecho | Ctrl+Mayús+L abre las cadenas del APK, idioma a idioma, con filtro, copia y salto al XML o a sus usos ([tabla](screens/sprint-4/s2-11-strings.png), [filtrada](screens/sprint-4/s2-11-strings-filtered.png)). Copiar 200.000 filas de una vez para la ventana 67 ms, por encima de los 50. |
| 2026-12-24 | #30 Marcadores | Hecho | Ctrl+F11 marca la línea y Alt+AvPág / Alt+RePág las recorren; se listan junto a las notas (Ctrl+Mayús+B) y se guardan en el proyecto ([código](screens/sprint-4/s3-04-bookmarks.png), [panel](screens/sprint-4/s3-04-bookmarks-panel.png)). Con 1.000 marcadores y el panel abierto, saltar al siguiente dejó alguna tarea de 50 a 59 ms. |
| 2026-12-24 | #37 Recuperación del motor | Hecho | Si el motor se cae, el código, las pestañas, el árbol y las notas siguen en pantalla ([parado](screens/sprint-4/s3-11-engine-stopped.png)), y "Restart engine" reabre el mismo APK sin cambiar de pantalla ([reabriendo](screens/sprint-4/s3-11-engine-reopening.png)). Probado matando el proceso; la falta de memoria, solo con pruebas unitarias. |
| 2026-12-24 | #90 y #123, mantenimiento | Hecho | En "Go to class or symbol" el texto llega al contraste mínimo ([captura](screens/sprint-4/90-go-to-symbol.png)), y un fichero con una clase ya no dice "1 classes". |
| 2026-12-24 | #29 Restaurar la sesión | Hecho | Al reabrir un APK vuelven el árbol, con sus ramas, su selección y su filtro, y la línea que se veía en cada pestaña ([captura](screens/sprint-4/s3-03-session.png)). Una clase que ya no está lo dice y se puede cerrar. Las pestañas de grafos quedan en #141. |
| 2026-12-24 | #96 React Native y Hermes | Primera parte hecha | Al abrir una app React Native se avisa y se ofrece su bundle ([aviso](screens/sprint-4/s3-14-notice.png)). Un fichero Hermes se abre como tabla de cadenas ([captura](screens/sprint-4/s3-14-strings.png)) o de funciones ([captura](screens/sprint-4/s3-14-functions.png)), con filtro y copia. Probado con cuatro versiones del formato (84, 94, 96 y 98), con ficheros nuestros, y después en local con una app real (versión 98, 5.025 funciones): bien, con una pausa de 169 ms al abrir el bundle. |
| 2026-12-24 | #27 Renombrar | Hecho | N o F2 en el código y F2 en el árbol cambian el nombre en todas partes, con deshacer, y se guarda con el proyecto ([caja](screens/sprint-4/s3-01-rename-box.png), [renombrado](screens/sprint-4/s3-01-renamed.png), [rechazado](screens/sprint-4/s3-01-rename-refused.png)). En NewPipe, el motor tarda como mucho 36 ms en una clase muy usada y 10 ms en un método. Lo diseñaron cinco propuestas fundidas en una, y se implementó una vez. Quedan los nombres en los grafos y búsquedas ya abiertos (#163). |
| 2026-12-24 | #18 Paleta de comandos | Hecho | Ctrl+Mayús+P busca cualquier acción por nombre, menú o teclas y la ejecuta donde estaba el foco ([paleta](screens/sprint-4/s2-06-palette.png), [búsqueda](screens/sprint-4/s2-06-palette-search.png)). |
| 2026-12-24 | #34 Rendimiento, 1.ª parte | Hecho | Dos benchmarks que se lanzan con una orden, y las [cifras de partida](../rendimiento.md) con los tres APK. El motor usa 300 MB menos con Element. Las pausas del árbol siguen por encima de 50 ms. |
| 2026-12-28 | #89, #129, #130 y #69, mantenimiento | Hecho | Todo control enseña el foco al llegar con el tabulador ([recientes](screens/sprint-4/129-focus-recent.png), [atajos](screens/sprint-4/129-focus-shortcuts.png)), la pestaña activa apunta a su panel y un APK con acentos en la ruta se abre sin idioma UTF-8. Esc desde el código despliega el árbol hasta la clase. |
| 2026-12-28 | #165, mantenimiento | Hecho | Una clase decompilada otra vez da el mismo código. Comprobado con todas las clases de siete conjuntos de prueba: tras salir de la memoria, tras una búsqueda y con ocho hilos a la vez. NewPipe deja de cumplir RNF-02 (+12 a +13 %). Abrir un APK cuesta entre 0,1 y 0,2 s más ([cifras](../rendimiento.md)). |
| 2026-12-28 | Límites al decodificar recursos (RNF-18), mantenimiento | Hecho | Un fichero pequeño cuyo texto sería enorme ya no agota la memoria ni cuelga el motor. Las tablas de los tres APK del corpus usan como mucho una quinta parte del límite. |
| 2026-12-28 | #169, mantenimiento | Hecho | El clic derecho, los atajos y la barra de menús ya no cuelgan la ventana en una clase `package-info`. |
| 2026-12-28 | #96 React Native y Hermes, 2.ª parte | Hecho | La búsqueda global encuentra las cadenas y funciones de un bundle Hermes y abre su tabla en esa fila ([captura](screens/sprint-4/s3-14-search.png)). Los grafos marcan dónde Java pasa a JavaScript y al revés ([captura](screens/sprint-4/s3-14-calls.png)). Probado con un APK propio, no con una app React Native de terceros. |
| 2026-12-28 | #34 Rendimiento, 2.ª parte | Hecho | Las filas del árbol y del filtro llegan de 150 en 150. En Binary Eye la peor pausa al abrir el paquete mayor baja de 166 a 55 ms, y al quitar el filtro, de 196 a 85; en NewPipe solo mejora filtrar. **RNF-01 sigue sin cumplirse del todo** ([cifras](../rendimiento.md)). Arreglado de paso: la tecla Fin no hacía nada en algunos paquetes. |
| 2026-12-28 | #163 Renombrar, 2.ª parte | Hecho | Los grafos abiertos toman el nombre nuevo sin perder lo desplegado, el zoom ni la selección ([captura](screens/sprint-4/163-calls-renamed.png)). La búsqueda ([captura](screens/sprint-4/163-search-old.png)) y el rastreo ([captura](screens/sprint-4/163-trace-old.png)) avisan y ofrecen renovarlos. La pestaña del rastreo de una variable local conserva el nombre de antes. |
| 2026-12-28 | #26 Resumen del APK | Hecho | Una pestaña con lo que dice el manifiesto y los componentes exportados, cada uno enlazado a su clase ([captura](screens/sprint-4/s2-14-summary.png)). En Binary Eye, Element y NewPipe cuenta los mismos exportados (10, 12 y 9) y permisos (12, 34 y 11) que `aapt2`. |
| 2026-12-28 | #25 Información de un símbolo | Hecho | Con el ratón sobre un nombre, o con I, sale su firma ([método](screens/sprint-4/s2-13-method.png)), la línea que declara una variable ([parámetro](screens/sprint-4/s2-13-parameter.png)) y el nombre del APK si es otro ([renombrado](screens/sprint-4/s2-13-renamed.png)). |
| 2026-12-28 | #39 Importar de jadx-gui | Hecho | Los nombres y comentarios de un `.jadx` entran en el proyecto abierto, tras decir qué entra y qué no ([captura](screens/sprint-4/s3-13-imported.png)). El formato se ha comparado con las clases de jadx 1.5.6, que coloca los mismos comentarios en las mismas líneas; falta probarlo con un fichero guardado por la propia jadx-gui. |
| 2026-12-28 | #33 Ajustes | Hecho | Ctrl+coma abre los Ajustes: el texto del código, tres opciones de jadx y la memoria del motor ([diálogo](screens/sprint-4/s3-07-settings.png)). "Reopen now" vuelve a abrir el APK con ellas y con el trabajo del usuario en su sitio ([desofuscado](screens/sprint-4/s3-07-deobfuscated.png)). |
| 2026-12-28 | #34 Rendimiento, 3.ª parte | Hecho | El código buscado se guarda en disco: la primera búsqueda al volver a abrir Element baja de 172 a 2 s. En los Ajustes se ve cuánto ocupa, se borra y se apaga ([captura](screens/sprint-4/s3-08-searched-code.png)). RNF-01 y RNF-02 siguen sin cumplirse del todo ([cifras](../rendimiento.md)). |

## Review

*Aceptado por el PO el 2026-12-28.* Cierra con la [v0.4.0](https://github.com/dex-sys/forja/releases/tag/v0.4.0),
una versión intermedia, y no con la 1.0.0: #38 sale del sprint y se queda sin ninguno. El siguiente sprint, el 5, es de
mantenimiento, y Frida pasa al 6.

**Objetivo:** que Forja se instale, guarde el trabajo aunque algo falle y deje nombrar, marcar y sacar lo que se
encuentra. Están hechas todas las historias menos #38. Siete salieron ya en la 0.3.0, con la primera parte de #96.

| Qué se puede hacer ahora | Atajo | Captura |
|---|---|---|
| Renombrar clases, métodos, campos y variables | N, F2 | [renombrado](screens/sprint-4/s3-01-renamed.png) |
| Marcar líneas y recorrerlas | Ctrl+F11, Alt+AvPág, Alt+RePág | [marcadores](screens/sprint-4/s3-04-bookmarks-panel.png) |
| Copiar un método como hook de Frida | Ctrl+Mayús+H | [copiado](screens/sprint-4/s3-06-hook-copied.png) |
| Ver las cadenas del APK en una tabla | Ctrl+Mayús+L | [tabla](screens/sprint-4/s2-11-strings.png) |
| Leer un bundle Hermes y buscar en él | | [funciones](screens/sprint-4/s3-14-functions.png), [búsqueda](screens/sprint-4/s3-14-search.png) |
| Ver el resumen del APK | | [resumen](screens/sprint-4/s2-14-summary.png) |
| Saber qué es un símbolo | I, o el ratón encima | [método](screens/sprint-4/s2-13-method.png) |
| Importar nombres y comentarios de jadx-gui | | [importado](screens/sprint-4/s3-13-imported.png) |
| Buscar y ejecutar cualquier acción de los menús | Ctrl+Mayús+P | [paleta](screens/sprint-4/s2-06-palette.png) |
| Cambiar los ajustes | Ctrl+coma | [ajustes](screens/sprint-4/s3-07-settings.png) |
| Volver a la sesión como se dejó | | [sesión](screens/sprint-4/s3-03-session.png) |
| Seguir tras una caída del motor | | [parado](screens/sprint-4/s3-11-engine-stopped.png) |
| Instalar Forja con un `.deb` | | |
| Ver las versiones y las licencias | | [About](screens/sprint-3/s3-10-about.png) |

- **Velocidad:** 61 de los 62 puntos de la tabla del plan; falta el de #38. Los sprints 2 y 3 dieron 61 cada uno. La
  segunda parte de renombrar (#163) se añadió sin puntos.
- **Calidad al cierre:** en la última CI de `main` pasan 1.074 pruebas unitarias de la app, con una saltada, y las 142
  de punta a punta. El motor pasa entero; tiene 545 métodos de prueba, contados en el código (439 en la 0.3.0).
- **Rendimiento:** el motor usa 300 MB menos con Element, y la primera búsqueda al volver a abrirlo baja de 172 a 2 s.
  **RNF-01 y RNF-02 no se cumplen del todo:** el árbol aún para la ventana hasta 102 ms, y abrir cuesta hasta un 15 %
  más que jadx solo en Binary Eye y un 13 % en NewPipe, con un límite del 10 % ([cifras](../rendimiento.md)).
- **Defectos graves, encontrados en una auditoría interna del 2026-12-24:** un APK hecho a propósito podía parar o colgar
  Forja (#182 y #183). Estaban en la 0.3.0 y se han arreglado en la 0.4.0: quien use la 0.3.0 debe actualizar. Los
  medios y menores van al Sprint 5.
- **Otros defectos arreglados:** una clase decompilada otra vez podía salir distinta (#165), y a los paquetes les faltaban
  avisos de licencia y el código fuente del Java incluido (#170).
- **Sin comprobar:** el hook en un dispositivo con Frida; importar un `.jadx` guardado por la propia jadx-gui; el `.deb`
  en Ubuntu y en un escritorio de verdad (sí en un contenedor de Debian 13); y la búsqueda y los grafos de Hermes con una
  app React Native de terceros.

## Retrospectiva

Propuesta del equipo. El PO puede añadir puntos.

**Las acciones del Sprint 3**

| Acción | Resultado |
|---|---|
| 1. Reproducir un fallo intermitente antes de tocar la prueba | Cumplida en #180, #181 y #187. En #180 el fallo era de la app |
| 2. Quien mueve el foco tarde mira antes si el usuario lo ha movido | Cumplida en el árbol: si el usuario elige otra fila mientras llegan las demás, manda la suya |
| 3. Las pruebas del motor parten de casos de APK reales | A medias: varias historias se contrastaron con los APK del corpus, pero a las pruebas se les escapó el caso de #187 |
| 4. #34 justo después de renombrar | Cumplida: la primera parte fue lo siguiente. Los límites siguen sin cumplirse del todo |
| 5. Probar Frida en un móvil antes de programar | Pendiente: pasa al Sprint 6 con el resto de Frida |

**Qué fue bien**
- **La revisión de cada PR encontró fallos que las pruebas no veían.** El más serio, en #187: un nombre puesto por el
  usuario podía llegar a la caché en disco por el comentario `@Override // p.A` que escribe jadx. Arreglado, y
  comprobado en un APK real con 1.500 nombres.
- **Partir las historias grandes** (#96, #34 y renombrar) dejó publicar pronto lo que ya servía.
- **Medir antes y después** enseñó también lo que empeoraba, y está escrito en [rendimiento](../rendimiento.md).

**Qué fue mal**
- **La 0.3.0 se publicó con defectos graves.** Un APK hostil es el caso normal de Forja, y los arreglos llegaron a los
  usuarios cuatro días después, con la 0.4.0.
- **Un arreglo a medias dejó `main` en rojo unas cinco horas.** #180 pasó su CI, pero en una máquina lenta el cursor aún
  se perdía; lo cerró #181.
- **Otra prueba intermitente,** en la exportación de grafos: pedía la segunda exportación al ver el fichero, un instante
  antes de que acabara la primera. Reproducida con un retraso de 500 ms y corregida la espera (#187).
- **Arreglar #165 costó rendimiento:** NewPipe cumplía RNF-02 y ha dejado de cumplirlo.
- **Varias cosas se cierran sin probarlas donde se usan:** Frida, Ubuntu y jadx-gui.

**Acciones**
1. **Lo que lee datos del APK se prueba con ficheros hostiles en su propio PR,** no en una auditoría posterior.
2. **Un fallo de tiempos se da por arreglado cuando la prueba lo fuerza** (con un retraso, como en #181 y #187), no
   cuando deja de salir al repetirla.
3. **Lo que depende de los nombres del usuario se comprueba también en un APK real con muchos nombres.**
4. **El Sprint 5 prueba lo pendiente que no necesita un móvil:** el `.deb` en Ubuntu y un `.jadx` de jadx-gui.
5. **Frida se prueba en un móvil antes de programar nada** del Sprint 6.
