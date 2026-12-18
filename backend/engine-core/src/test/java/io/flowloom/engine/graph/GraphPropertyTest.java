package io.flowloom.engine.graph;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.SplittableRandom;
import org.junit.jupiter.api.Test;

class GraphPropertyTest {

  private static final int SEED_COUNT = 500;
  private static final NodeType[] TRIGGER_TYPES = {
    NodeType.MANUAL_TRIGGER, NodeType.WEBHOOK_TRIGGER
  };
  private static final NodeType[] ACTION_TYPES = {NodeType.IF, NodeType.SET, NodeType.HTTP_REQUEST};

  private final GraphValidator validator = new GraphValidator();

  private static WorkflowGraph generateValidGraph(long seed) {
    SplittableRandom rng = new SplittableRandom(seed);
    int triggerCount = rng.nextInt(1, 4); // 1..3
    int actionCount = rng.nextInt(1, 61); // 1..60

    List<Node> nodes = new ArrayList<>(triggerCount + actionCount);
    List<Edge> edges = new ArrayList<>(actionCount);

    for (int i = 0; i < triggerCount; i++) {
      NodeType type = TRIGGER_TYPES[rng.nextInt(TRIGGER_TYPES.length)];
      nodes.add(
          new Node(
              new NodeId("t_" + i), type, "Trigger " + i, Map.of(), new Position(0, i * 100.0)));
    }

    for (int i = 0; i < actionCount; i++) {
      NodeType type = ACTION_TYPES[rng.nextInt(ACTION_TYPES.length)];
      Node action =
          new Node(
              new NodeId("n_" + i), type, "Node " + i, Map.of(), new Position((i + 1) * 100.0, 0));
      Node parent = nodes.get(rng.nextInt(nodes.size()));
      List<String> outputs = parent.type().outputs();
      String chosenOutput = outputs.get(rng.nextInt(outputs.size()));
      nodes.add(action);
      edges.add(new Edge(parent.id(), chosenOutput, action.id()));
    }

    return new WorkflowGraph(nodes, edges);
  }

  @Test
  void randomValidGraphsHaveNoValidationErrors() {
    for (long seed = 1; seed <= SEED_COUNT; seed++) {
      WorkflowGraph graph = generateValidGraph(seed);
      List<GraphError> errors = validator.validate(graph);
      assertTrue(
          errors.isEmpty(),
          "Expected valid graph to have no errors (seed=" + seed + "): " + errors);
    }
  }

  @Test
  void addingBackEdgeToValidGraphProducesCycleError() {
    for (long seed = 1; seed <= SEED_COUNT; seed++) {
      SplittableRandom rng = new SplittableRandom(seed ^ 0x9E3779B97F4A7C15L);
      WorkflowGraph base = generateValidGraph(seed);

      // Ensure at least one non-trigger ancestor -> descendant pair exists; if not, attach one
      // child.
      List<Node> nodes = new ArrayList<>(base.nodes());
      List<Edge> edges = new ArrayList<>(base.edges());
      Map<NodeId, NodeId> parentOf = new HashMap<>();
      Map<NodeId, Node> byId = new HashMap<>();
      for (Node n : nodes) {
        byId.put(n.id(), n);
      }
      for (Edge e : edges) {
        parentOf.put(e.target(), e.source());
      }

      List<Node> candidates = new ArrayList<>();
      for (Node n : nodes) {
        if (!n.type().isTrigger()) {
          NodeId p = parentOf.get(n.id());
          if (p != null && !byId.get(p).type().isTrigger()) {
            candidates.add(n);
          }
        }
      }

      Node descendant;
      Node ancestor;
      if (candidates.isEmpty()) {
        Node firstAction =
            nodes.stream().filter(n -> !n.type().isTrigger()).findFirst().orElseThrow();
        Node extra =
            new Node(
                new NodeId("n_extra"), NodeType.SET, "Extra Node", Map.of(), new Position(0, 0));
        nodes.add(extra);
        edges.add(new Edge(firstAction.id(), firstAction.type().outputs().getFirst(), extra.id()));
        descendant = extra;
        ancestor = firstAction;
      } else {
        descendant = candidates.get(rng.nextInt(candidates.size()));
        List<Node> nonTriggerAncestors = new ArrayList<>();
        NodeId cur = parentOf.get(descendant.id());
        while (cur != null && !byId.get(cur).type().isTrigger()) {
          nonTriggerAncestors.add(byId.get(cur));
          cur = parentOf.get(cur);
        }
        ancestor = nonTriggerAncestors.get(rng.nextInt(nonTriggerAncestors.size()));
      }

      List<String> outputs = descendant.type().outputs();
      edges.add(new Edge(descendant.id(), outputs.get(rng.nextInt(outputs.size())), ancestor.id()));

      List<GraphError> errors = validator.validate(new WorkflowGraph(nodes, edges));
      assertTrue(
          errors.stream().anyMatch(e -> e.code() == GraphErrorCode.CYCLE),
          "Expected CYCLE error after adding back-edge (seed=" + seed + "), got: " + errors);
    }
  }

