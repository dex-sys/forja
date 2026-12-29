// Contract suite (ADR-0005): pins the behaviour of jadx that Forja relies on, through the
// adapter's API only, with smali fixtures written by us. Run it on every jadx upgrade.
plugins { id("forja.java-conventions") }

// The fixtures' tools: see below.
val fixture by sourceSets.creating

dependencies {
    testImplementation(project(":jadx-adapter"))
    // To break the bytecode of a method on purpose (TraceContractTest).
    testImplementation(libs.smali)
    // Compiles the .smali fixtures to dex inside the test: no Android SDK needed.
    testRuntimeOnly(libs.jadx.smali.input)
    testRuntimeOnly(libs.slf4j.simple)
    // ArscBuilder: a table with strings, without aapt2 (S2-11).
    testImplementation(sourceSets["fixture"].output)
}

// SymbolsOnLargeApkTest times symbols/search on a real APK, only when given one (S2-05): jadx needs
// a few gigabytes for an APK of 50 000 classes. The variable is an input, so a new APK runs it again.
tasks.test {
    val largeApk = providers.environmentVariable("FORJA_LARGE_APK")
    inputs.property("largeApk", largeApk.orElse(""))
    // Each class keeps the project it opened, 35 MB with Android's own classes: together they pass
    // Gradle's 512 MB.
    maxHeapSize = if (largeApk.isPresent) "4g" else "1g"
}

// An APK built from the fixtures (S1-12): the release pipeline opens it from the packaged app,
// without the network, to prove that the AppImage decompiles, and the end-to-end tests (S1-11) run
// on it. Its own source set: it is a tool, not a contract test, and it calls the smali assembler
// directly. What only those flows need is in src/fixture, out of the contract tests' counts.
dependencies {
    "fixtureImplementation"(libs.smali)
}

val traceApk = tasks.register<JavaExec>("traceApk") {
    description = "Builds build/fixture/forja-trace.apk from the smali of the trace (S3-16)."
    val smali = layout.projectDirectory.dir("src/test/resources/trace")
    val resources = layout.projectDirectory.dir("src/fixture/apk")
    val out = layout.buildDirectory.file("fixture/forja-trace.apk")
    inputs.dir(smali)
    inputs.dir(resources)
    outputs.file(out)
    classpath = fixture.runtimeClasspath
    mainClass = "forja.fixture.FixtureApk"
    jvmArgs("-Djava.awt.headless=true")
    args(out.get().asFile.path, resources.asFile.path, smali.asFile.path)
}

val flowApk = tasks.register<JavaExec>("flowApk") {
    description = "Builds build/fixture/forja-flow.apk from the smali of the flow graph (S2-17)."
    val smali = layout.projectDirectory.dir("src/test/resources/flow")
    val resources = layout.projectDirectory.dir("src/fixture/apk")
    val out = layout.buildDirectory.file("fixture/forja-flow.apk")
    inputs.dir(smali)
    inputs.dir(resources)
    outputs.file(out)
    classpath = fixture.runtimeClasspath
    mainClass = "forja.fixture.FixtureApk"
    jvmArgs("-Djava.awt.headless=true")
    args(out.get().asFile.path, resources.asFile.path, smali.asFile.path)
}

val callsApk = tasks.register<JavaExec>("callsApk") {
    description = "Builds build/fixture/forja-calls.apk from the smali of the class calls (S2-18)."
    val smali = layout.projectDirectory.dir("src/test/resources/calls")
    val resources = layout.projectDirectory.dir("src/fixture/apk")
    val out = layout.buildDirectory.file("fixture/forja-calls.apk")
    inputs.dir(smali)
    inputs.dir(resources)
    outputs.file(out)
    classpath = fixture.runtimeClasspath
    mainClass = "forja.fixture.FixtureApk"
    jvmArgs("-Djava.awt.headless=true")
    args(out.get().asFile.path, resources.asFile.path, smali.asFile.path)
}

val stringsApk = tasks.register<JavaExec>("stringsApk") {
    description = "Builds build/fixture/forja-strings.apk: a table of strings (S2-11) and its R."
    val smali = layout.projectDirectory.dir("src/test/resources/strings")
    val resources = layout.projectDirectory.dir("src/fixture/strings-apk")
    val out = layout.buildDirectory.file("fixture/forja-strings.apk")
    inputs.dir(smali)
    inputs.dir(resources)
    outputs.file(out)
    classpath = fixture.runtimeClasspath
    mainClass = "forja.fixture.FixtureApk"
    jvmArgs("-Djava.awt.headless=true")
    args(out.get().asFile.path, resources.asFile.path, smali.asFile.path)
}

