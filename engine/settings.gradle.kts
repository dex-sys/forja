rootProject.name = "forja-engine"

dependencyResolutionManagement {
    repositoriesMode = RepositoriesMode.FAIL_ON_PROJECT_REPOS
    repositories {
        mavenCentral()
        // jadx-dex-input depends on smali-baksmali, which only Google publishes (spike S1-03).
        google { content { includeGroupByRegex("com\\.android\\..*") } }
    }
}

include("protocol", "jadx-adapter", "server", "contract-tests")