  @Test
  void removingAllTriggersProducesNoTriggerError() {
    for (long seed = 1; seed <= SEED_COUNT; seed++) {
      WorkflowGraph base = generateValidGraph(seed);
      Set<NodeId> triggerIds = new HashSet<>();
      List<Node> nonTriggers = new ArrayList<>();
      for (Node n : base.nodes()) {
        if (n.type().isTrigger()) {
          triggerIds.add(n.id());
        } else {
          nonTriggers.add(n);
        }
      }
      List<Edge> remainingEdges =
          base.edges().stream().filter(e -> !triggerIds.contains(e.source())).toList();

      List<GraphError> errors = validator.validate(new WorkflowGraph(nonTriggers, remainingEdges));
      assertTrue(
          errors.stream().anyMatch(e -> e.code() == GraphErrorCode.NO_TRIGGER),
          "Expected NO_TRIGGER error when triggers removed (seed=" + seed + "), got: " + errors);
    }
  }

  @Test
  void addingEdgeToMissingNodeProducesUnknownTargetWithoutThrowing() {
    for (long seed = 1; seed <= SEED_COUNT; seed++) {
      SplittableRandom rng = new SplittableRandom(seed ^ 0xBF58476D1CE4E5B9L);
      WorkflowGraph base = generateValidGraph(seed);
      Node source = base.nodes().get(rng.nextInt(base.nodes().size()));
      String output = source.type().outputs().get(rng.nextInt(source.type().outputs().size()));

      List<Edge> edges = new ArrayList<>(base.edges());
      edges.add(new Edge(source.id(), output, new NodeId("missing_target")));

      List<GraphError> errors = validator.validate(new WorkflowGraph(base.nodes(), edges));
      assertTrue(
          errors.stream()
              .anyMatch(e ->
                  e.code() == GraphErrorCode.EDGE_UNKNOWN_TARGET
                      && new NodeId("missing_target").equals(e.nodeId())),
          "Expected EDGE_UNKNOWN_TARGET error (seed=" + seed + "), got: " + errors);
    }
  }

  @Test
  void topologicalOrderSatisfiesEdgeDirectionCompletenessAndDeterminism() {
    for (long seed = 1; seed <= SEED_COUNT; seed++) {
      WorkflowGraph graph = generateValidGraph(seed);
      List<NodeId> firstOrder = TopologicalOrder.of(graph);
      List<NodeId> secondOrder = TopologicalOrder.of(graph);

      assertEquals(
          firstOrder, secondOrder, "TopologicalOrder must be deterministic (seed=" + seed + ")");
      assertEquals(
          graph.nodes().size(),
          firstOrder.size(),
          "Every node must appear once (seed=" + seed + ")");
      assertEquals(
          graph.nodes().size(),
          new HashSet<>(firstOrder).size(),
          "Nodes in TopologicalOrder must be unique (seed=" + seed + ")");

      Map<NodeId, Integer> position = new HashMap<>();
      for (int i = 0; i < firstOrder.size(); i++) {
        position.put(firstOrder.get(i), i);
      }
      for (Edge edge : graph.edges()) {
        assertTrue(
            position.get(edge.source()) < position.get(edge.target()),
            "Edge source "
                + edge.source().value()
                + " must precede target "
                + edge.target().value()
                + " (seed="
                + seed
                + ")");
      }
    }
  }
}
