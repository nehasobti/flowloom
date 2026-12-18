package io.flowloom.security.run;

public final class RunNotFoundException extends RuntimeException {
  private static final long serialVersionUID = 1L;

  public RunNotFoundException() {
    super("Workflow run not found");
  }
}
