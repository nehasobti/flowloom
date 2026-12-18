package io.flowloom.security.run;

import io.flowloom.engine.graph.NodeId;
import java.util.List;
import java.util.Objects;

public final class UnsupportedNodeException extends RuntimeException {
  private static final long serialVersionUID = 1L;

  private final transient List<NodeId> nodeIds;

  public UnsupportedNodeException(List<NodeId> nodeIds) {
    super("Workflow contains unsupported node types");
    Objects.requireNonNull(nodeIds, "nodeIds must not be null");
    this.nodeIds = List.copyOf(nodeIds);
  }

  public List<NodeId> nodeIds() {
    return nodeIds;
  }
}
