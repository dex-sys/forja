// The only module that sees jadx (ADR-0005). jadx is an `implementation` dependency, so code
// in other modules cannot even compile against it; ArchitectureTest is the second net.
plugins {
    id("forja.java-conventions")
    `java-library`
}

dependencies {
    api(project(":protocol"))
    implementation(libs.jadx.core)
    // Read through CodeInput, which looks at what is in the file first (#240).
    implementation(libs.jadx.dex.input)
    // JAR and AAR (RF-01 accepts them because jadx reads them with no extra work).
    implementation(libs.jadx.java.input)
    // At run time it comes with jadx-dex-input: only to write the smali with a limit.
    compileOnly(libs.baksmali)
    implementation(libs.slf4j.api)
    // jadx-core is annotated with @Nullable but does not publish the dependency; without it
    // javac warns about the missing annotation class (and -Werror fails the build).
    compileOnly(libs.jetbrains.annotations)
    testCompileOnly(libs.jetbrains.annotations)
    // A .smali written by the test is a dex to jadx: no Android SDK needed.
    testRuntimeOnly(libs.jadx.smali.input)
}

// The benchmarks of opening (RNF-02) and of the traces: in their own source set, so no test or check
// run takes them. They run only when asked for: ./gradlew :jadx-adapter:loadBench -Papk=<file>
val bench: SourceSet by sourceSets.creating {
    compileClasspath += sourceSets.main.get().output
    // First, as in the engine: it has its own of some of jadx's classes (#240).
    runtimeClasspath = output + sourceSets.main.get().output + runtimeClasspath
}
configurations[bench.implementationConfigurationName].extendsFrom(configurations.implementation.get())
configurations[bench.compileOnlyConfigurationName].extendsFrom(configurations.compileOnly.get())
configurations[bench.runtimeOnlyConfigurationName].extendsFrom(configurations.runtimeOnly.get())

mapOf(
        "loadBench" to "Times jadx's load against Forja's opening of one APK (-Papk=<file>).",
        "traceBench" to "Times the answers of the traces of one APK (-Papk=<file>).",
    )
    .forEach { (name, what) ->
        tasks.register<JavaExec>(name) {
            description = what
            classpath = bench.runtimeClasspath
            mainClass = "forja.adapter." + name.replaceFirstChar { it.uppercase() }
            // A relative path is from where gradlew was run, not from this module.
            val from = gradle.startParameter.currentDir
            args(providers.gradleProperty("apk").map { from.resolve(it).path }.getOrElse(""))
        }
    }
