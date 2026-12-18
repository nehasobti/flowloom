package io.flowloom.engine.graph;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;

public record Node(
    NodeId id, NodeType type, String name, Map<String, Object> parameters, Position position) {

  public Node {
    Objects.requireNonNull(id, "id must not be null");
    Objects.requireNonNull(type, "type must not be null");
    Objects.requireNonNull(name, "name must not be null");
    Objects.requireNonNull(parameters, "parameters must not be null");
    Objects.requireNonNull(position, "position must not be null");
    parameters = Collections.unmodifiableMap(new LinkedHashMap<>(parameters));
  }
}
