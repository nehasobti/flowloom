package io.flowloom.security.webhook;

import io.flowloom.engine.graph.NodeId;
import java.time.Instant;
import java.util.Objects;

public record WebhookEndpointSummary(NodeId nodeId, Instant createdAt) {

  public WebhookEndpointSummary {
    Objects.requireNonNull(nodeId, "nodeId must not be null");
    Objects.requireNonNull(createdAt, "createdAt must not be null");
  }
}
