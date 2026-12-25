package io.flowloom.security.run;

import io.flowloom.engine.run.RunStatus;
import java.time.Instant;
import java.util.Objects;

public record WorkflowRunSummary(
    RunId id,
    RunStatus status,
    Instant createdAt,
    Instant startedAt,
    Instant finishedAt,
    Integer versionNumber) {

  public WorkflowRunSummary(
      RunId id, RunStatus status, Instant createdAt, Instant startedAt, Instant finishedAt) {
    this(id, status, createdAt, startedAt, finishedAt, null);
  }

  public WorkflowRunSummary {
    Objects.requireNonNull(id, "id must not be null");
    Objects.requireNonNull(status, "status must not be null");
    Objects.requireNonNull(createdAt, "createdAt must not be null");
  }
}
