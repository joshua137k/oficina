# What belongs to other people

## Included in Oficina

| What | Where | Licence |
|---|---|---|
| [Rapier](https://rapier.rs) 2D and 3D (Dimforge) | the «jogo» physics, compiled in `programa/nucleo/pronto` | Apache 2.0 |
| [wasm-bindgen](https://github.com/wasm-bindgen/wasm-bindgen) | the link between Rust and JavaScript, in the same folder | MIT or Apache 2.0 |
| [libm](https://github.com/rust-lang/compiler-builtins) | the «real» physics (`motores/Fisica`) | MIT |
| [wgpu](https://wgpu.rs), pollster, bytemuck, serde_json, png, gltf | `motores/Luz/lightrender.exe` | MIT or Apache 2.0 (bytemuck also zlib) |
| [Prettier](https://prettier.io) | `programa/nucleo/terceiros/prettier` | MIT, in its own folder |
| KEMAR head responses (MIT Media Lab, Bill Gardner and Keith Martin) | `motores/GameEngine/motor/audio3d/hrtf.bin` | free to use, with credit to the authors |
| Three environments from [Poly Haven](https://polyhaven.com) | `motores/GameEngine/exemplos/ambientes` | CC0 |

## Downloaded separately, if you want to build

`install-compiler.cmd` gets these tools from the sites of the people who make them. They are not included in Oficina.

| What | For | Licence |
|---|---|---|
| [Python](https://www.python.org) | Windows and Android | PSF |
| [Go](https://go.dev) | Windows | BSD |
| [Eclipse Temurin (Java 17)](https://adoptium.net) | Android | GPL 2 with the Classpath exception |
| [Gradle](https://gradle.org) | Android | Apache 2.0 |
| Android tools and SDK (Google) | Android | Android SDK licence, which you have to accept |

An `.exe` or an `.apk` carries libraries with their own licences. If you distribute your app, include their notices:

- **`.exe`:** go-webview2, go-winloader, beeep and others, in `programa/compilador/templates/desktop/go.mod.windows`.
- **`.apk`:** androidx.webkit, OkHttp and Kotlin, in `programa/compilador/templates/android/app/build.gradle.kts`.
