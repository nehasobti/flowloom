package io.flowloom.node;

import io.flowloom.engine.graph.Node;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

public record NodeContext(
    Node node,
    Map<String, Object> input,
    UUID runId,
    int attempt,
    HttpTransport http,
    JsonCodec json) {

  public NodeContext(Node node, Map<String, Object> input, UUID runId, int attempt) {
    this(node, input, runId, attempt, null, null);
  }

  public NodeContext {
    Objects.requireNonNull(node, "node must not be null");
    Objects.requireNonNull(input, "input must not be null");
    Objects.requireNonNull(runId, "runId must not be null");
    if (attempt < 1) {
      throw new IllegalArgumentException("attempt must be >= 1");
    }
    input = Collections.unmodifiableMap(new LinkedHashMap<>(input));
  }
}
