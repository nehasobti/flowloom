package io.flowloom.security.webhook;

public final class WebhookNotFoundException extends RuntimeException {
  private static final long serialVersionUID = 1L;

  public WebhookNotFoundException() {
    super("Webhook not found");
  }
}
