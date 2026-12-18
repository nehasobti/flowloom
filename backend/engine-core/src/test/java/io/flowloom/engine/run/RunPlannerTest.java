package io.flowloom.engine.run;

import static org.junit.jupiter.api.Assertions.assertEquals;

import io.flowloom.engine.graph.Edge;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.Position;
import io.flowloom.engine.graph.WorkflowGraph;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class RunPlannerTest {

  private static Node node(String id, NodeType type, String name) {
    return new Node(new NodeId(id), type, name, Map.of(), new Position(0, 0));
  }

  private static Edge edge(String source, String output, String target) {
    return new Edge(new NodeId(source), output, new NodeId(target));
  }

  @Test
  void startNodesReturnsOnlyManualTriggersInDeclarationOrder() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                node("w1", NodeType.WEBHOOK_TRIGGER, "Webhook"),
                node("m2", NodeType.MANUAL_TRIGGER, "Manual 2"),
                node("s1", NodeType.SET, "Set"),
                node("m1", NodeType.MANUAL_TRIGGER, "Manual 1")),
            List.of());

    assertEquals(List.of(new NodeId("m2"), new NodeId("m1")), RunPlanner.startNodes(graph));
  }

  @Test
  void nextNodesFiltersBySourceAndOutputPortInEdgeDeclarationOrder() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                node("t1", NodeType.MANUAL_TRIGGER, "Start"),
                node("if1", NodeType.IF, "Branch"),
                node("a", NodeType.SET, "A"),
                node("b", NodeType.SET, "B"),
                node("c", NodeType.SET, "C")),
            List.of(
                edge("t1", "main", "if1"),
                edge("if1", "true", "b"),
                edge("if1", "false", "c"),
                edge("if1", "true", "a")));

    assertEquals(
        List.of(new NodeId("b"), new NodeId("a")),
        RunPlanner.nextNodes(graph, new NodeId("if1"), "true"));
    assertEquals(List.of(new NodeId("c")), RunPlanner.nextNodes(graph, new NodeId("if1"), "false"));
    assertEquals(List.of(), RunPlanner.nextNodes(graph, new NodeId("a"), "main"));
  }
}
