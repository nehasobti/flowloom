package io.flowloom.persistence.run;

import io.flowloom.engine.graph.Node;
import java.util.Map;
import java.util.Objects;

public record LoadedJobContext(Node node, Map<String, Object> input) {

  public LoadedJobContext {
    Objects.requireNonNull(node, "node must not be null");
    Objects.requireNonNull(input, "input must not be null");
  }
}
