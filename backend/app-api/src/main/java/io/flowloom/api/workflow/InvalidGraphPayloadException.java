package io.flowloom.api.workflow;

import java.util.List;
import java.util.Objects;

public final class InvalidGraphPayloadException extends RuntimeException {
  private static final long serialVersionUID = 1L;

  private final transient List<GraphMappingError> errors;

  public InvalidGraphPayloadException(List<GraphMappingError> errors) {
    super("Invalid workflow graph payload");
    Objects.requireNonNull(errors, "errors must not be null");
    this.errors = List.copyOf(errors);
  }

  public List<GraphMappingError> errors() {
    return errors;
  }
}
