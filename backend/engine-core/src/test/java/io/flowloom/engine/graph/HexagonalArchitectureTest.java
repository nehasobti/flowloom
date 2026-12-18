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
      List.of("org.springframework.", "java.sql.", "javax.sql.", "com.fasterxml.");

  @Test
  void engineCoreMainSourcesImportNoFrameworkDatabaseOrJsonLibraries() throws IOException {
    Path mainSrc = Path.of("src", "main", "java");
    assertTrue(Files.isDirectory(mainSrc), "Expected src/main/java directory to exist");

    List<String> violations = new ArrayList<>();
    int filesChecked = 0;

    try (Stream<Path> paths = Files.walk(mainSrc)) {
      List<Path> javaFiles = paths.filter(p -> p.toString().endsWith(".java")).toList();
      filesChecked = javaFiles.size();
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
              violations.add(mainSrc.relativize(file) + ": " + trimmed);
            }
          }
        }
      }
    }

    assertTrue(filesChecked > 0, "Expected at least one Java source file in engine-core");
    assertEquals(List.of(), violations, "Forbidden imports found in engine-core main sources");
  }
}
