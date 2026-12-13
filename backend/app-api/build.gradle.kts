plugins {
  id("flowloom.java-conventions")
  alias(libs.plugins.spring.boot)
}

dependencies {
  implementation(platform(libs.spring.boot.dependencies))
  implementation(libs.spring.boot.starter.webmvc)
  implementation(libs.spring.boot.starter.actuator)

  testImplementation(libs.spring.boot.starter.webmvc.test)
}
