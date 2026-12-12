rootProject.name = "forja-engine"

dependencyResolutionManagement {
    repositoriesMode = RepositoriesMode.FAIL_ON_PROJECT_REPOS
    repositories {
        mavenCentral()
        // jadx-dex-input depende de smali-baksmali, que solo publica Google (spike S1-03).
        google { content { includeGroupByRegex("com\\.android\\..*") } }
    }
}

include("protocol", "server")
