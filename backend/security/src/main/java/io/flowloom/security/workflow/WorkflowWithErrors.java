package io.flowloom.security.workflow;

import io.flowloom.engine.graph.GraphError;
import java.util.List;
import java.util.Objects;

public record WorkflowWithErrors(Workflow workflow, List<GraphError> errors) {

  public WorkflowWithErrors {
    Objects.requireNonNull(workflow, "workflow must not be null");
    Objects.requireNonNull(errors, "errors must not be null");
    errors = List.copyOf(errors);
  }
}