val hermesApk = tasks.register<JavaExec>("hermesApk") {
    description = "Builds build/fixture/forja-hermes.apk: a Hermes bundle, from our own sample.js."
    val smali = layout.projectDirectory.dir("src/fixture/hermes-smali")
    val resources = layout.projectDirectory.dir("src/fixture/hermes-apk")
    val out = layout.buildDirectory.file("fixture/forja-hermes.apk")
    inputs.dir(smali)
    inputs.dir(resources)
    outputs.file(out)
    classpath = fixture.runtimeClasspath
    mainClass = "forja.fixture.FixtureApk"
    jvmArgs("-Djava.awt.headless=true")
    args(out.get().asFile.path, resources.asFile.path, smali.asFile.path)
}

val jsApk = tasks.register<JavaExec>("jsApk") {
    description = "Builds build/fixture/forja-js.apk: a bundle of plain JavaScript (S3-14)."
    val smali = layout.projectDirectory.dir("src/fixture/hermes-smali")
    val resources = layout.projectDirectory.dir("src/fixture/js-apk")
    val out = layout.buildDirectory.file("fixture/forja-js.apk")
    inputs.dir(smali)
    inputs.dir(resources)
    outputs.file(out)
    classpath = fixture.runtimeClasspath
    mainClass = "forja.fixture.FixtureApk"
    jvmArgs("-Djava.awt.headless=true")
    args(out.get().asFile.path, resources.asFile.path, smali.asFile.path)
}

val summaryApk = tasks.register<JavaExec>("summaryApk") {
    description = "Builds build/fixture/forja-summary.apk: what a Manifest exports (S2-14)."
    val smali = layout.projectDirectory.dir("src/fixture/summary-smali")
    val resources = layout.projectDirectory.dir("src/fixture/summary-apk")
    val out = layout.buildDirectory.file("fixture/forja-summary.apk")
    inputs.dir(smali)
    inputs.dir(resources)
    outputs.file(out)
    classpath = fixture.runtimeClasspath
    mainClass = "forja.fixture.FixtureApk"
    jvmArgs("-Djava.awt.headless=true")
    args(out.get().asFile.path, resources.asFile.path, smali.asFile.path)
}

val optionsApk = tasks.register<JavaExec>("optionsApk") {
    description = "Builds build/fixture/forja-options.apk: what the options of jadx change (S3-07)."
    val smali = layout.projectDirectory.dir("src/test/resources/options")
    val resources = layout.projectDirectory.dir("src/fixture/apk")
    val out = layout.buildDirectory.file("fixture/forja-options.apk")
    inputs.dir(smali)
    inputs.dir(resources)
    outputs.file(out)
    classpath = fixture.runtimeClasspath
    mainClass = "forja.fixture.FixtureApk"
    jvmArgs("-Djava.awt.headless=true")
    args(out.get().asFile.path, resources.asFile.path, smali.asFile.path)
}

val longNamesApk = tasks.register<JavaExec>("longNamesApk") {
    description = "Builds build/fixture/forja-long-names.apk: names of 5,000 characters (#189)."
    val resources = layout.projectDirectory.dir("src/fixture/apk")
    val out = layout.buildDirectory.file("fixture/forja-long-names.apk")
    inputs.dir(resources)
    outputs.file(out)
    classpath = fixture.runtimeClasspath
    mainClass = "forja.fixture.LongNamesApk"
    jvmArgs("-Djava.awt.headless=true")
    args(out.get().asFile.path, resources.asFile.path)
}

tasks.register<JavaExec>("fixtureApk") {
    description = "Builds build/fixture/forja-fixtures.apk from the smali fixtures and resources."
    // the end-to-end tests need them all
    dependsOn(traceApk, flowApk, callsApk, stringsApk, hermesApk, jsApk, summaryApk, optionsApk, longNamesApk)
    val contract = layout.projectDirectory.dir("src/test/resources/fixtures")
    val demo = layout.projectDirectory.dir("src/fixture/smali")
    val resources = layout.projectDirectory.dir("src/fixture/apk")
    val out = layout.buildDirectory.file("fixture/forja-fixtures.apk")
    inputs.dir(contract)
    inputs.dir(demo)
    inputs.dir(resources)
    outputs.file(out)
    classpath = fixture.runtimeClasspath
    mainClass = "forja.fixture.FixtureApk"
    jvmArgs("-Djava.awt.headless=true")
    args(out.get().asFile.path, resources.asFile.path, contract.asFile.path, demo.asFile.path)
}
