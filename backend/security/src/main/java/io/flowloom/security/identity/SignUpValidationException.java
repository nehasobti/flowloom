package io.flowloom.security.identity;

import java.util.List;

public final class SignUpValidationException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  private final transient List<FieldViolation> violations;

  public SignUpValidationException(List<FieldViolation> violations) {
    super("Sign-up validation failed");
    this.violations = List.copyOf(violations);
  }

  public List<FieldViolation> violations() {
    return violations;
  }
}
