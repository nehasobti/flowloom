package io.flowloom.security.webhook;

import io.flowloom.engine.graph.GraphError;
import java.util.List;
import java.util.Objects;

public final class WebhookWorkflowInvalidException extends RuntimeException {
  private static final long serialVersionUID = 1L;

  private final transient List<GraphError> errors;

  public WebhookWorkflowInvalidException(List<GraphError> errors) {
    super("Webhook target workflow is invalid");
    Objects.requireNonNull(errors, "errors must not be null");
    this.errors = List.copyOf(errors);
  }

  public List<GraphError> errors() {
    return errors;
  }
}
