package io.flowloom.security.webhook;

import java.util.Objects;

public final class WebhookWorkflowNotPublishedException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public WebhookWorkflowNotPublishedException(String title) {
    super(Objects.requireNonNull(title, "title must not be null"));
  }
}
