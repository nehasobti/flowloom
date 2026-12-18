package io.flowloom.engine.graph;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.PriorityQueue;

public final class TopologicalOrder {

  private static final GraphValidator VALIDATOR = new GraphValidator();

  private TopologicalOrder() {}

  public static List<NodeId> of(WorkflowGraph graph) {
    Objects.requireNonNull(graph, "graph must not be null");
    List<GraphError> errors = VALIDATOR.validate(graph);
    if (!errors.isEmpty()) {
      throw new IllegalArgumentException(
          "Cannot compute topological order for an invalid graph: " + errors);
    }

    Map<NodeId, Integer> nodeOrder = new HashMap<>();
    Map<NodeId, Integer> inDegree = new HashMap<>();
    Map<NodeId, List<NodeId>> adjacency = new HashMap<>();

    List<Node> nodes = graph.nodes();
    for (int i = 0; i < nodes.size(); i++) {
      NodeId id = nodes.get(i).id();
      nodeOrder.put(id, i);
      inDegree.put(id, 0);
      adjacency.put(id, new ArrayList<>());
    }

    for (Edge edge : graph.edges()) {
      adjacency.get(edge.source()).add(edge.target());
      inDegree.merge(edge.target(), 1, Integer::sum);
    }

    PriorityQueue<NodeId> ready = new PriorityQueue<>(Comparator.comparingInt(nodeOrder::get));
    for (Node node : nodes) {
      if (inDegree.get(node.id()) == 0) {
        ready.add(node.id());
      }
    }

    List<NodeId> ordered = new ArrayList<>(nodes.size());
    while (!ready.isEmpty()) {
      NodeId current = ready.poll();
      ordered.add(current);
      for (NodeId next : adjacency.get(current)) {
        int remaining = inDegree.get(next) - 1;
        inDegree.put(next, remaining);
        if (remaining == 0) {
          ready.add(next);
        }
      }
    }

    return List.copyOf(ordered);
  }
}
