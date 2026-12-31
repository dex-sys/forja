# ADR-0004 · Formato del fichero de proyecto: JSON propio y versionado

- **Estado:** **Aceptado** (PO, 2026-12-12)
- **Sustituido en parte por el [ADR-0011](0011-proyecto-en-un-fichero.md)** (2026-12-31): este JSON va ahora dentro de un
  `.forja`. Lo que dice no cambia
- **Relacionado:** RF-40–RF-45, RNF-23

## Contexto

El proyecto guarda el trabajo de análisis: renombres, notas, marcadores y estado de la UI.
Tiene que sobrevivir a actualizaciones de la app y de jadx, no corromperse ante un cierre
brusco y, como valor añadido para un investigador, poder **versionarse en git**. jadx-gui
tiene su propio formato `.jadx` (JSON con `projectVersion`, `files`, `codeData`,
`openTabs`...), pero es un formato **interno**, no una API estable.

## Opciones

| Opción | A favor | En contra |
|---|---|---|
| A. Reutilizar `.jadx` tal cual | Compatible con jadx-gui en ambos sentidos | Nos ata a un esquema interno que cambia; no tiene sitio para marcadores ni notas propias; los campos extra podrían romper jadx-gui |
| **B. JSON propio, versionado, con importación desde `.jadx`** | Esquema bajo nuestro control, legible y fácil de comparar en git; migraciones explícitas | Hay que mantener el importador (opcional, RF-45) |
| C. SQLite | Consultas, escalabilidad | Binario: no se puede revisar en git ni editar a mano; excesivo para unos cientos de entradas |

## Decisión

**Opción B.** Un fichero `<nombre>.forja.json`, con **JSON Schema** publicado en `docs/` y validado al cargar.

```jsonc
{
  "format": "forja-project",
  "formatVersion": 1,
  "createdWith": { "app": "0.3.0", "jadx": "1.5.6", "protocol": "1.0" },
  "inputs": [ { "path": "../apks/target.apk", "sha256": "…", "size": 48213312 } ],
  "jadxOptions": { "deobfuscation": false, "commentsLevel": "info" },
  "renames":   [ { "node": "Lcom/a/b;->a(I)V", "name": "decryptPayload" } ],
  "notes":     [ { "id": "n1", "node": "Lcom/a/b;", "line": 42, "text": "…", "createdAt": "…" } ],
  "bookmarks": [ { "id": "b1", "node": "Lcom/a/b;->a(I)V", "label": "cifrado" } ],
  "ui":        { "openTabs": ["Lcom/a/b;"], "activeTab": "Lcom/a/b;", "treeExpanded": ["com.a"] }
}
```

- Las **referencias** a nodos usan siempre nombres originales (ver arquitectura, §3).
- Las **rutas** de los APK se guardan relativas al fichero de proyecto cuando es posible, y
  el SHA-256 detecta si el APK ha cambiado.
- **Escritura atómica:** fichero temporal, `fsync` y `rename`. **Autoguardado** con
  *debounce* de 2 s.
- **Migraciones:** `formatVersion` sube con cada cambio incompatible, y hay migradores
  encadenados con tests.
- La **caché** de código decompilado **no** va en el proyecto: va en
  `~/.cache/forja/<sha256>/`.
- Al cargar, `renames` y `notes` se traducen a `JadxCodeData` (renames y comments) en el
  adaptador.

### Enmienda (S3-02, 2026-12-24)

- **`ui` es** `{ "tabs": [...], "active": 0 }` en lugar de `openTabs` y `activeTab`. Cada pestaña lleva
  `node` (la clase de nivel superior o el fichero del APK), `kind`, `name`, `view` (`java` o `smali`),
  `fixed` y, si se sabe, `line` y `column` del cursor, desde 1. `active` es un índice, o `null`. Las pestañas
  de grafo no se guardan. `treeExpanded` queda para S3-03.
- **El esquema** está en [`forja-project.schema.json`](../forja-project.schema.json). `jadxOptions` es
  opcional y Forja todavía no lo escribe.
- **Proyecto automático** en el perfil y enlace al guardado: ver la [arquitectura](../02-arquitectura.md).
- Los campos que una versión no conoce **se conservan** al volver a escribir.

### Enmienda (S3-05, 2026-12-24)

