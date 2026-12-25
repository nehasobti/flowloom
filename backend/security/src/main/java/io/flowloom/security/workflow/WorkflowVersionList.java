package io.flowloom.security.workflow;

import java.util.List;
import java.util.Objects;

public record WorkflowVersionList(List<WorkflowVersionSummary> items, Integer nextBefore) {

  public WorkflowVersionList {
    items = List.copyOf(Objects.requireNonNull(items, "items must not be null"));
  }
}
