# ADR-0011 · El proyecto, en un solo fichero comprimido

- **Estado:** **Aceptado** (PO, 2026-12-31), para la 1.0.0 (#264)
- **Relacionado:** sustituye al [ADR-0004](0004-formato-proyecto.md) y al [ADR-0009](0009-proyecto-con-scripts.md) en **dónde** se
  guarda el proyecto. Lo que dice el JSON no cambia. RF-41, RF-59, RNF-18

## Contexto

Un proyecto con scripts eran dos cosas: `p.forja.json` y la carpeta `p.forja/`. Se eligió así para comparar los scripts en git
línea a línea. Al usarla, el PO prefiere un solo fichero que ocupe poco, con el JSON dentro, aunque tarde algo más en abrirse.

## Opciones

| Opción | A favor | En contra |
|---|---|---|
| A. Como estaba: JSON y carpeta | Se compara en git | Dos cosas que mover juntas; es lo que se quiere quitar |
| B. Un JSON con los scripts dentro, comprimido con gzip | Lo más simple de escribir | Sin Forja no se puede sacar un script; no hay sitio para otras cosas |
| **C. Un ZIP con el JSON y los scripts** | Un fichero; lo abre cualquier programa de ZIP; cabe algo nuevo sin romper lo anterior | Hay que leer ZIP que vienen de fuera; ya no se compara en git |

## Decisión

**Opción C.** `nombre.forja` es un ZIP normal:

```
project.json        el JSON de siempre (ADR-0004), con su formatVersion
scripts/login.js    cada script
```

- **Todo se escribe junto y de una vez,** a un temporal que luego toma el nombre. Un corte deja el fichero de antes, entero.
- **Mientras el proyecto está abierto, sus scripts son ficheros normales** en una carpeta del perfil
  (`projects/open/…/scripts`), que se abre con el botón de la carpeta que hay sobre cada script. Se editan ahí con
  cualquier programa, y Forja lleva cada cambio al `.forja`.
- **Lo que otro programa borra o estropea ahí no se pierde:** el `.forja` conserva lo último que se pudo leer. Un script solo se
  quita desde Forja.
- **Si Forja se corta, o se edita un script con ella cerrada,** lo que hay en esa carpeta vale al volver a abrir, siempre que el
  `.forja` sea el mismo que se dejó. Si es otro, manda el `.forja`. Se guardan las carpetas de los últimos 20.
- **Lo que esta versión no conoce dentro del ZIP se conserva,** como los campos desconocidos del JSON.
- **La salida de una sesión no va dentro.** Puede llevar contraseñas y el proyecto se comparte: "Save…" pregunta dónde
  guardarla. Los APK parcheados tampoco: ya se guardaban donde dice el usuario.
- **El proyecto automático del perfil sigue como estaba,** un JSON y una carpeta. No lo ve nadie, y así una versión anterior aún
  lo entiende.

### Los proyectos de antes

Se abren igual y siguen guardándose como estaban hasta que el usuario quiera. Al abrir uno, Forja pregunta una vez por sesión si
lo convierte, y qué hace con lo viejo: a la papelera, o que se quede con `.kept` al final del nombre. Nunca borra nada, y lo que
no ha entrado en el `.forja` (una sesión guardada, un script que no se puede leer) no va a la papelera, aunque se pida.

### Un fichero que viene de fuera

- 81 MB el fichero, 80 MB todo lo de dentro, 1.000 entradas, 20 MB el JSON y 1 MB cada script. Se comprueba lo que dice
  la lista **antes** de descomprimir, y al descomprimir no sale más de lo que dijo. Lo que Forja no abriría, tampoco lo escribe.
- **Ningún nombre del ZIP decide dónde se escribe:** solo sale a la carpeta lo que es `scripts/` más un nombre de script válido,
  sin carpetas. Lo demás se conserva sin sacarlo.
- Se rechaza si está cifrado, si repite un nombre, si no cuadra un CRC o si sus entradas comparten bytes.
- **El lector es propio,** unas 100 líneas sobre el `zlib` de Node: solo hace falta un caso del formato, y una dependencia
  más traería el resto.

## Consecuencias

- (+) Una sola cosa que mover y copiar, comprimida.
- (−) Ni el proyecto ni los scripts se comparan ya en git.
- (−) Cada guardado escribe el fichero entero. Los scripts que no cambian no se vuelven a comprimir.
- (−) Una versión anterior a la 1.0.0 no abre un `.forja`.
