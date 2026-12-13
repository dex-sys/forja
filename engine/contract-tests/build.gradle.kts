// Contract suite (ADR-0005): pins the behaviour of jadx that Forja relies on, through the
// adapter's API only, with smali fixtures written by us. Run it on every jadx upgrade.
plugins { id("forja.java-conventions") }

dependencies {
    testImplementation(project(":jadx-adapter"))
    // Compiles the .smali fixtures to dex inside the test: no Android SDK needed.
    testRuntimeOnly(libs.jadx.smali.input)
    testRuntimeOnly(libs.slf4j.simple)
}
