# ADR-0009 · El proyecto con scripts: el mismo fichero, y una carpeta al lado

- **Estado:** **Decidido por el equipo** por encargo del PO (2026-12-24). Se implementa en el Sprint 6 y se
  confirma en su planning
- **Sustituido en parte por el [ADR-0011](0011-proyecto-en-un-fichero.md)** (2026-12-31): el proyecto guardado es un solo fichero.
  Esto sigue valiendo para el proyecto automático del perfil y para los guardados antes de la 1.0.0
- **Relacionado:** amplía el [ADR-0004](0004-formato-proyecto.md); RF-41, RF-59, RF-62, RNF-18

## Contexto

El proyecto es hoy un único JSON. Los scripts de Frida son código: se editan también fuera de Forja y se
comparan en git. Un APK parcheado pesa decenas de MB. Ninguno de los dos encaja dentro de un JSON.

## Opciones

| Opción | A favor | En contra |
|---|---|---|
| A. Los scripts dentro del JSON | Un solo fichero | Cada script sería una línea larguísima: ni se compara en git ni se abre en otro editor |
| B. El proyecto pasa a ser una carpeta | Todo junto | Cambia cómo se abre y se guarda todo lo que ya funciona, y obliga a convertir los proyectos de hoy |
| C. Un ZIP con todo dentro | Un solo fichero | No se puede versionar en git, y cada autoguardado lo reescribe entero |
| **D. El mismo JSON, y una carpeta con su nombre al lado** | Lo de hoy sigue igual; los scripts son ficheros normales | Son dos cosas que mover juntas |

## Decisión

**Opción D.** La carpeta se crea cuando hace falta por primera vez:

```
analisis.forja.json        el proyecto, como hoy
analisis.forja/
  scripts/login.js         cada script, un fichero normal
  sessions/…jsonl          la salida de una sesión, solo si el usuario la guarda
  patched/…apk             los APK parcheados
  .gitignore               excluye sessions/ y patched/
```

En el JSON se añade un solo campo:

```jsonc
"frida": {
  "scripts": [{ "id": "…", "file": "login.js", "enabled": true, "createdAt": "…" }],
  "target":  { "package": "com.example.app", "start": "attach" },
  "patched": [{ "file": "…", "sha256": "…", "abi": "arm64-v8a", "gadget": "17.31.1", "createdAt": "…" }]
}
```

- **`formatVersion` pasa a 2, pero solo en los proyectos que tienen algo de Frida.** Forja lee las dos
  versiones y escribe una u otra según haya o no `frida`; hoy escribe siempre la última que conoce, y eso
  cambia. Los proyectos de hoy se abren igual y no se reescriben por abrirlos.
- **Un Forja anterior rechaza un proyecto de la versión 2,** en vez de perder sus scripts. La 0.3.0, la
  primera que se publica con proyectos, ya lo hace también al abrir el APK, y no solo el proyecto.
- **"Save as" copia los scripts, no los APK parcheados,** que se pueden volver a hacer. Un APK parcheado que
  no está (también tras un `git clone`) se enseña como que falta, con "Patch again".
- **Si faltan los scripts al abrir,** el proyecto se abre y se dice cuáles no están.
- **La carpeta acompaña siempre a su proyecto.** Si el JSON se aparta por estar dañado, o "Save as" escribe
  encima de otro proyecto, su carpeta se aparta con él, con otro nombre. Un script nuevo nunca escribe sobre
  un fichero que el proyecto no tenga en su lista: toma otro nombre.
- **Un script cambiado desde otro editor se vuelve a leer.** Si también tiene cambios sin guardar en Forja,
  se pregunta.
- **Un proyecto automático con algo de Frida cuenta como trabajo del usuario** y nunca se borra solo, aunque
  solo tenga un APK parcheado o una sesión.
- **El número de serie del móvil no se guarda:** el proyecto se comparte.
- **El fichero puede venir de fuera:** un nombre de script no lleva carpetas ni es un enlace, y hay topes de
  500 scripts y 1 MB por script.
- `sessions/` se excluye de git porque la salida de una app puede llevar contraseñas y tokens. Lleva además su propio
  `.gitignore` (#240): el de la carpeta puede venir con el proyecto y decir otra cosa.

## Consecuencias

- (+) No se rompe ni se convierte ningún proyecto, y los scripts se versionan línea a línea.
- (−) Quien mueva solo el `.forja.json` pierde de vista los scripts. Forja lo avisa al abrirlo.

## Al implementarlo (S5-04, 2026-12-29)

- **Lo que se aparta lleva el mismo final:** `p.forja.json.kept` y `p.forja.kept`. Quitándolo de los dos, vuelve.
- **"Save as" copia primero a una carpeta temporal** y le pone el nombre cuando está todo. Si no se puede escribir el
  proyecto, todo queda como estaba.
- **Al guardar por primera vez fuera del perfil,** los scripts de allí se quitan si la copia es idéntica. Lo que "Save as"
  no copia (sesiones, APK parcheados) se queda apartado.
- **Un script nuevo se escribe antes que el proyecto.** Un corte entre los dos deja un fichero que el proyecto no conoce, y
  que nadie sobrescribe.
- **La carpeta es la que está junto al fichero que se abre.** Si se abre a través de un enlace, se busca junto al enlace.

## Al implementarlo (S5-05, 2026-12-29)

- **Qué scripts se han leído se apunta en el perfil, nunca en el proyecto,** que podría decir de sí mismo que es de fiar:
  el SHA-256 de cada contenido aprobado, por script (`approved-scripts.json`). Si ese fichero falta o está dañado, se
  pide leerlos todos otra vez.
- **Se aprueba el texto que se ve, no el script.** Si cambió mientras se leía, no se aprueba. Lo escrito en Forja sobre un
  script aprobado sigue aprobado; tocar una letra de uno que no lo está no lo aprueba.
- **Lo escrito se guarda solo,** un segundo después de la última tecla y al salir del editor. Si otro programa cambió el
  fichero, no se escribe encima: se pregunta, también antes de cerrar.
- **Borrar quita el fichero y se puede deshacer mientras el proyecto siga abierto.** Lo que no se puede leer (un enlace, algo
  que no es texto) solo se quita de la lista.
- **Se vigila la carpeta,** y además se relee al volver a la ventana, por si el sistema no avisa.
