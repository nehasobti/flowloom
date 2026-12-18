package io.flowloom.engine.run;

import io.flowloom.engine.graph.Edge;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.WorkflowGraph;
import java.util.List;
import java.util.Objects;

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
}
