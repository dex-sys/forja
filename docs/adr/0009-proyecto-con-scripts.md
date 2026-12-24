# ADR-0009 · El proyecto con scripts: el mismo fichero, y una carpeta al lado

- **Estado:** **Decidido por el equipo** por encargo del PO (2026-12-24). Se implementa en el Sprint 5 y se
  confirma en su planning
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

- **`formatVersion` pasa a 2, pero solo en los proyectos que tienen algo de Frida.** Un Forja anterior los
  rechaza con el aviso que ya existe. Si los aceptara, "Save as" dejaría los scripts atrás. Los demás
  siguen en la 1.
- **Los proyectos de hoy se abren igual** y no se reescriben por abrirlos.
- **"Save as" copia la carpeta de los scripts.** Si falta al abrir, el proyecto se abre y se dice qué
  scripts no están.
- **Un script cambiado desde otro editor se vuelve a leer.** Si también tiene cambios sin guardar en Forja,
  se pregunta.
- **Un proyecto automático con scripts nunca se borra solo,** igual que los que tienen notas.
- **El número de serie del móvil no se guarda:** el proyecto se comparte.
- **El fichero puede venir de fuera:** un nombre de script no lleva carpetas ni es un enlace, y hay topes de
  500 scripts y 1 MB por script.
- `sessions/` se excluye de git porque la salida de una app puede llevar contraseñas y tokens.

## Consecuencias

- (+) No se rompe ni se convierte ningún proyecto, y los scripts se versionan línea a línea.
- (−) Quien mueva solo el `.forja.json` pierde de vista los scripts. Forja lo avisa al abrirlo.
