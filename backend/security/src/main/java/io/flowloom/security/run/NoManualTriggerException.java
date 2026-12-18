package io.flowloom.security.run;

public final class NoManualTriggerException extends RuntimeException {
  private static final long serialVersionUID = 1L;

  public NoManualTriggerException() {
    super("Workflow has no manual trigger node");
  }
}
