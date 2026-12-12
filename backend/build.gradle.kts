plugins {
  alias(libs.plugins.spotless)
}

spotless {
  lineEndings = com.diffplug.spotless.LineEnding.UNIX
  kotlinGradle {
    target("*.gradle.kts", "build-logic/*.gradle.kts", "build-logic/src/**/*.gradle.kts")
    ktlint(libs.versions.ktlint.get())
  }
}
