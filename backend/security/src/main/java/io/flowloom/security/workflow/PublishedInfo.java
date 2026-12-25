package io.flowloom.security.workflow;

import io.flowloom.engine.graph.NodeId;
import java.time.Instant;
import java.util.List;
import java.util.Objects;

public record PublishedInfo(
    int versionNumber,
    Instant publishedAt,
    PublishedBy publishedBy,
    boolean hasUnpublishedChanges,
    List<NodeId> webhookNodeIds) {

  public PublishedInfo {
    if (versionNumber <= 0) {
      throw new IllegalArgumentException("versionNumber must be positive");
    }
    Objects.requireNonNull(publishedAt, "publishedAt must not be null");
    Objects.requireNonNull(publishedBy, "publishedBy must not be null");
    webhookNodeIds = webhookNodeIds == null ? List.of() : List.copyOf(webhookNodeIds);
  }
}
