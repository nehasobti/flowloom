package io.flowloom.security.run;

public final class TriggerStepNotTestableException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public TriggerStepNotTestableException() {
    super("Trigger steps cannot be tested");
  }
}
