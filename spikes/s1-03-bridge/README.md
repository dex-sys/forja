# Spike S1-03: puente stdio (código desechable)

> ⚠️ **No es código de producto.** No forma parte del build ni de la CI. Se conserva para
> poder reproducir las mediciones del informe
> [`docs/spikes/s1-03-puente-stdio.md`](../../docs/spikes/s1-03-puente-stdio.md).

## Reproducir

Necesitas JDK 25, Gradle 9 y Node ≥ 22.12. Los APKs del corpus van en `corpus/` (ignorado
por git).

```sh
cd engine && gradle installDist                       # motor (jadx-core 1.5.6)
cd ../electron && npm install                         # Electron 45.7.0 + vscode-jsonrpc
npx install-electron --no                             # si cae con SIGILL (CPU sin AVX2): ver el informe
./node_modules/.bin/electron . --apks=../../../corpus/a.apk,../../../corpus/b.apk \
    --out=../results/run.json --shot=../results/class-view.png
node startup.js                                        # arranque: 10 veces, con y sin AOT
node load.js ../../../corpus/x.apk 0 0                 # solo load(): apk, skipResources, hilos
```

La caché AOT se genera con
`java -XX:AOTCacheOutput=build/engine.aot -cp "build/install/forja-spike-engine/lib/*" forja.spike.Main --train <apk>`
(el classpath tiene que ser la lista explícita de jars).
