plugins {
  id("flowloom.java-conventions")
  alias(libs.plugins.spring.boot)
}

dependencies {
  implementation(platform(libs.spring.boot.dependencies))
  implementation(project(":persistence"))
  implementation(project(":nodes-core"))
  implementation(project(":node-sdk"))
  implementation(project(":engine-core"))
  implementation(project(":expression"))
  implementation(libs.spring.boot.starter.jdbc)
  implementation(libs.spring.boot.starter.flyway)
  implementation(libs.jackson.databind)
  implementation(libs.httpclient5)

  testImplementation(testFixtures(project(":persistence")))
  testImplementation(libs.testcontainers.postgresql)
  testImplementation(libs.testcontainers.junit.jupiter)
}
