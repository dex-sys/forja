// The only module that sees jadx (ADR-0005). jadx is an `implementation` dependency, so code
// in other modules cannot even compile against it; ArchitectureTest is the second net.
plugins {
    id("forja.java-conventions")
    `java-library`
}

dependencies {
    api(project(":protocol"))
    implementation(libs.jadx.core)
    runtimeOnly(libs.jadx.dex.input)
    // JAR and AAR (RF-01 accepts them because jadx reads them with no extra work).
    runtimeOnly(libs.jadx.java.input)
    implementation(libs.slf4j.api)
    // jadx-core is annotated with @Nullable but does not publish the dependency; without it
    // javac warns about the missing annotation class (and -Werror fails the build).
    compileOnly(libs.jetbrains.annotations)
    testCompileOnly(libs.jetbrains.annotations)
}
