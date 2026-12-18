package io.flowloom.security.run;

import io.flowloom.engine.graph.GraphError;
import java.util.List;
import java.util.Objects;

public final class RunInvalidWorkflowException extends RuntimeException {
  private static final long serialVersionUID = 1L;

  private final transient List<GraphError> errors;

  public RunInvalidWorkflowException(List<GraphError> errors) {
    super("Workflow graph has validation errors");
    Objects.requireNonNull(errors, "errors must not be null");
    this.errors = List.copyOf(errors);
  }

  public List<GraphError> errors() {
    return errors;
  }
}
