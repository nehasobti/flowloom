plugins {
  `java-library`
  id("com.diffplug.spotless")
}

val libs = versionCatalogs.named("libs")

group = "io.flowloom"
version = "0.1.0-SNAPSHOT"

java {
  toolchain {
    languageVersion.set(
      JavaLanguageVersion.of(
        libs
          .findVersion("java")
          .get()
          .requiredVersion
          .toInt(),
      ),
    )
  }
}

tasks.withType<JavaCompile>().configureEach {
  options.encoding = "UTF-8"
  options.compilerArgs.addAll(listOf("-Xlint:all", "-Werror"))
}

dependencies {
  testImplementation(platform(libs.findLibrary("junit-bom").get()))
  testImplementation(libs.findLibrary("junit-jupiter").get())
  testRuntimeOnly(libs.findLibrary("junit-platform-launcher").get())
}

tasks.withType<Test>().configureEach {
  useJUnitPlatform()
  systemProperty("user.timezone", "UTC")
}

spotless {
  lineEndings = com.diffplug.spotless.LineEnding.UNIX
  java {
    googleJavaFormat(libs.findVersion("googleJavaFormat").get().requiredVersion)
  }
  kotlinGradle {
    target("*.gradle.kts")
    ktlint(libs.findVersion("ktlint").get().requiredVersion)
  }
}
