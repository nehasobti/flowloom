package io.flowloom.engine.graph;

import java.util.Objects;

public record GraphError(GraphErrorCode code, NodeId nodeId, String message) {

  public GraphError {
    Objects.requireNonNull(code, "code must not be null");
    Objects.requireNonNull(message, "message must not be null");
  }
}
