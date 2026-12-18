package io.flowloom.api.workflow;

public final class PayloadTooLargeException extends RuntimeException {
  private static final long serialVersionUID = 1L;

  public PayloadTooLargeException(long maxBytes) {
    super("Request body exceeds maximum allowed size of " + maxBytes + " bytes");
  }
}
