package io.flowloom.expression;

import java.util.Objects;

public final class EvalResult {

  private final boolean ok;
  private final Object value;
  private final EvaluationError error;

  private EvalResult(boolean ok, Object value, EvaluationError error) {
    this.ok = ok;
    this.value = value;
    this.error = error;
  }

  public static EvalResult ok(Object value) {
    return new EvalResult(true, value, null);
  }

  public static EvalResult failure(EvaluationError error) {
    Objects.requireNonNull(error, "error must not be null");
    return new EvalResult(false, null, error);
  }

  public boolean isOk() {
    return ok;
  }

  public Object value() {
    if (!ok) {
      throw new IllegalStateException("EvalResult failed: " + error);
    }
    return value;
  }

  public EvaluationError error() {
    if (ok) {
      throw new IllegalStateException("EvalResult succeeded with value: " + value);
    }
    return error;
  }
}
