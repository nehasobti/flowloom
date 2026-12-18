package io.flowloom.security.workflow;

public final class WorkflowNotFoundException extends RuntimeException {
  private static final long serialVersionUID = 1L;

  public WorkflowNotFoundException() {
    super("Workflow not found");
  }
}
