package io.flowloom.expression;

import java.util.Objects;

public record ExpressionError(ExpressionErrorCode code, String message, Span span) {

  public ExpressionError {
    Objects.requireNonNull(code, "code must not be null");
    Objects.requireNonNull(message, "message must not be null");
    Objects.requireNonNull(span, "span must not be null");
  }
}
