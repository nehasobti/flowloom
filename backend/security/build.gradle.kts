plugins {
  id("flowloom.java-conventions")
}

dependencies {
  api(project(":engine-core"))
  api(project(":expression"))
  implementation(project(":node-sdk"))
  implementation(project(":nodes-core"))
}
