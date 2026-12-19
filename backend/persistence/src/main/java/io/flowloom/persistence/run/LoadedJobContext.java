package io.flowloom.persistence.run;

import io.flowloom.engine.graph.Node;
import java.time.Instant;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

public record LoadedJobContext(
    Node node,
    Map<String, Object> input,
    Map<String, Map<String, Object>> nodeOutputs,
    Map<String, Object> triggerOutput,
    UUID runId,
    Instant runStartedAt) {

  public LoadedJobContext {
    Objects.requireNonNull(node, "node must not be null");
    Objects.requireNonNull(input, "input must not be null");
    Objects.requireNonNull(nodeOutputs, "nodeOutputs must not be null");
    Objects.requireNonNull(triggerOutput, "triggerOutput must not be null");
    Objects.requireNonNull(runId, "runId must not be null");
    Objects.requireNonNull(runStartedAt, "runStartedAt must not be null");
    Map<String, Map<String, Object>> copy = new LinkedHashMap<>();
    for (Map.Entry<String, Map<String, Object>> entry : nodeOutputs.entrySet()) {
      copy.put(
          Objects.requireNonNull(entry.getKey(), "nodeOutput key must not be null"),
          Collections.unmodifiableMap(
              new LinkedHashMap<>(
                  Objects.requireNonNull(entry.getValue(), "nodeOutput value must not be null"))));
    }
    nodeOutputs = Collections.unmodifiableMap(copy);
    triggerOutput = Collections.unmodifiableMap(new LinkedHashMap<>(triggerOutput));
  }
}
