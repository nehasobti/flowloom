package io.flowloom.security.workflow;

public final class WorkflowRevisionConflictException extends RuntimeException {
  private static final long serialVersionUID = 1L;

  private final long currentRevision;

  public WorkflowRevisionConflictException(long currentRevision) {
    super("Workflow revision conflict; current revision is " + currentRevision);
    this.currentRevision = currentRevision;
  }

  public long currentRevision() {
    return currentRevision;
  }
}
