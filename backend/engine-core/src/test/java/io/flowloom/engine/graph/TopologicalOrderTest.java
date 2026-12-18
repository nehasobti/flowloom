package io.flowloom.engine.graph;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.SplittableRandom;
import org.junit.jupiter.api.Test;

class TopologicalOrderTest {

  private static final int SEED_COUNT = 500;
  private static final NodeType[] TRIGGER_TYPES = {
    NodeType.MANUAL_TRIGGER, NodeType.WEBHOOK_TRIGGER
  };
  private static final NodeType[] ACTION_TYPES = {NodeType.IF, NodeType.SET, NodeType.HTTP_REQUEST};

  private static Node node(String id, NodeType type, String name) {
    return new Node(new NodeId(id), type, name, Map.of(), new Position(0, 0));
  }

  private static Edge edge(String source, String output, String target) {
    return new Edge(new NodeId(source), output, new NodeId(target));
  }

  @Test
  void breaksTiesAmongIndependentChildrenByDeclarationOrder() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                node("t", NodeType.MANUAL_TRIGGER, "Start"),
                node("c", NodeType.SET, "Third Letter First"),
                node("a", NodeType.SET, "First Letter Second"),
                node("b", NodeType.HTTP_REQUEST, "Second Letter Third")),
            List.of(edge("t", "main", "c"), edge("t", "main", "a"), edge("t", "main", "b")));

    assertEquals(
        List.of(new NodeId("t"), new NodeId("c"), new NodeId("a"), new NodeId("b")),
        TopologicalOrder.of(graph));
  }

  @Test
  void breaksTiesAcrossMultipleTriggersAndChildrenByDeclarationOrder() {
    WorkflowGraph graph =
        new WorkflowGraph(
            List.of(
                node("z", NodeType.MANUAL_TRIGGER, "Trigger Z"),
                node("y", NodeType.WEBHOOK_TRIGGER, "Trigger Y"),
                node("a_child", NodeType.SET, "Child of Z"),
                node("b_child", NodeType.SET, "Child of Y")),
            List.of(edge("z", "main", "a_child"), edge("y", "main", "b_child")));

    assertEquals(
        List.of(new NodeId("z"), new NodeId("y"), new NodeId("a_child"), new NodeId("b_child")),
        TopologicalOrder.of(graph));
  }

  @Test
  void matchesEarliestDeclaredReadyNodeReferenceAcross500RandomGraphs() {
    for (long seed = 1; seed <= SEED_COUNT; seed++) {
      WorkflowGraph graph = generateValidShuffledGraph(seed);
      List<NodeId> expected = referenceTopologicalOrder(graph);
      List<NodeId> actual = TopologicalOrder.of(graph);

      assertEquals(
          expected,
          actual,
          "TopologicalOrder did not match declaration-order tie-breaking reference (seed="
              + seed
              + ")");
    }
  }

  private static WorkflowGraph generateValidShuffledGraph(long seed) {
    SplittableRandom rng = new SplittableRandom(seed);
    int triggerCount = rng.nextInt(1, 4);
    int actionCount = rng.nextInt(1, 61);

    List<Node> created = new ArrayList<>(triggerCount + actionCount);
    List<Edge> edges = new ArrayList<>(actionCount);

    for (int i = 0; i < triggerCount; i++) {
      NodeType type = TRIGGER_TYPES[rng.nextInt(TRIGGER_TYPES.length)];
      created.add(node("t_" + i, type, "Trigger " + i));
    }

    for (int i = 0; i < actionCount; i++) {
      NodeType type = ACTION_TYPES[rng.nextInt(ACTION_TYPES.length)];
      Node action = node("n_" + i, type, "Node " + i);
      Node parent = created.get(rng.nextInt(created.size()));
      List<String> outputs = parent.type().outputs();
      String chosenOutput = outputs.get(rng.nextInt(outputs.size()));
      created.add(action);
      edges.add(new Edge(parent.id(), chosenOutput, action.id()));
    }

    // Shuffle node declaration order so declaration order differs from creation and lexicographical
    // order.
    List<Node> shuffled = new ArrayList<>(created);
    for (int i = shuffled.size() - 1; i > 0; i--) {
      int j = rng.nextInt(i + 1);
      Node tmp = shuffled.get(i);
      shuffled.set(i, shuffled.get(j));
      shuffled.set(j, tmp);
    }

    return new WorkflowGraph(shuffled, edges);
  }

  private static List<NodeId> referenceTopologicalOrder(WorkflowGraph graph) {
    Map<NodeId, List<NodeId>> parentsByNode = new HashMap<>();
    for (Node node : graph.nodes()) {
      parentsByNode.put(node.id(), new ArrayList<>());
    }
    for (Edge edge : graph.edges()) {
      parentsByNode.get(edge.target()).add(edge.source());
    }

    List<NodeId> placedOrder = new ArrayList<>(graph.nodes().size());
    Set<NodeId> placedSet = new HashSet<>();

    while (placedOrder.size() < graph.nodes().size()) {
      for (Node candidate : graph.nodes()) {
        NodeId id = candidate.id();
        if (placedSet.contains(id)) {
          continue;
        }
        if (placedSet.containsAll(parentsByNode.get(id))) {
          placedOrder.add(id);
          placedSet.add(id);
          break;
        }
      }
    }

    return placedOrder;
  }
}
