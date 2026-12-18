plugins {
  id("flowloom.java-conventions")
  `java-test-fixtures`
}

dependencies {
  implementation(platform(libs.spring.boot.dependencies))
  api(project(":security"))
  implementation(libs.spring.jdbc)
  implementation(libs.flyway.core)
  implementation(libs.postgresql)
  implementation(libs.jackson.databind)
  runtimeOnly(libs.flyway.database.postgresql)

  testImplementation(libs.testcontainers.postgresql)
  testImplementation(libs.testcontainers.junit.jupiter)
}
