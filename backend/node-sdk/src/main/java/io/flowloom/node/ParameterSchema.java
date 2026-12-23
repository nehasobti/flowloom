package io.flowloom.node;

import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

/** Declarative schema describing a node's configurable parameters and optional explanatory note. */
public record ParameterSchema(String note, List<ParameterField> fields) {

  public ParameterSchema {
    if (note != null && note.isBlank()) {
      throw new IllegalArgumentException("note must be null or non-blank");
    }
    Objects.requireNonNull(fields, "fields");
    fields = List.copyOf(fields);
    Set<String> seenKeys = new HashSet<>();
    for (ParameterField field : fields) {
      Objects.requireNonNull(field, "field");
      if (!seenKeys.add(field.key())) {
        throw new IllegalArgumentException("Duplicate parameter field key: " + field.key());
      }
    }
  }

  public static ParameterSchema empty() {
    return new ParameterSchema(null, List.of());
  }

  public static ParameterSchema empty(String note) {
    return new ParameterSchema(note, List.of());
  }
}
