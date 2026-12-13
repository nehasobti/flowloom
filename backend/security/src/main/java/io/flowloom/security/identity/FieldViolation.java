package io.flowloom.security.identity;

import java.util.Objects;

public record FieldViolation(String field, String code, String message) {

  public FieldViolation {
    Objects.requireNonNull(field, "field must not be null");
    Objects.requireNonNull(code, "code must not be null");
    Objects.requireNonNull(message, "message must not be null");
  }
}
