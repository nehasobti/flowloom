package io.flowloom.security.run;

import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.run.NodeExecutionStatus;
import java.time.Instant;
import java.util.Map;
import java.util.Objects;

public record NodeExecutionRecord(
    NodeId nodeId,
    String name,
    NodeType type,
    NodeExecutionStatus status,
    int attempt,
    Map<String, Object> input,
    Map<String, Object> output,
    String outputPort,
    String errorCode,
    String errorMessage,
    Instant startedAt,
    Instant finishedAt) {

  public NodeExecutionRecord {
    Objects.requireNonNull(nodeId, "nodeId must not be null");
    Objects.requireNonNull(name, "name must not be null");
    Objects.requireNonNull(type, "type must not be null");
    Objects.requireNonNull(status, "status must not be null");
  }
}
