// Contract suite (ADR-0005): pins the behaviour of jadx that Forja relies on, through the
// adapter's API only, with smali fixtures written by us. Run it on every jadx upgrade.
plugins { id("forja.java-conventions") }

dependencies {
    testImplementation(project(":jadx-adapter"))
    // Compiles the .smali fixtures to dex inside the test: no Android SDK needed.
    testRuntimeOnly(libs.jadx.smali.input)
    testRuntimeOnly(libs.slf4j.simple)
}

// SymbolsOnLargeApkTest times symbols/search on a real APK, only when given one (S2-05): jadx needs
// a few gigabytes for an APK of 50 000 classes. The variable is an input, so a new APK runs it again.
tasks.test {
    val largeApk = providers.environmentVariable("FORJA_LARGE_APK")
    inputs.property("largeApk", largeApk.orElse(""))
    if (largeApk.isPresent) maxHeapSize = "4g"
}

// An APK built from the fixtures (S1-12): the release pipeline opens it from the packaged app,
// without the network, to prove that the AppImage decompiles. Its own source set: it is a tool,
// not a contract test, and it calls the smali assembler directly.
val fixture by sourceSets.creating

dependencies {
    "fixtureImplementation"(libs.smali)
}

tasks.register<JavaExec>("fixtureApk") {
    description = "Builds build/fixture/forja-fixtures.apk from the smali fixtures."
    val sources = layout.projectDirectory.dir("src/test/resources/fixtures")
    val out = layout.buildDirectory.file("fixture/forja-fixtures.apk")
    inputs.dir(sources)
    outputs.file(out)
    classpath = fixture.runtimeClasspath
    mainClass = "forja.fixture.FixtureApk"
    args(sources.asFile.path, out.get().asFile.path)
}
