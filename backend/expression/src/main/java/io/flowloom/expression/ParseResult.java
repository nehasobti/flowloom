package io.flowloom.expression;

import java.util.Comparator;
import java.util.List;
import java.util.Objects;

public final class ParseResult<T> {

  public static final int MAX_ERRORS = 10;

  private static final Comparator<ExpressionError> ERROR_ORDER =
      Comparator.comparingInt((ExpressionError e) -> e.span().start())
          .thenComparingInt(e -> e.span().end())
          .thenComparing(ExpressionError::code);

  private final T value;
  private final List<ExpressionError> errors;

  private ParseResult(T value, List<ExpressionError> errors) {
    this.value = value;
    this.errors = errors;
  }

  public static <T> ParseResult<T> ok(T value) {
    Objects.requireNonNull(value, "value must not be null");
    return new ParseResult<>(value, List.of());
  }

  public static <T> ParseResult<T> failure(List<ExpressionError> errors) {
    Objects.requireNonNull(errors, "errors must not be null");
    if (errors.isEmpty()) {
      throw new IllegalArgumentException("errors must not be empty");
    }
    List<ExpressionError> sorted = errors.stream().sorted(ERROR_ORDER).limit(MAX_ERRORS).toList();
    return new ParseResult<>(null, sorted);
  }

  public boolean isOk() {
    return errors.isEmpty();
  }

  public T value() {
    if (!isOk()) {
      throw new IllegalStateException("ParseResult has errors: " + errors);
    }
    return value;
  }

  public List<ExpressionError> errors() {
    return errors;
  }
}
