package io.flowloom.security.webhook;

import io.flowloom.engine.graph.NodeId;
import io.flowloom.security.token.OpaqueToken;
import java.util.Objects;

public record CreatedWebhookEndpoint(NodeId nodeId, OpaqueToken token) {

  public CreatedWebhookEndpoint {
    Objects.requireNonNull(nodeId, "nodeId must not be null");
    Objects.requireNonNull(token, "token must not be null");
  }

  @Override
  public String toString() {
    return "CreatedWebhookEndpoint[nodeId=" + nodeId + ", token=<redacted>]";
  }
}
