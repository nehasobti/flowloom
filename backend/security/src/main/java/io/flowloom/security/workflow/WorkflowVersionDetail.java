package io.flowloom.security.workflow;

import io.flowloom.engine.graph.WorkflowGraph;
import java.time.Instant;
import java.util.Objects;

public record WorkflowVersionDetail(
    int versionNumber,
    String message,
    Instant publishedAt,
    PublishedBy publishedBy,
    boolean isLive,
    WorkflowGraph graph) {

  public WorkflowVersionDetail {
    if (versionNumber < 1) {
      throw new IllegalArgumentException("versionNumber must be positive");
    }
    Objects.requireNonNull(publishedAt, "publishedAt must not be null");
    Objects.requireNonNull(publishedBy, "publishedBy must not be null");
    Objects.requireNonNull(graph, "graph must not be null");
  }
}
