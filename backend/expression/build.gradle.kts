plugins {
  id("flowloom.java-conventions")
  antlr
  jacoco
}

configurations.named("api") {
  setExtendsFrom(extendsFrom.filterNot { it.name == "antlr" })
}

dependencies {
  antlr(libs.antlr4)
  implementation(libs.antlr4.runtime)
}

tasks.generateGrammarSource {
  arguments =
    listOf(
      "-visitor",
      "-no-listener",
      "-package",
      "io.flowloom.expression.internal.grammar",
      "-Werror",
    )
}

spotless {
  java {
    target("src/**/*.java")
  }
}

tasks.test {
  systemProperty(
    "flowloom.updateFunctionDocs",
    System.getProperty("flowloom.updateFunctionDocs", "false"),
  )
  finalizedBy(tasks.jacocoTestReport)
}

val jacocoExcluded = listOf("io/flowloom/expression/internal/grammar/**")

tasks.jacocoTestReport {
  dependsOn(tasks.test)
  classDirectories.setFrom(
    files(
      classDirectories.files.map {
        fileTree(it) {
          exclude(jacocoExcluded)
        }
      },
    ),
  )
  reports {
    xml.required.set(true)
    html.required.set(true)
  }
}

tasks.jacocoTestCoverageVerification {
  dependsOn(tasks.test)
  classDirectories.setFrom(
    files(
      classDirectories.files.map {
        fileTree(it) {
          exclude(jacocoExcluded)
        }
      },
    ),
  )
  violationRules {
    rule {
      limit {
        counter = "LINE"
        value = "COVEREDRATIO"
        minimum = "0.85".toBigDecimal()
      }
    }
  }
}

tasks.check {
  dependsOn(tasks.jacocoTestCoverageVerification)
}
