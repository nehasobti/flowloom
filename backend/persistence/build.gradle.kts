plugins {
  id("flowloom.java-conventions")
}

dependencies {
  implementation(platform(libs.spring.boot.dependencies))
  implementation(libs.flyway.core)
  runtimeOnly(libs.flyway.database.postgresql)
  runtimeOnly(libs.postgresql)

  testImplementation(libs.postgresql)
  testImplementation(libs.testcontainers.postgresql)
  testImplementation(libs.testcontainers.junit.jupiter)
}
