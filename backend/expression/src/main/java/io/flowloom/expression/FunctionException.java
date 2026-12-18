package io.flowloom.expression;

import java.util.Objects;

/** Thrown by an {@link ExpressionFunction} to report an intended user-facing error. */
public final class FunctionException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public FunctionException(String userMessage) {
    super(Objects.requireNonNull(userMessage, "userMessage must not be null"));
  }
}
