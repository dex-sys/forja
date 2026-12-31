# Sprint 7: Forja 1.0.0

> **Planificado y aprobado por el PO el 2026-12-30.**

**Objetivo:** *"Hago un análisis entero con Forja, de principio a fin, y me fío de ella."*

**Milestone:** [Sprint 7](https://github.com/dex-sys/forja/milestone/7) · **Compromiso:** 38 puntos · **Release:**
`v1.0.0-rc.1` y después `v1.0.0`

## Qué significa la 1.0.0

Forja ya hace lo que se pidió. La 1.0.0 no añade funciones: **promete que lo que hay funciona, que es seguro y que lo que
guardes hoy se abrirá mañana.** Sale cuando se cumple todo esto:

| Condición | Cómo se sabe |
|---|---|
| No queda ningún defecto conocido sin arreglar o sin aceptar | Cola de mantenimiento vacía, o con el visto bueno del PO |
| Los proyectos de versiones anteriores se abren | Ficheros de prueba de la 0.3.0 a la 0.5.0 en la CI |
| No hay fallos de seguridad altos ni medios | Auditoría de S7-02 |
| Los requisitos de rendimiento se cumplen, o el PO acepta el límite | [Rendimiento](../rendimiento.md) medido otra vez |
| Alguien nuevo la instala y la usa sin ayuda | La guía, seguida en una máquina limpia |
| El PO ha hecho un análisis de verdad con la versión candidata | Su visto bueno |

## Historias

Los criterios de aceptación de cada una están en su issue.

| Orden | Issue | Qué | Pts |
|---|---|---|---|
| 1 | [#239](https://github.com/dex-sys/forja/issues/239) | S7-01 · Los proyectos de versiones anteriores se abren siempre | 5 |
| 2 | [#240](https://github.com/dex-sys/forja/issues/240) | S7-02 · Auditoría de seguridad | 5 |
| 3 | [#241](https://github.com/dex-sys/forja/issues/241) | S7-03 · Sin pausas en la ventana con APK grandes. Incluye [#124](https://github.com/dex-sys/forja/issues/124) | 5 |
| 4 | [#114](https://github.com/dex-sys/forja/issues/114) | El primer rastreo tarda segundos en APK muy grandes | 5 |
| 5 | [#210](https://github.com/dex-sys/forja/issues/210) | Cancelar un deshacer que espera a una clase lenta | 3 |
| 6 | [#212](https://github.com/dex-sys/forja/issues/212) | Volver a un marcador que no llegó a verse | 2 |
| 7 | [#237](https://github.com/dex-sys/forja/issues/237) | Que no quede un `adb` si Forja muere de golpe | 2 |
| 8 | [#242](https://github.com/dex-sys/forja/issues/242) | S7-04 · Probar Forja en equipos de verdad | 3 |
| 9 | [#243](https://github.com/dex-sys/forja/issues/243) | S7-05 · Guía de instalación y de uso | 5 |
| 10 | [#244](https://github.com/dex-sys/forja/issues/244) | S7-06 · Versión candidata | 2 |
| Final | [#38](https://github.com/dex-sys/forja/issues/38) | Release v1.0.0, **reservada al PO** | 1 |

**El orden importa.** Primero lo que puede obligar a cambiar algo grande: el formato, la seguridad y el rendimiento. La guía va
casi al final, cuando ya nada cambia de sitio.

**Orden de recorte:** #114, y después #210 y #212. Si se quedan fuera, se escriben como límites conocidos. Las historias S7 no se
recortan, porque son lo que hace que sea una 1.0.0.

## El camino

1. **`v0.5.0`:** cierra el Sprint 6. Publicada por encargo del PO.
2. **`v0.5.1`:** los arreglos de seguridad de #240, sin esperar a la candidata. Pedida por el PO el 2026-12-30.
3. **Sin funciones nuevas** desde ahí hasta la 1.0.0: solo arreglos, pruebas y documentación.
4. **`v1.0.0-rc.1`,** cuando estén hechas las filas 1 a 9 y se haya revisado todo lo que cambia desde la 0.5.0.
5. **El PO la usa una semana,** con un análisis de verdad. Si sale algo que no sea un detalle, se arregla y hay `rc.2`.
6. **`v1.0.0`:** lo mismo que la última candidata, con otro número y sus notas. La publica el PO.

## Qué hace falta del PO

1. **Publicar** la 0.5.0, la candidata y la 1.0.0.
2. **Un móvil Android,** unos minutos, para tirar del cable durante una sesión.
3. **Usar la candidata** en un análisis suyo. Es lo único que nadie puede hacer por él.
4. **Decidir** si algún requisito de rendimiento no se alcanza: cambiar el límite o aceptarlo.
5. **Activar los avisos privados de seguridad** en los ajustes del repositorio, para S7-02.

## Fuera de la 1.0.0

Son funciones nuevas, para la 1.1.0 en adelante. El PO puede adelantar cualquiera, sabiendo que retrasa la 1.0.0.

| Issue | Qué |
|---|---|
| [#157](https://github.com/dex-sys/forja/issues/157) | Hooks de una clase o de un rastreo entero |
| [#204](https://github.com/dex-sys/forja/issues/204) | Superficie de ataque en el resumen, al estilo de drozer |
| [#141](https://github.com/dex-sys/forja/issues/141) | Las pestañas de grafos vuelven al abrir el proyecto |
| [#222](https://github.com/dex-sys/forja/issues/222) | Depurador de Android |
| [#137](https://github.com/dex-sys/forja/issues/137) | Rastreo a través de lambdas, informe de hallazgos y otras ideas |
| Sin issue | Parchear e instalar apps repartidas en varios APK |

## Riesgos

| Riesgo | Qué se hace |
|---|---|
| La auditoría encuentra algo que obliga a rediseñar | Va de las primeras. La 1.0.0 espera |
| RNF-01 o RNF-02 no se alcanzan: parte del tiempo es de jadx | Se le llevan las medidas al PO, sin alargar el sprint a ciegas |
| Los arreglos de última hora rompen algo | Nada entra entre la candidata y la 1.0.0 sin otra candidata |

## Seguimiento

| Fecha | Issue | Estado | Nota |
|---|---|---|---|
| 2026-12-30 | #239 | Hecha | Lo que guardó cada versión se abre en la CI |
| 2026-12-30 | #240 | Hecha | Auditoría de la app y del motor. Sus arreglos salen en la `v0.5.1` |
| 2026-12-31 | #124, #114, #210, #212, #237 | Hechas | El primer rastreo de Element, de 4,4 s a 0,4 s |
| 2026-12-31 | #241 | Hecha | RNF-01 y RNF-02 no se alcanzan del todo. El PO lo acepta como límite conocido: [rendimiento](../rendimiento.md) |
| 2026-12-31 | #243 | Hecha | [Guía](../guia.md). Un guion repite sus pasos y saca las capturas |
| 2026-12-31 | #242 | Hecha | Escalado, arrastrar un APK, Orca, instalar y tirar del cable de un móvil. Sale un fallo crítico, arreglado: sin tarjeta gráfica, en Wayland no había ventana |
| 2026-12-31 | #244 | En curso | `v1.0.0-rc.1` publicada como preliminar. El PO la usa en un análisis de verdad |
| 2026-12-31 | #260, #262, #263, #264 | Hechas | Lo que pidió el PO al usarla: los otros procesos de una app, barras de progreso y el proyecto en un solo fichero. Van en la `v1.0.0-rc.2` |
