package io.flowloom.engine.graph;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class GraphValidatorTest {

  private final GraphValidator validator = new GraphValidator();

  private static Node node(String id, NodeType type, String name) {
    return new Node(new NodeId(id), type, name, Map.of(), new Position(0, 0));
  }

  private static Edge edge(String source, String output, String target) {
    return new Edge(new NodeId(source), output, new NodeId(target));
  }

  @Test
  void emptyGraphReportsEmptyGraph() {
    List<GraphError> errors = validator.validate(new WorkflowGraph(List.of(), List.of()));
    assertEquals(1, errors.size());
    assertEquals(GraphErrorCode.EMPTY_GRAPH, errors.getFirst().code());
    assertEquals(null, errors.getFirst().nodeId());
  }

  @Test
  void tooLargeGraphReturnsOnlyTooLarge() {
    List<Node> nodes = new ArrayList<>();
    for (int i = 0; i < 501; i++) {
      nodes.add(node("n" + i, NodeType.SET, ""));
    }
    List<GraphError> errors = validator.validate(new WorkflowGraph(nodes, List.of()));
    assertEquals(1, errors.size());
    assertEquals(GraphErrorCode.TOO_LARGE, errors.getFirst().code());
    assertEquals(null, errors.getFirst().nodeId());
  }

  @Test
  void tooManyEdgesReturnsOnlyTooLarge() {
    Node trigger = node("t1", NodeType.MANUAL_TRIGGER, "Start");
    Node setNode = node("s1", NodeType.SET, "Set");
    List<Edge> edges = new ArrayList<>();
    for (int i = 0; i < 2001; i++) {
      edges.add(edge("t1", "main", "s1"));
    }
    List<GraphError> errors =
        validator.validate(new WorkflowGraph(List.of(trigger, setNode), edges));
    assertEquals(1, errors.size());
    assertEquals(GraphErrorCode.TOO_LARGE, errors.getFirst().code());
    assertEquals(null, errors.getFirst().nodeId());
  }

  @Test
  void duplicateNodeIdIsReported() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                node("t1", NodeType.MANUAL_TRIGGER, "Start"),
                node("t1", NodeType.MANUAL_TRIGGER, "Start Again")),
            List.of());
    List<GraphError> errors = validator.validate(graph);
    assertEquals(1, errors.size());
    assertEquals(GraphErrorCode.DUPLICATE_NODE_ID, errors.getFirst().code());
    assertEquals(new NodeId("t1"), errors.getFirst().nodeId());
  }

  @Test
  void invalidNodeNameBlankAndOver100CodePointsIsReported() {
    String hundredEmoji = "\uD83D\uDE00".repeat(100);
    String oneHundredOneEmoji = "\uD83D\uDE00".repeat(101);

    WorkflowGraph validEmojiGraph =
        new WorkflowGraph(List.of(node("t1", NodeType.MANUAL_TRIGGER, hundredEmoji)), List.of());
    assertEquals(List.of(), validator.validate(validEmojiGraph));

    WorkflowGraph invalidGraph =
        new WorkflowGraph(
            List.of(
                node("t1", NodeType.MANUAL_TRIGGER, "   "),
                node("t2", NodeType.MANUAL_TRIGGER, oneHundredOneEmoji)),
            List.of());
    List<GraphError> errors = validator.validate(invalidGraph);
    assertEquals(2, errors.size());
    assertEquals(GraphErrorCode.INVALID_NODE_NAME, errors.get(0).code());
    assertEquals(new NodeId("t1"), errors.get(0).nodeId());
    assertEquals(GraphErrorCode.INVALID_NODE_NAME, errors.get(1).code());
    assertEquals(new NodeId("t2"), errors.get(1).nodeId());
  }

  @Test
  void duplicateNodeNameIgnoringCaseAndTrimIsReported() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                node("t1", NodeType.MANUAL_TRIGGER, "Start"),
                node("s1", NodeType.SET, "  start  ")),
            List.of(edge("t1", "main", "s1")));
    List<GraphError> errors = validator.validate(graph);
    assertEquals(1, errors.size());
    assertEquals(GraphErrorCode.DUPLICATE_NODE_NAME, errors.getFirst().code());
    assertEquals(new NodeId("s1"), errors.getFirst().nodeId());
  }

  @Test
  void noTriggerIsReported() {
    WorkflowGraph graph = new WorkflowGraph(List.of(node("s1", NodeType.SET, "Set")), List.of());
    List<GraphError> errors = validator.validate(graph);
    assertTrue(
        errors.stream().anyMatch(e -> e.code() == GraphErrorCode.NO_TRIGGER && e.nodeId() == null));
  }

  @Test
  void edgeUnknownSourceIsReported() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(node("t1", NodeType.MANUAL_TRIGGER, "Start"), node("s1", NodeType.SET, "Set")),
            List.of(edge("t1", "main", "s1"), edge("ghost", "main", "s1")));
    List<GraphError> errors = validator.validate(graph);
    assertEquals(1, errors.size());
    assertEquals(GraphErrorCode.EDGE_UNKNOWN_SOURCE, errors.getFirst().code());
    assertEquals(new NodeId("ghost"), errors.getFirst().nodeId());
  }

  @Test
  void edgeUnknownTargetIsReported() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(node("t1", NodeType.MANUAL_TRIGGER, "Start")),
            List.of(edge("t1", "main", "missing")));
    List<GraphError> errors = validator.validate(graph);
    assertEquals(1, errors.size());
    assertEquals(GraphErrorCode.EDGE_UNKNOWN_TARGET, errors.getFirst().code());
    assertEquals(new NodeId("missing"), errors.getFirst().nodeId());
  }

  @Test
  void edgeUnknownOutputIsReported() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                node("t1", NodeType.MANUAL_TRIGGER, "Start"),
                node("if1", NodeType.IF, "Check"),
                node("s1", NodeType.SET, "Branch")),
            List.of(edge("t1", "main", "if1"), edge("if1", "main", "s1")));
    List<GraphError> errors = validator.validate(graph);
    assertTrue(
        errors.stream()
            .anyMatch(e ->
                e.code() == GraphErrorCode.EDGE_UNKNOWN_OUTPUT
                    && new NodeId("if1").equals(e.nodeId())));
  }

  @Test
  void edgeIntoTriggerIsReported() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                node("t1", NodeType.MANUAL_TRIGGER, "Start"),
                node("t2", NodeType.WEBHOOK_TRIGGER, "Webhook")),
            List.of(edge("t1", "main", "t2")));
    List<GraphError> errors = validator.validate(graph);
    assertEquals(1, errors.size());
    assertEquals(GraphErrorCode.EDGE_INTO_TRIGGER, errors.getFirst().code());
    assertEquals(new NodeId("t2"), errors.getFirst().nodeId());
  }

  @Test
  void selfLoopIsReported() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(node("t1", NodeType.MANUAL_TRIGGER, "Start"), node("s1", NodeType.SET, "Set")),
            List.of(edge("t1", "main", "s1"), edge("s1", "main", "s1")));
    List<GraphError> errors = validator.validate(graph);
    assertEquals(1, errors.size());
    assertEquals(GraphErrorCode.SELF_LOOP, errors.getFirst().code());
    assertEquals(new NodeId("s1"), errors.getFirst().nodeId());
  }

  @Test
  void duplicateEdgeIsReported() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(node("t1", NodeType.MANUAL_TRIGGER, "Start"), node("s1", NodeType.SET, "Set")),
            List.of(edge("t1", "main", "s1"), edge("t1", "main", "s1")));
    List<GraphError> errors = validator.validate(graph);
    assertEquals(1, errors.size());
    assertEquals(GraphErrorCode.DUPLICATE_EDGE, errors.getFirst().code());
    assertEquals(new NodeId("t1"), errors.getFirst().nodeId());
  }

  @Test
  void tooManyInputsIsReported() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                node("t1", NodeType.MANUAL_TRIGGER, "Start 1"),
                node("t2", NodeType.WEBHOOK_TRIGGER, "Start 2"),
                node("s1", NodeType.SET, "Set")),
            List.of(edge("t1", "main", "s1"), edge("t2", "main", "s1")));
    List<GraphError> errors = validator.validate(graph);
    assertEquals(1, errors.size());
    assertEquals(GraphErrorCode.TOO_MANY_INPUTS, errors.getFirst().code());
    assertEquals(new NodeId("s1"), errors.getFirst().nodeId());
  }

  @Test
  void cycleReportsEachNodeInCycleOnce() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                node("t1", NodeType.MANUAL_TRIGGER, "Start"),
                node("a", NodeType.SET, "A"),
                node("b", NodeType.SET, "B"),
                node("c", NodeType.HTTP_REQUEST, "C")),
            List.of(
                edge("t1", "main", "a"),
                edge("a", "main", "b"),
                edge("b", "main", "a"),
                edge("b", "main", "c")));
    List<GraphError> errors = validator.validate(graph);
    List<GraphError> cycleErrors =
        errors.stream().filter(e -> e.code() == GraphErrorCode.CYCLE).toList();
    assertEquals(2, cycleErrors.size());
    assertEquals(new NodeId("a"), cycleErrors.get(0).nodeId());
    assertEquals(new NodeId("b"), cycleErrors.get(1).nodeId());
  }

  @Test
  void unreachableNodeIsReported() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                node("t1", NodeType.MANUAL_TRIGGER, "Start"),
                node("orphan", NodeType.HTTP_REQUEST, "Orphan")),
            List.of());
    List<GraphError> errors = validator.validate(graph);
    assertEquals(1, errors.size());
    assertEquals(GraphErrorCode.UNREACHABLE_NODE, errors.getFirst().code());
    assertEquals(new NodeId("orphan"), errors.getFirst().nodeId());
  }

  @Test
  void multipleErrorsAreAllReturnedInDeterministicOrder() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                node("z_node", NodeType.SET, "   "),
                node("a_node", NodeType.SET, "Dup"),
                node("b_node", NodeType.HTTP_REQUEST, " dup ")),
            List.of(edge("a_node", "badOut", "missing")));

    List<GraphError> errors = validator.validate(graph);
    List<GraphErrorCode> codes = errors.stream().map(GraphError::code).toList();

    assertEquals(
        List.of(
            GraphErrorCode.INVALID_NODE_NAME,
            GraphErrorCode.DUPLICATE_NODE_NAME,
            GraphErrorCode.NO_TRIGGER,
            GraphErrorCode.EDGE_UNKNOWN_TARGET,
            GraphErrorCode.EDGE_UNKNOWN_OUTPUT,
            GraphErrorCode.UNREACHABLE_NODE,
            GraphErrorCode.UNREACHABLE_NODE,
            GraphErrorCode.UNREACHABLE_NODE),
        codes);

    List<NodeId> unreachableIds =
        errors.stream()
            .filter(e -> e.code() == GraphErrorCode.UNREACHABLE_NODE)
            .map(GraphError::nodeId)
            .toList();
    assertEquals(
        List.of(new NodeId("a_node"), new NodeId("b_node"), new NodeId("z_node")), unreachableIds);
  }

  @Test
  void topologicalOrderRejectsInvalidGraphAndBreaksTiesByNodeListOrder() {
    WorkflowGraph invalid = new WorkflowGraph(List.of(), List.of());
    assertThrows(IllegalArgumentException.class, () -> TopologicalOrder.of(invalid));

    WorkflowGraph valid =
        new WorkflowGraph(
            List.of(
                node("t_second", NodeType.MANUAL_TRIGGER, "Second Trigger"),
                node("t_first", NodeType.WEBHOOK_TRIGGER, "First Trigger"),
                node("leaf_b", NodeType.SET, "Leaf B"),
                node("leaf_a", NodeType.SET, "Leaf A")),
            List.of(edge("t_second", "main", "leaf_b"), edge("t_first", "main", "leaf_a")));

    assertEquals(
        List.of(
            new NodeId("t_second"),
            new NodeId("t_first"),
            new NodeId("leaf_b"),
            new NodeId("leaf_a")),
        TopologicalOrder.of(valid));
  }
}
