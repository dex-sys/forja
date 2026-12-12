# engine

Motor JVM de Forja sobre `jadx-core`: expone JSON-RPC 2.0 por stdio (ADR-0001) y aísla
la API de jadx en un único módulo (ADR-0005).

| Módulo | Contenido |
|---|---|
| `protocol` | DTOs, nombres de métodos, códigos de error y versión del protocolo. Solo depende del JDK (regla ArchUnit); su espejo en TypeScript es `app/src/shared/protocol.ts`, y un test comprueba que coinciden |
| `server` | `Main`, ciclo de vida de la sesión (`initialize`/`shutdown`/`exit`) y `Tasks`, el único camino para las peticiones con trabajo real: pool de trabajo, progreso y cancelación |
| `jadx-adapter`, `contract-tests` | Llegan con S1-05 |

```sh
./gradlew build                      # Spotless, compilación, tests y reglas ArchUnit
./gradlew spotlessApply              # aplica el formato
./gradlew :server:installDist        # build/install/forja-engine (lo usa `npm run dev` de la app)
```

## Protocolo (versión 0.1)

Framing `Content-Length` sobre stdin/stdout. **stdout solo lleva mensajes JSON-RPC**: los logs
y cualquier `System.out` van a stderr (lo verifica `EngineProcessTest`).

| Mensaje | Dirección | Notas |
|---|---|---|
| `initialize {protocolVersion, client}` | app → motor | Devuelve `{protocolVersion, engine: {version, javaVersion, pid}}`. Si la versión **mayor** no coincide: error `-32010` y la app no usa el motor |
| `shutdown` | app → motor | Cancela las tareas en curso. Después solo se acepta `exit` |
| `exit` | app → motor | Sale con código 0 tras `shutdown`, con 1 si no. Cerrar stdin equivale a `exit` |
| `$/cancelRequest {id}` | app → motor | La petición responde `-32800`; la tarea para en su siguiente comprobación |
| `$/progress {token, value}` | motor → app | `begin`/`report`/`end` (forma de LSP) si la petición trae `progressToken` |

Errores: `-32002` antes de `initialize`, `-32600` tras `shutdown`, `-32602` parámetros no
válidos, `-32603` error interno con un mensaje legible (la traza va a stderr).
