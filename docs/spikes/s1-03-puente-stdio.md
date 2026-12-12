# Spike S1-03: puente Electron ↔ JVM por stdio

> **Issue:** #3 · **Fecha:** 2026-12-12 · **Timebox:** 1 día (consumido: medio)
> **Prototipo (desechable):** [`spikes/s1-03-bridge/`](../../spikes/s1-03-bridge/) · **Datos
> en bruto:** `spikes/s1-03-bridge/results/*.json`

## Pregunta

¿Se sostiene el ADR-0001 (JSON-RPC 2.0 por stdio, con el cliente en el proceso main de
Electron) con un APK real, y qué cifras reales tenemos para los RNF de arranque, latencia,
carga y decompilación?

## Montaje

- **Motor:** Java 25, `jadx-core` y `jadx-dex-input` 1.5.6, `lsp4j.jsonrpc` 1.0.0.
  `System.out` se redirige a stderr al arrancar. Métodos: `initialize`, `ping`, `echo(n)`,
  `open(apk)` y `classCode(clase)`.
- **Electron 45.7.0** (main) con `vscode-jsonrpc` 10.0.2. El renderer tiene `sandbox`,
  `contextIsolation`, CSP y una API de preload mínima. El código se pinta con
  `textContent`.
- **Equipo de referencia (el del PO):** Intel Xeon E5-1650 (Sandy Bridge, 2012, 6 núcleos
  / 12 hilos, **sin AVX2**), 15 GB de RAM (entre 2 y 5 GB libres durante las pruebas),
  Debian 13 con Hyprland.
- **Corpus** (F-Droid, software libre, fuera del repo):

| APK | Tamaño | Clases (con internas) | SHA-256 |
|---|---|---|---|
| `de.markusfisch.android.binaryeye_184.apk` | 7,2 MB | 2 898 (3 059) | `6995b9a4242ea54141ac0a31a8b933a764c84d64e45d6082a33d7d808fdabedb` |
| `org.schabi.newpipe_1017.apk` | 16,2 MB | 7 723 (11 521) | `576228432fd261ab3d34b30ea9d5a23b3d53022e18c98f5b5e2e18b885988f05` |
| `im.vector.app_40106624.apk` (Element) | 70,4 MB | 31 420 (66 024) | `6ce8ee6c3a5a76ab2928f3f3b6e3934c352a3fd6bf76b7ff3dc291c6cbd928de` |


## Resultados

### Arranque del motor (RNF-06: ≤ 2 s)

| | Mediana de spawn → `initialize` (10 arranques) | Uptime de la JVM |
|---|---|---|
| Sin caché AOT | **414 ms** (394–434) | 369 ms |
| Con caché AOT (JDK 25, 28 MB) | 418 ms (387–435) | 396 ms |

✅ **Cumple con mucho margen.** La caché AOT **no mejora** la disponibilidad, porque al
llegar `initialize` todavía no se ha cargado nada de jadx. Sí acelera el trabajo de jadx un
10–15 %: `load()` del APK pequeño baja de 2,8 a 2,4 s y el de Element de 25,0 a 21,7 s.

### Latencia y payloads (ADR-0001)

| Medida | Resultado |
|---|---|
| Ida y vuelta de una petición trivial (500 muestras) | p50 **0,31 ms** · p95 0,5 ms · máx. 1,6 ms |
| Payload de 2 MB por RPC (motor → main) | p50 **18–19 ms** · máx. 62–72 ms |
| Reenvío de 2 MB main → renderer por IPC | p50 **3 ms** · máx. 5 ms |
| Bloqueo máximo del event loop del main durante los payloads | **8–10,5 ms** |
| Cierre del motor al cerrar stdin | **100–245 ms**, sale solo |

✅ **El ADR-0001 se confirma tal cual**: el cliente RPC puede vivir en el main y no hace
falta un `utilityProcess`. Una vez, de cuatro pasadas, el event loop se bloqueó **229 ms**
durante la carga de Element y no se ha podido reproducir. No venía de los logs (son
mínimos). El smoke e2e (S1-11) lo vigilará.

### Carga del APK (RNF-02: árbol navegable en ≤ 10 s con unas 30 000 clases)

| APK | `load()` | Heap tras GC |
|---|---|---|
| Binary Eye (2,9 k clases) | 2,4–2,9 s | 100 MB |
| NewPipe (7,7 k) | 4,2–5,0 s | 267 MB |
| **Element (31,4 k)** | **20–25 s** | **1,5 GB** |

❌ **RNF-02 no se cumple en el equipo de referencia** (riesgo R-1 materializado).
Diagnóstico:

