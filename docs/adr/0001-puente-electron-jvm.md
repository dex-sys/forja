# ADR-0001 · Puente Electron ↔ JVM: JSON-RPC 2.0 por stdio

- **Estado:** **Aceptado** (PO, 2026-12-12)
- **Relacionado:** RNF-01, RNF-16, RNF-17, RNF-23

## Contexto

El análisis vive en `jadx-core` (JVM) y la UI en Electron (Node + Chromium), así que hace
falta un canal local entre los dos procesos. Condiciones: nada de red, cancelación y
progreso para operaciones largas, payloads medianos (el código de una clase puede ocupar
varios MB) y un ciclo de vida atado a la app.

## Opciones

| Opción | A favor | En contra |
|---|---|---|
| **A. JSON-RPC 2.0 por stdio** (framing `Content-Length`, como LSP) | Sin puertos ni superficie de red; ningún otro proceso local puede conectarse; el motor muere solo cuando se cierra stdin; bibliotecas maduras en ambos lados; fácil de probar con tuberías | Un único cliente (suficiente); stdout tiene que estar limpio; los binarios (imágenes) van en base64 o por fichero temporal |
| B. HTTP + WebSocket en 127.0.0.1 | Fácil de depurar con curl o el navegador; varios clientes | **Abre un puerto**: necesita token contra otros procesos locales y contra ataques desde el navegador (DNS rebinding, CSRF a localhost); posibles conflictos de puerto; choca con el espíritu de RNF-16 |
| C. gRPC por socket Unix | Tipado fuerte, streaming | Herramientas pesadas en Electron (código generado, protobuf); poco beneficio a esta escala |
| D. JNI / GraalVM polyglot embebido | Sin IPC | Complejidad y fragilidad extremas; un fallo de la JVM tira la app |

## Decisión

**Opción A.** JSON-RPC 2.0 sobre stdin/stdout con framing `Content-Length`.

- **Motor:** `org.eclipse.lsp4j:org.eclipse.lsp4j.jsonrpc`, una biblioteca genérica, no
  atada a LSP, muy probada y con soporte de `$/cancelRequest`. Licencia EPL-2.0, compatible
  con distribuirla como dependencia binaria. Se declara en el inventario de licencias.
- **Electron:** `vscode-jsonrpc` (MIT) en el proceso **main**, con el mismo framing, así que
  la interoperabilidad está garantizada.
- El renderer **nunca** habla con el motor directamente: usa una API tipada que el preload
  expone con `contextBridge`, y el main la valida y la reenvía.
- **Logs** del motor por stderr. `System.out` se redirige a stderr al arrancar.
- **Progreso** con notificaciones `$/progress` y token. **Cancelación** con
  `$/cancelRequest`.
- **Versionado:** `initialize` intercambia `protocolVersion` (semver). Si las versiones
  mayores no coinciden, la app no arranca el motor y lo explica.

## Validación (spike S1-03, 2026-12-12)

Ida y vuelta p50 de 0,31 ms; 2 MB por RPC en 19 ms (p50) con un bloqueo máximo del event loop
del main de unos 10 ms; el motor sale solo en 100–245 ms al cerrar stdin. **Se mantiene el
cliente en el main**; no hace falta `utilityProcess`. Ver
[`docs/spikes/s1-03-puente-stdio.md`](../spikes/s1-03-puente-stdio.md).

## Consecuencias

- (+) Ninguna superficie de red: RNF-16 se cumple por construcción.
- (+) El motor se puede probar solo: `echo` de mensajes con framing contra el binario.
- (−) Si el main se satura de JSON grande, la UI de ventanas podría resentirse. **Mitigación
  medida en el spike del Sprint 1:** si aparece jank, el cliente RPC pasa a un
  `utilityProcess` y se conecta al renderer con un `MessagePort`, sin que el main esté en el
  camino de los datos.
- (−) Las imágenes de recursos se transfieren en base64 hasta un límite. Por encima, el
  motor escribe un fichero temporal en un directorio privado (0700) y el renderer lo lee
  mediante un protocolo `app://` restringido.
