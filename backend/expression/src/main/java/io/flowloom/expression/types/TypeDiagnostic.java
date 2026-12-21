package io.flowloom.expression.types;

import java.util.Objects;

/** A certain static type error with exact UTF-16 offsets into the original input text. */
public record TypeDiagnostic(int start, int end, String message) {

  public TypeDiagnostic {
    if (start < 0 || end < start) {
      throw new IllegalArgumentException("Invalid span: [" + start + ", " + end + ")");
    }
    Objects.requireNonNull(message, "message must not be null");
  }
}
