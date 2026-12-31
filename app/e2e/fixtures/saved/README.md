# Lo que guardó cada versión

El mismo trabajo, hecho en la interfaz de cada versión publicada y guardado por ella: el proyecto y, en `profile/`, los
ajustes y los recientes. Solo se ha cambiado la carpeta temporal por `/media/ana`. Lo abre `e2e/compat.spec.ts`.

**No se edita ni se vuelve a generar lo que ya hay:** es lo que tienen los usuarios. El APK es el de pruebas del motor, y se
guarda aquí porque el proyecto lleva su SHA-256.

## Al publicar una versión

Con el AppImage publicado, desde `app/`:

```sh
V=0.5.0
./Forja-$V-x86_64.AppImage --appimage-extract    # en una carpeta aparte
R=<esa carpeta>/squashfs-root/resources
FORJA_E2E_APP=$R/app.asar FORJA_ENGINE_LIB=$R/engine/lib FORJA_JAVA=$R/engine/jre/bin/java \
  FORJA_E2E_APK=$PWD/e2e/fixtures/saved/forja-fixtures.apk \
  FORJA_SAVED_VERSION=$V FORJA_SAVED_WITH=names,settings,scripts \
  npx playwright test -c e2e/bench/playwright.config.ts save-as-version
```

La app empaquetada no se deja depurar, así que su código y su motor se ejecutan con el Electron de desarrollo, que tiene que
ser de la misma versión. `FORJA_SAVED_WITH` dice qué tenía ya esa versión: la 0.3.0, nada de la lista; la 0.4.0 y la 0.4.1,
`names,settings`. Desde la 1.0.0-rc.2, también `one-file`: el proyecto es un `.forja` y no un JSON con su carpeta (ADR-0011); con la
primera que lo guarde así hay que enseñárselo a `homeOf`, en `compat.spec.ts`.
