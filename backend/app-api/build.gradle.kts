plugins {
  id("flowloom.java-conventions")
  alias(libs.plugins.spring.boot)
}

dependencies {
  implementation(platform(libs.spring.boot.dependencies))
  implementation(project(":security"))
  implementation(project(":persistence"))
  implementation(project(":expression"))
  implementation(libs.spring.boot.starter.webmvc)
  implementation(libs.spring.boot.starter.actuator)
  implementation(libs.spring.boot.starter.jdbc)
  implementation(libs.spring.boot.starter.flyway)
  implementation(libs.spring.boot.starter.security)
  implementation(libs.spring.boot.starter.security.oauth2.resource.server)
  implementation(libs.spring.security.crypto)
  runtimeOnly(libs.bouncycastle.bcprov)

  testImplementation(testFixtures(project(":persistence")))
  testImplementation(project(":nodes-core"))
  testImplementation(libs.spring.boot.starter.webmvc.test)
  testImplementation(libs.spring.boot.starter.security.test)
  testImplementation(libs.spring.boot.testcontainers)
  testImplementation(libs.testcontainers.postgresql)
  testImplementation(libs.testcontainers.junit.jupiter)
}