- `load()` es **prácticamente monohilo**: con 1 hilo y con 11 tarda lo mismo (23,1 frente
  a 23,0 s), y saltarse los recursos tampoco cambia nada (22,8 s).
- Según 18 muestras de pila tomadas durante la carga, **cerca de la mitad del tiempo se va
  en `UsageInfoVisitor`**, que jadx usa para precalcular los **usos (xrefs)** de todo el
  APK. El resto: el grafo de clases (`ClspGraph`) y el parseo del dex.
- El coste es de jadx y no de Forja: jadx-gui usa el mismo `load()` y tarda lo mismo en esta
  máquina. En una CPU moderna (unas 2 veces más rendimiento por núcleo) rondaría los 10 s.
- `load()` **no se puede cancelar** por API. **Cancelar = matar y relanzar el motor**:
  cuesta unos 0,4 s y no deja estado a medias.

### Decompilación de una clase (RNF-03)

Muestra aleatoria de 30 clases de la app por APK (semilla fija), tiempo de pared desde
Electron:

| APK | 1ª vez p50 | 1ª vez p95 | 1ª vez máx. | Desde caché p95 |
|---|---|---|---|---|
| Binary Eye | 10 ms | 261 ms | 1,8 s | 1,7 ms |
| NewPipe | 17 ms | **1,42 s** | 1,5 s | 1,8 ms |
| Element | 20 ms | 132 ms | **3,7 s** | 1,1 ms |

✅ **El p95 ≤ 1,5 s se cumple, aunque justo en NewPipe**, y la caché responde en unos 2 ms
(el objetivo es ≤ 150 ms, más el pintado). Los máximos de 1,8 y 3,7 s existen: el
indicador de carga a partir de 150 ms (criterio de S1-10) es necesario, no opcional.

## Otros hallazgos

1. **Build:** `jadx-dex-input` depende de `smali-baksmali` 3.0.9, que **solo está en el
   Maven de Google** (`google()`), no en Maven Central. Esto va al ADR-0005.
2. **Tu CPU no tiene AVX2.** El extractor nativo del instalador de Electron 45 cae con
   **SIGILL**. Solución: verificar el zip contra `checksums.json` y extraerlo a mano
   (hecho). Riesgo nuevo **R-11**: cualquier módulo nativo de npm puede fallar en tu
   equipo. Regla: **evitar dependencias nativas** y, si alguna es imprescindible,
   probarla en tu máquina. En CI no pasa, porque los runners de GitHub tienen AVX2.
3. **Electron 45 necesita Node ≥ 22.12** para instalarse. Tu Node 20.19 no sirve, así que
   el proyecto fija Node 24 LTS.
4. **Electron 45 arranca en Wayland nativo** en Hyprland por defecto (ozone `auto`).
   Funciona; avisa de que Vulkan no es compatible con Wayland, sin efecto práctico.
   RNF-14 se probará en los dos modos.
5. **Higiene de stdout:** redirigir `System.out` a stderr basta. El framing no se rompió
   en ninguna ejecución.

## Conclusiones y decisiones

| # | Decisión | Afecta a |
|---|---|---|
| 1 | El **ADR-0001 se confirma**: stdio, JSON-RPC y cliente en el main | S1-04, S1-07 |
| 2 | **Cancelar una carga = reiniciar el motor** (no hay cancelación en jadx) | S1-05, S1-08 |
| 3 | **La caché AOT sale del S1-12** (ya era la segunda en el orden de recorte) y pasa al S3-08 como optimización de `load()` | S1-12, S3-08, ADR-0003 |
| 4 | Repositorio `google()` en el build del motor | S1-04, ADR-0005 |
| 5 | Nada de dependencias nativas de npm sin probarlas en el equipo del PO (R-11) | Todas |
| 6 | **RNF-02 recalibrado: el PO eligió la opción A** el 2026-12-12 | RNF-02, S3-08 |

### Propuesta para RNF-02

> **Decisión del PO (2026-12-12): opción A.** RNF-02 queda recalibrado en
> `docs/01-requisitos.md`.

- **A (recomendada). Recalibrar:** feedback en menos de 200 ms; la UI responde durante
  toda la carga; se puede cancelar; progreso por fases y tiempo transcurrido visibles; y
  carga **no más lenta que jadx-gui en la misma máquina (+10 %)**. Cifra de referencia en
  tu equipo: Element (31 k clases), 20–25 s. En S3-08, la caché AOT (−13 %) y medir de
  nuevo.
- **B. Mantener ≤ 10 s:** exigiría paralelizar `UsageInfoVisitor` dentro de jadx (una
  contribución upstream que no controlamos) o retrasar el cálculo de los xrefs, lo que
  rompe el panel de usos tal como está diseñado. Riesgo alto y fuera del alcance de v1.
