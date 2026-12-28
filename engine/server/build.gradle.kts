import java.io.ByteArrayOutputStream

plugins {
    id("forja.java-conventions")
    application
}

dependencies {
    implementation(project(":protocol"))
    implementation(project(":jadx-adapter"))
    implementation(libs.lsp4j.jsonrpc)
    implementation(libs.slf4j.api)
    runtimeOnly(libs.slf4j.simple)
    // Used directly for wire formats, and pinned: lsp4j declares it as a range [2.9.1,3.0).
    implementation(libs.gson)
    testImplementation(libs.archunit)
    // Only to prove that ArchitectureTest catches a class outside the adapter that uses jadx.
    testImplementation(libs.jadx.core)
    testRuntimeOnly(libs.jadx.smali.input)
}

application {
    mainClass = "forja.server.Main"
    applicationName = "forja-engine"
    // The JVM's own unified logging writes warnings to stdout by default: send it to stderr
    // so nothing but JSON-RPC frames ever reaches stdout. The app passes the same flags.
    applicationDefaultJvmArgs = listOf("-Xlog:disable", "-Xlog:all=warning:stderr")
}

// The JRE bundled with the AppImage (ADR-0003, S1-12): jlink, from the toolchain's JDK (Temurin in
// CI), with the modules that jdeps finds in the engine's jars. Output: build/jre.
abstract class BundledJre @Inject constructor(private val exec: ExecOperations) : DefaultTask() {
    @get:Classpath abstract val jars: ConfigurableFileCollection
    @get:Internal abstract val jdkHome: DirectoryProperty
    @get:Input abstract val jdkVersion: Property<String>
    @get:Input abstract val release: Property<Int>
    @get:OutputDirectory abstract val output: DirectoryProperty

    @TaskAction
    fun link() {
        val bin = jdkHome.get().dir("bin").asFile
        val found = ByteArrayOutputStream()
        exec.exec {
            commandLine(
                listOf(bin.resolve("jdeps").path, "--print-module-deps", "--ignore-missing-deps",
                    "--multi-release", release.get().toString()) + jars.files.map { it.path })
            standardOutput = found
        }
        // Warnings (split packages) come first on stdout; the module list is the last line.
        val modules = found.toString().trim().lines().last().trim()
        check(modules.matches(Regex("[a-z0-9.]+(,[a-z0-9.]+)*"))) { "jdeps gave no module list: $modules" }
        val out = output.get().asFile
        out.deleteRecursively() // jlink will not write into a folder that exists
        exec.exec {
            commandLine(bin.resolve("jlink").path, "--add-modules", modules, "--strip-debug",
                "--no-man-pages", "--no-header-files", "--compress=zip-6", "--output", out.path)
        }
        // jlink keeps only the version. Which build it is, and where its source is, goes with it:
        // app/scripts/third-party-notices.mjs and jre-source.mjs read it (RNF-19).
        val origin = jdkHome.get().file("release").asFile.readLines().filter {
            it.substringBefore('=') in setOf("IMPLEMENTOR", "IMPLEMENTOR_VERSION", "SOURCE", "SOURCE_REPO",
                "BUILD_SOURCE", "BUILD_SOURCE_REPO")
        }
        out.resolve("release").appendText(origin.joinToString("\n", postfix = "\n"))
        logger.lifecycle("Bundled JRE (${jdkVersion.get()}): $modules")
    }
}

tasks.register<BundledJre>("jre") {
    description = "Links the JRE bundled with the app (build/jre)."
    val launcher = javaToolchains.launcherFor(java.toolchain)
    jars.from(tasks.jar, configurations.runtimeClasspath)
    jdkHome = launcher.map { it.metadata.installationPath }
    jdkVersion = launcher.map { "${it.metadata.vendor} ${it.metadata.javaRuntimeVersion}" }
    release = launcher.map { it.metadata.languageVersion.asInt() }
    output = layout.buildDirectory.dir("jre")
}

// Every library the engine ships must be listed, with its exact version, in
// engine/licenses/THIRD-PARTY-NOTICES.txt (S1-12): a new or upgraded dependency fails `check`
// until its licence is in the notices the app ships.
val checkThirdParty by tasks.registering {
    description = "Fails if a shipped library is missing from engine/licenses/THIRD-PARTY-NOTICES.txt."
    val notices = rootProject.layout.projectDirectory.file("licenses/THIRD-PARTY-NOTICES.txt")
    val shipped = configurations.runtimeClasspath.flatMap { classpath ->
        classpath.incoming.artifacts.resolvedArtifacts.map { artifacts ->
            artifacts.mapNotNull { (it.id.componentIdentifier as? ModuleComponentIdentifier)?.displayName }.sorted()
        }
    }
    inputs.file(notices)
    inputs.property("shipped", shipped)
    val marker = layout.buildDirectory.file("third-party-checked")
    outputs.file(marker)
    doLast {
        val listed = notices.asFile.readLines().map { it.substringBefore(' ') }.toSet()
        val missing = shipped.get().filter { it !in listed }
        if (missing.isNotEmpty()) {
            throw GradleException(
                "Not in engine/licenses/THIRD-PARTY-NOTICES.txt (add each with its licence): " +
                    missing.joinToString(", "))
        }
        marker.get().asFile.writeText(shipped.get().joinToString("\n", postfix = "\n"))
    }
}
tasks.check { dependsOn(checkThirdParty) }
