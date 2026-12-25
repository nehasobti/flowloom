package io.flowloom.engine.run;

import io.flowloom.engine.graph.Edge;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.WorkflowGraph;
import java.util.ArrayDeque;
import java.util.Collections;
import java.util.Deque;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

public final class RunPlanner {

  private RunPlanner() {}

  public static List<NodeId> startNodes(WorkflowGraph graph) {
    Objects.requireNonNull(graph, "graph must not be null");
    return graph.nodes().stream()
        .filter(node -> node.type() == NodeType.MANUAL_TRIGGER)
        .map(Node::id)
        .toList();
  }

  public static List<NodeId> nextNodes(
      WorkflowGraph graph, NodeId completedNodeId, String outputPort) {
    Objects.requireNonNull(graph, "graph must not be null");
    Objects.requireNonNull(completedNodeId, "completedNodeId must not be null");
    Objects.requireNonNull(outputPort, "outputPort must not be null");

    return graph.edges().stream()
        .filter(
            edge -> edge.source().equals(completedNodeId) && edge.sourceOutput().equals(outputPort))
        .map(Edge::target)
        .toList();
  }

  public static List<NodeId> nextNodes(
      WorkflowGraph graph, NodeId completedNodeId, String outputPort, RunTriggerType triggerType) {
    Objects.requireNonNull(triggerType, "triggerType must not be null");
    if (triggerType == RunTriggerType.STEP_TEST) {
      return List.of();
    }
    return nextNodes(graph, completedNodeId, outputPort);
  }

  /**
   * Returns all node IDs strictly upstream of {@code targetNodeId} (reachable by traversing edges
   * backwards from {@code targetNodeId}, excluding {@code targetNodeId} itself). Cycle-safe.
   */
  public static Set<NodeId> upstreamNodeIds(WorkflowGraph graph, NodeId targetNodeId) {
    Objects.requireNonNull(graph, "graph must not be null");
    Objects.requireNonNull(targetNodeId, "targetNodeId must not be null");

    Set<NodeId> visited = new LinkedHashSet<>();
    Deque<NodeId> queue = new ArrayDeque<>();
    queue.add(targetNodeId);
    while (!queue.isEmpty()) {
      NodeId current = queue.poll();
      for (Edge edge : graph.edges()) {
        if (edge.target().equals(current)) {
          NodeId source = edge.source();
          if (!source.equals(targetNodeId) && visited.add(source)) {
            queue.add(source);
          }
        }
      }
    }
    return Collections.unmodifiableSet(visited);
  }
}
