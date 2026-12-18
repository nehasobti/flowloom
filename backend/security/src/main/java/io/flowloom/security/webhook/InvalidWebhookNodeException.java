package io.flowloom.security.webhook;

public final class InvalidWebhookNodeException extends RuntimeException {
  private static final long serialVersionUID = 1L;

  public InvalidWebhookNodeException(String message) {
    super(message);
  }
}
