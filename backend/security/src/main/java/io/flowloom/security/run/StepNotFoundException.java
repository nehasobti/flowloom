package io.flowloom.security.run;

public final class StepNotFoundException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public StepNotFoundException() {
    super("Step not found");
  }
}
