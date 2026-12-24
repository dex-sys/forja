// Conventions shared by every Java module of the engine.
plugins {
    java
    id("com.diffplug.spotless")
}

val libs = the<VersionCatalogsExtension>().named("libs")
fun v(alias: String) = libs.findVersion(alias).get().requiredVersion
fun lib(alias: String) = libs.findLibrary(alias).get()

java { toolchain { languageVersion = JavaLanguageVersion.of(v("java")) } }

tasks.withType<JavaCompile>().configureEach {
    options.encoding = "UTF-8"
    options.release = v("java").toInt()
    options.compilerArgs.addAll(listOf("-Xlint:all", "-Xlint:-processing", "-Werror"))
}

dependencies {
    testImplementation(platform(lib("junit-bom")))
    testImplementation(lib("junit-jupiter"))
    testImplementation(lib("assertj"))
    testRuntimeOnly(lib("junit-launcher"))
}

tasks.withType<Jar>().configureEach {
    manifest {
        attributes("Implementation-Title" to "forja-engine-${project.name}", "Implementation-Version" to project.version)
    }
}

// One module's tests at a time: some measure how long an answer takes (SymbolIndexSpeedTest), and
// the others would take the processor from them. The rest of the build stays parallel.
abstract class TestsInTurn : BuildService<BuildServiceParameters.None>

val testsInTurn =
    gradle.sharedServices.registerIfAbsent("testsInTurn", TestsInTurn::class) {
        maxParallelUsages = 1
    }

tasks.withType<Test>().configureEach {
    usesService(testsInTurn)
    useJUnitPlatform()
    testLogging { events("failed"); exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL }
}

spotless {
    java {
        target("src/**/*.java")
        googleJavaFormat(v("google-java-format")).aosp().reflowLongStrings()
        removeUnusedImports()
    }
}
