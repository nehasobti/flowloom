package io.flowloom.security.workflow;

public final class WorkflowNothingToPublishException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public WorkflowNothingToPublishException() {
    super("No unpublished changes");
  }
}
