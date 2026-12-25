package io.flowloom.security.workflow;

import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

public record PublishedWorkflowVersion(
    UUID id, int versionNumber, String message, Instant publishedAt, PublishedBy publishedBy) {

  public PublishedWorkflowVersion {
    Objects.requireNonNull(id, "id must not be null");
    if (versionNumber <= 0) {
      throw new IllegalArgumentException("versionNumber must be positive");
    }
    Objects.requireNonNull(publishedAt, "publishedAt must not be null");
    Objects.requireNonNull(publishedBy, "publishedBy must not be null");
  }
}
