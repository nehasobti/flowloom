package io.flowloom.security.workflow;

import java.time.Instant;
import java.util.Objects;

public record WorkflowSummary(
    WorkflowId id, String name, Instant updatedAt, Integer publishedVersionNumber) {

  public WorkflowSummary(WorkflowId id, String name, Instant updatedAt) {
    this(id, name, updatedAt, null);
  }

  public WorkflowSummary {
    Objects.requireNonNull(id, "id must not be null");
    Objects.requireNonNull(name, "name must not be null");
    Objects.requireNonNull(updatedAt, "updatedAt must not be null");
  }
}
