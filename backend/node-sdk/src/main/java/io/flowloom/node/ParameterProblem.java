package io.flowloom.node;

import java.util.Objects;

/** Validation problem reported for a single parameter field. */
public record ParameterProblem(String field, String message) {

  public ParameterProblem {
    Objects.requireNonNull(field, "field");
    Objects.requireNonNull(message, "message");
    if (field.isBlank()) {
      throw new IllegalArgumentException("field must not be blank");
    }
    if (message.isBlank()) {
      throw new IllegalArgumentException("message must not be blank");
    }
  }
}
