package io.flowloom.security.workflow;

public final class WorkflowForbiddenException extends RuntimeException {
  private static final long serialVersionUID = 1L;

  public WorkflowForbiddenException() {
    super("Insufficient permissions for workflow action");
  }
}
