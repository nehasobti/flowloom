pluginManagement {
  includeBuild("build-logic")
}

dependencyResolutionManagement {
  repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
  repositories {
    mavenCentral()
  }
}

rootProject.name = "flowloom"

include(
  "engine-core",
  "expression",
  "node-sdk",
  "nodes-core",
  "nodes-google",
  "nodes-slack",
  "nodes-hubspot",
  "nodes-ai",
  "persistence",
  "security",
  "app-api",
  "app-worker",
)
