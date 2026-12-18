package io.flowloom.security.workflow;

import io.flowloom.security.identity.FieldViolation;
import java.util.List;
import java.util.Objects;

public final class WorkflowValidationException extends RuntimeException {
  private static final long serialVersionUID = 1L;

  private final transient List<FieldViolation> violations;

  public WorkflowValidationException(List<FieldViolation> violations) {
    super("Workflow validation failed");
    Objects.requireNonNull(violations, "violations must not be null");
    this.violations = List.copyOf(violations);
  }

  public List<FieldViolation> violations() {
    return violations;
  }
}
