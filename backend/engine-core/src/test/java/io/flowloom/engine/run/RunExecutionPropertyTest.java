package io.flowloom.engine.run;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.engine.graph.Edge;
import io.flowloom.engine.graph.GraphValidator;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.Position;
import io.flowloom.engine.graph.WorkflowGraph;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Queue;
import java.util.Set;
import java.util.SplittableRandom;
import org.junit.jupiter.api.Test;

class RunExecutionPropertyTest {

  private static final int SEED_COUNT = 500;
  private static final NodeType[] ACTION_TYPES = {NodeType.IF, NodeType.SET};

  private final GraphValidator validator = new GraphValidator();
  private final InMemoryRunExecutor executor = new InMemoryRunExecutor();

  @Test
  void executesExactlyReachableBranchNodesOnceAfterParentsAcross500Seeds() {
    for (long seed = 1; seed <= SEED_COUNT; seed++) {
      SplittableRandom rng = new SplittableRandom(seed);
      int manualTriggers = rng.nextInt(1, 3);
      int actionCount = rng.nextInt(2, 40);

      List<Node> nodes = new ArrayList<>();
      List<Edge> edges = new ArrayList<>();
      Map<NodeId, String> chosenIfPorts = new HashMap<>();

      for (int i = 0; i < manualTriggers; i++) {
        nodes.add(
            new Node(
                new NodeId("m_" + i),
                NodeType.MANUAL_TRIGGER,
                "Manual " + i,
                Map.of(),
                new Position(0, i * 100.0)));
      }

      for (int i = 0; i < actionCount; i++) {
        NodeType type = ACTION_TYPES[rng.nextInt(ACTION_TYPES.length)];
        Node node =
            new Node(
                new NodeId("n_" + i),
                type,
                "Node " + i,
                Map.of(),
                new Position((i + 1) * 100.0, 0));
        Node parent = nodes.get(rng.nextInt(nodes.size()));
        List<String> outputs = parent.type().outputs();
        String outputPort = outputs.get(rng.nextInt(outputs.size()));
        nodes.add(node);
        edges.add(new Edge(parent.id(), outputPort, node.id()));

        if (type == NodeType.IF) {
          chosenIfPorts.put(node.id(), rng.nextBoolean() ? "true" : "false");
        }
      }

      WorkflowGraph graph = new WorkflowGraph(nodes, edges);
      assertEquals(
          List.of(), validator.validate(graph), "Generated graph invalid (seed=" + seed + ")");

      InMemoryRunExecutor.ExecutionTrace trace =
          executor.run(
              graph,
              Map.of("seed", seed),
              (node, input) -> {
                String port = node.type() == NodeType.IF ? chosenIfPorts.get(node.id()) : "main";
                return new InMemoryRunExecutor.StepOutput(port, input);
              });

      Set<NodeId> expectedReachable = computeExpectedReachable(graph, chosenIfPorts);
      List<NodeId> executed = trace.executionOrder();

      assertEquals(
          expectedReachable.size(), executed.size(), "Executed count mismatch (seed=" + seed + ")");
      assertEquals(
          expectedReachable,
          new HashSet<>(executed),
          "Executed node set mismatch (seed=" + seed + ")");

      Map<NodeId, Integer> position = new HashMap<>();
      for (int i = 0; i < executed.size(); i++) {
        position.put(executed.get(i), i);
      }

      for (Edge edge : graph.edges()) {
        if (expectedReachable.contains(edge.source())
            && expectedReachable.contains(edge.target())) {
          assertTrue(
              position.get(edge.source()) < position.get(edge.target()),
              "Parent "
                  + edge.source()
                  + " must run before child "
                  + edge.target()
                  + " (seed="
                  + seed
                  + ")");
        }
        if (chosenIfPorts.containsKey(edge.source())
            && !chosenIfPorts.get(edge.source()).equals(edge.sourceOutput())) {
          assertFalse(
              position.containsKey(edge.target()),
              "Node behind untaken branch ran: " + edge.target() + " (seed=" + seed + ")");
        }
      }
    }
  }

  private static Set<NodeId> computeExpectedReachable(
      WorkflowGraph graph, Map<NodeId, String> chosenIfPorts) {
    Set<NodeId> visited = new HashSet<>();
    Queue<NodeId> queue = new ArrayDeque<>();
    for (NodeId start : RunPlanner.startNodes(graph)) {
      if (visited.add(start)) {
        queue.add(start);
      }
    }
    while (!queue.isEmpty()) {
      NodeId current = queue.poll();
      String port = chosenIfPorts.getOrDefault(current, "main");
      for (NodeId next : RunPlanner.nextNodes(graph, current, port)) {
        if (visited.add(next)) {
          queue.add(next);
        }
      }
    }
    return visited;
  }
}
