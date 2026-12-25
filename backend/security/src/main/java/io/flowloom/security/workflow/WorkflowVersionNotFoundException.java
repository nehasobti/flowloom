package io.flowloom.security.workflow;

public final class WorkflowVersionNotFoundException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public WorkflowVersionNotFoundException() {
    super("Workflow version not found");
  }
}
