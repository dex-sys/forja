# Compatibilidad: qué se promete desde la 1.0.0

Lo que guardes hoy se abrirá mañana. Vale para toda la serie 1.x (S7-01, #239).

| Qué | Qué se promete |
|---|---|
| **El proyecto** (`.forja`; antes de la 1.0.0, `.forja.json` y su carpeta) | Una versión abre los proyectos de todas las anteriores, desde la 0.3.0, que fue la primera con proyectos. Al guardarlos no pierde nada, tampoco los campos que no conoce, ni los convierte sin preguntar |
| **Un proyecto de una versión posterior** | Si su `formatVersion` es mayor que el que se conoce, se rechaza diciendo por qué, y el fichero no se toca. Si es el mismo, se abre. Las pestañas de un tipo que no conoce no salen, y se quitan al guardar |
| **Cuándo sube `formatVersion`** | Solo si una versión anterior perdería o entendería mal algo. Un campo nuevo que se puede ignorar no lo sube |
| **Los ajustes y los ficheros recientes** | Se leen los de versiones anteriores. Un ajuste que falta o no vale toma su valor de fábrica, sin tocar los demás |
| **La línea de comandos** | `forja [fichero]` abre un APK, un DEX o un proyecto. `--` acaba las opciones, para los ficheros que empiezan por guion |

## Qué no se promete

- **Volver a una versión anterior.** Suele funcionar, pero una versión anterior quita de los ajustes lo que no conoce, y
  rechaza los proyectos de un formato posterior. Un `.forja` no se abre antes de la 1.0.0. De los de antes, los que tienen
  scripts de Frida no se abren antes de la 0.5.0.
- **El mismo código decompilado.** Cambia con la versión de jadx y sus opciones. Las notas, los marcadores y los nombres van
  atados al símbolo original, no a la línea. Los nombres de variables son la excepción: con otra versión de jadx se guardan,
  pero no se aplican.
- **La caché** (`~/.cache/forja`), que se puede borrar siempre.
- **Lo interno:** el protocolo entre la ventana y el motor, el puente de Frida y las variables de entorno `FORJA_*`.

## Cómo se comprueba

`app/e2e/compat.spec.ts` abre en cada PR lo que guardó de verdad cada versión publicada, lo cambia, lo guarda y compara. Al
publicar una versión se añade lo suyo: [cómo](../app/e2e/fixtures/saved/README.md).

El formato está en el [ADR-0011](adr/0011-proyecto-en-un-fichero.md), que dice cómo es el fichero, y en el
[ADR-0004](adr/0004-formato-proyecto.md), que dice cómo es su JSON, con su [esquema](forja-project.schema.json).
