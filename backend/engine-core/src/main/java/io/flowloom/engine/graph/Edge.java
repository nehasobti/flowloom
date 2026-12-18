package io.flowloom.engine.graph;

import java.util.Objects;

public record Edge(NodeId source, String sourceOutput, NodeId target) {

  public Edge {
    Objects.requireNonNull(source, "source must not be null");
    Objects.requireNonNull(sourceOutput, "sourceOutput must not be null");
    Objects.requireNonNull(target, "target must not be null");
  }
}
