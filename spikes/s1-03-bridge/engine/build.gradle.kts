// SPIKE S1-03: código desechable. No forma parte del build del producto.
plugins {
    application
}

repositories {
    mavenCentral()
    google() // smali-baksmali (dependencia de jadx-dex-input) solo está en el Maven de Google
}

dependencies {
    implementation("io.github.skylot:jadx-core:1.5.6")
    implementation("io.github.skylot:jadx-dex-input:1.5.6")
    implementation("org.eclipse.lsp4j:org.eclipse.lsp4j.jsonrpc:1.0.0")
    runtimeOnly("org.slf4j:slf4j-simple:2.0.18")
}

java { toolchain { languageVersion = JavaLanguageVersion.of(25) } }

application { mainClass = "forja.spike.Main" }
