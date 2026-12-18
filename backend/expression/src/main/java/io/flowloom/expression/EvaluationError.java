package io.flowloom.expression;

import java.util.Objects;

public record EvaluationError(EvaluationErrorCode code, String message, Span span) {

  public EvaluationError {
    Objects.requireNonNull(code, "code must not be null");
    Objects.requireNonNull(message, "message must not be null");
    Objects.requireNonNull(span, "span must not be null");
  }
}
