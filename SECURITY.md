# Seguridad

Forja abre APK que pueden ser maliciosos y se conecta a apps que pueden serlo. Un fallo que permita a uno de ellos afectar a tu
equipo nos importa más que cualquier función.

## Avisar de un fallo

**En privado, no en una issue pública:** en la pestaña
[Security → Report a vulnerability](https://github.com/dex-sys/forja/security/advisories/new) del repositorio. Solo lo ve quien
lo mantiene.

Cuenta qué versión usas, qué pasa y cómo repetirlo. Si hace falta un APK o un proyecto, mejor uno hecho para la prueba que uno
real. No adjuntes nada que no puedas compartir.

El arreglo se publica antes que los detalles, y quien avisa aparece en las notas de la versión si quiere.

## Versiones con arreglos

Solo la última publicada.

## Qué cuenta como fallo de seguridad

- Que un APK, un proyecto, un `.jadx`, un móvil o una app conectada ejecute algo en tu equipo, lea o escriba ficheros que no le
  tocan, o haga que Forja use la red sin que lo pidas.
- Que un script de Frida de un proyecto ajeno se cargue sin que lo hayas aprobado.
- Que un fichero pequeño deje Forja inservible.
- Que la ventana enseñe algo falso que lleve a una decisión peligrosa.

**No cuenta** lo que haga en el móvil un script que tú has aprobado, ni un fallo de jadx, Frida, `adb` u `objection` que no pase
por Forja: ese va a su proyecto. Si dudas, avisa igual.

---

**In English:** please report vulnerabilities privately through
[Security → Report a vulnerability](https://github.com/dex-sys/forja/security/advisories/new), not in a public issue. Only the
latest release gets fixes.
