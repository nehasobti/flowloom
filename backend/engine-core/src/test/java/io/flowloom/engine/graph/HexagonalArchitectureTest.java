package io.flowloom.engine.graph;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;

class HexagonalArchitectureTest {

  private static final List<String> FORBIDDEN_PREFIXES =
      List.of(
          "org.springframework.", "java.sql.", "javax.sql.", "com.fasterxml.", "tools.jackson.");

  @Test
  void pureDomainModulesImportNoFrameworkDatabaseOrJsonLibraries() throws IOException {
    List<Path> moduleMainDirs =
        List.of(
            Path.of("src", "main", "java"),
            Path.of("..", "expression", "src", "main", "java"),
            Path.of("..", "node-sdk", "src", "main", "java"),
            Path.of("..", "nodes-core", "src", "main", "java"));

    List<String> violations = new ArrayList<>();
    int totalFilesChecked = 0;

    for (Path mainSrc : moduleMainDirs) {
      if (!Files.isDirectory(mainSrc)) {
        continue;
      }
      try (Stream<Path> paths = Files.walk(mainSrc)) {
        List<Path> javaFiles = paths.filter(p -> p.toString().endsWith(".java")).toList();
        totalFilesChecked += javaFiles.size();
        for (Path file : javaFiles) {
          List<String> lines = Files.readAllLines(file, StandardCharsets.UTF_8);
          for (String line : lines) {
            String trimmed = line.trim();
            if (!trimmed.startsWith("import ")) {
              continue;
            }
            String imported = trimmed.substring("import ".length()).trim();
            if (imported.startsWith("static ")) {
              imported = imported.substring("static ".length()).trim();
            }
            for (String forbidden : FORBIDDEN_PREFIXES) {
              if (imported.startsWith(forbidden)) {
                violations.add(mainSrc.normalize().relativize(file.normalize()) + ": " + trimmed);
              }
            }
            if (imported.startsWith("org.antlr.")) {
              String normalized = file.toString().replace('\\', '/');
              if (!normalized.contains("/io/flowloom/expression/internal/")) {
                violations.add(mainSrc.normalize().relativize(file.normalize()) + ": " + trimmed);
              }
            }
          }
        }
      }
    }

    assertTrue(totalFilesChecked > 0, "Expected at least one Java source file to be checked");
    assertEquals(List.of(), violations, "Forbidden imports found in pure domain modules");
  }
}
