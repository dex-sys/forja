# Hermes samples

Compiled from our own `sample.js` with the official compilers (`hermesc -emit-binary`), nothing
here is someone else's code.

| File | Compiler | Bytecode |
|---|---|---|
| `hermes-engine_0.11.0.hbc` | npm `hermes-engine` 0.11.0 | 84 |
| `react-native_0.72.17.hbc` | the `hermesc` of npm `react-native` 0.72.17 | 94 |
| `react-native_0.76.9.hbc` | the `hermesc` of npm `react-native` 0.76.9 | 96 |
| `hermes-compiler_250829098.0.19.hbc` | npm `hermes-compiler` 250829098.0.19 | 98 |

The fixture APK `forja-hermes.apk` carries a copy of the 96 one as its bundle.
