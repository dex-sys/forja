# engine

Motor JVM de Forja sobre `jadx-core`: expone JSON-RPC 2.0 por stdio (ADR-0001) y aísla
la API de jadx en un único módulo (ADR-0005).

Módulos: `protocol` (versión y tipos del protocolo) y `server` (punto de entrada). Llegan en
S1-04 y S1-05: el servidor JSON-RPC, `jadx-adapter` y `contract-tests`.

```sh
./gradlew build                      # Spotless, compilación y tests
./gradlew spotlessApply              # aplica el formato
./gradlew :server:installDist        # build/install/forja-engine/bin/forja-engine
```
