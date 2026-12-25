package io.flowloom.engine.run;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.engine.graph.Edge;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.Position;
import io.flowloom.engine.graph.WorkflowGraph;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;

class RunPlannerStepTestTest {

  private static WorkflowGraph sampleBranchGraph() {
    return new WorkflowGraph(
        List.of(
            new Node(
                new NodeId("t1"), NodeType.MANUAL_TRIGGER, "Start", Map.of(), new Position(0, 0)),
            new Node(new NodeId("s1"), NodeType.SET, "Tag", Map.of(), new Position(100, 0)),
            new Node(new NodeId("if1"), NodeType.IF, "Check", Map.of(), new Position(200, 0)),
            new Node(new NodeId("hi"), NodeType.SET, "High", Map.of(), new Position(300, -40)),
            new Node(new NodeId("lo"), NodeType.SET, "Low", Map.of(), new Position(300, 40))),
        List.of(
            new Edge(new NodeId("t1"), "main", new NodeId("s1")),
            new Edge(new NodeId("s1"), "main", new NodeId("if1")),
            new Edge(new NodeId("if1"), "true", new NodeId("hi")),
            new Edge(new NodeId("if1"), "false", new NodeId("lo"))));
  }

  @Test
  void stepTestPlansNoNextNodesForSetOrEitherBranchOfIf() {
    WorkflowGraph graph = sampleBranchGraph();

    assertEquals(
        List.of(new NodeId("if1")),
        RunPlanner.nextNodes(graph, new NodeId("s1"), "main", RunTriggerType.MANUAL));
    assertTrue(
        RunPlanner.nextNodes(graph, new NodeId("s1"), "main", RunTriggerType.STEP_TEST).isEmpty());

    assertEquals(
        List.of(new NodeId("hi")),
        RunPlanner.nextNodes(graph, new NodeId("if1"), "true", RunTriggerType.WEBHOOK));
    assertTrue(
        RunPlanner.nextNodes(graph, new NodeId("if1"), "true", RunTriggerType.STEP_TEST).isEmpty());
    assertTrue(
        RunPlanner.nextNodes(graph, new NodeId("if1"), "false", RunTriggerType.STEP_TEST)
            .isEmpty());
  }

  @Test
  void upstreamNodeIdsReturnsOnlyEarlierNodesAndHandlesCycles() {
    WorkflowGraph graph = sampleBranchGraph();
    assertEquals(
        Set.of(new NodeId("t1"), new NodeId("s1")),
        RunPlanner.upstreamNodeIds(graph, new NodeId("if1")));
    assertEquals(Set.of(), RunPlanner.upstreamNodeIds(graph, new NodeId("t1")));

    WorkflowGraph cyclic =
        new WorkflowGraph(
            List.of(
                new Node(new NodeId("a"), NodeType.SET, "A", Map.of(), new Position(0, 0)),
                new Node(new NodeId("b"), NodeType.SET, "B", Map.of(), new Position(100, 0))),
            List.of(
                new Edge(new NodeId("a"), "main", new NodeId("b")),
                new Edge(new NodeId("b"), "main", new NodeId("a"))));
    assertEquals(Set.of(new NodeId("a")), RunPlanner.upstreamNodeIds(cyclic, new NodeId("b")));
  }
}
