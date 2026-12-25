package io.flowloom.security.workflow;

import io.flowloom.engine.graph.GraphError;
import java.util.List;
import java.util.Objects;

public sealed interface PublishWorkflowResult {

  record Published(PublishedWorkflowVersion version) implements PublishWorkflowResult {
    public Published {
      Objects.requireNonNull(version, "version must not be null");
    }
  }

  record NotFound() implements PublishWorkflowResult {}

  record StaleRevision(long currentRevision) implements PublishWorkflowResult {}

  record NothingToPublish() implements PublishWorkflowResult {}

  record InvalidWorkflow(List<GraphError> errors) implements PublishWorkflowResult {
    public InvalidWorkflow {
      errors = List.copyOf(Objects.requireNonNull(errors, "errors must not be null"));
    }
  }
}
