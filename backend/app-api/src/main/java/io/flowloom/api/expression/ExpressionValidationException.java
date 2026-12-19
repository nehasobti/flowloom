package io.flowloom.api.expression;

import io.flowloom.security.identity.FieldViolation;
import java.util.List;
import java.util.Objects;

public final class ExpressionValidationException extends RuntimeException {

  private static final long serialVersionUID = 1L;
  private final transient List<FieldViolation> violations;

  public ExpressionValidationException(List<FieldViolation> violations) {
    super("Expression validation request is invalid");
    this.violations =
        List.copyOf(Objects.requireNonNull(violations, "violations must not be null"));
  }

  public List<FieldViolation> violations() {
    return violations;
  }
}
