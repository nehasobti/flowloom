package io.flowloom.security.workspace;

import io.flowloom.security.identity.FieldViolation;
import java.util.List;

public final class WorkspaceValidationException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  private final transient List<FieldViolation> violations;

  public WorkspaceValidationException(List<FieldViolation> violations) {
    super("Workspace validation failed");
    this.violations = List.copyOf(violations);
  }

  public List<FieldViolation> violations() {
    return violations;
  }
}
