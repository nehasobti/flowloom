package io.flowloom.security.workflow;

import java.util.Objects;

public sealed interface SaveWorkflowResult
    permits SaveWorkflowResult.Saved,
        SaveWorkflowResult.NotFound,
        SaveWorkflowResult.StaleRevision {

  record Saved(Workflow workflow) implements SaveWorkflowResult {
    public Saved {
      Objects.requireNonNull(workflow, "workflow must not be null");
    }
  }

  record NotFound() implements SaveWorkflowResult {}

  record StaleRevision(long currentRevision) implements SaveWorkflowResult {}
}
