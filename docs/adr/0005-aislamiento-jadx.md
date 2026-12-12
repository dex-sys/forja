# ADR-0005 · Capa anticorrupción frente a jadx y suite de contrato

- **Estado:** **Aceptado** (PO, 2026-12-12)
- **Relacionado:** RNF-20, RNF-21

## Contexto

La API de `jadx-core` (`jadx.api.*`) es pública, pero no garantiza estabilidad semántica
entre versiones menores. Por ejemplo, la carga de entradas se movió en su día a plugins (`jadx-dex-input`, etc.). Además,
la última versión publicada en GitHub es la **1.5.7** (18-11-2026), pero en **Maven
Central** solo está hasta la **1.5.6**.

## Decisión

1. **Módulos del motor:** `protocol` (DTOs propios), `jadx-adapter` (el **único** que
   importa `jadx.*`), `server` y `contract-tests`. Una regla de **ArchUnit** hace fallar el
   build si `jadx.*` aparece fuera del adaptador.
2. **Versión fijada** en `gradle/libs.versions.toml`: `jadx = "1.5.6"` desde Maven Central
   (`io.github.skylot:jadx-core`, `jadx-dex-input`, y `jadx-smali-input` solo para tests).
   **Repositorios: `mavenCentral()` y `google()`**, porque `jadx-dex-input` depende de
   `com.android.tools.smali:smali-baksmali`, que solo publica Google (spike S1-03).
   Se sube a la 1.5.7 cuando esté publicada, o se compila desde el tag con *composite build*
   si hiciera falta algún arreglo concreto.
3. **Suite de contrato:** fixtures **smali escritas por nosotros** (`jadx-smali-input` las
   compila a dex en el propio test, sin Android SDK y sin problemas de licencia). Cubren
   herencia, clases internas, sobrecargas, lambdas, campos estáticos y recursos mínimos. Cada
   operación del protocolo tiene tests: árbol, código con anotaciones, ir a definición, usos,
   smali, renombrar más recargar, y recursos.
4. **Corpus de rendimiento** (no va en el repo): APKs de F-Droid (software libre) descargados
   por un job manual con checksum fijado, más los APKs que aporte el PO de forma local.
5. Las actualizaciones de jadx van en **un PR dedicado**: suite de contrato, benchmark y
   nota en el CHANGELOG.

## Consecuencias

- (+) Un cambio de API de jadx toca un solo módulo y la suite indica exactamente qué se ha
  roto.
- (−) Hay una capa de traducción de DTOs que mantener. Es un coste aceptable.
