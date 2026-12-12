plugins {
    id("forja.java-conventions")
    application
}

dependencies { implementation(project(":protocol")) }

application {
    mainClass = "forja.server.Main"
    applicationName = "forja-engine"
}
