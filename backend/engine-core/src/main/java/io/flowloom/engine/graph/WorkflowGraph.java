package io.flowloom.engine.graph;

import java.util.List;
import java.util.Objects;
import java.util.Optional;

public record WorkflowGraph(List<Node> nodes, List<Edge> edges) {

  public WorkflowGraph {
    Objects.requireNonNull(nodes, "nodes must not be null");
    Objects.requireNonNull(edges, "edges must not be null");
    nodes = List.copyOf(nodes);
    edges = List.copyOf(edges);
  }

  public Optional<Node> node(NodeId id) {
    Objects.requireNonNull(id, "id must not be null");
    for (Node node : nodes) {
      if (node.id().equals(id)) {
        return Optional.of(node);
      }
    }
    return Optional.empty();
  }

  public List<Edge> outgoingEdges(NodeId id) {
    Objects.requireNonNull(id, "id must not be null");
    return edges.stream().filter(edge -> edge.source().equals(id)).toList();
  }

  public List<Edge> incomingEdges(NodeId id) {
    Objects.requireNonNull(id, "id must not be null");
    return edges.stream().filter(edge -> edge.target().equals(id)).toList();
  }
}
