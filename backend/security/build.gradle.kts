plugins {
  id("flowloom.java-conventions")
}

dependencies {
  api(project(":engine-core"))
  implementation(project(":expression"))
}
