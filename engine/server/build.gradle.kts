plugins {
    id("forja.java-conventions")
    application
}

dependencies {
    implementation(project(":protocol"))
    implementation(libs.lsp4j.jsonrpc)
    implementation(libs.slf4j.api)
    runtimeOnly(libs.slf4j.simple)
    constraints {
        // lsp4j declares Gson as a range [2.9.1,3.0): pin it so the build is reproducible.
        implementation(libs.gson)
    }
    testImplementation(libs.archunit)
}

application {
    mainClass = "forja.server.Main"
    applicationName = "forja-engine"
    // The JVM's own unified logging writes warnings to stdout by default: send it to stderr
    // so nothing but JSON-RPC frames ever reaches stdout. The app passes the same flags.
    applicationDefaultJvmArgs = listOf("-Xlog:disable", "-Xlog:all=warning:stderr")
}
