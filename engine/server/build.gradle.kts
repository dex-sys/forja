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
