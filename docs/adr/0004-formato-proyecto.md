# ADR-0004 · Formato del fichero de proyecto: JSON propio y versionado

- **Estado:** **Aceptado** (PO, 2026-12-12)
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

## Consecuencias

- (+) El análisis se puede versionar y compartir sin compartir el APK.
- (−) No es compatible directamente con jadx-gui. Se mitiga con RF-45 (importar) y, en el
  backlog, exportación de mappings con `jadx-rename-mappings`.