- **Una nota** es `{ "id", "node", "offset"?, "text", "createdAt", "updatedAt" }`. `offset` sustituye a
  `line`: es la posición (en unidades de código dex) de la instrucción dentro del método `node`; sin él, la
  nota va en la declaración de `node`. Una línea del código decompilado cambia al cambiar jadx o sus
  opciones; el símbolo y la instrucción, no. Hay una nota por ancla.
- `id` es un UUID, las fechas son ISO 8601 en UTC y los límites son 10 000 notas de 4 000 caracteres. Las
  entradas de `notes` que no son una nota válida (o repiten `id`, o pasan del límite) **se conservan** en el
  fichero y la app dice cuántas son.
- **Con más de 30 000 entradas en `renames`, `notes` o `bookmarks`, o más de un millón de valores en total, el
  fichero se rechaza** como dañado (#190). Forja lee 10 000 de cada y conserva las demás. No escribe lo que después no
  abriría: dice que no puede guardar, y por qué.
- **Las notas no se entregan a jadx** como `JadxCodeData`: las dibuja la app sobre el código, que no cambia.
  Así las posiciones del código siguen valiendo y una nota se ve igual en Java y en smali. Lo que dice la
  decisión sobre `JadxCodeData` queda solo para `renames`.

### Enmienda (S3-04, 2026-12-24)

- **Un marcador** es `{ "id", "node", "offset"?, "name"?, "createdAt" }`: una nota sin texto, atada igual.
  `name` sustituye a `label`, es opcional y tiene 200 caracteres como mucho; el límite son 10 000
  marcadores. Uno por ancla. Las entradas de `bookmarks` que no lo son **se conservan**, como las de `notes`.

### Enmienda (S3-03, 2026-12-24)

- `ui.tree` es `{ "expanded": [...], "selected"?, "filter"? }` (hasta 500 ids, padres antes que hijos) y
  cada pestaña puede llevar `top`, la primera línea a la vista. Sustituyen a `treeExpanded`.
- `formatVersion` sigue en 1: todo es opcional y un Forja anterior conserva lo que no conoce al reescribir.
- Son campos de comodidad: si uno está mal escrito se ignora (y no se vuelve a escribir), en vez de rechazar
  el fichero.

### Enmienda (S3-01, 2026-12-24)

- **Un renombre** es `{ "node", "name", "jadx"? }`: el símbolo por su id original (o la variable por su
  `renameId`) y el nombre dado. Uno por nodo y uno por familia de métodos, 10 000 como mucho; las entradas
  que no lo son **se conservan**. `jadx` solo va en las variables `#var:`, que otra versión puede numerar de
  otra forma: no se le aplican.
- No se traducen a `JadxCodeData` de una pieza: al abrir el APK el motor los recibe todos con `renames/set`,
  antes de que la ventana tenga nada. `formatVersion` sigue en 1.

### Enmienda (S3-13, 2026-12-28)

- **Importar un `.jadx`** solo añade entradas a `notes` y `renames`; el formato no cambia. Los nombres importados van
  detrás de los del usuario: si dos chocan, el motor devuelve el último. Un parámetro que jadx-gui guarda por su
  registro entra como `#arg:n`; las demás variables, como `#var:` con la versión de jadx abierta.
- Del `.jadx` solo se leen `files` (los nombres, para avisar si es de otro APK) y `codeData`.

### Enmienda (S3-07, 2026-12-28)

- **Las opciones de jadx no van en el proyecto:** son de cada ordenador, en sus Ajustes. Quien reciba un
  `.forja.json` puede ver otros nombres generados, pero las notas, los marcadores y los nombres del usuario caen en el
  mismo sitio con cualquier opción.

### Enmienda (S3-08, 2026-12-28)

- **La caché de `~/.cache/forja/<sha256>/`** guarda el texto que ha recorrido la búsqueda global, no las clases abiertas.
  No lleva ningún nombre del usuario y se puede borrar sin perder trabajo.

### Ampliación (Sprint 6, decidida el 2026-12-24)

El [ADR-0009](0009-proyecto-con-scripts.md) añade una carpeta al lado del fichero para los scripts de Frida, y
`formatVersion: 2` en los proyectos que los tengan.

## Consecuencias

- (+) El análisis se puede versionar y compartir sin compartir el APK.
- (−) No es compatible directamente con jadx-gui. Se mitiga con RF-45 (importar) y, en el
  backlog, exportación de mappings con `jadx-rename-mappings`.
