package io.flowloom.security.workflow;

import java.time.Instant;
import java.util.Objects;

public record WorkflowVersionSummary(
    int versionNumber,
    String message,
    Instant publishedAt,
    PublishedBy publishedBy,
    boolean isLive) {

  public WorkflowVersionSummary {
    if (versionNumber < 1) {
      throw new IllegalArgumentException("versionNumber must be positive");
    }
    Objects.requireNonNull(publishedAt, "publishedAt must not be null");
    Objects.requireNonNull(publishedBy, "publishedBy must not be null");
  }
}
